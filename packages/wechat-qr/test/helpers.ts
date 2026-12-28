// 二维码登录的测试替身：记录每次调用的脚本化 `fetch`。

import type { Fetch } from '../src/types.ts';

export interface Call {
  url: URL;
  method: string;
  /** POST 的表单内容。 */
  body: URLSearchParams | null;
  headers: Headers;
  signal: AbortSignal | null | undefined;
}

export type Responder = (call: Call, index: number) => Response | Promise<Response> | undefined;

/** 把每个请求交给 `respond` 的 `fetch`；它未给出的响应为空对象 `{}`。 */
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

/** 永远不会返回的请求，除非通过其 signal 中止。 */
export function hang(signal: AbortSignal | null | undefined): Promise<Response> {
  return new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

/** 让排队的工作（微任务）执行完。 */
export function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** 在 `ready()` 为真后 resolve；一秒后 reject，使卡住的流程失败而不是一直挂起。 */
export async function until(ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await flush();
  }
}
