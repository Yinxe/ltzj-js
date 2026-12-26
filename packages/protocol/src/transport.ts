// HTTP transport of `NetConnectionHttp`: one `POST application/octet-stream` per request, 8 s timeout.

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** `NetConstant.HTTP_TIMEOUT_SECS` */
export const HTTP_TIMEOUT_MS = 8_000;

export interface PostResult {
  status: number;
  bytes: Uint8Array;
}

export async function postBytes(fetchImpl: Fetch, url: string, body: Uint8Array, timeoutMs: number): Promise<PostResult> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: body as unknown as NonNullable<RequestInit['body']>,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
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
