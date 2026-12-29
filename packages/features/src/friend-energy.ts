// 好友体力：客户端 `GameFriendsMgr` / `UIGameFriends` 的「一键领取并回赠」按钮。
// 一键按钮只在 `hasReceiveFriendEnergy() || hasSendFriendEnergy()` 时发请求，
// 请求是 `UpCmdGiveAndGainAllFriendsEnergy`（不带 uids/type 字段）；
// 好友的 `canRecvEnergy` / `canSendEnergy` 来自主界面批次的 `UpCmdRelationshipInfo { type: 1 }`
// （`DownCmdRelationshipInfo`），今日已收次数来自 `DownCmdIndex.playerPo.nums_limit` 第 53 项
// （下标 52），每日可收次数上限来自 `cfg_util_data` / `cfg_util_remote` 的
// `UtilType.GameFriendReceiveCount`（55）。

import type { GameTables } from './game-tables.ts';

export interface AccountFriendEnergy {
  /** 已从 `DownCmdRelationshipInfo` 读到 type 1（好友）列表。 */
  loaded: boolean;
  friendCount: number;
  /** 今日已领取好友体力次数（`nums_limit[52]`）。 */
  receiveCount: number;
  /** 每日可领取次数上限（`UtilType.GameFriendReceiveCount`）。 */
  receiveLimit: number;
  /** `UtilType.GameFriendReceiveEnergy`。 */
  receiveEnergy: number;
  /** `UtilType.DailySendEnergyCount`。 */
  sendLimit: number;
  /** `UtilType.DailySendEnergyNum`。 */
  sendEnergy: number;
  /** 当前好友中 `canRecvEnergy` 的人数。 */
  canReceiveCount: number;
  /** 当前好友中 `canSendEnergy` 的人数。 */
  canSendCount: number;
  /** 客户端 `GameFriendsMgr.hasReceiveFriendEnergy()`。 */
  receiveAvailable: boolean;
  /** 客户端 `GameFriendsMgr.hasSendFriendEnergy()`。 */
  sendAvailable: boolean;
  /** 一键收赠按钮是否可点（客户端只在可收或可送时发请求）。 */
  oneClick: { available: boolean; reason?: string };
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

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function flag(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

/** `DownCmdIndex.playerPo.nums_limit` 里下标 52 的今日已收好友体力次数（`PlayerData` 的读法）。 */
function friendReceiveCount(index: unknown): number {
  const po = recordOf(recordOf(index).playerPo);
  const values = Array.isArray(po.nums_limit)
    ? po.nums_limit
    : text(po.nums_limit)
        .split(',')
        .map((part) => part.trim());
  return Math.max(0, num(values[52], 0));
}

/** 把好友列表面板转成可计数的记录；只把 `type === 1` 的应答当作好友列表。 */
function friendsOf(panels: Record<string, unknown>): {
  loaded: boolean;
  friendCount: number;
  canReceiveCount: number;
  canSendCount: number;
} {
  const panel = recordOf(panels.DownCmdRelationshipInfo);
  if (num(panel.type, -1) !== 1 || !Array.isArray(panel.playersInfo)) {
    return { loaded: false, friendCount: 0, canReceiveCount: 0, canSendCount: 0 };
  }
  let canReceiveCount = 0;
  let canSendCount = 0;
  const players = listOf(panel.playersInfo).map((entry) => recordOf(entry));
  for (const friend of players) {
    if (flag(friend.canRecvEnergy) || flag(friend.canReceiveEnergy)) canReceiveCount += 1;
    if (flag(friend.canSendEnergy)) canSendCount += 1;
  }
  return { loaded: true, friendCount: players.length, canReceiveCount, canSendCount };
}

/**
 * 一个账号快照的好友体力视图：按客户端 `GameFriendsMgr` / `UIGameFriends` 的
 * `hasReceiveFriendEnergy()` / `hasSendFriendEnergy()` 判断一键收赠按钮是否可点。
 */
export function friendEnergyView(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
): AccountFriendEnergy {
  const friends = friendsOf(panels);
  const receiveCount = friendReceiveCount(index);
  const receiveLimit = tables.friendEnergy.receiveLimit;
  const receiveEnergy = tables.friendEnergy.receiveEnergy;
  const sendLimit = tables.friendEnergy.sendLimit;
  const sendEnergy = tables.friendEnergy.sendEnergy;
  const receiveAvailable = receiveCount < receiveLimit && friends.canReceiveCount > 0;
  const sendAvailable = friends.canSendCount > 0;

  let reason: string | undefined;
  if (!friends.loaded) reason = '还没有好友列表数据，上线后会自动拉取';
  else if (friends.friendCount === 0) reason = '还没有好友';
  else if (!receiveAvailable && !sendAvailable) {
    reason =
      receiveCount >= receiveLimit
        ? `今日已领取 ${receiveCount}/${receiveLimit}，也没有可回赠的好友体力`
        : '今日没有可领取或可回赠的好友体力';
  }

  return {
    loaded: friends.loaded,
    friendCount: friends.friendCount,
    receiveCount,
    receiveLimit,
    receiveEnergy,
    sendLimit,
    sendEnergy,
    canReceiveCount: friends.canReceiveCount,
    canSendCount: friends.canSendCount,
    receiveAvailable,
    sendAvailable,
    oneClick: {
      available: receiveAvailable || sendAvailable,
      ...(reason === undefined ? {} : { reason }),
    },
  };
}

/**
 * 把 `DownCmdGiveAndGainAllFriendsEnergy` 的应答应用到快照：
 * `friendsState` 更新对应好友的 `canRecvEnergy` / `canSendEnergy`（以及 `isFocus`），
 * `recvEnergyNum` 写回 `nums_limit` 下标 52。
 */
export function applyFriendEnergy(
  panels: Record<string, unknown>,
  index: unknown,
  response: Record<string, unknown>,
): void {
  const panel = recordOf(panels.DownCmdRelationshipInfo);
  if (num(panel.type, -1) === 1 && Array.isArray(panel.playersInfo)) {
    const states = listOf(response.friendsState).map((entry) => recordOf(entry));
    for (const raw of panel.playersInfo) {
      const friend = recordOf(raw);
      const uid = text(recordOf(friend.baseInfo).uid ?? friend.uid);
      if (uid === '') continue;
      const state = states.find((entry) => text(entry.fuid) === uid);
      if (state === undefined) continue;
      if (state.isFocus !== undefined) friend.isFocus = flag(state.isFocus);
      if (state.canRecvEnergy !== undefined) friend.canRecvEnergy = flag(state.canRecvEnergy);
      if (state.canSendEnergy !== undefined) friend.canSendEnergy = flag(state.canSendEnergy);
    }
  }
  const root = recordOf(index);
  const po = recordOf(root.playerPo);
  if (isRecord(po) && response.recvEnergyNum !== undefined) {
    const values = Array.isArray(po.nums_limit)
      ? po.nums_limit
      : text(po.nums_limit)
          .split(',')
          .map((part) => part.trim());
    while (values.length <= 52) values.push(0);
    values[52] = num(response.recvEnergyNum, 0);
    po.nums_limit = Array.isArray(po.nums_limit) ? values : values.join(',');
  }
}
