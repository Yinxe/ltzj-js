// Test doubles for the QR login: a scripted `fetch` that records every call.

import type { Fetch } from '../src/types.ts';

export interface Call {
  url: URL;
  method: string;
  /** The form of a POST. */
  body: URLSearchParams | null;
  headers: Headers;
  signal: AbortSignal | null | undefined;
}

export type Responder = (call: Call, index: number) => Response | Promise<Response> | undefined;

/** A `fetch` that hands each request to `respond`; an answer it does not give is an empty `{`. */
export function stubFetch(respond: Responder): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: Fetch = async (input, init) => {
    const call: Call = {
      url: new URL(String(input)),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? new URLSearchParams(init.body) : null,
      headers: new Headers(init?.headers),
      signal: init?.signal,
    };
    calls.push(call);
    return await (respond(call, calls.length - 1) ?? json({}));
  };
  return { fetch, calls };
}

export function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

/** A request that never comes back, except through its signal. */
export function hang(signal: AbortSignal | null | undefined): Promise<Response> {
  return new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

/** Lets queued work (microtasks) finish. */
export function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** Resolves once `ready()` holds; rejects after a second so that a stuck flow fails instead of hanging. */
export async function until(ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await flush();
  }
}
