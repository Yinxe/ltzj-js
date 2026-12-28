// 对日志器交给 sink 的所有内容中的会话凭据进行脱敏。

/** 其值绝不会以明文交给 sink 的字段名：`head.sid`、`openId`、XSDK 的 `token`、WebSocket 的 `secret` 等。 */
export const DEFAULT_SENSITIVE_KEYS: readonly string[] = [
  'sid',
  'openId',
  'token',
  'secret',
  'key',
  'wxOpenID',
  'password',
];

export type Redactor = (value: unknown) => unknown;

/** 保留首尾各两个字符：`ab…yz`。 */
export function mask(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (text.length <= 4) return '…';
  return `${text.slice(0, 2)}…${text.slice(-2)}`;
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/** 为给定键生成脱敏器，在数组和普通对象的任意深度上以不区分大小写的方式匹配。 */
export function createRedactor(keys: Iterable<string> = DEFAULT_SENSITIVE_KEYS): Redactor {
  const sensitive = new Set([...keys].map((key) => key.toLowerCase()));
  const walk = (value: unknown, ancestors: Set<object>): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (!Array.isArray(value) && !isPlainObject(value)) return value; // 字节、日期、URL……原样传递
    if (ancestors.has(value)) return '[Circular]';
    ancestors.add(value);
    const out: unknown = Array.isArray(value)
      ? value.map((item) => walk(item, ancestors))
      : Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            key,
            sensitive.has(key.toLowerCase()) && item !== null && item !== undefined && item !== ''
              ? mask(item)
              : walk(item, ancestors),
          ]),
        );
    ancestors.delete(value);
    return out;
  };
  return (value) => walk(value, new Set());
}

/** 对默认键做掩码。 */
export const redact: Redactor = createRedactor();

/** 供请求原始值的调用方使用（`--no-redact`）。 */
export const noRedact: Redactor = (value) => value;
