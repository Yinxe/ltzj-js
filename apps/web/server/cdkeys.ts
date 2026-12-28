// 服务端兑换码目录：每 10 分钟抓取一次社区列表，并把见过的所有兑换码保存在 SQLite 中。
// 来源后来下架的兑换码会作为历史保留（`listed = false`）；
// 最近一次成功抓取的时间和最近一次失败记录与兑换码放在一起。

import { CdkeyClient, describeError, isExpired, type Cdkey } from '@ltzj/cdkey';
import type { Logger } from '@ltzj/features';
import type { Fetch } from '@ltzj/protocol';
import type { Store } from './store.ts';

/** 服务端每 10 分钟刷新一次公开列表。 */
export const CDKEY_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

/** 服务端目录中的一个兑换码，外加首次/最近看到的时间以及是否仍在列表中的记录。 */
export interface CdkeyCatalogEntry extends Cdkey {
  firstSeenAt: number;
  lastSeenAt: number;
  listed: boolean;
}

export interface CdkeyCatalogMeta {
  /** 最近一次成功抓取的 Unix 毫秒时间；首次抓取前不存在。 */
  fetchedAt?: number;
  /** 来源的 `updateTime`，例如 `2026/12/27`。 */
  updatedAtText: string;
  pageUrl: string;
  url: string;
  lastAttemptAt?: number;
  /** 最近一次尝试失败的原因；下次成功后清除。 */
  error?: string;
}

export interface CdkeyRefreshResult {
  ok: boolean;
  /** ok 时来源列出的兑换码数量。 */
  count?: number;
  fetchedAt?: number;
  error?: string;
}

export interface CdkeyServiceOptions {
  store: Store;
  /** 默认为全局 fetch；测试可注入自己的实现。 */
  fetch?: Fetch;
  now?: () => number;
  /** 默认 `CDKEY_REFRESH_INTERVAL_MS`（10 分钟）。 */
  intervalMs?: number;
  projectId?: string;
  baseUrl?: string;
  timeoutMs?: number;
  logger?: Logger;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 防御性地重建已存储的兑换码：本服务写入的行是有效的，但损坏的行会被跳过。 */
function parseEntry(row: {
  code: string;
  dataJson: string;
  firstSeenAt: number;
  lastSeenAt: number;
  listed: boolean;
}): CdkeyCatalogEntry {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.dataJson);
    if (isRecord(parsed)) data = parsed;
  } catch {
    // 保留兑换码但元数据为空，而不是让已使用的兑换码从历史中消失
  }
  const rewards = Array.isArray(data.rewards)
    ? data.rewards
        .filter(
          (item): item is Record<string, unknown> =>
            isRecord(item) && typeof item.name === 'string' && typeof item.amount === 'number',
        )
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
 * 服务端兑换码数据：在 `start()` 时抓取一次，之后每 `intervalMs`（默认 10 分钟）抓取，
 * 把所有兑换码存入 SQLite。手动调用 `refresh()` 是安全的（测试和工具会这样做）；并发调用
 * 共享同一次抓取。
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

  /** 启动定时抓取：立即一次，之后每 `intervalMs` 一次；定时器不会阻止 Node 退出。 */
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

  /** 抓取一次公开列表；失败会被记录并返回，而不是抛出。 */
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

  /** 见过的所有兑换码，按首次发现顺序（包括最新列表中的）。 */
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

  /** 最新列表仍包含且在 `at` 时未过期的兑换码（包含永久兑换码）。 */
  valid(at: number = this.#now()): CdkeyCatalogEntry[] {
    return this.entries().filter((entry) => entry.listed && !isExpired(entry, at));
  }
}
