// Sinks: the console, a JSON-lines file with size rolling, and an in-memory ring.

import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LogRecord, Sink } from './types.ts';

export interface ConsoleSinkOptions {
  /** Default `process.stderr`, so that stdout stays free for program output. */
  stream?: NodeJS.WritableStream;
  /** `text` or `json`; default `text`. */
  format?: 'text' | 'json';
  /** Default: on when the stream is a TTY. */
  colors?: boolean;
  /** Records longer than this have their data cut; default 4000 characters, 0 for no limit. */
  maxLineChars?: number;
}

const LEVEL_LABEL: Record<LogRecord['level'], string> = { trace: 'TRACE', debug: 'DEBUG', info: 'INFO ', warn: 'WARN ', error: 'ERROR' };
const LEVEL_COLOR: Record<LogRecord['level'], string> = { trace: '\x1b[90m', debug: '\x1b[36m', info: '\x1b[32m', warn: '\x1b[33m', error: '\x1b[31m' };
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
  return maxLineChars > 0 && line.length > maxLineChars ? `${line.slice(0, maxLineChars)}…(+${line.length - maxLineChars})` : line;
}

/** One JSON object per line: what `jq`, Loki or a notebook expects. */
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
  /** Roll to `<path>.1` once the file is this big; default 8 MiB. */
  maxSizeBytes?: number;
}

/** Appends JSON lines; a write failure is reported once and then the sink stays quiet. */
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
  /** A copy of the records kept, oldest first. */
  records(): LogRecord[];
  clear(): void;
  readonly size: number;
}

/** The last `limit` records, for tests and for dumping what led up to an error. */
export function memorySink(limit = 500): MemorySink {
  const kept: LogRecord[] = [];
  const sink = (record: LogRecord): void => {
    kept.push(record);
    if (kept.length > limit) kept.splice(0, kept.length - limit);
  };
  return Object.defineProperties(sink, {
    records: { value: (): LogRecord[] => [...kept] },
    clear: { value: (): void => { kept.length = 0; } },
    size: { get: (): number => kept.length },
  }) as unknown as MemorySink;
}
