// 通过 `ns` wasm 加密请求体、解密响应体。
// `@ltzj/ns` 满足 `NsCodec`；该接口是结构化的，便于测试传入桩对象。

import type { Encrypt } from './catalog.ts';

/** 协议所需的三个 `ns` 导出。 */
export interface NsCodec {
  e(bytes: Uint8Array): Uint8Array;
  ge(bytes: Uint8Array): Uint8Array;
  d(bytes: Uint8Array): Uint8Array;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeText(text: string): Uint8Array {
  return encoder.encode(text);
}

export function decodeText(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

/** 请求体的 `JSON.stringify` 结果先经 `StringUtil.encodeText` 处理，再调用 `e`（PveGame 请求则用 `ge`）。 */
export function encryptBody(ns: NsCodec, encrypt: Encrypt, json: string): { plain: Uint8Array; cipher: Uint8Array } {
  const plain = encodeText(json);
  return { plain, cipher: ns[encrypt](plain) };
}

export function decryptText(ns: NsCodec, bytes: Uint8Array): string {
  return decodeText(ns.d(bytes));
}
