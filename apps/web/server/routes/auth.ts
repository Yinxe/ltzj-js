// The account routes: registration with a mailed verification code, login, logout, and who the
// session cookie belongs to. The session itself never expires server-side — only logout ends it.

import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  loginInput,
  registerInput,
  requestCodeInput,
  type ApiError,
  type AuthResult,
  type LoginInput,
  type MeResult,
  type RegisterInput,
  type RequestCodeResult,
  type User,
} from '../../shared/schemas.ts';
import { hashPassword, newCode, randomToken, sha256, verifyPassword } from '../auth.ts';
import type { Mailer } from '../mailer.ts';
import { SESSION_COOKIE, type AppEnv } from '../middleware.ts';
import { CODE_RESEND_AFTER_SECONDS, CODE_TTL_SECONDS, type UserStore } from '../store.ts';

/** A year. The server keeps the session until logout; the cookie is what eventually forgets it. */
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export interface AuthRouteOptions {
  store: UserStore;
  mailer: Mailer;
  /** When set, this email registers as admin; otherwise the first user does. */
  adminEmail?: string;
}

export function authRoute(options: AuthRouteOptions): Hono<AppEnv> {
  const { store, mailer, adminEmail } = options;
  return new Hono<AppEnv>()
    // ask for a code: throttled per email, handed to the mailer, and (in dev) echoed in the answer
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
      const result: RequestCodeResult = { ok: true, ttlSeconds: CODE_TTL_SECONDS, resendAfter: CODE_RESEND_AFTER_SECONDS };
      if (mailer.mode === 'dev') result.devCode = code;
      return c.json<RequestCodeResult>(result);
    })
    // register: code checked first, then the account; the first user (or the configured email) is admin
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
    // login: one answer for a bad email and a bad password alike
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
    // logout: the session row is gone, the browser forgets the cookie
    .post('/logout', (c) => {
      const token = getCookie(c, SESSION_COOKIE);
      if (token !== undefined) store.deleteSession(sha256(token));
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json<{ ok: true }>({ ok: true });
    })
    // who am I: 401 for anonymous requests, the user for a valid session cookie
    .get('/me', (c) => {
      const user = c.get('user');
      if (user === undefined) return c.json<ApiError>({ error: '未登录' }, 401);
      return c.json<MeResult>({ user });
    });
}

/** Issues a session for that user, sets the cookie, and returns the answer body. */
function withSession(c: Context<AppEnv>, store: UserStore, user: User): AuthResult {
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

/** The JSON body run through a zod schema — or the 400 answer, in which case nothing else happens. */
type ParsedBody<T> = { ok: true; data: T } | { ok: false; response: Response };

async function parse<T extends z.ZodType>(c: Context, schema: T): Promise<ParsedBody<z.output<T>>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    // a body that is not JSON at all is the client's mistake, not an internal error
    return { ok: false, response: c.json<ApiError>({ error: 'invalid JSON body' }, 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, response: c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400) };
  }
  return { ok: true, data: parsed.data };
}
