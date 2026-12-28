import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { EventBus } from '../server/events.ts';
import { createApp, type AppOptions } from '../server/index.ts';
import type { ApiError, AuthResult, Health, RequestCodeResult, ServerEvent, User } from '../shared/schemas.ts';

/** The app with a bus and a log line collector the test can look at; no port, no network. */
function setup(options: Partial<AppOptions> = {}) {
  const bus = new EventBus();
  const lines: string[] = [];
  const app = createApp({ bus, log: (line: string) => lines.push(line), ...options });
  const get = async <T>(url: string, cookie?: string): Promise<T> => {
    const response = await app.request(url, { headers: cookie === undefined ? {} : { cookie } });
    assert.equal(response.status, 200, `${url}: ${response.status}`);
    return response.json() as Promise<T>;
  };
  const post = async <T>(url: string, body: unknown, cookie?: string): Promise<{ status: number; body: T }> => {
    const response = await app.request(url, {
      method: 'POST',
      headers: {
        ...(cookie === undefined ? {} : { cookie }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
  /** request-code + register through the API; the first registered user is admin. */
  const register = async (email: string, name?: string): Promise<{ user: User; cookie: string }> => {
    const code = await post<RequestCodeResult>('/api/auth/request-code', { email });
    assert.equal(code.status, 200);
    const response = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        code: code.body.devCode,
        password: 'password-123',
        ...(name === undefined ? {} : { name }),
      }),
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as AuthResult;
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie !== undefined);
    return { user: body.user, cookie };
  };
  return { app, bus, lines, get, post, register };
}

test('GET /api/health: ok, with the process and its uptime', async () => {
  const { get } = setup();
  const health = await get<Health>('/api/health');
  assert.equal(health.ok, true);
  assert.equal(health.pid, process.pid);
  assert.equal(health.node, process.versions.node);
  assert.ok(health.startedAt > 0 && health.startedAt <= Date.now());
  assert.ok(health.uptimeSeconds >= 0);
});

test('POST /api/echo: only admins may broadcast; a valid body is given back', async () => {
  const { post, bus, lines, register, app } = setup();
  const admin = await register('admin@qq.com');
  const plain = await register('plain@qq.com');
  assert.equal((await app.request('/api/echo', { method: 'POST' })).status, 401);
  assert.equal((await post<ApiError>('/api/echo', { message: 'hello' }, plain.cookie)).status, 403);

  const seen: string[] = [];
  const after = bus.pastEvents().at(-1)?.id ?? 0;
  bus.subscribe((event) => seen.push(`${event.kind}:${String((event.data as { message?: string }).message)}`), after);
  const { status, body } = await post<{ ok: true; event: ServerEvent<{ message: string }> }>(
    '/api/echo',
    { message: '  hello  ' },
    admin.cookie,
  );
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.event.kind, 'echo');
  assert.equal(body.event.data.message, 'hello', 'whitespace is trimmed by the schema');
  assert.equal(seen[0], 'echo:hello', 'the echo is the first event; the request log follows with its own');
  assert.ok(seen.some((line) => line.startsWith('request:')), 'the answered request is broadcast too');
  assert.ok(lines.some((line) => line.startsWith('POST /api/echo 200')), `one line per request: ${JSON.stringify(lines)}`);
});

test('POST /api/echo: what does not validate is a 400 with the issues, and is not broadcast', async () => {
  const { post, bus, register } = setup();
  const admin = await register('admin@qq.com');
  let echoes = 0;
  bus.subscribe((event) => {
    if (event.kind === 'echo') echoes += 1;
  });
  for (const body of [{ message: '' }, { message: 'x'.repeat(201) }, { message: 42 }, {}, { text: 'no such field' }]) {
    const { status, body: error } = await post<ApiError>('/api/echo', body, admin.cookie);
    assert.equal(status, 400, JSON.stringify(body));
    assert.equal(error.error, 'invalid request body');
    assert.ok(Array.isArray(error.issues) && error.issues.length > 0, 'the issues say what is wrong');
  }
  const missing = await post<ApiError>('/api/echo', undefined, admin.cookie);
  assert.equal(missing.status, 400, 'no body at all');
  assert.equal(echoes, 0, 'nothing was published');
});

test('an unknown API path is a JSON 404; the request log leaves the event stream out', async () => {
  const { app, bus, lines } = setup();
  const kinds: string[] = [];
  bus.subscribe((event) => kinds.push(event.kind));
  const response = await app.request('/api/nope');
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('content-type')?.includes('application/json'), true);
  assert.deepEqual(await response.json(), { error: 'not found' });
  await app.request('/api/events', { method: 'POST' });
  await app.request('/api');
  assert.ok(lines.some((line) => line.startsWith('GET /api/nope 404')), `logged: ${JSON.stringify(lines)}`);
  assert.deepEqual(kinds, ['request', 'request'], '/api/nope and /api: the stream path itself is not reported');
});

test('without a client directory only the API answers', async () => {
  const { app } = setup();
  const response = await app.request('/game');
  assert.equal(response.status, 404);
  assert.equal(await response.text(), 'Not Found');
});

test('with a client directory: the files, long-lived under /assets/, and index.html for every page', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ltzj-web-'));
  try {
    mkdirSync(path.join(dir, 'assets'));
    const index = '<!doctype html><html><title>ltzj web</title><div id="root"></div></html>';
    writeFileSync(path.join(dir, 'index.html'), index);
    writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log("app")');
    const { app, bus, lines } = setup({ staticDir: dir });
    const events: string[] = [];
    bus.subscribe((event) => events.push(String((event.data as { path?: string }).path)));

    const home = await app.request('/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(home.headers.get('cache-control'), 'no-cache');
    assert.equal(await home.text(), index);

    const page = await app.request('/game');
    assert.equal(page.status, 200, 'the page of a single-page app is index.html');
    assert.equal(await page.text(), index);

    const asset = await app.request('/assets/app-abc123.js');
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(await asset.text(), 'console.log("app")');

    const head = await app.request('/', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(index)));

    const missingAsset = await app.request('/assets/missing.js');
    assert.equal(missingAsset.status, 200, 'falls back to index.html like any other page');
    assert.equal(await missingAsset.text(), index);

    const traversal = await app.request('/..%2f..%2fpackage.json');
    assert.equal(await traversal.text(), index, 'a path out of the directory is not served');

    const api = await app.request('/api/nope');
    assert.equal(api.status, 404, 'an unknown API path stays a JSON 404');
    assert.deepEqual(await api.json(), { error: 'not found' });

    assert.ok(lines.some((line) => line.startsWith('GET /game 200')), `every request is logged: ${JSON.stringify(lines)}`);
    assert.deepEqual(events, ['/api/nope'], 'only API calls are broadcast; pages and assets stay out of the event stream');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a missing client directory is the same as none', async () => {
  const { app } = setup({ staticDir: path.join(tmpdir(), 'ltzj-web-does-not-exist') });
  const response = await app.request('/game');
  assert.equal(response.status, 404);
});

/** Reads server-sent events from a response until `count` of them are in; comments are left out. */
async function readEvents(response: Response, count: number): Promise<Array<{ event?: string; id?: string; data: string }>> {
  assert.ok(response.body, 'the stream has a body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const events: Array<{ event?: string; id?: string; data: string }> = [];
  const take = (): void => {
    let boundary = text.indexOf('\n\n');
    while (boundary >= 0) {
      const block = text.slice(0, boundary);
      text = text.slice(boundary + 2);
      boundary = text.indexOf('\n\n');
      if (block.startsWith(':')) continue;
      const event: { event?: string; id?: string; data: string } = { data: '' };
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event.event = line.slice(6).trim();
        else if (line.startsWith('id:')) event.id = line.slice(3).trim();
        else if (line.startsWith('data:')) event.data += line.slice(5).trim();
      }
      events.push(event);
    }
  };
  while (events.length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    take();
  }
  await reader.cancel();
  return events;
}

test('GET /api/events: admins only; ready first, then every event; a reconnect gets what it missed', async () => {
  const { app, bus, register } = setup();
  const admin = await register('admin@qq.com');
  const plain = await register('plain@qq.com');
  assert.equal((await app.request('/api/events')).status, 401);
  assert.equal((await app.request('/api/events', { headers: { cookie: plain.cookie } })).status, 403);
  const base = bus.pastEvents().at(-1)?.id ?? 0;

  const first = await app.request('/api/events', {
    headers: { cookie: admin.cookie, 'Last-Event-ID': String(base) },
  });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'text/event-stream');
  assert.equal((await readEvents(first, 1))[0]?.event, 'ready');

  const live = await app.request('/api/events', {
    headers: { cookie: admin.cookie, 'Last-Event-ID': String(base) },
  });
  const reading = readEvents(live, 2);
  await new Promise((resolve) => setImmediate(resolve));
  bus.publish('echo', { message: 'one' });
  bus.publish('request', { status: 200 });
  const events = await reading;
  assert.deepEqual(events.map((event) => event.event), ['ready', 'echo']);
  assert.equal(JSON.parse(events[1]!.data).data.message, 'one');

  // a reconnect with Last-Event-ID base+1 already has the echo: the request is what it missed.
  // The missed events are replayed before the ready note goes out.
  const reconnect = await app.request('/api/events', {
    headers: { cookie: admin.cookie, 'Last-Event-ID': String(base + 1) },
  });
  const caughtUp = await readEvents(reconnect, 2);
  assert.deepEqual(caughtUp.map((event) => [event.event, event.id]), [
    ['request', String(base + 2)], ['ready', undefined],
  ], 'after the echo: the request; the echo was already delivered');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(bus.listenerCount, 0, `listeners left behind: ${bus.listenerCount}`);
});

test('GET /api/game/events: signed-in users only get their own account events', async () => {
  const { app, bus, register } = setup();
  const admin = await register('admin@qq.com');
  const bob = await register('bob@qq.com');
  assert.equal((await app.request('/api/game/events')).status, 401);

  const live = await app.request('/api/game/events', { headers: { cookie: bob.cookie } });
  assert.equal(live.status, 200);
  const reading = readEvents(live, 3);
  await new Promise((resolve) => setImmediate(resolve));
  bus.publish('echo', { message: 'global' });
  bus.publish('qr', { id: 'admin-qr' }, { ownerId: admin.user.id });
  bus.publish('qr', { id: 'bob-qr' }, { ownerId: bob.user.id });
  bus.publish('account', { action: 'online', accountId: 9 }, { ownerId: bob.user.id });
  const events = await reading;
  assert.deepEqual(events.map((event) => event.event), ['ready', 'qr', 'account']);
  assert.deepEqual(events.slice(1).map((event) => JSON.parse(event.data).data.id ?? JSON.parse(event.data).data.accountId), [
    'bob-qr', 9,
  ], 'global and other users\' events stay off the game stream');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(bus.listenerCount, 0, `listeners left behind: ${bus.listenerCount}`);
});
