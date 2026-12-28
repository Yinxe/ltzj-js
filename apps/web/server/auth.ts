// 账号系统的密码学部分：密码哈希、会话令牌、验证码。
// 这里全部使用 `node:crypto`——无需额外依赖。

import {
  createHash,
  randomBytes,
  randomInt,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 64;

/**
 * 形如 `s2:<salt hex>:<hash hex>` 的密码哈希。使用 scrypt 默认参数；
 * 前缀为将来切换到其它方案留出空间，而不会使旧哈希失效。
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LENGTH);
  return `s2:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split(':');
  if (scheme !== 's2' || saltHex === undefined || hashHex === undefined) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== KEY_LENGTH) return false;
  const actual = await scrypt(password, salt, KEY_LENGTH);
  return timingSafeEqual(actual, expected);
}

/** 写入会话 Cookie 的不透明值。只存储其哈希。 */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** 注册时必须提供的 6 位验证码。 */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** 代替验证码或令牌存储的内容：裸 sha256，足以防止直接读取数据库泄露。 */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
