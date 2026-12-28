// The client's main-page requests: `NetHandleCloverImpl.fetchPlayerData` records every request the
// main page handlers send and wraps them in one `UpCmdMultiRequest` (`finishRecordBatchRequests`).
// Each child keeps its own `head` and sequence number; only the outer request is encrypted.
//
// The console sends the same batch after login and on `refreshDaily`, with the fields the client
// sets and the conditions its request wrappers check (system unlocks, activity windows, return
// player, guild, …). Answers are stored by `DownCmd` name, as the client's handlers keep them.

import { isOk, type ProtocolClient } from '@ltzj/protocol';
import { GAME_TABLES, type GameTables } from './game-tables.ts';
import { noopLogger } from './log/index.ts';
import type { Logger } from './log/types.ts';
import { convertStringToTimestamp, SERVER_TIMEZONE_OFFSET_HOURS } from './notice.ts';
import { SYSTEM_UNLOCK, systemLock, type StageCounts } from './unlock.ts';

/** One child of the main-page `UpCmdMultiRequest`. */
export interface MainPageRequest {
  cmd: string;
  input: Record<string, unknown>;
  /** The key of the answer in `PanelData`: the answering command's name. */
  down: string;
  /** The guard the client's sender checks before recording the request. */
  when?: (ctx: MainPageContext, tables: GameTables) => boolean;
}

/** The player state the main-page request guards read. */
export interface MainPageContext {
  /** Stage counters for `SystemUnlockMgr`. */
  counts: StageCounts;
  /** `DownCmdLogin.playerReturnBaseData.returnState > 0` (`PlayerData.isReturnPlayer`). */
  isReturnPlayer?: boolean;
  /** `DownCmdGuildInfo.info.guildId`; `"0"` (or absent) means no guild. */
  guildId?: string;
  /** `DownCmdIndex.smax` (`ProtosparData.isHasSMaxEquip`). */
  hasSMaxEquip?: boolean;
  /** The `SceneMain` advantage-equipment refresh (`advantageRefreshTime > 0` after the first week). */
  advantageEquips?: boolean;
  /** The DouYin app build sends `UpCmdDouyinUrlLink`; the Android build does not. */
  isDouyinApp?: boolean;
  /** Server time in ms (`TimeTool.currentTime`). */
  now?: number;
}

function unlocked(system: number): (ctx: MainPageContext, tables: GameTables) => boolean {
  return (ctx, tables) => !systemLock(tables, system, ctx.counts).locked;
}

/** `SignData.MoonIsStart`: month/day from the first `moonBonusActivity` row, in server time. */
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

/** `FestivalSignData`: the active row's window, or the newest row when none is active. */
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

/** `FundMonthlyMgr.getIsStart`: between the first phase's start and the last phase's end. */
export function fundMonthlyIsStart(tables: GameTables, now: number): boolean {
  const rows = tables.fundMonthlyValue;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return false;
  return now >= 1000 * convertStringToTimestamp(first.dtStart) && now <= 1000 * convertStringToTimestamp(last.dtEnd);
}

/** `MultiTowerFundMgr.isActivityOpen`: between the first activity's start and the last one's end. */
export function multiTowerFundIsOpen(tables: GameTables, now: number): boolean {
  const rows = tables.multiTowerFundActivity;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return false;
  return now >= 1000 * convertStringToTimestamp(first.startTime) && now <= 1000 * convertStringToTimestamp(last.endTime);
}

const festivalOpen: MainPageRequest['when'] = (ctx, tables) =>
  !systemLock(tables, SYSTEM_UNLOCK.FestivalSignBonus, ctx.counts).locked
  && festivalSignInProgress(tables, ctx.now ?? Date.now());

const guildUnlocked: MainPageRequest['when'] = (ctx, tables) =>
  !systemLock(tables, SYSTEM_UNLOCK.GuildShow, ctx.counts).locked
  && !systemLock(tables, SYSTEM_UNLOCK.GuildOpen, ctx.counts).locked;

const hasGuild: MainPageRequest['when'] = (ctx) =>
  typeof ctx.guildId === 'string' && ctx.guildId !== '' && ctx.guildId !== '0';

/** In the order the client's main-page handlers send them (`SceneMain.doInit`). */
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
  { cmd: 'UpCmdPeriodicGiftInfo', input: {}, down: 'DownCmdPeriodicGiftInfo', when: unlocked(SYSTEM_UNLOCK.PeriodicGift) },
  {
    cmd: 'UpCmdMoonBonusInfo', input: {}, down: 'DownCmdMoonBonusInfo',
    when: (ctx, tables) => moonBonusIsStart(tables, ctx.now ?? Date.now()),
  },
  { cmd: 'UpCmdMoonGiftInfo', input: {}, down: 'DownCmdMoonGiftInfo', when: unlocked(SYSTEM_UNLOCK.PeriodicGift) },
  { cmd: 'UpCmdEnergyGiftInfo', input: {}, down: 'DownCmdEnergyGiftInfo', when: unlocked(SYSTEM_UNLOCK.EnergyGift) },
  {
    cmd: 'UpCmdFundMonthlyInfo', input: {}, down: 'DownCmdFundMonthlyInfo',
    when: (ctx, tables) => fundMonthlyIsStart(tables, ctx.now ?? Date.now()),
  },
  { cmd: 'UpCmdSignBonusInfo', input: {}, down: 'DownCmdSignBonusInfo' },
  { cmd: 'UpCmdFundDailyInfo', input: {}, down: 'DownCmdFundDailyInfo' },
  { cmd: 'UpCmdFuelFundInfo', input: {}, down: 'DownCmdFuelFundInfo' },
  { cmd: 'UpCmdWishlistInfo', input: {}, down: 'DownCmdWishlistInfo', when: unlocked(SYSTEM_UNLOCK.Wishlist) },
  // `sendTurnTableShowRequestData`: `isRefresh = false`
  { cmd: 'UpCmdTurnTableShow', input: { isRefresh: false }, down: 'DownCmdTurnTableShow' },
  { cmd: 'UpCmdSpecialTreasureInfo', input: {}, down: 'DownCmdSpecialTreasureInfo' },
  { cmd: 'UpCmdTreasureShopInfo', input: {}, down: 'DownCmdTreasureShopInfo' },
  { cmd: 'UpCmdSpringDiscountInfo', input: {}, down: 'DownCmdSpringDiscountInfo' },
  { cmd: 'UpCmdFestivalSignBonusInfo', input: {}, down: 'DownCmdFestivalSignBonusInfo', when: festivalOpen },
  { cmd: 'UpCmdFestivalLuckyInfo', input: {}, down: 'DownCmdFestivalLuckyInfo', when: festivalOpen },
  { cmd: 'UpCmdPilotTreasureInfo', input: {}, down: 'DownCmdPilotTreasureInfo' },
  { cmd: 'UpCmdPilotPotentialInfo', input: {}, down: 'DownCmdPilotPotentialInfo', when: unlocked(SYSTEM_UNLOCK.PilotPotential) },
  {
    cmd: 'UpCmdAdvantageEquipInfo', input: {}, down: 'DownCmdAdvantageEquipInfo',
    when: (ctx) => ctx.advantageEquips === true,
  },
  { cmd: 'UpCmdBattleArray', input: {}, down: 'DownCmdBattleArray' },
  { cmd: 'UpCmdHeroPkData', input: {}, down: 'DownCmdHeroPkData' },
  { cmd: 'UpCmdBossPkData', input: {}, down: 'DownCmdBossPkData' },
  { cmd: 'UpCmdPeriodPkData', input: {}, down: 'DownCmdPeriodPkData' },
  {
    cmd: 'UpCmdProtosparInfo', input: {}, down: 'DownCmdProtosparInfo',
    when: (ctx, tables) => !(systemLock(tables, SYSTEM_UNLOCK.Protospar, ctx.counts).locked && ctx.hasSMaxEquip !== true),
  },
  { cmd: 'UpCmdFestivalGatherCardInfo', input: {}, down: 'DownCmdFestivalGatherCardInfo', when: unlocked(SYSTEM_UNLOCK.FestivalGatherCard) },
  { cmd: 'UpCmdSkinCenterInfo', input: {}, down: 'DownCmdSkinCenterInfo', when: unlocked(SYSTEM_UNLOCK.SkinCenter) },
  { cmd: 'UpCmdSkinShopInfo', input: {}, down: 'DownCmdSkinShopInfo' },
  { cmd: 'UpCmdSecondaryPwdInfo', input: {}, down: 'DownCmdSecondaryPwdInfo' },
  {
    cmd: 'UpCmdMultiTowerFestivalInfo', input: {}, down: 'DownCmdMultiTowerFestivalInfo',
    when: unlocked(SYSTEM_UNLOCK.MultiTowerFestival),
  },
  { cmd: 'UpCmdExchangeShopInfo', input: {}, down: 'DownCmdExchangeShopInfo', when: unlocked(SYSTEM_UNLOCK.ExchangeShop) },
  { cmd: 'UpCmdDailyWelfareInfo', input: {}, down: 'DownCmdDailyWelfareInfo', when: unlocked(SYSTEM_UNLOCK.DailyWelfare) },
  { cmd: 'UpCmdHyperBossPkData', input: {}, down: 'DownCmdHyperBossPkData' },
  { cmd: 'UpCmdRelationshipInfo', input: { type: 1 }, down: 'DownCmdRelationshipInfo' },
  { cmd: 'UpCmdRelationshipInfo', input: { type: 2 }, down: 'DownCmdRelationshipInfo' },
  { cmd: 'UpCmdFriendRank', input: { rankType: 1 }, down: 'DownCmdFriendRanks' },
  { cmd: 'UpCmdExpeditionInfo', input: {}, down: 'DownCmdExpeditionInfo' },
  { cmd: 'UpCmdCustomGetInfo', input: {}, down: 'DownCmdCustomGetInfo' },
  { cmd: 'UpCmdHomepageBackgroundInfo', input: {}, down: 'DownCmdHomepageBackgroundInfo' },
  { cmd: 'UpCmdGameClubInfo', input: {}, down: 'DownCmdGameClubInfo' },
  // `sendGuildInfoRequestData(false, false)`: `isWaitJumpGuildHome = false`
  { cmd: 'UpCmdGuildInfo', input: { isWaitJumpGuildHome: false }, down: 'DownCmdGuildInfo', when: guildUnlocked },
  {
    cmd: 'UpCmdGuildDetail', input: {}, down: 'DownCmdGuildDetail', when: hasGuild,
  },
  { cmd: 'UpCmdBattleOptionPrizeInfo', input: {}, down: 'DownCmdBattleOptionPrizeInfo' },
  // the main page sends `manualOpen = false`; only the 兑换 tab's own request sets it
  { cmd: 'UpCmdSEquipShopInfo', input: { manualOpen: false }, down: 'DownCmdSEquipShopInfo', when: unlocked(SYSTEM_UNLOCK.SEquipShop) },
  { cmd: 'UpCmdCurseBattleInfo', input: {}, down: 'DownCmdCurseBattleInfo' },
  { cmd: 'UpCmdEquipPresetInfo', input: {}, down: 'DownCmdEquipPresetInfo', when: unlocked(SYSTEM_UNLOCK.EquipPresetEndless) },
  { cmd: 'UpCmdGalaxyBattleInfo', input: {}, down: 'DownCmdGalaxyBattleInfo' },
  { cmd: 'UpCmdStarsGateInfo', input: {}, down: 'DownCmdStarsGateInfo' },
  { cmd: 'UpCmdStarsGateBuildInfo', input: {}, down: 'DownCmdStarsGateBuildInfo' },
  { cmd: 'UpCmdFoolsSpecInfo', input: {}, down: 'DownCmdFoolsSpecInfo', when: unlocked(SYSTEM_UNLOCK.FoolsSpec) },
  { cmd: 'UpCmdStageSynchroInfo', input: {}, down: 'DownCmdStageSynchroInfo' },
  { cmd: 'UpCmdTriathlonInfo', input: {}, down: 'DownCmdTriathlonInfo' },
  { cmd: 'UpCmdSkinExtraPartInfo', input: {}, down: 'DownCmdSkinExtraPartInfo' },
  { cmd: 'UpCmdEndlessTierInfo', input: {}, down: 'DownCmdEndlessTierInfo' },
  { cmd: 'UpCmdChatHeartbeat', input: {}, down: 'DownCmdChatHeartbeat' },
  { cmd: 'UpCmdUltimateWeaponInfo', input: {}, down: 'DownCmdUltimateWeaponInfo', when: unlocked(SYSTEM_UNLOCK.UltimateWeapon) },
  { cmd: 'UpCmdUltimateWeaponModuleInfo', input: {}, down: 'DownCmdUltimateWeaponModuleInfo' },
  { cmd: 'UpCmdSlotMachineInfo', input: {}, down: 'DownCmdSlotMachineInfo' },
  { cmd: 'UpCmdStarDomainInfo', input: {}, down: 'DownCmdStarDomainInfo' },
  { cmd: 'UpCmdStarDomainJournalInfo', input: {}, down: 'DownCmdStarDomainJournalInfo' },
  { cmd: 'UpCmdThreeBodyStarRaceInfo', input: {}, down: 'DownCmdThreeBodyStarRaceInfo' },
  { cmd: 'UpCmdCoopCardBattleInfo', input: {}, down: 'DownCmdCoopCardBattleInfo' },
  { cmd: 'UpCmdThreeBodyTokenShopInfo', input: {}, down: 'DownCmdThreeBodyTokenShopInfo' },
  {
    cmd: 'UpCmdPlayerReturnInfo', input: {}, down: 'DownCmdPlayerReturnInfo',
    when: (ctx) => ctx.isReturnPlayer === true,
  },
  {
    cmd: 'UpCmdProcurementStationInfo', input: {}, down: 'DownCmdProcurementStationInfo',
    when: (ctx, tables) => ctx.isReturnPlayer === true || !systemLock(tables, SYSTEM_UNLOCK.ProcurementStation, ctx.counts).locked,
  },
  { cmd: 'UpCmdCatchUpFundInfo', input: {}, down: 'DownCmdCatchUpFundInfo' },
  { cmd: 'UpCmdMultiTowerInfo', input: { stageType: 13 }, down: 'DownCmdMultiTowerInfo' },
  { cmd: 'UpCmdRefreshShopInfo', input: { shopType: 1 }, down: 'DownCmdRefreshShopInfo' },
  { cmd: 'UpCmdPVPShopShow', input: { refresh: false }, down: 'DownCmdPVPShopShow' },
  {
    cmd: 'UpCmdMultiTowerFundInfo', input: {}, down: 'DownCmdMultiTowerFundInfo',
    when: (ctx, tables) => !systemLock(tables, SYSTEM_UNLOCK.MultiTower, ctx.counts).locked
      && multiTowerFundIsOpen(tables, ctx.now ?? Date.now()),
  },
  { cmd: 'UpCmdDouyinUrlLink', input: {}, down: 'DownCmdDouyinUrlLink', when: (ctx) => ctx.isDouyinApp === true },
];

/** The answers of the main-page requests, without their `head`, by `DownCmd` name. */
export type PanelData = Record<string, Record<string, unknown>>;

/** A response without its `head`: what the client's handlers read (`e.data`). */
export function bodyOf(response: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(response).filter(([key]) => key !== 'head'));
}

export interface MainPageOptions {
  log?: Logger;
  /** Default: the packaged tables. */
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

  /** The requests this context sends, in the client's order. */
  requests(ctx: MainPageContext): MainPageRequest[] {
    return MAIN_PAGE_REQUESTS
      .filter((request) => request.when === undefined || request.when(ctx, this.#tables))
      .map((request) => (request.cmd === 'UpCmdGuildDetail' && ctx.guildId !== undefined
        ? { ...request, input: { ...request.input, guildId: ctx.guildId } }
        : request));
  }

  /**
   * Sends one `UpCmdMultiRequest` with the requests the client sends for this state. A child the
   * server answers with a failure is left out, as the client leaves that handler's data unset.
   */
  async fetch(ctx: MainPageContext): Promise<PanelData> {
    const requests = this.requests(ctx);
    if (requests.length === 0) return {};
    const items = requests.map((request) => ({ cmd: request.cmd, input: request.input }));
    let result;
    try {
      result = await this.#protocol.front.batch(items, { allowFailure: true });
    } catch (err) {
      this.#log.warn(`main-page batch failed: ${String(err)}`, { event: 'main-page.error' });
      return {};
    }
    if (!isOk(result.response)) {
      this.#log.warn(`main-page batch answered state ${result.response.head?.state ?? '?'}`, {
        event: 'main-page.state', data: { state: result.response.head?.state },
      });
      return {};
    }
    const panels: PanelData = {};
    requests.forEach((request, index) => {
      const child = result.children[index];
      const response = child?.response;
      if (response === undefined) {
        this.#log.debug(`${request.cmd} has no answer in the batch`, { event: 'main-page.missing', data: { cmd: request.cmd } });
        return;
      }
      if (!isOk(response)) {
        this.#log.warn(`${request.cmd} answered state ${response.head?.state ?? '?'}`, {
          event: 'main-page.state', data: { cmd: request.cmd, state: response.head?.state },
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
