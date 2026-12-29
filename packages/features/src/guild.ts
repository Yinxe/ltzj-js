// 战队（guild）：战队主页数据、BOSS 伤害/阶段奖励、BOSS 扫荡以及每日捐献。
// 规则与 GuildMgr / GuildBossMgr / PopupGuildContribute 一致：只有客户端自己的面板
// 会发送时，请求才会发出。数值来自 DownCmdIndex、从主页批处理和战队请求中
// 保存的面板（DownCmdGuildInfo、DownCmdGuildDetail、DownCmdGuildBossInfo），
// 以及从游戏配置中提取的战队表。

import { itemText } from './daily.ts';
import type { GameTables, ItemRef } from './game-tables.ts';
import type { ClaimJudgement } from './rewards.ts';
import { parseStageState, SYSTEM_UNLOCK, stageCounts, systemLock } from './unlock.ts';

export interface GuildActionCheck {
  available: boolean;
  reason?: string;
}

export interface AccountGuildInfo {
  id: string;
  name: string;
  shortName: string;
  level: number;
  exp: number;
  /** `guildLevelConfig[level].exp`，未知时为 0。 */
  maxExp: number;
  levelMax: boolean;
  memberNum: number;
  memberMaxNum: number;
  declaration: string;
  notice: string;
  /** 战队币（`DownCmdGuildInfo.info.coin`）。 */
  coin: number;
  /** `official` 称号 id。 */
  title: number;
}

export interface AccountGuildContributeOption {
  type: number;
  name: string;
  costNum: number;
  limitNum: number;
  used: number;
  remainTimes: number;
  addGuildExp: number;
  rewardsText: string;
  /** 捐献一次（`num = 1`）。 */
  single: GuildActionCheck;
  /** 一次捐献全部剩余次数（`num = remainTimes`），即客户端的多次按钮。 */
  all: GuildActionCheck;
}

export interface AccountGuildBossDailyReward {
  id: number;
  damage: number;
  /** 上一个里程碑的伤害；进度从这里计算到 `damage`。 */
  lastDamage: number;
  /** `(bossDamage - lastDamage) / (damage - lastDamage)`，限制在 0..1。 */
  progress: number;
  gain: boolean;
  rewardsText: string;
  judgment: ClaimJudgement;
}

export interface AccountGuildBossStageReward {
  stage: number;
  stageName: string;
  damage: number;
  gain: boolean;
  rewardsText: string;
  judgment: ClaimJudgement;
}

export interface AccountGuildBossSweep {
  available: boolean;
  reason?: string;
  cardCount: number;
  cardNeed: number;
  /** 扫荡卡道具的 `indexInBag`，作为 `UpCmdGuildBossSweep.sweepCardId` 发送。 */
  cardItemId?: number;
  /** `Math.floor(weekDmgMax * guildBossSweepPercent / 100)`. */
  weekEstimate: number;
  todayEstimate: number;
  /** `Math.max(weekEstimate, todayEstimate)`. */
  estimate: number;
  isWeekHigher: boolean;
  percent: number;
}

export interface AccountGuildBoss {
  unlocked: boolean;
  lockReason?: string;
  /** 已拉取 `UpCmdGuildBossInfo`（已知 `bossId` 和 `activityId`）。 */
  loaded: boolean;
  bossId: number;
  activityId: string;
  bossBattleOverTime: number;
  bossRefreshTime: number;
  canChallengeTime: number;
  chosenEquipIds: number[];
  bossDamage: number;
  dailyDmgMax: number;
  weekDmgMax: number;
  bossChallengeTimes: number;
  bossCurStage: number;
  bossCurHpPercent: number;
  challengeRemainTimes: number;
  dailyRewardGainedIds: number[];
  stageRewardGainedIds: number[];
  maxStageId: number;
  stageMax: boolean;
  canBattle: boolean;
  canChallenge: boolean;
  sweep: AccountGuildBossSweep;
  dailyRewards: AccountGuildBossDailyReward[];
  stageRewards: AccountGuildBossStageReward[];
  dailyRewardAction: GuildActionCheck;
  stageRewardAction: GuildActionCheck;
}

export interface AccountGuild {
  /** 战队入口已解锁（按关卡进度满足 `GuildShow` 和 `GuildOpen`）。 */
  unlocked: boolean;
  lockReason?: string;
  inGuild: boolean;
  guild: AccountGuildInfo | null;
  boss: AccountGuildBoss | null;
  contributes: AccountGuildContributeOption[];
  serverNow: number;
  snapshotAt?: number;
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

function numberList(value: unknown): number[] {
  return listOf(value)
    .map((entry) => num(entry, Number.NaN))
    .filter((entry) => Number.isFinite(entry));
}

function rewardsText(items: readonly ItemRef[]): string {
  return items.map(itemText).join(' · ');
}

/** `DownCmdGuildInfo.info` 记录，以及其 `guildId` 是否表示账号已加入战队。 */
function guildInfoOf(panels: Record<string, unknown>): {
  info: Record<string, unknown>;
  guildId: string;
  inGuild: boolean;
} {
  const info = recordOf(recordOf(panels.DownCmdGuildInfo).info);
  const guildId = text(info.guildId);
  return { info, guildId, inGuild: guildId !== '' && guildId !== '0' };
}

/** 战队详情响应的结构为 `{ info: { guildInfo: {...}, ... } }`。 */
function guildDetailOf(panels: Record<string, unknown>, fallback: Record<string, unknown>): Record<string, unknown> {
  const info = recordOf(recordOf(panels.DownCmdGuildDetail).info);
  const detail = recordOf(info.guildInfo);
  return Object.keys(detail).length > 0 ? detail : fallback;
}

/** 玩家 BOSS 数据可能存放的两处位置；更新时会让它们保持同步。 */
function bossPlayerHolders(panels: Record<string, unknown>): Record<string, unknown>[] {
  const holders: Record<string, unknown>[] = [];
  const bossPanel = recordOf(panels.DownCmdGuildBossInfo);
  if (isRecord(bossPanel.bossPlayerInfo)) holders.push(bossPanel.bossPlayerInfo);
  const guildInfo = recordOf(panels.DownCmdGuildInfo).info;
  if (isRecord(guildInfo)) {
    const bossInfo = recordOf(guildInfo.bossInfo);
    if (Object.keys(bossInfo).length > 0) holders.push(bossInfo);
  }
  return holders;
}

function contributeReason(
  row: { costNum: number; type: number },
  times: number,
  context: {
    unlocked: boolean;
    guildLockReason: string;
    inGuild: boolean;
    remainTimes: number;
    coin: number;
    diamond: number;
  },
): GuildActionCheck {
  if (!context.unlocked) return { available: false, reason: context.guildLockReason || '战队功能尚未解锁' };
  if (!context.inGuild) return { available: false, reason: '未加入战队' };
  if (context.remainTimes <= 0) return { available: false, reason: '今日已达捐献上限' };
  if (times <= 0 || times > context.remainTimes) {
    return { available: false, reason: `超过今日剩余捐献次数（剩余 ${context.remainTimes} 次）` };
  }
  const cost = row.costNum * times;
  const have = row.type === 2 ? context.diamond : context.coin;
  const costName = row.type === 2 ? '钻石' : row.type === 1 ? '金币' : `资源#${row.type}`;
  if (cost > have) return { available: false, reason: `${costName}不足（需要 ${cost}，当前 ${have}）` };
  return { available: true };
}

/**
 * 某个账号快照的整个战队模块视图。`panels` 是保存的 `PanelData`：
 * `DownCmdGuildInfo` 来自主页批处理，`DownCmdGuildDetail` 和 `DownCmdGuildBossInfo`
 * 来自战队刷新。
 */
export function guildView(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
  now: number,
): AccountGuild {
  const root = recordOf(index);
  const counts = stageCounts(tables, parseStageState(recordOf(root.playerPo).stageState));
  const showLock = systemLock(tables, SYSTEM_UNLOCK.GuildShow, counts);
  const openLock = systemLock(tables, SYSTEM_UNLOCK.GuildOpen, counts);
  const unlocked = !showLock.locked && !openLock.locked;
  const lockReason = showLock.locked ? showLock.tip : openLock.locked ? openLock.tip : '';
  const { info, guildId, inGuild } = guildInfoOf(panels);
  const playerPo = recordOf(root.playerPo);
  const coin = num(playerPo.m1);
  const diamond = num(playerPo.m2);

  const contributes: AccountGuildContributeOption[] = Object.values(tables.guild.contributes)
    .sort((left, right) => left.type - right.type)
    .map((row) => {
      const server = listOf(info.contributeData)
        .map((entry) => recordOf(entry))
        .find((entry) => num(entry.type, -1) === row.type);
      const used = num(server?.count, 0);
      const remainTimes = row.limitNum <= 0 ? 0 : Math.max(0, row.limitNum - used);
      const context = { unlocked, guildLockReason: lockReason, inGuild, remainTimes, coin, diamond };
      return {
        type: row.type,
        name: row.name || `捐献 #${row.type}`,
        costNum: row.costNum,
        limitNum: row.limitNum,
        used,
        remainTimes,
        addGuildExp: row.addGuildExp,
        rewardsText: [rewardsText(row.rewards), row.addGuildExp > 0 ? `战队经验值+${row.addGuildExp}` : '']
          .filter((part) => part !== '')
          .join(' · '),
        single: contributeReason(row, 1, context),
        all: contributeReason(row, remainTimes, context),
      };
    });

  if (!unlocked || !inGuild) {
    return {
      unlocked,
      ...(lockReason === '' ? {} : { lockReason }),
      inGuild,
      guild: null,
      boss: null,
      contributes,
      serverNow: now,
    };
  }

  const detail = guildDetailOf(panels, info);
  const level = num(detail.level, num(info.level, 0));
  const maxLevel = Object.values(tables.guild.levels).reduce((max, row) => Math.max(max, row.level), 0);
  const levelRow = tables.guild.levels[String(level)];
  const guild: AccountGuildInfo = {
    id: guildId,
    name: text(detail.name),
    shortName: text(detail.shortName),
    level,
    exp: num(detail.exp, num(info.exp, 0)),
    maxExp: levelRow?.exp ?? 0,
    levelMax: maxLevel > 0 && level >= maxLevel,
    memberNum: num(detail.memberNum, 0),
    memberMaxNum: levelRow?.memberMaxNum ?? 0,
    declaration: text(detail.declaration),
    notice: text(detail.notice),
    coin: num(info.coin, 0),
    title: num(info.title, 0),
  };

  const bossUnlock = systemLock(tables, SYSTEM_UNLOCK.GuildBoss, counts);
  const bossPanel = recordOf(panels.DownCmdGuildBossInfo);
  const bossInfo = recordOf(bossPanel.bossInfo);
  const loaded = bossInfo.bossId !== undefined && bossInfo.bossId !== null && bossInfo.bossId !== '';
  const bossPlayer =
    Object.keys(recordOf(bossPanel.bossPlayerInfo)).length > 0
      ? recordOf(bossPanel.bossPlayerInfo)
      : recordOf(info.bossInfo);

  const bossId = num(bossInfo.bossId, 0);
  const activityId = text(bossInfo.activityId);
  const bossBattleOverTime = num(bossInfo.bossBattleOverTime, -1);
  const bossRefreshTime = num(bossInfo.bossRefreshTime, -1);
  const canChallengeTime = num(bossInfo.canChallengeTime, -1);
  const chosenEquipIds = numberList(bossInfo.chosenEquipIds);
  const bossDamage = num(bossPlayer.bossDamage, 0);
  const dailyDmgMax = num(bossPlayer.dailyDmgMax, num(bossPlayer.bossMaxDamage, 0));
  const weekDmgMax = num(bossPlayer.weekDmgMax, num(bossPlayer.bossMaxDamage, 0));
  const bossChallengeTimes = num(bossPlayer.bossChallengeTimes, 0);
  const bossCurStage = num(bossPlayer.bossCurStage, 0);
  const bossCurHpPercent = num(bossPlayer.bossCurHpPercent, 0);
  const dailyRewardGainedIds = numberList(bossPlayer.dailyRewardGainedIds);
  const stageRewardGainedIds = numberList(bossPlayer.stageRewardGainedIds);
  const maxStageId = tables.guild.stageRewards.reduce((max, row) => Math.max(max, row.stage), 0);
  const stageMax =
    bossCurStage > maxStageId || (bossCurStage === maxStageId && maxStageId > 0 && bossCurHpPercent >= 100);
  const challengeRemainTimes = Math.max(0, tables.guild.constants.dailyChallengeTotalTimes - bossChallengeTimes);
  const canBattle = loaded && bossBattleOverTime > 0 && now < bossBattleOverTime;
  const canChallenge = loaded && now >= canChallengeTime;

  const card = tables.guild.sweepCard;
  let cardCount = 0;
  let cardItemId: number | undefined;
  if (card !== null) {
    for (const raw of listOf(root.items)) {
      const item = recordOf(raw);
      if (num(item.type, -1) !== card.sortId) continue;
      if (num(item.sd_id, -1) !== card.itemId) continue;
      if (num(item.quality, -1) !== card.star) continue;
      if (num(item.level, -1) !== card.level) continue;
      const count = num(item.count, num(item.num, 0));
      if (count <= 0) continue;
      cardCount = count;
      const id = num(item.id, 0);
      if (id > 0) cardItemId = id;
      break;
    }
  }
  const cardNeed = tables.guild.constants.sweepConsumptionNum || 1;
  const percent = tables.guild.constants.guildBossSweepPercent;
  const weekEstimate = percent > 0 ? Math.floor((weekDmgMax * percent) / 100) : 0;
  const todayEstimate = dailyDmgMax;
  const estimate = Math.max(weekEstimate, todayEstimate);
  const isWeekHigher = weekEstimate > todayEstimate;

  let sweepCheck: GuildActionCheck;
  if (!unlocked) sweepCheck = { available: false, reason: lockReason || '战队功能尚未解锁' };
  else if (!inGuild) sweepCheck = { available: false, reason: '未加入战队' };
  else if (bossUnlock.locked) sweepCheck = { available: false, reason: bossUnlock.tip || '战队BOSS未解锁' };
  else if (!loaded) sweepCheck = { available: false, reason: '还没有拉取战队BOSS信息，请刷新' };
  else if (!canBattle) sweepCheck = { available: false, reason: '当前不在战队BOSS挑战时间内' };
  else if (!canChallenge) sweepCheck = { available: false, reason: '还没到可挑战时间' };
  else if (weekDmgMax <= 0)
    sweepCheck = { available: false, reason: '本周还没有对战队BOSS造成伤害，先挑战一次才能扫荡' };
  else if (challengeRemainTimes <= 0) sweepCheck = { available: false, reason: '今日挑战次数已用完' };
  else if (cardCount < cardNeed)
    sweepCheck = { available: false, reason: `扫荡卡不足（需要 ${cardNeed}，当前 ${cardCount}）` };
  else if (cardItemId === undefined) sweepCheck = { available: false, reason: '背包里找不到扫荡卡' };
  else sweepCheck = { available: true };

  const dailyGained = new Set(dailyRewardGainedIds);
  let lastDamage = 0;
  const dailyRewards: AccountGuildBossDailyReward[] = [];
  for (const row of tables.guild.dailyRewards) {
    const previous = lastDamage;
    lastDamage = row.damage;
    const gain = dailyGained.has(row.id);
    const progress =
      bossDamage <= previous ? 0 : bossDamage >= row.damage ? 1 : (bossDamage - previous) / (row.damage - previous);
    let judgment: ClaimJudgement;
    if (bossUnlock.locked) judgment = { verdict: 'locked', reason: bossUnlock.tip || '战队BOSS未解锁' };
    else if (!loaded) judgment = { verdict: 'unknown', reason: '还没有拉取战队BOSS信息，请刷新' };
    else if (gain) judgment = { verdict: 'claimed' };
    else if (progress >= 1) judgment = { verdict: 'claimable' };
    else judgment = { verdict: 'incomplete', reason: `今日伤害 ${bossDamage}/${row.damage}` };
    dailyRewards.push({
      id: row.id,
      damage: row.damage,
      lastDamage: previous,
      progress,
      gain,
      rewardsText: rewardsText(row.rewards),
      judgment,
    });
  }
  const anyDailyClaimable = dailyRewards.some((row) => row.judgment.verdict === 'claimable');
  const dailyRewardAction: GuildActionCheck = anyDailyClaimable
    ? { available: true }
    : bossUnlock.locked
      ? { available: false, reason: bossUnlock.tip || '战队BOSS未解锁' }
      : !loaded
        ? { available: false, reason: '还没有拉取战队BOSS信息，请刷新' }
        : dailyRewards.every((row) => row.gain)
          ? { available: false, reason: '每日伤害奖励已领取' }
          : { available: false, reason: '还没有达到可领取的伤害档位' };

  const stageGained = new Set(stageRewardGainedIds);
  const stageEntries = tables.guild.stageRewards.map((row) => {
    const gain = stageGained.has(row.stage);
    const canGain = !gain && (bossCurStage > row.stage || stageMax);
    let judgment: ClaimJudgement;
    if (bossUnlock.locked) judgment = { verdict: 'locked', reason: bossUnlock.tip || '战队BOSS未解锁' };
    else if (!loaded) judgment = { verdict: 'unknown', reason: '还没有拉取战队BOSS信息，请刷新' };
    else if (gain) judgment = { verdict: 'claimed' };
    else if (canGain) judgment = { verdict: 'claimable' };
    else
      judgment = {
        verdict: 'incomplete',
        reason: `当前进度 第${bossCurStage}阶段 ${bossCurHpPercent}%`,
      };
    return {
      row,
      canGain,
      item: {
        stage: row.stage,
        stageName: row.stageName || `第${row.stage}阶段`,
        damage: row.damage,
        gain,
        rewardsText: rewardsText(row.rewards),
        judgment,
      } satisfies AccountGuildBossStageReward,
    };
  });
  const stageRewards = stageEntries
    .slice()
    .sort((left, right) => {
      const leftCanGain = left.canGain ? 1 : 0;
      const rightCanGain = right.canGain ? 1 : 0;
      if (leftCanGain !== rightCanGain) return rightCanGain - leftCanGain;
      const leftInProgress = !stageMax && bossCurStage > left.row.stage ? 1 : 0;
      const rightInProgress = !stageMax && bossCurStage > right.row.stage ? 1 : 0;
      if (leftInProgress !== rightInProgress) return rightInProgress - leftInProgress;
      const leftGain = left.item.gain ? 1 : 0;
      const rightGain = right.item.gain ? 1 : 0;
      if (leftGain !== rightGain) return leftGain - rightGain;
      return left.row.stage - right.row.stage;
    })
    .map((entry) => entry.item);
  const anyStageClaimable = stageRewards.some((row) => row.judgment.verdict === 'claimable');
  const stageRewardAction: GuildActionCheck = anyStageClaimable
    ? { available: true }
    : bossUnlock.locked
      ? { available: false, reason: bossUnlock.tip || '战队BOSS未解锁' }
      : !loaded
        ? { available: false, reason: '还没有拉取战队BOSS信息，请刷新' }
        : stageRewards.every((row) => row.gain)
          ? { available: false, reason: '阶段奖励已领取' }
          : { available: false, reason: '还没有可以领取的阶段奖励' };

  const boss: AccountGuildBoss = {
    unlocked: !bossUnlock.locked,
    ...(bossUnlock.locked ? { lockReason: bossUnlock.tip || '战队BOSS未解锁' } : {}),
    loaded,
    bossId,
    activityId,
    bossBattleOverTime,
    bossRefreshTime,
    canChallengeTime,
    chosenEquipIds,
    bossDamage,
    dailyDmgMax,
    weekDmgMax,
    bossChallengeTimes,
    bossCurStage,
    bossCurHpPercent,
    challengeRemainTimes,
    dailyRewardGainedIds,
    stageRewardGainedIds,
    maxStageId,
    stageMax,
    canBattle,
    canChallenge,
    sweep: {
      ...sweepCheck,
      cardCount,
      cardNeed,
      ...(cardItemId === undefined ? {} : { cardItemId }),
      weekEstimate,
      todayEstimate,
      estimate,
      isWeekHigher,
      percent,
    },
    dailyRewards,
    stageRewards,
    dailyRewardAction,
    stageRewardAction,
  };

  return {
    unlocked: true,
    inGuild: true,
    guild,
    boss,
    contributes,
    serverNow: now,
  };
}

/** 将服务器的 `gainRewardIds` 加入每日或阶段 BOSS 奖励的已领取列表。 */
export function applyGuildBossReward(
  panels: Record<string, unknown>,
  type: number,
  gainRewardIds: readonly number[],
): void {
  const field = type === 1 ? 'dailyRewardGainedIds' : 'stageRewardGainedIds';
  const holders = bossPlayerHolders(panels);
  for (const holder of holders) {
    const merged = new Set([...numberList(holder[field]), ...gainRewardIds]);
    holder[field] = [...merged];
  }
}

/** 将 `DownCmdGuildBossSweep` 应用到保存的 BOSS 玩家数据，并从背包扣除扫荡卡。 */
export function applyGuildBossSweep(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
  response: Record<string, unknown>,
): void {
  const holders = bossPlayerHolders(panels);
  const fields: Array<[string, string[]]> = [
    ['bossDamage', ['bossDamage']],
    ['bossChallengeTimes', ['bossChallengeTimes']],
    ['bossCurStage', ['bossCurStage']],
    ['bossCurHpPercent', ['bossCurHpPercent']],
    ['dailyDmgMax', ['dailyDmgMax', 'bossMaxDamage']],
    ['weekDmgMax', ['weekDmgMax', 'bossMaxDamage']],
  ];
  for (const holder of holders) {
    for (const [target, sources] of fields) {
      for (const source of sources) {
        if (response[source] !== undefined) {
          holder[target] = response[source];
          break;
        }
      }
    }
  }
  const card = tables.guild.sweepCard;
  const root = isRecord(index) ? index : undefined;
  const items = root === undefined ? undefined : root.items;
  if (card === null || !Array.isArray(items)) return;
  const need = tables.guild.constants.sweepConsumptionNum || 1;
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
  const left = Math.max(0, num(item.count, num(item.num, 0)) - need);
  if (left <= 0) items.splice(position, 1);
  else item.count = left;
}

/** 应用 `DownCmdGuildContribute`：次数、战队币/等级/经验，以及支付的金币/钻石。 */
export function applyGuildContribute(
  tables: GameTables,
  index: unknown,
  panels: Record<string, unknown>,
  type: number,
  times: number,
  response: Record<string, unknown>,
): void {
  const row = tables.guild.contributes[String(type)];
  const root = isRecord(index) ? index : undefined;
  if (row !== undefined && root !== undefined) {
    const playerPo = isRecord(root.playerPo) ? root.playerPo : undefined;
    if (playerPo !== undefined) {
      if (type === 1) playerPo.m1 = Math.max(0, num(playerPo.m1) - row.costNum * times);
      if (type === 2) playerPo.m2 = Math.max(0, num(playerPo.m2) - row.costNum * times);
    }
  }
  const info = isRecord(recordOf(panels.DownCmdGuildInfo).info)
    ? (recordOf(panels.DownCmdGuildInfo).info as Record<string, unknown>)
    : undefined;
  if (info !== undefined) {
    if (response.coin !== undefined) info.coin = response.coin;
    const contributes = Array.isArray(info.contributeData) ? info.contributeData : [];
    const existing = contributes.map((entry) => recordOf(entry)).find((entry) => num(entry.type, -1) === type);
    const count = num(response.count, num(existing?.count, 0) + times);
    if (existing !== undefined) existing.count = count;
    else contributes.push({ type, count });
    info.contributeData = contributes;
  }
  const detail = recordOf(recordOf(recordOf(panels.DownCmdGuildDetail).info).guildInfo);
  if (Object.keys(detail).length > 0) {
    if (response.level !== undefined) detail.level = response.level;
    if (response.exp !== undefined) detail.exp = response.exp;
  }
}
