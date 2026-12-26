import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { QrLoginErrorCode } from '../src/errors.ts';
import { QrLoginError, UgApiError } from '../src/errors.ts';
import { DEFAULT_WECHAT_APP_ID, POLL_RETRY_DELAY_MS, WeChatQrLogin, type QrCodeEvent, type WeChatQrLoginOptions } from '../src/login.ts';
import { qrSignature } from '../src/wechat.ts';
import { hang, json, stubFetch, until } from './helpers.ts';

// the QR image and what it encodes; see image.test.ts
const FIXTURE = new Uint8Array(readFileSync(new URL('./fixtures/confirm.jpg', import.meta.url)));
const UUID = '081jabcdefghjll2z';
const TEXT = `https://open.weixin.qq.com/connect/confirm?uuid=${UUID}`;
const TICKET = 't'.repeat(86);
const USER = { uid: 'u1', name: 'n1', loginName: 'l1', newAccount: 0, accountType: 4, token: 'tok', age: 23, wxOpenID: 'wxo' };
const LOGIN_RESULT = {
  uid: 'u1', name: 'n1', loginName: 'l1', token: 'tok', newAccount: '0', accountType: 4, wxOpenID: 'wxo', age: 23,
};
const UG = { baseUrl: 'https://ugsrv.example', appId: '2', appKey: 'k3y' };
const POLL_PATH = '/connect/l/qrconnect';

const md5Upper = (text: string): string => createHash('md5').update(text, 'utf8').digest('hex').toUpperCase();

const endedWith = (code: QrLoginErrorCode, status?: number) => (err: unknown): boolean =>
  err instanceof QrLoginError && err.code === code && (status === undefined || err.status === status);

interface Script {
  /** `wx_errcode`s of the polls in order, the last one repeating; `down` loses the connection, `hang` never answers. */
  polls: Array<number | 'down' | 'hang'>;
  ticket?: Record<string, unknown>;
  user?: Record<string, unknown>;
  qr?: Record<string, unknown>;
}

/** A UG server and a WeChat that answer as `script` says, plus what the login reports. */
function world(script: Script): {
  calls: ReturnType<typeof stubFetch>['calls'];
  events: { qrcode: QrCodeEvent[]; scanned: number };
  make(options?: Partial<WeChatQrLoginOptions>): WeChatQrLogin;
} {
  const polls = [...script.polls];
  const { fetch, calls } = stubFetch((call) => {
    const { host, pathname } = call.url;
    if (host === 'ugsrv.example' && pathname === '/user/wxLoginTicket') {
      return json(script.ticket ?? { code: 0, data: { ticket: TICKET } });
    }
    if (host === 'ugsrv.example' && pathname === '/user/wxLogin') return json(script.user ?? { code: 0, data: USER });
    if (pathname === '/connect/sdk/qrconnect') {
      return json(script.qr ?? {
        errcode: 0, uuid: UUID, appname: '雷霆战机集结', qrcode: { qrcodebase64: Buffer.from(FIXTURE).toString('base64') },
      });
    }
    if (pathname === POLL_PATH) {
      const next = polls.length > 1 ? polls.shift() : polls[0];
      if (next === undefined) throw new Error('the script has no poll');
      if (next === 'down') throw new TypeError('socket hang up');
      if (next === 'hang') return hang(call.signal);
      return json({ wx_errcode: next, wx_code: next === 405 ? 'WXCODE' : '' });
    }
    return undefined;
  });
  const events: { qrcode: QrCodeEvent[]; scanned: number } = { qrcode: [], scanned: 0 };
  const make = (options: Partial<WeChatQrLoginOptions> = {}): WeChatQrLogin => {
    const qr = new WeChatQrLogin({
      ug: UG, fetch, now: () => 1_700_000_000_000, random: () => 0, sleep: async () => undefined, ...options,
    });
    qr.on('qrcode', (code) => events.qrcode.push(code));
    qr.on('scanned', () => {
      events.scanned += 1;
    });
    return qr;
  };
  return { calls, events, make };
}

test('the whole flow: ticket, QR code, polls, wxLogin', async () => {
  const { calls, events, make } = world({ polls: [408, 404, 405] });
  const qr = make({ deviceId: 'device1' });
  assert.equal(qr.kind, 'wechat-qr');

  assert.deepEqual(await qr.obtainLoginResult(), LOGIN_RESULT);

  assert.deepEqual(calls.map((call) => `${call.method} ${call.url.host}${call.url.pathname}`), [
    'POST ugsrv.example/user/wxLoginTicket',
    'GET open.weixin.qq.com/connect/sdk/qrconnect',
    `GET long.open.weixin.qq.com${POLL_PATH}`,
    `GET long.open.weixin.qq.com${POLL_PATH}`,
    `GET long.open.weixin.qq.com${POLL_PATH}`,
    'POST ugsrv.example/user/wxLogin',
  ]);
  // requireQRCode: the ticket signs the QR request
  assert.deepEqual(Object.fromEntries(calls[1]?.url.searchParams ?? []), {
    appid: DEFAULT_WECHAT_APP_ID, noncestr: 'AAAAAAAA', timestamp: '1700000000', scope: 'snsapi_userinfo',
    signature: qrSignature(DEFAULT_WECHAT_APP_ID, 'AAAAAAAA', TICKET, '1700000000'),
  });
  // `last` is the status of the poll before; the first poll has none
  assert.deepEqual(calls.slice(2, 5).map((call) => call.url.searchParams.get('last')), [null, '408', '404']);
  assert.deepEqual(Object.fromEntries(calls[5]?.body ?? []), {
    deviceID: 'device1', code: 'WXCODE', channelID: '0', appID: '2', timestamp: '1700000000',
    sign: md5Upper('appID=2&channelID=0&code=WXCODE&deviceID=device1&timestamp=1700000000&secretKey=k3y'),
  });

  assert.equal(events.scanned, 1);
  assert.equal(events.qrcode.length, 1);
  const code = events.qrcode[0];
  assert.ok(code);
  assert.equal(code.uuid, UUID);
  assert.equal(code.appName, '雷霆战机集结');
  // the image goes out as it came, for a browser
  assert.deepEqual(code.image, FIXTURE);
  assert.equal(code.dataUrl, `data:image/jpeg;base64,${Buffer.from(FIXTURE).toString('base64')}`);
  // and read, for a terminal: the text is encoded again for it, 37 modules at level M
  assert.equal(code.url, TEXT);
  assert.equal(code.error, undefined);
  assert.equal(code.terminal?.split('\n').length, Math.ceil((37 + 8) / 2));
  assert.match(code.terminal?.split('\n')[0] ?? '', /^\x1b\[30;47m +\x1b\[0m$/);
});

test('how the flow ends early', async () => {
  await assert.rejects(world({ polls: [408, 402] }).make().obtainLoginResult(), endedWith('expired', 402));
  await assert.rejects(world({ polls: [403] }).make().obtainLoginResult(), endedWith('cancelled', 403));
  await assert.rejects(world({ polls: [500] }).make().obtainLoginResult(), endedWith('poll-failed', 500));
  await assert.rejects(world({ polls: [418] }).make().obtainLoginResult(), endedWith('poll-failed', 418));
  await assert.rejects(world({ polls: [], qr: { errcode: 40013, errmsg: 'invalid appid' } }).make().obtainLoginResult(),
    endedWith('qrcode-failed', 40013));
  await assert.rejects(world({ polls: [], ticket: { code: 1, msg: 'not allowed' } }).make().obtainLoginResult(), endedWith('ticket'));
  // `PhoneLoginFragment`: a ticket that is empty is a fetch error too
  await assert.rejects(world({ polls: [], ticket: { code: 0 } }).make().obtainLoginResult(), endedWith('ticket'));
  await assert.rejects(world({ polls: [405], user: { code: 1, msg: 'code used' } }).make().obtainLoginResult(), endedWith('ug-login', 1));
  await assert.rejects(world({ polls: [405], user: { code: 0, data: { name: 'no uid' } } }).make().obtainLoginResult(), endedWith('ug-login'));

  // a refused ticket ends the flow with the first call
  const refused = world({ polls: [405], ticket: { code: 1, msg: 'not allowed' } });
  await assert.rejects(refused.make().obtainLoginResult(), (err: unknown) =>
    err instanceof QrLoginError && err.cause instanceof UgApiError && err.cause.code === 1);
  assert.equal(refused.calls.length, 1);
  assert.deepEqual(refused.events, { qrcode: [], scanned: 0 });
});

test('an image that cannot be read still goes out, without the text forms', async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const { events, make } = world({ polls: [405], qr: { errcode: 0, uuid: UUID, appname: 'n', qrcode: { qrcodebase64: Buffer.from(png).toString('base64') } } });
  assert.equal((await make().obtainLoginResult()).uid, 'u1');
  const code = events.qrcode[0];
  assert.ok(code);
  assert.deepEqual(code.image, png);
  assert.equal(code.dataUrl, 'data:image/png;base64,iVBORw==');
  assert.equal(code.url, undefined);
  assert.equal(code.terminal, undefined);
  assert.match(code.error ?? '', /not a JPEG/);
});

test('cancel() stops a running login, as stopAuth does', async () => {
  const { calls, make } = world({ polls: ['hang'] });
  const qr = make();
  const pending = qr.obtainLoginResult();
  await until(() => calls.length >= 3);
  qr.cancel();
  await assert.rejects(pending, endedWith('stopped'));

  // afterwards a new login can run (it is cancelled while it waits for its first answer)
  const again = qr.obtainLoginResult();
  await until(() => calls.length >= 4);
  qr.cancel();
  await assert.rejects(again, endedWith('stopped'));
});

test('timeoutMs gives up waiting for the scan', async () => {
  const { make } = world({ polls: ['hang'] });
  const late = make({ timeoutMs: 30 });
  await assert.rejects(late.obtainLoginResult(), (err: unknown) =>
    err instanceof QrLoginError && err.code === 'stopped' && err.message === 'no confirmation within 30 ms');
  const waiting = world({ polls: [408, 408, 405] }).make({ timeoutMs: 10_000 });
  assert.equal((await waiting.obtainLoginResult()).uid, 'u1');
});

test('a lost poll is tried again, up to pollRetries times', async () => {
  const delays: number[] = [];
  const { calls, make } = world({ polls: ['down', 'down', 405] });
  const qr = make({ sleep: async (ms) => {
    delays.push(ms);
  } });
  assert.equal((await qr.obtainLoginResult()).uid, 'u1');
  assert.deepEqual(delays, [POLL_RETRY_DELAY_MS, POLL_RETRY_DELAY_MS]);
  assert.equal(calls.filter((call) => call.url.pathname === POLL_PATH).length, 3);
  assert.equal(calls.at(-1)?.body?.get('code'), 'WXCODE');

  const tired = world({ polls: ['down'] });
  await assert.rejects(tired.make({ pollRetries: 1 }).obtainLoginResult(), endedWith('poll-network'));
  assert.equal(tired.calls.filter((call) => call.url.pathname === POLL_PATH).length, 2);
  assert.equal(tired.calls.length, 4);
});

test('the device id comes from the option, a file, or is new; the channel id defaults to 0', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ltzj-qr-'));
  try {
    const file = join(dir, 'device-id');
    const sent = async (options: Partial<WeChatQrLoginOptions>): Promise<{ deviceId: string | null; channelId: string | null }> => {
      const { calls, make } = world({ polls: [405] });
      await make(options).obtainLoginResult();
      const body = calls.at(-1)?.body;
      return { deviceId: body?.get('deviceID') ?? null, channelId: body?.get('channelID') ?? null };
    };
    assert.equal((await sent({ deviceId: 'device1' })).deviceId, 'device1');

    const fromFile = (await sent({ deviceIdFile: file })).deviceId;
    assert.match(fromFile ?? '', /^[0-9a-f]{32}$/);
    assert.equal(readFileSync(file, 'utf8').trim(), fromFile);
    assert.equal((await sent({ deviceIdFile: file })).deviceId, fromFile);

    // `XSDK_CHANNEL_ID` is absent from this game's manifest
    assert.equal((await sent({})).channelId, '0');
    assert.deepEqual(await sent({ deviceId: 'd', channelId: 7 }), { deviceId: 'd', channelId: '7' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
