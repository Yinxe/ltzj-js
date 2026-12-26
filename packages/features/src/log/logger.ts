// `createLogger`: level filtering, redaction and sink isolation in one place.

import {
  LEVEL_ORDER,
  type LevelName, type LogFields, type Logger, type LogMethod, type LogRecord, type LogLevel, type Sink,
} from './types.ts';
import { redact, type Redactor } from './redact.ts';

/** A sink with the lowest level it takes; without a level it follows the logger's. */
export interface SinkEntry {
  sink: Sink;
  level?: LogLevel;
}

export interface LoggerOptions {
  /** Level for sinks that do not name one; default `info`. */
  level?: LogLevel;
  /** Default: none, the logger only keeps records for `child()` callers to add sinks later. */
  sinks?: (Sink | SinkEntry)[];
  /** Default: masks `sid`, `openId`, `token`, `secret`, `key`, `wxOpenID`, `password`. */
  redactor?: Redactor;
  /** Time put into records; default `Date.now()`. */
  now?: () => number;
}

interface Entry {
  sink: Sink;
  level: LogLevel | undefined;
}

class Core {
  entries: Entry[] = [];
  defaultLevel: LogLevel = 'info';
  redactor: Redactor = redact;
  now: () => number = () => Date.now();
  readonly broken = new WeakSet<Sink>();

  level(): LogLevel {
    let lowest: LogLevel = 'silent';
    for (const entry of this.entries) {
      const level = entry.level ?? this.defaultLevel;
      if (LEVEL_ORDER[level] < LEVEL_ORDER[lowest]) lowest = level;
    }
    return lowest;
  }

  write(scope: string, level: LevelName, message: string, fields: LogFields | undefined): void {
    const accepting = this.entries.filter((entry) => LEVEL_ORDER[level] >= LEVEL_ORDER[entry.level ?? this.defaultLevel]);
    if (accepting.length === 0) return;
    const record: LogRecord = { time: this.now(), level, scope, event: fields?.event ?? 'log', message };
    if (fields?.data !== undefined) record.data = this.redactor(fields.data) as Record<string, unknown>;
    if (fields?.durationMs !== undefined) record.durationMs = fields.durationMs;
    for (const { sink } of accepting) {
      if (this.broken.has(sink)) continue;
      try {
        sink(record);
      } catch (err) {
        // one broken sink must neither stop the others nor the code that is logging
        this.broken.add(sink);
        process.emitWarning(`@ltzj/features log sink threw and is skipped from now on: ${String(err)}`);
      }
    }
  }
}

class LoggerImpl implements Logger {
  readonly core: Core;
  readonly scope: string;
  readonly trace: LogMethod;
  readonly debug: LogMethod;
  readonly info: LogMethod;
  readonly warn: LogMethod;
  readonly error: LogMethod;

  constructor(core: Core, scope: string) {
    this.core = core;
    this.scope = scope;
    this.trace = (message, fields) => core.write(scope, 'trace', message, fields);
    this.debug = (message, fields) => core.write(scope, 'debug', message, fields);
    this.info = (message, fields) => core.write(scope, 'info', message, fields);
    this.warn = (message, fields) => core.write(scope, 'warn', message, fields);
    this.error = (message, fields) => core.write(scope, 'error', message, fields);
  }

  get level(): LogLevel {
    return this.core.level();
  }

  child(scope: string): Logger {
    return new LoggerImpl(this.core, this.scope ? `${this.scope}.${scope}` : scope);
  }

  setLevel(level: LogLevel): void {
    this.core.defaultLevel = level;
  }
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const core = new Core();
  core.defaultLevel = options.level ?? 'info';
  core.redactor = options.redactor ?? redact;
  core.now = options.now ?? (() => Date.now());
  core.entries = (options.sinks ?? []).map((item) => (typeof item === 'function' ? { sink: item, level: undefined } : { sink: item.sink, level: item.level }));
  return new LoggerImpl(core, '');
}

/** Logs nothing: what the feature layer uses when no logger is passed. */
export const noopLogger: Logger = new LoggerImpl(new Core(), '');
