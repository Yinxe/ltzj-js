// 测试替身：仅给字节打标签的 `ns`，以及按脚本应答的 `fetch`。

import type { Catalog, Command } from '../src/catalog.ts';
import type { NsCodec } from '../src/codec.ts';
import type { Fetch } from '../src/transport.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface Sent {
  url: string;
  /** 密文：替身的标签字节后跟明文。 */
  bytes: Uint8Array;
  /** 交给替身 `ns` 加密的内容。 */
  plain: Uint8Array;
  encrypt: 'e' | 'ge';
}

export type Responder = (
  sent: Sent,
  index: number,
) => Promise<{ status: number; bytes: Uint8Array }> | { status: number; bytes: Uint8Array };

/** `e`/`ge` 会在前面加一个标签字节，`d` 要求响应标签为 `R`。 */
export function stubNs(): NsCodec & { sent: Sent[] } {
  const state = { sent: [] as Sent[] };
  const wrap =
    (encrypt: 'e' | 'ge') =>
    (plain: Uint8Array): Uint8Array => {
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

/** 记录请求并由脚本决定应答的 `fetch`。 */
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

/** 服务器会发送的响应体（在替身的 `R` 标签之后）。 */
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
      headVersion: 1,
      cmdId,
      cmdVersion: 4,
      cmdLength: 0,
      cmdSequence: 1,
      timestamp: 1_700_000_000_000,
      cmdDataSplitLength: 0,
      success: true,
      state: 0,
      msg: '操作成功',
      gain: '',
      properties: '',
      refresh: 0,
      crcVerify: 0,
      ...head,
    },
    ...body,
  };
}

export function failResponse(cmdId: number, state: number, msg: string): Record<string, unknown> {
  return okResponse(cmdId, {}, { success: false, state, msg });
}

/** 记录的请求的明文。 */
export function plaintext(sent: { plain: Uint8Array }): string {
  return decoder.decode(sent.plain);
}

/** 记录的请求的 JSON。 */
export function requestJson(sent: Sent): Record<string, unknown> {
  return JSON.parse(plaintext(sent)) as Record<string, unknown>;
}

export function command(catalog: Catalog, name: string): Command {
  const cmd = catalog.commands.find((c) => c.name === name && c.channel === 'http');
  if (!cmd) throw new Error(`no HTTP command ${name} in the catalog`);
  return cmd;
}
