// The same `Fetch` shape as `@ltzj/protocol`, so that one `fetch` option can be shared.

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface Reward {
  /** `rewardKeyMap[i]`: 钻石, 金币, 体力, 扫荡卡, 银钥匙, 金钥匙, 爆弹, 次级魔方 as read on 2026-12-26; `#i` without a name for the slot. */
  name: string;
  /** `r[i]` as a number; 0 when the source wrote something that is not a number, which is then `text`. */
  amount: number;
  /** `r[i]` as the source wrote it, when it is not a number. */
  text?: string;
}

export interface Expiry {
  /** `e` is `永久`. */
  permanent: boolean;
  /** `e` as the source wrote it; "" without one. */
  text: string;
  /** The last day of the code as `YYYY-MM-DD`, when `e` is a date. */
  date?: string;
  /**
   * The end of that day, Beijing time (UTC+8), as a Unix ms timestamp; `isExpired()` compares with it.
   * Absent for `永久`, and for an `e` that is neither.
   */
  endsAt?: number;
}

export interface Cdkey {
  /** `c`: what the game sends as `UpCmdCdKey { cdkeyCode }`. */
  code: string;
  /** `r` by `rewardKeyMap`; empty slots are left out. */
  rewards: Reward[];
  /** `e`. */
  expiry: Expiry;
  /** `t`: what `rewards` does not list, e.g. `6烈火,6圣光,6灰烬,6小矿石`. */
  note?: string;
  /** `n`: the source marks the code as new. */
  isNew: boolean;
}

/** The document inside the project: the JSON text of `data.js.source`. */
export interface CdkeyDocument {
  /** `data`, in the order of the source. */
  codes: Cdkey[];
  /** `updateTime`, `YYYY/MM/DD`; "" without one. */
  updatedAt: string;
  /** `rewardKeyMap`: what the `r` of a code is aligned with. */
  rewardKeys: string[];
  /** `url`: the RunJS page a person can read; "" without one. */
  pageUrl: string;
  /** `IDList`: empty on 2026-12-26; what it is for is not known. */
  idList: unknown[];
}

export interface CdkeyList extends CdkeyDocument {
  /** Where this list was read from. */
  url: string;
  /** When the answer arrived. */
  fetchedAt: number;
}
