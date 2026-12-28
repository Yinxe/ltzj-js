// The claim gate: whether the real client would send the claim for a reward, an action award or a
// system message — decided from what the server already said (`DownCmdIndex`, heartbeat `sysMsgs`)
// and the config tables, before anything goes out. It follows `RewardMgr`, `ActionAwardMgr` and
// `MessageMgr`: the client only claims what it lists as claimable, and it only lists what the
// config knows, whose progress is complete, whose function is unlocked and whose activity is open.
// A request the client would not send can cost the account: the server answers it with state 172
// 「功能尚未解锁」, 198 「活动尚未开启」, 464 「…活动已结束」, and may take it as a bot.
//
// The verdict is `claimable` only when every one of those checks passed. Anything the console
// cannot verify (an activity's state lives in a request this console does not send) is `unknown`,
// and `unknown` is never claimed.

import { convertStringToTimestamp } from './notice.ts';
import type { GameTables, RewardTable } from './game-tables.ts';
import { SYSTEM_UNLOCK, type StageCounts, systemLock } from './unlock.ts';

export type ClaimVerdict =
  | 'claimable'
  /** The function behind it is locked for this player's stage progress (`SystemUnlockMgr`). */
  | 'locked'
  | 'notStarted'
  | 'ended'
  /** Free again at a set time (`availableAt`): the cooldown of a free draw, of the idle bonus. */
  | 'cooldown'
  /** The progress has not reached the reward's `maxNum`. */
  | 'incomplete'
  /** A pass tier that has not been bought. */
  | 'notPurchased'
  | 'claimed'
  /** Tied to something only the real client on its platform can do (add to desktop, a survey, …). */
  | 'unsupported'
  /** The item is already at its hold limit, so the client's own button refuses to send (`isTicketOverLimit`). */
  | 'limit'
  /** The console has no way to tell; not claimed. */
  | 'unknown';

export interface ClaimJudgement {
  verdict: ClaimVerdict;
  /** Why, in Chinese; absent for `claimable`. */
  reason?: string;
}

const CLAIMABLE: ClaimJudgement = { verdict: 'claimable' };
const CLAIMED: ClaimJudgement = { verdict: 'claimed' };

/** `RewardType`: what `UpCmdGainReward.type` takes. */
export const REWARD_TYPE = { Task: 1, Achievement: 2, Activity: 3, Mars: 4 } as const;
export type RewardType = (typeof REWARD_TYPE)[keyof typeof REWARD_TYPE];

/** `ActionAwardType` (`ActionAward.ts`); type 6 has no name in the build's enum, its row is 星域每日燃料. */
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

/** `MessageType` of the system messages: 0 cannot be gained, 11 and 15 belong to the gift tab. */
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

/** `rewardStatePo.doing` / `finished` is `"taskIds#achievementIds#activityIds#marsIds"`. */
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

/** `RewardMgr.checkRewardProgress`: the `collect` the server reports for a reward of a type. */
function collectOf(list: unknown, type: RewardType, id: number): number | undefined {
  if (!Array.isArray(list)) return undefined;
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    if (num(entry.sd_id) !== id) continue;
    const entryType = num(entry.type);
    // the server numbers its types from 0 (`RewardServerType`) or from 1 (`RewardType`)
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

/** What `DownCmdIndex` says about the reward center. */
export interface RewardCenterData {
  /** `rewardStatePo.doing` */
  doing: unknown;
  /** `rewardStatePo.finished` */
  finished: unknown;
  /** `rewardList`: `{ sd_id, type, state, collect }` per reward */
  list: unknown;
}

/** `RewardMgr`'s effective state after `checkRewardProgress` and `updateRewardDoing`. */
export interface RewardAnalysis {
  /** Active ids per RewardType (1 Task, 2 Achievement, 3 Activity), after the client's updates. */
  doing: Record<RewardType, Set<number>>;
  /** Finished (claimed) ids per RewardType, after state-1 full rewards move back to doing. */
  finished: Record<RewardType, Set<number>>;
  /** `collect` per `"${type}:${id}"` from `rewardList`. */
  collected: Map<string, number>;
}

/**
 * `NetHandleCloverImpl` on `DownCmdIndex`: `checkRewardProgress` moves every reward whose
 * `collect >= maxNum` and `state === 1` from `finished` to `doing`; then
 * `updateRewardDoing(Task / Achievement)` rebuilds those two lists from the config tables (not
 * finished, every front reward finished). Activity keeps the server's doing list.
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
 * The reward center (`RewardMgr`): a reward is claimed when the config knows it, the client's
 * effective doing list has it, every reward it depends on is finished and its `collect` has
 * reached `maxNum`.
 */
export function judgeReward(tables: GameTables, type: RewardType, id: number, data: RewardCenterData, now: number): ClaimJudgement {
  // Mars rewards never reach the client's doing map in this build (`_rewardTypeMap` has no Mars)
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
  // `getNewRewardsArray`: a reward shows once every reward in its `frontIdList` is finished
  const front = row.front.find((frontId) => table[String(frontId)] === undefined || !analysis.finished[type].has(frontId));
  if (front !== undefined) return { verdict: 'unknown', reason: `前置奖励 #${front} 尚未领取` };
  if (!analysis.doing[type].has(id)) return { verdict: 'unknown', reason: '服务器没有把它列为进行中' };
  if (row.max <= 0) return { verdict: 'unknown', reason: '配置表里没有这个奖励的进度上限' };
  // `RewardTaskData` starts at curNum 0; a row the server's rewardList omits simply has 0.
  const collect = analysis.collected.get(`${type}:${id}`) ?? 0;
  if (collect < row.max) {
    return { verdict: 'incomplete', reason: `进度 ${collect}/${row.max}${row.vip > 0 ? `，VIP${row.vip} 专属` : ''}` };
  }
  const window = timeWindow(row.begin, row.end, now);
  return window ?? CLAIMABLE;
}

/** `RewardActivityData`'s time window, when the row has one. */
function timeWindow(begin: string | undefined, end: string | undefined, now: number): ClaimJudgement | undefined {
  const beginAt = convertStringToTimestamp(begin) * 1000;
  if (beginAt > 0 && now < beginAt) return { verdict: 'notStarted', reason: `${begin} 开启` };
  const endAt = convertStringToTimestamp(end) * 1000;
  if (endAt > 0 && now >= endAt) return { verdict: 'ended', reason: `${end} 已结束` };
  return undefined;
}

/** One `actionAwards` entry of `DownCmdIndex`: `actionId`, `status` (0 unclaimed, 1 claimed). */
export interface ActionAwardState {
  actionId: number;
  status: unknown;
}

/** How many of a bag item the index holds (`TowerModelData.getTicketNum` reads the item's num). */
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

/** A gift's stage lock, or `undefined` when the function is open. */
function lockedReason(system: number, counts: StageCounts, tables: GameTables, label: string): ClaimJudgement | undefined {
  const lock = systemLock(tables, system, counts);
  return lock.locked ? { verdict: 'locked', reason: `${label}：${lock.tip}` } : undefined;
}

/**
 * An action award (`ActionAwardMgr` and the UIs that claim them). Each type is claimed from inside
 * its own feature, after that feature checked its own preconditions: the function is unlocked, the
 * activity is open right now (server data), the platform action was done. Only what the console
 * can check itself is `claimable`.
 */
export function judgeActionAward(
  tables: GameTables, award: ActionAwardState, counts: StageCounts, now: number, index?: unknown,
): ClaimJudgement {
  const row = tables.actionAwards[String(award.actionId)];
  if (row === undefined) return { verdict: 'unknown', reason: '配置表里没有这个行动奖励，客户端不认识它' };
  if (num(award.status) !== 0) return CLAIMED;
  const id = award.actionId;
  switch (row.type) {
    // `UIThreeBodyPilotPreview`: unclaimed while the end time in `params` is not reached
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

/** `PopupActionAward` and its Douyin / Alipay variants: claimed right after a platform action. */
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
 * A system message (`MessageMgr`, the message popup's 「领取」): every system message that can be
 * gained, is not gained yet and has not expired. The reward itself is only the server's to give.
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
