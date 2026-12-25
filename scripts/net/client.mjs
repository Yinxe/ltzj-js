#!/usr/bin/env node
/**
 * Standalone client for the game's HTTP protocol: the "p.f" endpoint of `NetConnectionHttp`.
 *
 *   node scripts/net/client.mjs zones
 *   node scripts/net/client.mjs cmds [keyword]            commands whose name/class contains keyword
 *   node scripts/net/client.mjs show <UpCmdName|cmdId>    class, fields and defaults of one command
 *   node scripts/net/client.mjs send <UpCmdName|cmdId> [key=value ...] [--json '{"k":v}']
 *                                  [--zone N | --url URL] [--sid S] [--uid U] [--seq N] [--os OS]
 *                                  [--build-version N]  override head.cmdVersion (default: the catalog's)
 *                                  [--state FILE | --no-state] [--dry-run] [--save-raw FILE] [--timeout MS]
 *   node scripts/net/client.mjs login --open-id ID [--flow-type N] [send flags]   UpCmdLogin, keeps uid/sid
 *   node scripts/net/client.mjs decrypt FILE               decrypt a saved response body
 *   node scripts/net/client.mjs selftest                   build + encrypt offline, no network
 *
 * Request: JSON of the request data (`head` first, then the fields in class order, undefined fields
 * dropped) → `ns.e` (or `ns.ge` for PveGameRequestDataBase) → POST application/octet-stream.
 * Response: `ns.d` → UTF-8 → JSON `{ head: { cmdId, success, state, msg, ... }, ...body }`.
 *
 * `docs/api.json` (from scripts/net/catalog.py) supplies ids, field order and defaults; the wasm
 * comes from scripts/decrypt/ns.mjs. uid/sid and the request sequence persist in a state file
 * (default .ltzj-session.json, git-ignored) so several calls share one session.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadNs } from '../decrypt/ns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CATALOG = path.join(ROOT, 'docs/api.json');
const DEFAULT_STATE = path.join(ROOT, '.ltzj-session.json');
const RELEASE_ZONE = 3; // NetClientClover.ZONE_RELEASE
const BOOLEAN_FLAGS = new Set(['dry-run', 'no-state', 'quiet', 'help', 'insecure']);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function parseArgs(argv) {
  const args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const eq = key.indexOf('=');
      if (eq >= 0) args.flags[key.slice(0, eq)] = key.slice(eq + 1);
      else if (BOOLEAN_FLAGS.has(key)) args.flags[key] = true;
      else if (i + 1 < argv.length) args.flags[key] = argv[++i];
      else args.flags[key] = true;
    } else {
      args._.push(a);
    }
  }
  return args;
}

function usage() {
  const lines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
  const end = lines.findIndex((l, i) => i > 1 && /^\s*\*\//.test(l));
  console.log(lines.slice(2, end).map((l) => l.replace(/^ \* ?/, '')).join('\n').trim());
}

function loadCatalog() {
  if (!existsSync(CATALOG)) {
    throw new Error(`${CATALOG} is missing; run: python3 -I scripts/net/catalog.py`);
  }
  return JSON.parse(readFileSync(CATALOG, 'utf8'));
}

function findCommand(catalog, key) {
  const http = catalog.commands.filter((c) => c.channel === 'http');
  return http.find((c) => c.name === key || c.class === key || String(c.id) === key)
    ?? http.find((c) => c.name.toLowerCase() === key.toLowerCase());
}

function zoneUrl(catalog, zone) {
  const z = catalog.zones.find((x) => x.id === Number(zone));
  if (!z) throw new Error(`zone ${zone} is not in cfg_zone_data; see "zones"`);
  return z.url;
}

function readState(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

function writeState(file, state) {
  writeFileSync(file, JSON.stringify(state, null, 1) + '\n', { mode: 0o600 });
}

function parseValue(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Fields given on the command line: key=value pairs, values parsed as JSON when they parse. */
function parsePairs(pairs) {
  const out = {};
  for (const p of pairs) {
    const eq = p.indexOf('=');
    if (eq < 0) throw new Error(`expected key=value, got "${p}"`);
    out[p.slice(0, eq)] = parseValue(p.slice(eq + 1));
  }
  return out;
}

function buildHead(cmd, constants, { seq, sid, uid, timestamp, os, data2, buildVersion }) {
  const head = {
    cmdDataSplitLength: 0,
    cmdId: cmd.id,
    cmdLength: 0,
    cmdSequence: seq,
    cmdVersion: buildVersion ?? constants.buildVersion,
    headVersion: constants.requestHeadVersion,
    timestamp,
    crcVerify: 0,
    platform: 0, // PlatformType.Android
    reconnect: false,
    sid,
    uid,
    os,
  };
  if (data2 !== undefined) head.data2 = data2;
  return head;
}

/** The JSON the game would send: head, then RequestDataBase's own fields, then the class fields. */
function buildBody(cmd, constants, input, opts) {
  const body = { head: buildHead(cmd, constants, opts) };
  Object.assign(body, { sid: opts.sid, uid: opts.uid, reconnect: false, platform: 0, crcVerify: 0 });
  const unknown = new Set(Object.keys(input));
  for (const field of cmd.fields) {
    if (field.name in input) {
      body[field.name] = input[field.name];
    } else if (field.kind === 'literal') {
      body[field.name] = field.default;
    } else {
      continue; // unset: JSON.stringify drops undefined; expr: the game computes it at runtime
    }
    unknown.delete(field.name);
  }
  for (const name of unknown) body[name] = input[name]; // not in the catalog: pass through
  return body;
}

function listFields(cmd) {
  return cmd.fields.map((f) => (f.kind === 'literal' ? `${f.name}=${JSON.stringify(f.default)}` : f.name)).join(', ');
}

async function post(url, cipher, timeoutMs) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: cipher,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
}

async function send(catalog, ns, argv, flags) {
  const [key, ...rest] = argv;
  if (!key) throw new Error('send needs a command: send <UpCmdName|cmdId> [key=value ...]');
  const cmd = findCommand(catalog, key);
  if (!cmd) throw new Error(`unknown command "${key}"; try "cmds ${key}"`);
  const stateFile = flags.state ?? DEFAULT_STATE;
  const useFile = !flags['no-state'];
  const state = useFile ? readState(stateFile) : {};
  const input = { ...(flags.json ? JSON.parse(flags.json) : {}), ...parsePairs(rest) };
  const seq = flags.seq !== undefined ? Number(flags.seq) : (state.seq = (Number(state.seq) || 0) + 1);
  const url = flags.url ?? state.url ?? zoneUrl(catalog, flags.zone ?? RELEASE_ZONE);
  const options = {
    seq,
    sid: flags.sid ?? state.sid ?? '',
    uid: flags.uid ?? state.uid ?? '',
    timestamp: Date.now(), // TimeTool.currentTime before any server offset is known
    os: flags.os ?? 'Android',
    data2: flags['data-2'],
    buildVersion: flags['build-version'] !== undefined ? Number(flags['build-version']) : undefined,
  };
  const plain = encoder.encode(JSON.stringify(buildBody(cmd, catalog.constants, input, options)));
  const cipher = ns[cmd.encrypt](plain);
  if (flags['dry-run']) {
    console.log(`POST ${url}`);
    console.log(decoder.decode(plain));
    console.log(`-> ns.${cmd.encrypt}: ${cipher.length} bytes (${plain.length} plain), magic ${Buffer.from(cipher.subarray(0, 4)).toString('latin1')}`);
    if (useFile) writeState(stateFile, state);
    return;
  }
  const { status, bytes } = await post(url, cipher, Number(flags.timeout ?? 8000));
  if (flags['save-raw']) writeFileSync(flags['save-raw'], bytes);
  let text;
  try {
    text = decoder.decode(ns.d(bytes));
  } catch (err) {
    throw new Error(`ns.d failed on the ${bytes.length} byte response (HTTP ${status}): ${String(err)}`);
  }
  const json = JSON.parse(text);
  const ok = json?.head?.success === true && (json.head.state === undefined || json.head.state === 0);
  state.url = url;
  if (json.uid !== undefined) state.uid = json.uid;
  if (json.sid !== undefined) state.sid = json.sid;
  if (json.openId !== undefined) state.openId = json.openId;
  if (useFile) writeState(stateFile, state);
  if (!flags.quiet) {
    console.error(`# ${cmd.name}(${cmd.id}) -> ${json?.head?.cmdId} seq ${seq} HTTP ${status} ${bytes.length} bytes ${ok ? 'ok' : 'FAILED'}`);
    console.error(useFile
      ? `# state ${path.relative(ROOT, stateFile)}: uid=${state.uid ?? ''} sid=${state.sid ?? ''} seq=${state.seq}`
      : '# state not saved (--no-state)');
  }
  console.log(JSON.stringify(json, null, flags.quiet ? undefined : 2));
  if (!ok) process.exitCode = 2;
}

async function selftest(catalog, ns) {
  const cmd = findCommand(catalog, 'UpCmdIndex');
  const body = buildBody(cmd, catalog.constants, {}, { seq: 1, sid: '', uid: '', timestamp: 1700000000000, os: 'Android' });
  const plain = encoder.encode(JSON.stringify(body));
  const cipher = ns.e(plain);
  const magic = Buffer.from(cipher.subarray(0, 4)).toString('latin1');
  const head = body.head;
  const expectedHead = {
    cmdDataSplitLength: 0, cmdId: 1, cmdLength: 0, cmdSequence: 1, cmdVersion: catalog.constants.buildVersion,
    headVersion: catalog.constants.requestHeadVersion, timestamp: 1700000000000, crcVerify: 0, platform: 0,
    reconnect: false, sid: '', uid: '', os: 'Android',
  };
  const checks = [
    ['head layout', JSON.stringify(head) === JSON.stringify(expectedHead) && Object.keys(body).join() === 'head,sid,uid,reconnect,platform,crcVerify', JSON.stringify(body)],
    ['magic', magic === 'LTZJ', magic],
    ['size = plain + 260', cipher.length === plain.length + 260, `${plain.length} -> ${cipher.length}`],
    ['pve uses ge', findCommand(catalog, 'UpCmdPveGameEnd').encrypt === 'ge' && ns.ge(plain).length === cipher.length, ''],
  ];
  let ok = true;
  for (const [label, pass, detail] of checks) {
    ok &&= pass;
    console.log(`${label.padEnd(22)}${pass ? 'ok  ' : 'FAIL'} ${detail}`);
  }
  process.exitCode = ok ? 0 : 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [action, ...rest] = args._;
  const flags = args.flags;
  if (!action || flags.help) return usage();
  const catalog = loadCatalog();
  switch (action) {
    case 'zones':
      for (const z of catalog.zones) console.log(`${String(z.id).padStart(2)}  ${(z.const ?? '').padEnd(13)} ${z.desc.padEnd(10)} ${z.url}${z.url2 ? `  (backup ${z.url2})` : ''}`);
      return;
    case 'cmds': {
      const keyword = (rest[0] ?? '').toLowerCase();
      for (const c of catalog.commands.filter((c) => c.channel === 'http' && `${c.name} ${c.class ?? ''}`.toLowerCase().includes(keyword))) {
        console.log(`${String(c.id).padStart(3)}  ${c.name.padEnd(44)} ${(c.class ?? '—').padEnd(36)} ${listFields(c).slice(0, 90)}`);
      }
      return;
    }
    case 'show': {
      const cmd = findCommand(catalog, rest[0]);
      if (!cmd) throw new Error(`unknown command "${rest[0]}"`);
      console.log(JSON.stringify(cmd, null, 2));
      return;
    }
    case 'login': {
      if (!flags['open-id']) throw new Error('login needs --open-id ID (see docs/api.md for how the game obtains it)');
      // paymentType/paymentChannel are what NetConnectionCloverFront.createLoginRequest sets for the app
      const extra = flags.json ? [] : [`paymentType=${catalog.cloverEnv.channel}`, `paymentChannel=${flags.os ?? 'Android'}`];
      return send(catalog, await loadNs(), ['UpCmdLogin', `openId=${flags['open-id']}`, ...(flags['flow-type'] ? [`flowType=${flags['flow-type']}`] : []), ...rest, ...extra], flags);
    }
    case 'send':
      return send(catalog, await loadNs(), rest, flags);
    case 'decrypt': {
      const ns = await loadNs();
      const bytes = new Uint8Array(readFileSync(rest[0]));
      console.log(decoder.decode(ns.d(bytes)));
      return;
    }
    case 'selftest':
      return selftest(catalog, await loadNs());
    default:
      usage();
      throw new Error(`unknown action "${action}"`);
  }
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exitCode = 1;
});
