// The account system end to end through app.request(): registration with a code from the dev
// mailer, login, the session cookie, and who may call the admin route. No port, no network.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, verifyPassword } from '../server/auth.ts';
import { EventBus } from '../server/events.ts';
import { createApp, type AppOptions } from '../server/index.ts';
import { createMailer } from '../server/mailer.ts';
import type { ApiError, AuthResult, MeResult, RequestCodeResult, UsersResult } from '../shared/schemas.ts';

type Reply<T> = { status: number; body: T; cookie?: string };

/** The app with a dev mailer (codes come back as devCode) and a log collector. */
function setup(options: Partial<AppOptions> = {}) {
  const bus = new EventBus();
  const lines: string[] = [];
  const note = (line: string): number => lines.push(line);
  const app = createApp({ bus, log: note, mailer: createMailer({}, note), ...options });
  const post = async <T>(url: string, body?: unknown, cookie?: string): Promise<Reply<T>> => {
    const response = await app.request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie !== undefined ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as T, cookie: sessionCookie(response) };
  };
  const get = async <T>(url: string, cookie?: string): Promise<Reply<T>> => {
    const response = await app.request(url, { headers: cookie !== undefined ? { cookie } : {} });
    return { status: response.status, body: (await response.json()) as T, cookie: sessionCookie(response) };
  };
  return { app, bus, lines, post, get };
}

/** The `ltzj_session=…` part of what the server told the browser to store, if any. */
function sessionCookie(response: Response): string | undefined {
  return response.headers.get('set-cookie')?.split(';')[0];
}

/** A code that surely differs from the one the dev mailer handed out. */
const wrongCode = (code: string): string => (code === '999999' ? '000000' : '999999');

type Post = <T>(url: string, body?: unknown, cookie?: string) => Promise<Reply<T>>;

/** request-code + register, the happy path; returns the register answer and the session cookie. */
async function registerUser(
  post: Post,
  email: string,
  password = 'password-123',
  name?: string,
): Promise<{ status: number; body: AuthResult | ApiError; cookie?: string; devCode?: string }> {
  const code = await post<RequestCodeResult>('/api/auth/request-code', { email });
  if (code.status !== 200) return { status: code.status, body: code.body as unknown as ApiError };
  const register = await post<AuthResult | ApiError>('/api/auth/register', {
    email,
    code: (code.body as RequestCodeResult).devCode,
    password,
    ...(name === undefined ? {} : { name }),
  });
  return { ...register, devCode: (code.body as RequestCodeResult).devCode };
}

test('passwords: scrypt with a salt, verified without leaking through a wrong password', async () => {
  const stored = await hashPassword('correct horse');
  assert.match(stored, /^s2:[0-9a-f]{32}:[0-9a-f]{128}$/);
  assert.equal(await verifyPassword('correct horse', stored), true);
  assert.equal(await verifyPassword('Correct horse', stored), false);
  assert.equal(await verifyPassword('correct horse', 'not-a-hash'), false);
});

test('request-code: only @qq.com, and not twice within a minute', async () => {
  const { post, lines } = setup();
  for (const email of ['user@163.com', 'user@mail.qq.com', 'not-an-email']) {
    const reply = await post<ApiError>('/api/auth/request-code', { email });
    assert.equal(reply.status, 400, email);
    assert.equal(reply.body.error, 'invalid request body');
    assert.ok(Array.isArray(reply.body.issues) && reply.body.issues.length > 0);
  }
  const first = await post<RequestCodeResult>('/api/auth/request-code', { email: ' Reader@QQ.Com ' });
  assert.equal(first.status, 200);
  assert.match(first.body.devCode ?? '', /^\d{6}$/);
  assert.equal(first.body.ttlSeconds, 600);
  assert.equal(first.body.resendAfter, 60);
  assert.ok(lines.some((line) => line.includes('reader@qq.com 的注册验证码')), lines.join('\n'));
  const second = await post<ApiError>('/api/auth/request-code', { email: 'reader@qq.com' });
  assert.equal(second.status, 429);
  assert.match(second.body.error, /秒后再试/);
});

test('register: a wrong code is rejected five times at most, then even the right one is stale', async () => {
  const { post } = setup();
  const email = 'reader@qq.com';
  const code = await post<RequestCodeResult>('/api/auth/request-code', { email });
  const right = (code.body as RequestCodeResult).devCode as string;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const reply = await post<ApiError>('/api/auth/register', { email, code: wrongCode(right), password: 'password-123' });
    assert.equal(reply.status, 400, `attempt ${attempt}`);
    assert.equal(reply.body.error, '验证码不对，请核对后重试');
  }
  const after = await post<ApiError>('/api/auth/register', { email, code: right, password: 'password-123' });
  assert.equal(after.status, 400);
  assert.equal(after.body.error, '验证码已过期，请重新获取');
});

test('register: the first user is admin, the second is not, a repeat email is a 409', async () => {
  const { post, get } = setup();
  const first = await registerUser(post, 'First@QQ.com', 'password-123', '阿明');
  assert.equal(first.status, 200);
  const user = (first.body as AuthResult).user;
  assert.equal(user.role, 'admin');
  assert.equal(user.email, 'first@qq.com');
  assert.equal(user.name, '阿明');
  assert.ok(user.createdAt > 0);
  assert.equal(JSON.stringify(first.body).includes('password'), false, 'no hash material reaches the client');
  assert.ok(first.cookie?.startsWith('ltzj_session='), 'the session cookie is set');
  assert.ok((first.cookie?.length ?? 0) > 'ltzj_session='.length + 20, 'the cookie carries a real token');

  const second = await registerUser(post, 'second@qq.com');
  assert.equal(second.status, 200);
  assert.equal((second.body as AuthResult).user.role, 'user');
  assert.equal((second.body as AuthResult).user.name, 'second', 'the name defaults to the email local part');

  const repeat = await registerUser(post, 'first@qq.com');
  assert.equal(repeat.status, 409);

  const me = await get<MeResult>('/api/auth/me', first.cookie);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'first@qq.com');
  assert.equal(JSON.stringify(me.body).includes('password'), false, 'no hash material reaches the client');
});

test('register: only what the schema allows, and the configured admin email wins', async () => {
  const { post } = setup({ adminEmail: 'boss@qq.com' });
  for (const body of [
    { email: 'someone@163.com', code: '123456', password: 'password-123' },
    { email: 'someone@qq.com', code: '12345', password: 'password-123' },
    { email: 'someone@qq.com', code: '123456', password: 'short' },
    { email: 'someone@qq.com', code: '123456' },
  ]) {
    const reply = await post<ApiError>('/api/auth/register', body);
    assert.equal(reply.status, 400, JSON.stringify(body));
  }
  const boss = await registerUser(post, 'boss@qq.com');
  assert.equal(boss.status, 200);
  assert.equal((boss.body as AuthResult).user.role, 'admin', 'the configured email is admin, first or not');
  const other = await registerUser(post, 'someone@qq.com');
  assert.equal((other.body as AuthResult).user.role, 'user', 'everyone else is not');
});

test('login: a wrong password and an unknown email look the same; the email case does not matter', async () => {
  const { post, get } = setup();
  await registerUser(post, 'User@QQ.com');
  const bad = await post<ApiError>('/api/auth/login', { email: 'user@qq.com', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error, '邮箱或密码不对');
  const unknown = await post<ApiError>('/api/auth/login', { email: 'nobody@qq.com', password: 'password-123' });
  assert.equal(unknown.status, 401);
  const good = await post<AuthResult>('/api/auth/login', { email: 'USER@qq.com', password: 'password-123' });
  assert.equal(good.status, 200);
  assert.equal(good.body.user.email, 'user@qq.com');
  assert.ok(good.cookie?.startsWith('ltzj_session='));
  const me = await get<MeResult>('/api/auth/me', good.cookie);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'user@qq.com');
});

test('me: anonymous is a 401; several sessions live next to each other; logout ends one', async () => {
  const { post, get } = setup();
  const anonymous = await get<ApiError>('/api/auth/me');
  assert.equal(anonymous.status, 401);

  const first = await registerUser(post, 'first@qq.com');
  const second = await post<AuthResult>('/api/auth/login', { email: 'first@qq.com', password: 'password-123' });
  assert.ok(first.cookie !== undefined && second.cookie !== undefined);
  assert.notEqual(first.cookie, second.cookie, 'every login mints its own token');

  for (const cookie of [first.cookie, second.cookie]) {
    const me = await get<MeResult>('/api/auth/me', cookie);
    assert.equal(me.status, 200);
  }

  const logout = await post<{ ok: true }>('/api/auth/logout', undefined, first.cookie);
  assert.equal(logout.status, 200);
  assert.ok(logout.cookie?.startsWith('ltzj_session='), 'the browser is told to drop the cookie');
  const after = await get<ApiError>('/api/auth/me', first.cookie);
  assert.equal(after.status, 401, 'that session is gone');
  const kept = await get<MeResult>('/api/auth/me', second.cookie);
  assert.equal(kept.status, 200, 'the other session is untouched');
});

test('admin/users: anonymous 401, plain user 403, admin sees the list without hashes', async () => {
  const { get, post } = setup();
  const admin = await registerUser(post, 'admin@qq.com'); // first user → admin
  const plain = await registerUser(post, 'plain@qq.com'); // second → user
  assert.ok(admin.cookie !== undefined && plain.cookie !== undefined);

  const anonymous = await get<ApiError>('/api/admin/users');
  assert.equal(anonymous.status, 401);
  const denied = await get<ApiError>('/api/admin/users', plain.cookie);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error, '需要管理员角色');

  const list = await get<UsersResult>('/api/admin/users', admin.cookie);
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.users.map((user) => ({ email: user.email, role: user.role })),
    [
      { email: 'admin@qq.com', role: 'admin' },
      { email: 'plain@qq.com', role: 'user' },
    ],
  );
  assert.equal(JSON.stringify(list.body).includes('password'), false, 'no hash material reaches the client');
});
