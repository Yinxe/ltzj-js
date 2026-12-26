// Encryption of request bodies and decryption of response bodies through the `ns` wasm.
// `@ltzj/ns` satisfies `NsCodec`; the interface is structural so tests can pass a stub.

import type { Encrypt } from './catalog.ts';

/** The three `ns` exports the protocol needs. */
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

/** `JSON.stringify` of the request body is `StringUtil.encodeText`-ed, then `e` (or `ge` for PveGame requests). */
export function encryptBody(ns: NsCodec, encrypt: Encrypt, json: string): { plain: Uint8Array; cipher: Uint8Array } {
  const plain = encodeText(json);
  return { plain, cipher: ns[encrypt](plain) };
}

export function decryptText(ns: NsCodec, bytes: Uint8Array): string {
  return decodeText(ns.d(bytes));
}
