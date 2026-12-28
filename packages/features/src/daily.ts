// The daily free items — the 商城's 「免费」 goods and its gift tab's free pack, the store funds'
// 一键领取, the 寻宝 free draw, the 转盘's free spins, the 星辉兑换 free item, the 星际探索 idle
// bonus and 十年集结's first danmaku of the day and invite chest — judged the way the client's own
// panels judge them before they send a request, and claimed with the request that panel sends.
//
// The rules come from `StoreMallFreeItem`, `StoreGiftBagItem`, `ComponentStoreFund`,
// `ComponentTreasureBox`, `ComponentTreasureWheel`, `ComponentSEquipShop`, `PopupIdleBonus`,
// `PopupQuickIdleBonus` and `DecadeUniteMgr`: what the server already said (`DownCmdIndex` and the
// main-page answers, see `main-page.ts`) and the config tables.
//
// Three of them are 「免费」 only once a rewarded video ad is over: `PlatformMgrBase.rewardedVideoAd`
// calls the sender back when the ad finishes — and at once, without an ad, for a player who holds
// the privilege card's 「免看广告得奖励」. The console cannot show an ad: those items carry `ad`
// (the page marks them 「广告」) and the console sends the request behind the ad directly; whether
// the claim succeeds is the server's answer. The privilege only changes how many of the 商店 free
// goods one request takes (`skipAD`: the whole rest of the day, else one) and the free quick
// explorations (`IdleFreeTimes`).

import type { GameResponse } from '@ltzj/protocol';
import type { GameTables, ItemRef } from './game-tables.ts';
import { NoPacing, type Pacing } from './pacing.ts';
import { bodyOf, type PanelData } from './main-page.ts';
import type { ClaimJudgement } from './rewards.ts';
import { SYSTEM_UNLOCK, type StageCounts, systemLock } from './unlock.ts';

/** Where an item lives in the game; the columns of the console's 每日免费 list. */
export type DailyGroup = 'store' | 'fund' | 'treasure' | 'wheel' | 'starShop' | 'idle' | 'decade';

export const DAILY_GROUP_NAME: Record<DailyGroup, string> = {
  store: '商城',
  fund: '商店基金',
  treasure: '寻宝',
  wheel: '转盘',
  starShop: '星辉兑换',
  idle: '星际探索',
  decade: '十年集结',
};

/** One daily item with the verdict of the gate. */
export interface DailyEntry {
  /** What `claimDaily` takes: the group, and the id inside it (`storeFree:3`). */
  key: string;
  group: DailyGroup;
  name: string;
  /** What it gives and how often, in short. */
  detail: string;
  progress?: number;
  max?: number;
  /** Server time (ms) it is free again at — the countdown of a `cooldown`. */
  availableAt?: number;
  /** The client's button is an ad button (`rewardedVideoAd`); the page shows it with an 「广告」 badge. */
  ad?: boolean;
  judgment: ClaimJudgement;
}

/** What the gate reads: the index, the panels' answers and the player's stage progress. */
export interface DailyData {
  /** `DownCmdIndex`: `storeFrees` and `playerPo.stageState`. */
  index: unknown;
  /** `MainPage.fetch`, by `DownCmd` name. */
  panels: PanelData;
  counts: StageCounts;
  /** Server time in ms (`TimeTool.currentTime`). */
  now: number;
}

/** `StorePriceType`: 0 free, 1 behind a rewarded video ad. */
const STORE_PRICE = { Free: 0, AD: 1 } as const;
/** `StoreFundFreeType`: the free half of a fund node. */
const FUND_FREE = { NotClaimed: 0, Claimed: 1 } as const;
/** `StoreFundType`: the paid half of a fund node — 0 not bought, 1 not claimed, 2 claimed. */
const FUND_STATUS = { Unpurchased: 0, NotClaimed: 1, Claimed: 2 } as const;
/** `FundType`. */
export const FUND_TYPE = { Stage: 0, Endless: 1, Hero: 2 } as const;
/** `PrivilegeType` of the privilege cards. */
export const PRIVILEGE_TYPE = { IdleFreeCoinAdd: 0, IdleFreeTimes: 1, NoAd: 2 } as const;
/** `IdleBonusValueType`: the keys of `cfg_idle-bonus_value`. */
export const IDLE_VALUE = {
  FirstBonus: 0,
  CoolDownTime: 1,
  AdCount: 2,
  QuickBonusTime: 3,
  RefreshNormalBonusTime: 4,
  FreeCount: 5,
} as const;
/** `GainIdleBonusType`: what `UpCmdGainQuickIdleBonus.type` takes — the free spins first, then the ad ones. */
export const IDLE_QUICK_TYPE = { Free: 0, Ad: 1 } as const;
/**
 * `ShopIndexType.TreasureHunt`, `BuyItemType.TreasureHuntOne` and `GainItemShowType.TreasureHunt`:
 * the `UpCmdBuy` of a single 寻宝 draw.
 */
const TREASURE_BUY = { shopIndex: 4, buyItemType: 2, gainShowType: 4 } as const;

const PERIOD_NAME: Record<number, string> = { 0: '每日', 1: '每周', 2: '每月' };
const TREASURE_BOX_NAME: Record<number, string> = { 70: '寻宝 B 箱', 71: '寻宝 A 箱' };

const CLAIMABLE: ClaimJudgement = { verdict: 'claimable' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The objects of an array; anything else in it is left out. */
function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** A number out of what the server sent; `fallback` when it is not one. */
function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** A boolean the client reads with `=== 1` / `!value` off the answer. */
function flag(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

const unknown = (reason: string): ClaimJudgement => ({ verdict: 'unknown', reason });

/** The index's `storeFrees` entry of one free good, as `StoresData.storeFrees` holds it. */
function storeFreeOf(index: unknown, id: number): Record<string, unknown> | undefined {
  return listOf(isRecord(index) ? index.storeFrees : undefined).find((entry) => num(entry.id, -1) === id);
}

/** `SEquipShopData.getFreeSEquipProduct`: the first product of the server's list that costs nothing. */
function freeStarProduct(
  tables: GameTables,
  panels: PanelData,
): { row: NonNullable<GameTables['starShop'][string]>; server: Record<string, unknown> } | undefined {
  const found = listOf(panels.DownCmdSEquipShopInfo?.shopItems)
    .map((server) => ({ server, row: tables.starShop[String(num(server.id, -1))] }))
    .find((entry) => entry.row !== undefined);
  return found === undefined || found.row === undefined ? undefined : { row: found.row, server: found.server };
}

/** `[type, id, num, level, star]` as text: the currencies by name, the rest by what they are. */
export function itemText(ref: ItemRef): string {
  const [type, id, amount] = ref;
  const name = type === 13
    ? (id === 0 ? '金币' : id === 1 ? '钻石' : id === 7 ? '星辉' : id === 11 ? '战队币' : id === 12 ? '战队经验' : `资源#${id}`)
    : type === 14 ? `道具#${id}` : `物品${type}#${id}`;
  return `${name}×${amount}`;
}

const goodsText = (goods: readonly ItemRef[]): string => goods.map(itemText).join(' · ');

function lockOf(tables: GameTables, counts: StageCounts, system: number): ClaimJudgement | undefined {
  const lock = systemLock(tables, system, counts);
  return lock.locked ? { verdict: 'locked', reason: lock.tip } : undefined;
}

// ── the privilege card ────────────────────────────────────────────────────────

export interface PrivilegeState {
  /** `DownCmdPrivilegeCardInfo` came back. */
  known: boolean;
  /** `PrivilegeCardMgr.skipAD`: an activating card grants 「免看广告得奖励」. */
  skipAd: boolean;
  /** `PrivilegeCardMgr.idleBonusFreeTimesAddNum`: extra free quick explorations per day. */
  idleFreeTimes: number;
}

const PRIVILEGE_UNKNOWN: PrivilegeState = { known: false, skipAd: false, idleFreeTimes: 0 };

/** `PrivilegeCardMgr.setCardInfo` + `hasPrivilege` + `getPrivilegeParamSum`, over the activating cards. */
export function privilegeOf(tables: GameTables, panels: PanelData): PrivilegeState {
  const info = panels.DownCmdPrivilegeCardInfo;
  if (info === undefined || !Array.isArray(info.privilegeCards)) return PRIVILEGE_UNKNOWN;
  const state: PrivilegeState = { known: true, skipAd: false, idleFreeTimes: 0 };
  for (const card of listOf(info.privilegeCards)) {
    if (!flag(card.activating)) continue;
    const granted: Record<string, { type: number; param: string }> = {};
    for (const id of tables.privilege.cards[String(num(card.id, -1))] ?? []) {
      const privilege = tables.privilege.privileges[String(id)];
      // `getPrivilegeDataByType`: the first privilege of a type is the card's
      if (privilege !== undefined && !Object.values(granted).some((entry) => entry.type === privilege.type)) {
        granted[String(id)] = privilege;
      }
    }
    for (const privilege of Object.values(granted)) {
      if (privilege.type === PRIVILEGE_TYPE.NoAd) state.skipAd = true;
      if (privilege.type === PRIVILEGE_TYPE.IdleFreeTimes) state.idleFreeTimes += parseInt(privilege.param, 10) || 0;
    }
  }
  return state;
}

// ── the items ────────────────────────────────────────────────────────────────

/** `StoreMallFreeItem`: `dailyLimit - buyCnt` free takes a day, each behind an ad (`rewardedVideoAd(priceParam)`). */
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
    entries.push({ id, entry: {
      key: `storeFree:${id}`,
      group: 'store',
      name: goods.name,
      detail: `每日 ${row.dailyLimit} 次 · ${goodsText(goods.goods)}`,
      progress: row.dailyLimit - Math.max(0, left),
      max: row.dailyLimit,
      ad: true,
      judgment: left > 0 ? CLAIMABLE : { verdict: 'claimed', reason: '今日免费次数已用尽' },
    } });
  }
  // `StoresData.sortById`
  return entries.sort((a, b) => a.id - b.id).map((item) => item.entry);
}

/** `StoreGiftBagItem`: the 礼包 tab's free pack, `limit` takes per period until `refreshTime` passes. */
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
    // `showRefreshTime`: both as whole seconds
    const over = Math.floor(num(server.refreshTime) / 1000) < Math.floor(data.now / 1000);
    entries.push({
      ...base,
      progress: bought,
      judgment: bought >= row.limit
        ? { verdict: 'claimed', reason: `已领完（${row.limit}/${row.limit}）` }
        : over
          ? { verdict: 'ended', reason: '这一期的购买时间已经过了' }
          : CLAIMABLE,
    });
  }
  return entries.sort((a, b) => idOf(a.key) - idOf(b.key));
}

/** `ComponentStoreFund.getCurGainNodes`: a node is claimable by its free half, or by its paid half once bought. */
export interface FundClaim {
  type: number;
  phaseId: number;
  name: string;
  /** `GainFundRequestData.nodes`. */
  nodes: { id: number; freeBonus: boolean; bonus: boolean }[];
}

/** Every fund with something to gain, in the server's order; what `onBtnQuickGainClick` sends for each. */
export function fundClaims(tables: GameTables, data: DailyData): FundClaim[] {
  const claims: FundClaim[] = [];
  for (const fund of listOf(data.panels.DownCmdFundInfo?.funds)) {
    const type = num(fund.type, -1);
    const phaseId = num(fund.phaseId, -1);
    // `checkFundRedDot`: the 超维 fund stays dark while `StoreFundHero` is locked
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

/** `ComponentTreasureBox`: the 「免费」 button of a box is its ad draw, shown once `adsCdTime` has passed. */
function treasureEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const entries: DailyEntry[] = [];
  for (const boxType of Object.keys(tables.treasureAd).map(Number).sort((a, b) => a - b)) {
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
    // `refreshUIDisplay`: `Math.floor((adsCdTime - currentTime) / 1e3)` seconds until the button
    const leftSec = Math.floor((box.adsCdTime - data.now) / 1000);
    entries.push(leftSec > 0
      ? { ...base, judgment: { verdict: 'cooldown', reason: '免费次数冷却中' }, availableAt: box.adsCdTime }
      : { ...base, judgment: CLAIMABLE });
  }
  return entries;
}

/** `ComponentTreasureWheel.startLottery`: the spin is free while `freeTime` (the turn table's own count) is positive. */
function wheelEntry(tables: GameTables, data: DailyData): DailyEntry {
  const base = { key: 'wheel', group: 'wheel' as const, name: '转盘免费抽奖' };
  const lock = lockOf(tables, data.counts, SYSTEM_UNLOCK.Wheel);
  if (lock !== undefined) return { ...base, detail: '', judgment: lock };
  const info = data.panels.DownCmdTurnTableShow;
  if (info === undefined || typeof info.freeTime !== 'number') {
    return { ...base, detail: '', judgment: unknown('服务器没有下发转盘数据（DownCmdTurnTableShow）') };
  }
  // `NWheel.isLimitTime`: `buyTime` is what is left of the day's spins
  if (typeof info.buyTime === 'number' && info.buyTime >= 0 && info.buyTime <= 0) {
    return { ...base, detail: '', judgment: { verdict: 'claimed', reason: '今日抽奖次数已用完' } };
  }
  return info.freeTime > 0
    ? { ...base, detail: `免费 ${info.freeTime} 次`, judgment: CLAIMABLE }
    : { ...base, detail: '', judgment: { verdict: 'claimed', reason: '今日免费次数已用完' } };
}

/** `ComponentSEquipShop.onBtnFreeProductClick`: the one item that costs no 星辉, `buyLimit` per period. */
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

/** `PopupIdleBonus` / `PopupQuickIdleBonus`: the normal bonus after its cooldown, then the day's free quick spin. */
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

  // `refreshTime`: the 领取 button lights up `CoolDownTime` seconds after the last gain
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

  // `refreshQuickIdleBonus`: a quick spin is left while a free or an ad count is
  const freeTimes = idle(IDLE_VALUE.FreeCount) + privilege.idleFreeTimes;
  const quickDetail = `立即获得 ${idle(IDLE_VALUE.QuickBonusTime)} 分钟探索收益`;
  quick.detail = `${quickDetail} · 每日免费 ${freeTimes} 次`;
  quick.progress = num(info.quickFreeCnt);
  quick.max = freeTimes;
  quick.judgment = num(info.quickFreeCnt) < freeTimes
    ? CLAIMABLE
    : { verdict: 'claimed', reason: '今日免费次数已用完' };
  // `refreshGainType`: the ad button only replaces the free one once the free spins are used up
  quickAd.detail = `${quickDetail} · 每日 ${idle(IDLE_VALUE.AdCount)} 次`;
  quickAd.progress = num(info.quickAdCnt);
  quickAd.max = idle(IDLE_VALUE.AdCount);
  quickAd.judgment = num(info.quickFreeCnt) < freeTimes
    ? { verdict: 'incomplete', reason: '还有免费次数时客户端不显示广告按钮' }
    : num(info.quickAdCnt) >= idle(IDLE_VALUE.AdCount)
      ? { verdict: 'claimed', reason: '今日次数已用完' }
      : CLAIMABLE;
  return entries;
}

/** `PopupDecadeUniteSendDanmaku` and `DecadeUniteMgr.gainInviteReward`. */
function decadeEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const entries: DailyEntry[] = [
    { key: 'decadeDanmaku', group: 'decade', name: '十年集结 每日首发弹幕', detail: '发一条预设弹幕，当天首次得 10 钻石', judgment: unknown('服务器没有下发十年集结数据（DownCmdDecadeUniteInfo）') },
    { key: 'decadeInvite', group: 'decade', name: '十年集结 召集宝箱', detail: '', judgment: unknown('服务器没有下发十年集结数据（DownCmdDecadeUniteInfo）') },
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
  danmaku.judgment = info.firstSend === true
    ? (tables.decade.danmaku[0] === undefined ? unknown('配置里没有预设弹幕') : CLAIMABLE)
    : info.firstSend === false
      ? { verdict: 'claimed', reason: '今天的首发奖励已领' }
      : unknown('服务器没有说明今天是否已发过弹幕（firstSend）');
  // `gainInviteReward`: `inviteNum >= minInviteNum`, and once a day
  const serverInvite = isRecord(info.invite) ? info.invite : {};
  const invited = num(serverInvite.invitedNum);
  const min = tables.decade.minInviteNum;
  invite.detail = `已召集 ${invited}/${min} 人 · 每日可领 1 次`;
  invite.progress = Math.min(invited, min);
  invite.max = min;
  invite.judgment = serverInvite.inviteRewardState === 1
    ? { verdict: 'claimed', reason: '今日的召集奖励已领取' }
    : invited < min
      ? { verdict: 'incomplete', reason: `还差 ${min - invited} 人` }
      : CLAIMABLE;
  return entries;
}

/**
 * Every daily item of the account, in the order of the game's panels: `claimable` only when the
 * client would send the request too. Anything the console cannot read is `unknown`, and never sent.
 */
export function dailyEntries(tables: GameTables, data: DailyData): DailyEntry[] {
  const privilege = privilegeOf(tables, data.panels);
  return [
    ...storeFreeEntries(tables, data),
    ...storePeriodEntries(tables, data),
    fundEntry(tables, data),
    ...treasureEntries(tables, data),
    wheelEntry(tables, data),
    starShopEntry(tables, data),
    ...idleEntries(tables, data, privilege),
    ...decadeEntries(tables, data),
  ];
}

// ── claiming ─────────────────────────────────────────────────────────────────

/** A request the claim sent and what came back. */
export interface DailyClaimResult {
  cmd: string;
  input: Record<string, unknown>;
  response: GameResponse;
}

export type DailySend = (cmd: string, input: Record<string, unknown>) => Promise<GameResponse>;

/** The group of a key: everything before `:`, or the whole key. */
const groupOf = (key: string): string => (key.includes(':') ? key.slice(0, key.indexOf(':')) : key);
/** The id inside a key; `NaN` for a key without one. */
const idOf = (key: string): number => Number(key.slice(key.indexOf(':') + 1));

/**
 * The requests the client sends to claim `key`, in their order — for an entry the gate judged
 * `claimable`; the caller checks that first. The turn table is the one that asks first:
 * `startLottery` → `UpCmdTurnTableLastRefreshTime`, then `UpCmdTurnTableShow` again when the
 * table was refreshed since, then `UpCmdTurnTableBuy`.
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
  switch (groupOf(key)) {
    // `sendBuyStoreFreeRequestData(id, skipAD ? freeCnt : 1)`: without the privilege one is taken per
    // ad (the console sends that one directly); with it the whole rest of the day at once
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
    // `onBtnQuickGainClick`, for every fund that has something to gain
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
        sdTargetData: { type: shopItem.sortId, sd_id: shopItem.itemId, quality: shopItem.star, level: shopItem.level, num: 1 },
        adBuy: '1',
        specialTreasureId: 0,
        clientContext: { buyItemType: TREASURE_BUY.buyItemType, gainShowType: TREASURE_BUY.gainShowType },
      });
      break;
    }
    case 'wheel': {
      const shown = data.panels.DownCmdTurnTableShow;
      const last = bodyOf(await step('UpCmdTurnTableLastRefreshTime', {}));
      // `downCmdTurnTableLastRefreshTimeCallback`: the table was refreshed since → show it again
      if (num(last.refreshMillis) !== num(shown?.refreshMillis)) await step('UpCmdTurnTableShow', { isRefresh: false });
      await step('UpCmdTurnTableBuy', {});
      break;
    }
    // `sendBuySEquipProductRequest(freeData.productId)`
    case 'starShop':
      await step('UpCmdSEquipShopBuy', { shopItemId: num(freeStarProduct(tables, data.panels)?.server.id) });
      break;
    // `onBtnGainNormalRewardClick`, then `DownCmdGainIdleBonus` → `sendIdleBonusInfoRequest(false)`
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
    // a preset one, as `ItemDecadeUniteSendDanmaku.onBtnSendClick` sends the first of the list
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

/**
 * What the client does with those answers instead of asking again — `StoreMgr.refreshStoreFrees`,
 * `StoreFundPayData.refreshNodesState`, `TreasureHuntData.refreshData`, `NWheel.onLotterySuccess`,
 * `SEquipShopMgr.handleResponse`, `IdleBonusMgr.handleResponse`, … — so that the stored panels and
 * index say what the panels would show now. `panels` and `index` are changed in place.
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
      // `refreshStoreFrees(t.id, t.num)`: the answer's `num` is the day's total taken, not the step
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
      // `refreshFundItemData(type, phaseId, nodes)` for each request: each half is marked as it was asked for
      for (const { input } of results) {
        const fund = listOf(panels.DownCmdFundInfo?.funds)
          .find((entry) => num(entry.type, -1) === num(input.type, -1) && num(entry.phaseId, -1) === num(input.phaseId, -1));
        for (const node of listOf(fund?.nodes)) {
          const sent = listOf(input.nodes).find((claimed) => num(claimed.id, -1) === num(node.id, -2));
          if (sent === undefined) continue;
          if (flag(sent.freeBonus)) node.freeStatus = FUND_FREE.Claimed;
          if (flag(sent.bonus)) node.status = FUND_STATUS.Claimed;
        }
      }
      break;
    case 'treasureAd': {
      // `setOneTreasureHuntData(a)`: the answer is the box's new state
      const box = listOf(panels.DownCmdTreasureHunt?.explores)
        .find((entry) => num(entry.boxType, -2) === num(body.boxType, -1));
      for (const field of ['adsCdTime', 'dayLeftNum', 'mustLeftNum', 'sMustLeftNum', 'keyNum']) {
        if (box !== undefined && field in body) box[field] = body[field];
      }
      break;
    }
    case 'wheel': {
      // the table shown again on the way, then `onLotterySuccess`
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
    case 'starShop': {
      // `SEquipShopMgr.handleResponse`: `updateProductData(e.id, e.buyCount)` and the coin
      const free = freeStarProduct(tables, panels);
      const info = panels.DownCmdSEquipShopInfo;
      if (free === undefined || info === undefined) break;
      free.server.buyCount = num(body.buyCount, num(free.server.buyCount) + 1);
      if ('coin' in body) info.coin = body.coin;
      break;
    }
    case 'idle':
      // the last step is the `UpCmdIdleBonusInfo` the client sends after a gain
      if (last.cmd === 'UpCmdIdleBonusInfo') panels.DownCmdIdleBonusInfo = body;
      break;
    case 'idleQuick':
    case 'idleQuickAd': {
      // `IdleBonusMgr.handleResponse`: `totalQuickCount += 1`, and the count of the type sent
      const info = panels.DownCmdIdleBonusInfo;
      if (info === undefined) break;
      info.quickGainCnt = num(info.quickGainCnt) + 1;
      if (group === 'idleQuick') info.quickFreeCnt = num(info.quickFreeCnt) + 1;
      else info.quickAdCnt = num(info.quickAdCnt) + 1;
      break;
    }
    case 'decadeDanmaku':
      // `danmakuDiamondGained = !0` once the send was rewarded
      if (panels.DownCmdDecadeUniteInfo !== undefined) panels.DownCmdDecadeUniteInfo.firstSend = false;
      break;
    case 'decadeInvite': {
      // `DownCmdGainDecadeUniteInviteReward`: `inviteNum = t.invitedNum || 0`, `gainInviteRewardState = !0`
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
