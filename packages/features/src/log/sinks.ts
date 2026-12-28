// Sink：控制台、带大小滚动的 JSON 行文件，以及内存环形缓冲。

import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LogRecord, Sink } from './types.ts';

export interface ConsoleSinkOptions {
  /** 默认 `process.stderr`，从而让 stdout 留给程序输出。 */
  stream?: NodeJS.WritableStream;
  /** `text` 或 `json`；默认 `text`。 */
  format?: 'text' | 'json';
  /** 默认：流为 TTY 时开启。 */
  colors?: boolean;
  /** 超过该长度的记录会截断数据；默认 4000 个字符，0 表示不限制。 */
  maxLineChars?: number;
}

const LEVEL_LABEL: Record<LogRecord['level'], string> = {
  trace: 'TRACE',
  debug: 'DEBUG',
  info: 'INFO ',
  warn: 'WARN ',
  error: 'ERROR',
};
const LEVEL_COLOR: Record<LogRecord['level'], string> = {
  trace: '\x1b[90m',
  debug: '\x1b[36m',
  info: '\x1b[32m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
};
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';

function two(value: number): string {
  return String(value).padStart(2, '0');
}

/** `14:03:44.123 INFO  auth      [下行] DownCmdLogin(1003) ok 18 ms {"a":1}` */
export function formatText(record: LogRecord, colors = false, maxLineChars = 4000): string {
  const date = new Date(record.time);
  const time = `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3, '0')}`;
  const paint = (text: string, color: string): string => (colors ? `${color}${text}${RESET}` : text);
  let line = `${paint(time, DIM)} ${paint(LEVEL_LABEL[record.level], LEVEL_COLOR[record.level])} ${paint(record.scope.padEnd(9), DIM)} ${record.message}`;
  if (record.durationMs !== undefined) line += ` ${Math.round(record.durationMs)} ms`;
  if (record.data !== undefined && Object.keys(record.data).length > 0) {
    const json = JSON.stringify(record.data);
    line += ` ${json.length > maxLineChars && maxLineChars > 0 ? `${json.slice(0, maxLineChars)}…(+${json.length - maxLineChars})` : json}`;
  }
  return maxLineChars > 0 && line.length > maxLineChars
    ? `${line.slice(0, maxLineChars)}…(+${line.length - maxLineChars})`
    : line;
}

/** 每行一个 JSON 对象：`jq`、Loki 或 notebook 所要的格式。 */
export function formatJson(record: LogRecord): string {
  return JSON.stringify(record);
}

export function consoleSink(options: ConsoleSinkOptions = {}): (record: LogRecord) => void {
  const stream = options.stream ?? process.stderr;
  const format = options.format ?? 'text';
  const colors = options.colors ?? Boolean((stream as NodeJS.WriteStream & { isTTY?: boolean }).isTTY);
  const maxLineChars = options.maxLineChars ?? 4000;
  return (record) => {
    const line = format === 'json' ? formatJson(record) : formatText(record, colors, maxLineChars);
    stream.write(`${line}\n`);
  };
}

export interface FileSinkOptions {
  /** 文件达到该大小时滚动到 `<path>.1`；默认 8 MiB。 */
  maxSizeBytes?: number;
}

/** 追加 JSON 行；写入失败只报告一次，之后该 sink 保持静默。 */
export function fileSink(file: string | URL, options: FileSinkOptions = {}): (record: LogRecord) => void {
  const target = typeof file === 'string' ? file : fileURLToPath(file);
  const maxSizeBytes = options.maxSizeBytes ?? 8 * 1024 * 1024;
  let broken = false;
  const warnOnce = (err: unknown): void => {
    if (broken) return;
    broken = true;
    process.emitWarning(`@ltzj/features file sink ${target} failed and is skipped from now on: ${String(err)}`);
  };
  const roll = (): void => {
    let size: number;
    try {
      size = statSync(target).size;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw err;
    }
    if (size < maxSizeBytes) return;
    const previous = `${target}.1`;
    rmSync(previous, { force: true });
    renameSync(target, previous);
  };
  return (record) => {
    try {
      mkdirSync(path.dirname(target), { recursive: true });
      roll();
      appendFileSync(target, `${formatJson(record)}\n`);
    } catch (err) {
      warnOnce(err);
    }
  };
}

export interface MemorySink extends Sink {
  /** 已保存记录的副本，最旧的在前。 */
  records(): LogRecord[];
  clear(): void;
  readonly size: number;
}

/** 最后 `limit` 条记录，用于测试以及导出错误发生前的记录。 */
export function memorySink(limit = 500): MemorySink {
  const kept: LogRecord[] = [];
  const sink = (record: LogRecord): void => {
    kept.push(record);
    if (kept.length > limit) kept.splice(0, kept.length - limit);
  };
  return Object.defineProperties(sink, {
    records: { value: (): LogRecord[] => [...kept] },
    clear: {
      value: (): void => {
        kept.length = 0;
      },
    },
    size: { get: (): number => kept.length },
  }) as unknown as MemorySink;
}
