// `NetConnectionHttp` 的 HTTP 传输：每个请求一次 `POST application/octet-stream`，8 秒超时。
//
// 默认是 `http1Transport`（`transport-http1.ts`）：使用 Android 的请求头及其顺序，
// 以 HTTP/1.1 和其 TLS 设置发送。`fetchTransport` 是兜底方案：使用普通 `fetch`，
// 会加上 undici 自己的请求头、提供 HTTP/2 及其自己的密码套件列表。

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** `NetConstant.HTTP_TIMEOUT_SECS` */
export const HTTP_TIMEOUT_MS = 8_000;

export interface PostResult {
  status: number;
  bytes: Uint8Array;
}

/** 发送一个加密请求体；`ProtocolClient` 不要求其他能力。 */
export type Transport = (url: string, body: Uint8Array, timeoutMs: number) => Promise<PostResult>;

export async function postBytes(
  fetchImpl: Fetch,
  url: string,
  body: Uint8Array,
  timeoutMs: number,
): Promise<PostResult> {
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

/** 同一条连接的请求逐个发出（`NetConnection.sendQueueInternal`）。 */
export class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();

  add<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(task);
    this.#tail = run.catch(() => undefined);
    return run;
  }
}
