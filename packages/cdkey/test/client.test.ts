import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CDKEY_PROJECT_ID, CdkeyClient, fetchCdkeys, projectUrl } from '../src/client.ts';
import { CdkeyError, type CdkeyErrorKind } from '../src/errors.ts';
import { hang, json, projectAnswer, stubFetch, text, type Responder } from './helpers.ts';

const PROJECT_URL = 'https://runjs.work/transformer/project?id=e73c35';
const NOW = 1_700_000_000_000;

test('projectUrl is the transformer endpoint with the id', () => {
  assert.equal(CDKEY_PROJECT_ID, 'e73c35');
  assert.equal(projectUrl(), PROJECT_URL);
  assert.equal(projectUrl('a b&c'), 'https://runjs.work/transformer/project?id=a%20b%26c');
  assert.equal(
    projectUrl('abc', 'http://127.0.0.1:18080/transformer/project'),
    'http://127.0.0.1:18080/transformer/project?id=abc',
  );
});

test('list reads the project and resolves its codes', async () => {
  const { fetch, calls } = stubFetch(() => projectAnswer());
  const list = await new CdkeyClient({ fetch, now: () => NOW }).list();

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call);
  // 普通 GET：只发送所请求的内容
  assert.equal(call.method, 'GET');
  assert.equal(call.url.href, PROJECT_URL);
  assert.equal(call.headers.get('accept'), 'application/json');
  assert.equal(call.headers.get('if-none-match'), null);

  assert.deepEqual(
    { ...list, codes: list.codes.length },
    {
      codes: 26,
      updatedAt: '2026/12/26',
      rewardKeys: ['钻石', '金币', '体力', '扫荡卡', '银钥匙', '金钥匙', '爆弹', '次级魔方'],
      pageUrl: 'https://runjs.work/projects/e73c35',
      idList: [],
      url: PROJECT_URL,
      fetchedAt: NOW,
    },
  );
});

test('the project and the endpoint are options', async () => {
  const { fetch, calls } = stubFetch(() => projectAnswer());
  await new CdkeyClient({ projectId: 'abc123', baseUrl: 'http://127.0.0.1:18080/transformer/project', fetch }).list();
  assert.equal(calls[0]?.url.href, 'http://127.0.0.1:18080/transformer/project?id=abc123');
});

test('what can go wrong', async () => {
  const project = (source: string) => json({ code: 0, data: { js: { source } } });
  const cases: [Responder, CdkeyErrorKind, number | undefined, RegExp][] = [
    // RunJS 以 HTTP 200 表示拒绝
    [() => json({ code: 1, message: '项目不存在' }), 'source', 1, /项目不存在/],
    [() => json({ code: 2 }), 'source', 2, /code 2/],
    // 不是响应信封、不是项目、也不是文档
    [() => new Response('<!DOCTYPE html><html>RunJS</html>', { status: 200 }), 'parse', undefined, /not JSON/],
    [() => json({ data: {} }), 'parse', undefined, /no code/],
    [() => json({ code: 0, data: { title: 'no js' } }), 'parse', undefined, /no JS source/],
    [() => json({ code: 0, data: { js: { source: '' } } }), 'parse', undefined, /no JS source/],
    [() => project('{not json'), 'parse', undefined, /not JSON/],
    [() => project('{"data":{}}'), 'parse', undefined, /no data list/],
    [() => project('{"data":[{"c":"ok"},{"r":["1"]}]}'), 'parse', undefined, /data\[1\] has no code/],
    // 端点本身
    [() => text('down', 502), 'http', 502, /HTTP 502/],
    [() => text('moved', 404), 'http', 404, /HTTP 404/],
    [() => new Response(null, { status: 304 }), 'http', 304, /HTTP 304/],
    [
      () => {
        throw new TypeError('fetch failed');
      },
      'network',
      undefined,
      /fetch failed/,
    ],
  ];
  for (const [respond, kind, code, message] of cases) {
    const { fetch } = stubFetch(respond);
    await assert.rejects(
      new CdkeyClient({ fetch }).list(),
      (err: unknown) =>
        err instanceof CdkeyError && err.kind === kind && err.code === code && message.test(err.message),
    );
  }
});

test('a request that is not answered in time is a timeout', async () => {
  const { fetch } = stubFetch((call) => hang(call.signal));
  await assert.rejects(
    new CdkeyClient({ fetch, timeoutMs: 20 }).list(),
    (err: unknown) => err instanceof CdkeyError && err.kind === 'timeout' && /within 20 ms/.test(err.message),
  );
});

test('a stopped signal is the caller’s error, as it is', async () => {
  const { fetch } = stubFetch((call) => hang(call.signal));
  const controller = new AbortController();
  const pending = new CdkeyClient({ fetch }).list({ signal: controller.signal });
  const reason = new Error('enough');
  controller.abort(reason);
  // 就是该错误本身，而不是包一层 `CdkeyError`
  await assert.rejects(pending, (err: unknown) => err === reason);
});

test('an answer that breaks off while it is read is a network error', async () => {
  const broken = {
    ok: true,
    status: 200,
    headers: new Headers(),
    text: () => Promise.reject(new TypeError('terminated')),
  } as unknown as Response;
  const { fetch } = stubFetch(() => broken);
  await assert.rejects(
    new CdkeyClient({ fetch }).list(),
    (err: unknown) =>
      err instanceof CdkeyError && err.kind === 'network' && /broke off \(terminated\)/.test(err.message),
  );
});

test('fetchCdkeys reads the default project in one step', async () => {
  const { fetch, calls } = stubFetch(() => projectAnswer());
  const list = await fetchCdkeys({ fetch, now: () => NOW });
  assert.equal(calls[0]?.url.href, PROJECT_URL);
  assert.equal(list.codes.length, 26);
  assert.equal(list.fetchedAt, NOW);
});
