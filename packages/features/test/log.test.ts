import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Writable } from 'node:stream';
import {
  consoleSink,
  createLogger,
  createRedactor,
  fileSink,
  formatText,
  mask,
  memorySink,
  noopLogger,
  noRedact,
  redact,
  type LogRecord,
} from '../src/index.ts';

function tempDir(context: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ltzj-log-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function collectingStream(): { stream: Writable; lines(): string[] } {
  let text = '';
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      text += chunk.toString();
      callback();
    },
  });
  return { stream, lines: () => text.split('\n').filter((line) => line !== '') };
}

const sample = (overrides: Partial<LogRecord> = {}): LogRecord => ({
  time: new Date(2026, 0, 2, 3, 4, 5, 678).getTime(),
  level: 'info',
  scope: 'net',
  event: 'response',
  message: '[下行] DownCmdLogin(1003) ok',
  ...overrides,
});

test('mask keeps the first and last two characters', () => {
  assert.equal(mask('abcdefgh'), 'ab…gh');
  assert.equal(mask('abc'), '…');
  assert.equal(mask(undefined), '…');
  assert.equal(mask(12345678), '12…78');
});

test('redact masks the default keys at any depth, case-insensitively, in arrays and objects', () => {
  const input = {
    head: { sid: 'abcdefgh', uid: '7' },
    list: [{ Token: '1234567890' }, 'x'],
    nested: { deep: { openId: 'o-123456789' } },
    wxOpenID: 'wx-123456',
    key: 'a1b2c3d4e5f60718a9b0c1d2e3f4a5b6',
  };
  const copy = structuredClone(input);
  assert.deepEqual(redact(input), {
    head: { sid: 'ab…gh', uid: '7' },
    list: [{ Token: '12…90' }, 'x'],
    nested: { deep: { openId: 'o-…89' } },
    wxOpenID: 'wx…56',
    key: 'a1…b6',
  });
  assert.deepEqual(input, copy, 'the input is not modified');
});

test('redact copes with circular structures, repeated references and non-plain values', () => {
  const shared = { sid: 'sess-0001' };
  const input: Record<string, unknown> = { a: shared, b: shared, bytes: new Uint8Array([1, 2]) };
  input.self = input;
  const out = redact(input) as Record<string, Record<string, string> | string | Uint8Array>;
  assert.deepEqual(out.a, { sid: 'se…01' });
  assert.deepEqual(out.b, { sid: 'se…01' }, 'the same object twice is not a cycle');
  assert.equal(out.self, '[Circular]');
  assert.deepEqual(out.bytes, new Uint8Array([1, 2]));
});

test('a custom key list and noRedact', () => {
  const custom = createRedactor(['uid']);
  assert.deepEqual(custom({ uid: '123456', sid: 'abcdefgh' }), { uid: '12…56', sid: 'abcdefgh' });
  assert.equal((noRedact({ sid: 'abcdefgh' }) as { sid: string }).sid, 'abcdefgh');
});

test('records below the level never reach a sink; a sink may name its own level', () => {
  const consoleLike = memorySink();
  const file = memorySink();
  const log = createLogger({ sinks: [consoleLike, { sink: file, level: 'debug' }], now: () => 42 });
  assert.equal(log.level, 'debug');
  log.debug('d');
  log.info('i');
  log.error('e');
  assert.deepEqual(
    consoleLike.records().map((r) => r.message),
    ['i', 'e'],
  );
  assert.deepEqual(
    file.records().map((r) => [r.level, r.time]),
    [
      ['debug', 42],
      ['info', 42],
      ['error', 42],
    ],
  );
  log.setLevel('error');
  log.warn('w');
  assert.deepEqual(
    consoleLike.records().map((r) => r.message),
    ['i', 'e'],
    'the sink on the default level now stops at error',
  );
  assert.deepEqual(
    file.records().map((r) => r.message),
    ['d', 'i', 'e', 'w'],
    'a sink with its own level is not affected',
  );
});

test('records carry scope, event, duration and redacted data', () => {
  const memory = memorySink();
  const log = createLogger({ sinks: [memory] });
  log
    .child('auth')
    .child('login')
    .warn('hello', { event: 'login.step', data: { sid: 'sess-1234' }, durationMs: 12 });
  assert.deepEqual(memory.records(), [
    {
      time: memory.records()[0]!.time,
      level: 'warn',
      scope: 'auth.login',
      event: 'login.step',
      message: 'hello',
      data: { sid: 'se…34' },
      durationMs: 12,
    },
  ]);
  log.info('plain');
  assert.equal(memory.records()[1]!.event, 'log');
  assert.equal('data' in memory.records()[1]!, false);
});

test('a throwing sink is reported once and does not stop the others', async () => {
  const warnings: string[] = [];
  const onWarning = (warning: Error): void => {
    warnings.push(warning.message);
  };
  process.on('warning', onWarning);
  let calls = 0;
  const broken = (): void => {
    calls += 1;
    throw new Error('disk full');
  };
  const healthy = memorySink();
  try {
    const log = createLogger({ sinks: [broken, healthy] });
    log.info('one');
    log.info('two');
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('warning', onWarning);
  }
  assert.equal(calls, 1, 'the broken sink is skipped afterwards');
  assert.equal(healthy.size, 2);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /log sink threw and is skipped from now on: Error: disk full/);
});

test('the noop logger swallows everything', () => {
  const log = noopLogger.child('x');
  log.error('e', { data: { a: 1 } });
  assert.equal(log.level, 'silent');
});

test('formatText', () => {
  assert.equal(formatText(sample()), '03:04:05.678 INFO  net       [下行] DownCmdLogin(1003) ok');
  assert.equal(
    formatText(sample({ level: 'error', durationMs: 18.4, data: { a: 1 } })),
    '03:04:05.678 ERROR net       [下行] DownCmdLogin(1003) ok 18 ms {"a":1}',
  );
  assert.equal(
    formatText(sample({ level: 'warn' }), true),
    '\x1b[2m03:04:05.678\x1b[0m \x1b[33mWARN \x1b[0m \x1b[2mnet      \x1b[0m [下行] DownCmdLogin(1003) ok',
  );
  const long = formatText(sample({ data: { blob: 'x'.repeat(5000) } }), false, 100);
  assert.ok(long.length < 140 && long.includes('…(+'), long);
});

test('consoleSink writes text or JSON lines to its stream', () => {
  const text = collectingStream();
  consoleSink({ stream: text.stream, colors: false })(sample());
  assert.equal(text.lines().length, 1);
  assert.match(text.lines()[0]!, /INFO {2}net/);
  const json = collectingStream();
  consoleSink({ stream: json.stream, format: 'json' })(sample({ data: { sid: 's' } }));
  assert.deepEqual(JSON.parse(json.lines()[0]!), { ...sample({ data: { sid: 's' } }) });
});

test('fileSink appends JSON lines, creates the directory and rolls at the size limit', (context) => {
  const file = path.join(tempDir(context), 'logs', 'ltzj.log');
  const sink = fileSink(file, { maxSizeBytes: 400 });
  const log = createLogger({ sinks: [sink], now: () => 7 });
  for (let i = 0; i < 12; i += 1) log.info(`line ${i}`);
  const lines = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as LogRecord);
  assert.ok(lines.length >= 1 && lines.length < 12, `${lines.length} lines left in the current file`);
  assert.equal(lines.at(-1)!.message, 'line 11');
  const rolled = readFileSync(`${file}.1`, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as LogRecord);
  assert.equal(rolled[0]!.message, 'line 0');
  assert.equal(lines[0]!.message, `line ${rolled.length}`);
  assert.ok(statSync(file).size < 600, 'the size limit is checked before a write, so one line may sit on top of it');
});

test('a file sink that cannot write is reported once and stays quiet', async (context) => {
  const dir = tempDir(context);
  const file = path.join(dir, 'ltzj.log');
  mkdirSync(file); // 在文件应在的位置建了个目录：每次追加都会失败
  const warnings: string[] = [];
  const onWarning = (warning: Error): void => {
    warnings.push(warning.message);
  };
  process.on('warning', onWarning);
  try {
    const log = createLogger({ sinks: [fileSink(file)] });
    log.info('one');
    log.info('two');
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('warning', onWarning);
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /file sink .* failed and is skipped from now on/);
});

test('memorySink keeps the last records', () => {
  const memory = memorySink(3);
  const log = createLogger({ sinks: [memory] });
  for (let i = 0; i < 5; i += 1) log.info(`m${i}`);
  assert.deepEqual(
    memory.records().map((r) => r.message),
    ['m2', 'm3', 'm4'],
  );
  assert.equal(memory.size, 3);
  memory.clear();
  assert.equal(memory.size, 0);
});
