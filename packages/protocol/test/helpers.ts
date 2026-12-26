// Test doubles: an `ns` that only tags bytes, and a `fetch` that answers from a script.

import type { Catalog, Command } from '../src/catalog.ts';
import type { NsCodec } from '../src/codec.ts';
import type { Fetch } from '../src/transport.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface Sent {
  url: string;
  /** The ciphertext: the stub's tag byte followed by the plaintext. */
  bytes: Uint8Array;
  /** What the stub `ns` was asked to encrypt. */
  plain: Uint8Array;
  encrypt: 'e' | 'ge';
}

export type Responder = (sent: Sent, index: number) => Promise<{ status: number; bytes: Uint8Array }> | { status: number; bytes: Uint8Array };

/** `e`/`ge` prefix one tag byte, `d` requires the response tag `R`. */
export function stubNs(): NsCodec & { sent: Sent[] } {
  const state = { sent: [] as Sent[] };
  const wrap = (encrypt: 'e' | 'ge') => (plain: Uint8Array): Uint8Array => {
    const bytes = new Uint8Array(plain.length + 1);
    bytes[0] = encrypt.charCodeAt(0);
    bytes.set(plain, 1);
    state.sent.push({ url: '', bytes, plain, encrypt });
    return bytes;
  };
  return {
    sent: state.sent,
    e: wrap('e'),
    ge: wrap('ge'),
    d: (bytes) => {
      if (bytes[0] !== 0x52) throw new Error('not a response (2)');
      return bytes.subarray(1);
    },
  };
}

/** A `fetch` that records requests and lets a script decide the answers. */
export function stubFetch(responder: Responder): { fetch: Fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  const fetchImpl: Fetch = async (input, init) => {
    const body = init?.body;
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(body as ArrayBuffer);
    const entry: Sent = { url: String(input), bytes, plain: bytes.subarray(1), encrypt: 'e' };
    sent.push(entry);
    const answer = await responder(entry, sent.length - 1);
    return new Response(answer.bytes, { status: answer.status });
  };
  return { fetch: fetchImpl, sent };
}

/** A response body as the server would send it (after the stub's `R` tag). */
export function responseBytes(response: unknown, status = 200): { status: number; bytes: Uint8Array } {
  return { status, bytes: encoder.encode(`R${JSON.stringify(response)}`) };
}

export function okResponse(
  cmdId: number,
  body: Record<string, unknown> = {},
  head: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    head: {
      headVersion: 1, cmdId, cmdVersion: 4, cmdLength: 0, cmdSequence: 1, timestamp: 1_700_000_000_000,
      cmdDataSplitLength: 0, success: true, state: 0, msg: '操作成功', gain: '', properties: '', refresh: 0, crcVerify: 0,
      ...head,
    },
    ...body,
  };
}

export function failResponse(cmdId: number, state: number, msg: string): Record<string, unknown> {
  return okResponse(cmdId, {}, { success: false, state, msg });
}

/** The plaintext of a recorded request. */
export function plaintext(sent: { plain: Uint8Array }): string {
  return decoder.decode(sent.plain);
}

/** The JSON of a recorded request. */
export function requestJson(sent: Sent): Record<string, unknown> {
  return JSON.parse(plaintext(sent)) as Record<string, unknown>;
}

export function command(catalog: Catalog, name: string): Command {
  const cmd = catalog.commands.find((c) => c.name === name && c.channel === 'http');
  if (!cmd) throw new Error(`no HTTP command ${name} in the catalog`);
  return cmd;
}
