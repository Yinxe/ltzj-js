// 逐星长阶（单人塔）：逐星信标的持有上限、每日逐星信标领取状态，以及消耗一个逐星信标
// 兑换一次逐星补给（客户端 `PopupSoloTowerSweep` / `UpCmdSoloTowerSweep { num }`）的规则。
// 等级和当前进度来自登录管线捕获的 `DownCmdSoloTowerInfo`（maxStageLevel / drawnStageLevel），
// 其余数据来自 `DownCmdIndex` 与提取的 `soloTower` 配置表。

import { itemText } from './daily.ts';
import type { GameTables, ItemRef } from './game-tables.ts';
import { bagItemCount, judgeActionAward, type ClaimJudgement } from './rewards.ts';
import { parseStageState, type StageCounts, SYSTEM_UNLOCK, stageCounts, systemLock } from './unlock.ts';

/** 逐星信标对应的行动奖励 id（`ActionAwardIdType.SoloTowerDailyTicket`）。 */
export const SOLO_TOWER_DAILY_BEACON_ID = 7;
/** 客户端逐星补给弹窗一次最多兑换的次数（`PopupSoloTowerSweep.onClickFiveSweep`）。 */
export const SOLO_TOWER_SWEEP_MAX_TIMES = 5;

export interface AccountSoloTowerSupply {
  available: boolean;
  reason?: string;
  /** 客户端弹窗「领 N 次」的 N：`min(5, 持有信标数)`。 */
  maxTimes: number;
}

export interface AccountSoloTower {
  /** 逐星长阶入口已解锁（`SystemUnlock.SoloTower`，通过关卡 112）。 */
  unlocked: boolean;
  lockReason?: string;
  /** 已捕获 `DownCmdSoloTowerInfo`（登录管线会发送 `UpCmdSoloTowerInfo`）。 */
  loaded: boolean;
  /** `maxStageLevel`：`SoloTowerModelData.currentLevel`。 */
  currentLevel: number;
  drawnStageLevel: number;
  levelCount: number;
  /** `SoloTowerModelData.isLastLevel`：已经到最后一阶，主界面显示敬请期待。 */
  isLastLevel: boolean;
  /** `SoloTowerModelData.isSweepUnlock`：`currentLevel >= sweepUnLockLevel`。 */
  sweepUnlocked: boolean;
  sweepLockLevel: number;
  sweepLockReason?: string;
  ticketCount: number;
  ticketLimit: number;
  /** 信标已达到或超过持有上限（页面提示先兑换逐星补给）。 */
  ticketFull: boolean;
  /** 当前阶的逐星补给奖励（来自 `soloTowerData[currentLevel].sweepReward`）。 */
  sweepRewardItems: ItemRef[];
  sweepRewardText: string;
  /** 每日逐星信标（行动奖励 7）的状态；`status` 为 -1 表示服务器没有返回。 */
  dailyBeacon: {
    status: number;
    judgment: ClaimJudgement;
  };
  supply: AccountSoloTowerSupply;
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

function rewardsText(items: readonly ItemRef[]): string {
  return items.map(itemText).join(' · ');
}

/**
 * 一个账号快照的逐星长阶视图：当前阶数、逐星信标持有量、每日逐星信标判定，以及
 * 逐星补给能否兑换（是否解锁、是否在最后一阶、信标是否足够）和本次奖励。
 */
export function soloTowerView(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
  now: number,
): AccountSoloTower {
  const root = recordOf(index);
  const counts: StageCounts = stageCounts(tables, parseStageState(recordOf(root.playerPo).stageState));
  const lock = systemLock(tables, SYSTEM_UNLOCK.SoloTower, counts);
  const unlocked = !lock.locked;
  const lockReason = lock.locked ? lock.tip : undefined;

  const panel = recordOf(panels.DownCmdSoloTowerInfo);
  const maxStageLevel = maybeNum(panel.maxStageLevel);
  const drawnStageLevel = maybeNum(panel.drawnStageLevel);
  const loaded = maxStageLevel !== undefined;
  const currentLevel = loaded ? Math.max(0, maxStageLevel) : 0;
  const levelCount = tables.soloTower.sweepRewards.length;
  const isLastLevel = loaded && levelCount > 0 && currentLevel >= levelCount;

  const ticket = tables.soloTower.ticket;
  const ticketCount = ticket === null ? 0 : bagItemCount(root, ticket);
  const ticketLimit = tables.soloTower.ticketLimit;
  const ticketFull = ticketLimit > 0 && ticketCount >= ticketLimit;

  const sweepLockLevel = tables.soloTower.sweepUnlockLevel;
  const sweepUnlocked = loaded && currentLevel >= sweepLockLevel;
  const sweepLockReason = !loaded
    ? '还没有逐星长阶数据，上线后会自动拉取'
    : isLastLevel
      ? '已经到达逐星长阶最后一阶'
      : sweepUnlocked
        ? undefined
        : `逐星长阶通过第 ${sweepLockLevel} 阶后开启逐星补给`;

  const rewards = tables.soloTower.sweepRewards;
  const rewardIndex = rewards.length === 0 ? -1 : Math.min(currentLevel, rewards.length - 1);
  const sweepRewardItems = loaded && rewardIndex >= 0 ? (rewards[rewardIndex] ?? []) : [];

  const rawAwards = listOf(root.actionAwards).map((entry) => recordOf(entry));
  const rawBeacon = rawAwards.find((entry) => num(entry.actionId, -1) === SOLO_TOWER_DAILY_BEACON_ID);
  const status = rawBeacon === undefined ? -1 : num(rawBeacon.status, -1);
  const dailyBeacon: AccountSoloTower['dailyBeacon'] = {
    status,
    judgment:
      status === 0
        ? judgeActionAward(tables, { actionId: SOLO_TOWER_DAILY_BEACON_ID, status: 0 }, counts, now, root)
        : status === 1
          ? { verdict: 'claimed' }
          : { verdict: 'unknown', reason: '服务器没有返回逐星信标状态' },
  };

  let supplyReason: string | undefined;
  if (!unlocked) supplyReason = lockReason || '逐星长阶尚未解锁';
  else if (!loaded) supplyReason = sweepLockReason;
  else if (isLastLevel) supplyReason = sweepLockReason;
  else if (!sweepUnlocked) supplyReason = sweepLockReason;
  else if (ticket === null) supplyReason = '配置表里没有逐星信标的物品信息';
  else if (ticketCount <= 0) supplyReason = '逐星信标不足';
  const supplyAvailable = supplyReason === undefined;
  const maxTimes = supplyAvailable ? Math.min(SOLO_TOWER_SWEEP_MAX_TIMES, ticketCount) : 0;

  return {
    unlocked,
    ...(lockReason === undefined ? {} : { lockReason }),
    loaded,
    currentLevel,
    drawnStageLevel: drawnStageLevel ?? 0,
    levelCount,
    isLastLevel,
    sweepUnlocked,
    sweepLockLevel,
    ...(sweepLockReason === undefined ? {} : { sweepLockReason }),
    ticketCount,
    ticketLimit,
    ticketFull,
    sweepRewardItems,
    sweepRewardText: rewardsText(sweepRewardItems),
    dailyBeacon,
    supply: {
      available: supplyAvailable,
      ...(supplyReason === undefined ? {} : { reason: supplyReason }),
      maxTimes,
    },
  };
}
