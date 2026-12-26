// HTTP transport of `NetConnectionHttp`: one `POST application/octet-stream` per request, 8 s timeout.
//
// The default is `http1Transport` (`transport-http1.ts`): the Android client's headers, in its order,
// over HTTP/1.1 with its TLS settings. `fetchTransport` is the escape hatch: a plain `fetch` that adds
// undici's own headers, offers HTTP/2 and its own cipher list.

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** `NetConstant.HTTP_TIMEOUT_SECS` */
export const HTTP_TIMEOUT_MS = 8_000;

export interface PostResult {
  status: number;
  bytes: Uint8Array;
}

/** Sends one encrypted request body; `ProtocolClient` asks for nothing else. */
export type Transport = (url: string, body: Uint8Array, timeoutMs: number) => Promise<PostResult>;

export async function postBytes(fetchImpl: Fetch, url: string, body: Uint8Array, timeoutMs: number): Promise<PostResult> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: body as unknown as NonNullable<RequestInit['body']>,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
}

export function fetchTransport(fetchImpl: Fetch): Transport {
  return (url, body, timeoutMs) => postBytes(fetchImpl, url, body, timeoutMs);
}

/** Requests of one connection go out one at a time (`NetConnection.sendQueueInternal`). */
export class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();

  add<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(task);
    this.#tail = run.catch(() => undefined);
    return run;
  }
}
