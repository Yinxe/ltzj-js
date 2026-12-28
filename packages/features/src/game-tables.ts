// The config tables the claim gate reads, as `node scripts/config/extract.mjs` picks them out of the
// game's binary config (`cfg_system-unlock_data`, `cfg_action-award_data`, the reward tables, the
// stage structure). Pure data: no logic lives here.

import { GENERATED_GAME_TABLES } from './generated/game-tables.ts';

/** One stage mode of `stage_<mode>_info_data` + `stage_<mode>_<id>_stage-info_data`. */
export interface StageMode {
  /** The stage ids, in order. */
  ids: number[];
  /** How many sub-stages each stage id has. */
  subStages: Record<string, number>;
}

/** `cfg_system-unlock_data`: the stage progress a function unlocks at (`SystemUnlockData`). */
export interface SystemUnlockRow {
  /** `SystemUnlock` enum name. */
  name: string;
  /** `SystemUnlockType`: 0 story stages, 1 hero stages. */
  type: number;
  /** `unlockMinSubStageNum`: the sub-stage (1-based, "关卡 N") the function opens at. */
  min: number;
  /** `unlockMaxSubStageNum`: when positive, the sub-stage it closes again after. */
  max: number;
  /** `clientShowStage`: the sub-stage the entrance is shown from; -1 always. */
  show: number;
  /** `tipContent` without markup: what the client says while locked. */
  tip: string;
}

/** `cfg_action-award_data`: what kind of action award an id is. */
export interface ActionAwardRow {
  /** `ActionAwardIdType` name; a number when the build's enum has no name for it. */
  name: string;
  /** `ActionAwardType`. */
  type: number;
  typeName: string;
  /** Free-form: an end time, a count, … whatever the type reads it as. */
  params: string;
}

/** A row of the reward center tables (`TaskRewardData`, `AchievementRewardData`, `ActivityRewardData`). */
export interface RewardRow {
  /** Without markup. */
  name: string;
  desc: string;
  /** `maxNum`: the `collect` the reward is claimable at. */
  max: number;
  /** `frontIdList`: the rewards of the same type that have to be finished first. */
  front: number[];
  /** `isClean` / `isCycle`: reset daily / cyclically — the client files these under daily tasks. */
  clean: number;
  cycle: number;
  sort: number;
  /** `RewardTaskType` and the like: what counts the progress. 13 keeps the higher of two counts. */
  type: number;
  /** Only for players of this VIP level and up (0: everyone). */
  vip: number;
  /** Activity rewards only: the time window. */
  begin?: string;
  end?: string;
}

export type RewardTable = Record<string, RewardRow>;

/** A reward of a config row: `[type, id, num, level, star]`, the order `BagItem.create` takes them. */
export type ItemRef = [type: number, id: number, num: number, level: number, star: number];

/** `StoreFreeData`: one of the 商店 tab's 「免费」 goods (`cfg_store_free`). */
export interface StoreFreeRow {
  storeId: number;
  dailyLimit: number;
  /** Hidden when not positive. */
  canShow: number;
  name: string;
}

/** `StorePeriodData`: one pack of the 礼包 tab, on a periodic purchase limit (`cfg_store_period`). */
export interface StorePeriodRow {
  storeId: number;
  limit: number;
  /** The limit's period: 0 daily, 1 weekly, 2 monthly (`StorePeriodPayData.getLimitTitle`). */
  type: number;
  canShow: number;
  name: string;
}

/** `StoreData`: what a store sells (`cfg_store_data`). */
export interface StoreGoodsRow {
  name: string;
  /** `StorePriceType`: 0 free, 1 behind a rewarded video ad, 2 for a bag item, 3 a purchase. */
  priceType: number;
  /** The `AdvertisementType` of an ad-priced store. */
  priceParam: string;
  goods: ItemRef[];
}

/** `SEquipShopProduct`: one item of the 星辉兑换 tab (`cfg_s-equip-shop_product`). */
export interface StarShopProductRow {
  buyLimit: number;
  periodType: number;
  item: ItemRef;
}

/** A phase of a store fund (`cfg_fund_data`); which nodes it has comes from `DownCmdFundInfo`. */
export interface FundPhaseRow {
  phaseId: number;
  name: string;
}

/**
 * `ShopTreasureHuntData` for a single draw (`num` 1): a 寻宝 box and the cooldown of its free (ad)
 * draw.
 */
export interface TreasureAdRow {
  /** Seconds between two free draws. */
  adstime: number;
  shopItem: { sortId: number; itemId: number; star: number; level: number };
}

/** `MoonBonusActivity`: `SignData.MoonIsStart` reads month/day from the first row. */
export interface MoonBonusActivityRow {
  type: number;
  startTime: string;
  endTime: string;
}

/** `FestivalSignBonusData`: a festival's sign-in window (`FestivalSignData`). */
export interface FestivalSignBonusRow {
  id: number;
  startTime: string;
  endTime: string;
}

/** `FundMonthlyValue`: the monthly fund phase window (`FundMonthlyMgr.getIsStart`). */
export interface FundMonthlyValueRow {
  phaseId: number;
  dtStart: string;
  dtEnd: string;
}

/** `MultiTowerFundActivity`: the multi-tower fund activity window (`MultiTowerFundMgr.isActivityOpen`). */
export interface MultiTowerFundActivityRow {
  id: number;
  startTime: string;
  endTime: string;
  levelsId: number;
  taskIds: number[];
}

/** One daily activity task (`cfg_daily-task_data`). */
export interface DailyTaskRow {
  type: number;
  name: string;
  desc: string;
  max: number;
  /** Activity value one completion is worth. */
  value: number;
}

/** One daily activity stage reward (`cfg_daily-task_reward`); `index` is the stage map key. */
export interface DailyTaskStageRow {
  /** The activity value the stage opens at. */
  threshold: number;
  coin: number;
  diamond: number;
  rewards: ItemRef[];
}

/** One level of a fund / battle pass with its tier rewards. */
export interface PassLevelRow {
  id: number;
  /** `progress` (cost) or `cond` (fund node) the level opens at. */
  progress: number;
  free: ItemRef[];
  ordinary: ItemRef[];
  advanced: ItemRef[];
  /** The optionId when the tier is a choice reward; claiming needs a selection. */
  freeOption?: number;
  ordinaryOption?: number;
  advancedOption?: number;
}

/** One `threeBodyFuelFundConfig` pass (漫游/竞速/克敌战令). */
export interface FuelFundActivityRow {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
  unlockId: number;
  ordinaryStoreId: number;
  advancedStoreId: number;
}

/** One fund phase window (`fundDailyValue`; `fundMonthlyValue` has the monthly phases). */
export interface FundPhaseWindowRow {
  phaseId: number;
  dtStart: string;
  dtEnd: string;
}

/** One `catchUpFundValue` row: which tasks a catch-up fund phase has. */
export interface CatchUpFundConfigRow {
  type: number;
  phaseId: number;
  unlockId: number;
  taskIds: number[];
}

/** One `catchUpFundData` node / reward tier. */
export interface CatchUpNodeRow {
  id: number;
  type: number;
  phaseId: number;
  cond: number;
  free: ItemRef[];
  bonus: ItemRef[];
  option?: number;
}

/** One `catchUpFundRewardData` task. */
export interface CatchUpTaskRow {
  id: number;
  name: string;
  desc: string;
  max: number;
  rewards: ItemRef[];
  option?: number;
}

/** One `multiTowerFundLevelData` level. */
export interface MultiTowerLevelRow {
  level: number;
  exp: number;
  free: ItemRef[];
  paid: ItemRef[];
}

/** One `multiTowerFundRewardData` task. */
export interface MultiTowerTaskRow {
  id: number;
  name: string;
  desc: string;
  max: number;
  rewards: ItemRef[];
  daily: boolean;
}

/** One `cfg_guild_contribute` row: a way to contribute to the guild. */
export interface GuildContributeRow {
  /** `GuildContributeType`: 1 coin, 2 diamond. */
  type: number;
  name: string;
  /** Cost per contribution (coin or diamond). */
  costNum: number;
  /** How many times a day this type can be used. */
  limitNum: number;
  addGuildExp: number;
  rewards: ItemRef[];
}

/** One `cfg_guild_bossDailyReward` row: daily damage milestone. */
export interface GuildBossDailyRewardRow {
  id: number;
  damage: number;
  rewards: ItemRef[];
}

/** One `cfg_guild_bossStageReward` row: boss stage clear reward. */
export interface GuildBossStageRewardRow {
  stage: number;
  damage: number;
  stageName: string;
  rewards: ItemRef[];
}

/** One `cfg_guild_boss` row: the boss id to the stage it fights in. */
export interface GuildBossRow {
  id: number;
  stageId: number;
  subStageId: number;
}

/** One `cfg_guild_level` row. */
export interface GuildLevelRow {
  level: number;
  exp: number;
  dailyMaxExp: number;
  memberMaxNum: number;
}

/** The guild constants and the sweep card item (`cfg_client_init_data` row 64). */
export interface GuildTables {
  constants: {
    dailyChallengeTotalTimes: number;
    sweepConsumptionNum: number;
    guildBossSweepPercent: number;
    bossBattleEquipNum: number;
  };
  contributes: Record<string, GuildContributeRow>;
  dailyRewards: GuildBossDailyRewardRow[];
  stageRewards: GuildBossStageRewardRow[];
  bosses: Record<string, GuildBossRow>;
  levels: Record<string, GuildLevelRow>;
  /** `stageWipOutStr` `"<sortID>,<itemID>,<star>,<level>"`, the item a guild boss sweep spends. */
  sweepCard: { sortId: number; itemId: number; star: number; level: number } | null;
}

/** 逐星长阶 (solo tower): `cfg_solo-tower_constant` and its daily ticket item. */
export interface SoloTowerTables {
  /** `ticketLimit`: `TowerModelData.isTicketOverLimit` blocks a claim once the held count is above this. */
  ticketLimit: number;
  sweepUnlockLevel: number;
  /** `ticket[0]`: the 逐星信标 item (type 14, id 131, star 500, level 0). */
  ticket: { type: number; id: number; star: number; level: number } | null;
}

export interface GameTables {
  source: {
    clientVersion: string;
    buildVersion: number;
    bundle: string;
    /** Version hash of the `config/auto` file. */
    configAuto: string | null;
    stageInfos: string | null;
  };
  stages: { normal: StageMode; hero: StageMode };
  systemUnlock: Record<string, SystemUnlockRow>;
  actionAwards: Record<string, ActionAwardRow>;
  rewards: { task: RewardTable; achievement: RewardTable; activity: RewardTable };
  /** `cfg_util_remote`. */
  util: { MarsFunctionAvaliable: number };
  /** The 商城: the daily free goods, the gift tab's packs and the goods both point at. */
  store: { free: Record<string, StoreFreeRow>; period: Record<string, StorePeriodRow>; goods: Record<string, StoreGoodsRow> };
  /** `cfg_fund_data`: the store funds' phases, by `FundType` (0 闯关, 1 无尽, 2 超维). */
  funds: Record<string, FundPhaseRow[]>;
  /** `cfg_shop_explore` rows for a single draw, by `boxtype` (70 and 71). */
  treasureAd: Record<string, TreasureAdRow>;
  /** `cfg_s-equip-shop_product`: the items that cost nothing, by id. */
  starShop: Record<string, StarShopProductRow>;
  /** `cfg_idle-bonus_value`, by `IdleBonusValueType`. */
  idle: Record<string, number>;
  /** `cfg_privilege-card_data` (a card's privilege ids) and `cfg_privilege-card_privilege`. */
  privilege: { cards: Record<string, number[]>; privileges: Record<string, { type: number; param: string }> };
  /** 十年集结: the preset danmaku and the smallest invite count that pays a chest. */
  decade: { danmaku: string[]; minInviteNum: number };
  /** The main-page requests' activity time windows, in configuration order. */
  moonBonusActivity: MoonBonusActivityRow[];
  festivalSignBonusData: FestivalSignBonusRow[];
  fundMonthlyValue: FundMonthlyValueRow[];
  multiTowerFundActivity: MultiTowerFundActivityRow[];
  /** 活跃度: the daily tasks and their activity-value stage rewards. */
  dailyTasks: { tasks: DailyTaskRow[]; stages: DailyTaskStageRow[] };
  /** 战队: boss damage / stage rewards, boss constants, contribution rows and the sweep card. */
  guild: GuildTables;
  /** 逐星长阶: the daily 逐星信标 ticket and its hold limit. */
  soloTower: SoloTowerTables;
  /** The funds / battle passes shown in the rewards module, by their config tables. */
  passes: {
    monthly: Record<string, PassLevelRow[]>;
    daily: { phases: Record<string, FundPhaseWindowRow>; levels: Record<string, PassLevelRow[]> };
    fuel: { activities: FuelFundActivityRow[]; levels: Record<string, PassLevelRow[]> };
    catchUp: {
      funds: CatchUpFundConfigRow[];
      nodes: CatchUpNodeRow[];
      tasks: Record<string, CatchUpTaskRow>;
    };
    multiTower: { levels: Record<string, MultiTowerLevelRow[]>; tasks: Record<string, MultiTowerTaskRow> };
  };
}

/** The tables shipped with this package, from the bundle named in `source`. */
export const GAME_TABLES: GameTables = GENERATED_GAME_TABLES;
