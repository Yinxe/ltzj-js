#!/usr/bin/env node
/**
 * Apply the game's hot update outside the game: the same steps as `HotUpdateMgr.ts`, on a desktop.
 *
 *   node scripts/hotupdate/apply.mjs [--check] [--from HASH] [--to HASH] [--base URL]
 *                                  [--manifest FILE] [--root DIR] [--only REGEX]
 *                                  [--no-decrypt] [--no-catalog] [--key XXTEA_KEY]
 *
 * 1. GET <base>/top-version.json                -> { version, forceHotUpdate, forceUpgrade, packageUrl }
 * 2. local manifest.json gitHash vs version.hash -> no update / must install the APK / hot update
 * 3. GET <base>/diff-ver/<from>-<to>.json       -> { zipMd5, zipSize }
 * 4. GET <base>/diff-pkg/<from>-<to>.diff       -> LZ4 frame holding a tar (reused if already on disk)
 * 5. verify md5, decode, extract to <root>/<to>/, check every file against the new manifest
 * 6. decrypt the *.jsc with scripts/decrypt/jsc_all.py into <root>/<to>.decrypted/
 * 7. rebuild packages/protocol/data/api.json (+ command-names.ts, docs/api-catalog.md) from the new
 *    main bundle (scripts/net/catalog.py), and the claim gate's tables
 *    (packages/features/src/generated/game-tables.ts, scripts/config/extract.mjs); a new ns wasm in
 *    the package replaces packages/ns/ns.wasm
 *
 * <base> is cloverEnv.js's cdnBaseUrl/channel/env of the unpacked APK. The local version is the
 * one a previous run recorded in <root>/current.json, else the APK's, so a second run chains on.
 * `--check` stops after step 2. Nothing here talks to the game servers; only the CDN is read.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Lz4FrameDecoder } from './lz4.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APK_ASSETS = path.join(ROOT, 'apk-extract/assets');
const DEFAULT_ROOT = path.join(ROOT, 'hot-update');
const USTAR = Buffer.from('ustar\0', 'latin1');
const WASM_MAGIC = Buffer.from([0, 0x61, 0x73, 0x6d]);
const TYPE = { 0: 'file', 1: 'link', 2: 'symlink', 3: 'character-device', 4: 'block-device', 5: 'directory', 6: 'fifo', 7: 'contiguous-file', 72: 'pax-header', 55: 'pax-global-header', 27: 'gnu-long-link-path', 28: 'gnu-long-path', 30: 'gnu-long-path' };
const CODE = /\.(jsc|js|mjs|cjs)$/i;
const CONFIG_AUTO = /1bac6736-a930-4dfe-b683-82e9235c5094\.[0-9a-f]{5}\.bin$/; // uuid of config/auto never changes, its hash does
// the ns wasm @ltzj/ns ships; its asset uuid, from the APK's assets/resources/native/07/076d9b02-…
const NS_WASM = path.join(ROOT, 'packages/ns/ns.wasm');
const NS_WASM_UUID = '076d9b02-40fb-4e8c-adab-b6458c16c5a2';

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const eq = key.indexOf('=');
    if (eq >= 0) flags[key.slice(0, eq)] = key.slice(eq + 1);
    else if (['check', 'no-decrypt', 'no-catalog', 'help'].includes(key)) flags[key] = true;
    else if (i + 1 < argv.length) flags[key] = argv[++i];
    else flags[key] = true;
  }
  return flags;
}

const log = (line) => console.log(line);
const die = (message) => {
  console.error(`error: ${message}`);
  process.exit(1);
};
const iso = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ');
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** A wasm in the package is the ns wasm when it is the only one or sits under the ns asset's uuid: replace the copy @ltzj/ns ships. */
function syncNsWasm(outDir, entries) {
  const pick = entries.length === 1 ? entries[0] : entries.find((entry) => entry.includes(NS_WASM_UUID));
  if (!pick) return log(`wasm     several wasm files and none under the ns asset uuid: copy the right one to ${path.relative(ROOT, NS_WASM)} by hand`);
  const next = sha256(path.join(outDir, pick));
  const current = existsSync(NS_WASM) ? sha256(NS_WASM) : null;
  if (next === current) return log(`wasm     ${path.relative(ROOT, NS_WASM)} already carries this file (sha256 ${current})`);
  copyFileSync(path.join(outDir, pick), NS_WASM);
  log(`wasm     ${path.relative(ROOT, NS_WASM)} replaced with ${pick}: the update ships a new ns wasm`);
  log(`         sha256 ${current ?? 'none'} -> ${next}; commit it, and check that loadNs() still passes selfCheck()`);
}
function cloverEnv() {
  const env = {};
  for (const m of readFileSync(path.join(APK_ASSETS, 'cloverEnv.js'), 'utf8').matchAll(/(\w+)\s*:\s*("[^"]*"|true|false|-?[\d.]+)/g)) {
    env[m[1]] = JSON.parse(m[2]);
  }
  return env;
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function md5File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('md5');
    createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
}

async function ensurePackage(url, file, { zipSize, zipMd5 }) {
  if (existsSync(file) && statSync(file).size === zipSize && (await md5File(file)) === zipMd5) {
    log(`package  reused ${path.relative(ROOT, file)} (${zipSize} bytes, md5 ok)`);
    return;
  }
  log(`package  GET ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const started = Date.now();
  let done = 0;
  let lastReport = 0;
  mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.part`;
  const source = Readable.fromWeb(res.body);
  source.on('data', (chunk) => {
    done += chunk.length;
    if (Date.now() - lastReport > 2000) {
      lastReport = Date.now();
      process.stdout.write(`\r         ${(done / 1048576).toFixed(0)} / ${(zipSize / 1048576).toFixed(0)} MB`);
    }
  });
  await pipeline(source, createWriteStream(part));
  process.stdout.write('\r');
  const size = statSync(part).size;
  const md5 = await md5File(part);
  if (size !== zipSize || md5 !== zipMd5) {
    unlinkSync(part);
    throw new Error(`package verification failed: size ${size}/${zipSize}, md5 ${md5}/${zipMd5}`);
  }
  renameSync(part, file);
  log(`         ${(zipSize / 1048576).toFixed(1)} MB in ${((Date.now() - started) / 1000).toFixed(1)}s, md5 ${md5}`);
}

/** The game's tar reader (TarExtractor.ts) as a streaming state machine. */
class TarStream {
  constructor(sink) {
    this.sink = sink; // { start(header), chunk(view), end() }
    this.pending = Buffer.alloc(0);
    this.state = 'header';
    this.remaining = 0;
    this.padding = 0;
    this.longPath = null;
    this.paxPath = null;
    this.aux = null;
  }

  take(n) {
    if (this.pending.length < n) return null;
    const view = this.pending.subarray(0, n);
    this.pending = this.pending.subarray(n);
    return view;
  }

  push(chunk) {
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    for (;;) {
      if (this.state === 'header') {
        const block = this.take(512);
        if (!block) return;
        if (block.every((b) => b === 0)) { // end-of-archive marker
          this.state = 'eof';
          return;
        }
        const header = parseHeader(block, this);
        this.remaining = header.size;
        this.padding = (512 - (header.size % 512)) % 512;
        const isAux = header.type === 'gnu-long-path' || header.type === 'gnu-long-link-path' || header.type === 'pax-header' || header.type === 'pax-global-header';
        if (isAux) {
          this.aux = { type: header.type, chunks: [] };
          this.state = 'aux';
        } else {
          this.sink.start(header);
          this.state = 'file';
        }
      } else if (this.state === 'aux') {
        const view = this.take(Math.min(this.remaining, this.pending.length));
        if (!view || view.length === 0) return;
        this.remaining -= view.length;
        this.aux.chunks.push(Buffer.from(view));
        if (this.remaining === 0) {
          this.finishAux();
          this.state = 'padding';
        }
      } else if (this.state === 'file') {
        if (this.remaining > 0) {
          const view = this.take(Math.min(this.remaining, this.pending.length));
          if (!view || view.length === 0) return;
          this.remaining -= view.length;
          this.sink.chunk(view);
        } else {
          this.sink.end();
          this.state = 'padding';
        }
      } else if (this.state === 'padding') {
        const view = this.take(this.padding);
        if (!view) return;
        this.padding = 0;
        this.state = 'header';
      } else {
        return; // eof: ignore anything after the marker
      }
    }
  }

  finishAux() {
    const data = Buffer.concat(this.aux.chunks);
    if (this.aux.type === 'gnu-long-path') this.longPath = trimNul(data).toString('utf8');
    else if (this.aux.type === 'pax-header') {
      const record = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8'));
      if (record) this.paxPath = record[1];
    }
    this.aux = null;
  }

  end() {
    const clean = this.state === 'eof' || (this.state === 'header' && this.pending.length === 0);
    if (!clean) throw new Error(`tar: truncated (state ${this.state})`);
  }
}

function trimNul(buffer) {
  let end = buffer.length;
  while (end > 0 && buffer[end - 1] === 0) end--;
  return buffer.subarray(0, end);
}

function decodeStr(block, offset, length) {
  const field = block.subarray(offset, offset + length);
  const nul = field.indexOf(0);
  return field.subarray(0, nul < 0 ? length : nul).toString('utf8');
}

function decodeOct(block, offset, length) {
  const field = block.subarray(offset, offset + length);
  if (field[0] & 0x80) { // GNU base-256 for sizes beyond 8 GB
    let value = 0n;
    for (const b of field) value = (value << 8n) | BigInt(b);
    return Number(BigInt.asIntN(64, value));
  }
  const text = decodeStr(block, offset, length).trim();
  const value = parseInt(text, 8);
  if (Number.isNaN(value)) throw new Error(`tar: bad number "${text}"`);
  return value;
}

function parseHeader(block, stream) {
  let sum = 256; // the checksum field itself counts as eight spaces
  for (let i = 0; i < 148; i++) sum += block[i];
  for (let i = 156; i < 512; i++) sum += block[i];
  if (decodeOct(block, 148, 8) !== sum) throw new Error('tar: invalid header checksum');
  const type = TYPE[block[156] === 0 ? 0 : block[156] - 48] ?? 'unknown';
  let name = decodeStr(block, 0, 100);
  if (block.subarray(257, 263).equals(USTAR) && block[345]) name = `${decodeStr(block, 345, 155)}/${name}`;
  if (stream.longPath !== null) name = stream.longPath;
  if (stream.paxPath !== null) name = stream.paxPath;
  stream.longPath = null;
  stream.paxPath = null;
  if (type === 'directory' && !name.endsWith('/')) name += '/';
  return { name, size: decodeOct(block, 124, 12), mtime: decodeOct(block, 136, 12), type };
}

/** Entry names are untrusted: keep them inside `root`, no absolute paths, no `..`. */
function safeJoin(root, name) {
  const parts = [];
  for (const part of name.split(/[\\/]+/)) {
    if (!part || part === '.') continue;
    if (part === '..') throw new Error(`tar entry escapes the output directory: ${name}`);
    parts.push(part);
  }
  return parts.length ? path.join(root, ...parts) : null;
}

async function extract(file, outDir, only) {
  const stats = { entries: 0, files: 0, bytes: 0, written: 0, skipped: 0, byExt: new Map(), md5: new Map(), names: new Set() };
  let current = null;
  const tar = new TarStream({
    start: (header) => {
      stats.entries++;
      if (header.type !== 'file' && header.type !== 'contiguous-file') {
        if (header.type === 'directory' && !only) {
          const dir = safeJoin(outDir, header.name);
          if (dir) mkdirSync(dir, { recursive: true });
        }
        return;
      }
      stats.files++;
      stats.bytes += header.size;
      stats.names.add(header.name);
      const ext = path.extname(header.name).toLowerCase() || '(none)';
      stats.byExt.set(ext, (stats.byExt.get(ext) ?? 0) + 1);
      if (only && !only.test(header.name)) {
        stats.skipped++;
        return;
      }
      const target = safeJoin(outDir, header.name);
      mkdirSync(path.dirname(target), { recursive: true });
      current = { name: header.name, fd: openSync(target, 'w'), hash: createHash('md5') };
      stats.written++;
    },
    chunk: (view) => {
      if (!current) return;
      current.hash.update(view);
      writeSync(current.fd, view);
    },
    end: () => {
      if (!current) return;
      closeSync(current.fd);
      stats.md5.set(current.name, current.hash.digest('hex'));
      current = null;
    },
  });
  const decoder = new Lz4FrameDecoder((plain) => tar.push(plain));
  const started = Date.now();
  for await (const chunk of createReadStream(file, { highWaterMark: 8 << 20 })) decoder.push(chunk);
  decoder.end();
  tar.end();
  stats.seconds = (Date.now() - started) / 1000;
  stats.blocks = decoder.blocks;
  stats.plainBytes = decoder.bytes;
  return stats;
}

function startsWithWasm(file) {
  const fd = openSync(file, 'r');
  const head = Buffer.alloc(4);
  readSync(fd, head, 0, 4, 0);
  closeSync(fd);
  return head.equals(WASM_MAGIC);
}

function compareManifests(oldFiles, newFiles) {
  const report = { added: [], removed: [], changed: [], unchanged: 0 };
  for (const [name, md5] of Object.entries(newFiles)) {
    if (!(name in oldFiles)) report.added.push(name);
    else if (oldFiles[name] !== md5) report.changed.push(name);
    else report.unchanged++;
  }
  for (const name of Object.keys(oldFiles)) if (!(name in newFiles)) report.removed.push(name);
  return report;
}

const byExt = (list) => {
  const counts = new Map();
  for (const name of list) {
    const ext = path.extname(name).toLowerCase() || '(none)';
    counts.set(ext, (counts.get(ext) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([ext, n]) => `${ext} ${n}`).join(', ');
};

function findMainBundle(dir) {
  const main = path.join(dir, 'assets/main');
  if (!existsSync(main)) return null;
  const js = readdirSync(main).find((f) => /^index\.[^.]+\.js$/.test(f));
  return js ? path.join(main, js) : null;
}

function versionOf(bundle) {
  const text = readFileSync(bundle, 'utf8');
  return {
    buildVersion: Number(/static get buildVersion\(\)\{return (\d+)\}/.exec(text)?.[1]),
    clientVersion: /static get clientVersion\(\)\{return"([^"]+)"/.exec(text)?.[1],
    commands: new Set([...text.matchAll(/\w\[\w\.(UpCmd\w+)=[-\de]/g)].map((m) => m[1])),
  };
}

/** The version installed locally: what a previous run applied (current.json), else the APK's. */
function localVersion(root, explicit) {
  if (explicit) return { ...JSON.parse(readFileSync(explicit, 'utf8')), file: explicit };
  const stateFile = path.join(root, 'current.json');
  if (existsSync(stateFile)) {
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    const applied = path.join(root, state.hash, 'manifest.json');
    if (existsSync(applied)) return { ...JSON.parse(readFileSync(applied, 'utf8')), file: applied };
  }
  const file = path.join(APK_ASSETS, 'manifest.json');
  return { ...JSON.parse(readFileSync(file, 'utf8')), file };
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help) {
    const lines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
    const end = lines.findIndex((l, i) => i > 1 && /^\s*\*\//.test(l));
    log(lines.slice(2, end).map((l) => l.replace(/^ \* ?/, '')).join('\n').trim());
    return;
  }
  const env = cloverEnv();
  const base = flags.base ?? `${env.cdnBaseUrl}/${env.channel}/${env.env}`;
  const root = path.resolve(ROOT, flags.root ?? DEFAULT_ROOT);
  const local = localVersion(root, flags.manifest);
  if (!local) die('no manifest.json found');
  const from = flags.from ?? local.gitHash;

  const topName = env.isOpt ? 'top-version-opt.json' : 'top-version.json';
  const publish = await getJson(`${base}/${topName}?t=${Date.now()}`);
  const to = flags.to ?? publish.version.hash;
  log(`base     ${base}`);
  log(`local    ${from} (${iso(local.gitTimestamp)}) ${path.relative(ROOT, local.file)}`);
  log(`remote   ${to} (${iso(publish.version.timestamp)}), forceHotUpdate ${publish.forceHotUpdate.hash}, forceUpgrade ${publish.forceUpgrade.hash} (${iso(publish.forceUpgrade.timestamp)})`);
  if (from === to) return log('up to date');
  if (local.gitTimestamp > publish.version.timestamp) return log('local build is newer than the published one: no update');
  if (publish.forceUpgrade.hash.length > 0 && local.gitTimestamp < publish.forceUpgrade.timestamp && !flags.to) {
    return log(`this build predates forceUpgrade: the game would send the user to install ${publish.packageUrl}`);
  }

  const name = `${from}-${to}`;
  const diffInfo = await getJson(`${base}/diff-ver/${name}.json`).catch((err) => die(`${err.message}\nno package for ${name}; the CDN keeps only the from->to pairs it was built for`));
  log(`diff     ${name}: ${(diffInfo.zipSize / 1048576).toFixed(1)} MB, md5 ${diffInfo.zipMd5}`);
  if (flags.check) return;

  const pkg = path.join(root, 'diff-pkg', `${name}.diff`);
  await ensurePackage(`${base}/diff-pkg/${name}.diff`, pkg, diffInfo);
  mkdirSync(path.join(root, 'diff-ver'), { recursive: true });
  writeFileSync(path.join(root, 'diff-ver', `${name}.json`), JSON.stringify(diffInfo) + '\n');
  writeFileSync(path.join(root, 'top-version.json'), JSON.stringify(publish, null, 1) + '\n');

  const outDir = path.join(root, to);
  const only = flags.only ? new RegExp(flags.only) : null;
  log(`extract  ${path.relative(ROOT, pkg)} -> ${path.relative(ROOT, outDir)}${only ? ` (only /${flags.only}/)` : ''}`);
  const stats = await extract(pkg, outDir, only);
  log(`         ${stats.blocks} LZ4 blocks, ${(stats.plainBytes / 1048576).toFixed(1)} MB plain in ${stats.seconds.toFixed(1)}s: ${stats.entries} entries, ${stats.files} files (${(stats.bytes / 1048576).toFixed(1)} MB), ${stats.written} written, ${stats.skipped} skipped`);
  log(`         files by extension: ${byExt(stats.names)}`);

  const newManifest = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  if (newManifest.gitHash !== to) die(`extracted manifest is ${newManifest.gitHash}, expected ${to}`);
  const report = compareManifests(local.files, newManifest.files);
  const changedSet = new Set([...report.added, ...report.changed]);
  let verified = 0;
  const mismatches = [];
  let reshipped = 0;
  for (const [entry, md5] of stats.md5) {
    const expected = newManifest.files[entry];
    if (expected === undefined) continue; // manifest.json itself and anything unlisted
    if (expected !== md5) mismatches.push(entry);
    else verified++;
    if (!changedSet.has(entry)) reshipped++;
  }
  log(`manifest ${newManifest.gitHash} (${iso(newManifest.gitTimestamp)}): ${Object.keys(newManifest.files).length} files`);
  log(`         vs ${from}: ${report.changed.length} changed, ${report.added.length} added, ${report.removed.length} removed, ${report.unchanged} unchanged`);
  log(`         changed+added by extension: ${byExt([...report.changed, ...report.added])}`);
  log(`         ${verified} extracted files match the manifest${mismatches.length ? `, ${mismatches.length} MISMATCH: ${mismatches.slice(0, 5).join(', ')}` : ''}; ${reshipped} entries were unchanged files shipped again`);
  if (mismatches.length) process.exitCode = 1;
  for (const [label, list] of [['changed', report.changed], ['added', report.added], ['removed', report.removed]]) {
    const code = list.filter((f) => CODE.test(f));
    if (code.length) log(`code ${label.padEnd(8)} ${code.length}: ${code.slice(0, 10).join(', ')}${code.length > 10 ? ' …' : ''}`);
  }
  const wasms = [];
  for (const entry of stats.names) {
    if (!/\.bin$/i.test(entry) || (only && !only.test(entry))) continue;
    if (startsWithWasm(path.join(outDir, entry))) {
      wasms.push(entry);
      log(`wasm     ${entry} is in the package`);
    }
    if (CONFIG_AUTO.test(entry)) log(`config   ${entry} (config/auto) is in the package`);
  }
  if (wasms.length) syncNsWasm(outDir, wasms);
  const launchers = [...stats.names].filter((f) => /^(realMain\.js(\.next)?|main\.js|application\.[^.]+\.js|cloverEnv\.js)$/.test(f));
  if (launchers.length) log(`launcher ${launchers.join(', ')}`);

  // from here on this version counts as installed, so the next run chains from it
  const state = { hash: to, from, appliedAt: new Date().toISOString(), dir: path.relative(ROOT, outDir), partial: only ? flags.only : null };
  const stateFile = path.join(root, 'current.json');
  const saveState = () => writeFileSync(stateFile, JSON.stringify(state, null, 1) + '\n');
  saveState();
  if (flags['no-decrypt']) return log(`state    ${path.relative(ROOT, stateFile)}`);
  const decrypted = `${outDir}.decrypted`;
  state.decrypted = path.relative(ROOT, decrypted);
  log(`decrypt  jsc -> ${path.relative(ROOT, decrypted)}`);
  const run = spawnSync('python3', ['-I', path.join(ROOT, 'scripts/decrypt/jsc_all.py'), outDir, '--out', decrypted, ...(flags.key ? ['--key', flags.key] : [])], { encoding: 'utf8' });
  if (run.status !== 0) die(`jsc_all.py exited with ${run.status}\n${run.stdout}${run.stderr}`);
  for (const line of run.stdout.split('\n')) if (/^(wasm:|done:)|FAIL/.test(line)) log(`         ${line}`);

  const bundle = findMainBundle(decrypted);
  const before = findMainBundle(path.join(ROOT, 'apk-decrypt/assets'));
  if (bundle) {
    const now = versionOf(bundle);
    const old = before ? versionOf(before) : null;
    Object.assign(state, { bundle: path.relative(ROOT, bundle), buildVersion: now.buildVersion, clientVersion: now.clientVersion });
    log(`bundle   ${state.bundle}`);
    log(`version  buildVersion ${old?.buildVersion} -> ${now.buildVersion}, clientVersion ${old?.clientVersion} -> ${now.clientVersion}`);
    if (old) {
      const added = [...now.commands].filter((c) => !old.commands.has(c));
      const removed = [...old.commands].filter((c) => !now.commands.has(c));
      log(`commands +${added.length}${added.length ? `: ${added.join(', ')}` : ''}; -${removed.length}${removed.length ? `: ${removed.join(', ')}` : ''}`);
    }
    if (!flags['no-catalog']) {
      log('catalog  rebuilding packages/protocol/data/api.json, command-names.ts and docs/api-catalog.md from the new bundle');
      const auto = [...stats.names].find((f) => CONFIG_AUTO.test(f));
      const catalog = spawnSync('python3', ['-I', path.join(ROOT, 'scripts/net/catalog.py'), '--bundle', bundle, ...(auto ? ['--auto', path.join(outDir, auto)] : [])], { encoding: 'utf8' });
      if (catalog.status !== 0) die(`catalog.py exited with ${catalog.status}\n${catalog.stdout}${catalog.stderr}`);
      for (const line of catalog.stdout.split('\n').filter(Boolean)) log(`         ${line}`);
      // the claim gate's tables (unlock stages, reward rows, action awards) come out of the same update
      log('config   rebuilding packages/features/src/generated/game-tables.ts from the new config tables');
      // current.json is only rewritten below, so name the new bundle and resources explicitly
      const tables = spawnSync(process.execPath, [
        path.join(ROOT, 'scripts/config/extract.mjs'), '--bundle', bundle, '--resources', path.join(outDir, 'assets/resources'),
      ], { encoding: 'utf8' });
      if (tables.status !== 0) die(`extract.mjs exited with ${tables.status}\n${tables.stdout}${tables.stderr}`);
      for (const line of tables.stdout.split('\n').filter(Boolean)) log(`         ${line}`);
    }
  }
  saveState();
  log(`state    ${path.relative(ROOT, stateFile)}`);
}

main().catch((err) => die(err.stack ?? String(err)));
