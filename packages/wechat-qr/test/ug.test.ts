import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { UgApiError, type UgApiErrorKind } from '../src/errors.ts';
import { UgClient, loginResultFrom, signUg } from '../src/ug.ts';
import { json, stubFetch, type Responder } from './helpers.ts';

const credentials = { baseUrl: 'https://ugsrv.example/', appId: '2', appKey: 'k3y' };

const md5Upper = (text: string): string => createHash('md5').update(text, 'utf8').digest('hex').toUpperCase();

test('signUg follows SignUtils.sign', () => {
  const sign = signUg(
    {
      code: 'abc',
      channelID: 0,
      deviceID: 'dev',
      appID: '2',
      timestamp: '1700000000',
      empty: '',
      sign: 'not signed',
      missing: undefined,
    },
    'k3y',
  );
  // `appID=2&channelID=0&code=abc&deviceID=dev&timestamp=1700000000&secretKey=k3y` 的 MD5
  assert.equal(sign, 'A88EC4EDF1D72BA47203CB0EA396AB19');
});

test('request posts the signed form and resolves with data', async () => {
  const { fetch, calls } = stubFetch(() => json({ code: 0, msg: 'ok', data: { ticket: 't' } }));
  const client = new UgClient(credentials, { fetch, now: () => 1_700_000_000_000 });

  assert.deepEqual(await client.request('/user/wxLoginTicket', { deviceID: '', channelID: 0 }), { ticket: 't' });

  const call = calls[0];
  assert.ok(call);
  assert.equal(calls.length, 1);
  assert.equal(call.method, 'POST');
  // 服务器 URL 末尾的斜杠会被去掉
  assert.equal(call.url.href, 'https://ugsrv.example/user/wxLoginTicket');
  // `UrlEncodedFormEntity`：UTF-8 表单数据
  assert.equal(call.headers.get('content-type'), 'application/x-www-form-urlencoded; charset=UTF-8');
  // `ApiRequest.Builder.addParam` 丢弃了空的 deviceID；channelID 0 则保留
  assert.deepEqual(Object.fromEntries(call.body ?? []), {
    channelID: '0',
    appID: '2',
    timestamp: '1700000000',
    sign: md5Upper('appID=2&channelID=0&timestamp=1700000000&secretKey=k3y'),
  });
});

test('request maps what can go wrong', async () => {
  const cases: [Responder, UgApiErrorKind, number | undefined][] = [
    [() => json({ code: 0, data: {} }, 502), 'http', 502],
    [() => new Response('<html>down</html>', { status: 200 }), 'parse', undefined],
    [() => json({ msg: 'no code' }), 'parse', undefined],
    [() => json({ code: 2, msg: 'token invalid' }), 'failed', 2],
    [() => json({ code: 1, msg: 'denied' }), 'failed', 1],
  ];
  for (const [respond, kind, code] of cases) {
    const { fetch } = stubFetch(respond);
    const client = new UgClient(credentials, { fetch });
    await assert.rejects(
      client.request('/user/wxLogin'),
      (err: unknown) =>
        err instanceof UgApiError && err.kind === kind && err.path === '/user/wxLogin' && err.code === code,
    );
  }
  const broken = stubFetch(() => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(
    new UgClient(credentials, { fetch: broken.fetch }).request('/user/wxLogin'),
    (err: unknown) => err instanceof UgApiError && err.kind === 'network',
  );
});

test('request resolves with an empty object where there is no data', async () => {
  for (const answer of [{ code: 0 }, { code: 0, data: null }, { code: 0, data: [1] }]) {
    const { fetch } = stubFetch(() => json(answer));
    assert.deepEqual(await new UgClient(credentials, { fetch }).request('/user/wxLoginTicket'), {});
  }
});

test('wxLoginTicket and wxLogin are the two calls the QR login makes', async () => {
  const { fetch, calls } = stubFetch((call) => {
    if (call.url.pathname === '/user/wxLoginTicket') return json({ code: 0, data: { ticket: 'ticket' } });
    return json({ code: 0, data: { uid: 'u1', name: 'n1', token: 'tok', accountType: 4, wxOpenID: 'wxo' } });
  });
  const client = new UgClient(credentials, { fetch, now: () => 1_700_000_000_000 });

  assert.equal(await client.wxLoginTicket(), 'ticket');
  const loginResult = await client.wxLogin({ deviceId: 'dev', code: 'code', channelId: 0 });
  assert.equal(loginResult.uid, 'u1');

  assert.deepEqual(
    calls.map((call) => call.url.pathname),
    ['/user/wxLoginTicket', '/user/wxLogin'],
  );
  assert.deepEqual(Object.fromEntries(calls[1]?.body ?? []), {
    deviceID: 'dev',
    code: 'code',
    channelID: '0',
    appID: '2',
    timestamp: '1700000000',
    sign: md5Upper('appID=2&channelID=0&code=code&deviceID=dev&timestamp=1700000000&secretKey=k3y'),
  });
});

test('wxLoginTicket is "" without a ticket', async () => {
  const { fetch } = stubFetch(() => json({ code: 0 }));
  assert.equal(await new UgClient(credentials, { fetch }).wxLoginTicket(), '');
});

test('loginResultFrom is buildFromJSON followed by loginResult2Json', () => {
  assert.deepEqual(
    loginResultFrom({
      uid: 'u1',
      name: 'n1',
      loginName: 'l1',
      newAccount: 1,
      needBind: 0,
      accountType: 4,
      token: 'tok',
      age: 23,
      wxOpenID: 'wxo',
    }),
    {
      uid: 'u1',
      name: 'n1',
      loginName: 'l1',
      token: 'tok',
      newAccount: '1',
      accountType: 4,
      wxOpenID: 'wxo',
      age: 23,
    },
  );
  // `optInt` 和 `optString` 分别回退为 0 和 ""；`put(key, null)` 不会放入 `wxOpenID`
  assert.deepEqual(loginResultFrom({ uid: 'u2', name: 'n2' }), {
    uid: 'u2',
    name: 'n2',
    loginName: '',
    token: '',
    newAccount: '0',
    accountType: 0,
    wxOpenID: undefined,
    age: 0,
  });
  // 数字可能以字符串形式到达
  assert.deepEqual(loginResultFrom({ uid: 'u3', name: 'n3', newAccount: '1', accountType: '4', age: '20' }), {
    uid: 'u3',
    name: 'n3',
    loginName: '',
    token: '',
    newAccount: '1',
    accountType: 4,
    wxOpenID: undefined,
    age: 20,
  });
  // 缺少 uid 或 name 时 `getString` 会抛出异常
  assert.throws(() => loginResultFrom({ name: 'no uid' }), UgApiError);
  assert.throws(() => loginResultFrom({ uid: 'no name' }), UgApiError);
});
