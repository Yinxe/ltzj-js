// A logger without dependencies: records are redacted once, then handed to every sink that wants
// their level. External loggers (pino, winston, …) plug in as a `Sink`.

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
  /** Local time, `Date.now()`. */
  time: number;
  level: LevelName;
  /** The module that logged: `auth`, `heartbeat`, `notice`, `net`, … */
  scope: string;
  /** What happened: `request`, `response`, `error`, `login.step`, `heartbeat.tick`, … */
  event: string;
  message: string;
  /** Already redacted. */
  data?: Record<string, unknown>;
  durationMs?: number;
}

export interface LogFields {
  event?: string;
  /** Redacted by the logger before any sink sees it. */
  data?: Record<string, unknown>;
  durationMs?: number;
}

export type LogMethod = (message: string, fields?: LogFields) => void;

export type Sink = (record: LogRecord) => void;

export interface Logger {
  /** The lowest level any sink takes. */
  readonly level: LogLevel;
  readonly scope: string;
  trace: LogMethod;
  debug: LogMethod;
  info: LogMethod;
  warn: LogMethod;
  error: LogMethod;
  /** A logger for one module: its records carry `scope` appended to this one's. */
  child(scope: string): Logger;
  /** The level for sinks that follow the logger's default. */
  setLevel(level: LogLevel): void;
}

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === 'string' && value in LEVEL_ORDER;
}

/** `'debug'`, `'warn'`, `'silent'`, …, or `'d'` / `'err'` initials; undefined for anything else. */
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
