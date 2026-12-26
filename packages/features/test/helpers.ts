// Test doubles for the feature layer: a tagging `ns`, a scripted `fetch`, manual heartbeat timers.

import { ProtocolClient, type Fetch, type NsCodec } from '@ltzj/protocol';
import type { HeartbeatTimers } from '../src/index.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface Sent {
  url: string;
  /** The stub's tag byte followed by the plaintext. */
  bytes: Uint8Array;
}

export type Script = (request: { cmdId: number; channel: 'login' | 'front'; seq: number; body: Record<string, unknown> }, index: number) =>
  Promise<{ status: number; bytes: Uint8Array }> | { status: number; bytes: Uint8Array } | undefined;

/** `e`/`ge` prefix one tag byte, `d` requires the response tag `R`; `n()` counts up from 1000. */
export function stubNs(): NsCodec & { n(): number } {
  let count = 1000;
  const wrap = (tag: string) => (plain: Uint8Array): Uint8Array => {
    const bytes = new Uint8Array(plain.length + 1);
    bytes[0] = tag.charCodeAt(0);
    bytes.set(plain, 1);
    return bytes;
  };
  return {
    e: wrap('e'),
    ge: wrap('g'),
    d: (bytes) => {
      if (bytes[0] !== 0x52) throw new Error('not a response (2)');
      return bytes.subarray(1);
    },
    n: () => count++,
  };
}

/** A `fetch` that decodes each request, lets the script answer, and records what went out. */
export function stubFetch(script: Script): { fetch: Fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  const fetchImpl: Fetch = async (input, init) => {
    const body = init?.body;
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(body as ArrayBuffer);
    sent.push({ url: String(input), bytes });
    const parsed = JSON.parse(decoder.decode(bytes.subarray(1))) as { head: Record<string, unknown> };
    const answer = await script({
      cmdId: Number(parsed.head.cmdId),
      channel: Number(parsed.head.cmdSequence) === 0 ? 'login' : 'front',
      seq: Number(parsed.head.cmdSequence),
      body: parsed,
    }, sent.length - 1);
    return new Response((answer ?? responseBytes(okResponse(0))).bytes, { status: (answer ?? responseBytes(okResponse(0))).status });
  };
  return { fetch: fetchImpl, sent };
}

export function responseBytes(response: unknown, status = 200): { status: number; bytes: Uint8Array } {
  return { status, bytes: encoder.encode(`R${JSON.stringify(response)}`) };
}

export function okResponse(cmdId: number, body: Record<string, unknown> = {}, head: Record<string, unknown> = {}): Record<string, unknown> {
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

export function requestJson(sent: Sent): Record<string, unknown> {
  return JSON.parse(decoder.decode(sent.bytes.subarray(1))) as Record<string, unknown>;
}

export function headOf(sent: Sent): Record<string, unknown> {
  return requestJson(sent).head as Record<string, unknown>;
}

/** Timers that only fire when the test calls `run()`. */
export function manualTimers(): HeartbeatTimers & { run(): void; get pending(): boolean } {
  let next: (() => void) | undefined;
  const timers = {
    set(callback: () => void): unknown {
      next = callback;
      return 1;
    },
    clear(): void {
      next = undefined;
    },
    run(): void {
      const callback = next;
      next = undefined;
      callback?.();
    },
    get pending(): boolean {
      return next !== undefined;
    },
  };
  return timers;
}

/** Lets queued protocol work (microtasks, the serial queue) finish. */
export function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** Everything a test needs to drive `Features` offline. */
export function harness(script: Script): {
  protocol: ProtocolClient;
  ns: NsCodec & { n(): number };
  sent: Sent[];
} {
  const ns = stubNs();
  const { fetch, sent } = stubFetch(script);
  const protocol = new ProtocolClient({ ns, fetch });
  return { protocol, ns, sent };
}
