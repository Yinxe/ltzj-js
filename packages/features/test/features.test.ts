import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProtocolClient } from '@ltzj/protocol';
import {
  appLoginInput,
  createLogger,
  Features,
  logTraffic,
  memorySink,
  LoginLimitError,
  type LogRecord,
} from '../src/index.ts';
import {
  failResponse,
  flush,
  harness,
  headOf,
  manualTimers,
  okResponse,
  requestJson,
  stubNs,
  stubFetch,
  responseBytes,
} from './helpers.ts';

const loginResult = {
  uid: 'u1',
  name: 'n1',
  loginName: 'N1',
  accountType: '1',
  token: 'tok-1234567890',
  newAccount: '0',
};

/** Android 登录流程成功时各上行命令 id 对应的应答。 */
function loginScript(request: { cmdId: number; seq: number }): { status: number; bytes: Uint8Array } {
  switch (request.cmdId) {
    case 301:
      return responseBytes(okResponse(1301, { openId: 'oid-1' }));
    case 3:
      return responseBytes(okResponse(1003, { uid: '7', sid: 'sid-0001', serverId: 3 }));
    case 372:
      return responseBytes(okResponse(1372, { secret: 'sec-1' }));
    case 1:
      return responseBytes(okResponse(1001, { playerPo: {} }));
    case 16:
      return responseBytes(okResponse(1016, { giftMsgs: [{ id: 5 }], sysMsgs: [] }));
    default:
      throw new Error(`unexpected cmd ${request.cmdId} (seq ${request.seq})`);
  }
}

test('appLoginInput mirrors UILogin.doAppLogin', () => {
  const input = appLoginInput(loginResult, { channel: 'android-official' });
  assert.deepEqual(input, {
    xsdkChannel: 1,
    xsdkUid: 'u1',
    loginId: 'n1',
    loginName: 'N1',
    loginType: 1,
    token: 'tok-1234567890',
    newAccount: false,
    wxOpenID: undefined,
    username: '',
    channel: 'android-official',
  });
  assert.equal(appLoginInput({ ...loginResult, newAccount: '1', accountType: '4' }).newAccount, true);
  assert.equal(appLoginInput({ ...loginResult, accountType: '4' }).loginType, 4);
});

test('loginWithXsdk runs appLogin → login → lateLogin → index, then starts the heartbeat', async () => {
  const memory = memorySink();
  const { protocol, ns, sent } = harness(loginScript);
  const timers = manualTimers();
  const features = new Features({
    protocol,
    ns,
    log: createLogger({ sinks: [memory], level: 'debug' }),
    heartbeatOptions: { timers },
  });
  const outcome = await features.loginWithXsdk(loginResult);

  assert.equal(outcome.openId, 'oid-1');
  assert.equal(outcome.login.uid, '7');
  assert.equal(outcome.secret, 'sec-1');
  assert.deepEqual(
    sent.map((s) => headOf(s).cmdId),
    [301, 3, 372, 1],
  );
  assert.deepEqual(
    sent.map((s) => headOf(s).cmdSequence),
    [0, 0, 0, 1],
    'login-connection requests are 0; the handshake opens the front connection at 0, index follows at 1',
  );
  assert.deepEqual(Object.keys(requestJson(sent[1]!)), ['head', 'openId', 'paymentType', 'paymentChannel']);
  assert.equal(requestJson(sent[1]!).paymentType, 'android-official');
  assert.equal(requestJson(sent[1]!).paymentChannel, 'Android');
  assert.equal(requestJson(sent[0]!).channel, 'android-official');
  assert.equal(requestJson(sent[0]!).xsdkChannel, 1);
  assert.equal(headOf(sent[3]!).data2, '', 'UpCmdIndex carries head.data2, empty without the native collector');
  assert.equal(protocol.session.uid, '7');
  assert.equal(protocol.session.sid, 'sid-0001');
  assert.equal(protocol.session.openId, 'oid-1');
  assert.equal(features.heartbeat.isRunning, true);

  timers.run();
  await flush();
  assert.equal(sent.length, 5, 'the first heartbeat goes out right away');
  assert.equal(headOf(sent[4]!).cmdId, 16);
  assert.equal(headOf(sent[4]!).cmdSequence, 2, 'the heartbeat shares the front counter');
  const heartbeat = requestJson(sent[4]!);
  assert.deepEqual(Object.keys(heartbeat), [
    'head',
    'maxSysNoticeId',
    'maxGiftMsgId',
    'maxSysMsgId',
    'lastBulletinId',
    'pt',
    'someData',
    'data1',
    'gbSyncSwitch',
    'gbEquipSync',
    'gbFightSync',
  ]);
  assert.deepEqual(
    [heartbeat.maxSysNoticeId, heartbeat.maxGiftMsgId, heartbeat.maxSysMsgId, heartbeat.lastBulletinId],
    [0, 0, 0, 0],
  );
  assert.equal(heartbeat.pt, 0);
  assert.deepEqual(
    heartbeat.someData,
    [1001, 1002, 1003, 1004, 1005, 0, 0],
    'a full ring of ns.n() values, then debug and skipAD',
  );
  assert.deepEqual(heartbeat.data1, []);
  assert.deepEqual([heartbeat.gbSyncSwitch, heartbeat.gbEquipSync, heartbeat.gbFightSync], [false, false, false]);
  assert.deepEqual(features.heartbeat.ids, { maxSysNoticeId: 0, maxGiftMsgId: 5, maxSysMsgId: 0, lastBulletinId: 0 });

  timers.run();
  await flush();
  const second = requestJson(sent[5]!);
  assert.deepEqual(second.someData, [1002, 1003, 1004, 1005, 1006, 0, 0], 'one new ns.n() per heartbeat');
  assert.equal(second.maxGiftMsgId, 5, 'the server only gets what is newer than what was seen');

  const steps = memory
    .records()
    .filter((r) => r.event === 'login.step')
    .map((r) => r.message);
  assert.deepEqual(steps, ['UpCmdAppLogin ok', 'UpCmdLogin ok', 'UpCmdLateLogin ok']);
  assert.ok(memory.records().some((r) => r.scope === 'features.net' && r.message.startsWith('[上行] UpCmdLogin(3)')));
  assert.ok(
    memory.records().some((r) => r.scope === 'features.net' && r.message.startsWith('[下行] DownCmdLogin(1003)')),
  );
  assert.equal(steps.length, 3, 'the login steps are logged by features.auth');
});

test('loginWith takes the loginResult from a CredentialProvider, then runs the same pipeline', async () => {
  const { protocol, ns, sent } = harness(loginScript);
  const features = new Features({ protocol, ns, heartbeat: false });
  const asked: string[] = [];
  const outcome = await features.loginWith(
    {
      kind: 'test-provider',
      obtainLoginResult: async () => {
        asked.push('obtain');
        return { ...loginResult, accountType: 4, wxOpenID: 'wxo' };
      },
    },
    { lateLogin: false, index: false },
  );

  assert.deepEqual(asked, ['obtain']);
  assert.equal(outcome.loginResult.wxOpenID, 'wxo');
  assert.equal(outcome.openId, 'oid-1');
  assert.equal(outcome.login.uid, '7');
  assert.deepEqual(
    sent.map((s) => headOf(s).cmdId),
    [301, 3],
  );
  assert.equal(requestJson(sent[0]!).xsdkUid, 'u1');
  assert.equal(requestJson(sent[0]!).loginType, 4, 'XSDKLoginType.WEIXIN');
  assert.equal(requestJson(sent[0]!).wxOpenID, 'wxo');
  assert.equal(features.heartbeat.isRunning, false, 'off unless asked for');

  // 在提供方拿到 loginResult 之前不会发出任何请求
  const bare = harness(loginScript);
  const waiting = new Features({ protocol: bare.protocol, ns, heartbeat: false });
  await assert.rejects(
    waiting.loginWith({ kind: 'none', obtainLoginResult: () => Promise.reject(new Error('no QR code')) }),
    /no QR code/,
  );
  assert.equal(bare.sent.length, 0);
});

test('login limit: LoginLimitError, no session, no heartbeat', async () => {
  const script = (request: { cmdId: number }) =>
    request.cmdId === 3
      ? responseBytes(okResponse(1003, { limit: 1 }))
      : responseBytes(okResponse(1301, { openId: 'oid-1' }));
  const { protocol, ns } = harness(script);
  const features = new Features({ protocol, ns });
  await assert.rejects(
    features.loginWithXsdk(loginResult),
    (err: unknown) => err instanceof LoginLimitError && err.message === '登录达到上限',
  );
  assert.equal(protocol.session.isLoggedIn, false);
  assert.equal(features.heartbeat.isRunning, false);
});

test('login() needs an openId', async () => {
  const { protocol, ns } = harness(() => responseBytes(okResponse(1003)));
  const features = new Features({ protocol, ns, heartbeat: false });
  await assert.rejects(features.login(), /login needs an openId/);
});

test('ensureLoggedIn re-opens a closed front connection with the saved openId, once', async () => {
  const { protocol, ns, sent } = harness(loginScript);
  const features = new Features({ protocol, ns, heartbeat: false });
  protocol.session.setLogin({ uid: '7', sid: 'sid-0001', openId: 'oid-1' });
  assert.equal(protocol.front.isOpen, false, 'a new process starts with a closed front connection');
  const login = await features.ensureLoggedIn();
  assert.equal(login?.uid, '7');
  assert.deepEqual(
    sent.map((s) => headOf(s).cmdId),
    [3],
    'only the handshake goes out',
  );
  assert.equal(await features.ensureLoggedIn(), undefined);
  assert.equal(sent.length, 1, 'nothing more once the connection is open');
});

test('ensureLoggedIn without a session or without an openId is an error', async () => {
  const first = harness(loginScript);
  await assert.rejects(new Features({ protocol: first.protocol, ns: first.ns }).ensureLoggedIn(), /not logged in/);
  const second = harness(loginScript);
  second.protocol.session.setLogin({ uid: '7', sid: 'sid-0001' });
  await assert.rejects(new Features({ protocol: second.protocol, ns: second.ns }).ensureLoggedIn(), /no openId/);
  assert.equal(second.sent.length, 0);
});

test('logout stops the heartbeat and forgets the session', async () => {
  const { protocol, ns } = harness(loginScript);
  const timers = manualTimers();
  const features = new Features({ protocol, ns, heartbeatOptions: { timers } });
  await features.loginWithXsdk(loginResult);
  assert.equal(features.heartbeat.isRunning, true);
  features.logout();
  assert.equal(features.heartbeat.isRunning, false);
  assert.equal(protocol.session.isLoggedIn, false);
  assert.equal(protocol.session.openId, '');
  assert.equal(timers.pending, false);
});

test('D007 in head.properties switches the anticheat flag once per change', async () => {
  let d007 = 'D007:1';
  const { protocol, ns } = harness((request) =>
    responseBytes(okResponse(208, {}, { properties: request.cmdId === 208 ? d007 : '' })),
  );
  const memory = memorySink();
  const features = new Features({ protocol, ns, log: createLogger({ sinks: [memory] }), heartbeat: false });
  const seen: boolean[] = [];
  features.on('anticheat', (info) => seen.push(info.enabled));
  await features.auth.maintainInfo();
  await features.auth.maintainInfo();
  assert.equal(features.anticheat.enabled, true);
  assert.deepEqual(seen, [true], 'the same switch twice is one change');
  d007 = 'D007:0';
  await features.auth.maintainInfo();
  assert.deepEqual(seen, [true, false]);
  assert.equal(memory.records().filter((r) => r.event === 'anticheat' && r.level === 'warn').length, 1);
});

test('heartbeat: timeout after three heartbeats that got no usable response', async () => {
  // 传输层对每次心跳都返回 503：这是 TransportError，因此心跳仍算未应答
  const { protocol, ns, sent } = harness((request) =>
    request.cmdId === 16 ? { status: 503, bytes: new Uint8Array() } : loginScript(request),
  );
  const timers = manualTimers();
  const memory = memorySink();
  const features = new Features({ protocol, ns, log: createLogger({ sinks: [memory] }), heartbeatOptions: { timers } });
  await features.loginWithXsdk(loginResult);
  const timeouts: number[] = [];
  features.heartbeat.on('timeout', (info) => timeouts.push(info.outstanding));

  for (let i = 0; i < 3; i += 1) {
    timers.run();
    await flush();
  }
  assert.equal(sent.filter((s) => headOf(s).cmdId === 16).length, 3);
  assert.equal(features.heartbeat.outstanding, 3);
  timers.run();
  await flush();
  assert.deepEqual(timeouts, [3]);
  assert.equal(features.heartbeat.isRunning, false);
  assert.equal(timers.pending, false, 'nothing is scheduled any more');
  assert.equal(sent.filter((s) => headOf(s).cmdId === 16).length, 3, 'no fourth heartbeat goes out');
  assert.ok(memory.records().some((r) => r.level === 'error' && r.event === 'heartbeat.timeout'));
});

test('heartbeat: a rejected heartbeat counts as answered and is a warning', async () => {
  let heartbeats = 0;
  const { protocol, ns } = harness((request) =>
    request.cmdId === 16 && ++heartbeats === 1
      ? responseBytes(failResponse(1016, 4, '会话参数错误'))
      : loginScript(request),
  );
  const timers = manualTimers();
  const memory = memorySink();
  const features = new Features({ protocol, ns, log: createLogger({ sinks: [memory] }), heartbeatOptions: { timers } });
  await features.loginWithXsdk(loginResult);
  assert.equal(features.heartbeat.outstanding, 0);
  timers.run();
  await flush();
  assert.equal(features.heartbeat.outstanding, 0);
  assert.equal(features.heartbeat.isRunning, true);
  assert.ok(memory.records().some((r) => r.level === 'warn' && r.event === 'heartbeat.rejected'));
});

test('heartbeat: state 16 session expired stops the heartbeat and emits sessionExpired', async () => {
  let heartbeats = 0;
  const { protocol, ns } = harness((request) =>
    request.cmdId === 16 && ++heartbeats === 1
      ? responseBytes(failResponse(1016, 16, '会话已失效，请重新登录'))
      : loginScript(request),
  );
  const timers = manualTimers();
  const memory = memorySink();
  const features = new Features({ protocol, ns, log: createLogger({ sinks: [memory] }), heartbeatOptions: { timers } });
  await features.loginWithXsdk(loginResult);
  const expired: number[] = [];
  features.heartbeat.on('sessionExpired', (response) => expired.push(response.head?.state ?? -1));
  timers.run();
  await flush();
  assert.deepEqual(expired, [16]);
  assert.equal(features.heartbeat.isRunning, false);
  assert.equal(timers.pending, false, 'nothing is scheduled any more');
  assert.ok(memory.records().some((r) => r.level === 'warn' && r.event === 'heartbeat.expired'));
});

test('heartbeat options: flags and galaxy switches go into the body', async () => {
  const { protocol, ns, sent } = harness(loginScript);
  const timers = manualTimers();
  const features = new Features({
    protocol,
    ns,
    heartbeatOptions: { timers, debug: true, skipAd: true, galaxy: { sync: true, fight: true } },
  });
  await features.loginWithXsdk(loginResult);
  timers.run();
  await flush();
  const heartbeat = requestJson(sent[4]!);
  assert.deepEqual((heartbeat.someData as number[]).slice(-2), [1, 1]);
  assert.deepEqual([heartbeat.gbSyncSwitch, heartbeat.gbEquipSync, heartbeat.gbFightSync], [true, false, true]);
});

test('logTraffic on a bare ProtocolClient: failures and lost requests are errors', async () => {
  const memory = memorySink();
  const log = createLogger({ sinks: [memory], level: 'trace' });
  const ns = stubNs();
  let answer = responseBytes(okResponse(1261, { key: 'k-123456789' }));
  const { fetch, sent } = stubFetch(() => answer);
  const client = new ProtocolClient({ ns, fetch });
  const off = logTraffic(client, log);

  await client.login.send('UpCmdXsdkConfig');
  answer = responseBytes(failResponse(1001, 29, '客户端版本过低'));
  await client.login.send('UpCmdIndex', undefined, { allowFailure: true });
  answer = { status: 503, bytes: new Uint8Array([9]) };
  await client.login.send('UpCmdMaintainInfo').catch(() => undefined);
  off();

  const records = memory.records();
  const find = (level: LogRecord['level'], prefix: string): LogRecord => {
    const record = records.find((r) => r.level === level && r.message.startsWith(prefix));
    assert.ok(record, `no ${level} record starting with ${prefix}`);
    return record!;
  };
  const up = find('debug', '[上行] UpCmdXsdkConfig(261) login seq 0');
  assert.match(up.message, / B plain → \d+ B e\(\)$/);
  assert.ok(up.data);
  assert.equal((up.data.body as { head: { sid: string } }).head.sid, '', 'the request body is attached for inspection');
  const down = find('debug', '[下行] DownCmdXsdkConfig(1261) ok');
  assert.ok(down.data);
  assert.equal((down.data.body as { key: string }).key, 'k-…89', 'bodies are redacted before they reach a sink');
  assert.equal(typeof down.durationMs, 'number');
  assert.match(
    find('error', '[下行] DownCmdIndex(1001) FAILED').message,
    /FAILED ClientVersionTooLow\(29\): 客户端版本过低/,
  );
  assert.match(find('error', '[下行] UpCmdMaintainInfo(208) no response:').message, /HTTP 503/);
  assert.equal(records.filter((r) => r.event === 'request.cipher').length, 3, 'trace adds the cipher head');
  assert.equal(sent[0]!.bytes[0], 'e'.charCodeAt(0));
});
