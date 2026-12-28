// What the console reads out of the game's own data: the player summary and the rewards, parsed
// from `DownCmdIndex`, the self entry of `DownCmdFriendList` and the heartbeat's `sysMsgs` the same
// way the client reads them (`NetHandleCloverImpl`, `RewardMgr`, `MessageMgr`), each reward with
// the claim gate's verdict. Pure functions over unknown JSON: missing or malformed fields never
// throw.

import {
  activityRewards, analyzeRewards, DAILY_GROUP_NAME, dailyEntries, GAME_TABLES, judgeActionAward, judgeMail, judgeReward,
  parseStageState, passRewards, REWARD_TYPE, stageCounts, type PanelData, type RewardRow, type RewardType, type StageCounts,
} from '@ltzj/features';
import type {
  AccountRewards, ActionAwardItem, PlayerSummary, RewardCenterItem, SystemMail,
} from '../../shared/schemas.ts';

/** The player's own entry of `DownCmdFriendList.friendsBaseInfo`, plus how many friends there are. */
export interface SelfFriend {
  uid: string;
  nick: string;
  headUrl: string;
  friends: number;
}

/** `RewardServerType` segment index of `rewardStatePo.doing` → the `RewardType` the claim takes. */
const REWARD_CATEGORIES: ReadonlyArray<{ type: RewardType; category: RewardCenterItem['category']; name: string }> = [
  { type: REWARD_TYPE.Task, category: 'task', name: '任务' },
  { type: REWARD_TYPE.Achievement, category: 'achievement', name: '成就' },
  { type: REWARD_TYPE.Activity, category: 'activity', name: '活动' },
];

/** `ActionAwardIdType` of `ActionAward.ts`; 8–10 have no name in the build's enum, these are what they are. */
const ACTION_AWARD_NAMES: Record<number, string> = {
  0: '游戏俱乐部',
  1: '添加到桌面',
  2: '添加到小程序',
  3: '问卷渠道奖励',
  4: '问卷新奖励',
  5: '关注',
  6: '月卡礼包',
  7: '逐星信标',
  8: '时光赠礼每日奖励',
  9: '联邦采购站回归奖励',
  10: '联邦采购站每日奖励',
  11: '星域每日燃料',
  12: '三体飞行员预览奖励',
  13: '星轨每日燃料',
  14: '协作卡每日燃料',
  15: '回归访问',
  16: '官方账号',
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The object itself, or `{}` when it is not one. */
export function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/** The player's stage counters of a `DownCmdIndex`. */
export function stageCountsOf(index: unknown): StageCounts {
  return stageCounts(GAME_TABLES, parseStageState(isRecord(index) && isRecord(index.playerPo) ? index.playerPo.stageState : undefined));
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function parseJson(raw: string): unknown {
  if (raw === '') return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** The player's own entry in a `DownCmdFriendList` response (`FriendData.getMe()` reads it the same way). */
export function selfFromFriendList(friendList: unknown, uid: string): SelfFriend {
  const base = list(isRecord(friendList) ? friendList.friendsBaseInfo : undefined);
  const me = base.find((item) => isRecord(item) && text(item.uid) === uid);
  return {
    uid,
    nick: isRecord(me) ? text(me.nick) : '',
    headUrl: isRecord(me) ? text(me.head_url) : '',
    friends: Math.max(0, base.length - (me === undefined ? 0 : 1)),
  };
}

/** Reads back what `saveSnapshot` stored as `friendJson`. */
export function parseSelf(raw: unknown): SelfFriend {
  const record = isRecord(raw) ? raw : {};
  return {
    uid: text(record.uid),
    nick: text(record.nick),
    headUrl: text(record.headUrl),
    friends: num(record.friends),
  };
}

/** Reads back what `saveSnapshotPanels` stored: the panels' answers, by `DownCmd` name. */
export function parsePanels(raw: unknown): PanelData {
  const panels: PanelData = {};
  if (!isRecord(raw)) return panels;
  for (const [name, body] of Object.entries(raw)) {
    if (isRecord(body)) panels[name] = body;
  }
  return panels;
}

/** `playerPo.nick` of `DownCmdIndex`: the nickname when `DownCmdFriendList` has no self entry. */
export function indexNickname(index: unknown): string {
  if (!isRecord(index) || !isRecord(index.playerPo)) return '';
  return text(index.playerPo.nick);
}

/** `DownCmdIndex` → the player stats the client shows (currencies, power, vip, stage, pack, …). */
export function playerSummary(index: unknown, self: SelfFriend): PlayerSummary {
  const root = isRecord(index) ? index : {};
  const po = isRecord(root.playerPo) ? root.playerPo : {};
  const week = list(root.thisWeekData).find((entry) => isRecord(entry) && text(entry.uid) === self.uid);
  return {
    nickname: self.nick,
    headUrl: self.headUrl !== '' ? self.headUrl : text(po.head_url),
    power: num(root.zhanli),
    coin: num(po.m1),
    diamond: num(po.m2),
    energy: num(po.energy),
    pvpCoin: num(po.pvp_coin),
    coupon: num(root.coupon),
    skinFragment: num(root.equipFragment),
    personalFragment: num(root.personalFragment),
    privilegeAllLife: num(po.privilegeAllLife),
    vipLevel: num(po.vipLevel),
    vipRecharge: num(po.vipRecharge),
    stage: text(po.stageState),
    packUsed: num(po.pack_used),
    packCapacity: num(po.pack_capability),
    guideStep: num(po.step),
    pilots: list(root.allPilots).length,
    equips: list(root.equips).length,
    items: list(root.items).length,
    friends: self.friends,
    endlessWeekScore: isRecord(week) ? num(week.score) : 0,
    aidGold: { gained: num(root.gainedAidReward), limit: num(root.aidRewardLimit) },
    endlessCoin: { gained: num(root.elM1), limit: num(root.elM1Limit) },
  };
}

/**
 * The daily free items (`@ltzj/features` `daily.ts`): each with the name of where it lives in
 * the game. `panels` are the answers stored by `MainPage.fetch`; without them every item is `unknown`.
 */
function dailyItems(index: unknown, panels: PanelData, now: number): AccountRewards['daily'] {
  return dailyEntries(GAME_TABLES, { index, panels, counts: stageCountsOf(index), now })
    .map((entry) => ({ ...entry, groupName: DAILY_GROUP_NAME[entry.group] }));
}

/**
 * `rewardStatePo.doing` is `"taskIds#achievementIds#activityIds#marsIds"`: the segment index is the
 * `RewardServerType` (0..3), mapped by `RewardMgr` to `RewardType` 1..4. Each segment is a
 * comma-separated id list. Mars (segment 3) is left out: `RewardMgr._rewardTypeMap` has no Mars,
 * the reward center never shows or claims it.
 */
interface DoingEntry {
  type: RewardType;
  category: RewardCenterItem['category'];
  name: string;
  id: number;
}

function parseDoing(doing: string): DoingEntry[] {
  const out: DoingEntry[] = [];
  doing.split('#').forEach((segment, index) => {
    const category = REWARD_CATEGORIES[index];
    if (category === undefined) return;
    for (const part of segment.split(',')) {
      const trimmed = part.trim();
      if (trimmed === '') continue;
      const id = Number(trimmed);
      if (!Number.isSafeInteger(id)) continue;
      out.push({ type: category.type, category: category.category, name: category.name, id });
    }
  });
  return out;
}

/** `rewardList` entry progress for a reward: `collect`, matched by id and type (or server type). */
function progressOf(rewardList: unknown[], type: number, id: number): number | undefined {
  for (const entry of rewardList) {
    if (!isRecord(entry)) continue;
    if (num(entry.sd_id, -1) !== id) continue;
    const entryType = num(entry.type, -1);
    if (entryType === type || entryType === type - 1) return num(entry.collect);
  }
  return undefined;
}

function rewardRow(type: RewardType, id: number): RewardRow | undefined {
  const table = type === REWARD_TYPE.Task ? GAME_TABLES.rewards.task
    : type === REWARD_TYPE.Achievement ? GAME_TABLES.rewards.achievement
      : type === REWARD_TYPE.Activity ? GAME_TABLES.rewards.activity : undefined;
  return table?.[String(id)];
}

/**
 * The reward center, the unclaimed action awards and the unclaimed system mail, each with the
 * verdict of the claim gate (`@ltzj/features` `rewards.ts`): `claimable` only when the real client
 * would send the request too. `now` is the server time in ms.
 */
export function accountRewards(index: unknown, sysMsgs: readonly unknown[], now: number, panels: PanelData = {}): AccountRewards {
  const root = isRecord(index) ? index : {};
  const state = isRecord(root.rewardStatePo) ? root.rewardStatePo : {};
  const rewardList = list(root.rewardList);
  const data = { doing: state.doing, finished: state.finished, list: root.rewardList };
  const counts = stageCountsOf(root);
  const analysis = analyzeRewards(GAME_TABLES, data);
  const seen = new Set<string>();
  const rewards: RewardCenterItem[] = [];
  const categoryOf = (type: RewardType, row: RewardRow | undefined): Pick<RewardCenterItem, 'category' | 'categoryName'> => {
    if (type === REWARD_TYPE.Task) {
      return row !== undefined && (row.clean > 0 || row.cycle > 0)
        ? { category: 'daily', categoryName: '日常任务' }
        : { category: 'task', categoryName: '任务' };
    }
    if (type === REWARD_TYPE.Achievement) return { category: 'achievement', categoryName: '成就' };
    return { category: 'activity', categoryName: '活动' };
  };
  const pushReward = (
    type: RewardType, id: number, row: RewardRow | undefined, categoryName?: string,
  ): void => {
    const key = `${type}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const progress = analysis.collected.get(key);
    const category = categoryOf(type, row);
    rewards.push({
      type,
      category: category.category,
      categoryName: categoryName ?? category.categoryName,
      id,
      name: row?.name ?? `奖励 #${id}`,
      ...(row === undefined ? {} : { desc: row.desc.replace(/\s*\n\s*/g, ' · '), max: row.max }),
      ...(progress === undefined ? {} : { progress }),
      judgment: judgeReward(GAME_TABLES, type, id, data, now),
    });
  };
  // `RewardMgr`: Task/Achievement are rebuilt from config by `updateRewardDoing` (and a full
  // reward with state 1 moves from finished to doing); Activity keeps the server's doing list.
  const tables: ReadonlyArray<[RewardType, Record<string, RewardRow> | undefined]> = [
    [REWARD_TYPE.Task, GAME_TABLES.rewards.task],
    [REWARD_TYPE.Achievement, GAME_TABLES.rewards.achievement],
    [REWARD_TYPE.Activity, GAME_TABLES.rewards.activity],
  ];
  const rows: Array<{ type: RewardType; id: number; row: RewardRow; order: number }> = [];
  for (const [type, table] of tables) {
    if (table === undefined) continue;
    let order = 0;
    for (const [idText, row] of Object.entries(table)) {
      const id = Number(idText);
      if (analysis.doing[type].has(id)) rows.push({ type, id, row, order: order++ });
    }
  }
  rows.sort((a, b) => a.row.sort - b.row.sort || a.order - b.order || a.id - b.id);
  for (const { type, id, row } of rows) pushReward(type, id, row);
  // A server doing id the config does not know still shows as an unknown entry.
  const unknown: Array<{ type: RewardType; id: number }> = [];
  for (const entry of parseDoing(text(state.doing))) {
    if (rewardRow(entry.type, entry.id) !== undefined) continue;
    if (unknown.some((item) => item.type === entry.type && item.id === entry.id)) continue;
    unknown.push({ type: entry.type, id: entry.id });
  }
  for (const { type, id } of unknown) pushReward(type, id, undefined);

  const actionAwards: ActionAwardItem[] = list(root.actionAwards)
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && num(entry.status, -1) === 0)
    .map((entry) => {
      const actionId = num(entry.actionId, -1);
      return {
        actionId,
        name: ACTION_AWARD_NAMES[actionId] ?? `行动奖励 #${actionId}`,
        status: 0,
        judgment: judgeActionAward(GAME_TABLES, { actionId, status: entry.status }, counts, now, root),
      };
    })
    .filter((entry) => entry.actionId >= 0)
    .sort((a, b) => a.actionId - b.actionId);

  const mails: SystemMail[] = [];
  for (const raw of sysMsgs) {
    if (!isRecord(raw)) continue;
    if (num(raw.state, -1) !== 1) continue;
    const reward = text(raw.reward);
    if (reward === '') continue;
    const id = num(raw.id, -1);
    if (id < 0) continue;
    const endTime = num(raw.endDt, 0);
    mails.push({
      id,
      title: text(raw.sysname) || `系统邮件 #${id}`,
      msg: text(raw.msg),
      type: num(raw.type),
      state: 1,
      reward,
      ...(endTime > 0 ? { endTime } : {}),
      judgment: judgeMail(raw, now),
    });
  }
  mails.sort((a, b) => b.id - a.id);

  return {
    rewards,
    actionAwards,
    mails,
    daily: dailyItems(index, panels, now),
    activity: activityRewards(GAME_TABLES, root),
    passes: passRewards(GAME_TABLES, { index, panels, counts, now }),
  };
}
