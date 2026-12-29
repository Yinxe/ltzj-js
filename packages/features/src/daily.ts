// 每日免费项目——商城的「免费」商品及其礼包页签的免费礼包、商店基金的一键领取、
// 寻宝免费抽、转盘的免费次数、星辉兑换的免费商品、每日体力购买与广告领取、
// 星际探索的闲置奖励，以及十年集结每日首发弹幕和召集宝箱——判断方式与
// 客户端自己的面板在发请求前一致，领取时使用该面板发送的请求。
//
// 规则来自 `StoreMallFreeItem`、`StoreGiftBagItem`、`ComponentStoreFund`、
// `ComponentTreasureBox`、`ComponentTreasureWheel`、`ComponentSEquipShop`、`PopupBuyEnergy`、
// `PopupIdleBonus`、`PopupQuickIdleBonus` 和 `DecadeUniteMgr`：服务器已经下发的数据
// （`DownCmdIndex` 和主页响应，见 `main-page.ts`）以及配置表。
//
// 其中三项只有在看完激励视频广告后才是「免费」：`PlatformMgrBase.rewardedVideoAd`
// 会在广告结束时回调发送方——对于持有特权卡「免看广告得奖励」的玩家，
// 会立即回调，无需看广告。
// 控制台无法展示广告：这些项目带有 `ad` 标记（页面会标为「广告」），
// 控制台会直接发送广告背后的请求；能否领取成功由服务器的响应决定。
// 特权只改变 商店 免费商品一次请求领取多少
// （`skipAD`：当天剩余全部，否则一次）以及免费快速探索次数（`IdleFreeTimes`）。

import type { GameResponse } from '@ltzj/protocol';
import { GAME_TABLES, type GameTables, type ItemRef } from './game-tables.ts';
import { NoPacing, type Pacing } from './pacing.ts';
import { bodyOf, type PanelData } from './main-page.ts';
import type { ClaimJudgement } from './rewards.ts';
import { SYSTEM_UNLOCK, type StageCounts, systemLock } from './unlock.ts';

/** 项目在游戏中的位置；即控制台 每日免费 列表的列。 */
export type DailyGroup = 'store' | 'fund' | 'treasure' | 'wheel' | 'energy' | 'starShop' | 'idle' | 'decade';

export const DAILY_GROUP_NAME: Record<DailyGroup, string> = {
  store: '商城',
  fund: '商店基金',
  treasure: '寻宝',
  wheel: '转盘',
  energy: '体力',
  starShop: '星辉兑换',
  idle: '星际探索',
  decade: '十年集结',
};

/** 一个每日项目及其门控判定结果。 */
export interface DailyEntry {
  /** `claimDaily` 接收的键：分组以及分组内的 id（`storeFree:3`）。 */
  key: string;
  group: DailyGroup;
  name: string;
  /** 简要说明奖励内容和次数。 */
  detail: string;
  progress?: number;
  max?: number;
  /** 重新免费可用的服务器时间（毫秒）——即 `cooldown` 的倒计时终点。 */
  availableAt?: number;
  /** 客户端的按钮是广告按钮（`rewardedVideoAd`）；页面会显示「广告」标记。 */
  ad?: boolean;
  /** 需要花费货币的购买条目（商店里显示为「购买」而不是「领取」）。 */
  cost?: { currency: 'coin' | 'diamond'; amount: number };
  judgment: ClaimJudgement;
}

/** 门控读取的数据：index、各面板的响应以及玩家的关卡进度。 */
export interface DailyData {
  /** `DownCmdIndex`：`storeFrees` 和 `playerPo.stageState`。 */
  index: unknown;
  /** `MainPage.fetch` 的结果，以 `DownCmd` 名称为键。 */
  panels: PanelData;
  counts: StageCounts;
  /** 服务器时间，毫秒（`TimeTool.currentTime`）。 */
  now: number;
}

/** `StorePriceType`：0 免费，1 需要看激励视频广告。 */
const STORE_PRICE = { Free: 0, AD: 1 } as const;
/** `StoreFundFreeType`：基金节点的免费部分。 */
const FUND_FREE = { NotClaimed: 0, Claimed: 1 } as const;
/** `StoreFundType`：基金节点的付费部分——0 未购买，1 未领取，2 已领取。 */
const FUND_STATUS = { Unpurchased: 0, NotClaimed: 1, Claimed: 2 } as const;
/** `FundType`. */
export const FUND_TYPE = { Stage: 0, Endless: 1, Hero: 2 } as const;
/** 特权卡使用的 `PrivilegeType`。 */
export const PRIVILEGE_TYPE = {
  IdleFreeCoinAdd: 0,
  IdleFreeTimes: 1,
  NoAd: 2,
  EndlessMultiAdd: 3,
  /** 可以扫荡 BOSS 模式（`PrivilegeCardMgr.canSweepBoss`）。 */
  BossSweep: 4,
  /** 可以扫荡活动模式（`PrivilegeCardMgr.canSweepPeriod`）。 */
  ActivitySweep: 5,
} as const;
/** `IdleBonusValueType`：`cfg_idle-bonus_value` 的键。 */
export const IDLE_VALUE = {
  FirstBonus: 0,
  CoolDownTime: 1,
  AdCount: 2,
  QuickBonusTime: 3,
  RefreshNormalBonusTime: 4,
  FreeCount: 5,
} as const;
/** `GainIdleBonusType`：`UpCmdGainQuickIdleBonus.type` 的取值——先是免费次数，然后是广告次数。 */
export const IDLE_QUICK_TYPE = { Free: 0, Ad: 1 } as const;
/**
 * `ShopIndexType.TreasureHunt`、`BuyItemType.TreasureHuntOne` 和 `GainItemShowType.TreasureHunt`：
 * 单次寻宝抽奖的 `UpCmdBuy`。
 */
const TREASURE_BUY = { shopIndex: 4, buyItemType: 2, gainShowType: 4 } as const;
/**
 * `PopupBuyEnergy` 的 `CommonUtils.buyShopEffect(ShopIndexType.Rmb, effect, BuyItemType.Energy / ADEnergy)`：
 * 两者都走 `UpCmdBuy`，`shopIndex 3`，`adBuy "0"`，`gainShowType Tip(0)`；`buyItemType`
 * 1 是钻石购买体力，4 是看完广告后的领取。
 */
const ENERGY_BUY = { shopIndex: 3, adBuy: '0', gainShowType: 0, buyItemType: 1, adItemType: 4 } as const;

const PERIOD_NAME: Record<number, string> = { 0: '每日', 1: '每周', 2: '每月' };
const TREASURE_BOX_NAME: Record<number, string> = { 70: '寻宝 B 箱', 71: '寻宝 A 箱' };

const CLAIMABLE: ClaimJudgement = { verdict: 'claimable' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 取数组中的对象；其他类型的元素会被忽略。 */
function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** 从服务器下发的数据中取数字；不是数字时返回 `fallback`。 */
function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** 客户端用 `=== 1` / `!value` 从响应中读取的布尔值。 */
function flag(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

const unknown = (reason: string): ClaimJudgement => ({ verdict: 'unknown', reason });

/** index 中某个免费商品的 `storeFrees` 条目，与 `StoresData.storeFrees` 保存的结构一致。 */
function storeFreeOf(index: unknown, id: number): Record<string, unknown> | undefined {
  return listOf(isRecord(index) ? index.storeFrees : undefined).find((entry) => num(entry.id, -1) === id);
}

/** `SEquipShopData.getFreeSEquipProduct`：服务器列表中第一个免费的商品。 */
function freeStarProduct(
  tables: GameTables,
  panels: PanelData,
): { row: NonNullable<GameTables['starShop'][string]>; server: Record<string, unknown> } | undefined {
  const found = listOf(panels.DownCmdSEquipShopInfo?.shopItems)
    .map((server) => ({ server, row: tables.starShop[String(num(server.id, -1))] }))
    .find((entry) => entry.row !== undefined);
  return found === undefined || found.row === undefined ? undefined : { row: found.row, server: found.server };
}

/** 在配置表里查找 `[type, id, level, star]` 对应的道具名称（与 `NItemData.getItemData` 的匹配顺序一致）。 */
function itemName(ref: ItemRef): string {
  const [type, id, , level, star] = ref;
  const rows = GAME_TABLES.itemNames[String(type)] ?? [];
  let sameStar: string | undefined;
  let anyStar: string | undefined;
  for (const [rowId, rowStar, min, max, name] of rows) {
    if (rowId !== id) continue;
    if (rowStar === star && min <= level && level <= max) return name;
    if (rowStar === star) sameStar ??= name;
    anyStar ??= name;
  }
  const fallback = sameStar ?? anyStar;
  if (fallback !== undefined) return fallback;
  const typeName = GAME_TABLES.itemTypes[String(type)] ?? '道具';
  return `${typeName}#${id}`;
}

/** 把 `[type, id, num, level, star]` 转成文本：名称来自配置表的道具数据。 */
export function itemText(ref: ItemRef): string {
  return `${itemName(ref)}×${ref[2]}`;
}

const goodsText = (goods: readonly ItemRef[]): string => goods.map(itemText).join(' · ');

function lockOf(tables: GameTables, counts: StageCounts, system: number): ClaimJudgement | undefined {
  const lock = systemLock(tables, system, counts);
  return lock.locked ? { verdict: 'locked', reason: lock.tip } : undefined;
}

// ── 特权卡 ────────────────────────────────────────────────────────────────────

export interface PrivilegeState {
  /** 已收到 `DownCmdPrivilegeCardInfo`。 */
  known: boolean;
  /** `PrivilegeCardMgr.skipAD`：激活中的卡提供「免看广告得奖励」。 */
  skipAd: boolean;
  /** `PrivilegeCardMgr.idleBonusFreeTimesAddNum`：每天额外增加的免费快速探索次数。 */
  idleFreeTimes: number;
  /** `PrivilegeCardMgr.canSweepBoss`：激活中的卡可以扫荡 BOSS 模式。 */
  bossSweep: boolean;
  /** `PrivilegeCardMgr.canSweepPeriod`：激活中的卡可以扫荡活动模式。 */
  activitySweep: boolean;
  /** `PrivilegeCardMgr.endlessMultiAddNum`：无尽模式闪击次数加成。 */
  endlessMulti: number;
}

const PRIVILEGE_UNKNOWN: PrivilegeState = {
  known: false,
  skipAd: false,
  idleFreeTimes: 0,
  bossSweep: false,
  activitySweep: false,
  endlessMulti: 0,
};

/** 在激活中的卡上执行 `PrivilegeCardMgr.setCardInfo` + `hasPrivilege` + `getPrivilegeParamSum`。 */
export function privilegeOf(tables: GameTables, panels: PanelData): PrivilegeState {
  const info = panels.DownCmdPrivilegeCardInfo;
  if (info === undefined || !Array.isArray(info.privilegeCards)) return PRIVILEGE_UNKNOWN;
  const state: PrivilegeState = {
    known: true,
    skipAd: false,
    idleFreeTimes: 0,
    bossSweep: false,
    activitySweep: false,
    endlessMulti: 0,
  };
  for (const card of listOf(info.privilegeCards)) {
    if (!flag(card.activating)) continue;
    const granted: Record<string, { type: number; param: string }> = {};
    for (const id of tables.privilege.cards[String(num(card.id, -1))] ?? []) {
      const privilege = tables.privilege.privileges[String(id)];
      // `getPrivilegeDataByType`：某一类型的第一个特权就是卡提供的那个
      if (privilege !== undefined && !Object.values(granted).some((entry) => entry.type === privilege.type)) {
        granted[String(id)] = privilege;
      }
    }
    for (const privilege of Object.values(granted)) {
      if (privilege.type === PRIVILEGE_TYPE.NoAd) state.skipAd = true;
      if (privilege.type === PRIVILEGE_TYPE.IdleFreeTimes) state.idleFreeTimes += parseInt(privilege.param, 10) || 0;
      if (privilege.type === PRIVILEGE_TYPE.BossSweep) state.bossSweep = true;
      if (privilege.type === PRIVILEGE_TYPE.ActivitySweep) state.activitySweep = true;
      if (privilege.type === PRIVILEGE_TYPE.EndlessMultiAdd) state.endlessMulti += parseInt(privilege.param, 10) || 0;
    }
  }
  return state;
}

// ── 项目 ──────────────────────────────────────────────────────────────────────

/** `StoreMallFreeItem`：每天可免费领取 `dailyLimit - buyCnt` 次，每次都需要看广告（`rewardedVideoAd(priceParam)`）。 */
function storeFreeEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const root = isRecord(data.index) ? data.index : {};
  const entries: Array<{ id: number; entry: DailyEntry }> = [];
  for (const server of listOf(root.storeFrees)) {
    const id = num(server.id, -1);
    const row = tables.store.free[String(id)];
    const goods = row === undefined ? undefined : tables.store.goods[String(row.storeId)];
    // `this.node.active = this.config.canShow > 0`
    if (row === undefined || goods === undefined || row.canShow <= 0) continue;
    const left = row.dailyLimit - num(server.buyCnt);
    entries.push({
      id,
      entry: {
        key: `storeFree:${id}`,
        group: 'store',
        name: goods.name,
        detail: `每日 ${row.dailyLimit} 次 · ${goodsText(goods.goods)}`,
        progress: row.dailyLimit - Math.max(0, left),
        max: row.dailyLimit,
        ad: true,
        judgment: left > 0 ? CLAIMABLE : { verdict: 'claimed', reason: '今日免费次数已用尽' },
      },
    });
  }
  // `StoresData.sortById`
  return entries.sort((a, b) => a.id - b.id).map((item) => item.entry);
}

/** `StoreGiftBagItem`：礼包页签的免费礼包，每期可领 `limit` 次，直到 `refreshTime` 过期。 */
function storePeriodEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const info = data.panels.DownCmdStorePeriodInfo;
  const entries: DailyEntry[] = [];
  for (const [idText, row] of Object.entries(tables.store.period)) {
    const goods = tables.store.goods[String(row.storeId)];
    if (goods === undefined || row.canShow <= 0 || goods.priceType !== STORE_PRICE.Free) continue;
    const id = Number(idText);
    const base = {
      key: `storePeriod:${id}`,
      group: 'store' as const,
      name: goods.name,
      detail: `${PERIOD_NAME[row.type] ?? '限购'}免费限购 ${row.limit} 次 · ${goodsText(goods.goods)}`,
      max: row.limit,
    };
    const server = listOf(info?.storePeriods).find((entry) => num(entry.id, -1) === id);
    if (server === undefined) {
      entries.push({ ...base, judgment: unknown('服务器没有下发这个礼包的购买记录（DownCmdStorePeriodInfo）') });
      continue;
    }
    const bought = num(server.buyCnt);
    // `showRefreshTime`：两者都换算成整秒
    const over = Math.floor(num(server.refreshTime) / 1000) < Math.floor(data.now / 1000);
    entries.push({
      ...base,
      progress: bought,
      judgment:
        bought >= row.limit
          ? { verdict: 'claimed', reason: `已领完（${row.limit}/${row.limit}）` }
          : over
            ? { verdict: 'ended', reason: '这一期的购买时间已经过了' }
            : CLAIMABLE,
    });
  }
  return entries.sort((a, b) => idOf(a.key) - idOf(b.key));
}

/** `ComponentStoreFund.getCurGainNodes`：节点可领取免费部分，购买后还可领取付费部分。 */
export interface FundClaim {
  type: number;
  phaseId: number;
  name: string;
  /** `GainFundRequestData.nodes`. */
  nodes: { id: number; freeBonus: boolean; bonus: boolean }[];
}

/** 每个有可领内容的基金，按服务器顺序；即 `onBtnQuickGainClick` 为每个基金发送的内容。 */
export function fundClaims(tables: GameTables, data: DailyData): FundClaim[] {
  const claims: FundClaim[] = [];
  for (const fund of listOf(data.panels.DownCmdFundInfo?.funds)) {
    const type = num(fund.type, -1);
    const phaseId = num(fund.phaseId, -1);
    // `checkFundRedDot`：当 `StoreFundHero` 锁定时，超维基金保持灰暗
    if (type === FUND_TYPE.Hero && systemLock(tables, SYSTEM_UNLOCK.StoreFundHero, data.counts).locked) continue;
    const nodes = listOf(fund.nodes)
      .map((node) => ({
        id: num(node.id, -1),
        freeBonus: num(node.freeStatus, -1) === FUND_FREE.NotClaimed,
        bonus: num(node.status, -1) === FUND_STATUS.NotClaimed,
      }))
      .filter((node) => node.id >= 0 && (node.freeBonus || node.bonus));
    if (nodes.length === 0) continue;
    const phase = tables.funds[String(type)]?.find((entry) => entry.phaseId === phaseId);
    claims.push({ type, phaseId, name: phase?.name ?? `基金 ${type}-${phaseId}`, nodes });
  }
  return claims;
}

function fundEntry(tables: GameTables, data: DailyData): DailyEntry {
  const base = { key: 'fund', group: 'fund' as const, name: '商店基金 一键领取' };
  const claims = fundClaims(tables, data);
  if (claims.length === 0) {
    return {
      ...base,
      detail: '每个基金里已解锁条件下的免费节点',
      judgment: Array.isArray(data.panels.DownCmdFundInfo?.funds)
        ? { verdict: 'claimed', reason: '没有可领的节点' }
        : unknown('服务器没有下发基金数据（DownCmdFundInfo）'),
    };
  }
  return {
    ...base,
    detail: claims.map((claim) => `${claim.name} ×${claim.nodes.length}`).join('、'),
    progress: claims.reduce((total, claim) => total + claim.nodes.length, 0),
    judgment: CLAIMABLE,
  };
}

/** `ComponentTreasureBox`：箱子的「免费」按钮就是看广告抽奖，`adsCdTime` 过后显示。 */
function treasureEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const entries: DailyEntry[] = [];
  for (const boxType of Object.keys(tables.treasureAd)
    .map(Number)
    .sort((a, b) => a - b)) {
    const base = {
      key: `treasureAd:${boxType}`,
      group: 'treasure' as const,
      name: `${TREASURE_BOX_NAME[boxType] ?? `寻宝 ${boxType} 箱`} 免费抽`,
      detail: '看一次广告免费抽 1 次',
      ad: true,
    };
    const lock = lockOf(tables, data.counts, SYSTEM_UNLOCK.Treasure);
    if (lock !== undefined) {
      entries.push({ ...base, judgment: lock });
      continue;
    }
    const box = listOf(data.panels.DownCmdTreasureHunt?.explores).find((entry) => num(entry.boxType, -2) === boxType);
    if (box === undefined || typeof box.adsCdTime !== 'number') {
      entries.push({ ...base, judgment: unknown('服务器没有下发这个箱子的状态（DownCmdTreasureHunt）') });
      continue;
    }
    if (num(box.dayLeftNum) <= 0) {
      entries.push({ ...base, judgment: { verdict: 'claimed', reason: '今日免费次数已用尽' } });
      continue;
    }
    // `refreshUIDisplay`：距离按钮出现还有 `Math.floor((adsCdTime - currentTime) / 1e3)` 秒
    const leftSec = Math.floor((box.adsCdTime - data.now) / 1000);
    entries.push(
      leftSec > 0
        ? { ...base, judgment: { verdict: 'cooldown', reason: '免费次数冷却中' }, availableAt: box.adsCdTime }
        : { ...base, judgment: CLAIMABLE },
    );
  }
  return entries;
}

/** `ComponentTreasureWheel.startLottery`：当 `freeTime`（转盘自身的计数）为正时，抽奖免费。 */
function wheelEntry(tables: GameTables, data: DailyData): DailyEntry {
  const base = { key: 'wheel', group: 'wheel' as const, name: '转盘免费抽奖' };
  const lock = lockOf(tables, data.counts, SYSTEM_UNLOCK.Wheel);
  if (lock !== undefined) return { ...base, detail: '', judgment: lock };
  const info = data.panels.DownCmdTurnTableShow;
  if (info === undefined || typeof info.freeTime !== 'number') {
    return { ...base, detail: '', judgment: unknown('服务器没有下发转盘数据（DownCmdTurnTableShow）') };
  }
  // `NWheel.isLimitTime`：`buyTime` 是当天剩余的抽奖次数
  if (typeof info.buyTime === 'number' && info.buyTime >= 0 && info.buyTime <= 0) {
    return { ...base, detail: '', judgment: { verdict: 'claimed', reason: '今日抽奖次数已用完' } };
  }
  return info.freeTime > 0
    ? { ...base, detail: `免费 ${info.freeTime} 次`, judgment: CLAIMABLE }
    : { ...base, detail: '', judgment: { verdict: 'claimed', reason: '今日免费次数已用完' } };
}

/** `ComponentSEquipShop.onBtnFreeProductClick`：唯一不花星辉的商品，每期可买 `buyLimit` 次。 */
function starShopEntry(tables: GameTables, data: DailyData): DailyEntry {
  const base = { key: 'starShop', group: 'starShop' as const, name: '星辉兑换每日免费' };
  const lock = lockOf(tables, data.counts, SYSTEM_UNLOCK.SEquipShop);
  if (lock !== undefined) return { ...base, detail: '', judgment: lock };
  const info = data.panels.DownCmdSEquipShopInfo;
  if (info === undefined || !Array.isArray(info.shopItems)) {
    return { ...base, detail: '', judgment: unknown('服务器没有下发兑换数据（DownCmdSEquipShopInfo）') };
  }
  // `SEquipShopData.getFreeSEquipProduct`
  const { row, server } = freeStarProduct(tables, data.panels) ?? {};
  if (row === undefined || server === undefined) {
    return { ...base, detail: '', judgment: { verdict: 'claimed', reason: '没有可免费兑换的商品' } };
  }
  const bought = num(server.buyCount);
  const item = row.item === undefined ? '星辉' : itemText(row.item);
  return {
    ...base,
    detail: `${item} · 每期 ${row.buyLimit} 次`,
    progress: bought,
    max: row.buyLimit,
    judgment: bought < row.buyLimit ? CLAIMABLE : { verdict: 'claimed', reason: '本期免费次数已用完' },
  };
}

/** `PopupIdleBonus` / `PopupQuickIdleBonus`：冷却之后的普通奖励，以及当天的免费快速探索。 */
function idleEntries(tables: GameTables, data: DailyData, privilege: PrivilegeState): DailyEntry[] {
  const idle = (type: number): number => tables.idle[String(type)] ?? 0;
  const info = data.panels.DownCmdIdleBonusInfo;
  const missing = unknown('服务器没有下发星际探索数据（DownCmdIdleBonusInfo）');
  const entries: DailyEntry[] = [
    { key: 'idle', group: 'idle', name: '星际探索 领取', detail: '', judgment: missing },
    { key: 'idleQuick', group: 'idle', name: '星际探索 快速探索（免费）', detail: '', judgment: missing },
    { key: 'idleQuickAd', group: 'idle', name: '星际探索 快速探索（广告）', detail: '', ad: true, judgment: missing },
  ];
  const lock = lockOf(tables, data.counts, SYSTEM_UNLOCK.IdleBonus);
  if (lock !== undefined) {
    for (const entry of entries) entry.judgment = lock;
    return entries;
  }
  if (info === undefined || typeof info.lastGainTime !== 'number') return entries;

  // `refreshTime`：最后一次领取后经过 `CoolDownTime` 秒，领取按钮亮起
  const [normal, quick, quickAd] = entries as [DailyEntry, DailyEntry, DailyEntry];
  const cooldownMs = 1000 * idle(IDLE_VALUE.CoolDownTime);
  if (info.lastGainTime <= 0) {
    normal.judgment = { verdict: 'incomplete', reason: '还没有探索收益' };
  } else if (data.now - info.lastGainTime < cooldownMs) {
    normal.availableAt = info.lastGainTime + cooldownMs;
    normal.judgment = { verdict: 'cooldown', reason: '冷却中，攒够一档才能领' };
  } else if (listOf(info.bonus).length === 0) {
    normal.judgment = { verdict: 'incomplete', reason: '暂无探索收益' };
  } else {
    normal.detail = `探索收益 ${listOf(info.bonus).length} 项`;
    normal.judgment = CLAIMABLE;
  }

  // `refreshQuickIdleBonus`：只要还有免费次数或广告次数，就还能快速探索
  const freeTimes = idle(IDLE_VALUE.FreeCount) + privilege.idleFreeTimes;
  const quickDetail = `立即获得 ${idle(IDLE_VALUE.QuickBonusTime)} 分钟探索收益`;
  quick.detail = `${quickDetail} · 每日免费 ${freeTimes} 次`;
  quick.progress = num(info.quickFreeCnt);
  quick.max = freeTimes;
  quick.judgment =
    num(info.quickFreeCnt) < freeTimes ? CLAIMABLE : { verdict: 'claimed', reason: '今日免费次数已用完' };
  // `refreshGainType`：只有免费次数用完后，广告按钮才替换免费按钮
  quickAd.detail = `${quickDetail} · 每日 ${idle(IDLE_VALUE.AdCount)} 次`;
  quickAd.progress = num(info.quickAdCnt);
  quickAd.max = idle(IDLE_VALUE.AdCount);
  quickAd.judgment =
    num(info.quickFreeCnt) < freeTimes
      ? { verdict: 'incomplete', reason: '还有免费次数时客户端不显示广告按钮' }
      : num(info.quickAdCnt) >= idle(IDLE_VALUE.AdCount)
        ? { verdict: 'claimed', reason: '今日次数已用完' }
        : CLAIMABLE;
  return entries;
}

/** `PopupDecadeUniteSendDanmaku` 与 `DecadeUniteMgr.gainInviteReward`。 */
function decadeEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const entries: DailyEntry[] = [
    {
      key: 'decadeDanmaku',
      group: 'decade',
      name: '十年集结 每日首发弹幕',
      detail: '发一条预设弹幕，当天首次得 10 钻石',
      judgment: unknown('服务器没有下发十年集结数据（DownCmdDecadeUniteInfo）'),
    },
    {
      key: 'decadeInvite',
      group: 'decade',
      name: '十年集结 召集宝箱',
      detail: '',
      judgment: unknown('服务器没有下发十年集结数据（DownCmdDecadeUniteInfo）'),
    },
  ];
  const lock = lockOf(tables, data.counts, SYSTEM_UNLOCK.DecadeUnite);
  if (lock !== undefined) {
    for (const entry of entries) entry.judgment = lock;
    return entries;
  }
  const info = data.panels.DownCmdDecadeUniteInfo;
  if (info === undefined) return entries;
  const [danmaku, invite] = entries as [DailyEntry, DailyEntry];
  // `DecadeUniteData.danmakuDiamondGained = !t.firstSend`
  danmaku.judgment =
    info.firstSend === true
      ? tables.decade.danmaku[0] === undefined
        ? unknown('配置里没有预设弹幕')
        : CLAIMABLE
      : info.firstSend === false
        ? { verdict: 'claimed', reason: '今天的首发奖励已领' }
        : unknown('服务器没有说明今天是否已发过弹幕（firstSend）');
  // `gainInviteReward`：`inviteNum >= minInviteNum`，且每天一次
  const serverInvite = isRecord(info.invite) ? info.invite : {};
  const invited = num(serverInvite.invitedNum);
  const min = tables.decade.minInviteNum;
  invite.detail = `已召集 ${invited}/${min} 人 · 每日可领 1 次`;
  invite.progress = Math.min(invited, min);
  invite.max = min;
  invite.judgment =
    serverInvite.inviteRewardState === 1
      ? { verdict: 'claimed', reason: '今日的召集奖励已领取' }
      : invited < min
        ? { verdict: 'incomplete', reason: `还差 ${min - invited} 人` }
        : CLAIMABLE;
  return entries;
}

/** `PlayerData.checkCleanStr`：`playerPo.nums_limit` 按逗号拆开；缺失的项按 0 计。 */
function numsLimitOf(index: unknown): number[] {
  if (!isRecord(index) || !isRecord(index.playerPo)) return [];
  const raw = typeof index.playerPo.nums_limit === 'string' ? index.playerPo.nums_limit : '';
  if (raw === '') return [];
  const out: number[] = [];
  for (const piece of raw.split(',')) {
    const trimmed = piece.trim();
    if (trimmed === '') continue;
    const parsed = Number.parseInt(trimmed, 10);
    out.push(Number.isFinite(parsed) ? parsed : 0);
  }
  return out;
}

/**
 * `PopupBuyEnergy`：每日钻石购买体力（`BuyItemType.Energy`，1）和看广告领取体力
 * （`BuyItemType.ADEnergy`，4）。每日次数是 `cfg_shop_effect` 的 `time` 加 VIP 的
 * `BuyEnergyTimesAdd`（仅购买）；已用次数来自 `playerPo.nums_limit` 的第 4 和第 40 项。
 * 体力达到 `PlayerEnergyLimit` 时客户端直接拦下，不发请求。
 */
function energyEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const buy = tables.energy.buy;
  const ad = tables.energy.ad;
  const baseBuy = { key: 'energyBuy', group: 'energy' as const, name: '体力购买（钻石）' };
  const baseAd = { key: 'energyAd', group: 'energy' as const, name: '体力领取（广告）', ad: true };
  const root = isRecord(data.index) ? data.index : undefined;
  const po = root !== undefined && isRecord(root.playerPo) ? root.playerPo : undefined;
  if (po === undefined) {
    const judgment = unknown('服务器没有下发玩家数据（playerPo）');
    return [
      { ...baseBuy, detail: '', judgment },
      { ...baseAd, detail: '', judgment },
    ];
  }
  const nums = numsLimitOf(data.index);
  const usedBuy = nums[3] ?? 0;
  const usedAd = nums[39] ?? 0;
  const vipLevel = num(po.vipLevel, 0);
  const vipAdd = tables.energy.vipBuyTimes[String(vipLevel)] ?? 0;
  const buyMax = (buy?.time ?? 0) + vipAdd;
  const adMax = ad?.time ?? 0;
  const energy = num(po.energy, 0);
  const diamond = num(po.m2, 0);
  const coin = num(po.m1, 0);
  const limit = tables.energy.playerEnergyLimit;
  const cap: ClaimJudgement | undefined =
    limit > 0 && energy >= limit ? { verdict: 'limit', reason: `体力已达上限（${energy}/${limit}）` } : undefined;

  const cost: DailyEntry['cost'] =
    buy !== null && buy.prizeType === 1
      ? { currency: 'diamond', amount: buy.prize }
      : buy !== null && buy.prizeType === 0
        ? { currency: 'coin', amount: buy.prize }
        : undefined;
  const buyEntry: DailyEntry = {
    ...baseBuy,
    detail:
      buy === null
        ? ''
        : `钻石 ×${buy.prize} · 体力 +${tables.energy.buyAmount} · 每日 ${buyMax} 次${vipAdd > 0 ? `（含 VIP +${vipAdd}）` : ''}`,
    progress: usedBuy,
    max: buyMax,
    ...(cost === undefined ? {} : { cost }),
    judgment: CLAIMABLE,
  };
  if (buy === null) {
    buyEntry.judgment = unknown('配置里没有体力购买的效果（cfg_shop_effect）');
  } else if (usedBuy >= buyMax) {
    buyEntry.judgment = { verdict: 'claimed', reason: '今日购买体力次数已用完' };
  } else if (cap !== undefined) {
    buyEntry.judgment = cap;
  } else if (buy.prizeType === 1 && diamond < buy.prize) {
    buyEntry.judgment = { verdict: 'insufficient', reason: `钻石不足（需要 ${buy.prize}，当前 ${diamond}）` };
  } else if (buy.prizeType === 0 && coin < buy.prize) {
    buyEntry.judgment = { verdict: 'insufficient', reason: `金币不足（需要 ${buy.prize}，当前 ${coin}）` };
  } else if (buy.prizeType !== 0 && buy.prizeType !== 1) {
    buyEntry.judgment = unknown(`未知的体力购买货币类型（${buy.prizeType}）`);
  } else {
    buyEntry.judgment = CLAIMABLE;
  }

  const adEntry: DailyEntry = {
    ...baseAd,
    detail: ad === null ? '' : `免费 · 体力 +${tables.energy.adAmount} · 每日 ${adMax} 次`,
    progress: usedAd,
    max: adMax,
    judgment: CLAIMABLE,
  };
  if (ad === null) {
    adEntry.judgment = unknown('配置里没有体力广告领取的效果（cfg_shop_effect）');
  } else if (usedAd >= adMax) {
    adEntry.judgment = { verdict: 'claimed', reason: '今日观看广告获取体力次数已用完' };
  } else if (cap !== undefined) {
    adEntry.judgment = cap;
  } else {
    adEntry.judgment = CLAIMABLE;
  }
  return [buyEntry, adEntry];
}

/**
 * 该账号的所有每日项目，按游戏面板的顺序排列：只有客户端也会发送请求时才是 `claimable`。
 * 控制台无法读取的任何内容都是 `unknown`，并且绝不会发送。
 */
export function dailyEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const privilege = privilegeOf(tables, data.panels);
  return [
    ...storeFreeEntries(tables, data),
    ...storePeriodEntries(tables, data),
    fundEntry(tables, data),
    ...treasureEntries(tables, data),
    wheelEntry(tables, data),
    ...energyEntries(tables, data),
    starShopEntry(tables, data),
    ...idleEntries(tables, data, privilege),
    ...decadeEntries(tables, data),
  ];
}

// ── 领取 ─────────────────────────────────────────────────────────────────────

/** 领取时发出的请求以及收到的响应。 */
export interface DailyClaimResult {
  cmd: string;
  input: Record<string, unknown>;
  response: GameResponse;
}

export type DailySend = (cmd: string, input: Record<string, unknown>) => Promise<GameResponse>;

/** 键的分组：`:` 之前的全部内容，没有冒号则为整个键。 */
const groupOf = (key: string): string => (key.includes(':') ? key.slice(0, key.indexOf(':')) : key);
/** 键中的 id；没有 id 的键返回 `NaN`。 */
const idOf = (key: string): number => Number(key.slice(key.indexOf(':') + 1));

/**
 * 客户端为领取 `key` 发送的请求，按顺序排列——用于门控判定为 `claimable` 的项目；
 * 调用方需先检查这一点。转盘是唯一会先询问的：
 * `startLottery` → `UpCmdTurnTableLastRefreshTime`，若转盘自那以后刷新过则再次 `UpCmdTurnTableShow`，
 * 最后 `UpCmdTurnTableBuy`。
 */
export async function claimDaily(
  tables: GameTables,
  key: string,
  data: DailyData,
  send: DailySend,
  pacing: Pacing = new NoPacing(),
): Promise<DailyClaimResult[]> {
  const results: DailyClaimResult[] = [];
  const step = async (cmd: string, input: Record<string, unknown>): Promise<GameResponse> => {
    await pacing.wait();
    const response = await send(cmd, input);
    results.push({ cmd, input, response });
    return response;
  };
  const id = idOf(key);
  const group = groupOf(key);
  switch (group) {
    // `sendBuyStoreFreeRequestData(id, skipAD ? freeCnt : 1)`：没有特权时每个
    // 广告领取一次（控制台直接发送这一次）；有特权时一次领取当天剩余全部
    case 'storeFree': {
      const row = tables.store.free[String(id)];
      const server = storeFreeOf(data.index, id);
      const rest = Math.max(1, (row?.dailyLimit ?? 1) - num(server?.buyCnt));
      await step('UpCmdBuyStoreFree', { id, num: privilegeOf(tables, data.panels).skipAd ? rest : 1 });
      break;
    }
    // `sendBuyStoreFreePeriodRequestData`
    case 'storePeriod':
      await step('UpCmdBuyStorePeriod', { id, orderId: '' });
      break;
    // `onBtnQuickGainClick`，对每个有可领内容的基金执行
    case 'fund':
      for (const claim of fundClaims(tables, data)) {
        await step('UpCmdGainFund', { type: claim.type, phaseId: claim.phaseId, nodes: claim.nodes });
      }
      break;
    // `onClickBtnAdsOpen` → `ShopMgrImpl.sendBuyRequest(TreasureHunt, TreasureHuntOne, shopItem, 1, TreasureHunt, true, "1")`
    case 'treasureAd': {
      const shopItem = tables.treasureAd[String(id)]?.shopItem ?? { sortId: 0, itemId: 0, star: 0, level: 0 };
      await step('UpCmdBuy', {
        shopIndex: TREASURE_BUY.shopIndex,
        sdTargetData: {
          type: shopItem.sortId,
          sd_id: shopItem.itemId,
          quality: shopItem.star,
          level: shopItem.level,
          num: 1,
        },
        adBuy: '1',
        specialTreasureId: 0,
        clientContext: { buyItemType: TREASURE_BUY.buyItemType, gainShowType: TREASURE_BUY.gainShowType },
      });
      break;
    }
    case 'wheel': {
      const shown = data.panels.DownCmdTurnTableShow;
      const last = bodyOf(await step('UpCmdTurnTableLastRefreshTime', {}));
      // `downCmdTurnTableLastRefreshTimeCallback`：转盘自那以后刷新过 → 重新显示
      if (num(last.refreshMillis) !== num(shown?.refreshMillis)) await step('UpCmdTurnTableShow', { isRefresh: false });
      await step('UpCmdTurnTableBuy', {});
      break;
    }
    // `PopupBuyEnergy` 的 `buyShopEffect(Rmb, effect, Energy / ADEnergy)` → `sendBuyRequest`
    case 'energyBuy':
    case 'energyAd': {
      const effect = group === 'energyBuy' ? tables.energy.buy : tables.energy.ad;
      if (effect === null) throw new Error(`no cfg_shop_effect row for "${key}"`);
      await step('UpCmdBuy', {
        shopIndex: ENERGY_BUY.shopIndex,
        sdTargetData: {
          type: effect.shopItem.sortId,
          sd_id: effect.shopItem.itemId,
          quality: effect.shopItem.star,
          level: effect.shopItem.level,
          num: effect.num,
        },
        adBuy: ENERGY_BUY.adBuy,
        specialTreasureId: 0,
        clientContext: {
          buyItemType: group === 'energyBuy' ? ENERGY_BUY.buyItemType : ENERGY_BUY.adItemType,
          gainShowType: ENERGY_BUY.gainShowType,
        },
      });
      break;
    }
    // `sendBuySEquipProductRequest(freeData.productId)`
    case 'starShop':
      await step('UpCmdSEquipShopBuy', { shopItemId: num(freeStarProduct(tables, data.panels)?.server.id) });
      break;
    // 先 `onBtnGainNormalRewardClick`，然后 `DownCmdGainIdleBonus` → `sendIdleBonusInfoRequest(false)`
    case 'idle':
      await step('UpCmdGainIdleBonus', {});
      await step('UpCmdIdleBonusInfo', {});
      break;
    case 'idleQuick':
      await step('UpCmdGainQuickIdleBonus', { type: IDLE_QUICK_TYPE.Free });
      break;
    case 'idleQuickAd':
      await step('UpCmdGainQuickIdleBonus', { type: IDLE_QUICK_TYPE.Ad });
      break;
    // 使用预设弹幕，与 `ItemDecadeUniteSendDanmaku.onBtnSendClick` 发送列表第一项一致
    case 'decadeDanmaku':
      await step('UpCmdDecadeUniteSendBullet', { message: '', presetMessage: tables.decade.danmaku[0] ?? '' });
      break;
    // `gainInviteReward`
    case 'decadeInvite':
      await step('UpCmdGainDecadeUniteInviteReward', {});
      break;
    default:
      throw new Error(`not a daily item: "${key}"`);
  }
  return results;
}

function rootOf(index: Record<string, unknown>): Record<string, unknown> | undefined {
  return isRecord(index.playerPo) ? index.playerPo : undefined;
}

/**
 * 客户端收到这些响应后所做的处理，而不是再次请求——`StoreMgr.refreshStoreFrees`、
 * `StoreFundPayData.refreshNodesState`、`TreasureHuntData.refreshData`、`NWheel.onLotterySuccess`、
 * `SEquipShopMgr.handleResponse`、`IdleBonusMgr.handleResponse` 等——使保存的面板和
 * index 反映面板此刻会显示的状态。`panels` 和 `index` 会被原地修改。
 */
export function applyDailyClaim(
  tables: GameTables,
  key: string,
  results: readonly DailyClaimResult[],
  panels: PanelData,
  index: Record<string, unknown>,
): void {
  const last = results.at(-1);
  if (last === undefined) return;
  const body = bodyOf(last.response);
  const group = groupOf(key);
  const id = idOf(key);
  switch (group) {
    case 'storeFree': {
      // `refreshStoreFrees(t.id, t.num)`：响应中的 `num` 是当天已领取总数，而不是本次领取数
      const server = storeFreeOf(index, id);
      if (server !== undefined) server.buyCnt = num(body.num, num(server.buyCnt));
      break;
    }
    case 'storePeriod':
      // `StorePeriodPayData.refreshBuyCnt`
      for (const entry of listOf(panels.DownCmdStorePeriodInfo?.storePeriods)) {
        if (num(entry.id, -1) === id) entry.buyCnt = num(entry.buyCnt) + 1;
      }
      break;
    case 'fund':
      // 对每个请求执行 `refreshFundItemData(type, phaseId, nodes)`：请求了哪部分，就标记哪部分
      for (const { input } of results) {
        const fund = listOf(panels.DownCmdFundInfo?.funds).find(
          (entry) => num(entry.type, -1) === num(input.type, -1) && num(entry.phaseId, -1) === num(input.phaseId, -1),
        );
        for (const node of listOf(fund?.nodes)) {
          const sent = listOf(input.nodes).find((claimed) => num(claimed.id, -1) === num(node.id, -2));
          if (sent === undefined) continue;
          if (flag(sent.freeBonus)) node.freeStatus = FUND_FREE.Claimed;
          if (flag(sent.bonus)) node.status = FUND_STATUS.Claimed;
        }
      }
      break;
    case 'treasureAd': {
      // `setOneTreasureHuntData(a)`：响应就是箱子的新状态
      const box = listOf(panels.DownCmdTreasureHunt?.explores).find(
        (entry) => num(entry.boxType, -2) === num(body.boxType, -1),
      );
      for (const field of ['adsCdTime', 'dayLeftNum', 'mustLeftNum', 'sMustLeftNum', 'keyNum']) {
        if (box !== undefined && field in body) box[field] = body[field];
      }
      break;
    }
    case 'wheel': {
      // 途中再次显示的转盘，然后执行 `onLotterySuccess`
      const shown = results.find((result) => result.cmd === 'UpCmdTurnTableShow');
      if (shown !== undefined) panels.DownCmdTurnTableShow = bodyOf(shown.response);
      const info = panels.DownCmdTurnTableShow;
      if (info !== undefined && last.cmd === 'UpCmdTurnTableBuy') {
        if (num(info.freeTime) > 0) info.freeTime = num(info.freeTime) - 1;
        if (num(info.buyTime) > 0) info.buyTime = num(info.buyTime) - 1;
        info.alreadyBuyTime = num(info.alreadyBuyTime) + 1;
      }
      break;
    }
    case 'energyBuy':
    case 'energyAd': {
      // `ShopMgrImpl.handleResponse`：对应类型的 `curAddEnergyNum` / `curAddADEnergyNum` 加一，
      // 持久化在 `playerPo.nums_limit` 的第 4 / 第 40 项（从 0 开始的下标 3 / 39）。
      const po = rootOf(index);
      if (po === undefined) break;
      const raw = String(po.nums_limit ?? '');
      const parts = raw === '' ? [] : raw.split(',').map((part) => part.trim() || '0');
      while (parts.length < 40) parts.push('0');
      const position = group === 'energyBuy' ? 3 : 39;
      const current = Number.parseInt(parts[position] ?? '', 10);
      parts[position] = String((Number.isFinite(current) ? current : 0) + 1);
      po.nums_limit = parts.join(',');
      break;
    }
    case 'starShop': {
      // `SEquipShopMgr.handleResponse`：`updateProductData(e.id, e.buyCount)` 以及货币
      const free = freeStarProduct(tables, panels);
      const info = panels.DownCmdSEquipShopInfo;
      if (free === undefined || info === undefined) break;
      free.server.buyCount = num(body.buyCount, num(free.server.buyCount) + 1);
      if ('coin' in body) info.coin = body.coin;
      break;
    }
    case 'idle':
      // 最后一步是客户端在领取后发送的 `UpCmdIdleBonusInfo`
      if (last.cmd === 'UpCmdIdleBonusInfo') panels.DownCmdIdleBonusInfo = body;
      break;
    case 'idleQuick':
    case 'idleQuickAd': {
      // `IdleBonusMgr.handleResponse`：`totalQuickCount += 1`，以及所发送类型的计数
      const info = panels.DownCmdIdleBonusInfo;
      if (info === undefined) break;
      info.quickGainCnt = num(info.quickGainCnt) + 1;
      if (group === 'idleQuick') info.quickFreeCnt = num(info.quickFreeCnt) + 1;
      else info.quickAdCnt = num(info.quickAdCnt) + 1;
      break;
    }
    case 'decadeDanmaku':
      // 发送获得奖励后 `danmakuDiamondGained = !0`
      if (panels.DownCmdDecadeUniteInfo !== undefined) panels.DownCmdDecadeUniteInfo.firstSend = false;
      break;
    case 'decadeInvite': {
      // `DownCmdGainDecadeUniteInviteReward`：`inviteNum = t.invitedNum || 0`，`gainInviteRewardState = !0`
      const invite = panels.DownCmdDecadeUniteInfo?.invite;
      if (!isRecord(invite)) break;
      invite.invitedNum = num(body.invitedNum, num(invite.invitedNum));
      invite.inviteRewardState = 1;
      break;
    }
    default:
      break;
  }
}
