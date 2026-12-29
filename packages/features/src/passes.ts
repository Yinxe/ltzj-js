// 奖励模块的活跃度以及战令视图与领取：每日任务
// 活跃度及其阶段奖励，以及主页批处理已经带有状态的战令
// （活跃战令、7日战令、漫游/竞速/克敌战令、装备/光辉/原晶战令、裂隙远征令）。
// 每一行都根据服务器下发的数据和配置表判定；
// 只发出真实客户端自身按钮会发出的请求。

import type { GameResponse } from '@ltzj/protocol';
import type { GameTables, ItemRef } from './game-tables.ts';
import type { DailyData, DailySend, DailyClaimResult } from './daily.ts';
import { itemText } from './daily.ts';
import { bodyOf, type PanelData } from './main-page.ts';
import { convertStringToTimestamp } from './notice.ts';
import { NoPacing, type Pacing } from './pacing.ts';
import type { ClaimJudgement } from './rewards.ts';
import { SYSTEM_UNLOCK, systemLock, type StageCounts } from './unlock.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}
function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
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
  return typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : '';
}
function flag(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}
const CLAIMABLE: ClaimJudgement = { verdict: 'claimable' };
const CLAIMED: ClaimJudgement = { verdict: 'claimed' };
const unknown = (reason: string): ClaimJudgement => ({ verdict: 'unknown', reason });
const notPurchased = (reason: string): ClaimJudgement => ({ verdict: 'notPurchased', reason });

const startMs = (value: string): number => convertStringToTimestamp(value) * 1000;
function beforeStart(value: string, now: number): boolean {
  const ms = startMs(value);
  return ms > 0 && now < ms;
}
function afterEnd(value: string, now: number): boolean {
  const ms = startMs(value);
  return ms > 0 && now >= ms;
}

function rewardsText(items: readonly ItemRef[], option?: number): string {
  const parts: string[] = [];
  if (items.length > 0) parts.push(items.map(itemText).join(' · '));
  if (option !== undefined && option > 0) parts.push(`自选奖励 #${option}`);
  return parts.length === 0 ? '—' : parts.join(' · ');
}

// ── 活跃度 ────────────────────────────────────────────────────────────────────

export interface ActivityTaskView {
  type: number;
  name: string;
  desc: string;
  progress: number;
  max: number;
  /** 每次完成获得的活跃度。 */
  value: number;
}

export interface ActivityStageView {
  /** 阶段映射的键；即 `UpCmdGainDailyTaskReward.index` 的取值。 */
  index: number;
  threshold: number;
  rewards: string;
  /** `DailyTaskStageState`：0 可领取，1 已领取，-1 未知。 */
  state: number;
  judgment: ClaimJudgement;
}

export interface ActivityRewardData {
  /** 当前活跃度：所有任务的 `curNum * valuePerTime` 之和。 */
  value: number;
  max: number;
  tasks: ActivityTaskView[];
  stages: ActivityStageView[];
}

/** `DailyTaskMgr`：每日活跃度任务来自 `dailyTaskPo.nums`，阶段状态来自 `flags`。 */
export function activityRewards(tables: GameTables, index: unknown): ActivityRewardData {
  const root = isRecord(index) ? index : {};
  const po = isRecord(root.dailyTaskPo) ? root.dailyTaskPo : undefined;
  const counts = new Map<number, number>();
  if (po !== undefined) {
    for (const piece of text(po.nums).split(',')) {
      if (piece.trim() === '') continue;
      const [typeText, countText] = piece.split('-');
      const type = num(typeText, NaN);
      const count = num(countText, NaN);
      if (Number.isFinite(type) && Number.isFinite(count)) counts.set(type, count);
    }
  }
  const tasks: ActivityTaskView[] = tables.dailyTasks.tasks.map((row) => ({
    type: row.type,
    name: row.name,
    desc: row.desc,
    progress: counts.get(row.type) ?? 0,
    max: row.max,
    value: row.value,
  }));
  let value = 0;
  for (const task of tasks) value += task.progress * task.value;
  const max = tables.dailyTasks.stages.reduce((highest, stage) => Math.max(highest, stage.threshold), 0);
  const flags = po === undefined ? [] : text(po.flags).split(',');
  const stages: ActivityStageView[] = tables.dailyTasks.stages.map((stage, i) => {
    const raw = flags[i];
    const parsed = raw === undefined || raw.trim() === '' ? NaN : Number.parseInt(raw, 10);
    const state = Number.isFinite(parsed) ? parsed : -1;
    const rewards =
      [
        ...(stage.rewards.length > 0 ? [stage.rewards.map(itemText).join(' · ')] : []),
        ...(stage.coin > 0 ? [`金币×${stage.coin}`] : []),
        ...(stage.diamond > 0 ? [`钻石×${stage.diamond}`] : []),
      ].join(' · ') || '—';
    let judgment: ClaimJudgement;
    if (po === undefined) judgment = unknown('服务器没有下发每日任务进度（dailyTaskPo）');
    else if (state === 1) judgment = CLAIMED;
    else if (state !== 0) judgment = unknown('服务器没有说明该活跃度阶段的状态');
    else if (value < stage.threshold)
      judgment = { verdict: 'incomplete', reason: `活跃度 ${value}/${stage.threshold}` };
    else judgment = CLAIMABLE;
    return { index: i, threshold: stage.threshold, rewards, state, judgment };
  });
  return { value, max, tasks, stages };
}

// ── 基金 / 战令 ──────────────────────────────────────────────────────────────

export interface PassCellView {
  /** `free` / `ordinary` / `advanced` / `paid`. */
  tier: string;
  tierName: string;
  rewards: string;
  judgment: ClaimJudgement;
  /** 当该单元格可单独领取时的领取键（活跃战令的逐节点点击）。 */
  key?: string;
}

export interface PassLevelView {
  id: number;
  threshold: number;
  unlocked: boolean;
  cells: PassCellView[];
}

export interface PassTaskView {
  id: number;
  name: string;
  desc: string;
  progress?: number;
  max?: number;
  rewards: string;
  judgment: ClaimJudgement;
  /** 客户端一次性领取所有可领任务时共用的快速领取键。 */
  key?: string;
}

export interface PassClaimView {
  key: string;
  label: string;
  judgment: ClaimJudgement;
}

export interface BattlePassView {
  key: string;
  kind: 'fuel' | 'monthly' | 'daily' | 'catchUp' | 'multiTower';
  name: string;
  detail: string;
  active: boolean;
  levels: PassLevelView[];
  tasks: PassTaskView[];
  claims: PassClaimView[];
}

/** 单元格判定的辅助函数：`reasonFor` 构造 `locked` / `ended` / `notStarted` 判定。 */
function gateReason(
  tables: GameTables,
  counts: StageCounts,
  unlockId: number,
  start: string,
  end: string,
  now: number,
  label: string,
): ClaimJudgement | undefined {
  if (unlockId > 0) {
    const lock = systemLock(tables, unlockId, counts);
    if (lock.locked) return { verdict: 'locked', reason: `${label}：${lock.tip}` };
  }
  if (beforeStart(start, now)) return { verdict: 'notStarted', reason: `${start} 开启` };
  if (afterEnd(end, now)) return { verdict: 'ended', reason: `${end} 已结束` };
  return undefined;
}

function fuelPasses(tables: GameTables, data: DailyData): BattlePassView[] {
  const panel = data.panels.DownCmdFuelFundInfo;
  const out: BattlePassView[] = [];
  for (const activity of tables.passes.fuel.activities) {
    const rows = tables.passes.fuel.levels[String(activity.id)] ?? [];
    const matches = panel !== undefined && num(panel.activityId, -1) === activity.id;
    const level = matches ? num(panel.level) : 0;
    const cost = matches ? num(panel.cost) : 0;
    const freeGain = matches ? num(panel.freeGainLevel) : 0;
    const ordinaryGain = matches ? num(panel.ordinaryGainLevel) : 0;
    const advancedGain = matches ? num(panel.advancedGainLevel) : 0;
    const ordinaryBuy = matches && flag(panel.ordinaryBuy);
    const advancedBuy = matches && flag(panel.advancedBuy);
    const lock = gateReason(
      tables,
      data.counts,
      activity.unlockId,
      activity.startTime,
      activity.endTime,
      data.now,
      activity.name,
    );
    const missing =
      lock === undefined && !matches ? unknown('服务器没有下发这个战令的进度（DownCmdFuelFundInfo）') : undefined;
    const gate = lock ?? missing;
    let pendingOption = false;
    let anyClaimable = false;
    const levels: PassLevelView[] = rows.map((row) => {
      const unlocked = matches && cost >= row.progress;
      const make = (
        tier: string,
        tierName: string,
        items: ItemRef[],
        option: number | undefined,
        claimed: boolean,
        available: boolean,
      ): PassCellView => {
        let judgment: ClaimJudgement;
        if (gate !== undefined) judgment = gate;
        else if (claimed) judgment = CLAIMED;
        else if (!available) judgment = notPurchased(tier === 'free' ? '未达成' : `未购买${tierName}`);
        else if (!unlocked) judgment = { verdict: 'incomplete', reason: `消耗 ${cost}/${row.progress}` };
        else if (option !== undefined && option > 0) {
          pendingOption = true;
          judgment = unknown(`需要选择自选奖励 #${option}，控制台无法确认选择`);
        } else {
          anyClaimable = true;
          judgment = CLAIMABLE;
        }
        return { tier, tierName, rewards: rewardsText(items, option), judgment };
      };
      const freeCell = make('free', '免费', row.free, row.freeOption, row.id <= freeGain, true);
      const ordinaryCell = make(
        'ordinary',
        '高级补给',
        row.ordinary,
        row.ordinaryOption,
        row.id <= ordinaryGain,
        ordinaryBuy,
      );
      const advancedCell = make(
        'advanced',
        '豪华补给',
        row.advanced,
        row.advancedOption,
        row.id <= advancedGain,
        advancedBuy,
      );
      return { id: row.id, threshold: row.progress, unlocked, cells: [freeCell, ordinaryCell, advancedCell] };
    });
    const claims: PassClaimView[] = [];
    if (gate !== undefined) {
      claims.push({ key: `fuel:${activity.id}`, label: '一键领取战令奖励', judgment: gate });
    } else if (pendingOption) {
      claims.push({
        key: `fuel:${activity.id}`,
        label: '一键领取战令奖励',
        judgment: unknown('有自选奖励需要在客户端选择，控制台无法确认选择'),
      });
    } else if (anyClaimable) {
      claims.push({ key: `fuel:${activity.id}`, label: '一键领取战令奖励', judgment: CLAIMABLE });
    }
    const status =
      gate !== undefined
        ? gate.verdict === 'ended'
          ? '已结束'
          : gate.verdict === 'notStarted'
            ? '未开始'
            : gate.verdict === 'locked'
              ? '未解锁'
              : '无进度'
        : `Lv.${level}/${rows.length} · 消耗 ${cost}`;
    out.push({
      key: `fuel:${activity.id}`,
      kind: 'fuel',
      name: activity.name,
      detail: `${activity.startTime} ~ ${activity.endTime} · ${status}${ordinaryBuy ? ' · 已购高级补给' : ''}${advancedBuy ? ' · 已购豪华补给' : ''}`,
      active: gate === undefined,
      levels,
      tasks: [],
      claims,
    });
  }
  return out;
}

function monthlyPass(tables: GameTables, data: DailyData): BattlePassView | undefined {
  const fund = recordOf(data.panels.DownCmdFundMonthlyInfo?.fundMonthly);
  const phaseId = num(fund.id, 0);
  if (phaseId <= 0) return undefined;
  const rows = tables.passes.monthly[String(phaseId)];
  if (rows === undefined) return undefined;
  const name = tables.fundMonthlyValue.find((entry) => entry.phaseId === phaseId)?.name ?? '活跃战令';
  const progress = num(fund.num);
  const isBuy = num(fund.status) === 1;
  const nodes = new Map<number, Record<string, unknown>>();
  for (const node of listOf(fund.nodes)) nodes.set(num(node.id, -1), node);
  const levels: PassLevelView[] = rows.map((row) => {
    const node = nodes.get(row.id);
    const unlocked = node !== undefined;
    const freeClaim = node !== undefined && num(node.freeStatus, -1) === 0;
    const paidClaim = node !== undefined && isBuy && num(node.status, -1) === 0;
    const freeClaimed = node !== undefined && num(node.freeStatus, -1) === 1;
    const paidClaimed = node !== undefined && num(node.status, -1) === 1;
    const optionProblem = paidClaim && row.ordinaryOption !== undefined;
    const key = `monthly:${phaseId}:${row.id}`;
    const freeJudgment: ClaimJudgement = !unlocked
      ? { verdict: 'incomplete', reason: `进度 ${progress}/${row.progress}` }
      : freeClaimed
        ? CLAIMED
        : freeClaim
          ? optionProblem
            ? unknown('同一节点的自选奖励需要选择，客户端会先要求选择')
            : CLAIMABLE
          : unknown('服务器没有说明该节点的免费奖励状态');
    const paidJudgment: ClaimJudgement = !isBuy
      ? notPurchased('未购买豪华战令')
      : !unlocked
        ? { verdict: 'incomplete', reason: `进度 ${progress}/${row.progress}` }
        : paidClaimed
          ? CLAIMED
          : paidClaim
            ? optionProblem
              ? unknown(`需要选择自选奖励 #${row.ordinaryOption}，控制台无法确认选择`)
              : CLAIMABLE
            : unknown('服务器没有说明该节点的付费奖励状态');
    const claimKey = unlocked && (freeClaim || paidClaim) && !optionProblem ? key : undefined;
    const freeCell: PassCellView = {
      tier: 'free',
      tierName: '免费',
      rewards: rewardsText(row.free),
      judgment: freeJudgment,
      ...(claimKey !== undefined && freeJudgment.verdict === 'claimable' ? { key: claimKey } : {}),
    };
    const paidCell: PassCellView = {
      tier: 'ordinary',
      tierName: '豪华战令',
      rewards: rewardsText(row.ordinary, row.ordinaryOption),
      judgment: paidJudgment,
      ...(claimKey !== undefined && paidJudgment.verdict === 'claimable' ? { key: claimKey } : {}),
    };
    return { id: row.id, threshold: row.progress, unlocked, cells: [freeCell, paidCell] };
  });
  return {
    key: `monthly:${phaseId}`,
    kind: 'monthly',
    name,
    detail: `第${phaseId}期 · 进度 ${progress} · ${isBuy ? '已购买' : '未购买'}`,
    active: true,
    levels,
    tasks: [],
    claims: [],
  };
}

function dailyFundPass(tables: GameTables, data: DailyData): BattlePassView | undefined {
  const fund = recordOf(data.panels.DownCmdFundDailyInfo?.fundDaily);
  const phaseId = num(fund.id, 0);
  if (phaseId <= 0) return undefined;
  const rows = tables.passes.daily.levels[String(phaseId)];
  if (rows === undefined) return undefined;
  const window = tables.passes.daily.phases[String(phaseId)];
  const gate =
    window === undefined
      ? undefined
      : beforeStart(window.dtStart, data.now)
        ? { verdict: 'notStarted' as const, reason: `${window.dtStart} 开启` }
        : afterEnd(window.dtEnd, data.now)
          ? { verdict: 'ended' as const, reason: `${window.dtEnd} 已结束` }
          : undefined;
  const ordinaryBuy = flag(fund.ordinaryBuy);
  const advancedBuy = flag(fund.advancedBuy);
  const day = num(fund.day);
  const serverNodes = listOf(fund.nodes);
  const nodes = new Map<number, Record<string, unknown>>();
  serverNodes.forEach((node, index) => {
    nodes.set(num(node.id, index), node);
  });
  let pendingOption = false;
  let anyClaimable = false;
  const levels: PassLevelView[] = rows.map((row, rowIndex) => {
    const node = nodes.get(row.id) ?? serverNodes[rowIndex];
    const unlocked = day >= row.id || node !== undefined;
    const decide = (
      status: unknown,
      available: boolean,
      option: number | undefined,
      tierName: string,
    ): ClaimJudgement => {
      if (gate !== undefined) return gate;
      if (!unlocked || node === undefined)
        return { verdict: 'incomplete', reason: `第 ${row.id} 天解锁（当前第 ${day} 天）` };
      if (!available) return notPurchased(tierName === '免费' ? '未达成' : `未购买${tierName}`);
      if (num(status, -1) === 1) return CLAIMED;
      if (num(status, -1) !== 0) return unknown('服务器没有说明该档位的领取状态');
      if (option !== undefined && option > 0) {
        pendingOption = true;
        return unknown(`需要选择自选奖励 #${option}，控制台无法确认选择`);
      }
      anyClaimable = true;
      return CLAIMABLE;
    };
    const cells: PassCellView[] = [
      {
        tier: 'free',
        tierName: '免费',
        rewards: rewardsText(row.free, row.freeOption),
        judgment: decide(node?.freeStatus, true, row.freeOption, '免费'),
      },
      {
        tier: 'ordinary',
        tierName: '高级补给',
        rewards: rewardsText(row.ordinary, row.ordinaryOption),
        judgment: decide(node?.ordinaryStatus, ordinaryBuy, row.ordinaryOption, '高级补给'),
      },
      {
        tier: 'advanced',
        tierName: '豪华补给',
        rewards: rewardsText(row.advanced, row.advancedOption),
        judgment: decide(node?.advancedStatus, advancedBuy, row.advancedOption, '豪华补给'),
      },
    ];
    return { id: row.id, threshold: row.id, unlocked, cells };
  });
  const name = window?.name ?? '7日战令';
  const claims: PassClaimView[] = [];
  if (gate !== undefined) {
    claims.push({ key: `daily:${phaseId}`, label: `一键领取${name}奖励`, judgment: gate });
  } else if (pendingOption) {
    claims.push({
      key: `daily:${phaseId}`,
      label: `一键领取${name}奖励`,
      judgment: unknown('有自选奖励需要在客户端选择，控制台无法确认选择'),
    });
  } else if (anyClaimable) {
    claims.push({ key: `daily:${phaseId}`, label: `一键领取${name}奖励`, judgment: CLAIMABLE });
  }
  return {
    key: `daily:${phaseId}`,
    kind: 'daily',
    name,
    detail: `第${phaseId}期 · 第 ${day} 天${ordinaryBuy ? ' · 已购高级补给' : ''}${advancedBuy ? ' · 已购豪华补给' : ''}`,
    active: gate === undefined,
    levels,
    tasks: [],
    claims,
  };
}

const CATCH_UP_TYPES: Record<number, string> = { 0: '装备战令', 1: '光辉战令', 2: '原晶战令' };

function catchUpPasses(tables: GameTables, data: DailyData): BattlePassView[] {
  const out: BattlePassView[] = [];
  for (const fund of listOf(data.panels.DownCmdCatchUpFundInfo?.funds)) {
    const type = num(fund.type, -1);
    const phaseId = num(fund.phaseId, -1);
    if (type < 0 || phaseId < 0) continue;
    const progress = num(fund.progress);
    const isBuy = num(fund.status) === 1;
    const configFund = tables.passes.catchUp.funds.find((entry) => entry.type === type && entry.phaseId === phaseId);
    const name = configFund?.name ?? CATCH_UP_TYPES[type] ?? `类型${type}战令`;
    const lock =
      configFund !== undefined && configFund.unlockId > 0
        ? systemLock(tables, configFund.unlockId, data.counts)
        : undefined;
    const gate: ClaimJudgement | undefined = lock?.locked
      ? { verdict: 'locked', reason: `${name}：${lock.tip}` }
      : undefined;
    const configs = tables.passes.catchUp.nodes.filter((entry) => entry.type === type && entry.phaseId === phaseId);
    const nodeMap = new Map<number, Record<string, unknown>>();
    for (const node of listOf(fund.nodes)) nodeMap.set(num(node.id, -1), node);
    let pendingNodeOption = false;
    let anyNodeClaimable = false;
    const levels: PassLevelView[] = configs.map((row) => {
      const node = nodeMap.get(row.id);
      const unlocked = row.cond <= progress;
      const freeClaim = unlocked && node !== undefined && num(node.freeStatus, -1) === 0;
      const freeClaimed = node !== undefined && num(node.freeStatus, -1) === 1;
      const paidClaim = unlocked && isBuy && node !== undefined && num(node.status, -1) === 0;
      const paidClaimed = node !== undefined && num(node.status, -1) === 1;
      const optionProblem = paidClaim && row.option !== undefined && row.option > 0;
      if (optionProblem) pendingNodeOption = true;
      if (freeClaim) anyNodeClaimable = true;
      if (paidClaim && !optionProblem) anyNodeClaimable = true;
      const freeJudgment: ClaimJudgement =
        gate !== undefined
          ? gate
          : node === undefined
            ? unknown('服务器没有下发这个节点（DownCmdCatchUpFundInfo）')
            : freeClaimed
              ? CLAIMED
              : freeClaim
                ? CLAIMABLE
                : unlocked
                  ? unknown('服务器没有说明该节点的免费奖励状态')
                  : { verdict: 'incomplete', reason: `进度 ${progress}/${row.cond}` };
      const paidJudgment: ClaimJudgement =
        gate !== undefined
          ? gate
          : node === undefined
            ? unknown('服务器没有下发这个节点（DownCmdCatchUpFundInfo）')
            : !isBuy
              ? notPurchased('未购买该基金')
              : paidClaimed
                ? CLAIMED
                : paidClaim
                  ? optionProblem
                    ? unknown(`需要选择自选奖励 #${row.option}，控制台无法确认选择`)
                    : CLAIMABLE
                  : unlocked
                    ? unknown('服务器没有说明该节点的付费奖励状态')
                    : { verdict: 'incomplete', reason: `进度 ${progress}/${row.cond}` };
      const cells: PassCellView[] = [
        { tier: 'free', tierName: '免费', rewards: rewardsText(row.free), judgment: freeJudgment },
        { tier: 'ordinary', tierName: '付费', rewards: rewardsText(row.bonus, row.option), judgment: paidJudgment },
      ];
      return { id: row.id, threshold: row.cond, unlocked, cells };
    });

    const tasks: PassTaskView[] = [];
    let pendingTaskOption = false;
    let anyTaskClaimable = false;
    const taskKey = `catchUp:${type}:${phaseId}:tasks`;
    for (const raw of listOf(fund.tasks)) {
      const taskId = num(raw.taskId, -1);
      if (taskId < 0) continue;
      const config = tables.passes.catchUp.tasks[String(taskId)];
      const status = num(raw.status, -1);
      const optionProblem = status === 0 && config?.option !== undefined && config.option > 0;
      if (optionProblem) pendingTaskOption = true;
      let judgment: ClaimJudgement;
      if (gate !== undefined) judgment = gate;
      else if (status === 2) judgment = CLAIMED;
      else if (status === 1)
        judgment = {
          verdict: 'incomplete',
          reason: config === undefined ? '进度未完成' : `进度 ${num(raw.progress)}/${config.max}`,
        };
      else if (status === 0) {
        if (optionProblem) judgment = unknown(`需要选择自选奖励 #${config?.option}，控制台无法确认选择`);
        else {
          anyTaskClaimable = true;
          judgment = CLAIMABLE;
        }
      } else judgment = unknown('服务器没有说明这个任务的状态');
      tasks.push({
        id: taskId,
        name: config?.name ?? `任务 #${taskId}`,
        desc: config?.desc ?? '',
        progress: num(raw.progress),
        max: config?.max,
        rewards: rewardsText(config?.rewards ?? [], config?.option),
        judgment,
        ...(judgment.verdict === 'claimable' ? { key: taskKey } : {}),
      });
    }

    const claims: PassClaimView[] = [];
    const nodesKey = `catchUp:${type}:${phaseId}:nodes`;
    if (gate !== undefined) {
      claims.push({ key: nodesKey, label: '一键领取节点奖励', judgment: gate });
    } else if (pendingNodeOption) {
      claims.push({
        key: nodesKey,
        label: '一键领取节点奖励',
        judgment: unknown('有自选奖励需要在客户端选择，控制台无法确认选择'),
      });
    } else if (anyNodeClaimable) {
      claims.push({ key: nodesKey, label: '一键领取节点奖励', judgment: CLAIMABLE });
    }
    if (gate !== undefined) {
      claims.push({ key: taskKey, label: '一键领取任务奖励', judgment: gate });
    } else if (anyTaskClaimable) {
      claims.push({ key: taskKey, label: '一键领取任务奖励', judgment: CLAIMABLE });
    } else if (pendingTaskOption) {
      claims.push({
        key: taskKey,
        label: '一键领取任务奖励',
        judgment: unknown('有自选奖励需要在客户端选择，控制台无法确认选择'),
      });
    }

    out.push({
      key: `catchUp:${type}:${phaseId}`,
      kind: 'catchUp',
      name,
      detail: `进度 ${progress} · ${isBuy ? '已购买' : '未购买'}`,
      active: gate === undefined,
      levels,
      tasks,
      claims,
    });
  }
  return out;
}

function multiTowerPass(tables: GameTables, data: DailyData): BattlePassView | undefined {
  const panel = data.panels.DownCmdMultiTowerFundInfo;
  if (panel === undefined) return undefined;
  const phaseId = num(panel.phaseId ?? panel.id, 0);
  if (phaseId <= 0) return undefined;
  const activity = tables.multiTowerFundActivity.find((entry) => entry.id === phaseId);
  if (activity === undefined) return undefined;
  const rows = tables.passes.multiTower.levels[String(activity.levelsId)];
  if (rows === undefined) return undefined;
  const gate = gateReason(
    tables,
    data.counts,
    SYSTEM_UNLOCK.MultiTower,
    activity.startTime,
    activity.endTime,
    data.now,
    '裂隙远征令',
  );
  const level = num(panel.level);
  const exp = num(panel.exp);
  const isBuy = num(panel.paid) === 1;
  const freeGain = new Set(
    (Array.isArray(panel.freeGainLevels) ? panel.freeGainLevels : []).map((value) => num(value, -1)),
  );
  const paidGain = new Set(
    (Array.isArray(panel.paidGainLevels) ? panel.paidGainLevels : []).map((value) => num(value, -1)),
  );
  let anyClaimable = false;
  const levels: PassLevelView[] = rows.map((row) => {
    const unlocked = row.level <= level;
    const freeClaimed = freeGain.has(row.level);
    const freeClaimable = unlocked && !freeClaimed && gate === undefined;
    if (freeClaimable) anyClaimable = true;
    const paidClaimed = paidGain.has(row.level);
    const paidClaimable = unlocked && isBuy && !paidClaimed && gate === undefined;
    if (paidClaimable) anyClaimable = true;
    const freeJudgment: ClaimJudgement =
      gate !== undefined
        ? gate
        : !unlocked
          ? { verdict: 'incomplete', reason: `等级 ${level}/${row.level}` }
          : freeClaimed
            ? CLAIMED
            : CLAIMABLE;
    const paidJudgment: ClaimJudgement =
      gate !== undefined
        ? gate
        : !isBuy
          ? notPurchased('未购买豪华远征令')
          : !unlocked
            ? { verdict: 'incomplete', reason: `等级 ${level}/${row.level}` }
            : paidClaimed
              ? CLAIMED
              : CLAIMABLE;
    return {
      id: row.level,
      threshold: row.exp,
      unlocked,
      cells: [
        { tier: 'free', tierName: '免费', rewards: rewardsText(row.free), judgment: freeJudgment },
        { tier: 'ordinary', tierName: '豪华远征令', rewards: rewardsText(row.paid), judgment: paidJudgment },
      ],
    };
  });
  const tasks: PassTaskView[] = (activity.taskIds ?? []).map((taskId) => {
    const config = tables.passes.multiTower.tasks[String(taskId)];
    return {
      id: taskId,
      name: config?.name ?? `任务 #${taskId}`,
      desc: config?.desc ?? '',
      max: config?.max,
      rewards: rewardsText(config?.rewards ?? []),
      judgment: {
        verdict: 'unsupported',
        reason: '远征令任务达成后自动累计远征进度值，不在奖励中心领取',
      } as ClaimJudgement,
    };
  });
  const claims: PassClaimView[] = [];
  if (gate !== undefined) {
    claims.push({ key: `multiTower:${phaseId}`, label: '一键领取远征令奖励', judgment: gate });
  } else if (anyClaimable) {
    claims.push({ key: `multiTower:${phaseId}`, label: '一键领取远征令奖励', judgment: CLAIMABLE });
  }
  return {
    key: `multiTower:${phaseId}`,
    kind: 'multiTower',
    name: '裂隙远征令',
    detail: `${activity.startTime} ~ ${activity.endTime} · Lv.${level} · 远征进度值 ${exp}${isBuy ? ' · 已购买' : ''}`,
    active: gate === undefined,
    levels,
    tasks,
    claims,
  };
}

/** 奖励模块针对账号当前快照显示的所有活跃度 / 战令视图。 */
export function passRewards(tables: GameTables, data: DailyData): BattlePassView[] {
  const out: BattlePassView[] = [...fuelPasses(tables, data)];
  const monthly = monthlyPass(tables, data);
  if (monthly !== undefined) out.push(monthly);
  const daily = dailyFundPass(tables, data);
  if (daily !== undefined) out.push(daily);
  out.push(...catchUpPasses(tables, data));
  const multiTower = multiTowerPass(tables, data);
  if (multiTower !== undefined) out.push(multiTower);
  return out;
}

// ── 领取 ──────────────────────────────────────────────────────────────────────

/** 某个战令领取键对应的客户端请求，按顺序排列（调用方已先检查门控）。 */
export async function claimPass(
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
  const parts = key.split(':');
  const kind = parts[0];
  switch (kind) {
    case 'fuel': {
      const id = Number(parts[1]);
      const panel = data.panels.DownCmdFuelFundInfo;
      if (panel === undefined || num(panel.activityId, -1) !== id) throw new Error('战令活动未开启');
      // `PopupFuelFund.onBtnClaimClick` → `FuelFundMgr.claimRewards`：固定档位由请求本身发放；
      // 只有自选档位需要在 `nodes` 中选择。
      const rows = tables.passes.fuel.levels[String(id)] ?? [];
      const level = num(panel.level);
      const freeGain = num(panel.freeGainLevel);
      const ordinaryGain = num(panel.ordinaryGainLevel);
      const advancedGain = num(panel.advancedGainLevel);
      const ordinaryBuy = flag(panel.ordinaryBuy);
      const advancedBuy = flag(panel.advancedBuy);
      for (const row of rows) {
        if (row.id > level) continue;
        if (row.id > freeGain && row.freeOption !== undefined)
          throw new Error('需要选择自选奖励的档位无法在控制台领取');
        if (ordinaryBuy && row.id > ordinaryGain && row.ordinaryOption !== undefined)
          throw new Error('需要选择自选奖励的档位无法在控制台领取');
        if (advancedBuy && row.id > advancedGain && row.advancedOption !== undefined)
          throw new Error('需要选择自选奖励的档位无法在控制台领取');
      }
      await step('UpCmdFuelFundGain', { nodes: [] });
      break;
    }
    case 'monthly': {
      const phaseId = Number(parts[1]);
      const nodeId = Number(parts[2]);
      const fund = recordOf(data.panels.DownCmdFundMonthlyInfo?.fundMonthly);
      if (num(fund.id, -1) !== phaseId) throw new Error('活跃战令不在这个阶段');
      const node = listOf(fund.nodes).find((entry) => num(entry.id, -1) === nodeId);
      if (node === undefined) throw new Error('这个节点还没有解锁');
      const row = (tables.passes.monthly[String(phaseId)] ?? []).find((entry) => entry.id === nodeId);
      const isBuy = num(fund.status) === 1;
      const freeBonus = num(node.freeStatus, -1) === 0;
      const bonus = isBuy && num(node.status, -1) === 0;
      if (bonus && row?.ordinaryOption !== undefined) throw new Error('需要选择自选奖励，控制台无法确认选择');
      if (!freeBonus && !bonus) throw new Error('这个节点没有可领取的奖励');
      await step('UpCmdFundMonthlyGain', {
        phaseId,
        nodes: [{ id: nodeId, freeBonus, bonus, option: { id: -1, index: 0, groupId: 0 } }],
      });
      break;
    }
    case 'daily': {
      const phaseId = Number(parts[1]);
      const fund = recordOf(data.panels.DownCmdFundDailyInfo?.fundDaily);
      if (num(fund.id, -1) !== phaseId) throw new Error('7日战令不在这个阶段');
      const rows = tables.passes.daily.levels[String(phaseId)] ?? [];
      const nodes = rows.map((row) => {
        const optionRewards: Array<{ id: number; index: number; groupId: number }> = [];
        for (const [items, option] of [
          [row.free, row.freeOption],
          [row.ordinary, row.ordinaryOption],
          [row.advanced, row.advancedOption],
        ] as const) {
          if (items.length > 0) optionRewards.push({ id: -1, index: -1, groupId: -1 });
          else if (option !== undefined) throw new Error('需要选择自选奖励，控制台无法确认选择');
        }
        return { id: row.id, optionRewards };
      });
      await step('UpCmdFundDailyGain', { phaseId, nodes });
      break;
    }
    case 'catchUp': {
      const type = Number(parts[1]);
      const phaseId = Number(parts[2]);
      const what = parts[3];
      const fund = listOf(data.panels.DownCmdCatchUpFundInfo?.funds).find(
        (entry) => num(entry.type, -1) === type && num(entry.phaseId, -1) === phaseId,
      );
      if (fund === undefined) throw new Error('这个追赶战令不存在');
      const progress = num(fund.progress);
      const isBuy = num(fund.status) === 1;
      if (what === 'nodes') {
        const configs = tables.passes.catchUp.nodes.filter((entry) => entry.type === type && entry.phaseId === phaseId);
        const nodeMap = new Map(listOf(fund.nodes).map((entry) => [num(entry.id, -1), entry]));
        const nodes: Array<{ id: number; freeBonus: boolean; bonus: boolean; options: unknown[] }> = [];
        for (const row of configs) {
          const node = nodeMap.get(row.id);
          if (node === undefined || row.cond > progress) continue;
          const freeBonus = num(node.freeStatus, -1) === 0;
          const bonus = isBuy && num(node.status, -1) === 0;
          if (!freeBonus && !bonus) continue;
          if (bonus && row.option !== undefined) throw new Error('需要选择自选奖励，控制台无法确认选择');
          nodes.push({ id: row.id, freeBonus, bonus, options: [] });
        }
        if (nodes.length === 0) throw new Error('没有可领取的节点奖励');
        await step('UpCmdCatchUpFundGain', { type, phaseId, nodes });
      } else if (what === 'tasks') {
        const tasks: Array<{ id: number; options: unknown[] }> = [];
        for (const raw of listOf(fund.tasks)) {
          const taskId = num(raw.taskId, -1);
          if (taskId < 0 || num(raw.status, -1) !== 0) continue;
          const config = tables.passes.catchUp.tasks[String(taskId)];
          if (config?.option !== undefined) continue;
          tasks.push({ id: taskId, options: [] });
        }
        if (tasks.length === 0) throw new Error('没有可领取的任务奖励');
        await step('UpCmdCatchUpFundGainTask', { type, phaseId, tasks });
      } else {
        throw new Error(`not a catch-up fund claim: "${key}"`);
      }
      break;
    }
    case 'multiTower': {
      const phaseId = Number(parts[1]);
      const panel = data.panels.DownCmdMultiTowerFundInfo;
      if (panel === undefined || num(panel.phaseId ?? panel.id, -1) !== phaseId)
        throw new Error('裂隙远征令不在这个阶段');
      const activity = tables.multiTowerFundActivity.find((entry) => entry.id === phaseId);
      const rows = activity === undefined ? undefined : tables.passes.multiTower.levels[String(activity.levelsId)];
      if (rows === undefined) throw new Error('没有这个远征令配置');
      const level = num(panel.level);
      const isBuy = num(panel.paid) === 1;
      const freeGain = new Set(
        (Array.isArray(panel.freeGainLevels) ? panel.freeGainLevels : []).map((value) => num(value, -1)),
      );
      const paidGain = new Set(
        (Array.isArray(panel.paidGainLevels) ? panel.paidGainLevels : []).map((value) => num(value, -1)),
      );
      const nodes = rows
        .filter((row) => row.level <= level)
        .map((row) => ({ level: row.level, free: !freeGain.has(row.level), paid: isBuy && !paidGain.has(row.level) }))
        .filter((node) => node.free || node.paid);
      if (nodes.length === 0) throw new Error('没有可领取的远征令奖励');
      await step('UpCmdMultiTowerFundGain', { phaseId, nodes });
      break;
    }
    default:
      throw new Error(`not a pass item: "${key}"`);
  }
  return results;
}

/** 将客户端处理器对这些响应的处理应用到保存的 panels/index 上，原地修改。 */
export function applyPassClaim(
  _tables: GameTables,
  key: string,
  results: readonly DailyClaimResult[],
  panels: PanelData,
  _index: Record<string, unknown>,
): void {
  const last = results.at(-1);
  if (last === undefined) return;
  const body = bodyOf(last.response);
  const parts = key.split(':');
  switch (parts[0]) {
    case 'fuel': {
      // `FuelFundMgr.handleResponse(DownCmdFuelFundGain)`：`applyFundUpdate(t.data)`
      panels.DownCmdFuelFundInfo = body;
      break;
    }
    case 'monthly': {
      const phaseId = Number(parts[1]);
      const nodeId = Number(parts[2]);
      const fund = recordOf(panels.DownCmdFundMonthlyInfo?.fundMonthly);
      if (num(fund.id, -1) !== phaseId) break;
      const sent = recordOf(last.input.nodes && Array.isArray(last.input.nodes) ? last.input.nodes[0] : {});
      const node = listOf(fund.nodes).find((entry) => num(entry.id, -1) === nodeId);
      if (node === undefined) break;
      if (flag(sent.freeBonus)) node.freeStatus = 1;
      if (flag(sent.bonus)) node.status = 1;
      break;
    }
    case 'daily': {
      // `FundDailyMgr.handleResponse(DownCmdFundDailyGain)`：`refreshFundItemData(e.fundDaily)`
      if (isRecord(body.fundDaily)) panels.DownCmdFundDailyInfo = { fundDaily: body.fundDaily };
      break;
    }
    case 'catchUp': {
      const type = Number(parts[1]);
      const phaseId = Number(parts[2]);
      const what = parts[3];
      const fund = listOf(panels.DownCmdCatchUpFundInfo?.funds).find(
        (entry) => num(entry.type, -1) === type && num(entry.phaseId, -1) === phaseId,
      );
      if (fund === undefined) break;
      if (what === 'nodes') {
        // `CatchUpFundMgr.handleResponse(DownCmdCatchUpFundGain)`：`refreshNodesState(request.data.nodes)`
        const sentNodes = Array.isArray(last.input.nodes) ? last.input.nodes.map(recordOf) : [];
        for (const sent of sentNodes) {
          const node = listOf(fund.nodes).find((entry) => num(entry.id, -1) === num(sent.id, -1));
          if (node === undefined) continue;
          if (flag(sent.freeBonus)) node.freeStatus = 1;
          if (flag(sent.bonus)) node.status = 1;
        }
      } else if (what === 'tasks') {
        // `DownCmdCatchUpFundGainTask`：响应中的任务携带新的进度/状态。
        if (Array.isArray(body.tasks)) {
          for (const got of listOf(body.tasks)) {
            const taskId = num(got.taskId ?? got.id, -1);
            const task = listOf(fund.tasks).find((entry) => num(entry.taskId, -1) === taskId);
            if (task === undefined) continue;
            if ('progress' in got) task.progress = got.progress;
            if ('status' in got) task.status = got.status;
            if ('targetDetail' in got) task.targetDetail = got.targetDetail;
          }
        } else {
          const sentTasks = Array.isArray(last.input.tasks) ? last.input.tasks.map(recordOf) : [];
          for (const sent of sentTasks) {
            const task = listOf(fund.tasks).find((entry) => num(entry.taskId, -1) === num(sent.id, -1));
            if (task !== undefined) task.status = 2;
          }
        }
        if (typeof body.progress === 'number') fund.progress = body.progress;
      }
      break;
    }
    case 'multiTower': {
      const panel = panels.DownCmdMultiTowerFundInfo;
      if (panel === undefined) break;
      if (Array.isArray(body.freeGainLevels)) panel.freeGainLevels = body.freeGainLevels;
      if (Array.isArray(body.paidGainLevels)) panel.paidGainLevels = body.paidGainLevels;
      if (typeof body.level === 'number') panel.level = body.level;
      if (typeof body.exp === 'number') panel.exp = body.exp;
      break;
    }
    default:
      break;
  }
}
