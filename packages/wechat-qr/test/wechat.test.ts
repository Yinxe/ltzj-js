import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { QrLoginError, type QrLoginErrorCode } from '../src/errors.ts';
import {
  WECHAT_QRCONNECT_URL, WECHAT_QR_POLL_URL, WeChatQrClient, WX_QR_STATUS, pollUrl, qrConnectUrl, qrSignature, randomNonce,
  type QrPoll,
} from '../src/wechat.ts';
import { hang, json, stubFetch } from './helpers.ts';

/** A stand-in for the appid: the real one is a public identifier, but there is no reason to keep it in a test. */
const TEST_APP_ID = 'wx_test_app_id';

const ticketInput = { appId: TEST_APP_ID, nonce: 'Ab12Cd34', timestamp: '1700000000', ticket: 'ticket-86-chars' };

test('qrSignature is the sha1 of the string requireQRCode signs', () => {
  const expected = createHash('sha1')
    .update('appid=wx_test_app_id&noncestr=Ab12Cd34&sdk_ticket=ticket-86-chars&timestamp=1700000000', 'utf8')
    .digest('hex');
  assert.equal(qrSignature(ticketInput.appId, ticketInput.nonce, ticketInput.ticket, ticketInput.timestamp), expected);
  assert.equal(expected, 'd68ba5367b955c04c5d63030b296a8a289293d3e');
});

test('randomNonce is eight characters of the alphabet', () => {
  assert.equal(randomNonce(() => 0), 'AAAAAAAA');
  assert.equal(randomNonce(() => 61), '99999999');
  assert.match(randomNonce(), /^[A-Za-z0-9]{8}$/);
  assert.notEqual(randomNonce(), randomNonce());
});

test('the two URLs are the ones the OpenSDK tasks build', () => {
  assert.equal(
    qrConnectUrl({ ...ticketInput, signature: 'sig' }),
    `${WECHAT_QRCONNECT_URL}?appid=wx_test_app_id&noncestr=Ab12Cd34&timestamp=1700000000&scope=snsapi_userinfo&signature=sig`,
  );
  // the first poll has no `last`; then it is the `wx_errcode` of the poll before
  assert.equal(pollUrl('u1'), `${WECHAT_QR_POLL_URL}?f=json&uuid=u1`);
  assert.equal(pollUrl('u1', 0), `${WECHAT_QR_POLL_URL}?f=json&uuid=u1`);
  assert.equal(pollUrl('u1', WX_QR_STATUS.KEEP_CONNECT), `${WECHAT_QR_POLL_URL}?f=json&uuid=u1&last=408`);
  assert.equal(pollUrl('a/b', 404), `${WECHAT_QR_POLL_URL}?f=json&uuid=a%2Fb&last=404`);
});

const qrAnswer = (fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  errcode: 0, uuid: 'uuid1', appname: '雷霆战机集结', qrcode: { qrcodebase64: Buffer.from('JPEGDATA').toString('base64') }, ...fields,
});

test('fetchQrcode sends the signed query and unpacks the answer', async () => {
  const { fetch, calls } = stubFetch(() => json(qrAnswer()));
  const answer = await new WeChatQrClient({ fetch }).fetchQrcode(ticketInput);

  const call = calls[0];
  assert.ok(call);
  assert.equal(call.method, 'GET');
  assert.equal(call.url.origin + call.url.pathname, WECHAT_QRCONNECT_URL);
  assert.deepEqual(Object.fromEntries(call.url.searchParams), {
    appid: 'wx_test_app_id', noncestr: 'Ab12Cd34', timestamp: '1700000000', scope: 'snsapi_userinfo',
    signature: qrSignature(ticketInput.appId, ticketInput.nonce, ticketInput.ticket, ticketInput.timestamp),
  });
  assert.deepEqual(answer, { uuid: 'uuid1', appName: '雷霆战机集结', image: new Uint8Array(Buffer.from('JPEGDATA')) });
});

test('fetchQrcode maps the failures of GetQRCodeResult', async () => {
  const cases: [ReturnType<typeof stubFetch>, QrLoginErrorCode, number | undefined][] = [
    [stubFetch(() => json(qrAnswer({ errcode: 40029, errmsg: 'invalid code' }))), 'qrcode-failed', 40029],
    [stubFetch(() => json({ errmsg: 'no errcode' })), 'qrcode-failed', undefined],
    [stubFetch(() => json(qrAnswer({ qrcode: { qrcodebase64: '' } }))), 'qrcode-failed', undefined],
    [stubFetch(() => new Response('<html>', { status: 200 })), 'qrcode-failed', undefined],
    [stubFetch(() => json(qrAnswer(), 503)), 'qrcode-network', undefined],
    [stubFetch(() => json({ errcode: 0, qrcode: { qrcodebase64: 'AQID' } })), 'qrcode-failed', undefined],
  ];
  for (const [{ fetch }, code, status] of cases) {
    await assert.rejects(new WeChatQrClient({ fetch }).fetchQrcode(ticketInput), (err: unknown) =>
      err instanceof QrLoginError && err.code === code && err.status === status);
  }
});

test('poll follows the UUIDStatusCode table', async () => {
  const cases: [Record<string, unknown>, Partial<QrPoll> | QrLoginErrorCode][] = [
    [{ wx_errcode: 408, wx_code: '' }, { status: 408 }],
    [{ wx_errcode: 404 }, { status: 404 }],
    [{ wx_errcode: 405, wx_code: 'wxcode' }, { status: 405, code: 'wxcode' }],
    [{ wx_errcode: 405, wx_code: '' }, 'poll-failed'],
    [{ wx_errcode: 402 }, 'expired'],
    [{ wx_errcode: 403 }, 'cancelled'],
    [{ wx_errcode: 500 }, 'poll-failed'],
    [{ wx_errcode: 418 }, 'poll-failed'],
    [{}, 'poll-failed'],
  ];
  for (const [answer, expected] of cases) {
    const { fetch, calls } = stubFetch(() => json(answer));
    const pending = new WeChatQrClient({ fetch }).poll('uuid1', 408);
    if (typeof expected === 'string') {
      await assert.rejects(pending, (err: unknown) => err instanceof QrLoginError && err.code === expected);
    } else {
      assert.deepEqual(await pending, expected);
    }
    assert.equal(calls[0]?.url.search, '?f=json&uuid=uuid1&last=408');
  }
});

test('a poll that did not get through is a network error, or stopped when it was cancelled', async () => {
  const down = stubFetch(() => {
    throw new TypeError('socket hang up');
  });
  await assert.rejects(new WeChatQrClient({ fetch: down.fetch }).poll('uuid1'), (err: unknown) =>
    err instanceof QrLoginError && err.code === 'poll-network');

  const controller = new AbortController();
  const { fetch } = stubFetch((call) => hang(call.signal));
  const pending = new WeChatQrClient({ fetch }).poll('uuid1', undefined, controller.signal);
  controller.abort();
  await assert.rejects(pending, (err: unknown) => err instanceof QrLoginError && err.code === 'stopped');
});
