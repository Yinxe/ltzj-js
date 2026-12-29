// 客户端的主页请求：`NetHandleCloverImpl.fetchPlayerData` 记录主页处理器发出的每个请求，
// 并把它们包装进一个 `UpCmdMultiRequest`（`finishRecordBatchRequests`）。
// 每个子请求保留自己的 `head` 和序列号；只有外层请求会被加密。
//
// 控制台在登录后和 `refreshDaily` 时发送同样的批处理，字段与客户端设置的一致，
// 条件也与客户端请求包装器检查的一致（系统解锁、活动窗口、回归玩家、战队等）。
// 响应按 `DownCmd` 名称保存，与客户端处理器保存的方式一致。

import { isOk, type BatchResult, type ProtocolClient } from '@ltzj/protocol';
import { GAME_TABLES, type GameTables } from './game-tables.ts';
import { noopLogger } from './log/index.ts';
import type { Logger } from './log/types.ts';
import { convertStringToTimestamp, SERVER_TIMEZONE_OFFSET_HOURS } from './notice.ts';
import { SYSTEM_UNLOCK, systemLock, type StageCounts } from './unlock.ts';

/** 主页 `UpCmdMultiRequest` 的一个子请求。 */
export interface MainPageRequest {
  cmd: string;
  input: Record<string, unknown>;
  /** 响应在 `PanelData` 中的键：应答命令的名称。 */
  down: string;
  /** 客户端发送器在记录请求前检查的守卫条件。 */
  when?: (ctx: MainPageContext, tables: GameTables) => boolean;
}

/** 主页请求守卫读取的玩家状态。 */
export interface MainPageContext {
  /** 供 `SystemUnlockMgr` 使用的关卡计数。 */
  counts: StageCounts;
  /** `DownCmdLogin.playerReturnBaseData.returnState > 0`（`PlayerData.isReturnPlayer`）。 */
  isReturnPlayer?: boolean;
  /** `DownCmdGuildInfo.info.guildId`；`"0"`（或不存在）表示没有战队。 */
  guildId?: string;
  /** `DownCmdIndex.smax`（`ProtosparData.isHasSMaxEquip`）。 */
  hasSMaxEquip?: boolean;
  /** `SceneMain` 的优势装备刷新（第一周之后 `advantageRefreshTime > 0`）。 */
  advantageEquips?: boolean;
  /** 抖音 App 构建版会发送 `UpCmdDouyinUrlLink`；Android 构建版不会。 */
  isDouyinApp?: boolean;
  /** 服务器时间，毫秒（`TimeTool.currentTime`）。 */
  now?: number;
}

function unlocked(system: number): (ctx: MainPageContext, tables: GameTables) => boolean {
  return (ctx, tables) => !systemLock(tables, system, ctx.counts).locked;
}

/** `SignData.MoonIsStart`：从第一行 `moonBonusActivity` 读取月/日，使用服务器时间。 */
export function moonBonusIsStart(tables: GameTables, now: number): boolean {
  const row = tables.moonBonusActivity[0];
  if (row === undefined) return false;
  const [startMonthText, startDayText] = (row.startTime.split(' ')[0] ?? '').split('/').slice(1);
  const [, endDayText] = (row.endTime.split(' ')[0] ?? '').split('/').slice(1);
  const startMonth = parseInt(startMonthText ?? '', 10);
  const startDay = parseInt(startDayText ?? '', 10);
  const endDay = parseInt(endDayText ?? '', 10);
  if (!Number.isFinite(startMonth) || !Number.isFinite(startDay) || !Number.isFinite(endDay)) return false;
  const date = new Date(now + SERVER_TIMEZONE_OFFSET_HOURS * 3_600_000);
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return month === startMonth && day >= startDay && day < endDay;
}

/** `FestivalSignData`：生效行的窗口；没有生效行时使用最新一行。 */
export function festivalSignInProgress(tables: GameTables, now: number): boolean {
  const rows = tables.festivalSignBonusData;
  if (rows.length === 0) return false;
  let activeId = 0;
  let fallback = 10003; // FestivalSignData.NewYear2026
  for (const row of rows) {
    if (row.id > fallback) fallback = row.id;
    const start = 1000 * convertStringToTimestamp(row.startTime);
    const end = 1000 * convertStringToTimestamp(row.endTime);
    if (start <= now && now <= end) activeId = row.id;
  }
  const selected = rows.find((row) => row.id === (activeId > 0 ? activeId : fallback));
  if (selected === undefined) return false;
  const start = 1000 * convertStringToTimestamp(selected.startTime);
  const end = 1000 * convertStringToTimestamp(selected.endTime);
  return start <= now && now <= end;
}

/** `FundMonthlyMgr.getIsStart`：在第一个阶段的开始与最后一个阶段的结束之间。 */
export function fundMonthlyIsStart(tables: GameTables, now: number): boolean {
  const rows = tables.fundMonthlyValue;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return false;
  return now >= 1000 * convertStringToTimestamp(first.dtStart) && now <= 1000 * convertStringToTimestamp(last.dtEnd);
}

/** `MultiTowerFundMgr.isActivityOpen`：在第一个活动的开始与最后一个活动的结束之间。 */
export function multiTowerFundIsOpen(tables: GameTables, now: number): boolean {
  const rows = tables.multiTowerFundActivity;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return false;
  return (
    now >= 1000 * convertStringToTimestamp(first.startTime) && now <= 1000 * convertStringToTimestamp(last.endTime)
  );
}

const festivalOpen: MainPageRequest['when'] = (ctx, tables) =>
  !systemLock(tables, SYSTEM_UNLOCK.FestivalSignBonus, ctx.counts).locked &&
  festivalSignInProgress(tables, ctx.now ?? Date.now());

const guildUnlocked: MainPageRequest['when'] = (ctx, tables) =>
  !systemLock(tables, SYSTEM_UNLOCK.GuildShow, ctx.counts).locked &&
  !systemLock(tables, SYSTEM_UNLOCK.GuildOpen, ctx.counts).locked;

const hasGuild: MainPageRequest['when'] = (ctx) =>
  typeof ctx.guildId === 'string' && ctx.guildId !== '' && ctx.guildId !== '0';

/** 按客户端主页处理器发送的顺序排列（`SceneMain.doInit`）。 */
export const MAIN_PAGE_REQUESTS: readonly MainPageRequest[] = [
  { cmd: 'UpCmdUpInfo', input: {}, down: 'DownCmdUpInfo' },
  { cmd: 'UpCmdEnergy', input: {}, down: 'DownCmdEnergy' },
  { cmd: 'UpCmdStoreFirstInfo', input: {}, down: 'DownCmdStoreFirstInfo' },
  { cmd: 'UpCmdIdleBonusInfo', input: {}, down: 'DownCmdIdleBonusInfo' },
  { cmd: 'UpCmdFundInfo', input: {}, down: 'DownCmdFundInfo' },
  { cmd: 'UpCmdAidInvitationList', input: {}, down: 'DownCmdAidInvitationList' },
  { cmd: 'UpCmdPrivilegeCardInfo', input: {}, down: 'DownCmdPrivilegeCardInfo' },
  { cmd: 'UpCmdTreasureHunt', input: {}, down: 'DownCmdTreasureHunt' },
  { cmd: 'UpCmdStorePeriodInfo', input: {}, down: 'DownCmdStorePeriodInfo' },
  { cmd: 'UpCmdDecadeUniteInfo', input: {}, down: 'DownCmdDecadeUniteInfo', when: unlocked(SYSTEM_UNLOCK.DecadeUnite) },
  { cmd: 'UpCmdDailyTasksStarmapInfo', input: {}, down: 'DownCmdDailyTasksStarmapInfo' },
  { cmd: 'UpCmdNewbieBonusInfo', input: {}, down: 'DownCmdNewbieBonusInfo' },
  { cmd: 'UpCmdDailyBonusInfo', input: {}, down: 'DownCmdDailyBonusInfo' },
  {
    cmd: 'UpCmdPeriodicGiftInfo',
    input: {},
    down: 'DownCmdPeriodicGiftInfo',
    when: unlocked(SYSTEM_UNLOCK.PeriodicGift),
  },
  {
    cmd: 'UpCmdMoonBonusInfo',
    input: {},
    down: 'DownCmdMoonBonusInfo',
    when: (ctx, tables) => moonBonusIsStart(tables, ctx.now ?? Date.now()),
  },
  { cmd: 'UpCmdMoonGiftInfo', input: {}, down: 'DownCmdMoonGiftInfo', when: unlocked(SYSTEM_UNLOCK.PeriodicGift) },
  { cmd: 'UpCmdEnergyGiftInfo', input: {}, down: 'DownCmdEnergyGiftInfo', when: unlocked(SYSTEM_UNLOCK.EnergyGift) },
  {
    cmd: 'UpCmdFundMonthlyInfo',
    input: {},
    down: 'DownCmdFundMonthlyInfo',
    when: (ctx, tables) => fundMonthlyIsStart(tables, ctx.now ?? Date.now()),
  },
  { cmd: 'UpCmdSignBonusInfo', input: {}, down: 'DownCmdSignBonusInfo' },
  { cmd: 'UpCmdFundDailyInfo', input: {}, down: 'DownCmdFundDailyInfo' },
  { cmd: 'UpCmdFuelFundInfo', input: {}, down: 'DownCmdFuelFundInfo' },
  { cmd: 'UpCmdWishlistInfo', input: {}, down: 'DownCmdWishlistInfo', when: unlocked(SYSTEM_UNLOCK.Wishlist) },
  // `sendTurnTableShowRequestData`：`isRefresh = false`
  { cmd: 'UpCmdTurnTableShow', input: { isRefresh: false }, down: 'DownCmdTurnTableShow' },
  { cmd: 'UpCmdSpecialTreasureInfo', input: {}, down: 'DownCmdSpecialTreasureInfo' },
  { cmd: 'UpCmdTreasureShopInfo', input: {}, down: 'DownCmdTreasureShopInfo' },
  { cmd: 'UpCmdSpringDiscountInfo', input: {}, down: 'DownCmdSpringDiscountInfo' },
  { cmd: 'UpCmdFestivalSignBonusInfo', input: {}, down: 'DownCmdFestivalSignBonusInfo', when: festivalOpen },
  { cmd: 'UpCmdFestivalLuckyInfo', input: {}, down: 'DownCmdFestivalLuckyInfo', when: festivalOpen },
  { cmd: 'UpCmdPilotTreasureInfo', input: {}, down: 'DownCmdPilotTreasureInfo' },
  {
    cmd: 'UpCmdPilotPotentialInfo',
    input: {},
    down: 'DownCmdPilotPotentialInfo',
    when: unlocked(SYSTEM_UNLOCK.PilotPotential),
  },
  {
    cmd: 'UpCmdAdvantageEquipInfo',
    input: {},
    down: 'DownCmdAdvantageEquipInfo',
    when: (ctx) => ctx.advantageEquips === true,
  },
  { cmd: 'UpCmdBattleArray', input: {}, down: 'DownCmdBattleArray' },
  { cmd: 'UpCmdHeroPkData', input: {}, down: 'DownCmdHeroPkData' },
  { cmd: 'UpCmdBossPkData', input: {}, down: 'DownCmdBossPkData' },
  { cmd: 'UpCmdPeriodPkData', input: {}, down: 'DownCmdPeriodPkData' },
  {
    cmd: 'UpCmdProtosparInfo',
    input: {},
    down: 'DownCmdProtosparInfo',
    when: (ctx, tables) =>
      !(systemLock(tables, SYSTEM_UNLOCK.Protospar, ctx.counts).locked && ctx.hasSMaxEquip !== true),
  },
  {
    cmd: 'UpCmdFestivalGatherCardInfo',
    input: {},
    down: 'DownCmdFestivalGatherCardInfo',
    when: unlocked(SYSTEM_UNLOCK.FestivalGatherCard),
  },
  { cmd: 'UpCmdSkinCenterInfo', input: {}, down: 'DownCmdSkinCenterInfo', when: unlocked(SYSTEM_UNLOCK.SkinCenter) },
  { cmd: 'UpCmdSkinShopInfo', input: {}, down: 'DownCmdSkinShopInfo' },
  { cmd: 'UpCmdSecondaryPwdInfo', input: {}, down: 'DownCmdSecondaryPwdInfo' },
  {
    cmd: 'UpCmdMultiTowerFestivalInfo',
    input: {},
    down: 'DownCmdMultiTowerFestivalInfo',
    when: unlocked(SYSTEM_UNLOCK.MultiTowerFestival),
  },
  {
    cmd: 'UpCmdExchangeShopInfo',
    input: {},
    down: 'DownCmdExchangeShopInfo',
    when: unlocked(SYSTEM_UNLOCK.ExchangeShop),
  },
  {
    cmd: 'UpCmdDailyWelfareInfo',
    input: {},
    down: 'DownCmdDailyWelfareInfo',
    when: unlocked(SYSTEM_UNLOCK.DailyWelfare),
  },
  { cmd: 'UpCmdHyperBossPkData', input: {}, down: 'DownCmdHyperBossPkData' },
  { cmd: 'UpCmdRelationshipInfo', input: { type: 1 }, down: 'DownCmdRelationshipInfo' },
  { cmd: 'UpCmdRelationshipInfo', input: { type: 2 }, down: 'DownCmdRelationshipInfoApply' },
  { cmd: 'UpCmdFriendRank', input: { rankType: 1 }, down: 'DownCmdFriendRanks' },
  { cmd: 'UpCmdExpeditionInfo', input: {}, down: 'DownCmdExpeditionInfo' },
  { cmd: 'UpCmdCustomGetInfo', input: {}, down: 'DownCmdCustomGetInfo' },
  { cmd: 'UpCmdHomepageBackgroundInfo', input: {}, down: 'DownCmdHomepageBackgroundInfo' },
  { cmd: 'UpCmdGameClubInfo', input: {}, down: 'DownCmdGameClubInfo' },
  // `sendGuildInfoRequestData(false, false)`：`isWaitJumpGuildHome = false`
  { cmd: 'UpCmdGuildInfo', input: { isWaitJumpGuildHome: false }, down: 'DownCmdGuildInfo', when: guildUnlocked },
  {
    cmd: 'UpCmdGuildDetail',
    input: {},
    down: 'DownCmdGuildDetail',
    when: hasGuild,
  },
  { cmd: 'UpCmdBattleOptionPrizeInfo', input: {}, down: 'DownCmdBattleOptionPrizeInfo' },
  // 主页发送 `manualOpen = false`；只有兑换页签自己的请求会设置它
  {
    cmd: 'UpCmdSEquipShopInfo',
    input: { manualOpen: false },
    down: 'DownCmdSEquipShopInfo',
    when: unlocked(SYSTEM_UNLOCK.SEquipShop),
  },
  { cmd: 'UpCmdCurseBattleInfo', input: {}, down: 'DownCmdCurseBattleInfo' },
  {
    cmd: 'UpCmdEquipPresetInfo',
    input: {},
    down: 'DownCmdEquipPresetInfo',
    when: unlocked(SYSTEM_UNLOCK.EquipPresetEndless),
  },
  { cmd: 'UpCmdGalaxyBattleInfo', input: {}, down: 'DownCmdGalaxyBattleInfo' },
  { cmd: 'UpCmdStarsGateInfo', input: {}, down: 'DownCmdStarsGateInfo' },
  { cmd: 'UpCmdStarsGateBuildInfo', input: {}, down: 'DownCmdStarsGateBuildInfo' },
  { cmd: 'UpCmdFoolsSpecInfo', input: {}, down: 'DownCmdFoolsSpecInfo', when: unlocked(SYSTEM_UNLOCK.FoolsSpec) },
  { cmd: 'UpCmdStageSynchroInfo', input: {}, down: 'DownCmdStageSynchroInfo' },
  { cmd: 'UpCmdTriathlonInfo', input: {}, down: 'DownCmdTriathlonInfo' },
  { cmd: 'UpCmdSkinExtraPartInfo', input: {}, down: 'DownCmdSkinExtraPartInfo' },
  { cmd: 'UpCmdEndlessTierInfo', input: {}, down: 'DownCmdEndlessTierInfo' },
  { cmd: 'UpCmdChatHeartbeat', input: {}, down: 'DownCmdChatHeartbeat' },
  {
    cmd: 'UpCmdUltimateWeaponInfo',
    input: {},
    down: 'DownCmdUltimateWeaponInfo',
    when: unlocked(SYSTEM_UNLOCK.UltimateWeapon),
  },
  { cmd: 'UpCmdUltimateWeaponModuleInfo', input: {}, down: 'DownCmdUltimateWeaponModuleInfo' },
  { cmd: 'UpCmdSlotMachineInfo', input: {}, down: 'DownCmdSlotMachineInfo' },
  { cmd: 'UpCmdStarDomainInfo', input: {}, down: 'DownCmdStarDomainInfo' },
  { cmd: 'UpCmdStarDomainJournalInfo', input: {}, down: 'DownCmdStarDomainJournalInfo' },
  { cmd: 'UpCmdThreeBodyStarRaceInfo', input: {}, down: 'DownCmdThreeBodyStarRaceInfo' },
  { cmd: 'UpCmdCoopCardBattleInfo', input: {}, down: 'DownCmdCoopCardBattleInfo' },
  { cmd: 'UpCmdThreeBodyTokenShopInfo', input: {}, down: 'DownCmdThreeBodyTokenShopInfo' },
  {
    cmd: 'UpCmdPlayerReturnInfo',
    input: {},
    down: 'DownCmdPlayerReturnInfo',
    when: (ctx) => ctx.isReturnPlayer === true,
  },
  {
    cmd: 'UpCmdProcurementStationInfo',
    input: {},
    down: 'DownCmdProcurementStationInfo',
    when: (ctx, tables) =>
      ctx.isReturnPlayer === true || !systemLock(tables, SYSTEM_UNLOCK.ProcurementStation, ctx.counts).locked,
  },
  { cmd: 'UpCmdCatchUpFundInfo', input: {}, down: 'DownCmdCatchUpFundInfo' },
  { cmd: 'UpCmdMultiTowerInfo', input: { stageType: 13 }, down: 'DownCmdMultiTowerInfo' },
  { cmd: 'UpCmdRefreshShopInfo', input: { shopType: 1 }, down: 'DownCmdRefreshShopInfo' },
  { cmd: 'UpCmdPVPShopShow', input: { refresh: false }, down: 'DownCmdPVPShopShow' },
  {
    cmd: 'UpCmdMultiTowerFundInfo',
    input: {},
    down: 'DownCmdMultiTowerFundInfo',
    when: (ctx, tables) =>
      !systemLock(tables, SYSTEM_UNLOCK.MultiTower, ctx.counts).locked &&
      multiTowerFundIsOpen(tables, ctx.now ?? Date.now()),
  },
  { cmd: 'UpCmdDouyinUrlLink', input: {}, down: 'DownCmdDouyinUrlLink', when: (ctx) => ctx.isDouyinApp === true },
];

/** 主页请求的响应，去掉 `head`，按 `DownCmd` 名称索引。 */
export type PanelData = Record<string, Record<string, unknown>>;

/** 去掉 `head` 的响应：客户端处理器读取的内容（`e.data`）。 */
export function bodyOf(response: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(response).filter(([key]) => key !== 'head'));
}

export interface MainPageOptions {
  log?: Logger;
  /** 默认：内置配置表。 */
  tables?: GameTables;
}

export class MainPage {
  readonly #protocol: ProtocolClient;
  readonly #log: Logger;
  readonly #tables: GameTables;

  constructor(protocol: ProtocolClient, options: MainPageOptions = {}) {
    this.#protocol = protocol;
    this.#log = (options.log ?? noopLogger).child('main-page');
    this.#tables = options.tables ?? GAME_TABLES;
  }

  /** 该上下文会发送的请求，按客户端顺序排列。 */
  requests(ctx: MainPageContext): MainPageRequest[] {
    return MAIN_PAGE_REQUESTS.filter((request) => request.when === undefined || request.when(ctx, this.#tables)).map(
      (request) =>
        request.cmd === 'UpCmdGuildDetail' && ctx.guildId !== undefined
          ? { ...request, input: { ...request.input, guildId: ctx.guildId } }
          : request,
    );
  }

  /**
   * 发送一个 `UpCmdMultiRequest`，包含客户端在该状态下会发送的请求。服务器以失败应答的子请求
   * 会被忽略，就像客户端不设置该处理器的数据一样。
   */
  async fetch(ctx: MainPageContext): Promise<PanelData> {
    const requests = this.requests(ctx);
    if (requests.length === 0) return {};
    const items = requests.map((request) => ({ cmd: request.cmd, input: request.input }));
    let result: BatchResult;
    try {
      result = await this.#protocol.front.batch(items, { allowFailure: true });
    } catch (err) {
      this.#log.warn(`main-page batch failed: ${String(err)}`, { event: 'main-page.error' });
      return {};
    }
    if (!isOk(result.response)) {
      this.#log.warn(`main-page batch answered state ${result.response.head?.state ?? '?'}`, {
        event: 'main-page.state',
        data: { state: result.response.head?.state },
      });
      return {};
    }
    const panels: PanelData = {};
    requests.forEach((request, index) => {
      const child = result.children[index];
      const response = child?.response;
      if (response === undefined) {
        this.#log.debug(`${request.cmd} has no answer in the batch`, {
          event: 'main-page.missing',
          data: { cmd: request.cmd },
        });
        return;
      }
      if (!isOk(response)) {
        this.#log.warn(`${request.cmd} answered state ${response.head?.state ?? '?'}`, {
          event: 'main-page.state',
          data: { cmd: request.cmd, state: response.head?.state },
        });
        return;
      }
      const body = bodyOf(response);
      const existing = panels[request.down];
      panels[request.down] = existing === undefined ? body : { ...existing, ...body };
    });
    return panels;
  }
}
