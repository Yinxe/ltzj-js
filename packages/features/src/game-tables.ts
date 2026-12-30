// 领取门控读取的配置表，由 `node scripts/config/extract.mjs` 从游戏二进制配置中提取
// （`cfg_system-unlock_data`、`cfg_action-award_data`、奖励表、关卡结构）。
// 纯数据：这里不包含任何逻辑。

import { GENERATED_GAME_TABLES } from './generated/game-tables.ts';

/** 一个子关卡的配置：`stage_<mode>_<id>_stage-info_data` 的一行。 */
export interface StageSubRow {
  subId: number;
  /** `stageName`，例如 `第1关·雷霆战机`。 */
  name: string;
  /** `StageType`：0 普通，1 精英，2 BOSS。 */
  type: number;
  /** `limitNum`：每日挑战次数上限；小于 0 表示不限。 */
  limit: number;
  /** `energyCost`：扫荡一次的体力消耗。 */
  energy: number;
  /** `prizeParams`：关卡掉落展示。 */
  drops: ItemRef[];
}

/** `stage_<mode>_info_data` + `stage_<mode>_<id>_stage-info_data` 中的一个关卡模式。 */
export interface StageMode {
  /** 关卡 id，按顺序排列。 */
  ids: number[];
  /** 每个关卡 id 有多少个小关。 */
  subStages: Record<string, number>;
  /** 每个大关的小关配置，键为关卡 id。 */
  info: Record<string, StageSubRow[]>;
}

/** BOSS 模式一个难度：`stage_boss_<id>_stage-info_data` 与 `boss-info_data` 的一行。 */
export interface BossStageSubRow extends StageSubRow {
  /** 该难度对应的 BOSS id（作为 `UpCmdBossSweep.subId` 发送）。 */
  bossId: number;
  /** `prize`：扫荡一次消耗的金币。 */
  prize: number;
}

/** BOSS 模式一个大关（战机/装甲/副武器/僚机）。 */
export interface BossStageRow {
  id: number;
  name: string;
  /** 每个难度解锁所需的“关卡 N”（来自 `cfg_client_init_data` 的 `bossModeUnlocks`）。 */
  unlocks: number[];
  subs: BossStageSubRow[];
}

/** BOSS 模式配置。 */
export interface BossTables {
  stages: BossStageRow[];
  /** `bossModeWeeklySubStages`：次数按周刷新的难度 subId。 */
  weeklySubStages: number[];
}

/** 活动关卡（Period）的一个大关。 */
export interface PeriodStageRow {
  id: number;
  name: string;
  /** 每个难度解锁所需的“关卡 N”（来自 `cfg_client_init_data` 的 `periodUnlocks`）。 */
  unlocks: number[];
  subs: StageSubRow[];
}

/** 活动关卡配置。 */
export interface PeriodTables {
  stages: PeriodStageRow[];
}

/** 每个 VIP 等级的挑战次数加成与英雄关卡体力减免（`cfg_vip_data` 的 `vipRightData`）。 */
export interface VipTables {
  timesAdd: Record<
    string,
    {
      /** `StoryType1TimesAdd`（type 7）：普通模式精英关卡。 */
      storyHard: number;
      /** `StoryType2TimesAdd`（type 10）：普通模式 BOSS 关卡。 */
      storyBoss: number;
      /** `HeroModeCostTimesAdd`（type 24）：英雄模式。 */
      heroBoss: number;
      /** `HeroModeCostEnergyReduce`（type 23）：英雄关卡体力消耗减免。 */
      heroEnergyReduce: number;
    }
  >;
}

/** `battleOptionPrizeData` 的一行：BOSS 自选奖励的槽位。 */
export interface OptionPrizeRow {
  /** `BattleMode`（2 为 BOSS 模式）。 */
  mode: number;
  stageId: number;
  subStageId: number;
  /** 需要选择奖励的槽位下标（`rewards` 中 `typeID === -1` 的项）。 */
  slots: number[];
  /** `optionRewards` 的可选项数量。 */
  optionCount: number;
}

/** `cfg_system-unlock_data`：功能解锁所需的关卡进度（`SystemUnlockData`）。 */
export interface SystemUnlockRow {
  /** `SystemUnlock` 枚举名。 */
  name: string;
  /** `SystemUnlockType`：0 剧情关卡，1 英雄关卡。 */
  type: number;
  /** `unlockMinSubStageNum`：功能开放的小关（从 1 开始，即 "关卡 N"）。 */
  min: number;
  /** `unlockMaxSubStageNum`：为正时，功能在其后关闭的小关。 */
  max: number;
  /** `clientShowStage`：入口开始显示的小关；为 -1 时始终显示。 */
  show: number;
  /** 去掉标记的 `tipContent`：锁定时客户端显示的提示。 */
  tip: string;
}

/** `cfg_action-award_data`：某个 id 是哪种行动奖励。 */
export interface ActionAwardRow {
  /** `ActionAwardIdType` 名称；构建版本枚举中没有名字时则为数字。 */
  name: string;
  /** `ActionAwardType`. */
  type: number;
  typeName: string;
  /** 自由格式：结束时间、次数……取决于该类型如何读取。 */
  params: string;
  /** 领取奖励：`cfg_action-award_data.bonus`。 */
  rewards: ItemRef[];
  /** 每日奖励：`cfg_action-award_data.dailyBonus`。 */
  dailyRewards: ItemRef[];
}

/** 奖励中心配置表的一行（`TaskRewardData`、`AchievementRewardData`、`ActivityRewardData`）。 */
export interface RewardRow {
  /** 去掉标记。 */
  name: string;
  desc: string;
  /** `maxNum`：奖励可领取所需的 `collect`。 */
  max: number;
  /** `frontIdList`：必须先完成的同类型奖励。 */
  front: number[];
  /** `isClean` / `isCycle`：每日重置 / 周期重置——客户端把它们归入每日任务。 */
  clean: number;
  cycle: number;
  sort: number;
  /** `RewardTaskType` 等：用于统计进度的类型。13 取两个计数中较高的那个。 */
  type: number;
  /** 仅限该 VIP 等级及以上的玩家（0：所有人）。 */
  vip: number;
  /** 配置的奖励物品（`rewardStr`）。 */
  rewards: ItemRef[];
  /** 仅活动奖励：时间窗口。 */
  begin?: string;
  end?: string;
}

export type RewardTable = Record<string, RewardRow>;

/** 配置行中的奖励：`[type, id, num, level, star]`，顺序与 `BagItem.create` 接收的一致。 */
export type ItemRef = [type: number, id: number, num: number, level: number, star: number];

/** `StoreFreeData`：商店页签中的一个「免费」商品（`cfg_store_free`）。 */
export interface StoreFreeRow {
  storeId: number;
  dailyLimit: number;
  /** 不大于 0 时隐藏。 */
  canShow: number;
  name: string;
}

/** `StorePeriodData`：礼包页签中的一个礼包，带周期性限购（`cfg_store_period`）。 */
export interface StorePeriodRow {
  storeId: number;
  limit: number;
  /** 限购周期：0 每日，1 每周，2 每月（`StorePeriodPayData.getLimitTitle`）。 */
  type: number;
  canShow: number;
  name: string;
}

/** `StoreData`：商店出售的内容（`cfg_store_data`）。 */
export interface StoreGoodsRow {
  name: string;
  /** `StorePriceType`：0 免费，1 需要看激励视频广告，2 用于背包道具，3 购买。 */
  priceType: number;
  /** 广告定价商店的 `AdvertisementType`。 */
  priceParam: string;
  goods: ItemRef[];
}

/** `ShopEffectData`：`cfg_shop_effect` 中的一行，购买或看广告后获得效果（每日次数与价格）。 */
export interface ShopEffectRow {
  /** 消耗的货币数量（`prizeType` 为钻石时）。 */
  prize: number;
  /** `ShopPrizeType`：0 金币，1 钻石，3 看广告免费。 */
  prizeType: number;
  /** 每日可用次数（`DataUtils.dailyBuyEnergyNum` / `dailyWatchADEnergyNum` 的基础次数）。 */
  time: number;
  /** 一次请求发送的 `UpCmdBuy.sdTargetData.num`。 */
  num: number;
  shopItem: { sortId: number; itemId: number; star: number; level: number };
}

/** 一行签到奖励：第几天、奖励物品（`cfg_newbie-bonus_data` / `cfg_daily-bonus_data` / `cfg_daily-bonus_total`）。 */
export interface SignRewardRow {
  day: number;
  rewards: ItemRef[];
}

/** 签到奖励配置表。 */
export interface SignTables {
  /** 新手 7 日签到（`SevenSign`）。 */
  newbie: SignRewardRow[];
  /** 每日累计登录签到的 7 天循环奖励（`ContinueSign`）。 */
  daily: SignRewardRow[];
  /** 累计天数宝箱：配置里只保留带奖励的行（day 2、4、6、8、10）。 */
  dailyTotal: SignRewardRow[];
}

/** 每日体力购买与广告领取（`DataUtils` / `PopupBuyEnergy`）。 */
export interface EnergyTables {
  /** 钻石购买体力所对应的 `cfg_shop_effect` 行（`energyMedStr`）。 */
  buy: ShopEffectRow | null;
  /** 看广告领取体力所对应的行（`energyADMedStr`）。 */
  ad: ShopEffectRow | null;
  /** 每次购买获得的体力（`cfg_item_drug.param`）。 */
  buyAmount: number;
  /** 每次看广告获得的体力。 */
  adAmount: number;
  /** VIP 等级 → `VipRightType.BuyEnergyTimesAdd`：每日购买次数加成。 */
  vipBuyTimes: Record<string, number>;
  /** `UtilType.PlayerEnergyLimit`：体力达到该值时客户端不发送购买 / 广告请求。 */
  playerEnergyLimit: number;
}

/** 好友体力（`UtilType` 中的好友体力配置）。 */
export interface FriendEnergyTables {
  /** `GameFriendReceiveCount`（55）：每日可领取好友体力的次数上限。 */
  receiveLimit: number;
  /** `GameFriendReceiveEnergy`（54）。 */
  receiveEnergy: number;
  /** `DailySendEnergyCount`（10）：每日回赠好友体力的次数基础值。 */
  sendLimit: number;
  /** `DailySendEnergyNum`（11）：每次赠送的体力数值。 */
  sendEnergy: number;
}

/** `SEquipShopProduct`：星辉兑换页签中的一个商品（`cfg_s-equip-shop_product`）。 */
export interface StarShopProductRow {
  buyLimit: number;
  periodType: number;
  item: ItemRef;
}

/** 商店基金的一个阶段（`cfg_fund_data`）；它有哪些节点来自 `DownCmdFundInfo`。 */
export interface FundPhaseRow {
  phaseId: number;
  name: string;
}

/**
 * 单次抽取（`num` 为 1）时的 `ShopTreasureHuntData`：一个寻宝箱
 * 及其免费（广告）抽取的冷却。
 */
export interface TreasureAdRow {
  /** 两次免费抽取之间的秒数。 */
  adstime: number;
  shopItem: { sortId: number; itemId: number; star: number; level: number };
}

/** `MoonBonusActivity`：`SignData.MoonIsStart` 从第一行读取月/日。 */
export interface MoonBonusActivityRow {
  type: number;
  startTime: string;
  endTime: string;
}

/** `FestivalSignBonusData`：某个节日活动的签到窗口（`FestivalSignData`）。 */
export interface FestivalSignBonusRow {
  id: number;
  startTime: string;
  endTime: string;
}

/** `FundMonthlyValue`：活跃战令（月度）阶段窗口（`FundMonthlyMgr.getIsStart`）。 */
export interface FundMonthlyValueRow {
  phaseId: number;
  /** 官方名称，取自对应商店的 `compensationName`（例如「活跃战令」）。 */
  name: string;
  dtStart: string;
  dtEnd: string;
}

/** `MultiTowerFundActivity`：裂隙远征令活动窗口（`MultiTowerFundMgr.isActivityOpen`）。 */
export interface MultiTowerFundActivityRow {
  id: number;
  startTime: string;
  endTime: string;
  levelsId: number;
  taskIds: number[];
}

/** 一个每日活跃度任务（`cfg_daily-task_data`）。 */
export interface DailyTaskRow {
  type: number;
  name: string;
  desc: string;
  max: number;
  /** 完成一次获得的活跃度。 */
  value: number;
}

/** 一个每日活跃度阶段奖励（`cfg_daily-task_reward`）；`index` 是阶段映射的键。 */
export interface DailyTaskStageRow {
  /** 阶段开启所需的活跃度。 */
  threshold: number;
  coin: number;
  diamond: number;
  rewards: ItemRef[];
}

/** 基金 / 战令的一个等级及其各档奖励。 */
export interface PassLevelRow {
  id: number;
  /** 等级开启所需的 `progress`（消耗）或 `cond`（基金节点）。 */
  progress: number;
  free: ItemRef[];
  ordinary: ItemRef[];
  advanced: ItemRef[];
  /** 该档位是自选奖励时的 optionId；领取需要先做选择。 */
  freeOption?: number;
  ordinaryOption?: number;
  advancedOption?: number;
}

/** 一个 `threeBodyFuelFundConfig` 战令（漫游/竞速/克敌战令）。 */
export interface FuelFundActivityRow {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
  unlockId: number;
  ordinaryStoreId: number;
  advancedStoreId: number;
}

/** 一个 7 日战令阶段窗口（`fundDailyValue`；月度阶段在 `fundMonthlyValue`）。 */
export interface FundPhaseWindowRow {
  phaseId: number;
  /** 官方名称，取自对应商店的 `compensationName`（例如「7日战令」）。 */
  name: string;
  dtStart: string;
  dtEnd: string;
}

/** 一行 `catchUpFundValue`：某个追赶战令阶段有哪些任务。 */
export interface CatchUpFundConfigRow {
  type: number;
  phaseId: number;
  unlockId: number;
  /** 官方名称，取自对应 `systemUnlock` 行的提示（例如「初级装备战令」）。 */
  name: string;
  taskIds: number[];
}

/** 一个 `catchUpFundData` 节点 / 奖励档位。 */
export interface CatchUpNodeRow {
  id: number;
  type: number;
  phaseId: number;
  cond: number;
  free: ItemRef[];
  bonus: ItemRef[];
  option?: number;
}

/** 一个 `catchUpFundRewardData` 任务。 */
export interface CatchUpTaskRow {
  id: number;
  name: string;
  desc: string;
  max: number;
  rewards: ItemRef[];
  option?: number;
}

/** 一个 `multiTowerFundLevelData` 等级。 */
export interface MultiTowerLevelRow {
  level: number;
  exp: number;
  free: ItemRef[];
  paid: ItemRef[];
}

/** 一个 `multiTowerFundRewardData` 任务。 */
export interface MultiTowerTaskRow {
  id: number;
  name: string;
  desc: string;
  max: number;
  rewards: ItemRef[];
  daily: boolean;
}

/** 一行 `cfg_guild_contribute`：向战队捐献的一种方式。 */
export interface GuildContributeRow {
  /** `GuildContributeType`：1 金币，2 钻石。 */
  type: number;
  name: string;
  /** 每次捐献的花费（金币或钻石）。 */
  costNum: number;
  /** 该类型每天可使用多少次。 */
  limitNum: number;
  addGuildExp: number;
  rewards: ItemRef[];
}

/** 一行 `cfg_guild_bossDailyReward`：每日伤害里程碑。 */
export interface GuildBossDailyRewardRow {
  id: number;
  damage: number;
  rewards: ItemRef[];
}

/** 一行 `cfg_guild_bossStageReward`：BOSS 阶段通关奖励。 */
export interface GuildBossStageRewardRow {
  stage: number;
  damage: number;
  stageName: string;
  rewards: ItemRef[];
}

/** 一行 `cfg_guild_boss`：BOSS id 到其出战的关卡。 */
export interface GuildBossRow {
  id: number;
  stageId: number;
  subStageId: number;
}

/** 一行 `cfg_guild_level`。 */
export interface GuildLevelRow {
  level: number;
  exp: number;
  dailyMaxExp: number;
  memberMaxNum: number;
}

/** 战队常量与扫荡卡道具（`cfg_client_init_data` 第 64 行）。 */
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
  /** `stageWipOutStr` `"<sortID>,<itemID>,<star>,<level>"`，战队 BOSS 扫荡消耗的道具。 */
  sweepCard: { sortId: number; itemId: number; star: number; level: number } | null;
}

/** 逐星长阶（solo tower）：`cfg_solo-tower_constant` 及其每日门票道具。 */
export interface SoloTowerTables {
  /** `ticketLimit`：持有数量超过该值时，`TowerModelData.isTicketOverLimit` 会阻止领取。 */
  ticketLimit: number;
  sweepUnlockLevel: number;
  /** `ticket[0]`：逐星信标道具（type 14、id 131、star 500、level 0）。 */
  ticket: { type: number; id: number; star: number; level: number } | null;
  /** `soloTowerData[level].sweepReward`：每阶消耗一个逐星信标可领取的逐星补给奖励。 */
  sweepRewards: ItemRef[][];
}

/** 一个道具名称条目：`[id, quality, startLevel, levelMax, name, evolution, icon, rarity]`。 */
export type ItemNameEntry = [number, number, number, number, string, number, string, number, boolean];

/** `itemCfgUpgradeData`：某个星级档位在某一级的强化公式。 */
export interface UpgradeFormulaRow {
  level: number;
  /** 升到下一级所需经验（满级为 0）。 */
  needsExp: number;
  /** 消耗一个强化材料所需金币。 */
  needsM1: number;
  /** 作为强化材料时提供的经验。 */
  offerExp: number;
  /** 作为出售物品时提供的金币。 */
  offerM1: number;
}

/** `itemCfgAdvanceData`：某个装备品质的一次进阶。 */
export interface AdvanceFormulaRow {
  evolution: number;
  /** 当前品质（`ItemRef` / server 的 `quality` / starID）。 */
  quality: number;
  /** 当前品质对应的强化公式档位（`upgrade[star]`）。 */
  star: number;
  breakThrough: number;
  /** 进阶所需等级。 */
  needsLevel: number;
  /** 进阶后品质；小于 0 表示已是最高品质。 */
  newQuality: number;
  newLevel: number;
  /** 需要消耗的同名装备数量；对应 `materialQuality` / `materialLevel`。 */
  materialCnt: number;
  materialQuality: number;
  materialLevel: number;
  /** 特殊材料（已解析为 `[type, id, num, level, star]`）。 */
  specialConsume: ItemRef[];
  needsM1: number;
  needsM2: number;
}

/** `itemSplitData`：某件装备可以分解成什么、需要什么代价。 */
export interface SplitFormulaRow {
  sortId: number;
  itemId: number;
  starId: number;
  minLevel: number;
  maxLevel: number;
  costMoney: number;
  costRmb: number;
  items: ItemRef[];
}

/** `itemSplitBatchSelect`：批量分解某品质时一次最多选多少件。 */
export interface SplitBatchSelectRow {
  quality: number;
  maxSelectCount: number;
}

/** `itemMixRequireData`：合成材料组。 */
export interface MixRequireRow {
  requireId: number;
  starId: number;
  sortIds: number[];
  itemIds: number[];
}

/** `itemMixConsumeData`：合成配方。 */
export interface MixConsumeRow {
  mixType: number;
  costItemCount: number;
  costMoney: number;
  costRmb: number;
  requireIds: number[];
  upId: number;
  result: ItemRef | null;
}

/** `itemConvertExpData`：经验合并 / 残骸转换配方。 */
export interface ConvertExpRow {
  id: number;
  sortId: number;
  /** `ItemConvertType`：0 EXP，1 WRECKAGE。 */
  tabType: number;
  cost: ItemRef[];
  result: ItemRef[];
}

/** `itemConvertData`：构造交换（`ItemConvertType.ConstructExchange`）配方。 */
export interface ConvertExchangeRow {
  id: number;
  type: number;
  condition: ItemRef[];
  reward: ItemRef[];
}

/** 消耗品（`ItemType.Extra`）的经验 / 售价 / 快捷出售标记。 */
export interface ExtraValueRow {
  id: number;
  star: number;
  min: number;
  max: number;
  exp: number;
  sale: number;
  quickSale: boolean;
}

/** 背包 / 装备强化相关配置表。 */
export interface EquipmentTables {
  upgrade: Record<string, UpgradeFormulaRow[]>;
  advance: AdvanceFormulaRow[];
  splits: SplitFormulaRow[];
  splitBatch: SplitBatchSelectRow[];
  mix: { requires: MixRequireRow[]; consumes: MixConsumeRow[] };
  convertExp: ConvertExpRow[];
  convert: ConvertExchangeRow[];
  extras: ExtraValueRow[];
}

/**
 * 装备配置行的基础属性：`[id, quality, startLevel, levelMax, attack, attackUp, hp, hpUp, scoreAdd, scoreAddRate, skillName]`。
 * 攻击 / 生命随等级线性成长：`base + (level - startLevel) * up`；分数加成同理。
 */
export type EquipStatEntry = [number, number, number, number, number, number, number, number, number, number, string];

export interface GameTables {
  source: {
    clientVersion: string;
    buildVersion: number;
    bundle: string;
    /** `config/auto` 文件的版本哈希。 */
    configAuto: string | null;
    stageInfos: string | null;
  };
  stages: { normal: StageMode; hero: StageMode };
  /** BOSS 模式的大关、难度、解锁关卡与周刷新难度。 */
  boss: BossTables;
  /** 活动关卡（Period）的大关、难度与解锁关卡。 */
  period: PeriodTables;
  /** VIP 权益：挑战次数加成与英雄关卡体力减免。 */
  vip: VipTables;
  /** BOSS 自选奖励槽位（`cfg_battle-option-prize_data`）。 */
  optionPrize: OptionPrizeRow[];
  systemUnlock: Record<string, SystemUnlockRow>;
  actionAwards: Record<string, ActionAwardRow>;
  rewards: { task: RewardTable; achievement: RewardTable; activity: RewardTable };
  /** `cfg_util_remote`. */
  util: { MarsFunctionAvaliable: number };
  /** 签到奖励：新手签到、每日累计签到与累计天数宝箱。 */
  signs: SignTables;
  /** 每日体力购买与广告领取。 */
  energy: EnergyTables;
  /** 好友体力：每日领取/回赠次数与每次体力数值。 */
  friendEnergy: FriendEnergyTables;
  /** 商城：每日免费商品、礼包页签的礼包，以及两者共同指向的商品。 */
  store: {
    free: Record<string, StoreFreeRow>;
    period: Record<string, StorePeriodRow>;
    goods: Record<string, StoreGoodsRow>;
  };
  /** `cfg_fund_data`：商店基金的阶段，按 `FundType` 分组（0 闯关，1 无尽，2 超维）。 */
  funds: Record<string, FundPhaseRow[]>;
  /** 单次抽取的 `cfg_shop_explore` 行，按 `boxtype`（70 和 71）。 */
  treasureAd: Record<string, TreasureAdRow>;
  /** 道具类型（`ItemType`）到配置表 `itemCfgAttrData.cName` 的中文名。 */
  itemTypes: Record<string, string>;
  /** 道具类型的基础能力（`itemCfgAttrData` 的 canSell / canUse / canUpgrade / canAdvance / canStack）。 */
  itemCaps: Record<string, { sell: boolean; use: boolean; upgrade: boolean; advance: boolean; stack: boolean }>;
  /**
   * 道具名称：按 `ItemType` 分组，每行
   * `[id, quality, startLevel, levelMax, name, evolution, icon, rarity]`，顺序与配置表一致。
   * `rarity === 1` 即游戏内的 S 装备（`NItem.isRarity`）。
   */
  itemNames: Record<string, ItemNameEntry[]>;
  /** 装备基础属性表：按 `ItemType`（0 战机 / 1 装甲 / 2 副武器 / 3 僚机）分组。 */
  equipStats: Record<string, EquipStatEntry[]>;
  /** 背包 / 装备强化、进阶、分解、合成与转换规则。 */
  equipment: EquipmentTables;
  /** `cfg_s-equip-shop_product`：免费的物品，按 id。 */
  starShop: Record<string, StarShopProductRow>;
  /** `cfg_idle-bonus_value`，按 `IdleBonusValueType`。 */
  idle: Record<string, number>;
  /** `cfg_privilege-card_data`（卡的特权 id）与 `cfg_privilege-card_privilege`。 */
  privilege: { cards: Record<string, number[]>; privileges: Record<string, { type: number; param: string }> };
  /** 十年集结：预设弹幕以及发放召集宝箱所需的最少邀请人数。 */
  decade: { danmaku: string[]; minInviteNum: number };
  /** 主页请求涉及的活动时间窗口，按配置顺序排列。 */
  moonBonusActivity: MoonBonusActivityRow[];
  festivalSignBonusData: FestivalSignBonusRow[];
  fundMonthlyValue: FundMonthlyValueRow[];
  multiTowerFundActivity: MultiTowerFundActivityRow[];
  /** 活跃度：每日任务及其活跃度阶段奖励。 */
  dailyTasks: { tasks: DailyTaskRow[]; stages: DailyTaskStageRow[] };
  /** 战队：BOSS 伤害 / 阶段奖励、BOSS 常量、捐献行以及扫荡卡。 */
  guild: GuildTables;
  /** 逐星长阶：每日逐星信标门票及其持有上限。 */
  soloTower: SoloTowerTables;
  /** 奖励模块中展示的战令，按各自的配置表。 */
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

/** 本包内置的配置表，来自 `source` 中指定的 bundle。 */
export const GAME_TABLES: GameTables = GENERATED_GAME_TABLES;

/**
 * 用热更新提取的新配置表原地替换 `GAME_TABLES` 的内容：顶层键会被整体替换，
 * 但对象身份不变，已经持有 `GAME_TABLES` 引用的代码也能读到新表。
 */
export function applyGameTables(tables: GameTables): void {
  const target = GAME_TABLES as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, tables);
}
