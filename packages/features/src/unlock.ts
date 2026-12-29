// `StageData` 和 `SystemUnlockMgr`：游戏用于控制功能开放的唯一依据——
// 玩家在剧情（以及英雄）关卡中推进到了哪里。`playerPo.stageState` 表示玩家所在位置；
// `cfg_system-unlock_data` 表示每个功能在哪个 "关卡 N" 开放。
// 服务器也检查同样的内容：对锁定功能的请求会以状态 172「功能尚未解锁」应答。

import type { GameTables, StageMode } from './game-tables.ts';

/** `SystemUnlockType`. */
export const SYSTEM_UNLOCK_TYPE = { NormalStage: 0, HeroStage: 1 } as const;

/** 领取门控和主页请求会查询的 `SystemUnlock` id（`CloverEnums.ts`）。 */
export const SYSTEM_UNLOCK = {
  Mars: 1200,
  PeriodicGift: 3200,
  MoonGift: 3500,
  ProcurementStation: 5840,
  SoloTower: 5700,
  EnergyGift: 5950,
  /** 寻宝. */
  Treasure: 501,
  /** 星际探索，即闲置奖励。 */
  IdleBonus: 2000,
  /** 转盘. */
  Wheel: 2400,
  /** 十年集结. */
  DecadeUnite: 2700,
  /** 星辉兑换. */
  SEquipShop: 5000,
  /** 超维商店基金。 */
  StoreFundHero: 4909,
  /** 带 `SystemUnlock` 守卫的主页 `*Info` 请求。 */
  Wishlist: 3900,
  Protospar: 4000,
  HyperBoss: 4200,
  SpecialTreasure: 4400,
  SpringDiscount: 4501,
  FestivalSignBonus: 4502,
  FestivalGatherCard: 4503,
  PilotTreasure: 4504,
  PilotPotential: 4600,
  EquipPresetEndless: 4900,
  SkinCenter: 4905,
  ExchangeShop: 4907,
  DailyWelfare: 4908,
  MultiTowerFestival: 5250,
  MultiTower: 5260,
  GalaxyBattle: 5300,
  StarsGate: 5400,
  GuildShow: 5600,
  GuildOpen: 5601,
  GuildCreate: 5602,
  /** 战队BOSS征讨. */
  GuildBoss: 5603,
  UltimateWeaponShow: 5710,
  UltimateWeapon: 5711,
  SlotMachineTreasure: 5810,
  FoolsSpec: 5830,
  SecondaryPassword: 6010,
  SevenSign: 2900,
  ContinueSign: 3000,
  SignActivity: 3600,
  Pilot: 102,
  StageHeroMode: 207,
  EndlessMode: 201,
  /** 关卡扫荡（`UpCmdSweep` / `UpCmdBossSweep` 的入口校验，通过关卡 24 开启）。 */
  StageSweep: 208,
  /** BOSS 模式入口。 */
  StageBoss: 206,
  /** 活动关卡（Period）入口（通过关卡 16 开启）。 */
  StagePeriod: 205,
  /** 活动关卡闪击（多倍挑战，非扫荡，通过关卡 72 开启）。 */
  StageMultiActivity: 210,
  /** 闯关模式快速扫荡入口（通过关卡 64 开启）。 */
  QuickSweepNormal: 4700,
  /** 英雄难度快速扫荡入口（通过英雄难度关卡 8 开启）。 */
  QuickSweepHero: 4701,
} as const;

/** 玩家所在位置：`playerPo.stageState` 的格式为 `"<stage>-<sub-stage>"`，两者都从 0 开始（`15-7`）。 */
export interface StageProgress {
  stage: number;
  subStage: number;
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isInteger(value) ? value : undefined;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value);
  return undefined;
}

/** `DownCmdIndex`：`stageState.split("-")`；其他任何内容都表示游戏起点，与客户端一致。 */
export function parseStageState(stageState: unknown): StageProgress {
  const [stage, subStage] = typeof stageState === 'string' ? stageState.split('-') : [];
  return { stage: Math.max(0, num(stage) ?? 0), subStage: Math.max(0, num(subStage) ?? 0) };
}

/**
 * `StageData.handleStageInitialization`：玩家已到达的小关数量，从第一个数到当前小关（含）——
 * 提示中称为「关卡 N」的那个数。
 */
export function subStageNum(mode: StageMode, progress: StageProgress): number {
  const last = Math.min(mode.ids.length - 1, progress.stage);
  let count = 0;
  for (let index = 0; index <= last; index++) {
    const subStages = mode.subStages[String(mode.ids[index])];
    if (subStages === undefined) continue;
    for (let subStage = 0; subStage < subStages; subStage++) {
      count += 1;
      if (index === progress.stage && subStage === progress.subStage) break;
    }
  }
  // 超过该模式的最后一个关卡（客户端的 `o.length < e + 1`）
  if (mode.ids.length < progress.stage + 1) count += 1;
  return count;
}

/** 玩家的两个关卡计数器：从 1 开始，与 `subStageNum` 的计数一致。 */
export interface StageCounts {
  normal: number;
  hero: number;
}

export function stageCounts(tables: GameTables, progress: StageProgress): StageCounts {
  return {
    normal: subStageNum(tables.stages.normal, progress),
    hero: subStageNum(tables.stages.hero, progress),
  };
}

export interface LockReason {
  /** `SystemUnlock` 名称；构建版枚举没有名称时为数字。 */
  system: string;
  locked: boolean;
  /** `tipContent`：用游戏自己的措辞说明原因。没有锁定时为空。 */
  tip: string;
}

const UNLOCKED: LockReason = { system: '', locked: false, tip: '' };

/**
 * `SystemUnlockMgr.getSystemLockReason`：当玩家当前小关（从 0 开始）低于该行的最小值，
 * 或高于为正的最大值时锁定。没有对应行的功能永不锁定。
 * （未建模 `EndlessWorldPvp` 关于无尽最高分的额外规则。）
 */
export function systemLock(tables: GameTables, system: number, counts: StageCounts): LockReason {
  const row = tables.systemUnlock[String(system)];
  if (row === undefined) return UNLOCKED;
  const current = (row.type === SYSTEM_UNLOCK_TYPE.HeroStage ? counts.hero : counts.normal) - 1;
  const locked = current < row.min || (row.max > 0 && current > row.max);
  return { system: row.name, locked, tip: locked ? row.tip : '' };
}
