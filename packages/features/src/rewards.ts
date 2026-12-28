// 领取门控：真实客户端是否会为某个奖励、行动奖励或系统消息发送领取请求——
// 在发出任何请求前，根据服务器已经下发的数据（`DownCmdIndex`、心跳 `sysMsgs`）
// 和配置表判断。它遵循 `RewardMgr`、`ActionAwardMgr` 和
// `MessageMgr`：客户端只领取它列为可领取的项目，且只列出
// 配置表认识、进度已完成、功能已解锁且活动已开启的项目。
// 客户端不会发送的请求可能让账号付出代价：服务器会以状态 172
// 「功能尚未解锁」、198「活动尚未开启」、464「…活动已结束」应答，并可能将其视为机器人。
//
// 只有上述所有检查都通过时，判定结果才是 `claimable`。控制台无法验证的任何内容
// （活动状态存在于控制台不发送的请求中）都是 `unknown`，
// 而 `unknown` 绝不会领取。

import { convertStringToTimestamp } from './notice.ts';
import type { GameTables, RewardTable } from './game-tables.ts';
import { SYSTEM_UNLOCK, type StageCounts, systemLock } from './unlock.ts';

export type ClaimVerdict =
  | 'claimable'
  /** 该功能对该玩家的关卡进度仍处于锁定状态（`SystemUnlockMgr`）。 */
  | 'locked'
  | 'notStarted'
  | 'ended'
  /** 在设定时间（`availableAt`）重新免费：免费抽奖、闲置奖励的冷却。 */
  | 'cooldown'
  /** 进度尚未达到奖励的 `maxNum`。 */
  | 'incomplete'
  /** 尚未购买的战令档位。 */
  | 'notPurchased'
  | 'claimed'
  /** 依赖于真实客户端在其平台上才能完成的操作（添加到桌面、问卷等）。 */
  | 'unsupported'
  /** 道具已达到持有上限，因此客户端自身的按钮拒绝发送（`isTicketOverLimit`）。 */
  | 'limit'
  /** 控制台无法判断；不领取。 */
  | 'unknown';

export interface ClaimJudgement {
  verdict: ClaimVerdict;
  /** 原因，中文；`claimable` 时不存在。 */
  reason?: string;
}

const CLAIMABLE: ClaimJudgement = { verdict: 'claimable' };
const CLAIMED: ClaimJudgement = { verdict: 'claimed' };

/** `RewardType`：`UpCmdGainReward.type` 的取值。 */
export const REWARD_TYPE = { Task: 1, Achievement: 2, Activity: 3, Mars: 4 } as const;
export type RewardType = (typeof REWARD_TYPE)[keyof typeof REWARD_TYPE];

/** `ActionAwardType`（`ActionAward.ts`）；类型 6 在构建版枚举中没有名称，其配置行为星域每日燃料。 */
export const ACTION_AWARD_TYPE = {
  None: 0,
  MoonGift: 1,
  SoloTowerDailyTicket: 2,
  PeriodicGift: 3,
  ProcurementStationReturn: 4,
  ProcurementStationActivity: 5,
  StarDomainDailyFuel: 6,
  ThreeBodyPilotPreviewReward: 7,
  StarRaceDailyFuel: 8,
  CoopCardBattleDailyFuel: 9,
  LimitedGainTimes: 10,
  EnergyGift: 11,
} as const;

/** 系统消息的 `MessageType`：0 不可领取，11 和 15 属于礼包页签。 */
const MESSAGE_TYPE = { CannotGain: 0, SocialGift: 11, SkinShopGift: 15 } as const;
/** `SystemMsgState`. */
const MESSAGE_STATE = { HasGain: 0, HasNotGain: 1 } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

/** `rewardStatePo.doing` / `finished` 的格式为 `"taskIds#achievementIds#activityIds#marsIds"`。 */
function idsOf(value: unknown, segment: number): Set<number> {
  const ids = new Set<number>();
  const part = text(value).split('#')[segment];
  if (part === undefined) return ids;
  for (const piece of part.split(',')) {
    const id = num(piece.trim());
    if (id !== undefined && Number.isSafeInteger(id)) ids.add(id);
  }
  return ids;
}

/** `RewardMgr.checkRewardProgress`：服务器为某类型的奖励报告的 `collect`。 */
function collectOf(list: unknown, type: RewardType, id: number): number | undefined {
  if (!Array.isArray(list)) return undefined;
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    if (num(entry.sd_id) !== id) continue;
    const entryType = num(entry.type);
    // 服务器对其类型从 0（`RewardServerType`）或从 1（`RewardType`）开始编号
    if (entryType === type || entryType === type - 1) return num(entry.collect);
  }
  return undefined;
}

function tableOf(tables: GameTables, type: RewardType): RewardTable | undefined {
  switch (type) {
    case REWARD_TYPE.Task: return tables.rewards.task;
    case REWARD_TYPE.Achievement: return tables.rewards.achievement;
    case REWARD_TYPE.Activity: return tables.rewards.activity;
    default: return undefined;
  }
}

/** `DownCmdIndex` 中关于奖励中心的数据。 */
export interface RewardCenterData {
  /** `rewardStatePo.doing` */
  doing: unknown;
  /** `rewardStatePo.finished` */
  finished: unknown;
  /** `rewardList`：每个奖励的 `{ sd_id, type, state, collect }` */
  list: unknown;
}

/** `RewardMgr` 在 `checkRewardProgress` 和 `updateRewardDoing` 之后的有效状态。 */
export interface RewardAnalysis {
  /** 客户端更新后，各 RewardType（1 任务，2 成就，3 活动）的进行中 id。 */
  doing: Record<RewardType, Set<number>>;
  /** 状态为 1 且已满的奖励移回进行中后，各 RewardType 的已完成（已领取）id。 */
  finished: Record<RewardType, Set<number>>;
  /** 来自 `rewardList` 的每个 `"${type}:${id}"` 的 `collect`。 */
  collected: Map<string, number>;
}

/**
 * `NetHandleCloverImpl` 处理 `DownCmdIndex` 时：`checkRewardProgress` 会将所有
 * `collect >= maxNum` 且 `state === 1` 的奖励从 `finished` 移到 `doing`；然后
 * `updateRewardDoing(Task / Achievement)` 根据配置表重建这两个列表（未完成，且每个前置奖励都已完成）。
 * 活动保留服务器的 doing 列表。
 */
export function analyzeRewards(tables: GameTables, data: RewardCenterData): RewardAnalysis {
  const sets = (): Record<RewardType, Set<number>> => ({
    [REWARD_TYPE.Task]: new Set(),
    [REWARD_TYPE.Achievement]: new Set(),
    [REWARD_TYPE.Activity]: new Set(),
    [REWARD_TYPE.Mars]: new Set(),
  });
  const finished = sets();
  const doing = sets();
  for (const type of [1, 2, 3] as const) {
    for (const id of idsOf(data.finished, type - 1)) finished[type].add(id);
    for (const id of idsOf(data.doing, type - 1)) doing[type].add(id);
  }
  const collected = new Map<string, number>();
  for (const entry of Array.isArray(data.list) ? data.list : []) {
    if (!isRecord(entry)) continue;
    const rawType = num(entry.type);
    if (rawType === undefined) continue;
    const type = rawType >= 1 && rawType <= 3
      ? rawType as RewardType
      : rawType >= 0 && rawType <= 2 ? (rawType + 1) as RewardType : undefined;
    if (type === undefined) continue;
    const id = num(entry.sd_id);
    if (id === undefined) continue;
    const row = tableOf(tables, type)?.[String(id)];
    if (row === undefined) continue;
    const collect = num(entry.collect) ?? 0;
    collected.set(`${type}:${id}`, collect);
    if (collect >= row.max && num(entry.state) === 1) {
      doing[type].add(id);
      finished[type].delete(id);
    }
  }
  for (const type of [REWARD_TYPE.Task, REWARD_TYPE.Achievement] as const) {
    const table = tableOf(tables, type);
    const active = new Set<number>();
    if (table !== undefined) {
      for (const [idText, row] of Object.entries(table)) {
        const id = Number(idText);
        if (finished[type].has(id)) continue;
        if (!row.front.every((frontId) => table[String(frontId)] !== undefined && finished[type].has(frontId))) continue;
        active.add(id);
      }
    }
    doing[type] = active;
  }
  return { doing, finished, collected };
}

/**
 * 奖励中心（`RewardMgr`）：当配置表认识该奖励、客户端有效的 doing 列表包含它、
 * 它依赖的所有奖励都已完成，且 `collect` 达到 `maxNum` 时，
 * 判定为可领取。
 */
export function judgeReward(tables: GameTables, type: RewardType, id: number, data: RewardCenterData, now: number): ClaimJudgement {
  // 此构建版中火星奖励永远不会进入客户端的 doing 映射（`_rewardTypeMap` 没有 Mars）
  if (type === REWARD_TYPE.Mars) {
    return { verdict: 'unsupported', reason: '火星奖励不在奖励中心领取' };
  }
  const table = tableOf(tables, type);
  const row = table?.[String(id)];
  if (table === undefined || row === undefined) {
    return { verdict: 'unknown', reason: '配置表里没有这个奖励，客户端不会列出它' };
  }
  const analysis = analyzeRewards(tables, data);
  if (analysis.finished[type].has(id)) return CLAIMED;
  // `getNewRewardsArray`：当 `frontIdList` 中的每个奖励都已完成时，奖励才显示
  const front = row.front.find((frontId) => table[String(frontId)] === undefined || !analysis.finished[type].has(frontId));
  if (front !== undefined) return { verdict: 'unknown', reason: `前置奖励 #${front} 尚未领取` };
  if (!analysis.doing[type].has(id)) return { verdict: 'unknown', reason: '服务器没有把它列为进行中' };
  if (row.max <= 0) return { verdict: 'unknown', reason: '配置表里没有这个奖励的进度上限' };
  // `RewardTaskData` 的 curNum 从 0 开始；服务器 rewardList 中省略的行就是 0。
  const collect = analysis.collected.get(`${type}:${id}`) ?? 0;
  if (collect < row.max) {
    return { verdict: 'incomplete', reason: `进度 ${collect}/${row.max}${row.vip > 0 ? `，VIP${row.vip} 专属` : ''}` };
  }
  const window = timeWindow(row.begin, row.end, now);
  return window ?? CLAIMABLE;
}

/** `RewardActivityData` 的时间窗口（当配置行有时）。 */
function timeWindow(begin: string | undefined, end: string | undefined, now: number): ClaimJudgement | undefined {
  const beginAt = convertStringToTimestamp(begin) * 1000;
  if (beginAt > 0 && now < beginAt) return { verdict: 'notStarted', reason: `${begin} 开启` };
  const endAt = convertStringToTimestamp(end) * 1000;
  if (endAt > 0 && now >= endAt) return { verdict: 'ended', reason: `${end} 已结束` };
  return undefined;
}

/** `DownCmdIndex` 中的一个 `actionAwards` 条目：`actionId`、`status`（0 未领取，1 已领取）。 */
export interface ActionAwardState {
  actionId: number;
  status: unknown;
}

/** index 中持有的某个背包道具数量（`TowerModelData.getTicketNum` 读取道具的 num）。 */
function bagItemCount(index: unknown, item: { type: number; id: number; star: number; level: number }): number {
  if (!isRecord(index) || !Array.isArray(index.items)) return 0;
  for (const raw of index.items) {
    if (!isRecord(raw)) continue;
    if (num(raw.type) !== item.type || num(raw.sd_id) !== item.id) continue;
    if (num(raw.quality) !== item.star || num(raw.level) !== item.level) continue;
    return Math.max(0, num(raw.count) ?? num(raw.num) ?? 0);
  }
  return 0;
}

const ACTIVITY_DATA_NEEDED = '是否可领取取决于活动是否开放，而活动状态要进入对应界面才会拉取，控制台没有这些数据';

/** 礼包的关卡锁定，功能开放时为 `undefined`。 */
function lockedReason(system: number, counts: StageCounts, tables: GameTables, label: string): ClaimJudgement | undefined {
  const lock = systemLock(tables, system, counts);
  return lock.locked ? { verdict: 'locked', reason: `${label}：${lock.tip}` } : undefined;
}

/**
 * 行动奖励（`ActionAwardMgr` 及领取它们的 UI）。每种类型都在各自功能内领取，
 * 前提是该功能已经检查过自己的前置条件：功能已解锁、活动当前已开启
 * （服务器数据）、平台操作已完成。只有控制台自己能检查的部分
 * 才是 `claimable`。
 */
export function judgeActionAward(
  tables: GameTables, award: ActionAwardState, counts: StageCounts, now: number, index?: unknown,
): ClaimJudgement {
  const row = tables.actionAwards[String(award.actionId)];
  if (row === undefined) return { verdict: 'unknown', reason: '配置表里没有这个行动奖励，客户端不认识它' };
  if (num(award.status) !== 0) return CLAIMED;
  const id = award.actionId;
  switch (row.type) {
    // `UIThreeBodyPilotPreview`：未到 `params` 中的结束时间前不可领取
    case ACTION_AWARD_TYPE.ThreeBodyPilotPreviewReward: {
      const endAt = convertStringToTimestamp(row.params) * 1000;
      return endAt > 0 && now >= endAt ? { verdict: 'ended', reason: `活动已于 ${row.params} 结束` } : CLAIMABLE;
    }
    case ACTION_AWARD_TYPE.SoloTowerDailyTicket: {
      const locked = lockedReason(SYSTEM_UNLOCK.SoloTower, counts, tables, '逐星信标');
      if (locked !== undefined) return locked;
      const ticket = tables.soloTower.ticket;
      if (ticket === null) return { verdict: 'unknown', reason: '配置表里没有逐星信标的物品信息' };
      const held = bagItemCount(index, ticket);
      if (held > tables.soloTower.ticketLimit) {
        return {
          verdict: 'limit',
          reason: `逐星信标持有数超过上限（${held}/${tables.soloTower.ticketLimit}）`,
        };
      }
      return CLAIMABLE;
    }
    case ACTION_AWARD_TYPE.MoonGift:
      return lockedReason(SYSTEM_UNLOCK.MoonGift, counts, tables, '圆月礼包')
        ?? { verdict: 'unknown', reason: `圆月礼包${ACTIVITY_DATA_NEEDED}` };
    case ACTION_AWARD_TYPE.PeriodicGift:
      return lockedReason(SYSTEM_UNLOCK.PeriodicGift, counts, tables, '时光赠礼')
        ?? { verdict: 'unknown', reason: `时光赠礼${ACTIVITY_DATA_NEEDED}` };
    case ACTION_AWARD_TYPE.ProcurementStationReturn:
    case ACTION_AWARD_TYPE.ProcurementStationActivity:
      return lockedReason(SYSTEM_UNLOCK.ProcurementStation, counts, tables, '联邦采购站')
        ?? { verdict: 'unknown', reason: `联邦采购站${ACTIVITY_DATA_NEEDED}` };
    case ACTION_AWARD_TYPE.EnergyGift:
      return lockedReason(SYSTEM_UNLOCK.EnergyGift, counts, tables, '活力礼包')
        ?? { verdict: 'unknown', reason: `活力礼包${ACTIVITY_DATA_NEEDED}` };
    case ACTION_AWARD_TYPE.StarDomainDailyFuel:
    case ACTION_AWARD_TYPE.StarRaceDailyFuel:
    case ACTION_AWARD_TYPE.CoopCardBattleDailyFuel:
      return { verdict: 'unknown', reason: `每日燃料${ACTIVITY_DATA_NEEDED}` };
    default:
      return platformAction(id);
  }
}

/** `PopupActionAward` 及其抖音 / 支付宝变体：在平台操作后立即领取。 */
function platformAction(actionId: number): ClaimJudgement {
  const unsupported = (reason: string): ClaimJudgement => ({ verdict: 'unsupported', reason });
  switch (actionId) {
    case 0: return unsupported('游戏俱乐部奖励走另一条请求（UpCmdGameClubGain），且要先完成俱乐部任务');
    case 1: return unsupported('要从桌面图标启动游戏后才能领取');
    case 2: return unsupported('要先添加到我的小程序才能领取');
    case 3:
    case 4: return unsupported('提交问卷后才能领取');
    case 5: return unsupported('仅抖音：关注后才能领取');
    case 15: return unsupported('仅支付宝：回归访问奖励');
    default: return { verdict: 'unknown', reason: `客户端不认识这种行动奖励（#${actionId}）` };
  }
}

/**
 * 系统消息（`MessageMgr`，消息弹窗的「领取」）：所有可领取、尚未领取且未过期的系统消息。
 * 奖励本身只能由服务器发放。
 */
export function judgeMail(message: Record<string, unknown>, now: number): ClaimJudgement {
  const state = num(message.state);
  if (state === MESSAGE_STATE.HasGain) return CLAIMED;
  if (state !== MESSAGE_STATE.HasNotGain) return { verdict: 'unknown', reason: '服务器没有标明它是否可领取' };
  const type = num(message.type) ?? -1;
  if (type === MESSAGE_TYPE.CannotGain) return { verdict: 'unsupported', reason: '这类系统邮件没有可领取的附件' };
  if (type === MESSAGE_TYPE.SocialGift || type === MESSAGE_TYPE.SkinShopGift) {
    return { verdict: 'unsupported', reason: '它属于礼包页签，不在这里领取' };
  }
  const endAt = num(message.endDt) ?? 0;
  if (endAt > 0 && now >= endAt) return { verdict: 'ended', reason: '邮件已过期' };
  if (text(message.reward) === '') return { verdict: 'unsupported', reason: '邮件没有附件' };
  return CLAIMABLE;
}
