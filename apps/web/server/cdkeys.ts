// The server-side cdkey catalog: fetches the community list every 10 minutes and keeps every code
// it has ever seen in SQLite. A code the source later drops stays as history (`listed = false`);
// the latest successful fetch time and the last failure are kept next to the codes.

import { CdkeyClient, describeError, isExpired, type Cdkey } from '@ltzj/cdkey';
import type { Logger } from '@ltzj/features';
import type { Fetch } from '@ltzj/protocol';
import type { Store } from './store.ts';

/** The server refreshes the public list every 10 minutes. */
export const CDKEY_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

/** One code in the server catalog, plus the bookkeeping of when it was seen and whether it is still listed. */
export interface CdkeyCatalogEntry extends Cdkey {
  firstSeenAt: number;
  lastSeenAt: number;
  listed: boolean;
}

export interface CdkeyCatalogMeta {
  /** Unix ms of the last successful fetch; absent before the first one. */
  fetchedAt?: number;
  /** The source's `updateTime`, e.g. `2026/12/27`. */
  updatedAtText: string;
  pageUrl: string;
  url: string;
  lastAttemptAt?: number;
  /** Why the last attempt failed; cleared by the next success. */
  error?: string;
}

export interface CdkeyRefreshResult {
  ok: boolean;
  /** How many codes the source listed, when ok. */
  count?: number;
  fetchedAt?: number;
  error?: string;
}

export interface CdkeyServiceOptions {
  store: Store;
  /** Default the global fetch; tests inject theirs. */
  fetch?: Fetch;
  now?: () => number;
  /** Default `CDKEY_REFRESH_INTERVAL_MS` (10 minutes). */
  intervalMs?: number;
  projectId?: string;
  baseUrl?: string;
  timeoutMs?: number;
  logger?: Logger;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Rebuilds a stored code defensively: a row written by this service is valid, but a damaged one is skipped. */
function parseEntry(row: { code: string; dataJson: string; firstSeenAt: number; lastSeenAt: number; listed: boolean }): CdkeyCatalogEntry {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.dataJson);
    if (isRecord(parsed)) data = parsed;
  } catch {
    // keep the code with empty metadata rather than dropping a used code from history
  }
  const rewards = Array.isArray(data.rewards)
    ? data.rewards
      .filter((item): item is Record<string, unknown> =>
        isRecord(item) && typeof item.name === 'string' && typeof item.amount === 'number')
      .map((item) => ({
        name: item.name as string,
        amount: item.amount as number,
        ...(typeof item.text === 'string' ? { text: item.text } : {}),
      }))
    : [];
  const rawExpiry = isRecord(data.expiry) ? data.expiry : {};
  const expiry: Cdkey['expiry'] = {
    permanent: rawExpiry.permanent === true,
    text: typeof rawExpiry.text === 'string' ? rawExpiry.text : '',
    ...(typeof rawExpiry.date === 'string' ? { date: rawExpiry.date } : {}),
    ...(typeof rawExpiry.endsAt === 'number' ? { endsAt: rawExpiry.endsAt } : {}),
  };
  const note = typeof data.note === 'string' && data.note !== '' ? data.note : undefined;
  return {
    code: row.code,
    rewards,
    expiry,
    ...(note === undefined ? {} : { note }),
    isNew: data.isNew === true,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    listed: row.listed,
  };
}

/**
 * Server-side cdkey data: fetch on `start()` and every `intervalMs` (10 minutes by default), store
 * every code in SQLite. `refresh()` is safe to call manually (tests and tools); concurrent calls
 * share one fetch.
 */
export class CdkeyService {
  readonly #store: Store;
  readonly #client: Pick<CdkeyClient, 'list'>;
  readonly #now: () => number;
  readonly #intervalMs: number;
  readonly #logger: Logger | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #inFlight: Promise<CdkeyRefreshResult> | undefined;

  constructor(options: CdkeyServiceOptions) {
    this.#store = options.store;
    this.#now = options.now ?? (() => Date.now());
    this.#intervalMs = options.intervalMs ?? CDKEY_REFRESH_INTERVAL_MS;
    this.#logger = options.logger;
    this.#client = new CdkeyClient({
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      now: this.#now,
      ...(options.projectId === undefined ? {} : { projectId: options.projectId }),
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
  }

  /** Starts the periodic fetch: once right away, then every `intervalMs`; the timer does not hold Node up. */
  start(): void {
    if (this.#timer !== undefined) return;
    void this.refresh();
    this.#timer = setInterval(() => {
      void this.refresh();
    }, this.#intervalMs);
    this.#timer.unref();
  }

  stop(): void {
    if (this.#timer === undefined) return;
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  /** Fetches the public list once; failures are recorded and returned rather than thrown. */
  refresh(): Promise<CdkeyRefreshResult> {
    if (this.#inFlight !== undefined) return this.#inFlight;
    const task = this.#refresh().finally(() => {
      this.#inFlight = undefined;
    });
    this.#inFlight = task;
    return task;
  }

  async #refresh(): Promise<CdkeyRefreshResult> {
    const attemptAt = this.#now();
    try {
      const list = await this.#client.list();
      this.#store.saveCdkeyFetch({
        codes: list.codes,
        updatedAt: list.updatedAt,
        pageUrl: list.pageUrl,
        url: list.url,
        fetchedAt: list.fetchedAt,
        attemptAt,
      });
      return { ok: true, count: list.codes.length, fetchedAt: list.fetchedAt };
    } catch (err) {
      const message = describeError(err);
      this.#store.saveCdkeyFetchError({ attemptAt: this.#now(), error: message });
      this.#logger?.warn(`cdkey list fetch failed: ${message}`);
      return { ok: false, error: message };
    }
  }

  /** Every code ever seen, in first-seen order (the latest listed ones included). */
  entries(): CdkeyCatalogEntry[] {
    return this.#store.cdkeyRows().map(parseEntry);
  }

  meta(): CdkeyCatalogMeta {
    const row = this.#store.cdkeyCatalog();
    return {
      ...(row.fetchedAt === undefined ? {} : { fetchedAt: row.fetchedAt }),
      updatedAtText: row.updatedAtText,
      pageUrl: row.pageUrl,
      url: row.url,
      ...(row.lastAttemptAt === undefined ? {} : { lastAttemptAt: row.lastAttemptAt }),
      ...(row.lastError === undefined ? {} : { error: row.lastError }),
    };
  }

  /** Codes the latest list still carries and that have not expired at `at` (permanent codes included). */
  valid(at: number = this.#now()): CdkeyCatalogEntry[] {
    return this.entries().filter((entry) => entry.listed && !isExpired(entry, at));
  }
}
