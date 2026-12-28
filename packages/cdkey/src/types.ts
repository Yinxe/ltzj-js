// 与 `@ltzj/protocol` 相同的 `Fetch` 形状，以便共用同一个 `fetch` 选项。

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface Reward {
  /** `rewardKeyMap[i]`：2026-12-26 读取到的 钻石, 金币, 体力, 扫荡卡, 银钥匙, 金钥匙, 爆弹, 次级魔方；无名时使用 `#i` 表示该槽位。 */
  name: string;
  /** 数字形式的 `r[i]`；若来源写的不是数字则为 0，原值记入 `text`。 */
  amount: number;
  /** 来源原样写出的 `r[i]`，仅当其不是数字时存在。 */
  text?: string;
}

export interface Expiry {
  /** `e` 为 `永久`。 */
  permanent: boolean;
  /** 来源原样写出的 `e`；没有则为 ""。 */
  text: string;
  /** 当 `e` 是日期时为兑换码的最后一天，格式为 `YYYY-MM-DD`。 */
  date?: string;
  /**
   * 该日结束时刻的北京时间（UTC+8），Unix 毫秒时间戳；`isExpired()` 与之比较。
   * `永久` 以及两者都不是的 `e` 没有此值。
   */
  endsAt?: number;
}

export interface Cdkey {
  /** `c`：游戏以 `UpCmdCdKey { cdkeyCode }` 发送的内容。 */
  code: string;
  /** 按 `rewardKeyMap` 解析的 `r`；空槽位会被省略。 */
  rewards: Reward[];
  /** `e`. */
  expiry: Expiry;
  /** `t`：`rewards` 未列出的内容，例如 `6烈火,6圣光,6灰烬,6小矿石`。 */
  note?: string;
  /** `n`：来源将该兑换码标记为新。 */
  isNew: boolean;
}

/** 项目内的文档：`data.js.source` 的 JSON 文本。 */
export interface CdkeyDocument {
  /** `data`，按来源顺序排列。 */
  codes: Cdkey[];
  /** `updateTime`，格式 `YYYY/MM/DD`；没有则为 ""。 */
  updatedAt: string;
  /** `rewardKeyMap`：兑换码的 `r` 与之对应的键列表。 */
  rewardKeys: string[];
  /** `url`：可供人阅读的 RunJS 页面；没有则为 ""。 */
  pageUrl: string;
  /** `IDList`：2026-12-26 时为空；用途未知。 */
  idList: unknown[];
}

export interface CdkeyList extends CdkeyDocument {
  /** 该列表的读取来源。 */
  url: string;
  /** 应答到达的时间。 */
  fetchedAt: number;
}
