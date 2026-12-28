// What this standalone page keeps in localStorage: which codes this browser has copied (by code,
// with the moment of the first copy) and the last list fetched, so a phone with no signal still
// shows something instead of an empty screen. Nothing else is stored.

import { isExpired } from '@ltzj/cdkey';
import type { Cdkey, CdkeyList, Expiry, Reward } from '@ltzj/cdkey';

const USED_KEY = 'ltzj-cdkey-web-used';
const CACHE_KEY = 'ltzj-cdkey-web-cache';
const CACHE_VERSION = 1 as const;

/** How close to expiry a code must be to get the 即将过期 badge: 24 hours. */
export const EXPIRING_SOON_MS = 24 * 60 * 60 * 1000;

export type UsedMap = Record<string, number>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isReward(value: unknown): value is Reward {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.amount === 'number' &&
    (value.text === undefined || typeof value.text === 'string')
  );
}

function isExpiry(value: unknown): value is Expiry {
  return (
    isRecord(value) &&
    typeof value.permanent === 'boolean' &&
    typeof value.text === 'string' &&
    (value.date === undefined || typeof value.date === 'string') &&
    (value.endsAt === undefined || typeof value.endsAt === 'number')
  );
}

function isCdkey(value: unknown): value is Cdkey {
  return (
    isRecord(value) &&
    typeof value.code === 'string' &&
    value.code !== '' &&
    Array.isArray(value.rewards) &&
    value.rewards.every(isReward) &&
    isExpiry(value.expiry) &&
    (value.note === undefined || typeof value.note === 'string') &&
    typeof value.isNew === 'boolean'
  );
}

export function loadUsed(storage: Storage): UsedMap {
  try {
    const raw = storage.getItem(USED_KEY);
    if (raw === null || raw === '') return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const used: UsedMap = {};
    for (const [code, at] of Object.entries(parsed)) {
      if (code !== '' && typeof at === 'number' && Number.isFinite(at)) used[code] = at;
    }
    return used;
  } catch {
    return {};
  }
}

export function saveUsed(storage: Storage, used: UsedMap): void {
  try {
    storage.setItem(USED_KEY, JSON.stringify(used));
  } catch {
    // storage full or disabled: the in-memory state still marks it for this visit
  }
}

/** Copying a code marks it used the first time; later copies leave that moment as it was. */
export function markUsed(used: UsedMap, code: string, now: number): UsedMap {
  if (used[code] !== undefined) return used;
  return { ...used, [code]: now };
}

export function loadCachedList(storage: Storage): CdkeyList | undefined {
  try {
    const raw = storage.getItem(CACHE_KEY);
    if (raw === null || raw === '') return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== CACHE_VERSION) return undefined;
    if (!Array.isArray(parsed.codes) || !parsed.codes.every(isCdkey)) return undefined;
    return {
      codes: parsed.codes,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      rewardKeys: [],
      pageUrl: typeof parsed.pageUrl === 'string' ? parsed.pageUrl : '',
      idList: [],
      url: typeof parsed.url === 'string' ? parsed.url : '',
      fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : 0,
    };
  } catch {
    return undefined;
  }
}

export function saveCachedList(storage: Storage, list: CdkeyList): void {
  try {
    storage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: CACHE_VERSION,
        codes: list.codes,
        updatedAt: list.updatedAt,
        pageUrl: list.pageUrl,
        url: list.url,
        fetchedAt: list.fetchedAt,
      }),
    );
  } catch {
    // storage full or disabled: the list still shows for this visit
  }
}

export interface ValidPartition {
  /** Limited-time codes that have not expired: new ones first, then latest expiry first. */
  limited: Cdkey[];
  /** Permanent codes: new ones first, then in source order. */
  permanent: Cdkey[];
}

/** The codes still worth copying: not expired (permanent ones never expire), split by kind. */
export function partitionValid(codes: readonly Cdkey[], now: number): ValidPartition {
  const byNewFirst = (a: Cdkey, b: Cdkey): number => Number(b.isNew) - Number(a.isNew);
  const byExpiryDesc = (a: Cdkey, b: Cdkey): number => {
    const first = a.expiry.endsAt;
    const second = b.expiry.endsAt;
    if (first === second) return 0;
    if (first === undefined) return 1;
    if (second === undefined) return -1;
    return second - first;
  };
  const valid = codes.filter((entry) => !isExpired(entry, now));
  const limited = valid.filter((entry) => !entry.expiry.permanent).sort((a, b) => byNewFirst(a, b) || byExpiryDesc(a, b));
  const permanent = valid.filter((entry) => entry.expiry.permanent).sort(byNewFirst);
  return { limited, permanent };
}

/** True for a limited-time code that is still valid and ends within `EXPIRING_SOON_MS`. */
export function isExpiringSoon(entry: Pick<Cdkey, 'expiry'>, now: number): boolean {
  const endsAt = entry.expiry.endsAt;
  return !entry.expiry.permanent && endsAt !== undefined && endsAt > now && endsAt - now <= EXPIRING_SOON_MS;
}

/** `钻石×20、金币×2000（6烈火,6圣光）`; empty for a code with neither rewards nor a note. */
export function describeRewards(entry: Pick<Cdkey, 'rewards' | 'note'>): string {
  const parts = entry.rewards.map((reward) => `${reward.name}×${reward.text ?? reward.amount}`);
  const rewards = parts.join('、');
  if (entry.note === undefined || entry.note === '') return rewards;
  return rewards === '' ? entry.note : `${rewards}（${entry.note}）`;
}

/** `永久`, or the source's expiry text as written, e.g. `2026/12/31`. */
export function describeExpiry(expiry: Expiry): string {
  if (expiry.permanent) return '永久';
  if (expiry.text !== '') return expiry.text;
  return expiry.date ?? '未知';
}
