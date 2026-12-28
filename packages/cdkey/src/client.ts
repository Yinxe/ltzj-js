// RunJS 的 transformer 端点：`GET https://runjs.work/transformer/project?id=<id>` 以
// `{ code, data }` JSON 返回项目，JS 编辑器中的文本位于 `data.js.source`。它是公开的，应答任何来源
// （`access-control-allow-origin: *`），除 id 外不需要任何请求头，因此这里没有任何 Node 专有的东西。
//
// 每次请求都会完整返回。RunJS 确实会对 `If-None-Match` 返回 304，但发送它的 fetch 会按 Fetch 规范
// 加上 `Cache-Control: no-cache`，而 RunJS 会优先遵循该头而非 ETag（2026-12-26 实测）；
// 响应大小为 4 KB。

import { CdkeyError, describeError } from './errors.ts';
import { parseCdkeys, parseEnvelope } from './parse.ts';
import type { CdkeyList, Fetch } from './types.ts';

/** 「数据备份-ltzj」，存放该列表的 RunJS 项目（创建于 2024-12-06）。 */
export const CDKEY_PROJECT_ID = 'e73c35';
export const RUNJS_TRANSFORMER_URL = 'https://runjs.work/transformer/project';
/** 服务器遇到无法理解的请求（没有 id 的 `?`）时会挂起，而响应只有 4 KB：10 秒绰绰有余。 */
export const CDKEY_TIMEOUT_MS = 10_000;

/** `GET <baseUrl>?id=<projectId>`. */
export function projectUrl(projectId: string = CDKEY_PROJECT_ID, baseUrl: string = RUNJS_TRANSFORMER_URL): string {
  return `${baseUrl}?id=${encodeURIComponent(projectId)}`;
}

export interface CdkeyClientOptions {
  /** 默认为 `CDKEY_PROJECT_ID`。 */
  projectId?: string;
  /** 默认为 `RUNJS_TRANSFORMER_URL`。 */
  baseUrl?: string;
  /** 默认为全局 `fetch`。 */
  fetch?: Fetch;
  /** 默认为 `CDKEY_TIMEOUT_MS`。 */
  timeoutMs?: number;
  /** 用于测试；默认为 `Date.now`。 */
  now?: () => number;
}

export interface ListOptions {
  /** 中止请求；其错误会原样抛出。 */
  signal?: AbortSignal;
}

export class CdkeyClient {
  /** 读取列表的地址。 */
  readonly url: string;

  private readonly fetch: Fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;

  constructor(options: CdkeyClientOptions = {}) {
    this.url = projectUrl(options.projectId, options.baseUrl);
    this.fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? CDKEY_TIMEOUT_MS;
    this.now = options.now ?? (() => Date.now());
  }

  /** 来源当前保存的列表。 */
  async list(options: ListOptions = {}): Promise<CdkeyList> {
    const body = await this.get(options.signal);
    return { ...parseCdkeys(parseEnvelope(body)), url: this.url, fetchedAt: this.now() };
  }

  /** 项目的应答，仅在状态码为 200 时返回。 */
  private async get(signal: AbortSignal | undefined): Promise<string> {
    let response: Response;
    try {
      response = await this.fetch(this.url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.any([AbortSignal.timeout(this.timeoutMs), ...(signal ? [signal] : [])]),
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      const timedOut = (err as { name?: unknown } | null)?.name === 'TimeoutError';
      const what = timedOut
        ? `no answer from RunJS within ${this.timeoutMs} ms`
        : `the request to RunJS failed (${describeError(err)})`;
      throw new CdkeyError(timedOut ? 'timeout' : 'network', what, { cause: err });
    }
    if (!response.ok) throw new CdkeyError('http', `RunJS answered HTTP ${response.status}`, { code: response.status });
    try {
      return await response.text();
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new CdkeyError('network', `the answer from RunJS broke off (${describeError(err)})`, { cause: err });
    }
  }
}

export type FetchCdkeysOptions = CdkeyClientOptions & ListOptions;

/** 一步完成 `new CdkeyClient(options).list()`。 */
export async function fetchCdkeys(options: FetchCdkeysOptions = {}): Promise<CdkeyList> {
  return new CdkeyClient(options).list({ signal: options.signal });
}
