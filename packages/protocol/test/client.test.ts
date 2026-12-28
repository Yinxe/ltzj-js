import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCatalogSync } from '../src/catalog.ts';
import { ProtocolClient } from '../src/client.ts';
import { ServerClock } from '../src/clock.ts';
import { ProtocolError, TransportError } from '../src/errors.ts';
import type { GameResponse } from '../src/response.ts';
import { Session } from '../src/session.ts';
import { failResponse, okResponse, plaintext, requestJson, responseBytes, stubFetch, stubNs } from './helpers.ts';

const catalog = loadCatalogSync();
const ok = () => stubFetch(() => responseBytes(okResponse(1)));
const headOf = (json: Record<string, unknown>): Record<string, unknown> => json.head as Record<string, unknown>;

test('login channel: sent at once, cmdSequence 0, encrypted with e', async () => {
  const ns = stubNs();
  const { fetch, sent } = stubFetch(() =>
    responseBytes(okResponse(1261, { url: 'https://ugsrv.example', id: '2', key: 'k' })),
  );
  const client = new ProtocolClient({ ns, catalog, fetch });
  const response = (await client.login.send('UpCmdXsdkConfig')) as GameResponse<{ url: string }>;
  assert.equal(response.head.success, true);
  assert.equal(response.url, 'https://ugsrv.example');
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.url, 'https://wxmini.jj5agame.com/p.f');
  assert.equal(headOf(requestJson(sent[0]!)).cmdId, 261);
  assert.equal(headOf(requestJson(sent[0]!)).cmdSequence, 0);
  await client.login.send('UpCmdMaintainInfo');
  assert.equal(headOf(requestJson(sent[1]!)).cmdSequence, 0);
  assert.equal(sent[0]!.bytes[0], 'e'.charCodeAt(0));
});

test('front channel: the handshake is 0, later requests count up, a heartbeat shares the counter', async () => {
  const { fetch, sent } = stubFetch((_, index) => responseBytes(okResponse(1003 + index)));
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  await client.front.open('UpCmdLogin', { openId: 'o' });
  await client.front.send('UpCmdIndex');
  await client.front.send('UpCmdHeartbeat');
  const seqs = sent.map((s) => headOf(requestJson(s)).cmdSequence);
  assert.deepEqual(seqs, [0, 1, 2]);
  assert.equal(client.front.isOpen, true);
});

test('front.send before the handshake is an error', async () => {
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch: ok().fetch });
  await assert.rejects(client.front.send('UpCmdIndex'), /front connection is not open/);
});

test('a command the HTTP channel does not know is an error', async () => {
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch: ok().fetch });
  await assert.rejects(client.login.send('UpCmdNope'), /unknown HTTP command "UpCmdNope"/);
  await assert.rejects(client.login.send('UpCmdLoginWS'), /unknown HTTP command "UpCmdLoginWS"/);
});

test('PveGame requests are encrypted with ge', async () => {
  const { fetch, sent } = stubFetch(() => responseBytes(okResponse(1013)));
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  await client.login.send('UpCmdPveGameEnd', { score: 1 });
  assert.equal(sent[0]!.bytes[0], 'g'.charCodeAt(0));
});

test('requests of one connection go out one at a time, in call order', async () => {
  const started: number[] = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { fetch, sent } = stubFetch(async (_, index) => {
    started.push(index);
    if (index === 0) await gate;
    return responseBytes(okResponse(1));
  });
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  const first = client.login.send('UpCmdMaintainInfo');
  const second = client.login.send('UpCmdXsdkConfig');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [0], 'the second request waits for the first');
  release();
  await Promise.all([first, second]);
  assert.deepEqual(started, [0, 1]);
  assert.equal(headOf(requestJson(sent[0]!)).cmdId, 208);
  assert.equal(headOf(requestJson(sent[1]!)).cmdId, 261);
});

test('a server failure rejects with ProtocolError after the response event; allowFailure resolves', async () => {
  const { fetch } = stubFetch(() => responseBytes(failResponse(1, 29, '客户端版本过低')));
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  const seen: unknown[] = [];
  client.on('response', (event) => seen.push(event.response));
  const error = await client.login.send('UpCmdIndex').catch((err: unknown) => err);
  assert.ok(error instanceof ProtocolError);
  assert.equal(error.code, 29);
  assert.equal(error.codeName, 'ClientVersionTooLow');
  assert.equal(error.serverMessage, '客户端版本过低');
  assert.equal(error.isKickToLogin, false);
  assert.equal(error.message, 'ClientVersionTooLow(29): 客户端版本过低');
  assert.equal(seen.length, 1);
  const response = await client.login.send('UpCmdIndex', undefined, { allowFailure: true });
  assert.equal(response.head.success, false);
});

test('ErrorSequence and SessionInvalid are the kick-to-login codes', () => {
  const codes = catalog.constants.errorCodes;
  const fails = (state: number): GameResponse => failResponse(1, state, '') as GameResponse;
  assert.equal(new ProtocolError(fails(3), codes).isKickToLogin, true);
  assert.equal(new ProtocolError(fails(4), codes).isKickToLogin, true);
  assert.equal(new ProtocolError(fails(17), codes).isKickToLogin, false);
  assert.equal(new ProtocolError(fails(17), codes).codeName, 'Maintain');
});

test('an HTTP status outside 2xx–3xx is a TransportError with the status, and an error event', async () => {
  const { fetch } = stubFetch(() => ({ status: 502, bytes: new Uint8Array([1, 2, 3]) }));
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  const errors: { bytes?: Uint8Array; status?: number; error: Error }[] = [];
  client.on('error', (event) => errors.push(event));
  const error = await client.login.send('UpCmdMaintainInfo').catch((err: unknown) => err);
  assert.ok(error instanceof TransportError);
  assert.equal(error.status, 502);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]!.bytes?.length, 3);
  assert.equal(errors[0]!.status, 502);
});

test('a body ns.d cannot decrypt is a TransportError', async () => {
  const { fetch } = stubFetch(() => ({ status: 200, bytes: new Uint8Array([0, 1, 2]) }));
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  await assert.rejects(
    client.login.send('UpCmdMaintainInfo'),
    /cannot decode the 3 byte response: Error: not a response/,
  );
});

test('a network failure is a TransportError', async () => {
  const client = new ProtocolClient({
    ns: stubNs(),
    catalog,
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(client.login.send('UpCmdMaintainInfo'), TransportError);
});

test('prepare() builds and encrypts without sending or taking a sequence number', () => {
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch: ok().fetch });
  const login = client.prepare('login', 'UpCmdXsdkConfig');
  const closedFront = client.prepare('front', 'UpCmdLogin');
  assert.equal(login.seq, 0);
  assert.equal(closedFront.seq, 0, 'the first request of a closed front connection would be its handshake');
  assert.equal(login.cipher[0], 'e'.charCodeAt(0));
  assert.equal(plaintext(login), login.json);
});

test('session uid and sid go into the head once logged in, and the clock offset into the timestamp', async () => {
  const now = 1_700_000_000_000;
  const { fetch, sent } = stubFetch(() =>
    responseBytes(okResponse(1003, { uid: '7', sid: 's3cret' }, { timestamp: now + 60_000 })),
  );
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch, clock: new ServerClock(() => now) });
  const login = (await client.front.open('UpCmdLogin', { openId: 'o' })) as GameResponse<{ uid: string; sid: string }>;
  client.session.setLogin({ uid: login.uid, sid: login.sid, openId: 'o' });
  await client.front.send('UpCmdIndex');
  const first = headOf(requestJson(sent[0]!));
  const second = headOf(requestJson(sent[1]!));
  assert.equal(first.sid, '');
  assert.equal(first.uid, '');
  assert.equal(second.sid, 's3cret');
  assert.equal(second.uid, '7');
  assert.equal(first.timestamp, now);
  assert.ok(
    Math.abs(Number(second.timestamp) - (now + 60_000)) < 5,
    `timestamp ${String(second.timestamp)} carries the offset`,
  );
});

test('url: the option, then the session url, then the zone', () => {
  const ns = stubNs();
  assert.equal(new ProtocolClient({ ns, catalog, url: 'http://x/p.f' }).url, 'http://x/p.f');
  assert.equal(
    new ProtocolClient({ ns, catalog, session: new Session({ url: 'http://session/p.f' }) }).url,
    'http://session/p.f',
  );
  assert.equal(new ProtocolClient({ ns, catalog, zone: 3 }).url, 'https://wxmini.jj5agame.com/p.f');
  assert.throws(() => new ProtocolClient({ ns, catalog, zone: 99 }).url, /zone 99 is not in cfg_zone_data/);
});

test('a throwing listener does not break the request it observes', async () => {
  const warnings: string[] = [];
  const onWarning = (warning: Error): void => {
    warnings.push(warning.message);
  };
  process.on('warning', onWarning);
  try {
    const client = new ProtocolClient({ ns: stubNs(), catalog, fetch: ok().fetch });
    client.on('request', () => {
      throw new Error('listener bug');
    });
    const response = await client.login.send('UpCmdMaintainInfo');
    assert.equal(response.head.success, true);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('warning', onWarning);
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /"request" listener threw: Error: listener bug/);
});
