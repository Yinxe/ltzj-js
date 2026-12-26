// RunJS's transformer endpoint: `GET https://runjs.work/transformer/project?id=<id>` answers a project
// as `{ code, data }` JSON, the JS editor's text in `data.js.source`. It is public, answers any origin
// (`access-control-allow-origin: *`) and needs no header but the id, so nothing here is Node's own.
//
// Every request is answered in full. RunJS does answer `If-None-Match` with 304, but a fetch that
// sends it adds `Cache-Control: no-cache`, as the Fetch spec has it, and RunJS honours that over the
// ETag (measured on 2026-12-26); the answer is 4 KB.

import { CdkeyError, describeError } from './errors.ts';
import { parseCdkeys, parseEnvelope } from './parse.ts';
import type { CdkeyList, Fetch } from './types.ts';

/** 「数据备份-ltzj」, the RunJS project the list is kept in (created 2024-12-06). */
export const CDKEY_PROJECT_ID = 'e73c35';
export const RUNJS_TRANSFORMER_URL = 'https://runjs.work/transformer/project';
/** The server hangs on a request it cannot make sense of (`?` without an id), and the answer is 4 KB: 10 s is plenty. */
export const CDKEY_TIMEOUT_MS = 10_000;

/** `GET <baseUrl>?id=<projectId>`. */
export function projectUrl(projectId: string = CDKEY_PROJECT_ID, baseUrl: string = RUNJS_TRANSFORMER_URL): string {
  return `${baseUrl}?id=${encodeURIComponent(projectId)}`;
}

export interface CdkeyClientOptions {
  /** Default `CDKEY_PROJECT_ID`. */
  projectId?: string;
  /** Default `RUNJS_TRANSFORMER_URL`. */
  baseUrl?: string;
  /** Default the global `fetch`. */
  fetch?: Fetch;
  /** Default `CDKEY_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** For tests; default `Date.now`. */
  now?: () => number;
}

export interface ListOptions {
  /** Stops the request; its error is thrown as it is. */
  signal?: AbortSignal;
}

export class CdkeyClient {
  /** Where the list is read from. */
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

  /** The list as the source holds it now. */
  async list(options: ListOptions = {}): Promise<CdkeyList> {
    const body = await this.get(options.signal);
    return { ...parseCdkeys(parseEnvelope(body)), url: this.url, fetchedAt: this.now() };
  }

  /** The project's answer, once it is a 200. */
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
      const what = timedOut ? `no answer from RunJS within ${this.timeoutMs} ms` : `the request to RunJS failed (${describeError(err)})`;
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

/** `new CdkeyClient(options).list()` in one step. */
export async function fetchCdkeys(options: FetchCdkeysOptions = {}): Promise<CdkeyList> {
  return new CdkeyClient(options).list({ signal: options.signal });
}
