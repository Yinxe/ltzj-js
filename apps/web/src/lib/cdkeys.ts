// 浏览器关于兑换码所记住的内容：从社区列表中见过的每个兑换码，
// 按兑换码去重并保存在 localStorage 中（此处不涉及 DOM —— 存储句柄由外部传入）。

import { isExpired } from '@ltzj/cdkey';
import type { CdkeyList, Expiry, Reward } from '@ltzj/cdkey';

export const CDKEYS_STORAGE_KEY = 'ltzj-cdkeys';
export const CDKEYS_STORAGE_VERSION = 1 as const;

export interface StoredCdkey {
  /** 来源中的 `c`：玩家粘贴到游戏里的内容。 */
  code: string;
  rewards: Reward[];
  expiry: Expiry;
  note?: string;
  /** 该兑换码最后一次出现在来源列表中时来源的 `n` 标记。 */
  isNew: boolean;
  /** Unix 毫秒：浏览器首次看到该兑换码的时间。 */
  firstSeenAt: number;
  /** Unix 毫秒：来源最后一次列出该兑换码的时间。 */
  lastSeenAt: number;
  /** Unix 毫秒：该兑换码首次在此处被复制的时间；此后永久保留。 */
  usedAt?: number;
}

export interface CdkeyStore {
  version: 1;
  /** 上一次合并的 Unix 毫秒，首次获取前为 0。 */
  updatedAt: number;
  /** 来源的 `updateTime`（`YYYY/MM/DD`），未知时为空字符串。 */
  updatedAtText: string;
  /** 所有见过的兑换码，按首次见到的顺序排列。 */
  codes: StoredCdkey[];
}

/** 仅包含 `loadStore`/`saveStore` 所需的 Web Storage API。 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CdkeyPartition {
  /** 最新列表中尚未过期的限时兑换码：新的在前，其次按过期时间从晚到早。 */
  active: StoredCdkey[];
  /** 永久码、已过期的码以及不在最新列表中的码：新的在前，其次按最近见到时间从新到旧。 */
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

/** 读取 `saveStore` 写入的内容；任何无法读取的内容都视为空存储。 */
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
 * 将新获取的列表合并进存储：已知的兑换码就地更新（保留首次见到的时间
 * 以及是否已复制），新的兑换码追加到末尾，列表中不再包含的兑换码
 * 保持不变 —— 它们作为历史保留。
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
  return {
    version: CDKEYS_STORAGE_VERSION,
    updatedAt: now,
    updatedAtText: list.updatedAt,
    codes: [...byCode.values()],
  };
}

/** 复制兑换码时首次将其标记为已使用；之后的复制不改变该时间点。 */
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

/** 兑换码距离过期多近时会获得 即将过期 徽章：24 小时。 */
export const EXPIRING_SOON_MS = 24 * 60 * 60 * 1000;

/** 对于仍有效且在 `EXPIRING_SOON_MS` 内结束的限时兑换码返回 true。 */
export function isExpiringSoon(entry: Pick<StoredCdkey, 'expiry'>, now: number): boolean {
  const endsAt = entry.expiry.endsAt;
  return !entry.expiry.permanent && endsAt !== undefined && endsAt > now && endsAt - now <= EXPIRING_SOON_MS;
}

/** 过期时间越晚越靠前，因此最快过期的兑换码位于底部；无可用日期者排最后。 */
const byExpiryDesc = (a: StoredCdkey, b: StoredCdkey): number => {
  const first = a.expiry.endsAt;
  const second = b.expiry.endsAt;
  if (first === second) return 0;
  if (first === undefined) return 1;
  if (second === undefined) return -1;
  return second - first;
};

/** 来源标记为新的兑换码在其分组中排最前。 */
const byNewFirst = (a: StoredCdkey, b: StoredCdkey): number => Number(b.isNew) - Number(a.isNew);

/**
 * 为显示拆分存储。`active` 是仍值得复制的部分：最新列表中尚未过期的
 * 限时兑换码，来源标记为新的（`n`）置顶，其余按过期时间从晚到早排列
 * （最快过期的排在底部）。`history` 包含永久码、已过期的码和不再
 * 在列表中的码，新的在前，其次按最近见到时间从新到旧排列。
 * 没有列表时（刷新失败）适用同样的规则，只是成员未知。
 */
export function partitionCdkeys(
  store: CdkeyStore,
  list: Pick<CdkeyList, 'codes'> | undefined,
  now: number,
): CdkeyPartition {
  const isActive = (entry: StoredCdkey): boolean => !entry.expiry.permanent && !isExpired(entry, now);
  if (list === undefined) {
    const active = store.codes.filter(isActive).sort((a, b) => byNewFirst(a, b) || byExpiryDesc(a, b));
    const history = store.codes
      .filter((entry) => !isActive(entry))
      .sort((a, b) => byNewFirst(a, b) || byLastSeenDesc(a, b));
    return { active, history };
  }
  const order = new Map<string, number>();
  list.codes.forEach((cdkey, index) => {
    order.set(cdkey.code, index);
  });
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

/** `钻石×20、金币×2000（6烈火,6圣光）`；既无奖励也无备注的兑换码返回空字符串。 */
export function describeRewards(entry: Pick<StoredCdkey, 'rewards' | 'note'>): string {
  const parts = entry.rewards.map((reward) => `${reward.name}×${reward.text ?? reward.amount}`);
  const rewards = parts.join('、');
  if (entry.note === undefined || entry.note === '') return rewards;
  return rewards === '' ? entry.note : `${rewards}（${entry.note}）`;
}

/** `永久`，或按原样显示来源的过期文本，例如 `2026/12/31`。 */
export function describeExpiry(expiry: Expiry): string {
  if (expiry.permanent) return '永久';
  if (expiry.text !== '') return expiry.text;
  return expiry.date ?? '未知';
}
