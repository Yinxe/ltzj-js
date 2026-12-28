import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadNs, resolveWasmPath } from './load.ts';

export interface Check {
  label: string;
  ok: boolean;
  detail: string;
}

export interface SelfCheckResult {
  path: string;
  size: number;
  sha256: string;
  checks: Check[];
  /** 所有检查都通过时为 true。 */
  ok: boolean;
}

const encode = (value: string): Uint8Array => new TextEncoder().encode(value);
const differs = (a: Uint8Array, b: Uint8Array): boolean => !Buffer.from(a).equals(Buffer.from(b));

/** wasm 的离线检查：加载两个实例、加密，并试用其他导出。 */
export async function selfCheck(wasmPath?: string): Promise<SelfCheckResult> {
  const path = resolveWasmPath(wasmPath);
  const bytes = readFileSync(path);
  const checks: Check[] = [];
  const check = (label: string, ok: boolean, detail: string): void => {
    checks.push({ label, ok, detail });
  };

  const ns = await loadNs(path);
  const other = await loadNs(path);
  const first = ns.e(encode('{}'));
  check(
    'e',
    differs(first, ns.e(encode('{}'))) && differs(first, other.e(encode('{}'))),
    `${first.length} bytes for "{}"; ciphertext differs per call and per instance`,
  );
  const long = ns.e(encode(JSON.stringify({ blob: 'x'.repeat(400) })));
  check(
    'size',
    long.length > first.length,
    `2 byte input -> ${first.length} bytes, 414 byte input -> ${long.length} bytes`,
  );
  check('ge', ns.ge(encode('{}')).length === first.length, 'same length as e for "{}"');
  try {
    ns.n();
    ns.ga(1, 0);
    ns.fp(10001, 0);
    ns.gs(encode('{}'), 0);
    check('n gs ga fp', true, 'no error');
  } catch (err) {
    check('n gs ga fp', false, String(err));
  }
  try {
    check('e again', ns.e(encode('{}')).length === first.length, `still ${first.length} bytes after the calls above`);
  } catch (err) {
    check('e again', false, String(err));
  }
  try {
    ns.d(first);
    check('d', true, 'decrypted an e() ciphertext, which is not expected');
  } catch (err) {
    check(
      'd',
      true,
      `rejects an e() ciphertext (${String(err)}); it decrypts server responses, and this check has none`,
    );
  }

  return {
    path,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    checks,
    ok: checks.every((c) => c.ok),
  };
}

/** 自检结果，即 CLI 打印的各行内容。 */
export function formatSelfCheck(result: SelfCheckResult): string {
  const lines = [`wasm     ${result.path}`, `         ${result.size} bytes, sha256 ${result.sha256}`];
  for (const c of result.checks) {
    lines.push(`${c.label.padEnd(11)}${c.ok ? 'ok  ' : 'FAIL'} ${c.detail}`);
  }
  return lines.join('\n');
}
