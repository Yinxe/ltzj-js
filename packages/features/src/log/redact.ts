// Redaction of session credentials in everything a logger hands to its sinks.

/** Field names whose values never reach a sink in clear: `head.sid`, `openId`, XSDK `token`, the WebSocket `secret`, … */
export const DEFAULT_SENSITIVE_KEYS: readonly string[] = ['sid', 'openId', 'token', 'secret', 'key', 'wxOpenID', 'password'];

export type Redactor = (value: unknown) => unknown;

/** Keeps the first and last two characters: `ab…yz`. */
export function mask(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (text.length <= 4) return '…';
  return `${text.slice(0, 2)}…${text.slice(-2)}`;
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/** A redactor for the given keys, matched case-insensitively at any depth of arrays and plain objects. */
export function createRedactor(keys: Iterable<string> = DEFAULT_SENSITIVE_KEYS): Redactor {
  const sensitive = new Set([...keys].map((key) => key.toLowerCase()));
  const walk = (value: unknown, ancestors: Set<object>): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (!Array.isArray(value) && !isPlainObject(value)) return value; // bytes, dates, URLs…: passed through as they are
    if (ancestors.has(value)) return '[Circular]';
    ancestors.add(value);
    const out: unknown = Array.isArray(value)
      ? value.map((item) => walk(item, ancestors))
      : Object.fromEntries(Object.entries(value).map(([key, item]) => [
        key,
        sensitive.has(key.toLowerCase()) && item !== null && item !== undefined && item !== '' ? mask(item) : walk(item, ancestors),
      ]));
    ancestors.delete(value);
    return out;
  };
  return (value) => walk(value, new Set());
}

/** Masks the default keys. */
export const redact: Redactor = createRedactor();

/** For callers that asked for the raw values (`--no-redact`). */
export const noRedact: Redactor = (value) => value;
