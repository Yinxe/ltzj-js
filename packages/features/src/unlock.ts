// `StageData` and `SystemUnlockMgr`: the one thing the game gates features on — how far the player
// has got in the story (and hero) stages. `playerPo.stageState` says where the player is;
// `cfg_system-unlock_data` says which "关卡 N" every function opens at. The server checks the same
// thing: a request for a locked function is answered with state 172 「功能尚未解锁」.

import type { GameTables, StageMode } from './game-tables.ts';

/** `SystemUnlockType`. */
export const SYSTEM_UNLOCK_TYPE = { NormalStage: 0, HeroStage: 1 } as const;

/** The `SystemUnlock` ids the claim gate and main-page requests ask about (`CloverEnums.ts`). */
export const SYSTEM_UNLOCK = {
  Mars: 1200,
  PeriodicGift: 3200,
  MoonGift: 3500,
  ProcurementStation: 5840,
  SoloTower: 5700,
  EnergyGift: 5950,
  /** 寻宝. */
  Treasure: 501,
  /** 星际探索, the idle bonus. */
  IdleBonus: 2000,
  /** 转盘. */
  Wheel: 2400,
  /** 十年集结. */
  DecadeUnite: 2700,
  /** 星辉兑换. */
  SEquipShop: 5000,
  /** The 超维 store fund. */
  StoreFundHero: 4909,
  /** Main-page `*Info` requests with a `SystemUnlock` guard. */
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
  SignActivity: 3600,
  Pilot: 102,
  StageHeroMode: 207,
  EndlessMode: 201,
} as const;

/** Where the player is: `playerPo.stageState` is `"<stage>-<sub-stage>"`, both 0-based (`15-7`). */
export interface StageProgress {
  stage: number;
  subStage: number;
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isInteger(value) ? value : undefined;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value);
  return undefined;
}

/** `DownCmdIndex`: `stageState.split("-")`; anything else is the start of the game, as in the client. */
export function parseStageState(stageState: unknown): StageProgress {
  const [stage, subStage] = typeof stageState === 'string' ? stageState.split('-') : [];
  return { stage: Math.max(0, num(stage) ?? 0), subStage: Math.max(0, num(subStage) ?? 0) };
}

/**
 * `StageData.handleStageInitialization`: how many sub-stages the player has reached, counted from
 * the first one up to and including the current one — the number the tips call 「关卡 N」.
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
  // past the last stage of the mode (the client's `o.length < e + 1`)
  if (mode.ids.length < progress.stage + 1) count += 1;
  return count;
}

/** Both stage counters of a player: 1-based, as `subStageNum` counts them. */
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
  /** The `SystemUnlock` name; its number when the build's enum has none. */
  system: string;
  locked: boolean;
  /** `tipContent`: why, in the game's words. Empty when nothing is locked. */
  tip: string;
}

const UNLOCKED: LockReason = { system: '', locked: false, tip: '' };

/**
 * `SystemUnlockMgr.getSystemLockReason`: locked while the player's current sub-stage (0-based) is
 * below the row's minimum, or above a positive maximum. A function without a row is never locked.
 * (The extra `EndlessWorldPvp` rule about the best endless score is not modelled.)
 */
export function systemLock(tables: GameTables, system: number, counts: StageCounts): LockReason {
  const row = tables.systemUnlock[String(system)];
  if (row === undefined) return UNLOCKED;
  const current = (row.type === SYSTEM_UNLOCK_TYPE.HeroStage ? counts.hero : counts.normal) - 1;
  const locked = current < row.min || (row.max > 0 && current > row.max);
  return { system: row.name, locked, tip: locked ? row.tip : '' };
}
