// 客户端的测试替身：记录每次调用的脚本化 `fetch`，以及 RunJS
// 应答的列表。

import { readFileSync } from 'node:fs';
import type { Fetch } from '../src/types.ts';

export interface Call {
  url: URL;
  method: string;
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

export function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** 永远不会返回的请求，除非通过其 signal 中止。 */
export function hang(signal: AbortSignal | null | undefined): Promise<Response> {
  return new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

/** 2026-12-26 的 `GET /transformer/project?id=e73c35`，所有者的资料（昵称、用户名、头像）已清空。 */
export const FIXTURE = readFileSync(new URL('./fixtures/project.json', import.meta.url), 'utf8');
/** `data.js.source` 中的 JSON 文本。 */
export const SOURCE = (JSON.parse(FIXTURE) as { data: { js: { source: string } } }).data.js.source;

export function projectAnswer(): Response {
  return new Response(FIXTURE, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
}
