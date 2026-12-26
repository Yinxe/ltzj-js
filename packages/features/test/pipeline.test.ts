import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CLIENT_VARS, ClientPipeline, createLogger, Features, isSavedBattle, memorySink, NoPacing, Pacing, seededRandom,
} from '../src/index.ts';
import { flush, harness, headOf, manualTimers, okResponse, requestJson, responseBytes } from './helpers.ts';

const ID = { getClientVars: 120, friendList: 49, soloTowerInfo: 373, pvpMatchCheck: 160, lateLogin: 372, index: 1, getClientData: 108, appLogin: 301, login: 3, heartbeat: 16 };

interface ScriptOptions {
  recoverBattle?: string;
  reportCheat?: string;
  clientData?: string;
  clientDataNew?: string;
}

/** Answers the whole post-login sequence, and records the `key` of every `UpCmdGetClientVars`. */
function clientScript(options: ScriptOptions = {}): {
  script: (request: { cmdId: number }) => { status: number; bytes: Uint8Array };
  varKeys: string[];
} {
  const varKeys: string[] = [];
  const values: Record<string, string> = {
    [CLIENT_VARS.recoverBattle]: options.recoverBattle ?? '',
    [CLIENT_VARS.reportCheat]: options.reportCheat ?? '',
    [CLIENT_VARS.clientData]: options.clientData ?? '',
    [CLIENT_VARS.clientDataNew]: options.clientDataNew ?? '',
  };
  const script = (request: { cmdId: number }): { status: number; bytes: Uint8Array } => {
    switch (request.cmdId) {
      case ID.getClientVars: return responseBytes(okResponse(1120, {}));
      case ID.friendList: return responseBytes(okResponse(1049, {}));
      case ID.soloTowerInfo: return responseBytes(okResponse(1373, {}));
      case ID.pvpMatchCheck: return responseBytes(okResponse(1160, {}));
      case ID.lateLogin: return responseBytes(okResponse(1372, { secret: 'sec-1' }));
      case ID.index: return responseBytes(okResponse(1001, { playerPo: {} }));
      case ID.getClientData: return responseBytes(okResponse(1108, {}));
      case ID.appLogin: return responseBytes(okResponse(1301, { openId: 'oid-1' }));
      case ID.login: return responseBytes(okResponse(1003, { uid: '7', sid: 'sid-0001', serverId: 3 }));
      case ID.heartbeat: return responseBytes(okResponse(1016, {}));
      default: throw new Error(`unexpected cmd ${request.cmdId}`);
    }
  };
  return { script, varKeys };
}

/** The stub answers `DownCmdGetClientVars` with the value of the key that was asked for. */
function valuesScript(options: ScriptOptions = {}): { script: (request: { cmdId: number; body: Record<string, unknown> }) => { status: number; bytes: Uint8Array }; varKeys: string[] } {
  const { script: base, varKeys } = clientScript(options);
  const values: Record<string, string> = {
    [CLIENT_VARS.recoverBattle]: options.recoverBattle ?? '',
    [CLIENT_VARS.reportCheat]: options.reportCheat ?? '',
    [CLIENT_VARS.clientData]: options.clientData ?? '',
    [CLIENT_VARS.clientDataNew]: options.clientDataNew ?? '',
  };
  return {
    varKeys,
    script: (request) => {
      if (request.cmdId === ID.getClientVars) {
        const key = String(request.body.key);
        varKeys.push(key);
        return responseBytes(okResponse(1120, { value: values[key] ?? '' }));
      }
      return base(request);
    },
  };
}

/** Records the pauses the pacing asked for instead of sleeping. */
function recordingPacing(minMs: number, maxMs: number): { pacing: Pacing; slept: number[] } {
  const slept: number[] = [];
  const pacing = new Pacing({
    minMs, maxMs, random: seededRandom(20_261_226),
    sleep: (ms) => {
      slept.push(ms);
      return Promise.resolve();
    },
  });
  return { pacing, slept };
}

test('the pipeline sends the requests of UILogin.ts, in order, one after the answer', async () => {
  const { script, varKeys } = valuesScript();
  const { protocol, sent } = harness(script as never);
  await protocol.front.open('UpCmdLogin', { openId: 'o' });
  sent.length = 0;
  const { pacing, slept } = recordingPacing(80, 260);
  const pipeline = new ClientPipeline(protocol, createLogger({ sinks: [memorySink()] }), { pacing });

  const report = await pipeline.run();

  assert.deepEqual(sent.map((s) => headOf(s).cmdId), [
    ID.getClientVars, ID.getClientVars, ID.friendList, ID.soloTowerInfo, ID.pvpMatchCheck,
    ID.lateLogin, ID.index, ID.getClientVars, ID.getClientData, ID.getClientVars,
  ]);
  assert.deepEqual(varKeys, [
    CLIENT_VARS.recoverBattle, CLIENT_VARS.reportCheat, CLIENT_VARS.clientData, CLIENT_VARS.clientDataNew,
  ]);
  assert.deepEqual(report.steps.map((s) => s.step), [
    'fetchPlayerDatas', 'fetchPlayerDatas', 'fetchPlayerDatas', 'fetchPlayerDatas', 'checkPvpMatch',
    'lateLogin', 'doIndex', 'loadClientData', 'loadClientData', 'loadClientDataNew',
  ]);
  assert.equal(report.secret, 'sec-1');
  assert.deepEqual(report.skipped, []);
  assert.equal(headOf(sent[5]!).cmdSequence, 0, 'UpCmdLateLogin is a login-connection request');
  assert.equal(headOf(sent[6]!).data2, '', 'UpCmdIndex carries head.data2');
  assert.equal(slept.length, sent.length, 'one pause before every request');
  assert.ok(slept.every((ms) => ms >= 80 && ms <= 260), `all pauses within the range, got ${slept.join(',')}`);
  assert.deepEqual(report.steps.map((s) => s.delayMs), slept);
});

test('a saved battle in RECOVER_BATTLE skips UpCmdPVPMatchCheck', async () => {
  const { script } = valuesScript({ recoverBattle: JSON.stringify({ saved: true, planeData: {} }) });
  const { protocol, sent } = harness(script as never);
  await protocol.front.open('UpCmdLogin', { openId: 'o' });
  sent.length = 0;
  const report = await new ClientPipeline(protocol, createLogger({ sinks: [memorySink()] }), { pacing: false }).run();

  assert.equal(sent.some((s) => headOf(s).cmdId === ID.pvpMatchCheck), false);
  assert.deepEqual(report.skipped.map((s) => s.cmd), ['UpCmdPVPMatchCheck']);
  assert.deepEqual(report.vars[CLIENT_VARS.recoverBattle], JSON.stringify({ saved: true, planeData: {} }));
});

test('a CLIENT_DATA value means no UpCmdGetClientData; an empty one means it is sent', async () => {
  const withValue = valuesScript({ clientData: JSON.stringify({ tipPopupIdleBonus: 1 }) });
  const first = harness(withValue.script as never);
  await first.protocol.front.open('UpCmdLogin', { openId: 'o' });
  first.sent.length = 0;
  await new ClientPipeline(first.protocol, createLogger({ sinks: [memorySink()] }), { pacing: false }).run();
  assert.equal(first.sent.some((s) => headOf(s).cmdId === ID.getClientData), false);

  const empty = valuesScript({ clientData: '' });
  const second = harness(empty.script as never);
  await second.protocol.front.open('UpCmdLogin', { openId: 'o' });
  second.sent.length = 0;
  await new ClientPipeline(second.protocol, createLogger({ sinks: [memorySink()] }), { pacing: false }).run();
  assert.equal(second.sent.filter((s) => headOf(s).cmdId === ID.getClientData).length, 1);

  const forced = harness(empty.script as never);
  await forced.protocol.front.open('UpCmdLogin', { openId: 'o' });
  forced.sent.length = 0;
  await new ClientPipeline(forced.protocol, createLogger({ sinks: [memorySink()] }), { pacing: false })
    .run({ getClientData: false });
  assert.equal(forced.sent.some((s) => headOf(s).cmdId === ID.getClientData), false);
});

test('the pacing draws inside the range, never twice the same, and can be replayed from a seed', () => {
  const a = new Pacing({ minMs: 80, maxMs: 260, random: seededRandom(1), sleep: () => Promise.resolve() });
  const b = new Pacing({ minMs: 80, maxMs: 260, random: seededRandom(1), sleep: () => Promise.resolve() });
  const draws = Array.from({ length: 20 }, () => a.nextDelayMs());
  assert.deepEqual(draws, Array.from({ length: 20 }, () => b.nextDelayMs()));
  assert.ok(draws.every((ms) => ms >= 80 && ms <= 260));
  assert.ok(new Set(draws).size > 10, 'not a constant: a fixed rhythm is the thing that does not look like a phone');
  assert.equal(new NoPacing().nextDelayMs(), 0);
  assert.throws(() => new Pacing({ minMs: 10, maxMs: 5 }), /0 ≤ minMs ≤ maxMs/);
});

test('isSavedBattle reads the value the way RecoverBattleData.loadFromServer does', () => {
  assert.equal(isSavedBattle(''), false);
  assert.equal(isSavedBattle('{}'.slice(0, 2)), false, 'two characters or fewer is ignored');
  assert.equal(isSavedBattle('null'), false);
  assert.equal(isSavedBattle(JSON.stringify({ saved: true })), true);
  assert.equal(isSavedBattle('not json at all'), false);
});

test('loginWithXsdk with pipeline runs the whole post-login sequence instead of lateLogin + index', async () => {
  const { script } = valuesScript();
  const { protocol, ns, sent } = harness(script as never);
  const timers = manualTimers();
  const features = new Features({
    protocol, ns, log: createLogger({ sinks: [memorySink()] }), heartbeat: false, heartbeatOptions: { timers },
    pipeline: { pacing: false },
  });
  const outcome = await features.loginWithXsdk(
    { uid: 'u1', name: 'n1', loginName: 'N1', accountType: '1', token: 'tok', newAccount: '0' },
    { pipeline: true },
  );

  assert.deepEqual(sent.map((s) => headOf(s).cmdId), [
    ID.appLogin, ID.login,
    ID.getClientVars, ID.getClientVars, ID.friendList, ID.soloTowerInfo, ID.pvpMatchCheck,
    ID.lateLogin, ID.index, ID.getClientVars, ID.getClientData, ID.getClientVars,
  ]);
  assert.equal(outcome.secret, 'sec-1');
  assert.equal(outcome.pipeline?.steps.length, 10);
  assert.equal(outcome.index?.head.cmdId, 1001);
  assert.equal(features.heartbeat.isRunning, false, 'heartbeat: false of the constructor kept it off');
  // front sequence: the handshake is 0, the pipeline counts up from there
  assert.deepEqual(sent.map((s) => headOf(s).cmdSequence), [0, 0, 1, 2, 3, 4, 5, 0, 6, 7, 8, 9]);
  assert.deepEqual(Object.keys(requestJson(sent[3]!)), ['head', 'key'], 'UpCmdGetClientVars carries only its key');
  await flush();
});
