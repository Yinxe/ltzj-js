// `createLogger`：把级别过滤、脱敏和 sink 隔离集中在一处。

import {
  LEVEL_ORDER,
  type LevelName,
  type LogFields,
  type Logger,
  type LogMethod,
  type LogRecord,
  type LogLevel,
  type Sink,
} from './types.ts';
import { redact, type Redactor } from './redact.ts';

/** 带最低接收级别的 sink；不指定级别时跟随日志器的默认级别。 */
export interface SinkEntry {
  sink: Sink;
  level?: LogLevel;
}

export interface LoggerOptions {
  /** 未指定级别的 sink 所使用的级别；默认 `info`。 */
  level?: LogLevel;
  /** 默认：无，日志器只保留记录，供 `child()` 调用方稍后添加 sink。 */
  sinks?: (Sink | SinkEntry)[];
  /** 默认：对 `sid`、`openId`、`token`、`secret`、`key`、`wxOpenID`、`password` 做掩码。 */
  redactor?: Redactor;
  /** 写入记录的时间；默认 `Date.now()`。 */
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
    const accepting = this.entries.filter(
      (entry) => LEVEL_ORDER[level] >= LEVEL_ORDER[entry.level ?? this.defaultLevel],
    );
    if (accepting.length === 0) return;
    const record: LogRecord = { time: this.now(), level, scope, event: fields?.event ?? 'log', message };
    if (fields?.data !== undefined) record.data = this.redactor(fields.data) as Record<string, unknown>;
    if (fields?.durationMs !== undefined) record.durationMs = fields.durationMs;
    for (const { sink } of accepting) {
      if (this.broken.has(sink)) continue;
      try {
        sink(record);
      } catch (err) {
        // 一个损坏的 sink 既不能阻止其他 sink，也不能中断正在记录日志的代码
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
  core.entries = (options.sinks ?? []).map((item) =>
    typeof item === 'function' ? { sink: item, level: undefined } : { sink: item.sink, level: item.level },
  );
  return new LoggerImpl(core, '');
}

/** 不记录任何内容：功能层在未传入日志器时使用。 */
export const noopLogger: Logger = new LoggerImpl(new Core(), '');
