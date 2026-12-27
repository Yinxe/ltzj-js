// What the browser remembers about 兑换码: every code it has ever seen from the community list,
// deduplicated by code and kept in localStorage (no DOM here — the storage handle is passed in).

import { isExpired } from '@ltzj/cdkey';
import type { CdkeyList, Expiry, Reward } from '@ltzj/cdkey';

export const CDKEYS_STORAGE_KEY = 'ltzj-cdkeys';
export const CDKEYS_STORAGE_VERSION = 1 as const;

export interface StoredCdkey {
  /** The source's `c`: what players paste into the game. */
  code: string;
  rewards: Reward[];
  expiry: Expiry;
  note?: string;
  /** The source's `n` flag at the last time this code was in its list. */
  isNew: boolean;
  /** Unix ms: when this browser first saw the code. */
  firstSeenAt: number;
  /** Unix ms: when the source last listed it. */
  lastSeenAt: number;
  /** Unix ms: set the first time the code was copied here; stays for good. */
  usedAt?: number;
}

export interface CdkeyStore {
  version: 1;
  /** Unix ms of the last merge, 0 before the first fetch. */
  updatedAt: number;
  /** The source's `updateTime` (`YYYY/MM/DD`), "" when unknown. */
  updatedAtText: string;
  /** Every code ever seen, in the order it was first seen. */
  codes: StoredCdkey[];
}

/** Just enough of the Web Storage API for `loadStore`/`saveStore`. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CdkeyPartition {
  /** Limited-time codes in the latest list that have not expired: new ones first, then latest expiry first. */
  active: StoredCdkey[];
  /** Permanent codes, expired ones, and ones no longer in the latest list: new ones first, then newest seen. */
  history: StoredCdkey[];
}

export function emptyStore(): CdkeyStore {
  return { version: CDKEYS_STORAGE_VERSION, updatedAt: 0, updatedAtText: '', codes: [] };
}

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

function isStoredCdkey(value: unknown): value is StoredCdkey {
  return (
    isRecord(value) &&
    typeof value.code === 'string' &&
    value.code !== '' &&
    Array.isArray(value.rewards) &&
    value.rewards.every(isReward) &&
    isExpiry(value.expiry) &&
    (value.note === undefined || typeof value.note === 'string') &&
    typeof value.isNew === 'boolean' &&
    typeof value.firstSeenAt === 'number' &&
    typeof value.lastSeenAt === 'number' &&
    (value.usedAt === undefined || typeof value.usedAt === 'number')
  );
}

/** Reads what `saveStore` wrote; anything unreadable is treated as an empty store. */
export function parseStore(raw: string | null): CdkeyStore {
  if (raw === null || raw === '') return emptyStore();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyStore();
  }
  if (!isRecord(parsed) || parsed.version !== CDKEYS_STORAGE_VERSION || !Array.isArray(parsed.codes)) {
    return emptyStore();
  }
  const seen = new Set<string>();
  const codes: StoredCdkey[] = [];
  for (const item of parsed.codes) {
    if (!isStoredCdkey(item) || seen.has(item.code)) continue;
    seen.add(item.code);
    codes.push({
      code: item.code,
      rewards: item.rewards.map((reward) => ({
        name: reward.name,
        amount: reward.amount,
        ...(reward.text === undefined ? {} : { text: reward.text }),
      })),
      expiry: { ...item.expiry },
      ...(item.note === undefined ? {} : { note: item.note }),
      isNew: item.isNew,
      firstSeenAt: item.firstSeenAt,
      lastSeenAt: item.lastSeenAt,
      ...(item.usedAt === undefined ? {} : { usedAt: item.usedAt }),
    });
  }
  return {
    version: CDKEYS_STORAGE_VERSION,
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    updatedAtText: typeof parsed.updatedAtText === 'string' ? parsed.updatedAtText : '',
    codes,
  };
}

export function loadStore(storage: KeyValueStorage): CdkeyStore {
  return parseStore(storage.getItem(CDKEYS_STORAGE_KEY));
}

export function saveStore(storage: KeyValueStorage, store: CdkeyStore): void {
  storage.setItem(CDKEYS_STORAGE_KEY, JSON.stringify(store));
}

/**
 * Folds a freshly fetched list into the store: a code already known is updated in place (keeping
 * when it was first seen and whether it was copied), a new code is appended, and codes the list
 * no longer carries are left alone — they stay as history.
 */
export function mergeCdkeys(store: CdkeyStore, list: Pick<CdkeyList, 'codes' | 'updatedAt'>, now: number): CdkeyStore {
  const byCode = new Map<string, StoredCdkey>();
  for (const entry of store.codes) byCode.set(entry.code, entry);
  for (const cdkey of list.codes) {
    const existing = byCode.get(cdkey.code);
    byCode.set(cdkey.code, {
      code: cdkey.code,
      rewards: cdkey.rewards,
      expiry: cdkey.expiry,
      ...(cdkey.note === undefined ? {} : { note: cdkey.note }),
      isNew: cdkey.isNew,
      firstSeenAt: existing?.firstSeenAt ?? now,
      lastSeenAt: now,
      ...(existing?.usedAt === undefined ? {} : { usedAt: existing.usedAt }),
    });
  }
  return { version: CDKEYS_STORAGE_VERSION, updatedAt: now, updatedAtText: list.updatedAt, codes: [...byCode.values()] };
}

/** Copying a code marks it used the first time; later copies leave that moment as it was. */
export function markCdkeyUsed(store: CdkeyStore, code: string, now: number): CdkeyStore {
  const index = store.codes.findIndex((entry) => entry.code === code);
  if (index === -1) return store;
  const entry = store.codes[index];
  if (entry === undefined || entry.usedAt !== undefined) return store;
  const codes = store.codes.slice();
  codes[index] = { ...entry, usedAt: now };
  return { ...store, codes };
}

const byLastSeenDesc = (a: StoredCdkey, b: StoredCdkey): number => b.lastSeenAt - a.lastSeenAt;

/** How close to expiry a code must be to get the 即将过期 badge: 24 hours. */
export const EXPIRING_SOON_MS = 24 * 60 * 60 * 1000;

/** True for a limited-time code that is still valid and ends within `EXPIRING_SOON_MS`. */
export function isExpiringSoon(entry: Pick<StoredCdkey, 'expiry'>, now: number): boolean {
  const endsAt = entry.expiry.endsAt;
  return !entry.expiry.permanent && endsAt !== undefined && endsAt > now && endsAt - now <= EXPIRING_SOON_MS;
}

/** Latest expiry first, so the soonest-expiring codes sit at the bottom; no readable date goes last. */
const byExpiryDesc = (a: StoredCdkey, b: StoredCdkey): number => {
  const first = a.expiry.endsAt;
  const second = b.expiry.endsAt;
  if (first === second) return 0;
  if (first === undefined) return 1;
  if (second === undefined) return -1;
  return second - first;
};

/** Codes the source marks new come first in their section. */
const byNewFirst = (a: StoredCdkey, b: StoredCdkey): number => Number(b.isNew) - Number(a.isNew);

/**
 * Splits the store for display. `active` is what is still worth copying: limited-time codes in
 * the latest list that have not expired, the source's new ones (`n`) pinned to the top, the rest
 * latest expiry first (the soonest to expire end up at the bottom). `history` holds permanent
 * codes, expired ones and ones no longer in the list, new ones first, then newest seen first.
 * Without a list (the refresh failed) the same rule applies, only membership is unknown.
 */
export function partitionCdkeys(store: CdkeyStore, list: Pick<CdkeyList, 'codes'> | undefined, now: number): CdkeyPartition {
  const isActive = (entry: StoredCdkey): boolean => !entry.expiry.permanent && !isExpired(entry, now);
  if (list === undefined) {
    const active = store.codes.filter(isActive).sort((a, b) => byNewFirst(a, b) || byExpiryDesc(a, b));
    const history = store.codes.filter((entry) => !isActive(entry)).sort((a, b) => byNewFirst(a, b) || byLastSeenDesc(a, b));
    return { active, history };
  }
  const order = new Map<string, number>();
  list.codes.forEach((cdkey, index) => order.set(cdkey.code, index));
  const active: StoredCdkey[] = [];
  const history: StoredCdkey[] = [];
  for (const entry of store.codes) {
    if (order.has(entry.code) && isActive(entry)) active.push(entry);
    else history.push(entry);
  }
  active.sort((a, b) => byNewFirst(a, b) || byExpiryDesc(a, b) || (order.get(a.code) ?? 0) - (order.get(b.code) ?? 0));
  history.sort((a, b) => byNewFirst(a, b) || byLastSeenDesc(a, b));
  return { active, history };
}

/** `钻石×20、金币×2000（6烈火,6圣光）`; empty for a code with neither rewards nor a note. */
export function describeRewards(entry: Pick<StoredCdkey, 'rewards' | 'note'>): string {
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
