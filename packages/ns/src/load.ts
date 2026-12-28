// 加载游戏的 `ns` wasm（Rust crate `wasm_encrypt`），并以游戏内模块 `ns.ts` 的
// 接口对外暴露。
//
// 下面的 wasm-bindgen 胶水代码转写自主包的 `ns.ts` 模块。导入名称带有构建哈希
// 后缀（`__wbg_random_dcc13e3a22966e32`），因此按前缀匹配；未知导入会报错。
// wasm 的定位过程及各导出的作用见 docs/decrypt.md。

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Ns } from './types.ts';

/** 环境变量，指向要使用的 wasm，以替代打包的副本。 */
export const NS_WASM_ENV = 'LTZJ_NS_WASM';

/** 随本包提供的 wasm。`dist/` 与 `src/` 处于同一深度，因此两者都适用。 */
export const PACKAGED_WASM: URL = new URL('../ns.wasm', import.meta.url);

/** 优先显式参数，其次 `$LTZJ_NS_WASM`，最后使用打包的副本。 */
export function resolveWasmPath(wasmPath?: string): string {
  if (wasmPath !== undefined) return requireFile(wasmPath, 'the path passed to loadNs()');
  const fromEnv = process.env[NS_WASM_ENV];
  if (fromEnv) return requireFile(fromEnv, `$${NS_WASM_ENV}`);
  return requireFile(fileURLToPath(PACKAGED_WASM), 'the copy packaged in @ltzj/ns');
}

function requireFile(path: string, source: string): string {
  if (!existsSync(path)) {
    throw new Error(`ns.wasm not found at ${path} (${source})`);
  }
  return path;
}

interface NsExports {
  memory: WebAssembly.Memory;
  __wbindgen_exn_store(ptr: number): void;
  __wbindgen_malloc(size: number, align: number): number;
  __wbindgen_free(ptr: number, size: number, align: number): void;
  __wbindgen_add_to_stack_pointer(delta: number): number;
  d(ret: number, ptr: number, len: number): void;
  e(ret: number, ptr: number, len: number): void;
  ge(ret: number, ptr: number, len: number): void;
  gs(ret: number, ptr: number, len: number, mode: number): void;
  ga(code: number, value: number): void;
  fp(code: number, value: number): void;
  n(): number;
}

type ImportHandler = (...args: number[]) => unknown;

/** DataView 视角下的缓冲区：`detached` 用于区分已随内存增长而失效的缓冲区（引擎支持该属性时）。 */
type MaybeDetached = ArrayBuffer & { detached?: boolean };

const require = createRequire(import.meta.url);
const decoder = new TextDecoder();

export async function loadNs(wasmPath?: string): Promise<Ns> {
  const resolved = resolveWasmPath(wasmPath);
  const module = await WebAssembly.compile(readFileSync(resolved));
  return instantiate(module);
}

async function instantiate(module: WebAssembly.Module): Promise<Ns> {
  let wasm!: NsExports;

  // 与普通 Node 环境的一处刻意差异：向 wasm 展示的全局对象不含 `crypto`。
  // 在其浏览器路径上（用 crypto.getRandomValues 写入 JS 数组，再复制回 wasm 内存），
  // 胶水代码会在 wasm 仍使用该槽位时就把数组作为所有权对象交出，从而破坏 externref 堆，
  // 导致随机字节永远无法送达。这是纯 JS 语义问题，因此只要走这条路径就会出错。
  // 没有 `crypto` 时，wasm 会转而识别为 Node 环境，并由
  // require('crypto').randomFillSync 直接写入 wasm 内存。
  const withoutWebCrypto = (global: object): object =>
    new Proxy(global, {
      get: (target, key) => (key === 'crypto' || key === 'msCrypto' ? undefined : Reflect.get(target, key)),
    });

  // wasm-bindgen 的 externref 堆：128 个空闲槽位，随后是 undefined / null / true / false
  const heap: unknown[] = new Array<unknown>(128).fill(undefined);
  heap.push(undefined, null, true, false);
  let heapNext = heap.length;
  const add = (value: unknown): number => {
    if (heapNext === heap.length) heap.push(heap.length + 1);
    const slot = heapNext;
    heapNext = heap[slot] as number;
    heap[slot] = value;
    return slot;
  };
  const getObject = (slot: number): unknown => heap[slot];
  const takeObject = (slot: number): unknown => {
    const value = heap[slot];
    if (slot >= 132) {
      heap[slot] = heapNext;
      heapNext = slot;
    }
    return value;
  };

  // wasm 通过 __wbindgen_exn_store 读回抛出的 JS 异常
  const guard = (fn: () => unknown): unknown => {
    try {
      return fn();
    } catch (err) {
      wasm.__wbindgen_exn_store(add(err));
      return undefined;
    }
  };

  let bytes8: Uint8Array | null = null;
  let view: DataView | null = null;
  const memory = (): Uint8Array => {
    if (bytes8 === null || bytes8.byteLength === 0) bytes8 = new Uint8Array(wasm.memory.buffer);
    return bytes8;
  };
  const dataView = (): DataView => {
    const buffer = view?.buffer as MaybeDetached | undefined;
    if (
      view === null ||
      buffer === undefined ||
      buffer.detached ||
      (buffer.detached === undefined && buffer !== wasm.memory.buffer)
    ) {
      view = new DataView(wasm.memory.buffer);
    }
    return view;
  };
  const text = (ptr: number, len: number): string => {
    ptr >>>= 0;
    return decoder.decode(memory().subarray(ptr, ptr + len));
  };
  const passBytes = (bytes: Uint8Array): number => {
    const ptr = wasm.__wbindgen_malloc(bytes.length, 1) >>> 0;
    memory().set(bytes, ptr);
    return ptr;
  };

  const IMPORTS: Record<string, ImportHandler> = {
    __wbindgen_object_clone_ref: (a) => add(getObject(a)),
    __wbindgen_object_drop_ref: (a) => {
      takeObject(a);
    },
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
    // getrandom JS shim 的环境探测
    __wbg_random_: () => Math.random(),
    __wbg_crypto_: (a) => add((getObject(a) as { crypto: unknown }).crypto),
    __wbg_msCrypto_: (a) => add((getObject(a) as { msCrypto: unknown }).msCrypto),
    __wbg_getRandomValues_: (a, b) =>
      guard(() => (getObject(a) as { getRandomValues(array: unknown): unknown }).getRandomValues(takeObject(b))),
    __wbg_randomFillSync_: (a, b) =>
      guard(() => (getObject(a) as { randomFillSync(buffer: unknown): unknown }).randomFillSync(takeObject(b))),
    __wbg_process_: (a) => add((getObject(a) as { process: unknown }).process),
    __wbg_versions_: (a) => add((getObject(a) as { versions: unknown }).versions),
    __wbg_node_: (a) => add((getObject(a) as { node: unknown }).node),
    __wbg_require_: () => guard(() => add(require)),
    __wbg_self_: () => guard(() => add((globalThis as unknown as { self: { self: unknown } }).self.self)),
    __wbg_window_: () => guard(() => add((globalThis as unknown as { window: { window: unknown } }).window.window)),
    __wbg_globalThis_: () => guard(() => add(withoutWebCrypto(globalThis.globalThis))),
    __wbg_global_: () => guard(() => add(withoutWebCrypto((globalThis as unknown as { global: object }).global))),
    // 通用的 JS 反射辅助函数
    __wbg_newnoargs_: (ptr, len) => add(new Function(text(ptr, len))),
    __wbg_call_: (fn, thisArg, ...args) =>
      guard(() => (getObject(fn) as (...rest: unknown[]) => unknown).call(getObject(thisArg), ...args.map(getObject))),
    __wbg_get_: (obj, key) => guard(() => Reflect.get(getObject(obj) as object, getObject(key) as PropertyKey)),
    __wbg_new_: (len) => add(new Uint8Array(getObject(len) as number)),
    __wbg_newwithlength_: (len) => add(new Uint8Array(len >>> 0)),
    __wbg_newwithbyteoffsetandlength_: (buf, offset, len) =>
      add(new Uint8Array(getObject(buf) as ArrayBufferLike, offset >>> 0, len >>> 0)),
    __wbg_buffer_: (a) => add((getObject(a) as { buffer: unknown }).buffer),
    __wbg_subarray_: (a, start, end) => add((getObject(a) as Uint8Array).subarray(start >>> 0, end >>> 0)),
    __wbg_set_: (target, source, offset) => {
      (getObject(target) as Uint8Array).set(getObject(source) as Uint8Array, offset >>> 0);
    },
  };
  const prefixHandler = (name: string): ImportHandler | undefined => {
    const match = Object.keys(IMPORTS).find((key) => key.endsWith('_') && name.startsWith(key));
    return match === undefined ? undefined : IMPORTS[match];
  };

  const imports: Record<string, Record<string, ImportHandler>> = {};
  for (const { module: moduleName, name } of WebAssembly.Module.imports(module)) {
    const handler = IMPORTS[name] ?? prefixHandler(name);
    if (!handler) {
      throw new Error(`${moduleName}.${name} is missing from the glue in ${import.meta.url}; transcribe it from ns.ts`);
    }
    let bucket = imports[moduleName];
    if (bucket === undefined) {
      bucket = {};
      imports[moduleName] = bucket;
    }
    bucket[name] = handler;
  }
  wasm = (await WebAssembly.instantiate(module, imports)).exports as unknown as NsExports;

  // Result<Vec<u8>, JsValue> 通过 16 字节栈槽以 (ptr, len, error, error_flag) 形式返回
  const readVector = (ret: number): Uint8Array => {
    const dv = dataView();
    const ptr = dv.getInt32(ret, true);
    const len = dv.getInt32(ret + 4, true);
    const err = dv.getInt32(ret + 8, true);
    if (dv.getInt32(ret + 12, true)) throw takeObject(err);
    const out = memory()
      .subarray(ptr, ptr + len)
      .slice();
    wasm.__wbindgen_free(ptr, len, 1);
    return out;
  };
  const bytesToBytes =
    (call: (ret: number, ptr: number, len: number) => void) =>
    (bytes: Uint8Array): Uint8Array => {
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
        const dv = dataView();
        const err = dv.getInt32(ret, true);
        if (dv.getInt32(ret + 4, true)) throw takeObject(err);
      } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
      }
    },
    ga: (code, value) => wasm.ga(code, value),
    fp: (code, value) => wasm.fp(code, value),
    n: () => wasm.n(),
  };
}
