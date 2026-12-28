// 无依赖的日志器：记录先脱敏一次，然后交给每个需要该级别的 sink。
// 外部日志器（pino、winston 等）可作为 `Sink` 接入。

export type LevelName = 'trace' | 'debug' | 'info' | 'warn' | 'error';
export type LogLevel = LevelName | 'silent';

export const LEVEL_ORDER: Readonly<Record<LogLevel, number>> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  silent: Number.POSITIVE_INFINITY,
};

export const LEVEL_NAMES: readonly LevelName[] = ['trace', 'debug', 'info', 'warn', 'error'];

export interface LogRecord {
  /** 本地时间，`Date.now()`。 */
  time: number;
  level: LevelName;
  /** 记录日志的模块：`auth`、`heartbeat`、`notice`、`net` 等。 */
  scope: string;
  /** 发生的事情：`request`、`response`、`error`、`login.step`、`heartbeat.tick` 等。 */
  event: string;
  message: string;
  /** 已经脱敏。 */
  data?: Record<string, unknown>;
  durationMs?: number;
}

export interface LogFields {
  event?: string;
  /** 在任意 sink 看到之前由日志器完成脱敏。 */
  data?: Record<string, unknown>;
  durationMs?: number;
}

export type LogMethod = (message: string, fields?: LogFields) => void;

export type Sink = (record: LogRecord) => void;

export interface Logger {
  /** 所有 sink 中最低的接收级别。 */
  readonly level: LogLevel;
  readonly scope: string;
  trace: LogMethod;
  debug: LogMethod;
  info: LogMethod;
  warn: LogMethod;
  error: LogMethod;
  /** 为某个模块创建的日志器：其记录的 `scope` 会追加在当前 scope 之后。 */
  child(scope: string): Logger;
  /** 用于跟随日志器默认级别的 sink 的级别。 */
  setLevel(level: LogLevel): void;
}

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === 'string' && value in LEVEL_ORDER;
}

/** `'debug'`、`'warn'`、`'silent'` 等，或首字母 `'d'` / `'err'`；其他值返回 undefined。 */
export function parseLogLevel(value: string): LogLevel | undefined {
  const text = value.trim().toLowerCase();
  if (isLogLevel(text)) return text;
  if (text === 'd') return 'debug';
  if (text === 'i') return 'info';
  if (text === 'w') return 'warn';
  if (text === 'e' || text === 'err') return 'error';
  if (text === 't') return 'trace';
  return undefined;
}
