// Game announcements. They are not a protocol command: `NoticeData.loadNewsDataFromCdn` fetches a
// JSON list from the CDN and `getCurrentNews` filters it. (`UpCmdGetNotice` and `UpCmdTopBulletin`
// exist in the enum, but the client never sends them.)

import { HTTP_TIMEOUT_MS, type Fetch } from '@ltzj/protocol';
import type { Logger } from './log/types.ts';

/** `Common.cdnUrl` */
export const NOTICE_CDN_URL = 'https://wxmini-cdn.jj5agame.com/clover';
/** `TimeTool.SERVER_TIMEZONE_OFFSET_HOURS`: config dates are server time, UTC+8. */
export const SERVER_TIMEZONE_OFFSET_HOURS = 8;

/** `NoticeChannel` of NoticeData.ts: which build an announcement is for. */
export const NOTICE_CHANNEL = { All: -1, Wechat: 0, App: 1, DouYin: 2, Alipay: 3 } as const;
export type NoticeChannelName = keyof typeof NOTICE_CHANNEL;

export interface NoticeEntry {
  title: string;
  content: string;
  /** `NOTICE_CHANNEL`, or -1 for every build. */
  channel: number;
  /** -1 every device, 0 not iOS, 1 iOS. */
  device: number;
  /** `YYYY-MM-DD HH:mm:ss`, server time. */
  startDate?: string;
  endDate?: string;
  /** Seconds; filled in by `filterNotices()` as `getCurrentNews` does. */
  startTimestamp?: number;
  endTimestamp?: number;
  type: number;
  tab: number;
  version: number;
  remark?: string | null;
  createBy?: string | null;
  createTime?: string | null;
  updateBy?: string | null;
  updateTime?: string | null;
}

/** `TimeTool.convertStringToTimestamp`: `YYYY-MM-DD HH:mm[:ss]` in server time → seconds; 0 when there is nothing to parse. */
export function convertStringToTimestamp(text: string | null | undefined): number {
  if (!text || text.length <= 1) return 0;
  const [date = '', time = ''] = text.split(' ');
  const [year = 0, month = 1, day = 1] = date.split('-').map((part) => parseInt(part, 10));
  const clock = time.split(':');
  const hour = parseInt(clock[0] || '0', 10);
  const minute = parseInt(clock[1] || '0', 10);
  const second = parseInt(clock[2] || '0', 10);
  const utc = Date.UTC(year, month - 1, day, hour, minute, second);
  return Math.floor((utc - SERVER_TIMEZONE_OFFSET_HOURS * 3_600_000) / 1000);
}

export interface NoticeFilter {
  /** Default `App`: the Android build. */
  channel?: number;
  /** 1 on iOS, 0 elsewhere; default 0. */
  device?: number;
  /** Default now. */
  now?: number;
}

/** `NoticeData.getCurrentNews`: channel, device and time window; fills in the timestamps of the entries. */
export function filterNotices(entries: readonly NoticeEntry[], filter: NoticeFilter = {}): NoticeEntry[] {
  const channel = filter.channel ?? NOTICE_CHANNEL.App;
  const device = filter.device ?? 0;
  const now = filter.now ?? Date.now();
  const shown: NoticeEntry[] = [];
  for (const entry of entries) {
    if (!(entry.channel === -1 || entry.channel === channel)) continue;
    if (!(entry.device === -1 || entry.device === device)) continue;
    if (typeof entry.startTimestamp !== 'number') {
      entry.startTimestamp = entry.startDate && entry.startDate.length > 1 ? 1000 * convertStringToTimestamp(entry.startDate) : 0;
    }
    if (typeof entry.endTimestamp !== 'number') {
      entry.endTimestamp = entry.endDate && entry.endDate.length > 1 ? 1000 * convertStringToTimestamp(entry.endDate) : 0;
    }
    const start = entry.startTimestamp ?? 0;
    const end = entry.endTimestamp ?? 0;
    if ((start !== 0 && start > now) || (end !== 0 && end < now)) continue;
    shown.push(entry);
  }
  return shown;
}

export interface FetchNoticesOptions extends NoticeFilter {
  fetch?: Fetch;
  /** Default `NOTICE_CDN_URL`. */
  baseUrl?: string;
  /** `excel.news`: used when the CDN cannot be reached, as the client falls back to the config table. */
  fallback?: NoticeEntry[];
}

export interface NoticesResult {
  /** What `getCurrentNews` would show now. */
  shown: NoticeEntry[];
  /** The whole list as it came from the CDN. */
  all: NoticeEntry[];
  url: string;
  fetchedAt: number;
  /** Where `all` came from. */
  source: 'cdn' | 'fallback';
}

export class Notices {
  readonly log: Logger;

  private readonly fetchImpl: Fetch | undefined;
  private readonly baseUrl: string;

  constructor(logger: Logger, options: { fetch?: Fetch; baseUrl?: string } = {}) {
    this.log = logger.child('notice');
    this.fetchImpl = options.fetch;
    this.baseUrl = options.baseUrl ?? NOTICE_CDN_URL;
  }

  /** `loadNewsDataFromCdn` + `getCurrentNews`. */
  async fetch(options: FetchNoticesOptions = {}): Promise<NoticesResult> {
    const now = options.now ?? Date.now();
    const url = `${options.baseUrl ?? this.baseUrl}/notice/cfg_news_news.json?t=${now}`;
    const fetchImpl = options.fetch ?? this.fetchImpl ?? ((input, init) => fetch(input, init));
    const startedAt = Date.now();
    let all: NoticeEntry[];
    let source: 'cdn' | 'fallback' = 'cdn';
    try {
      const response = await fetchImpl(url, {
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (response.status < 200 || response.status >= 400) throw new Error(`HTTP ${response.status}`);
      all = (await response.json()) as NoticeEntry[];
    } catch (err) {
      if (!options.fallback) throw err;
      all = options.fallback;
      source = 'fallback';
    }
    const shown = filterNotices(all, { ...options, now });
    this.log.info(`notices: ${shown.length} of ${all.length} shown (${source})`, {
      event: 'notices',
      durationMs: Date.now() - startedAt,
      data: { shown: shown.length, total: all.length, source },
    });
    return { shown, all, url, fetchedAt: now, source };
  }
}
