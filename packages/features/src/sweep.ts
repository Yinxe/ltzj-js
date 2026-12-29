// 快速扫荡：普通/英雄模式关卡扫荡（`UpCmdSweep`）与 BOSS 模式扫荡（`UpCmdBossSweep`）。
// 规则与客户端一致：`StageUIMgr.sendSweepRequestData`、`PopupQuickSweep`、
// `UIStageBossDetail.onBtnSweepClick` / `PopupMultiBattle`。
//
// 普通/英雄关卡扫荡：消耗 1 张扫荡卡（`stageWipOutStr`，与战队 BOSS 扫荡同一张卡）
// 和该关卡的体力；要求三星通关、今日次数未用完、体力足够、背包未满，且
// `SystemUnlock.StageSweep`（通过关卡 24）开启；快速扫荡入口分别由
// `QuickSweepNormal`（通过关卡 64）与 `QuickSweepHero`（通过英雄难度关卡 8）开启。
//
// BOSS 模式扫荡：仅激活的特权卡提供「可以扫荡 BOSS 模式」时出现；要求大关进度
// （`bossModeUnlocks`）达到、已击败该 BOSS、自选奖励已选完、持有 BOSS 挑战券或
// 可购买次数、今日/本周剩余次数 > 0、金币 >= 每次消耗（`boss-info-data.prize`）、
// 背包未满；消耗金币、免费挑战券，不足时用钻石按 `bossPkCost1` 购买。

import { itemText, privilegeOf } from './daily.ts';
import type { GameTables } from './game-tables.ts';
import {
  parseStageState,
  subStageNum,
  SYSTEM_UNLOCK,
  systemLock,
  type LockReason,
  type StageCounts,
  type StageProgress,
} from './unlock.ts';

/** `BattleMode`：`UpCmdSweep.type` 的取值。 */
export const SWEEP_BATTLE_MODE = { Normal: 0, Hero: 3 } as const;
export type SweepMode = 'normal' | 'hero';
const MODE_BATTLE: Record<SweepMode, number> = { normal: SWEEP_BATTLE_MODE.Normal, hero: SWEEP_BATTLE_MODE.Hero };
/** `PlayerData.getBossTicketPrize` 在买票次数无效时的兜底价格。 */
const DEFAULT_BOSS_TICKET_PRICE = 50;
/** 扫荡卡每次消耗数量（客户端 `_sweepBagItem.num = 1`）。 */
export const SWEEP_CARD_NEED = 1;

export interface SweepActionCheck {
  available: boolean;
  reason?: string;
}

/** 普通/英雄模式的一个可扫荡关卡。 */
export interface SweepStageView {
  mode: SweepMode;
  /** `UpCmdSweep.type`：0 普通，3 英雄。 */
  battleMode: number;
  stageId: number;
  subStageId: number;
  /** `stageName`。 */
  name: string;
  /** `StageType`：0 普通，1 精英，2 BOSS。 */
  stageType: number;
  stars: number;
  todayTimes: number;
  /** 配置的每日上限（小于 0 表示不限）。 */
  limit: number;
  /** 今日剩余次数（已计入 VIP 次数加成）。 */
  remainTimes: number;
  energyCost: number;
  dropsText: string;
  sweep: SweepActionCheck;
}

/** 普通或英雄模式的扫荡列表。 */
export interface SweepModeView {
  /** 快速扫荡入口是否开启（`QuickSweepNormal` / `QuickSweepHero`）。 */
  unlocked: boolean;
  lockReason?: string;
  /** `StageSweep`（通过关卡 24）是否开启，两种模式共用。 */
  sweepUnlocked: boolean;
  sweepLockReason?: string;
  stages: SweepStageView[];
  /** 满足全部客户端条件的关卡数量。 */
  sweepable: number;
}

/** BOSS 模式的一个难度。 */
export interface BossSweepStageView {
  /** 大关 id（`DownCmdBossPkData.nums[].id`，也是 `UpCmdBossSweep.id`）。 */
  stageId: number;
  /** 难度 subId（`DownCmdBossPkData.nums[].subId`，也是 `UpCmdBossSweep.subId`）。 */
  subId: number;
  bossId: number;
  /** 大关名：战机/装甲/副武器/僚机。 */
  stageName: string;
  /** 难度名：简单/普通/困难/极难/噩梦。 */
  difficulty: string;
  name: string;
  /** 每次扫荡消耗的金币（`boss-info-data.prize`）。 */
  prize: number;
  dropsText: string;
  /** 次数按周刷新的难度（`bossModeWeeklySubStages`）。 */
  weekly: boolean;
  passed: boolean;
  /** 关卡进度达到 `unlockLevel`。 */
  unlocked: boolean;
  unlockLevel: number;
  lockReason?: string;
  leftTimes: number;
  /** 一次最多可以扫荡的次数（周刷新难度固定 1）。 */
  maxCount: number;
  /** 自选奖励槽位有未选择的项。 */
  optionPrizeBlocked: boolean;
  /** 以 1 次扫荡校验的全部客户端条件。 */
  sweep: SweepActionCheck;
}

/** BOSS 模式扫荡。 */
export interface BossSweepView {
  /** `SystemUnlock.StageBoss`（通过关卡 32）。 */
  unlocked: boolean;
  lockReason?: string;
  /** 激活的特权卡提供 `PrivilegeType.BossSweep`。 */
  privilege: boolean;
  privilegeReason?: string;
  /** 剩余免费 BOSS 挑战券（`DownCmdBossPkData.dailyNum`）。 */
  ticketCount: number;
  /** 今日剩余可用钻石购买的次数（`dailyBuyNum`）。 */
  ticketBuyCount: number;
  /** `bossPkCost1` 的钻石价格表。 */
  ticketBuyPrices: number[];
  /** 下一张挑战券的钻石价格（`getBossTicketPrize`）。 */
  ticketNextPrice: number;
  stages: BossSweepStageView[];
}

/** 活动关卡（Period）的一个难度。 */
export interface PeriodSweepStageView {
  stageId: number;
  subId: number;
  stageName: string;
  difficulty: string;
  name: string;
  /** 每次扫荡消耗的体力（`stage-info-data.energyCost`）。 */
  energyCost: number;
  dropsText: string;
  /** `DownCmdPeriodPkData.nums[].isOpen`：今日是否开放。 */
  open: boolean;
  passed: boolean;
  unlocked: boolean;
  unlockLevel: number;
  lockReason?: string;
  leftTimes: number;
  /** 一次最多可以扫荡的次数（受剩余次数与体力限制）。 */
  maxCount: number;
  sweep: SweepActionCheck;
}

/** 活动关卡（Period）扫荡。 */
export interface PeriodSweepView {
  /** `SystemUnlock.StagePeriod`（通过关卡 16）。 */
  unlocked: boolean;
  lockReason?: string;
  /** 激活的特权卡提供 `PrivilegeType.ActivitySweep`。 */
  privilege: boolean;
  privilegeReason?: string;
  stages: PeriodSweepStageView[];
}

/** 账号的扫荡模块视图。 */
export interface AccountSweep {
  /** 扫荡卡（`stageWipOutStr`，`14,1,100,0`）。 */
  card: { count: number; need: number; itemId?: number };
  energy: number;
  coin: number;
  diamond: number;
  bagFull: boolean;
  normal: SweepModeView;
  hero: SweepModeView;
  boss: BossSweepView;
  period: PeriodSweepView;
  serverNow: number;
  snapshotAt?: number;
}

/** 一次 BOSS 扫荡的消耗。 */
export interface BossSweepCost {
  coin: number;
  ticketsUsed: number;
  buyUsed: number;
  diamond: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function maybeNum(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function lockTip(lock: LockReason, fallback: string): string {
  return lock.tip !== '' ? lock.tip : fallback;
}

/** `DownCmdBattleArray.battleArrayPo` 里 `"#stage,sub-value#..."` 格式的解析。 */
function parseIntPairs(raw: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (typeof raw !== 'string') return map;
  for (const chunk of raw.split('#')) {
    if (chunk === '') continue;
    const dash = chunk.lastIndexOf('-');
    if (dash <= 0) continue;
    const keyPart = chunk.slice(0, dash);
    const value = Number.parseInt(chunk.slice(dash + 1), 10);
    const comma = keyPart.indexOf(',');
    if (comma <= 0 || !Number.isFinite(value)) continue;
    const stageId = Number.parseInt(keyPart.slice(0, comma), 10);
    const subStageId = Number.parseInt(keyPart.slice(comma + 1), 10);
    if (!Number.isFinite(stageId) || !Number.isFinite(subStageId)) continue;
    map.set(`${stageId}:${subStageId}`, value);
  }
  return map;
}

function serializeIntPairs(map: Map<string, number>): string {
  let out = '';
  for (const [key, value] of map) out += `#${key.replace(':', ',')}-${value}`;
  return out;
}

interface PanelStageState {
  progress?: StageProgress;
  unlockId?: number;
  stars: Map<string, number>;
  times: Map<string, number>;
}

/** 普通模式的关卡数据来自 `DownCmdBattleArray.battleArrayPo`。 */
function normalPanelState(panel: unknown): PanelStageState {
  const po = recordOf(recordOf(panel).battleArrayPo);
  const stage = maybeNum(po.battle_array);
  const subStage = maybeNum(po.b_location);
  const unlockId = maybeNum(po.unlockId);
  return {
    ...(stage !== undefined && subStage !== undefined
      ? { progress: { stage: Math.max(0, stage), subStage: Math.max(0, subStage) } }
      : {}),
    ...(unlockId === undefined ? {} : { unlockId }),
    stars: parseIntPairs(po.stars),
    times: parseIntPairs(po.nums),
  };
}

/** 英雄模式的关卡数据来自 `DownCmdHeroPkData`。 */
function heroPanelState(panel: unknown): PanelStageState {
  const root = recordOf(panel);
  const stage = maybeNum(root.stage);
  const subStage = maybeNum(root.subStage);
  const unlockId = maybeNum(root.unlock);
  const stars = new Map<string, number>();
  for (const raw of listOf(root.stars)) {
    const row = recordOf(raw);
    const stageId = num(row.stageId, -1);
    const subStageId = num(row.subStageId, -1);
    if (stageId >= 0 && subStageId >= 0) stars.set(`${stageId}:${subStageId}`, num(row.star, 0));
  }
  const times = new Map<string, number>();
  for (const raw of listOf(root.nums)) {
    const row = recordOf(raw);
    const stageId = num(row.stageId, -1);
    const subStageId = num(row.subStageId, -1);
    if (stageId >= 0 && subStageId >= 0) times.set(`${stageId}:${subStageId}`, num(row.dailyNum, 0));
  }
  return {
    ...(stage !== undefined && subStage !== undefined
      ? { progress: { stage: Math.max(0, stage), subStage: Math.max(0, subStage) } }
      : {}),
    ...(unlockId === undefined ? {} : { unlockId }),
    stars,
    times,
  };
}

interface BossPanelState {
  dailyNum: number;
  dailyBuyNum: number;
  remains: Map<string, number>;
  finished: Set<string>;
  optionInfos: unknown[];
}

/** BOSS 模式的进度来自 `DownCmdBossPkData`，自选奖励来自 `DownCmdBattleOptionPrizeInfo`。 */
function bossPanelState(panel: unknown, optionPanel: unknown): BossPanelState {
  const root = recordOf(panel);
  const remains = new Map<string, number>();
  for (const raw of listOf(root.nums)) {
    const row = recordOf(raw);
    const id = num(row.id, -1);
    const subId = num(row.subId, -1);
    if (id >= 0 && subId >= 0) remains.set(`${id}:${subId}`, Math.max(0, num(row.remains, 0)));
  }
  const finished = new Set<string>();
  for (const raw of listOf(root.finished)) {
    const row = recordOf(raw);
    const id = num(row.id, -1);
    const subId = num(row.subId, -1);
    if (id >= 0 && subId >= 0) finished.add(`${id}:${subId}`);
  }
  return {
    dailyNum: Math.max(0, num(root.dailyNum, 0)),
    dailyBuyNum: Math.max(0, num(root.dailyBuyNum, 0)),
    remains,
    finished,
    optionInfos: listOf(recordOf(optionPanel).infos),
  };
}

/** 背包里的扫荡卡（`stageWipOutStr` "14,1,100,0"）。`item.id` 即 `indexInBag`。 */
function sweepCardOf(tables: GameTables, root: Record<string, unknown>): { count: number; itemId?: number } {
  const card = tables.guild.sweepCard;
  if (card === null) return { count: 0 };
  for (const raw of listOf(root.items)) {
    const item = recordOf(raw);
    if (num(item.type, -1) !== card.sortId) continue;
    if (num(item.sd_id, -1) !== card.itemId) continue;
    if (num(item.quality, -1) !== card.star) continue;
    if (num(item.level, -1) !== card.level) continue;
    const count = num(item.count, num(item.num, 0));
    if (count <= 0) continue;
    const id = num(item.id, 0);
    return { count, ...(id > 0 ? { itemId: id } : {}) };
  }
  return { count: 0 };
}

/** BOSS 自选奖励是否还没选完（`BattleOptionPrizeClientData.firstUnselectedPrizeIndex !== -1`）。 */
function optionPrizeBlocked(tables: GameTables, stageId: number, subId: number, infos: unknown[]): boolean {
  const row = tables.optionPrize.find(
    (entry) => entry.mode === 2 && entry.stageId === stageId && entry.subStageId === subId,
  );
  if (row === undefined) return false;
  const info = infos
    .map(recordOf)
    .find(
      (entry) => num(entry.mode, -1) === 2 && num(entry.stageId, -1) === stageId && num(entry.subStageId, -1) === subId,
    );
  const selected = new Map<number, number>();
  for (const raw of info === undefined ? [] : listOf(info.optionPrizes)) {
    const entry = recordOf(raw);
    const prizeIndex = num(entry.prizeIndex, -1);
    if (prizeIndex >= 0) selected.set(prizeIndex, num(entry.optionIndex, -1));
  }
  for (const slot of row.slots) {
    const optionIndex = selected.get(slot);
    if (optionIndex === undefined || optionIndex < 0 || optionIndex >= row.optionCount) return true;
  }
  return false;
}

function parsePriceList(raw: unknown): number[] {
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isFinite(value));
}

/** `PlayerData.getBossTicketPrize`：下一张挑战券的钻石价格。 */
function bossTicketNextPrice(prices: number[], buyNum: number): number {
  if (buyNum > 0 && buyNum <= prices.length) return prices[prices.length - buyNum] ?? DEFAULT_BOSS_TICKET_PRICE;
  return DEFAULT_BOSS_TICKET_PRICE;
}

/** `PlayerData.getBossTicketPrizes(count)`：购买 `count` 张挑战券的钻石总价。 */
function bossTicketTotal(count: number, prices: number[], buyNum: number): number {
  if (count <= 0) return 0;
  if (buyNum <= 0 || buyNum > prices.length) return 0;
  const start = prices.length - buyNum;
  let total = 0;
  const size = Math.min(count, prices.length);
  for (let offset = 0; offset < size; offset++) total += prices[start + offset] ?? 0;
  return total;
}

interface ModeEnv {
  energy: number;
  packUsed: number;
  packCapability: number;
  cardCount: number;
  cardItemId?: number;
  counts: StageCounts;
  stageSweepLock: LockReason;
  vipLevel: number;
}

interface PeriodPanelState {
  open: Map<number, boolean>;
  remains: Map<number, number>;
  finished: Set<string>;
}

/** 活动关卡进度来自 `DownCmdPeriodPkData`：`nums`（次数/是否开放）与 `finished`（已通关）。 */
function periodPanelState(panel: unknown): PeriodPanelState {
  const root = recordOf(panel);
  const open = new Map<number, boolean>();
  const remains = new Map<number, number>();
  for (const raw of listOf(root.nums)) {
    const row = recordOf(raw);
    const id = num(row.id, -1);
    if (id < 0) continue;
    open.set(id, row.isOpen === true || row.isOpen === 1 || row.isOpen === '1');
    remains.set(id, Math.max(0, num(row.remains, 0)));
  }
  const finished = new Set<string>();
  for (const raw of listOf(root.finished)) {
    const row = recordOf(raw);
    const id = num(row.id, -1);
    const subId = num(row.subId, -1);
    if (id >= 0 && subId >= 0) finished.add(`${id}:${subId}`);
  }
  return { open, remains, finished };
}

function stageCompare(left: SweepStageView, right: SweepStageView): number {
  const leftLeft = left.remainTimes > 0 ? 1 : 0;
  const rightLeft = right.remainTimes > 0 ? 1 : 0;
  if (leftLeft !== rightLeft) return rightLeft - leftLeft;
  const leftStar = left.stars >= 3 ? 1 : 0;
  const rightStar = right.stars >= 3 ? 1 : 0;
  if (leftStar !== rightStar) return rightStar - leftStar;
  if (left.stageId !== right.stageId) return right.stageId - left.stageId;
  return right.subStageId - left.subStageId;
}

function modeView(
  tables: GameTables,
  mode: SweepMode,
  panel: PanelStageState | undefined,
  progress: StageProgress,
  env: ModeEnv,
): SweepModeView {
  const config = mode === 'normal' ? tables.stages.normal : tables.stages.hero;
  const quickLock = systemLock(
    tables,
    mode === 'normal' ? SYSTEM_UNLOCK.QuickSweepNormal : SYSTEM_UNLOCK.QuickSweepHero,
    env.counts,
  );
  const unlocked = !quickLock.locked;
  const lockReason = quickLock.locked ? lockTip(quickLock, '快速扫荡尚未开启') : undefined;
  const quickReason = lockReason ?? '快速扫荡尚未开启';
  const stageLocked = env.stageSweepLock.locked;
  const stageLockReason = stageLocked ? lockTip(env.stageSweepLock, '扫荡功能尚未开启') : undefined;
  const vipRow = tables.vip.timesAdd[String(env.vipLevel)];
  const packFull = env.packCapability > 0 && env.packUsed >= env.packCapability;
  const stages: SweepStageView[] = [];
  for (const stageId of config.ids) {
    for (const row of config.info[String(stageId)] ?? []) {
      const accessible =
        (stageId < progress.stage || (stageId === progress.stage && row.subId <= progress.subStage)) &&
        (panel === undefined || panel.unlockId === undefined || stageId <= panel.unlockId);
      if (!accessible) continue;
      const key = `${stageId}:${row.subId}`;
      const stars = panel?.stars.get(key) ?? 0;
      const todayTimes = panel?.times.get(key) ?? 0;
      const vipAdd =
        mode === 'normal'
          ? row.type === 1
            ? (vipRow?.storyHard ?? 0)
            : row.type === 2
              ? (vipRow?.storyBoss ?? 0)
              : 0
          : row.type === 2
            ? (vipRow?.heroBoss ?? 0)
            : 0;
      const limit = row.limit < 0 ? 9999 : row.limit;
      const remainTimes = Math.max(0, limit + vipAdd - todayTimes);
      const energyCost = row.energy;
      let reason: string | undefined;
      if (stageLocked) reason = stageLockReason;
      else if (!unlocked) reason = quickReason;
      else if (stars < 3) reason = '三星通关后才能扫荡';
      else if (env.cardCount < SWEEP_CARD_NEED || env.cardItemId === undefined) reason = '扫荡卡不足';
      else if (packFull) reason = '背包已满';
      else if (remainTimes <= 0) reason = '今日挑战次数已用完';
      else if (env.energy < energyCost) reason = `体力不足（需要 ${energyCost}）`;
      stages.push({
        mode,
        battleMode: MODE_BATTLE[mode],
        stageId,
        subStageId: row.subId,
        name: row.name !== '' ? row.name : `关卡 ${stageId + 1}-${row.subId + 1}`,
        stageType: row.type,
        stars,
        todayTimes,
        limit: row.limit,
        remainTimes,
        energyCost,
        dropsText: row.drops.map(itemText).join(' · '),
        sweep: reason === undefined ? { available: true } : { available: false, reason },
      });
    }
  }
  stages.sort(stageCompare);
  return {
    unlocked,
    ...(lockReason === undefined ? {} : { lockReason }),
    sweepUnlocked: !stageLocked,
    ...(stageLockReason === undefined ? {} : { sweepLockReason: stageLockReason }),
    stages,
    sweepable: stages.filter((stage) => stage.sweep.available).length,
  };
}

function bossView(
  tables: GameTables,
  index: Record<string, unknown>,
  panels: Record<string, unknown>,
  counts: StageCounts,
  coin: number,
  bagFull: boolean,
): BossSweepView {
  const lock = systemLock(tables, SYSTEM_UNLOCK.StageBoss, counts);
  const unlocked = !lock.locked;
  const lockReason = lock.locked ? lockTip(lock, 'BOSS 模式尚未开启') : undefined;
  const privilegePanel = isRecord(panels.DownCmdPrivilegeCardInfo) ? panels.DownCmdPrivilegeCardInfo : {};
  const privilege = privilegeOf(tables, { DownCmdPrivilegeCardInfo: privilegePanel }).bossSweep;
  const privilegeReason = privilege ? undefined : '需要特权卡（可以扫荡 BOSS 模式）';
  const panel = bossPanelState(panels.DownCmdBossPkData, panels.DownCmdBattleOptionPrizeInfo);
  const prices = parsePriceList(index.bossPkCost1);
  const ticketCount = panel.dailyNum;
  const ticketBuyCount = panel.dailyBuyNum;
  const stages: BossSweepStageView[] = [];
  for (const stage of tables.boss.stages) {
    for (const sub of stage.subs) {
      const key = `${stage.id}:${sub.subId}`;
      const unlockLevel = stage.unlocks[sub.subId] ?? 999;
      const unlockedHere = counts.normal - 1 >= unlockLevel;
      const passed = panel.finished.has(key);
      const leftTimes = panel.remains.get(key) ?? sub.limit;
      const weekly = tables.boss.weeklySubStages.includes(sub.subId);
      const maxCount = Math.min(leftTimes, ticketCount + ticketBuyCount, weekly ? 1 : Number.MAX_SAFE_INTEGER);
      const optionBlocked = optionPrizeBlocked(tables, stage.id, sub.subId, panel.optionInfos);
      const stageLockReason = unlockedHere ? undefined : `完成闯关模式${unlockLevel}关后开启`;
      let reason: string | undefined;
      if (!unlocked) reason = lockReason;
      else if (!privilege) reason = privilegeReason;
      else if (!unlockedHere) reason = stageLockReason;
      else if (optionBlocked) reason = '请先选择该 BOSS 关卡的自选奖励';
      else if (!passed) reason = '通关后才能扫荡';
      else if (ticketCount + ticketBuyCount <= 0) reason = 'BOSS 挑战券已用尽';
      else if (leftTimes <= 0) reason = weekly ? '本周挑战次数已用完' : '今日挑战次数已用完';
      else if (coin < sub.prize) reason = `金币不足（需要 ${sub.prize}）`;
      else if (bagFull) reason = '背包已满';
      stages.push({
        stageId: stage.id,
        subId: sub.subId,
        bossId: sub.bossId,
        stageName: stage.name,
        difficulty: sub.name,
        name: `${stage.name} · ${sub.name}`,
        prize: sub.prize,
        dropsText: sub.drops.map(itemText).join(' · '),
        weekly,
        passed,
        unlocked: unlockedHere,
        unlockLevel,
        ...(stageLockReason === undefined ? {} : { lockReason: stageLockReason }),
        leftTimes,
        maxCount: Number.isSafeInteger(maxCount) ? Math.max(0, maxCount) : 0,
        optionPrizeBlocked: optionBlocked,
        sweep: reason === undefined ? { available: true } : { available: false, reason },
      });
    }
  }
  return {
    unlocked,
    ...(lockReason === undefined ? {} : { lockReason }),
    privilege,
    ...(privilegeReason === undefined ? {} : { privilegeReason }),
    ticketCount,
    ticketBuyCount,
    ticketBuyPrices: prices,
    ticketNextPrice: bossTicketNextPrice(prices, ticketBuyCount),
    stages,
  };
}

function periodView(
  tables: GameTables,
  panels: Record<string, unknown>,
  counts: StageCounts,
  energy: number,
  bagFull: boolean,
): PeriodSweepView {
  const lock = systemLock(tables, SYSTEM_UNLOCK.StagePeriod, counts);
  const unlocked = !lock.locked;
  const lockReason = lock.locked ? lockTip(lock, '活动关卡尚未开启') : undefined;
  const privilegePanel = isRecord(panels.DownCmdPrivilegeCardInfo) ? panels.DownCmdPrivilegeCardInfo : {};
  const privilege = privilegeOf(tables, { DownCmdPrivilegeCardInfo: privilegePanel }).activitySweep;
  const privilegeReason = privilege ? undefined : '需要特权卡（可以扫荡活动模式）';
  const panel = periodPanelState(panels.DownCmdPeriodPkData);
  const stages: PeriodSweepStageView[] = [];
  for (const stage of tables.period.stages) {
    for (const sub of stage.subs) {
      const key = `${stage.id}:${sub.subId}`;
      const unlockLevel = stage.unlocks[sub.subId] ?? 999;
      const unlockedHere = counts.normal - 1 >= unlockLevel;
      const open = panel.open.get(stage.id) ?? false;
      const passed = panel.finished.has(key);
      const leftTimes = panel.remains.get(stage.id) ?? 0;
      const energyCost = sub.energy;
      // UI 允许一次扫荡到剩余次数；这里按剩余次数和体力封顶，避免选择客户端确认前会拒绝的次数
      const maxCount = Math.max(0, Math.min(leftTimes, energyCost > 0 ? Math.floor(energy / energyCost) : leftTimes));
      const stageLockReason = unlockedHere ? undefined : `完成闯关模式${unlockLevel}关后开启`;
      let reason: string | undefined;
      if (!unlocked) reason = lockReason;
      else if (!privilege) reason = privilegeReason;
      else if (!open) reason = '活动关卡今日未开放';
      else if (!unlockedHere) reason = stageLockReason;
      else if (!passed) reason = '通关后才能扫荡';
      else if (leftTimes <= 0) reason = '今日挑战次数已用完';
      else if (energy < energyCost) reason = `体力不足（需要 ${energyCost}）`;
      else if (bagFull && stage.id !== 2) reason = '背包已满';
      stages.push({
        stageId: stage.id,
        subId: sub.subId,
        stageName: stage.name,
        difficulty: sub.name,
        name: `${stage.name} · ${sub.name}`,
        energyCost,
        dropsText: sub.drops.map(itemText).join(' · '),
        open,
        passed,
        unlocked: unlockedHere,
        unlockLevel,
        ...(stageLockReason === undefined ? {} : { lockReason: stageLockReason }),
        leftTimes,
        maxCount: maxCount >= 1 ? maxCount : 0,
        sweep: reason === undefined ? { available: true } : { available: false, reason },
      });
    }
  }
  return {
    unlocked,
    ...(lockReason === undefined ? {} : { lockReason }),
    privilege,
    ...(privilegeReason === undefined ? {} : { privilegeReason }),
    stages,
  };
}

/** 一个账号快照的扫荡模块视图。 */
export function sweepView(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
  now: number,
): AccountSweep {
  const root = recordOf(index);
  const po = recordOf(root.playerPo);
  const normalPanel = panels.DownCmdBattleArray === undefined ? undefined : normalPanelState(panels.DownCmdBattleArray);
  const heroPanel = panels.DownCmdHeroPkData === undefined ? undefined : heroPanelState(panels.DownCmdHeroPkData);
  const stageProgress = parseStageState(po.stageState);
  const normalProgress = normalPanel?.progress ?? stageProgress;
  const heroProgress = heroPanel?.progress ?? { stage: 0, subStage: 0 };
  const counts: StageCounts = {
    normal: subStageNum(tables.stages.normal, normalProgress),
    hero: subStageNum(tables.stages.hero, heroProgress),
  };
  const stageSweepLock = systemLock(tables, SYSTEM_UNLOCK.StageSweep, counts);
  const card = sweepCardOf(tables, root);
  const energy = num(po.energy, 0);
  const coin = num(po.m1, 0);
  const diamond = num(po.m2, 0);
  const packUsed = num(po.pack_used, 0);
  const packCapability = num(po.pack_capability, 0);
  const bagFull = packCapability > 0 && packUsed >= packCapability;
  const env: ModeEnv = {
    energy,
    packUsed,
    packCapability,
    cardCount: card.count,
    ...(card.itemId === undefined ? {} : { cardItemId: card.itemId }),
    counts,
    stageSweepLock,
    vipLevel: num(po.vipLevel, 0),
  };
  return {
    card: {
      count: card.count,
      need: SWEEP_CARD_NEED,
      ...(card.itemId === undefined ? {} : { itemId: card.itemId }),
    },
    energy,
    coin,
    diamond,
    bagFull,
    normal: modeView(tables, 'normal', normalPanel, normalProgress, env),
    hero: modeView(tables, 'hero', heroPanel, heroProgress, env),
    boss: bossView(tables, root, panels, counts, coin, bagFull),
    period: periodView(tables, panels, counts, energy, bagFull),
    serverNow: now,
  };
}

/** 一次 BOSS 扫荡的消耗：金币、免费券、购买券数量与钻石总价。 */
export function bossSweepCost(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
  stageId: number,
  subId: number,
  count: number,
): BossSweepCost {
  const root = recordOf(index);
  const stage = tables.boss.stages.find((entry) => entry.id === stageId);
  const sub = stage?.subs.find((entry) => entry.subId === subId);
  const panel = bossPanelState(panels.DownCmdBossPkData, panels.DownCmdBattleOptionPrizeInfo);
  const prices = parsePriceList(root.bossPkCost1);
  const ticketsUsed = Math.min(count, panel.dailyNum);
  const buyUsed = Math.max(0, count - ticketsUsed);
  return {
    coin: (sub?.prize ?? 0) * count,
    ticketsUsed,
    buyUsed,
    diamond: bossTicketTotal(buyUsed, prices, panel.dailyBuyNum),
  };
}

/** 从背包扣除 `count` 张扫荡卡（`applyGuildBossSweep` 同款逻辑）。 */
function deductSweepCard(tables: GameTables, root: Record<string, unknown>, count: number): void {
  const card = tables.guild.sweepCard;
  if (card === null || !Array.isArray(root.items)) return;
  const items = root.items;
  const position = items.findIndex((raw) => {
    const item = recordOf(raw);
    return (
      num(item.type, -1) === card.sortId &&
      num(item.sd_id, -1) === card.itemId &&
      num(item.quality, -1) === card.star &&
      num(item.level, -1) === card.level &&
      num(item.count, num(item.num, 0)) > 0
    );
  });
  if (position < 0) return;
  const item = recordOf(items[position]);
  const left = Math.max(0, num(item.count, num(item.num, 0)) - count);
  if (left <= 0) items.splice(position, 1);
  else item.count = left;
}

/**
 * 将一次普通/英雄关卡扫荡应用到快照：今日次数 +1（客户端 `DownCmdSweep` 的
 * `setTodayTimes`），并像客户端的资源扣除一样扣掉体力与 1 张扫荡卡。
 */
export function applyStageSweep(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
  mode: SweepMode,
  stageId: number,
  subStageId: number,
): void {
  const row = tables.stages[mode].info[String(stageId)]?.find((entry) => entry.subId === subStageId);
  const energyCost = row?.energy ?? 0;
  const root = isRecord(index) ? index : undefined;
  if (root !== undefined) {
    const po = isRecord(root.playerPo) ? root.playerPo : undefined;
    if (po !== undefined) po.energy = Math.max(0, num(po.energy) - energyCost);
    deductSweepCard(tables, root, SWEEP_CARD_NEED);
  }
  if (mode === 'normal') {
    const panel = isRecord(panels.DownCmdBattleArray) ? panels.DownCmdBattleArray : {};
    const po = isRecord(panel.battleArrayPo) ? panel.battleArrayPo : {};
    const times = parseIntPairs(po.nums);
    const key = `${stageId}:${subStageId}`;
    times.set(key, (times.get(key) ?? 0) + 1);
    po.nums = serializeIntPairs(times);
    panel.battleArrayPo = po;
    panels.DownCmdBattleArray = panel;
  } else {
    const panel = isRecord(panels.DownCmdHeroPkData) ? panels.DownCmdHeroPkData : {};
    const nums = listOf(panel.nums).slice();
    const existing = nums
      .map(recordOf)
      .find((entry) => num(entry.stageId, -1) === stageId && num(entry.subStageId, -1) === subStageId);
    if (existing !== undefined) existing.dailyNum = num(existing.dailyNum) + 1;
    else nums.push({ stageId, subStageId, dailyNum: 1 });
    panel.nums = nums;
    panels.DownCmdHeroPkData = panel;
  }
}

/**
 * 将一次 BOSS 扫荡应用到快照：剩余次数减去 count、扣除使用的挑战券/购买次数，
 * 并扣掉金币与钻石（客户端 `DownCmdBossSweep` 的 `setBossLeftTime` 与资源扣除）。
 */
export function applyBossSweep(
  index: unknown,
  panels: Record<string, unknown>,
  stageId: number,
  subId: number,
  count: number,
  cost: BossSweepCost,
): void {
  const root = isRecord(index) ? index : undefined;
  if (root !== undefined) {
    const po = isRecord(root.playerPo) ? root.playerPo : undefined;
    if (po !== undefined) {
      po.m1 = Math.max(0, num(po.m1) - cost.coin);
      po.m2 = Math.max(0, num(po.m2) - cost.diamond);
    }
  }
  const panel = isRecord(panels.DownCmdBossPkData) ? panels.DownCmdBossPkData : {};
  const nums = listOf(panel.nums).slice();
  const entry = nums.map(recordOf).find((row) => num(row.id, -1) === stageId && num(row.subId, -1) === subId);
  if (entry !== undefined) entry.remains = Math.max(0, num(entry.remains) - count);
  panel.nums = nums;
  if (cost.ticketsUsed > 0) panel.dailyNum = Math.max(0, num(panel.dailyNum) - cost.ticketsUsed);
  if (cost.buyUsed > 0) panel.dailyBuyNum = Math.max(0, num(panel.dailyBuyNum) - cost.buyUsed);
  panels.DownCmdBossPkData = panel;
}

/** 一次活动关卡扫荡的体力消耗（`energyCost × count`）。 */
export function periodSweepCost(tables: GameTables, stageId: number, subId: number, count: number): { energy: number } {
  const stage = tables.period.stages.find((entry) => entry.id === stageId);
  const sub = stage?.subs.find((entry) => entry.subId === subId);
  return { energy: (sub?.energy ?? 0) * count };
}

/**
 * 将一次活动关卡扫荡（`UpCmdPeriodSweep`）应用到快照：体力按 `energyCost × count`
 * 扣除，`DownCmdPeriodPkData.nums[id].remains` 减去 count；今日开放状态和通关记录不变。
 */
export function applyPeriodSweep(
  index: unknown,
  panels: Record<string, unknown>,
  stageId: number,
  count: number,
  cost: { energy: number },
): void {
  const root = isRecord(index) ? index : undefined;
  if (root !== undefined) {
    const po = isRecord(root.playerPo) ? root.playerPo : undefined;
    if (po !== undefined) po.energy = Math.max(0, num(po.energy) - cost.energy);
  }
  const panel = isRecord(panels.DownCmdPeriodPkData) ? panels.DownCmdPeriodPkData : {};
  const nums = listOf(panel.nums).slice();
  const entry = nums.map(recordOf).find((row) => num(row.id, -1) === stageId);
  if (entry !== undefined) entry.remains = Math.max(0, num(entry.remains) - count);
  panel.nums = nums;
  panels.DownCmdPeriodPkData = panel;
}
