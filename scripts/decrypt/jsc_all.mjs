#!/usr/bin/env node
// 解密《雷霆战机：集结》经 XXTEA 加密的 .jsc 脚本，并收集其中的 wasm。
//
// 用法：
//   node scripts/decrypt/jsc_all.mjs apk-extract --out apk-decrypt
//   node scripts/decrypt/jsc_all.mjs apk-extract --out /tmp/probe --only assets/assets/sign/index.5ceab.jsc
//
// SRC 下的每个 *.jsc 都会写到 OUT 中相同相对路径的 *.js。完整运行还会把游戏 `ns` 模块加载的
// wasm 复制到 OUT/wasm/ns.wasm（见 ns.mjs）。
//
// libcocos.so（v1.30.5 / Creator 3.8.8）中 xxtea.c 的布局：
//   * 字节按小端序 uint32 字读取，补零到 4 的倍数
//   * 明文长度作为一个额外的末尾字一起参与；整组字用 16 字节密钥（补零）按 4 个小端序字
//     做 XXTEA 解密
//   * 以 1f 8b 开头的明文是 gzip 压缩的，会被解压

import {
  closeSync,
  copyFileSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const MASK = 0xffffffff;
const DELTA = 0x9e3779b9;
const DEFAULT_KEY = 'fdL/X2CBpMD7P8i4'; // arm64 libcocos.so 中 VA 0x2a0a31 处的字面量（v1.30.5）
const WASM_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6d]);

function toWords(data) {
  const n = Math.floor((data.length + 3) / 4);
  const words = new Array(n);
  for (let i = 0; i < n; i++) {
    let word = 0;
    for (let j = 0; j < 4; j++) {
      const index = i * 4 + j;
      word |= (index < data.length ? data[index] : 0) << (8 * j);
    }
    words[i] = word >>> 0;
  }
  return words;
}

function toBytes(words) {
  const out = Buffer.alloc(words.length * 4);
  for (let i = 0; i < words.length; i++) out.writeUInt32LE(words[i] >>> 0, i * 4);
  return out;
}

function keyWords(key) {
  const bytes = Buffer.alloc(16, 0);
  Buffer.from(key).copy(bytes, 0, 0, Math.min(16, Buffer.byteLength(key)));
  const words = [];
  for (let i = 0; i < 4; i++) words.push(bytes.readUInt32LE(i * 4));
  return words;
}

/** 原地 XXTEA 解密 v[0:n]，即 btea(v, -n, key)。 */
function bteaDecryptWords(v, n, k) {
  // 每个 e 对应的 key[(p & 3) ^ e]，这样内层循环只需一次查表
  const t = [
    [k[0], k[1], k[2], k[3]],
    [k[1], k[0], k[3], k[2]],
    [k[2], k[3], k[0], k[1]],
    [k[3], k[2], k[1], k[0]],
  ];
  const rounds = 6 + Math.floor(52 / n);
  let total = (rounds * DELTA) >>> 0;
  let v0 = v[0];
  while (total !== 0) {
    const te = t[(total >>> 2) & 3];
    let y = v0;
    for (let p = n - 1; p > 0; p--) {
      const z = v[p - 1];
      let mx = (((z >>> 5) ^ ((y << 2) & MASK)) + ((y >>> 3) ^ ((z << 4) & MASK))) >>> 0;
      mx = (mx ^ (((total ^ y) + (te[p & 3] ^ z)) >>> 0)) >>> 0;
      y = (v[p] - mx) >>> 0;
      v[p] = y;
    }
    const z = v[n - 1];
    let mx = (((z >>> 5) ^ ((y << 2) & MASK)) + ((y >>> 3) ^ ((z << 4) & MASK))) >>> 0;
    mx = (mx ^ (((total ^ y) + (te[0] ^ z)) >>> 0)) >>> 0;
    v0 = (v0 - mx) >>> 0;
    v[0] = v0; // 下一轮通过 v[p - 1] 读取 v[0]
    total = (total - DELTA) >>> 0;
  }
}

function xxteaDecrypt(cipher, k) {
  const words = toWords(cipher);
  const n = words.length - 1;
  if (n < 2) throw new Error(`too short for XXTEA (${words.length} words)`);
  bteaDecryptWords(words, n + 1, k);
  const length = words[n] >>> 0;
  if (!(4 * n - 3 <= length && length <= 4 * n)) {
    throw new Error(`length check failed: L=${length} n=${n}`);
  }
  return toBytes(words.slice(0, n)).subarray(0, length);
}

function decryptJsc(data, k) {
  let plain = xxteaDecrypt(data, k);
  const gzipped = plain.length >= 2 && plain[0] === 0x1f && plain[1] === 0x8b;
  if (gzipped) plain = gunzipSync(plain);
  return { plain, gzipped };
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/** 把 SRC 下以 wasm 魔数开头的每个文件复制到 OUT/wasm/*.wasm。 */
function collectWasm(src, out) {
  const found = walk(src).filter((file) => {
    const fd = openSync(file, 'r');
    const head = Buffer.alloc(4);
    const bytes = readSync(fd, head, 0, 4, 0);
    closeSync(fd);
    return bytes === 4 && head.equals(WASM_MAGIC);
  });
  if (found.length === 0) {
    console.log('wasm: none found');
    return;
  }
  mkdirSync(path.join(out, 'wasm'), { recursive: true });
  // 游戏只发布一个模块，即 `ns` wasm；如果有多个，则保留各自的资源文件名
  const names = found.length === 1 ? ['ns.wasm'] : found.map((file) => `${path.basename(file).split('.')[0]}.wasm`);
  found.forEach((file, index) => {
    const dst = path.join(out, 'wasm', names[index]);
    copyFileSync(file, dst);
    console.log(`wasm: ${path.relative(src, file)} -> ${path.relative(out, dst)} (${statSync(dst).size} bytes)`);
  });
}

function parseArgs(argv) {
  const args = { src: undefined, out: undefined, key: DEFAULT_KEY, only: [], preview: 0 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out') args.out = argv[++i];
    else if (arg === '--key') args.key = argv[++i];
    else if (arg === '--only') args.only.push(argv[++i]);
    else if (arg === '--preview') args.preview = Number(argv[++i]);
    else if (!arg.startsWith('--') && args.src === undefined) args.src = arg;
  }
  if (args.src === undefined || args.out === undefined) {
    console.error('usage: jsc_all.mjs SRC --out OUT [--key KEY] [--only REL]... [--preview N]');
    process.exit(2);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const k = keyWords(args.key);
  const rels = args.only.length
    ? args.only
    : walk(args.src)
        .filter((file) => file.endsWith('.jsc'))
        .map((file) => path.relative(args.src, file))
        .sort();

  let ok = 0;
  let failed = 0;
  let totalModules = 0;
  const pad = (value, width) => String(value).padEnd(width);
  console.log(`${pad('status', 7)}${pad('gz', 4)}${pad('cipher', 11)}${pad('plain', 11)}${pad('mods', 7)}path`);
  for (const rel of rels) {
    const src = path.join(args.src, rel);
    const dst = path.join(args.out, `${rel.slice(0, -4)}.js`);
    const t0 = Date.now();
    let data;
    let plain;
    let gzipped;
    try {
      data = readFileSync(src);
      ({ plain, gzipped } = decryptJsc(data, k));
    } catch (err) {
      failed += 1;
      console.log(
        `${pad('FAIL', 7)}${pad('-', 4)}${pad(statSync(src).size, 11)}-  ${rel} (${((Date.now() - t0) / 1000).toFixed(1)}s)`,
      );
      console.log(`    ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`);
      continue;
    }
    mkdirSync(path.dirname(dst), { recursive: true });
    writeFileSync(dst, plain);
    const modules = plain.toString('latin1').split('System.register(').length - 1;
    totalModules += modules;
    ok += 1;
    console.log(
      `${pad('ok', 7)}${pad(gzipped ? 'y' : 'n', 4)}${pad(data.length, 11)}${pad(plain.length, 11)}${pad(modules, 7)}${rel} (${((Date.now() - t0) / 1000).toFixed(1)}s)`,
    );
    if (args.preview > 0) console.log(`    ${JSON.stringify(plain.subarray(0, args.preview).toString('latin1'))}`);
  }
  console.log(`done: ok=${ok} failed=${failed} modules=${totalModules}`);
  if (args.only.length === 0) collectWasm(args.src, args.out);
  return failed ? 1 : 0;
}

process.exitCode = main();
