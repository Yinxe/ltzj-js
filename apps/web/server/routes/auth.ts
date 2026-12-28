// 账号路由：通过邮件验证码注册、登录、登出，以及会话 Cookie 属于谁。
// 会话在服务端永不过期——只有登出才会结束它。

import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { Hono, type Context } from 'hono';
import type { z } from 'zod';
import {
  loginInput,
  registerInput,
  requestCodeInput,
  type ApiError,
  type AuthResult,
  type MeResult,
  type RequestCodeResult,
  type User,
} from '../../shared/schemas.ts';
import { hashPassword, newCode, randomToken, sha256, verifyPassword } from '../auth.ts';
import type { Mailer } from '../mailer.ts';
import { SESSION_COOKIE, type AppEnv } from '../middleware.ts';
import { CODE_RESEND_AFTER_SECONDS, CODE_TTL_SECONDS, type Store } from '../store.ts';

/** 一年。服务端会保留会话直到登出；Cookie 才是最终让它被遗忘的地方。 */
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export interface AuthRouteOptions {
  store: Store;
  mailer: Mailer;
  /** 设置后，该邮箱注册为管理员；否则第一个用户成为管理员。 */
  adminEmail?: string;
}

export function authRoute(options: AuthRouteOptions): Hono<AppEnv> {
  const { store, mailer, adminEmail } = options;
  return (
    new Hono<AppEnv>()
      // 请求验证码：按邮箱限流，交给 mailer 发送，并（在开发模式下）在应答中回显
      .post('/request-code', async (c) => {
        const body = await parse(c, requestCodeInput);
        if (!body.ok) return body.response;
        const { email } = body.data;
        const code = newCode();
        const requested = store.requestCode({ email, codeHash: sha256(code), now: Date.now() });
        if (!requested.ok) {
          return c.json<ApiError>({ error: `获取太频繁，请 ${requested.retryAfterSeconds} 秒后再试` }, 429);
        }
        await mailer.sendCode(email, code);
        const result: RequestCodeResult = {
          ok: true,
          ttlSeconds: CODE_TTL_SECONDS,
          resendAfter: CODE_RESEND_AFTER_SECONDS,
        };
        if (mailer.mode === 'dev') result.devCode = code;
        return c.json<RequestCodeResult>(result);
      })
      // 注册：先校验验证码，再创建账号；第一个用户（或已配置的邮箱）成为管理员
      .post('/register', async (c) => {
        const body = await parse(c, registerInput);
        if (!body.ok) return body.response;
        const { email, code, password, name } = body.data;
        if (store.userByEmail(email) !== undefined) {
          return c.json<ApiError>({ error: '该邮箱已注册，直接登录就好' }, 409);
        }
        const consumption = store.consumeCode({ email, codeHash: sha256(code), now: Date.now() });
        if (consumption === 'expired') return c.json<ApiError>({ error: '验证码已过期，请重新获取' }, 400);
        if (consumption === 'wrong') return c.json<ApiError>({ error: '验证码不对，请核对后重试' }, 400);
        const user = store.createUser({
          email,
          name: name ?? email.split('@')[0] ?? email,
          passwordHash: await hashPassword(password),
          role: store.roleFor(email, adminEmail),
          now: Date.now(),
        });
        return c.json<AuthResult>(withSession(c, store, user));
      })
      // 登录：邮箱错误与密码错误返回同一个应答
      .post('/login', async (c) => {
        const body = await parse(c, loginInput);
        if (!body.ok) return body.response;
        const { email, password } = body.data;
        const stored = store.userByEmail(email);
        if (stored === undefined || !(await verifyPassword(password, stored.passwordHash))) {
          return c.json<ApiError>({ error: '邮箱或密码不对' }, 401);
        }
        const { passwordHash: _hash, ...user } = stored;
        return c.json<AuthResult>(withSession(c, store, user));
      })
      // 登出：会话行被删除，浏览器忘记 Cookie
      .post('/logout', (c) => {
        const token = getCookie(c, SESSION_COOKIE);
        if (token !== undefined) store.deleteSession(sha256(token));
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json<{ ok: true }>({ ok: true });
      })
      // 我是谁：匿名请求返回 401，有效会话 Cookie 返回用户
      .get('/me', (c) => {
        const user = c.get('user');
        if (user === undefined) return c.json<ApiError>({ error: '未登录' }, 401);
        return c.json<MeResult>({ user });
      })
  );
}

/** 为该用户签发会话、设置 Cookie，并返回应答体。 */
function withSession(c: Context<AppEnv>, store: Store, user: User): AuthResult {
  const token = randomToken();
  store.createSession({ tokenHash: sha256(token), userId: user.id, now: Date.now() });
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
  return { ok: true, user };
}

/** 用 zod schema 校验 JSON 请求体——或者返回 400 应答，此时不再执行其它操作。 */
type ParsedBody<T> = { ok: true; data: T } | { ok: false; response: Response };

async function parse<T extends z.ZodType>(c: Context, schema: T): Promise<ParsedBody<z.output<T>>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    // 完全不是 JSON 的请求体是客户端的错误，不是内部错误
    return { ok: false, response: c.json<ApiError>({ error: 'invalid JSON body' }, 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400),
    };
  }
  return { ok: true, data: parsed.data };
}
