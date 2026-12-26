import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadNs, NS_WASM_ENV, PACKAGED_WASM, resolveWasmPath, selfCheck } from '../src/index.ts';

// docs/decrypt.md records this hash for the wasm of APK 1.30.5; the hot update to 1.33.1 did not replace it
const DOCUMENTED_SHA256 = '8b400b2094161d0700f8a9a0a6213f962262f49f137d776663cdad3aeb804a7e';
const packaged = fileURLToPath(PACKAGED_WASM);

test('the packaged wasm is the one docs/decrypt.md describes', () => {
  const bytes = readFileSync(PACKAGED_WASM);
  assert.equal(bytes.length, 429981);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), DOCUMENTED_SHA256);
  assert.equal(bytes.subarray(0, 4).toString('latin1'), '\0asm');
});

test('resolveWasmPath: explicit argument, then $LTZJ_NS_WASM, then the packaged copy', (context) => {
  const previous = process.env[NS_WASM_ENV];
  context.after(() => {
    if (previous === undefined) delete process.env[NS_WASM_ENV];
    else process.env[NS_WASM_ENV] = previous;
  });
  const dir = mkdtempSync(path.join(tmpdir(), 'ltzj-ns-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));

  delete process.env[NS_WASM_ENV];
  assert.equal(resolveWasmPath(), packaged);
  assert.equal(resolveWasmPath(packaged), packaged);

  const copy = path.join(dir, 'elsewhere.wasm');
  copyFileSync(packaged, copy);
  process.env[NS_WASM_ENV] = copy;
  assert.equal(resolveWasmPath(), copy, 'the environment variable wins over the packaged copy');
  assert.equal(resolveWasmPath(packaged), packaged, 'an explicit path wins over the environment variable');

  const missing = path.join(dir, 'missing.wasm');
  assert.throws(() => resolveWasmPath(missing), { message: `ns.wasm not found at ${missing} (the path passed to loadNs())` });
  process.env[NS_WASM_ENV] = missing;
  assert.throws(() => resolveWasmPath(), { message: `ns.wasm not found at ${missing} ($${NS_WASM_ENV})` });
});

test('wire format of e() and ge(): "LTZJ", 256 bytes, then the payload', async () => {
  const ns = await loadNs();
  const plain = new TextEncoder().encode('{"a":1}');
  const cipher = ns.e(plain);
  assert.equal(Buffer.from(cipher.subarray(0, 4)).toString('latin1'), 'LTZJ');
  assert.equal(cipher.length, plain.length + 260);
  assert.equal(ns.ge(plain).length, cipher.length);
  assert.throws(() => ns.d(cipher), 'd() does not invert e()');
  const values = Array.from({ length: 10 }, () => ns.n());
  assert.ok(values.every((v) => typeof v === 'number' && Number.isFinite(v)), 'n() returns finite numbers');
  assert.ok(new Set(values).size > 1, 'n() returns a value that changes between calls');
});

test('selfCheck passes on the packaged wasm', async () => {
  const result = await selfCheck();
  assert.equal(result.sha256, DOCUMENTED_SHA256);
  assert.deepEqual(result.checks.map((c) => [c.label, c.ok]), [
    ['e', true],
    ['size', true],
    ['ge', true],
    ['n gs ga fp', true],
    ['e again', true],
    ['d', true],
  ]);
  assert.equal(result.ok, true);
});
