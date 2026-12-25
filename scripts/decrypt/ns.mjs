#!/usr/bin/env node
/**
 * Call the game's `ns` wasm (Rust crate `wasm_encrypt`) from Node, with the interface of the
 * in-game module `ns.ts`.
 *
 *   node scripts/decrypt/ns.mjs [path/to/ns.wasm]     self-check
 *   import { loadNs } from './scripts/decrypt/ns.mjs'
 *
 *   const ns = await loadNs();
 *   const cipher = ns.e(new TextEncoder().encode('{"a":1}'));   // Uint8Array
 *   const plain = ns.d(cipher);                                 // Uint8Array
 *
 *   d(bytes) -> bytes   decrypt a response body; it rejects the output of e() / ge()
 *   e(bytes) -> bytes   encrypt a request body
 *   ge(bytes) -> bytes  encrypt a PveGameRequestDataBase request body
 *   gs(bytes, mode)     hand over the battle data JSON and the battleMode
 *   ga(code, value)     report a battle event (0..7) or a class code signature (10001..)
 *   fp(code, value)     same channel as ga, second registry
 *   n() -> number       running value the game uses as an obfuscation seed (EA.ts)
 *
 * The wasm-bindgen glue below transcribes the `ns.ts` module of the main bundle
 * (apk-decrypt/assets/assets/main/index.*.js). Import names carry a build hash suffix
 * (__wbg_random_dcc13e3a22966e32), so they are matched by prefix; an unknown import is an error.
 *
 * One deliberate difference to plain Node: the wasm is shown a global without `crypto`. On its
 * browser path (crypto.getRandomValues into a JS array, copied back into wasm memory) the glue
 * hands that array over as owned while the wasm keeps using its slot, which corrupts the
 * externref heap and never delivers the random bytes. That is plain JS semantics, so the path is
 * broken wherever it is taken. Without `crypto` the wasm detects Node instead and
 * require('crypto').randomFillSync writes straight into wasm memory.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const DEFAULT_WASM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../apk-decrypt/wasm/ns.wasm');
const decoder = new TextDecoder();

export async function loadNs(wasmPath = DEFAULT_WASM) {
  let wasm;
  const withoutWebCrypto = (global) => new Proxy(global, {
    get: (target, key) => (key === 'crypto' || key === 'msCrypto' ? undefined : Reflect.get(target, key)),
  });
  // wasm-bindgen externref heap: 128 free slots, then undefined / null / true / false
  const heap = new Array(128).fill(undefined);
  heap.push(undefined, null, true, false);
  let heapNext = heap.length;
  const add = (value) => {
    if (heapNext === heap.length) heap.push(heap.length + 1);
    const slot = heapNext;
    heapNext = heap[slot];
    heap[slot] = value;
    return slot;
  };
  const getObject = (slot) => heap[slot];
  const takeObject = (slot) => {
    const value = getObject(slot);
    if (slot >= 132) {
      heap[slot] = heapNext;
      heapNext = slot;
    }
    return value;
  };
  // the wasm reads a thrown JS exception back through __wbindgen_exn_store
  const guard = (fn) => {
    try {
      return fn();
    } catch (err) {
      wasm.__wbindgen_exn_store(add(err));
    }
  };
  let bytes8 = null;
  let view = null;
  const memory = () => {
    if (bytes8 === null || bytes8.byteLength === 0) bytes8 = new Uint8Array(wasm.memory.buffer);
    return bytes8;
  };
  const dataView = () => {
    if (view === null || view.buffer.detached || (view.buffer.detached === undefined && view.buffer !== wasm.memory.buffer)) {
      view = new DataView(wasm.memory.buffer);
    }
    return view;
  };
  const text = (ptr, len) => {
    ptr >>>= 0;
    return decoder.decode(memory().subarray(ptr, ptr + len));
  };
  const passBytes = (bytes) => {
    const ptr = wasm.__wbindgen_malloc(bytes.length, 1) >>> 0;
    memory().set(bytes, ptr);
    return ptr;
  };

  const IMPORTS = {
    __wbindgen_object_clone_ref: (a) => add(getObject(a)),
    __wbindgen_object_drop_ref: (a) => takeObject(a),
    __wbindgen_string_new: (ptr, len) => add(text(ptr, len)),
    __wbindgen_number_new: (value) => add(value),
    __wbindgen_is_undefined: (a) => getObject(a) === undefined,
    __wbindgen_is_null: (a) => getObject(a) === null,
    __wbindgen_is_object: (a) => {
      const value = getObject(a);
      return typeof value === 'object' && value !== null;
    },
    __wbindgen_is_string: (a) => typeof getObject(a) === 'string',
    __wbindgen_is_function: (a) => typeof getObject(a) === 'function',
    __wbindgen_memory: () => add(wasm.memory),
    __wbindgen_throw: (ptr, len) => {
      throw new Error(text(ptr, len));
    },
    // environment probes of the getrandom JS shim
    __wbg_random_: () => Math.random(),
    __wbg_crypto_: (a) => add(getObject(a).crypto),
    __wbg_msCrypto_: (a) => add(getObject(a).msCrypto),
    __wbg_getRandomValues_: (a, b) => guard(() => getObject(a).getRandomValues(takeObject(b))),
    __wbg_randomFillSync_: (a, b) => guard(() => getObject(a).randomFillSync(takeObject(b))),
    __wbg_process_: (a) => add(getObject(a).process),
    __wbg_versions_: (a) => add(getObject(a).versions),
    __wbg_node_: (a) => add(getObject(a).node),
    __wbg_require_: () => guard(() => add(require)),
    __wbg_self_: () => guard(() => add(globalThis.self.self)),
    __wbg_window_: () => guard(() => add(globalThis.window.window)),
    __wbg_globalThis_: () => guard(() => add(withoutWebCrypto(globalThis.globalThis))),
    __wbg_global_: () => guard(() => add(withoutWebCrypto(globalThis.global.global))),
    // generic JS reflection helpers
    __wbg_newnoargs_: (ptr, len) => add(new Function(text(ptr, len))),
    __wbg_call_: (fn, thisArg, ...args) => guard(() => add(getObject(fn).call(getObject(thisArg), ...args.map(getObject)))),
    __wbg_get_: (obj, key) => guard(() => add(Reflect.get(getObject(obj), getObject(key)))),
    __wbg_new_: (len) => add(new Uint8Array(getObject(len))),
    __wbg_newwithlength_: (len) => add(new Uint8Array(len >>> 0)),
    __wbg_newwithbyteoffsetandlength_: (buf, offset, len) => add(new Uint8Array(getObject(buf), offset >>> 0, len >>> 0)),
    __wbg_buffer_: (a) => add(getObject(a).buffer),
    __wbg_subarray_: (a, start, end) => add(getObject(a).subarray(start >>> 0, end >>> 0)),
    __wbg_set_: (target, source, offset) => getObject(target).set(getObject(source), offset >>> 0),
  };
  const prefixHandler = (name) => {
    const match = Object.keys(IMPORTS).find((key) => key.endsWith('_') && name.startsWith(key));
    return match && IMPORTS[match];
  };

  const module = await WebAssembly.compile(readFileSync(wasmPath));
  const imports = {};
  for (const { module: moduleName, name } of WebAssembly.Module.imports(module)) {
    const handler = IMPORTS[name] || prefixHandler(name);
    if (!handler) {
      throw new Error(`${moduleName}.${name} is missing from the glue in ${fileURLToPath(import.meta.url)}; transcribe it from ns.ts`);
    }
    (imports[moduleName] ??= {})[name] = handler;
  }
  wasm = (await WebAssembly.instantiate(module, imports)).exports;

  // Result<Vec<u8>, JsValue> comes back as (ptr, len, error, error_flag) through a 16 byte stack slot
  const readVector = (ret) => {
    const ptr = dataView().getInt32(ret, true);
    const len = dataView().getInt32(ret + 4, true);
    const err = dataView().getInt32(ret + 8, true);
    if (dataView().getInt32(ret + 12, true)) throw takeObject(err);
    const out = memory().subarray(ptr, ptr + len).slice();
    wasm.__wbindgen_free(ptr, len, 1);
    return out;
  };
  const bytesToBytes = (call) => (bytes) => {
    const ret = wasm.__wbindgen_add_to_stack_pointer(-16);
    try {
      call(ret, passBytes(bytes), bytes.length);
      return readVector(ret);
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  };

  return {
    d: bytesToBytes((ret, ptr, len) => wasm.d(ret, ptr, len)),
    e: bytesToBytes((ret, ptr, len) => wasm.e(ret, ptr, len)),
    ge: bytesToBytes((ret, ptr, len) => wasm.ge(ret, ptr, len)),
    gs(bytes, mode) {
      const ret = wasm.__wbindgen_add_to_stack_pointer(-16);
      try {
        wasm.gs(ret, passBytes(bytes), bytes.length, mode);
        const err = dataView().getInt32(ret, true);
        if (dataView().getInt32(ret + 4, true)) throw takeObject(err);
      } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
      }
    },
    ga: (code, value) => wasm.ga(code, value),
    fp: (code, value) => wasm.fp(code, value),
    n: () => wasm.n(),
  };
}

async function selfCheck(wasmPath) {
  const bytes = readFileSync(wasmPath);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  console.log(`wasm     ${wasmPath}`);
  console.log(`         ${bytes.length} bytes, sha256 ${sha256}`);
  const encode = (value) => new TextEncoder().encode(value);
  const differs = (a, b) => !Buffer.from(a).equals(Buffer.from(b));
  const checks = [];
  const check = (label, ok, detail) => {
    checks.push(ok);
    console.log(`${label.padEnd(11)}${ok ? 'ok  ' : 'FAIL'} ${detail}`);
  };
  const ns = await loadNs(wasmPath);
  const other = await loadNs(wasmPath);
  const first = ns.e(encode('{}'));
  check('e', differs(first, ns.e(encode('{}'))) && differs(first, other.e(encode('{}'))), `${first.length} bytes for "{}"; ciphertext differs per call and per instance`);
  const long = ns.e(encode(JSON.stringify({ blob: 'x'.repeat(400) })));
  check('size', long.length > first.length, `2 byte input -> ${first.length} bytes, 414 byte input -> ${long.length} bytes`);
  check('ge', ns.ge(encode('{}')).length === first.length, `same length as e for "{}"`);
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
    console.log('d         decrypted an e() ciphertext, which is not expected');
  } catch (err) {
    console.log(`d         rejects an e() ciphertext (${String(err)}); it decrypts server responses, and this check has none`);
  }
  return checks.every(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = (await selfCheck(process.argv[2] ?? DEFAULT_WASM)) ? 0 : 1;
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
}
