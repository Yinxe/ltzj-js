// What the client and the server agree on: the request bodies with their rules, and the shapes of the
// JSON answers. The client imports the types only (`import type`), so zod stays on the server.

import type { Zone } from '@ltzj/protocol';
import { z } from 'zod';

/** `POST /api/echo` */
export const echoInput = z.object({ message: z.string().trim().min(1).max(200) });
export type EchoInput = z.infer<typeof echoInput>;

// ── accounts ─────────────────────────────────────────────────────────────────

/** Registration only accepts QQ addresses: exactly the `@qq.com` domain, no subdomains. */
export const qqEmail = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => /^[^@\s]+@qq\.com$/.test(value), { error: '仅支持 @qq.com 邮箱' });

/** `POST /api/auth/request-code` */
export const requestCodeInput = z.object({ email: qqEmail });
export type RequestCodeInput = z.infer<typeof requestCodeInput>;

/** `POST /api/auth/register`: the code came from `POST /api/auth/request-code`. */
export const registerInput = z.object({
  email: qqEmail,
  code: z.string().trim().regex(/^\d{6}$/, { error: '验证码是 6 位数字' }),
  password: z.string().min(8, { error: '密码至少 8 位' }).max(72),
  name: z.string().trim().min(1).max(30).optional(),
});
export type RegisterInput = z.infer<typeof registerInput>;

/** `POST /api/auth/login`. The email is not restricted here; an unknown one is just a 401. */
export const loginInput = z.object({
  email: z.string().trim().toLowerCase().min(3).max(320),
  password: z.string().min(1).max(72),
});
export type LoginInput = z.infer<typeof loginInput>;

export type UserRole = 'admin' | 'user';

/** A console account. The password hash never leaves the server. */
export interface User {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  /** Unix ms. */
  createdAt: number;
}

/** `POST /api/auth/request-code`. */
export interface RequestCodeResult {
  ok: true;
  /** The code stays valid for this many seconds. */
  ttlSeconds: number;
  /** Ask for the next code after this many seconds. */
  resendAfter: number;
  /**
   * Only present when SMTP is not configured (development): the code itself, so a local run
   * works without a mailbox. Configure `LTZJ_WEB_SMTP_*` in production and this goes away.
   */
  devCode?: string;
}

/** `POST /api/auth/register` and `POST /api/auth/login`; the session cookie is set alongside. */
export interface AuthResult {
  ok: true;
  user: User;
}

/** `GET /api/auth/me` without a session is a 401; with one, this. */
export interface MeResult {
  user: User;
}

/** `GET /api/admin/users`, which only admins may call. */
export interface UsersResult {
  users: User[];
}

/** `GET /api/health` */
export interface Health {
  ok: true;
  /** When the process started, Unix ms. */
  startedAt: number;
  uptimeSeconds: number;
  pid: number;
  node: string;
}

/** `GET /api/zones`: `cfg_zone_data` of the packaged catalog; nothing goes over the network. */
export interface Zones {
  releaseZone: number;
  clientVersion: string;
  buildVersion: number;
  zones: Zone[];
}

/** One event of `GET /api/events`: the SSE `event` is `kind`, the SSE `id` is `id`. */
export interface ServerEvent<T = unknown> {
  id: number;
  kind: string;
  /** Unix ms. */
  at: number;
  data: T;
}

/** `kind: "request"`: one API call that was answered. */
export interface RequestEventData {
  method: string;
  path: string;
  status: number;
  durationMs: number;
}

/** `kind: "echo"` */
export interface EchoEventData {
  message: string;
}

/** The body of every error answer. */
export interface ApiError {
  error: string;
  /** The zod issues of a request body that did not validate. */
  issues?: unknown[];
}
