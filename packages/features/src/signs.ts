// 签到奖励：新手 7 日签到（`SevenSign`，`DownCmdNewbieBonusInfo`）、每日累计登录签到
// （`ContinueSign`，`DownCmdDailyBonusInfo`）以及累计登录天数宝箱。
// 规则与 `SignMgr` / `SignData` / `PopupSevenSign` / `PopupContinueSign` /
// `TreasureSignItem` 一致：只有客户端会发送对应请求时才判为可领取。
// 领取时新手/每日签到把所有可领天数放在一个请求里，累计宝箱每个宝箱各自发一个请求。

import { itemText } from './daily.ts';
import type { DailyClaimResult, DailySend } from './daily.ts';
import type { GameTables, ItemRef } from './game-tables.ts';
import { bodyOf, type PanelData } from './main-page.ts';
import { NoPacing, type Pacing } from './pacing.ts';
import type { ClaimJudgement } from './rewards.ts';
import { SYSTEM_UNLOCK, systemLock, type StageCounts } from './unlock.ts';

/** 签到配置的一行渲染后的视图。 */
export interface SignDayView {
  day: number;
  rewards: string;
  judgment: ClaimJudgement;
}

/** 新手 / 每日签到的一组：一次领取可领的全部天数。 */
export interface SignGroupView {
  /** 服务器下发的当前签到天数（`days`）。 */
  currentDay: number;
  /** 已领取的天（`gainDays`）。 */
  gainedDays: number[];
  /** 一键领取时要发送的天数（1 起；客户端只领取这些）。 */
  claimDays: number[];
  detail: string;
  judgment: ClaimJudgement;
  days: SignDayView[];
}

/** 累计天数宝箱：每个宝箱的本地累计天数（`dayId + curTotalDays - totalPeriodSize`）。 */
export interface SignChestView {
  day: number;
  rewards: string;
  judgment: ClaimJudgement;
}

export interface SignTotalView {
  totalDays: number;
  curTotalDays: number;
  totalPeriodSize: number;
  detail: string;
  chests: SignChestView[];
}

export interface AccountSigns {
  newbie: SignGroupView;
  daily: SignGroupView;
  total: SignTotalView;
}

/** 一次签到领取对应的请求；由管理端/自动领取共用。 */
export type SignClaimKey = { kind: 'newbie' } | { kind: 'daily' } | { kind: 'total'; day: number };

export interface SignClaimData {
  panels: PanelData;
  counts: StageCounts;
}

const CLAIMABLE: ClaimJudgement = { verdict: 'claimable' };
const CLAIMED: ClaimJudgement = { verdict: 'claimed' };
const unknown = (reason: string): ClaimJudgement => ({ verdict: 'unknown', reason });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function numberList(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => num(entry, Number.NaN)).filter((entry) => Number.isFinite(entry));
}

function rewardsText(items: readonly ItemRef[]): string {
  return items.length === 0 ? '—' : items.map(itemText).join(' · ');
}

function panelOf(panels: PanelData, name: string): Record<string, unknown> | undefined {
  const panel = panels[name];
  return isRecord(panel) ? panel : undefined;
}

/** 一组天数奖励的门控判定：锁定、缺面板、已领、可领、未解锁。 */
function groupDays(
  rows: readonly { day: number; rewards: ItemRef[] }[],
  info: Record<string, unknown> | undefined,
  lock: { locked: boolean; tip: string },
  label: string,
): {
  currentDay: number;
  gainedDays: number[];
  claimDays: number[];
  judgment: ClaimJudgement;
  days: SignDayView[];
} {
  if (lock.locked) {
    const judgment: ClaimJudgement = { verdict: 'locked', reason: lock.tip || `${label}尚未解锁` };
    return {
      currentDay: 0,
      gainedDays: [],
      claimDays: [],
      judgment,
      days: rows.map((row) => ({ day: row.day, rewards: rewardsText(row.rewards), judgment })),
    };
  }
  if (info === undefined) {
    const judgment = unknown(`服务器没有下发${label}数据`);
    return {
      currentDay: 0,
      gainedDays: [],
      claimDays: [],
      judgment,
      days: rows.map((row) => ({ day: row.day, rewards: rewardsText(row.rewards), judgment })),
    };
  }
  const currentDay = num(info.days);
  const gainedDays = numberList(info.gainDays);
  const gained = new Set(gainedDays);
  const claimDays: number[] = [];
  const days: SignDayView[] = rows.map((row) => {
    const rewards = rewardsText(row.rewards);
    if (gained.has(row.day)) return { day: row.day, rewards, judgment: CLAIMED };
    if (row.day <= currentDay) {
      claimDays.push(row.day);
      return { day: row.day, rewards, judgment: CLAIMABLE };
    }
    return {
      day: row.day,
      rewards,
      judgment: { verdict: 'incomplete', reason: `第 ${row.day} 天解锁（当前第 ${currentDay} 天）` },
    };
  });
  const judgment: ClaimJudgement =
    claimDays.length > 0
      ? CLAIMABLE
      : currentDay > 0
        ? { verdict: 'claimed', reason: `今日的${label}已领取` }
        : { verdict: 'incomplete', reason: '当前没有可领取的天数' };
  return { currentDay, gainedDays, claimDays, judgment, days };
}

/**
 * 该账号的签到视图，读取 `DownCmdNewbieBonusInfo` 与 `DownCmdDailyBonusInfo`，
 * 以及从配置表提取的签到奖励。没有对应面板或功能锁定时判为 unknown / locked，绝不领取。
 */
export function signViews(tables: GameTables, panels: PanelData, counts: StageCounts): AccountSigns {
  const newbieLock = systemLock(tables, SYSTEM_UNLOCK.SevenSign, counts);
  const dailyLock = systemLock(tables, SYSTEM_UNLOCK.ContinueSign, counts);
  const newbieInfo = panelOf(panels, 'DownCmdNewbieBonusInfo');
  const dailyInfo = panelOf(panels, 'DownCmdDailyBonusInfo');

  const newbie = groupDays(tables.signs.newbie, newbieInfo, newbieLock, '新手签到');
  const dailyGroup = groupDays(tables.signs.daily, dailyInfo, dailyLock, '每日签到');

  const totalDays = num(dailyInfo?.totalDays);
  const curTotalDays = num(dailyInfo?.curTotalDays);
  const totalPeriodSize = num(dailyInfo?.totalPeriodSize);
  const gainTotalDays = numberList(dailyInfo?.gainTotalDays);
  // 没有签到记录时服务器会把 curTotalDays / totalDays 都下发为 0（totalPeriodSize 仍为 10），
  // 直接相减会得到负的宝箱天数并向服务端发送非法 day（65 参数异常）；起始偏移至少为 0。
  const offset = Math.max(0, curTotalDays - totalPeriodSize);
  const gainedTotal = new Set(gainTotalDays);
  const totalLockJudgment: ClaimJudgement = dailyLock.locked
    ? { verdict: 'locked', reason: dailyLock.tip || '每日签到尚未解锁' }
    : unknown('服务器没有下发每日签到数据');
  const chests: SignChestView[] = tables.signs.dailyTotal.map((row) => {
    const day = row.day + offset;
    const rewards = rewardsText(row.rewards);
    if (dailyLock.locked || dailyInfo === undefined) {
      return { day, rewards, judgment: totalLockJudgment };
    }
    if (gainedTotal.has(day)) return { day, rewards, judgment: CLAIMED };
    if (day > 0 && totalDays > 0 && day <= totalDays) return { day, rewards, judgment: CLAIMABLE };
    return { day, rewards, judgment: { verdict: 'incomplete', reason: `累计 ${totalDays}/${day} 天` } };
  });

  const newbieRows = tables.signs.newbie.length;
  const dailyRows = tables.signs.daily.length;
  const newbieDetail =
    newbieRows === 0 || newbieLock.locked || newbieInfo === undefined
      ? ''
      : newbie.currentDay > newbieRows && newbie.gainedDays.length >= newbieRows
        ? `全部 ${newbieRows} 天已领取`
        : `第 ${Math.min(newbie.currentDay, newbieRows)} 天 · 已领 ${newbie.gainedDays.length}/${newbieRows} 天`;
  const dailyDetail =
    dailyRows === 0 || dailyLock.locked || dailyInfo === undefined
      ? ''
      : `第 ${dailyGroup.currentDay} 天 · 已签 ${dailyGroup.gainedDays.length}/${dailyRows} 天`;
  return {
    newbie: {
      currentDay: newbie.currentDay,
      gainedDays: newbie.gainedDays,
      claimDays: newbie.claimDays,
      detail: newbieDetail,
      judgment: newbie.judgment,
      days: newbie.days,
    },
    daily: {
      currentDay: dailyGroup.currentDay,
      gainedDays: dailyGroup.gainedDays,
      claimDays: dailyGroup.claimDays,
      detail: dailyDetail,
      judgment: dailyGroup.judgment,
      days: dailyGroup.days,
    },
    total: {
      totalDays,
      curTotalDays,
      totalPeriodSize,
      detail: dailyLock.locked || dailyInfo === undefined ? '' : `累计登录 ${totalDays} 天`,
      chests,
    },
  };
}

/** 某个签到入口当前的判定（用于领取前检查与错误提示）。 */
export function signJudgement(signs: AccountSigns, key: SignClaimKey): ClaimJudgement {
  if (key.kind === 'newbie') return signs.newbie.judgment;
  if (key.kind === 'daily') return signs.daily.judgment;
  return signs.total.chests.find((chest) => chest.day === key.day)?.judgment ?? unknown('这个累计宝箱不在列表里');
}

export function signClaimable(signs: AccountSigns, key: SignClaimKey): boolean {
  return signJudgement(signs, key).verdict === 'claimable';
}

/**
 * 客户端为签到 `key` 发送的请求：`SignMgr.sendGainRewardRequestData` →
 * `UpCmdGainNewbieBonus { days }`、`sendGainDailyBonusRequestData` →
 * `UpCmdGainDailyBonus { days }`、`sendGainTotalDailyBonusRequestData` →
 * `UpCmdGainTotalDailyBonus { day }`。调用方需先检查可领取。
 */
export async function claimSign(
  tables: GameTables,
  key: SignClaimKey,
  data: SignClaimData,
  send: DailySend,
  pacing: Pacing = new NoPacing(),
): Promise<DailyClaimResult[]> {
  const results: DailyClaimResult[] = [];
  const step = async (cmd: string, input: Record<string, unknown>): Promise<void> => {
    await pacing.wait();
    const response = await send(cmd, input);
    results.push({ cmd, input, response });
  };
  const signs = signViews(tables, data.panels, data.counts);
  if (!signClaimable(signs, key)) throw new Error(`sign claim not available: ${JSON.stringify(key)}`);
  if (key.kind === 'newbie') {
    await step('UpCmdGainNewbieBonus', { days: signs.newbie.claimDays });
  } else if (key.kind === 'daily') {
    await step('UpCmdGainDailyBonus', { days: signs.daily.claimDays });
  } else {
    await step('UpCmdGainTotalDailyBonus', { day: key.day });
  }
  return results;
}

/**
 * 按客户端的处理器更新保存的面板：
 * `DownCmdGainNewbieBonus` → `setSevenSignData`（`days` / `gainDays`）；
 * `DownCmdGainDailyBonus` / `DownCmdGainTotalDailyBonus` → `refreshContinueSignData`
 * （`days` / `gainDays` / `totalDays` / `curTotalDays` / `gainTotalDays`）。
 */
export function applySignClaim(key: SignClaimKey, results: readonly DailyClaimResult[], panels: PanelData): void {
  const last = results.at(-1);
  if (last === undefined) return;
  const body = bodyOf(last.response);
  const merge = (name: string, fields: readonly string[], fallback: () => void): void => {
    const old = isRecord(panels[name]) ? { ...panels[name] } : {};
    let touched = false;
    for (const field of fields) {
      if (field in body) {
        old[field] = body[field];
        touched = true;
      }
    }
    if (!touched) fallback();
    panels[name] = old;
  };
  const inputDays = numberList(results.at(-1)?.input.days);
  if (key.kind === 'newbie') {
    merge('DownCmdNewbieBonusInfo', ['days', 'gainDays'], () => {
      const old = isRecord(panels.DownCmdNewbieBonusInfo) ? { ...panels.DownCmdNewbieBonusInfo } : {};
      const gained = new Set(numberList(old.gainDays));
      for (const day of inputDays) gained.add(day);
      old.gainDays = [...gained];
      panels.DownCmdNewbieBonusInfo = old;
    });
    return;
  }
  const fields = ['days', 'gainDays', 'totalDays', 'curTotalDays', 'totalPeriodSize', 'gainTotalDays'];
  if (key.kind === 'daily') {
    merge('DownCmdDailyBonusInfo', fields, () => {
      const old = isRecord(panels.DownCmdDailyBonusInfo) ? { ...panels.DownCmdDailyBonusInfo } : {};
      const gained = new Set(numberList(old.gainDays));
      for (const day of inputDays) gained.add(day);
      old.gainDays = [...gained];
      panels.DownCmdDailyBonusInfo = old;
    });
    return;
  }
  merge('DownCmdDailyBonusInfo', fields, () => {
    const old = isRecord(panels.DownCmdDailyBonusInfo) ? { ...panels.DownCmdDailyBonusInfo } : {};
    const gained = new Set(numberList(old.gainTotalDays));
    gained.add(key.day);
    old.gainTotalDays = [...gained];
    panels.DownCmdDailyBonusInfo = old;
  });
}
