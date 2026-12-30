// Web 控制台的游戏层：扫码登录（通过 @ltzj/wechat-qr）、SQLite 中的账号、
// 其在线会话（每个账号一个 ProtocolClient + Features + 心跳）、CDN 公告和
// 目录数据的版本号。这里的任何内容都不绑定到端口或请求，因此测试用假的 ns、
// 假的 fetch 和假的二维码提供者来驱动它。

import { randomBytes } from 'node:crypto';
import { isExpired } from '@ltzj/cdkey';
import {
  applyAdvanceStep,
  applyBossSweep,
  applyConvertExpConsume,
  applyDailyClaim,
  applyFriendEnergy,
  applyGuildBossReward,
  applyGuildBossSweep,
  applyGuildContribute,
  applyPassClaim,
  applyPeriodSweep,
  applySell,
  applySignClaim,
  applyStageSweep,
  applyUpgradeStep,
  bodyOf,
  bossSweepCost,
  equipmentView,
  periodSweepCost,
  planAdvanceStep,
  planAutoUpgradeNext,
  planBatchSplit,
  planConvertExchange,
  planConvertExp,
  planMix,
  planSell,
  planSplit,
  planUpgradeStep,
  claimDaily,
  claimPass,
  claimSign,
  consoleSink,
  createLogger,
  Features,
  GAME_TABLES,
  guildView,
  LoginLimitError,
  NoPacing,
  Notices,
  Pacing,
  redact,
  signClaimable,
  signJudgement,
  signViews,
  SOLO_TOWER_DAILY_BEACON_ID,
  SOLO_TOWER_SWEEP_MAX_TIMES,
  sweepView,
  SYSTEM_UNLOCK,
  systemLock,
  type BattlePassView,
  type ClaimJudgement,
  type SignClaimKey,
  type HeartbeatOptions,
  type Logger,
  type LoginOutcome,
  type XsdkLoginResult,
} from '@ltzj/features';
import { loadNs, type Ns } from '@ltzj/ns';
import {
  describeFailure,
  findZone,
  HTTP_COMMAND_COUNT,
  HTTP_TIMEOUT_MS,
  isOk,
  loadCatalogSync,
  ProtocolClient,
  RELEASE_ZONE,
  Session,
  WS_COMMAND_COUNT,
  type Catalog,
  type Fetch,
  type GameResponse,
  type ResponseEvent,
} from '@ltzj/protocol';
import {
  newDeviceId,
  QrLoginError,
  UgClient,
  WeChatQrLogin,
  type QrCodeEvent,
  type UgCredentials,
  type WeChatQrLoginOptions,
} from '@ltzj/wechat-qr';
import { DEFAULT_QUICK_CLAIM_PREFERENCES, quickClaimPreferences } from '../../shared/schemas.ts';
import type {
  AccountCdkey,
  AccountCdkeyRedeemResult,
  AccountCdkeys,
  AccountDetail,
  AccountEventData,
  AccountEquipment,
  AccountGuild,
  AccountSweep,
  ClaimResult,
  ClaimSummary,
  CdkeyRedeemResult,
  ClaimInput,
  EquipmentActionInput,
  EquipmentActionOutcome,
  GameAccount,
  GameLogEntry,
  GameNotices,
  GameVersion,
  GameVersionCheck,
  GuildActionInput,
  GuildActionOutcome,
  QrState,
  QuickClaimEventData,
  QuickClaimGroup,
  QuickClaimItemResult,
  QuickClaimPreferences,
  QuickClaimResult,
  QuickClaimTaskState,
  RedeemCdkeysInput,
  SweepActionInput,
  SweepActionOutcome,
} from '../../shared/schemas.ts';
import { CdkeyService, type CdkeyCatalogEntry } from '../cdkeys.ts';
import type { EventBus } from '../events.ts';
import type { GameAccountRow, Store, UsedCdkeyRow } from '../store.ts';
import { redeemCdkeys, type JitterBatchOptions } from './cdkey-batch.ts';
import { claimableRewardActions, quickClaimGuildLabel } from './quick-claim.ts';
import { mergeClaimSummaries, parseRewardText, summaryForClaim, summaryFromNamedItems } from './reward-summary.ts';
import { GameError, type GameActor, type GameService } from './service.ts';
import {
  accountRewards,
  indexNickname,
  parseJson,
  parsePanels,
  parseSelf,
  playerSummary,
  recordOf,
  selfFromFriendList,
  stageCountsOf,
} from './snapshot.ts';

/** 扫码登录发出的事件；`WeChatQrLogin` 是真实实现，测试会传入自己的实现。 */
export interface QrProviderEvents {
  qrcode: (code: QrCodeEvent) => void;
  scanned: () => void;
}

export interface QrProvider {
  on<K extends keyof QrProviderEvents>(event: K, listener: QrProviderEvents[K]): () => void;
  cancel(): void;
  obtainLoginResult(): Promise<XsdkLoginResult>;
}

export interface GameManagerOptions {
  store: Store;
  bus: EventBus;
  /** 默认：来自 @ltzj/ns 的 `loadNs()`，首次使用时加载一次。 */
  ns?: () => Promise<Ns>;
  /** 仅测试用：替换协议、扫码登录和公告的 fetch。 */
  fetch?: Fetch;
  /** 运行时热更后的目录；默认加载包内的目录。 */
  catalog?: Catalog;
  /** 默认：`new WeChatQrLogin(options)`。 */
  qrFactory?: (options: WeChatQrLoginOptions) => QrProvider;
  /** 默认：`new UgClient(credentials, { fetch })`。测试可以注入假的实现。 */
  ugFactory?: (credentials: UgCredentials) => Pick<UgClient, 'autoLogin'>;
  logger?: Logger;
  now?: () => number;
  /** 公告缓存多久，默认 60 秒。 */
  noticesTtlMs?: number;
  /** 线上版本检测结果缓存多久，默认 5 分钟。 */
  versionCheckTtlMs?: number;
  /** 在线账号多久没有控制台操作后自动下线；默认 5 分钟。 */
  idleOfflineMs?: number;
  /** 控制台用户多久没有事件流后其账号下线；默认 10 秒。 */
  presenceGraceMs?: number;
  /**
   * 登录后 `ClientPipeline` 的节奏控制；默认使用其自身设置（80–260 毫秒，与客户端一致）。
   * 测试传入 `false`。
   */
  pacing?: Pacing | false;
  /** 每个账号心跳的选项；测试会注入手动定时器。 */
  heartbeatOptions?: HeartbeatOptions;
  /** 服务端兑换码目录；默认是基于同一 store 的未启动 `CdkeyService`。 */
  cdkeys?: CdkeyService;
  /** 快速领取完成后的防抖窗口（毫秒）；窗口内重复调用直接返回上次结果，默认 1500。 */
  quickClaimDebounceMs?: number;
}

interface OnlineAccount {
  accountId: number;
  ownerId: number;
  protocol: ProtocolClient;
  features: Features;
  /** 停止此账号的协议日志监听器。 */
  offTraffic: () => void;
  since: number;
  /** `PlayerData.isReturnPlayer`：`DownCmdLogin.playerReturnBaseData.returnState > 0`。 */
  returnPlayer: boolean;
  /** `GuildMgr.guildId`：从每次主页 `DownCmdGuildInfo` 更新，无战队时为 `"0"`。 */
  guildId: string;
  /** 心跳已投递的 `sysMsgs`，按 id 保存。 */
  messages: Map<number, unknown>;
  /** 此账号最近一次控制台操作的 Unix 毫秒时间；驱动空闲自动下线。 */
  lastActiveAt: number;
}

interface QrEntry {
  state: QrState;
  ownerId: number;
  /**
   * 本次扫码尝试的 `ug_device_id`：`add` 时为新的 id（新账号自己的 id），`relogin` 时为
   * 现有账号的 id，以便重新扫码后保留设备身份。
   */
  deviceId: string;
  /** 在 `relogin` 模式下要刷新的账号行；`add` 模式下为 `undefined`。 */
  relogin?: GameAccountRow;
  qr?: QrProvider;
  features?: Features;
  /** 扫码登录拿到账号 id 之前的协议日志；该行保存后冲刷。 */
  offTraffic?: () => void;
  flushLogs?: (accountId: number) => void;
  cancelled: boolean;
  createdAt: number;
}

type GameLogInput = Omit<GameLogEntry, 'id' | 'accountId'>;

/** 已完成的扫码登录在 `GET /api/game/qr/:id` 中可读多久。 */
const QR_KEEP_MS = 30 * 60 * 1000;
const DEFAULT_NOTICES_TTL_MS = 60 * 1000;
/** 线上版本检测结果默认缓存 5 分钟，避免频繁请求热更 CDN。 */
const DEFAULT_VERSION_CHECK_TTL_MS = 5 * 60 * 1000;
/** 在线账号超过此时间没有控制台活动会自动下线。 */
const IDLE_OFFLINE_MS = 5 * 60 * 1000;
/** 多久检查一次空闲会话。 */
const IDLE_CHECK_MS = 60 * 1000;
/** 控制台用户离开多久后其在线账号下线。 */
const PRESENCE_GRACE_MS = 10_000;
/** 快速领取完成后的默认防抖窗口。 */
const DEFAULT_QUICK_CLAIM_DEBOUNCE_MS = 1500;
/** 一次快速领取最多执行的奖励 / 每日 / 商店条目数（防止异常数据造成死循环）。 */
const QUICK_CLAIM_MAX_ACTIONS = 80;
/** 同一个限次条目在一次快速领取里最多连续领取的次数。 */
const QUICK_CLAIM_MAX_ATTEMPTS_PER_KEY = 30;
/** 进程内存中每个账号保留多少条协议日志帧。 */
const MAX_GAME_LOGS = 300;
/** 请求体是紧凑 JSON；过长会被截断，避免主页批次刷爆 SSE。 */
const MAX_LOG_BODY_CHARS = 12_000;

function logBody(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(redact(value)) ?? '';
  } catch {
    text = String(value);
  }
  return text.length > MAX_LOG_BODY_CHARS ? `${text.slice(0, MAX_LOG_BODY_CHARS)}…(${text.length} chars)` : text;
}

/** 如何称呼一次应答：id 匹配时用请求的 down 命令，否则用具有该 down id 的命令。 */
function downCommandName(protocol: ProtocolClient, event: ResponseEvent): string {
  const id = event.response.head?.cmdId;
  const ok =
    event.response.head?.success === true &&
    (event.response.head.state === undefined || event.response.head.state === 0);
  if (event.request.cmd.downId === id && event.request.cmd.down) return event.request.cmd.down;
  const match = protocol.catalog.commands.find((command) => command.downId === id)?.down;
  if (match !== undefined && match !== null) return match;
  if (ok && event.request.cmd.down) return event.request.cmd.down;
  return ok ? `cmd ${String(id)}` : 'error reply';
}

const stoppedError = (err: unknown): boolean => err instanceof QrLoginError && err.code === 'stopped';

/** 根据 `DownCmdLogin.playerReturnBaseData` 判断 `PlayerData.isReturnPlayer`。 */
function isReturnPlayer(login: LoginOutcome['login']): boolean {
  const base = recordOf(login.playerReturnBaseData);
  return Number(base.returnState) > 0;
}

/** 战令格子/快捷领取/任务 key 的可领取判定。 */
function passClaimJudgement(passes: readonly BattlePassView[], key: string): ClaimJudgement | undefined {
  for (const pass of passes) {
    const claim = pass.claims.find((entry) => entry.key === key);
    if (claim !== undefined) return claim.judgment;
    for (const level of pass.levels) {
      const cell = level.cells.find((entry) => entry.key === key);
      if (cell !== undefined) return cell.judgment;
    }
    const task = pass.tasks.find((entry) => entry.key === key);
    if (task !== undefined) return task.judgment;
  }
  return undefined;
}

/**
 * 表示兑换码本身已使用 / 过期 / 无效 / 未知的服务端拒绝（区别于服务器繁忙、
 * 会话丢失或传输失败等暂时性拒绝）。按控制台规则，这些也会连同服务端消息一起
 * 记为账号已使用。
 */
const CDKEY_FINAL_STATES: ReadonlySet<number> = new Set([
  15, // DataExpired
  18, // DataAlreadyHandled
  1000, // ParamError
  1001, // ParamInvalid
]);
const CDKEY_FINAL_MESSAGE =
  /已(?:经)?(?:被)?(?:使用|兑换|领取|领过|失效|过期)|重复使用|不能重复|不可重复|无法重复|不能再次|不可再次|无法再次|不能再|不可再|无法再|失效|无效|过期|不存在|兑换码(?:错误|不对|不正确)/;

function isCdkeyFinalRefusal(response: GameResponse): boolean {
  const state = response.head?.state;
  if (typeof state === 'number' && CDKEY_FINAL_STATES.has(state)) return true;
  const message = typeof response.head?.msg === 'string' ? response.head.msg : '';
  return CDKEY_FINAL_MESSAGE.test(message);
}

/** 新兑换码优先，其次按到期时间从晚到早；永久兑换码排在有时限的之后。 */
function compareCdkeys(left: AccountCdkey, right: AccountCdkey): number {
  if (left.isNew !== right.isNew) return Number(right.isNew) - Number(left.isNew);
  const first = left.expiry.endsAt;
  const second = right.expiry.endsAt;
  if (first !== second) {
    if (first === undefined) return 1;
    if (second === undefined) return -1;
    return second - first;
  }
  return left.code.localeCompare(right.code);
}

/** 去掉 `head` 后的应答体：客户端处理器读取的 `e.data`。 */
function responseBody(response: GameResponse): Record<string, unknown> {
  return bodyOf(response as unknown as Record<string, unknown>) as Record<string, unknown>;
}

/** `GuildNetResultState`（`GuildEnum.ts`）中控制台可能遇到的战队请求消息。 */
const GUILD_STATE_MESSAGES: Readonly<Record<number, string>> = {
  1: '战队名称不合法',
  2: '战队名称重复',
  3: '战队简称不合法',
  4: '战队简称重复',
  5: '战队宣言不合法',
  7: '战队人数已满',
  8: '已申请过该战队',
  9: '战队已解散',
  10: '条件不满足',
  15: '权限不足',
  16: '未加入战队',
  18: '已加入其他战队',
  20: '申请不存在',
  22: '公告不合法',
};

/** 每日条目的操作动词：需要花费货币的商店条目叫「购买」，其余叫「领取」。 */
function claimVerbOf(
  rewards: { daily: readonly { key: string; cost?: unknown }[] },
  input: ClaimInput,
): '领取' | '购买' | '兑换' | '收赠' {
  if (input.kind === 'friendEnergy') return '收赠';
  if (input.kind === 'soloSupply') return '兑换';
  if (input.kind === 'daily') {
    const item = rewards.daily.find((entry) => entry.key === input.key);
    if (item?.cost !== undefined) return '购买';
  }
  return '领取';
}

function guildResultMessage(state: number): string {
  return GUILD_STATE_MESSAGES[state] ?? `战队返回状态 ${state}`;
}

/** 线上 `top-version.json` 里的一组版本标识。 */
interface TopVersionEntry {
  hash: string;
  timestamp: number;
}

interface TopVersionPublish {
  version: TopVersionEntry;
  forceHotUpdate: TopVersionEntry;
  forceUpgrade: TopVersionEntry;
  packageUrl: string;
}

function recordOfValue(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function topVersionEntry(value: unknown): TopVersionEntry {
  const raw = recordOfValue(value);
  return {
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    timestamp: typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp) ? raw.timestamp : 0,
  };
}

function parseTopVersion(value: unknown): TopVersionPublish {
  const raw = recordOfValue(value);
  const version = topVersionEntry(raw.version);
  if (version.hash === '') throw new Error('top-version.json 缺少 version.hash');
  return {
    version,
    forceHotUpdate: topVersionEntry(raw.forceHotUpdate),
    forceUpgrade: topVersionEntry(raw.forceUpgrade),
    packageUrl: typeof raw.packageUrl === 'string' ? raw.packageUrl : '',
  };
}

export class GameManager implements GameService {
  readonly #store: Store;
  readonly #bus: EventBus;
  readonly #loadNs: () => Promise<Ns>;
  readonly #fetch: Fetch | undefined;
  readonly #qrFactory: (options: WeChatQrLoginOptions) => QrProvider;
  readonly #ugFactory: (credentials: UgCredentials) => Pick<UgClient, 'autoLogin'>;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #noticesTtlMs: number;
  readonly #versionCheckTtlMs: number;
  readonly #idleOfflineMs: number;
  readonly #presenceGraceMs: number;
  readonly #pacing: Pacing | false | undefined;
  readonly #heartbeatOptions: HeartbeatOptions | undefined;
  readonly #cdkeys: CdkeyService;
  readonly #quickClaimDebounceMs: number;
  /** 正在进行快速领取的账号：同一账号并发请求共享同一个 Promise。 */
  readonly #quickClaims = new Map<number, Promise<QuickClaimResult>>();
  /** 最近一次快速领取结果；短时间内的重复请求直接返回它（防抖）。 */
  readonly #quickClaimLast = new Map<number, { at: number; runtime: OnlineAccount; result: QuickClaimResult }>();
  /** 正在进行兑换调用的账号；每个账号同一时间只允许一个批次。 */
  readonly #redeemLocks = new Set<number>();
  /** 正在进行战队操作的账号；每个账号同一时间只允许一个操作。 */
  readonly #guildLocks = new Set<number>();
  /** 正在进行扫荡的账号；每个账号同一时间只允许一个请求。 */
  readonly #sweepLocks = new Set<number>();
  readonly #equipmentLocks = new Set<number>();

  #nsPromise: Promise<Ns> | undefined;
  #catalog: Catalog | undefined;
  #version: GameVersion | undefined;
  #noticesCache: { view: GameNotices; at: number } | undefined;
  #versionCheckCache: { view: GameVersionCheck; at: number } | undefined;

  readonly #online = new Map<number, OnlineAccount>();
  readonly #qr = new Map<string, QrEntry>();
  readonly #logs = new Map<number, GameLogEntry[]>();
  #logSeq = 1;
  readonly #idleTimer: ReturnType<typeof setInterval>;
  readonly #unsubscribePresence: () => void;
  /** 每个用户的宽限定时器：userId → 用于取消待执行的下线操作。 */
  readonly #awayTimers = new Map<number, ReturnType<typeof setTimeout>>();

  constructor(options: GameManagerOptions) {
    this.#store = options.store;
    this.#bus = options.bus;
    this.#loadNs = options.ns ?? (() => loadNs());
    this.#fetch = options.fetch;
    this.#catalog = options.catalog;
    this.#qrFactory = options.qrFactory ?? ((qrOptions) => new WeChatQrLogin(qrOptions));
    this.#ugFactory =
      options.ugFactory ??
      ((credentials) => new UgClient(credentials, this.#fetch === undefined ? {} : { fetch: this.#fetch }));
    this.#logger =
      options.logger ?? createLogger({ sinks: [{ sink: consoleSink({ stream: process.stderr }), level: 'info' }] });
    this.#now = options.now ?? (() => Date.now());
    this.#noticesTtlMs = options.noticesTtlMs ?? DEFAULT_NOTICES_TTL_MS;
    this.#versionCheckTtlMs = options.versionCheckTtlMs ?? DEFAULT_VERSION_CHECK_TTL_MS;
    this.#idleOfflineMs = options.idleOfflineMs ?? IDLE_OFFLINE_MS;
    this.#presenceGraceMs = options.presenceGraceMs ?? PRESENCE_GRACE_MS;
    this.#pacing = options.pacing;
    this.#heartbeatOptions = options.heartbeatOptions;
    this.#quickClaimDebounceMs = Math.max(0, options.quickClaimDebounceMs ?? DEFAULT_QUICK_CLAIM_DEBOUNCE_MS);
    this.#cdkeys =
      options.cdkeys ??
      new CdkeyService({
        store: options.store,
        ...(options.now === undefined ? {} : { now: options.now }),
      });
    this.#idleTimer = setInterval(
      () => this.#sweepIdle(),
      Math.min(IDLE_CHECK_MS, Math.max(100, this.#idleOfflineMs / 2)),
    );
    this.#idleTimer.unref();
    // 当控制台用户的最后一条事件流关闭时（关闭标签页、网络丢失、客户端崩溃），
    // 短暂宽限期后让*该用户的*在线账号下线。宽限期覆盖 SPA 页面切换的情况：
    // 旧流关闭后片刻新流才打开；其他用户的在线状态不会保持此用户的会话存活，
    // 反之亦然。
    this.#unsubscribePresence = this.#bus.onUserPresence((userId, online) => {
      const pending = this.#awayTimers.get(userId);
      if (pending !== undefined) {
        clearTimeout(pending);
        this.#awayTimers.delete(userId);
      }
      if (online) return;
      const timer = setTimeout(() => {
        this.#awayTimers.delete(userId);
        this.#offlineUser(userId, 'disconnected');
      }, this.#presenceGraceMs);
      timer.unref();
      this.#awayTimers.set(userId, timer);
    });
  }

  // ── 账号 ────────────────────────────────────────────────────────────────────

  accounts(actor: GameActor): GameAccount[] {
    const rows = this.#store.gameAccounts().filter((row) => row.userId === actor.id);
    const nicknames = this.#store.playerNicknames();
    return rows.map((row) => this.#publicAccount(row, nicknames.get(row.id) ?? ''));
  }

  async online(accountId: number, actor: GameActor): Promise<GameAccount> {
    const row = this.#rowFor(accountId, actor);
    if (this.#online.has(row.id)) return this.#publicAccount(row);
    if (row.xsdkUid === '' || row.xsdkToken === '')
      throw new GameError(400, '这个账号没有保存的 SDK 登录结果，请重新扫码登录');

    // 重启后的客户端所做的事：AutoLoginDialog 将 uid/token/deviceID 发给 /user/autoLogin
    // 获取新的 loginResult，然后 UpCmdAppLogin（用新 token）→ UpCmdLogin（空 head）
    // → 完整登录后管线 → 心跳。把旧 token 重放给 UpCmdAppLogin 会让服务端以
    // DecryptError(2) 登录失败，请重试 拒绝。
    const session = new Session(row.url === '' ? {} : { url: row.url });
    this.#logs.delete(row.id);
    const { protocol, features } = await this.#createFeatures(session);
    const offTraffic = this.#attachTraffic(protocol, (entry) => this.#recordLog(row.id, entry, row.userId));
    let loginResult: XsdkLoginResult;
    let outcome: LoginOutcome;
    let friendList: GameResponse | undefined;
    let soloTowerInfo: GameResponse | undefined;
    try {
      const config = await features.auth.xsdkConfig();
      const credentials = this.#ugCredentials(config);
      loginResult = await this.#ugFactory(credentials).autoLogin({
        loginType: Number(row.accountType) || 4,
        uid: row.xsdkUid,
        token: row.xsdkToken,
        deviceId: row.deviceId,
      });
      const captured = await this.#loginAndCapture(features, loginResult);
      outcome = captured.outcome;
      friendList = captured.friendList;
      soloTowerInfo = captured.soloTowerInfo;
    } catch (err) {
      offTraffic();
      features.heartbeat.stop();
      features.close();
      if (err instanceof LoginLimitError) throw new GameError(409, err.message);
      // /user/autoLogin 失败（token 过期）或登录链失败意味着此账号需要在现有设备 id 上
      // 重新扫码登录，而不是新建账号
      throw new GameError(502, `上线失败：${describeFailure(err)}，请重新扫码登录`);
    }
    const openId = outcome.openId;
    const now = this.#now();
    const data = features.protocol.session;
    this.#store.updateGameAccount(row.id, {
      openId,
      url: features.protocol.url,
      uid: data.uid,
      sid: data.sid,
      serverId: data.data.serverId ?? null,
      flowType: data.data.flowType ?? null,
      registered: data.data.registered === undefined ? null : data.data.registered ? 1 : 0,
      loggedInAt: data.data.loggedInAt ?? now,
      deviceId: row.deviceId,
      xsdkUid: String(loginResult.uid ?? row.xsdkUid),
      xsdkToken: String(loginResult.token ?? row.xsdkToken),
      name: String(loginResult.name ?? row.name),
      loginName: String(loginResult.loginName ?? row.loginName),
      wxOpenId: loginResult.wxOpenID ?? row.wxOpenId,
      accountType: String(loginResult.accountType ?? row.accountType),
      newAccount: loginResult.newAccount === true || String(loginResult.newAccount) === '1' ? 1 : 0,
      now,
    });
    this.#saveLoginSnapshot(row.id, outcome.index, friendList, soloTowerInfo, data.uid, now);
    this.#stopRuntime(row.id);
    const runtime: OnlineAccount = {
      accountId: row.id,
      ownerId: row.userId,
      protocol,
      features,
      offTraffic,
      since: now,
      returnPlayer: isReturnPlayer(outcome.login),
      guildId: '0',
      messages: new Map(),
      lastActiveAt: now,
    };
    this.#online.set(row.id, runtime);
    this.#watchHeartbeat(runtime);
    await this.#fetchMainPage(row.id, runtime);
    await this.#autoClaimSigns(row, runtime);
    const updated = this.#store.gameAccount(row.id) ?? row;
    this.#publishAccount('online', row.id, row.userId, this.#publicAccount(updated));
    return this.#publicAccount(updated);
  }

  // ── 详情、刷新、领取 ────────────────────────────────────────────────────────

  detail(accountId: number, actor: GameActor): AccountDetail {
    const row = this.#rowFor(accountId, actor);
    this.#touch(row.id);
    return this.#detailFor(row);
  }

  logs(accountId: number, actor: GameActor): GameLogEntry[] {
    const row = this.#rowFor(accountId, actor);
    this.#touch(row.id);
    return [...(this.#logs.get(accountId) ?? [])];
  }

  accountCdkeys(accountId: number, actor: GameActor): AccountCdkeys {
    const row = this.#rowFor(accountId, actor);
    this.#touch(row.id);
    return this.#accountCdkeysView(row);
  }

  /**
   * 兑换单个兑换码或全部有效未使用的兑换码。每个兑换码都是独立的 `UpCmdCdKey` 请求，
   * 由我们自己的并发抖动池启动——不是客户端的 `UpCmdMultiRequest` 批次，后者只应
   * 用在真实客户端使用它的地方。只有服务端应答成功后才将兑换码记录为
   * 已使用。
   */
  async redeemCdkeys(accountId: number, actor: GameActor, input: RedeemCdkeysInput): Promise<AccountCdkeyRedeemResult> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再兑换');
    this.#touch(row.id);
    if (this.#redeemLocks.has(row.id)) throw new GameError(409, '这个账号正在兑换兑换码，请稍候');
    this.#redeemLocks.add(row.id);
    try {
      const now = runtime.protocol.clock.currentTime;
      const view = this.#accountCdkeysView(row);
      let results: CdkeyRedeemResult[];
      if ('all' in input) {
        const codes = view.valid.map((entry) => entry.code);
        if (codes.length === 0) return { results: [], cdkeys: view };
        results = await redeemCdkeys(codes, (code) => this.#sendCdkey(row, runtime, code), this.#cdkeyBatchOptions());
      } else {
        const code = input.code;
        if (!view.valid.some((entry) => entry.code === code)) {
          throw new GameError(409, this.#cdkeyRefusal(row, code, now));
        }
        results = [await this.#sendCdkey(row, runtime, code)];
      }
      return { results, cdkeys: this.#accountCdkeysView(row) };
    } finally {
      this.#redeemLocks.delete(row.id);
    }
  }

  // ── 战队 (guild) ─────────────────────────────────────────────────────────────

  accountGuild(accountId: number, actor: GameActor): AccountGuild {
    const row = this.#rowFor(accountId, actor);
    this.#touch(row.id);
    return this.#accountGuildView(row);
  }

  /** 在真实客户端打开战队界面：GuildInfo → GuildDetail → GuildBossInfo。 */
  async refreshGuild(accountId: number, actor: GameActor): Promise<AccountGuild> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再刷新战队');
    this.#touch(row.id);
    if (this.#guildLocks.has(row.id)) throw new GameError(409, '这个账号正在操作战队，请稍候');
    this.#guildLocks.add(row.id);
    try {
      await this.#reloadGuild(row, runtime);
      return this.#accountGuildView(row);
    } finally {
      this.#guildLocks.delete(row.id);
    }
  }

  async guildAction(accountId: number, actor: GameActor, input: GuildActionInput): Promise<GuildActionOutcome> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再操作战队');
    this.#touch(row.id);
    if (this.#guildLocks.has(row.id)) throw new GameError(409, '这个账号正在操作战队，请稍候');
    this.#guildLocks.add(row.id);
    try {
      const view = this.#accountGuildView(row);
      const snapshot = this.#store.snapshot(row.id);
      if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新');
      const index = parseJson(snapshot.indexJson);
      const panels = parsePanels(parseJson(snapshot.panelsJson));
      if (input.kind === 'sweep') {
        const check = view.boss?.sweep;
        if (
          view.boss === undefined ||
          view.boss === null ||
          check === undefined ||
          !check.available ||
          check.cardItemId === undefined
        ) {
          throw new GameError(409, check?.reason ?? '当前不能扫荡战队BOSS');
        }
        let response: GameResponse;
        try {
          response = await runtime.protocol.front.send(
            'UpCmdGuildBossSweep',
            { sweepCardId: check.cardItemId },
            { allowFailure: true },
          );
        } catch (err) {
          throw new GameError(502, `扫荡失败：${describeFailure(err)}`);
        }
        if (!isOk(response)) {
          return {
            ok: false,
            message: response.head?.msg || '扫荡失败',
            ...(typeof response.head?.state === 'number' ? { state: response.head.state } : {}),
            guild: view,
          };
        }
        const body = responseBody(response);
        applyGuildBossSweep(GAME_TABLES, index, panels, body);
        this.#saveGameSnapshot(row, index, panels);
        return { ok: true, guild: this.#accountGuildView(row) };
      }
      if (input.kind === 'reward') {
        const boss = view.boss;
        if (boss === undefined || boss === null || !boss.loaded) {
          throw new GameError(409, boss?.lockReason ?? '还没有拉取战队BOSS信息，请刷新');
        }
        const action = input.type === 1 ? boss.dailyRewardAction : boss.stageRewardAction;
        if (!action.available) throw new GameError(409, action.reason ?? '当前没有可领取的战队BOSS奖励');
        let response: GameResponse;
        try {
          response = await runtime.protocol.front.send(
            'UpCmdGainGuildBossReward',
            { activityId: boss.activityId, type: input.type },
            { allowFailure: true },
          );
        } catch (err) {
          throw new GameError(502, `领取失败：${describeFailure(err)}`);
        }
        if (!isOk(response)) {
          return {
            ok: false,
            message: response.head?.msg || '领取失败',
            ...(typeof response.head?.state === 'number' ? { state: response.head.state } : {}),
            guild: view,
          };
        }
        const body = responseBody(response);
        const ids = Array.isArray(body.gainRewardIds)
          ? body.gainRewardIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))
          : [];
        applyGuildBossReward(panels, input.type, ids);
        this.#saveGameSnapshot(row, index, panels);
        return { ok: true, gainRewardIds: ids, guild: this.#accountGuildView(row) };
      }
      const option = view.contributes.find((entry) => entry.type === input.type);
      if (option === undefined) throw new GameError(409, '没有这种战队捐献方式');
      // 客户端只提供两个按钮：捐献一次，或捐献所有剩余次数。
      if (input.num === 1) {
        if (!option.single.available) throw new GameError(409, option.single.reason ?? '当前不能捐献');
      } else if (input.num === option.remainTimes && option.remainTimes > 0) {
        if (!option.all.available) throw new GameError(409, option.all.reason ?? '当前不能捐献');
      } else {
        throw new GameError(409, `客户端不会发送这个捐献次数（只能捐献 1 次或剩余 ${option.remainTimes} 次）`);
      }
      let response: GameResponse;
      try {
        response = await runtime.protocol.front.send(
          'UpCmdGuildContribute',
          { type: input.type, num: input.num },
          { allowFailure: true },
        );
      } catch (err) {
        throw new GameError(502, `捐献失败：${describeFailure(err)}`);
      }
      if (!isOk(response)) {
        return {
          ok: false,
          message: response.head?.msg || '捐献失败',
          ...(typeof response.head?.state === 'number' ? { state: response.head.state } : {}),
          guild: view,
        };
      }
      const body = responseBody(response);
      const state = typeof body.state === 'number' ? body.state : Number(body.state ?? 0);
      if (state !== 0) {
        return { ok: false, state, message: guildResultMessage(state), guild: view };
      }
      applyGuildContribute(GAME_TABLES, index, panels, input.type, input.num, body);
      this.#saveGameSnapshot(row, index, panels);
      return { ok: true, guild: this.#accountGuildView(row) };
    } finally {
      this.#guildLocks.delete(row.id);
    }
  }

  // ── 扫荡 (sweep) ─────────────────────────────────────────────────────────────

  accountSweep(accountId: number, actor: GameActor): AccountSweep {
    const row = this.#rowFor(accountId, actor);
    this.#touch(row.id);
    return this.#accountSweepView(row);
  }

  async sweepAction(accountId: number, actor: GameActor, input: SweepActionInput): Promise<SweepActionOutcome> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再扫荡');
    this.#touch(row.id);
    if (this.#sweepLocks.has(row.id)) throw new GameError(409, '这个账号正在扫荡，请稍候');
    this.#sweepLocks.add(row.id);
    try {
      const view = this.#accountSweepView(row);
      const snapshot = this.#store.snapshot(row.id);
      if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新');
      const index = parseJson(snapshot.indexJson);
      const panels = parsePanels(parseJson(snapshot.panelsJson));
      if (input.kind === 'stage') {
        const modeView = input.mode === 'normal' ? view.normal : view.hero;
        const stage = modeView.stages.find(
          (entry) => entry.stageId === input.stageId && entry.subStageId === input.subStageId,
        );
        if (stage === undefined) throw new GameError(409, '这个关卡不在可扫荡列表里');
        if (!stage.sweep.available) {
          throw new GameError(409, `不能扫荡：${stage.sweep.reason ?? '当前条件不满足'}（客户端不会发这个请求）`);
        }
        if (view.card.itemId === undefined) throw new GameError(409, '背包里找不到扫荡卡');
        let response: GameResponse;
        try {
          response = await runtime.protocol.front.send(
            'UpCmdSweep',
            {
              type: stage.battleMode,
              id: stage.stageId,
              subId: stage.subStageId,
              sweepCardId: view.card.itemId,
            },
            { allowFailure: true },
          );
        } catch (err) {
          throw new GameError(502, `扫荡失败：${describeFailure(err)}`);
        }
        if (!isOk(response)) {
          return {
            ok: false,
            message: response.head?.msg || '扫荡失败',
            ...(typeof response.head?.state === 'number' ? { state: response.head.state } : {}),
            sweep: view,
          };
        }
        applyStageSweep(GAME_TABLES, index, panels, input.mode, input.stageId, input.subStageId);
        this.#saveGameSnapshot(row, index, panels);
        try {
          await this.#reload(row, runtime, false);
        } catch (err) {
          this.#logger.warn(`sweep succeeded but the refresh failed: ${describeFailure(err)}`);
        }
        return { ok: true, sweep: this.#accountSweepView(row) };
      }
      if (input.kind === 'period') {
        const stage = view.period.stages.find(
          (entry) => entry.stageId === input.stageId && entry.subId === input.subId,
        );
        if (stage === undefined) throw new GameError(409, '没有这个活动关卡');
        const force = input.force === true;
        if (!stage.sweep.available && !force) {
          throw new GameError(409, `不能扫荡：${stage.sweep.reason ?? '当前条件不满足'}（客户端不会发这个请求）`);
        }
        if (input.count < 1 || (!force && input.count > stage.maxCount)) {
          throw new GameError(409, `客户端不会发送这个扫荡次数（1..${stage.maxCount}）`);
        }
        const cost = periodSweepCost(GAME_TABLES, stage.stageId, stage.subId, input.count);
        if (!force && view.energy < cost.energy) throw new GameError(409, `体力不足（需要 ${cost.energy}）`);
        let response: GameResponse;
        try {
          response = await runtime.protocol.front.send(
            'UpCmdPeriodSweep',
            { id: stage.stageId, subId: stage.subId, count: input.count },
            { allowFailure: true },
          );
        } catch (err) {
          throw new GameError(502, `扫荡失败：${describeFailure(err)}`);
        }
        if (!isOk(response)) {
          return {
            ok: false,
            message: response.head?.msg || '扫荡失败',
            ...(typeof response.head?.state === 'number' ? { state: response.head.state } : {}),
            sweep: view,
          };
        }
        applyPeriodSweep(index, panels, stage.stageId, input.count, cost);
        this.#saveGameSnapshot(row, index, panels);
        try {
          await this.#reload(row, runtime, false);
        } catch (err) {
          this.#logger.warn(`sweep succeeded but the refresh failed: ${describeFailure(err)}`);
        }
        return { ok: true, sweep: this.#accountSweepView(row) };
      }
      const stage = view.boss.stages.find((entry) => entry.stageId === input.stageId && entry.subId === input.subId);
      if (stage === undefined) throw new GameError(409, '没有这个 BOSS 关卡');
      // 探查模式（明确偏离真实客户端）：跳过客户端前置校验，由服务端决定是否拒绝
      const force = input.force === true;
      if (!stage.sweep.available && !force) {
        throw new GameError(409, `不能扫荡：${stage.sweep.reason ?? '当前条件不满足'}（客户端不会发这个请求）`);
      }
      if (input.count < 1 || (!force && input.count > stage.maxCount)) {
        throw new GameError(409, `客户端不会发送这个扫荡次数（1..${stage.maxCount}）`);
      }
      const cost = bossSweepCost(GAME_TABLES, index, panels, stage.stageId, stage.subId, input.count);
      if (!force && view.coin < cost.coin) throw new GameError(409, `金币不足（需要 ${cost.coin}）`);
      if (!force && cost.diamond > view.diamond) {
        throw new GameError(409, `钻石不足（购买 ${cost.buyUsed} 张挑战券需要 ${cost.diamond}）`);
      }
      let response: GameResponse;
      try {
        response = await runtime.protocol.front.send(
          'UpCmdBossSweep',
          { id: stage.stageId, subId: stage.subId, count: input.count },
          { allowFailure: true },
        );
      } catch (err) {
        throw new GameError(502, `扫荡失败：${describeFailure(err)}`);
      }
      if (!isOk(response)) {
        return {
          ok: false,
          message: response.head?.msg || '扫荡失败',
          ...(typeof response.head?.state === 'number' ? { state: response.head.state } : {}),
          sweep: view,
        };
      }
      applyBossSweep(index, panels, stage.stageId, stage.subId, input.count, cost);
      this.#saveGameSnapshot(row, index, panels);
      try {
        await this.#reload(row, runtime, false);
      } catch (err) {
        this.#logger.warn(`sweep succeeded but the refresh failed: ${describeFailure(err)}`);
      }
      return { ok: true, sweep: this.#accountSweepView(row) };
    } finally {
      this.#sweepLocks.delete(row.id);
    }
  }

  // ── 背包装备 (equipment) ─────────────────────────────────────────────────────

  accountEquipment(accountId: number, actor: GameActor): AccountEquipment {
    const row = this.#rowFor(accountId, actor);
    this.#touch(row.id);
    return this.#accountEquipmentView(row);
  }

  async equipmentAction(
    accountId: number,
    actor: GameActor,
    input: EquipmentActionInput,
  ): Promise<EquipmentActionOutcome> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再操作装备');
    this.#touch(row.id);
    if (this.#equipmentLocks.has(row.id)) throw new GameError(409, '这个账号正在操作装备，请稍候');
    this.#equipmentLocks.add(row.id);
    try {
      const snapshot = this.#store.snapshot(row.id);
      if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新');
      const index = parseJson(snapshot.indexJson);
      const panels = parsePanels(parseJson(snapshot.panelsJson));
      let steps = 0;

      const sendAction = async (cmd: string, body: Record<string, unknown>) => {
        let response: GameResponse;
        try {
          response = await runtime.protocol.front.send(cmd, body, { allowFailure: true });
        } catch (err) {
          throw new GameError(502, `操作失败：${describeFailure(err)}`);
        }
        if (!isOk(response)) {
          return {
            ok: false as const,
            message: response.head?.msg || '操作失败',
            ...(typeof response.head?.state === 'number' ? { state: response.head.state } : {}),
          };
        }
        return { ok: true as const, response };
      };
      const reloadAfter = async (saveLocal: boolean): Promise<void> => {
        if (saveLocal) this.#saveGameSnapshot(row, index, panels);
        try {
          await this.#reload(row, runtime, false);
        } catch (err) {
          this.#logger.warn(`equipment action succeeded but the refresh failed: ${describeFailure(err)}`);
        }
      };
      const failOutcome = (message: string, state: number | undefined) => ({
        ok: false,
        message,
        ...(state === undefined ? {} : { state }),
        steps,
        equipment: this.#accountEquipmentView(row),
      });
      const runUpgradeLoop = async (targetId: number, allowAdvance: boolean) => {
        let stopReason: string | undefined;
        let advanceIndex = 1;
        for (let guard = 0; guard < 200; guard++) {
          if (allowAdvance) {
            const next = planAutoUpgradeNext(GAME_TABLES, index, targetId);
            if ('reason' in next) {
              stopReason = next.reason;
              break;
            }
            if (next.kind === 'upgrade') {
              const res = await sendAction('UpCmdUpgrade', { id: targetId, ids: next.plan.refs });
              if (!res.ok) return { failed: res } as const;
              applyUpgradeStep(GAME_TABLES, index, targetId, next.plan);
            } else {
              const res = await sendAction('UpCmdAdvance', {
                id: targetId,
                index: advanceIndex,
                ids: next.plan.refs,
              });
              if (!res.ok) return { failed: res } as const;
              advanceIndex += 1;
              applyAdvanceStep(GAME_TABLES, index, targetId, next.plan);
            }
            steps += 1;
            continue;
          }
          const plan = planUpgradeStep(GAME_TABLES, index, targetId);
          if (!plan.ok) {
            stopReason = plan.reason;
            break;
          }
          const res = await sendAction('UpCmdUpgrade', { id: targetId, ids: plan.plan.refs });
          if (!res.ok) return { failed: res } as const;
          applyUpgradeStep(GAME_TABLES, index, targetId, plan.plan);
          steps += 1;
        }
        return { stopReason } as const;
      };

      if (input.kind === 'upgrade' || input.kind === 'autoUpgrade') {
        const result = await runUpgradeLoop(input.targetId, input.kind === 'autoUpgrade');
        const failure = 'failed' in result ? result.failed : undefined;
        if (failure !== undefined) {
          if (steps > 0) await reloadAfter(true);
          return failOutcome(failure.message, failure.state);
        }
        if (steps === 0) {
          throw new GameError(409, `不能强化：${result.stopReason ?? '当前条件不满足'}（客户端不会发这个请求）`);
        }
        await reloadAfter(true);
        return {
          ok: true,
          message:
            result.stopReason === undefined
              ? `已执行 ${steps} 步强化`
              : `已执行 ${steps} 步强化/进阶，停止原因：${result.stopReason}`,
          steps,
          equipment: this.#accountEquipmentView(row),
        };
      }
      if (input.kind === 'advance') {
        const plan = planAdvanceStep(GAME_TABLES, index, input.targetId);
        if (!plan.ok) throw new GameError(409, `不能进阶：${plan.reason}（客户端不会发这个请求）`);
        const res = await sendAction('UpCmdAdvance', { id: input.targetId, index: 1, ids: plan.plan.refs });
        if (!res.ok) return failOutcome(res.message, res.state);
        applyAdvanceStep(GAME_TABLES, index, input.targetId, plan.plan);
        steps = 1;
        await reloadAfter(true);
        return { ok: true, steps, equipment: this.#accountEquipmentView(row) };
      }
      if (input.kind === 'sell') {
        const plan = planSell(GAME_TABLES, index, input.itemIds);
        if (!plan.ok) throw new GameError(409, `不能出售：${plan.reason}（客户端不会发这个请求）`);
        const res = await sendAction('UpCmdSell', { ids: plan.plan.refs });
        if (!res.ok) return failOutcome(res.message, res.state);
        applySell(index, plan.plan);
        steps = 1;
        await reloadAfter(true);
        return {
          ok: true,
          message: `出售 ${plan.plan.names.join('、')}，获得 ${plan.plan.coin} 金币`,
          steps,
          equipment: this.#accountEquipmentView(row),
        };
      }
      if (input.kind === 'split') {
        const plan = planSplit(GAME_TABLES, index, input.targetId);
        if (!plan.ok) throw new GameError(409, `不能分解：${plan.reason}（客户端不会发这个请求）`);
        const res = await sendAction('UpCmdSplit', { id: input.targetId });
        if (!res.ok) return failOutcome(res.message, res.state);
        steps = 1;
        await reloadAfter(false);
        return {
          ok: true,
          message: `分解获得：${plan.plan.itemsText}`,
          steps,
          equipment: this.#accountEquipmentView(row),
        };
      }
      if (input.kind === 'batchSplit') {
        const plan = planBatchSplit(GAME_TABLES, index, input.itemIds);
        if (!plan.ok) throw new GameError(409, `不能批量分解：${plan.reason}（客户端不会发这个请求）`);
        const res = await sendAction('UpCmdBatchSplit', { ids: plan.plan.ids });
        if (!res.ok) return failOutcome(res.message, res.state);
        steps = 1;
        await reloadAfter(false);
        return {
          ok: true,
          message: `已批量分解 ${plan.plan.count} 件装备`,
          steps,
          equipment: this.#accountEquipmentView(row),
        };
      }
      if (input.kind === 'mix') {
        const plan = planMix(GAME_TABLES, index, input.mixType);
        if (!plan.ok) throw new GameError(409, `不能合成：${plan.reason}（客户端不会发这个请求）`);
        const res = await sendAction('UpCmdMix', { id: input.mixType, ids: plan.plan.refs });
        if (!res.ok) return failOutcome(res.message, res.state);
        steps = 1;
        await reloadAfter(false);
        return { ok: true, steps, equipment: this.#accountEquipmentView(row) };
      }
      if (input.kind === 'convertExp') {
        let converted = 0;
        let failure: { message: string; state?: number } | undefined;
        for (let guard = 0; guard < 100; guard++) {
          const remaining = input.count === undefined ? undefined : Math.max(0, input.count - converted);
          if (remaining !== undefined && remaining <= 0) break;
          const plan = planConvertExp(GAME_TABLES, index, input.recipeId, remaining);
          if (!plan.ok) {
            if (converted === 0) throw new GameError(409, `不能转换：${plan.reason}（客户端不会发这个请求）`);
            break;
          }
          const res = await sendAction('UpCmdItemConvert', { type: plan.plan.type, items: plan.plan.items });
          if (!res.ok) {
            failure = { message: res.message, ...(res.state === undefined ? {} : { state: res.state }) };
            break;
          }
          converted += plan.plan.count;
          steps += 1;
          applyConvertExpConsume(index, plan.plan);
        }
        if (failure !== undefined) {
          await reloadAfter(false);
          if (steps === 0) {
            return {
              ok: false,
              message: failure.message,
              ...(failure.state === undefined ? {} : { state: failure.state }),
              steps,
              equipment: this.#accountEquipmentView(row),
            };
          }
          return {
            ok: false,
            message: `已转换 ${converted} 次后失败：${failure.message}`,
            ...(failure.state === undefined ? {} : { state: failure.state }),
            steps,
            equipment: this.#accountEquipmentView(row),
          };
        }
        await reloadAfter(false);
        return {
          ok: true,
          message: `已转换 ${converted} 次`,
          steps,
          equipment: this.#accountEquipmentView(row),
        };
      }
      const plan = planConvertExchange(GAME_TABLES, index, input.convertId, input.count);
      if (!plan.ok) throw new GameError(409, `不能转换：${plan.reason}（客户端不会发这个请求）`);
      const res = await sendAction('UpCmdItemConvert', { type: plan.plan.type, items: plan.plan.items });
      if (!res.ok) return failOutcome(res.message, res.state);
      steps = 1;
      await reloadAfter(false);
      return { ok: true, steps, equipment: this.#accountEquipmentView(row) };
    } finally {
      this.#equipmentLocks.delete(row.id);
    }
  }

  /** 再次发送 `UpCmdIndex` 和主页批次，与客户端的 `refreshDaily` 一样；两者都会存储。 */
  async refresh(accountId: number, actor: GameActor): Promise<AccountDetail> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再刷新');
    this.#touch(row.id);
    await this.#reload(row, runtime, true);
    return this.#detailFor(this.#store.gameAccount(row.id) ?? row);
  }

  async claim(accountId: number, actor: GameActor, input: ClaimInput): Promise<ClaimResult> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再领取');
    this.#touch(row.id);
    const gains: string[] = [];
    const onResponse = (response: GameResponse): void => {
      const gain = response.head?.gain;
      if (typeof gain === 'string' && gain !== '') gains.push(gain);
    };
    let before = this.#detailFor(row);
    if (before.rewards === null) throw new GameError(409, '还没有玩家数据，先刷新再领取');
    if (input.kind === 'actionAward' && input.actionId === SOLO_TOWER_DAILY_BEACON_ID) {
      before = await this.#autoSweepBeforeBeacon(row, runtime, before, onResponse);
    }
    if (before.rewards === null) throw new GameError(409, '还没有玩家数据，先刷新再领取');
    const rewards = before.rewards;
    const finish = (detail: AccountDetail): ClaimResult => ({
      ...detail,
      claimSummary: summaryForClaim(rewards, input, gains),
    });

    // 真实客户端不会发送的内容一律不发：领取校验根据相同的配置表和相同的
    // 服务端数据（`@ltzj/features` rewards.ts）决定
    let target: ClaimJudgement | undefined;
    let signKey: SignClaimKey | undefined;
    let command: string;
    let payload: Record<string, unknown>;
    if (input.kind === 'reward') {
      const item = rewards.rewards.find((entry) => entry.type === input.type && entry.id === input.id);
      if (item === undefined) throw new GameError(409, '该奖励不在可领列表里');
      target = item.judgment;
      // RewardMgr.sendGainRewardRequest：type = rewardType，ids = [id]，rewardIndex = chooseRewardId（0）
      command = 'UpCmdGainReward';
      payload = { type: input.type, ids: [input.id], rewardIndex: 0 };
    } else if (input.kind === 'actionAward') {
      const item = rewards.actionAwards.find((entry) => entry.actionId === input.actionId);
      if (item === undefined) throw new GameError(409, '该行动奖励不在可领列表里');
      target = item.judgment;
      // ActionAwardMgr.sendGainActionAwardRequestData(actionId, false)
      command = 'UpCmdGainActionAward';
      payload = { actionId: input.actionId, isNotShowReward: false };
    } else if (input.kind === 'mail') {
      const item = rewards.mails.find((entry) => entry.id === input.id);
      if (item === undefined) throw new GameError(409, '该邮件不在可领列表里');
      target = item.judgment;
      // MessageMgr.sendSysmsgItemRequestData：ids 为字符串，type = MessageType.System（3）
      command = 'UpCmdSysmsgItem';
      payload = { ids: [String(input.id)], type: 3 };
    } else if (input.kind === 'activityStage') {
      const item = rewards.activity.stages.find((entry) => entry.index === input.index);
      if (item === undefined) throw new GameError(409, '这个活跃度阶段不在列表里');
      target = item.judgment;
      // DailyTaskMgr.sendGainDailyTaskRewardRequestData(index)
      command = 'UpCmdGainDailyTaskReward';
      payload = { index: input.index };
    } else if (input.kind === 'pass') {
      const item = passClaimJudgement(rewards.passes, input.key);
      if (item === undefined) throw new GameError(409, '这一项不在战令奖励列表里');
      target = item;
      command = '';
      payload = {};
    } else if (input.kind === 'newbieSign' || input.kind === 'dailySign' || input.kind === 'totalDailySign') {
      const key: SignClaimKey =
        input.kind === 'newbieSign'
          ? { kind: 'newbie' }
          : input.kind === 'dailySign'
            ? { kind: 'daily' }
            : { kind: 'total', day: input.day };
      signKey = key;
      target = signJudgement(rewards.signs, key);
      if (key.kind === 'newbie') {
        command = 'UpCmdGainNewbieBonus';
        payload = { days: rewards.signs.newbie.claimDays };
      } else if (key.kind === 'daily') {
        command = 'UpCmdGainDailyBonus';
        payload = { days: rewards.signs.daily.claimDays };
      } else {
        command = 'UpCmdGainTotalDailyBonus';
        payload = { day: key.day };
      }
    } else if (input.kind === 'friendEnergy') {
      const energy = rewards.friendEnergy;
      if (!energy.oneClick.available) {
        throw new GameError(
          409,
          `不能收赠：${energy.oneClick.reason ?? '当前没有可领取或可回赠的好友体力'}（客户端不会发这个请求）`,
        );
      }
      target = { verdict: 'claimable' };
      command = 'UpCmdGiveAndGainAllFriendsEnergy';
      payload = {};
    } else if (input.kind === 'soloSupply') {
      const tower = rewards.soloTower;
      if (!tower.supply.available) {
        throw new GameError(409, `不能兑换：${tower.supply.reason ?? '当前不能兑换逐星补给'}（客户端不会发这个请求）`);
      }
      // PopupSoloTowerSweep 只有两个按钮：领 1 次、领 min(5, 持有信标数) 次
      if (input.num !== 1 && input.num !== tower.supply.maxTimes) {
        throw new GameError(409, `逐星补给只能兑换 1 次或 ${tower.supply.maxTimes} 次（客户端不会发这个请求）`);
      }
      target = { verdict: 'claimable' };
      command = 'UpCmdSoloTowerSweep';
      payload = { num: input.num };
    } else {
      // 每日物品：使用其所在面板自己的请求（有些会有多个，见 `claimDaily`）
      const item = rewards.daily.find((entry) => entry.key === input.key);
      if (item === undefined) throw new GameError(409, '这一项不在每日免费列表里');
      target = item.judgment;
      command = '';
      payload = {};
    }
    const verb = claimVerbOf(rewards, input);
    if (target === undefined || target.verdict !== 'claimable') {
      throw new GameError(409, `不能${verb}：${target.reason ?? target.verdict}（客户端不会发这个请求）`);
    }
    if (input.kind === 'daily') {
      return finish(await this.#claimDaily(row, runtime, input.key, verb === '购买' ? '购买' : '领取', onResponse));
    }
    if (input.kind === 'pass') return finish(await this.#claimPass(row, runtime, input.key, onResponse));
    if (signKey !== undefined) return finish(await this.#claimSign(row, runtime, signKey, onResponse));
    let response: GameResponse;
    try {
      response = await runtime.protocol.front.send(command, payload);
    } catch (err) {
      throw new GameError(502, `${verb}失败：${describeFailure(err)}`);
    }
    onResponse(response);
    if (input.kind === 'friendEnergy') {
      const snapshot = this.#store.snapshot(row.id);
      if (snapshot !== undefined) {
        const index = recordOf(parseJson(snapshot.indexJson));
        const panels = parsePanels(parseJson(snapshot.panelsJson));
        applyFriendEnergy(panels, index, responseBody(response));
        this.#store.saveSnapshot({
          accountId: row.id,
          indexJson: JSON.stringify(index),
          friendJson: snapshot.friendJson,
          messagesJson: snapshot.messagesJson,
          panelsJson: JSON.stringify(panels),
          updatedAt: this.#now(),
        });
      }
    }
    if (input.kind === 'mail') {
      // DownCmdSysmsgItem：客户端会在本地将该邮件标记为 HasGain（state 0）
      const message = runtime.messages.get(input.id);
      if (typeof message === 'object' && message !== null) {
        runtime.messages.set(input.id, { ...message, state: 0 });
        this.#store.saveSnapshotMessages(row.id, JSON.stringify([...runtime.messages.values()]), this.#now());
      }
    }
    try {
      await this.#reload(row, runtime, false);
    } catch (err) {
      this.#logger.warn(`claim succeeded but the refresh failed: ${describeFailure(err)}`);
    }
    return finish(this.#detailFor(this.#store.gameAccount(row.id) ?? row));
  }

  /**
   * 快速领取：在服务端一次性执行所有可领取的奖励、每日与商店条目，以及战队的
   * 扫荡 / 领奖 / 捐献。并发调用共享同一个 Promise，完成后的短时间窗口内重复
   * 调用直接返回上次结果（防抖），不会再次向游戏服务器发送请求。
   */
  /** 该账号的快速领取偏好；未保存或数据异常时返回全关默认值（兼容旧的数字次数格式）。 */
  #quickClaimPrefs(accountId: number): QuickClaimPreferences {
    const raw = this.#store.quickClaimPrefsJson(accountId);
    if (raw === undefined || raw === '') return { ...DEFAULT_QUICK_CLAIM_PREFERENCES };
    try {
      const data: unknown = JSON.parse(raw);
      const parsed = quickClaimPreferences.safeParse(data);
      if (parsed.success) return parsed.data;
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return { ...DEFAULT_QUICK_CLAIM_PREFERENCES };
      }
      const record = data as Record<string, unknown>;
      const boolOf = (key: keyof QuickClaimPreferences, legacyKey: string): boolean => {
        const value = record[key];
        if (typeof value === 'boolean') return value;
        const legacy = record[legacyKey];
        return typeof legacy === 'number' && legacy > 0;
      };
      return {
        energyBuy: boolOf('energyBuy', 'energyBuyTimes'),
        guildSweep: boolOf('guildSweep', 'guildSweepTimes'),
        guildCoinContribute: boolOf('guildCoinContribute', 'guildCoinContributeTimes'),
        guildDiamondContribute: boolOf('guildDiamondContribute', 'guildDiamondContributeTimes'),
      };
    } catch {
      return { ...DEFAULT_QUICK_CLAIM_PREFERENCES };
    }
  }

  updateQuickClaimPrefs(accountId: number, actor: GameActor, prefs: QuickClaimPreferences): QuickClaimPreferences {
    const row = this.#rowFor(accountId, actor);
    this.#touch(row.id);
    const parsed = quickClaimPreferences.parse(prefs);
    this.#store.saveQuickClaimPrefsJson(row.id, JSON.stringify(parsed));
    return parsed;
  }

  async quickClaim(accountId: number, actor: GameActor): Promise<QuickClaimResult> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再快速领取');
    this.#touch(row.id);
    const pending = this.#quickClaims.get(row.id);
    if (pending !== undefined) return pending;
    const last = this.#quickClaimLast.get(row.id);
    if (last !== undefined && last.runtime === runtime && this.#now() - last.at < this.#quickClaimDebounceMs) {
      const current = this.#store.gameAccount(row.id) ?? row;
      return {
        ...last.result,
        debounced: true,
        detail: this.#detailFor(current),
        guild: this.#accountGuildView(current),
      };
    }
    const task = this.#runQuickClaim(row, runtime, actor);
    this.#quickClaims.set(row.id, task);
    try {
      return await task;
    } finally {
      this.#quickClaims.delete(row.id);
    }
  }

  async #runQuickClaim(row: GameAccountRow, runtime: OnlineAccount, actor: GameActor): Promise<QuickClaimResult> {
    const items: QuickClaimItemResult[] = [];
    const itemByKey = new Map<string, QuickClaimItemResult>();
    const tasks: QuickClaimTaskState[] = [];
    const taskByKey = new Map<string, QuickClaimTaskState>();
    const attemptCounts = new Map<string, number>();
    const failedKeys = new Set<string>();
    const prefs = this.#quickClaimPrefs(row.id);
    const skipped = new Set<string>();
    const pacing = this.#pacing === false ? new NoPacing() : (this.#pacing ?? new Pacing());
    const alive = (): boolean => this.#online.get(row.id) === runtime;
    const currentRow = (): GameAccountRow => this.#store.gameAccount(row.id) ?? row;
    const failureMessage = (err: unknown): string => (err instanceof GameError ? err.message : describeFailure(err));
    let steps = 0;
    let running = true;

    const emit = (stage?: string): void => {
      const failed = items.filter((item) => !item.ok).length;
      this.#bus.publish<QuickClaimEventData>(
        'quick-claim',
        {
          accountId: row.id,
          tasks: tasks.map((task) => ({ ...task })),
          running,
          ...(stage === undefined ? {} : { stage }),
          succeeded: items.length - failed,
          failed,
        },
        { ownerId: actor.id },
      );
    };
    const ensureTask = (action: { key: string; label: string; group: QuickClaimGroup }): QuickClaimTaskState => {
      const existing = taskByKey.get(action.key);
      if (existing !== undefined) return existing;
      const task: QuickClaimTaskState = {
        key: action.key,
        label: action.label,
        group: action.group,
        status: 'pending',
      };
      tasks.push(task);
      taskByKey.set(task.key, task);
      return task;
    };
    const setTaskRunning = (task: QuickClaimTaskState): void => {
      task.status = 'running';
      delete task.message;
      emit();
    };
    const recordSuccess = (
      action: { key: string; label: string; group: QuickClaimGroup },
      rewards?: ClaimSummary,
    ): void => {
      const task = ensureTask(action);
      task.status = 'ok';
      task.times = (task.times ?? 0) + 1;
      delete task.message;
      const taskRewards = mergeClaimSummaries([task.rewards, rewards]);
      if (taskRewards !== undefined) task.rewards = taskRewards;
      const existing = itemByKey.get(action.key);
      if (existing !== undefined) {
        existing.ok = true;
        existing.times = task.times;
        delete existing.message;
        const merged = mergeClaimSummaries([existing.rewards, rewards]);
        if (merged !== undefined) existing.rewards = merged;
      } else {
        const item: QuickClaimItemResult = {
          key: action.key,
          label: action.label,
          group: action.group,
          ok: true,
          times: task.times,
          ...(rewards === undefined ? {} : { rewards }),
        };
        itemByKey.set(action.key, item);
        items.push(item);
      }
      emit();
    };
    const recordFailure = (action: { key: string; label: string; group: QuickClaimGroup }, message: string): void => {
      const task = ensureTask(action);
      const existing = itemByKey.get(action.key);
      // 同一个 key 已经成功过（例如限次项最后一次因服务端状态拒绝）：保留成功结果，只记录提示。
      if (existing?.ok === true) {
        task.message = message;
        emit();
        return;
      }
      task.status = 'failed';
      task.message = message;
      if (existing !== undefined) {
        existing.ok = false;
        existing.message = message;
      } else {
        const item: QuickClaimItemResult = {
          key: action.key,
          label: action.label,
          group: action.group,
          ok: false,
          message,
        };
        itemByKey.set(action.key, item);
        items.push(item);
      }
      emit();
    };

    // 先把当前可领取的奖励 / 每日 / 商店条目展示为待执行任务。
    const initialDetail = this.#detailFor(currentRow());
    const initialActions =
      initialDetail.rewards === null
        ? []
        : claimableRewardActions(initialDetail.rewards).filter(
            (action) => action.key !== 'daily:energyBuy' || prefs.energyBuy,
          );
    if (initialDetail.rewards !== null) {
      for (const action of initialActions) ensureTask(action);
      if (!prefs.energyBuy) {
        const energyBuy = initialDetail.rewards.daily.find((item) => item.key === 'energyBuy');
        if (energyBuy?.judgment.verdict === 'claimable') skipped.add('购买体力（钻石）');
      }
    }
    emit('正在准备快速领取…');

    // 1. 奖励 / 每日 / 商店：每次执行后重新判定；同一个限次条目可领取多次时连续领取直到不可领。
    for (let guard = 0; guard < QUICK_CLAIM_MAX_ACTIONS && alive(); guard++) {
      const detail = this.#detailFor(currentRow());
      if (detail.rewards === null) break;
      const actions = claimableRewardActions(detail.rewards).filter(
        (action) => action.key !== 'daily:energyBuy' || prefs.energyBuy,
      );
      for (const action of actions) ensureTask(action);
      const attemptLimit = (key: string): number =>
        key === 'daily:energyBuy'
          ? prefs.energyBuy
            ? QUICK_CLAIM_MAX_ATTEMPTS_PER_KEY
            : 0
          : QUICK_CLAIM_MAX_ATTEMPTS_PER_KEY;
      const next = actions.find(
        (action) => !failedKeys.has(action.key) && (attemptCounts.get(action.key) ?? 0) < attemptLimit(action.key),
      );
      if (next === undefined) break;
      attemptCounts.set(next.key, (attemptCounts.get(next.key) ?? 0) + 1);
      const task = ensureTask(next);
      if (steps > 0) await pacing.wait();
      steps += 1;
      setTaskRunning(task);
      try {
        const result = await this.claim(row.id, actor, next.input);
        recordSuccess(next, result.claimSummary);
      } catch (err) {
        const message = failureMessage(err);
        failedKeys.add(next.key);
        recordFailure(next, message);
        if (!alive()) break;
      }
    }

    // 2. 战队：必要时先按客户端的打开顺序拉取 BOSS 信息，再依次扫荡、领奖、捐献。
    let guild = this.#accountGuildView(currentRow());
    if (alive() && guild.unlocked && guild.inGuild) {
      let guildReady = true;
      const bossBefore = guild.boss;
      if (bossBefore?.unlocked === true && !bossBefore.loaded) {
        if (steps > 0) await pacing.wait();
        steps += 1;
        emit('正在刷新战队 BOSS 信息…');
        try {
          guild = await this.refreshGuild(row.id, actor);
        } catch (err) {
          guildReady = false;
          const message = failureMessage(err);
          recordFailure({ key: 'guild:refresh', label: '刷新战队 BOSS 信息', group: 'guild' }, message);
        }
      }
      if (guildReady) {
        const runGuild = async (input: GuildActionInput, rewards?: ClaimSummary): Promise<boolean> => {
          const key =
            input.kind === 'sweep'
              ? 'guild:sweep'
              : input.kind === 'reward'
                ? `guild:reward:${input.type}`
                : `guild:contribute:${input.type}`;
          const label = quickClaimGuildLabel(input, guild);
          const action = { key, label, group: 'guild' as const };
          const task = ensureTask(action);
          if (!alive()) return false;
          if (steps > 0) await pacing.wait();
          steps += 1;
          setTaskRunning(task);
          try {
            const outcome = await this.guildAction(row.id, actor, input);
            guild = outcome.guild;
            if (outcome.ok) {
              recordSuccess(action, rewards);
              return true;
            }
            recordFailure(action, outcome.message ?? '战队操作被服务端拒绝');
            return false;
          } catch (err) {
            recordFailure(action, failureMessage(err));
            return false;
          }
        };
        // 扫荡受挑战次数、扫荡卡与账号偏好限制；开关打开时耗尽可扫荡次数。
        const sweepBoss = guild.boss;
        if (sweepBoss?.unlocked === true && sweepBoss.sweep.available) {
          if (!prefs.guildSweep) {
            skipped.add('战队 BOSS 扫荡（消耗扫荡卡）');
          } else {
            for (let guard = 0; guard < QUICK_CLAIM_MAX_ACTIONS && alive(); guard++) {
              const boss = guild.boss;
              if (boss?.unlocked !== true || !boss.sweep.available) break;
              const note = `预计造成伤害 ${Math.round(boss.sweep.estimate).toLocaleString('zh-CN')}`;
              const ok = await runGuild({ kind: 'sweep' }, { items: [], note });
              if (!ok) break;
            }
          }
        }
        const rewardSummary = (
          rows: readonly { judgment: { verdict: string }; rewardsText: string }[],
          fallback: string,
        ): ClaimSummary => {
          const parsed = parseRewardText(
            rows
              .filter((row) => row.judgment.verdict === 'claimable')
              .map((row) => row.rewardsText)
              .join(' · '),
          );
          return parsed.length > 0 ? { items: parsed } : { items: [], note: fallback };
        };
        if (alive() && guild.boss?.unlocked === true && guild.boss.dailyRewardAction.available) {
          await runGuild({ kind: 'reward', type: 1 }, rewardSummary(guild.boss.dailyRewards, '已领取每日伤害奖励'));
        }
        if (alive() && guild.boss?.unlocked === true && guild.boss.stageRewardAction.available) {
          await runGuild({ kind: 'reward', type: 2 }, rewardSummary(guild.boss.stageRewards, '已领取阶段奖励'));
        }
        // 捐献：开关关闭时跳过；打开时耗尽今日剩余次数（优先一次捐完，否则逐次捐 1 次）。
        const contributeEnabled: Record<number, boolean> = {
          1: prefs.guildCoinContribute,
          2: prefs.guildDiamondContribute,
        };
        const types = guild.contributes.map((option) => option.type).sort((left, right) => left - right);
        for (const type of types) {
          if (!alive() || (type !== 1 && type !== 2)) continue;
          if (!contributeEnabled[type]) {
            const option = guild.contributes.find((entry) => entry.type === type);
            if (option !== undefined && option.remainTimes > 0 && (option.single.available || option.all.available)) {
              skipped.add(option.name);
            }
            continue;
          }
          for (let guard = 0; guard < QUICK_CLAIM_MAX_ACTIONS && alive(); guard++) {
            const option = guild.contributes.find((entry) => entry.type === type);
            if (option === undefined || option.remainTimes <= 0) break;
            const num = option.all.available ? option.remainTimes : option.single.available ? 1 : 0;
            if (num <= 0) break;
            const costName = type === 2 ? '钻石' : '金币';
            const cost = `消耗 ${option.costNum * num} ${costName}`;
            const parsed = parseRewardText(option.rewardsText);
            const rewards: ClaimSummary =
              parsed.length > 0 ? { items: parsed, note: cost } : { items: [], note: `${cost}；${option.rewardsText}` };
            const ok = await runGuild({ kind: 'contribute', type, num }, rewards);
            if (!ok) break;
          }
        }
      }
    }

    // 3. 可用兑换码：按服务端目录中的有效未使用列表，用现有并发抖动池逐个发送 UpCmdCdKey。
    const cdkeyView = this.#accountCdkeysView(currentRow());
    if (alive() && cdkeyView.valid.length > 0) {
      const entriesByCode = new Map(cdkeyView.valid.map((entry) => [entry.code, entry]));
      const action = {
        key: 'cdkeys',
        label: `可用兑换码（${cdkeyView.valid.length} 个）`,
        group: 'cdkey' as const,
      };
      const task = ensureTask(action);
      if (steps > 0) await pacing.wait();
      steps += 1;
      setTaskRunning(task);
      try {
        const outcome = await this.redeemCdkeys(row.id, actor, { all: true });
        const okCodes = outcome.results.filter((result) => result.ok);
        const recordedFailures = outcome.results.filter((result) => !result.ok && result.recorded === true);
        const transientFailures = outcome.results.filter((result) => !result.ok && result.recorded !== true);
        const handled = outcome.results.filter((result) => result.ok || result.recorded === true);
        if (outcome.results.length === 0) {
          recordSuccess(action);
        } else if (handled.length === 0) {
          recordFailure(
            action,
            transientFailures
              .slice(0, 3)
              .map((result) => `${result.code}：${result.message ?? '兑换失败'}`)
              .join('；'),
          );
        } else {
          const rewards = summaryFromNamedItems(
            okCodes.flatMap((result) => entriesByCode.get(result.code)?.rewards ?? []),
          );
          const notes: string[] = [];
          if (recordedFailures.length > 0) notes.push(`${recordedFailures.length} 个兑换码不可用（已记录）`);
          if (transientFailures.length > 0) {
            notes.push(
              `${transientFailures.length} 个兑换失败：${transientFailures
                .slice(0, 2)
                .map((result) => `${result.code}：${result.message ?? '兑换失败'}`)
                .join('；')}`,
            );
          }
          const summary: ClaimSummary = {
            items: rewards.items,
            ...(notes.length > 0 ? { note: notes.join('；') } : {}),
          };
          recordSuccess(action, summary);
          if (transientFailures.length > 0) {
            ensureTask(action).message = notes.join('；');
            emit();
          }
        }
      } catch (err) {
        recordFailure(action, failureMessage(err));
      }
    }

    const finalRow = currentRow();
    const detail = this.#detailFor(finalRow);
    const guildView = this.#accountGuildView(finalRow);
    const failed = items.filter((item) => !item.ok).length;
    const summary = mergeClaimSummaries(items.filter((item) => item.ok).map((item) => item.rewards));
    const result: QuickClaimResult = {
      ok: failed === 0,
      items,
      succeeded: items.length - failed,
      failed,
      ...(summary === undefined ? {} : { summary }),
      ...(skipped.size > 0 ? { skipped: [...skipped] } : {}),
      detail,
      guild: guildView,
    };
    this.#quickClaimLast.set(row.id, { at: this.#now(), runtime, result });
    running = false;
    for (const task of tasks) {
      if (task.status === 'pending' || task.status === 'running') {
        task.status = 'failed';
        task.message = '未执行';
      }
    }
    emit();
    return result;
  }

  /**
   * 领取每日逐星信标前，如果持有信标已达到上限（客户端判定 `limit`），自动按
   * PopupSoloTowerSweep 的「领 5 次」先兑换今日的 5 份逐星补给消耗 5 个信标，
   * 再返回刷新后的详情让调用方继续领取每日信标。
   */
  async #autoSweepBeforeBeacon(
    row: GameAccountRow,
    runtime: OnlineAccount,
    detail: AccountDetail,
    onResponse?: (response: GameResponse) => void,
  ): Promise<AccountDetail> {
    let current = detail;
    for (let attempt = 0; attempt < 10; attempt++) {
      const rewards = current.rewards;
      if (rewards === null) return current;
      const beacon = rewards.actionAwards.find((entry) => entry.actionId === SOLO_TOWER_DAILY_BEACON_ID);
      if (beacon === undefined) return current;
      const limit = beacon.judgment.verdict === 'limit';
      // 信标已满（含刚好 100/100）时也先兑换一次今日的 5 份补给再领取；兑换后变回可领取就结束。
      const fullFirst = attempt === 0 && rewards.soloTower.ticketFull && beacon.judgment.verdict === 'claimable';
      if (!limit && !fullFirst) return current;
      const supply = rewards.soloTower.supply;
      if (!supply.available || supply.maxTimes <= 0) return current;
      const num = Math.min(SOLO_TOWER_SWEEP_MAX_TIMES, supply.maxTimes);
      try {
        const sweepResponse = await runtime.protocol.front.send('UpCmdSoloTowerSweep', { num });
        onResponse?.(sweepResponse);
      } catch (err) {
        throw new GameError(502, `自动兑换逐星补给失败：${describeFailure(err)}`);
      }
      try {
        await this.#reload(row, runtime, false);
      } catch (err) {
        throw new GameError(502, `兑换逐星补给后刷新失败：${describeFailure(err)}`);
      }
      current = this.#detailFor(this.#store.gameAccount(row.id) ?? row);
    }
    return current;
  }

  /**
   * 每日物品：`claimDaily` 发送其面板会发送的内容；应答按客户端的方式应用
   * （`applyDailyClaim`），而不是再次询问面板；然后再取 index。
   */
  async #claimDaily(
    row: GameAccountRow,
    runtime: OnlineAccount,
    key: string,
    verb: '领取' | '购买' = '领取',
    onResponse?: (response: GameResponse) => void,
  ): Promise<AccountDetail> {
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新再领取');
    const index = recordOf(parseJson(snapshot.indexJson));
    const panels = parsePanels(parseJson(snapshot.panelsJson));
    const now = runtime.protocol.clock.currentTime;
    const data = { index, panels, counts: stageCountsOf(index), now };
    const pacing = this.#pacing === false ? new NoPacing() : (this.#pacing ?? new Pacing());
    try {
      const results = await claimDaily(
        GAME_TABLES,
        key,
        data,
        async (cmd, input) => {
          const response = await runtime.protocol.front.send(cmd, input);
          onResponse?.(response);
          return response;
        },
        pacing,
      );
      applyDailyClaim(GAME_TABLES, key, results, panels, index);
      this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
    } catch (err) {
      // 由多个请求组成的领取可能已发出了部分请求：报告前先重新读取主页
      await this.#fetchMainPage(row.id, runtime).catch(() => undefined);
      throw new GameError(502, `${verb}失败：${describeFailure(err)}`);
    }
    try {
      await this.#reload(row, runtime, false);
    } catch (err) {
      this.#logger.warn(`claim succeeded but the refresh failed: ${describeFailure(err)}`);
    }
    return this.#detailFor(this.#store.gameAccount(row.id) ?? row);
  }

  /**
   * 战令奖励：`claimPass` 从当前快照发送客户端自己的请求，`applyPassClaim`
   * 按客户端处理器的做法更新面板，然后再次读取 index。
   */
  async #claimPass(
    row: GameAccountRow,
    runtime: OnlineAccount,
    key: string,
    onResponse?: (response: GameResponse) => void,
  ): Promise<AccountDetail> {
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新再领取');
    const index = recordOf(parseJson(snapshot.indexJson));
    const panels = parsePanels(parseJson(snapshot.panelsJson));
    const now = runtime.protocol.clock.currentTime;
    const data = { index, panels, counts: stageCountsOf(index), now };
    const pacing = this.#pacing === false ? new NoPacing() : (this.#pacing ?? new Pacing());
    try {
      const results = await claimPass(
        GAME_TABLES,
        key,
        data,
        async (cmd, input) => {
          const response = await runtime.protocol.front.send(cmd, input);
          onResponse?.(response);
          return response;
        },
        pacing,
      );
      applyPassClaim(GAME_TABLES, key, results, panels, index);
      this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
    } catch (err) {
      await this.#fetchMainPage(row.id, runtime).catch(() => undefined);
      throw new GameError(502, `领取失败：${describeFailure(err)}`);
    }
    try {
      await this.#reload(row, runtime, false);
    } catch (err) {
      this.#logger.warn(`claim succeeded but the refresh failed: ${describeFailure(err)}`);
    }
    return this.#detailFor(this.#store.gameAccount(row.id) ?? row);
  }

  /**
   * 签到奖励：从当前快照发送客户端 `SignMgr` 的请求，`applySignClaim` 按客户端处理器
   * 更新保存的面板（`DownCmdNewbieBonusInfo` / `DownCmdDailyBonusInfo`），然后再次读取 index。
   */
  async #claimSign(
    row: GameAccountRow,
    runtime: OnlineAccount,
    key: SignClaimKey,
    onResponse?: (response: GameResponse) => void,
  ): Promise<AccountDetail> {
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新再领取');
    const index = recordOf(parseJson(snapshot.indexJson));
    const panels = parsePanels(parseJson(snapshot.panelsJson));
    const data = { panels, counts: stageCountsOf(index) };
    const pacing = this.#pacing === false ? new NoPacing() : (this.#pacing ?? new Pacing());
    try {
      const results = await claimSign(
        GAME_TABLES,
        key,
        data,
        async (cmd, input) => {
          const response = await runtime.protocol.front.send(cmd, input);
          onResponse?.(response);
          return response;
        },
        pacing,
      );
      applySignClaim(key, results, panels);
      this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
    } catch (err) {
      // 失败时可能已发出请求：重新读取主页面板再报错
      await this.#fetchMainPage(row.id, runtime).catch(() => undefined);
      throw new GameError(502, `领取失败：${describeFailure(err)}`);
    }
    try {
      await this.#reload(row, runtime, false);
    } catch (err) {
      this.#logger.warn(`claim succeeded but the refresh failed: ${describeFailure(err)}`);
    }
    return this.#detailFor(this.#store.gameAccount(row.id) ?? row);
  }

  /**
   * 每日首次登录后：把当前可领的签到奖励（新手签到、每日累计签到、累计天数宝箱）
   * 自动领取。领取按客户端各面板自己的请求执行，失败只记录日志，不影响上线。
   */
  async #autoClaimSigns(row: GameAccountRow, runtime: OnlineAccount): Promise<void> {
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined || snapshot.indexJson === '') return;
    const index = recordOf(parseJson(snapshot.indexJson));
    const panels = parsePanels(parseJson(snapshot.panelsJson));
    const counts = stageCountsOf(index);
    const pacing = this.#pacing === false ? new NoPacing() : (this.#pacing ?? new Pacing());
    const send = (cmd: string, input: Record<string, unknown>) => runtime.protocol.front.send(cmd, input);
    let claimed = false;
    const attempt = async (key: SignClaimKey): Promise<void> => {
      const current = signViews(GAME_TABLES, panels, counts);
      if (!signClaimable(current, key)) return;
      try {
        const results = await claimSign(GAME_TABLES, key, { panels, counts }, send, pacing);
        applySignClaim(key, results, panels);
        claimed = true;
      } catch (err) {
        this.#logger.warn(`auto sign-in claim failed: ${describeFailure(err)}`);
      }
    };
    await attempt({ kind: 'newbie' });
    await attempt({ kind: 'daily' });
    const chestDays = signViews(GAME_TABLES, panels, counts)
      .total.chests.filter((chest) => chest.judgment.verdict === 'claimable')
      .map((chest) => chest.day);
    for (const day of chestDays) await attempt({ kind: 'total', day });
    if (claimed) this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
  }

  offline(accountId: number, actor: GameActor): GameAccount {
    const row = this.#rowFor(accountId, actor);
    const wasOnline = this.#online.has(row.id);
    this.#stopRuntime(row.id);
    const account = this.#publicAccount(row);
    if (wasOnline) this.#publishAccount('offline', row.id, row.userId, account);
    return account;
  }

  remove(accountId: number, actor: GameActor): void {
    const row = this.#rowFor(accountId, actor);
    this.#stopRuntime(row.id);
    this.#logs.delete(row.id);
    this.#store.deleteGameAccount(row.id);
    this.#publishAccount('removed', row.id, row.userId);
  }

  // ── 扫码登录 ────────────────────────────────────────────────────────────────

  async startQr(actor: GameActor): Promise<QrState> {
    return this.#startQr({ mode: 'add' }, actor, { deviceId: newDeviceId() });
  }

  async startRelogin(accountId: number, actor: GameActor): Promise<QrState> {
    const row = this.#rowFor(accountId, actor);
    // 没有设备 id 的账号会在此处改变身份；请改用「扫码登录」重新绑定
    if (row.deviceId === '') throw new GameError(400, '这个账号没有设备 id，请移除后用「扫码登录」重新绑定');
    return this.#startQr({ mode: 'relogin', accountId: row.id }, actor, { deviceId: row.deviceId, relogin: row });
  }

  async #startQr(
    state: Pick<QrState, 'mode'> & { accountId?: number },
    actor: GameActor,
    options: { deviceId: string; relogin?: GameAccountRow },
  ): Promise<QrState> {
    this.#pruneQr();
    const now = this.#now();
    const id = randomBytes(16).toString('base64url');
    const entry: QrEntry = {
      state: { id, status: 'starting', ...state, createdAt: now, updatedAt: now },
      ownerId: actor.id,
      deviceId: options.deviceId,
      ...(options.relogin === undefined ? {} : { relogin: options.relogin }),
      cancelled: false,
      createdAt: now,
    };
    this.#qr.set(id, entry);
    this.#publishQr(entry);

    let features: Features | undefined;
    let qr: QrProvider;
    try {
      const created = await this.#createFeatures(new Session());
      features = created.features;
      entry.features = features;
      const bufferedLogs: GameLogInput[] = [];
      let logAccountId: number | undefined;
      entry.offTraffic = this.#attachTraffic(created.protocol, (log) => {
        if (logAccountId === undefined) {
          bufferedLogs.push(log);
          if (bufferedLogs.length > MAX_GAME_LOGS) bufferedLogs.shift();
        } else {
          this.#recordLog(logAccountId, log, entry.ownerId);
        }
      });
      entry.flushLogs = (accountId) => {
        logAccountId = accountId;
        for (const log of bufferedLogs.splice(0)) this.#recordLog(accountId, log, entry.ownerId);
      };
      // 登录连接上的 UpCmdXsdkConfig：UG SDK 服务器和密钥，无需账号
      const config: GameResponse = await features.auth.xsdkConfig();
      const url = typeof config.url === 'string' ? config.url : '';
      const appId = typeof config.id === 'string' || typeof config.id === 'number' ? String(config.id) : '';
      const appKey = typeof config.key === 'string' ? config.key : '';
      if (url === '' || appId === '' || appKey === '') throw new Error('UpCmdXsdkConfig 没有返回 url / id / key');
      qr = this.#qrFactory({
        ug: { baseUrl: url, appId, appKey },
        deviceId: entry.deviceId,
        log: this.#logger,
        ...(this.#fetch === undefined ? {} : { fetch: this.#fetch }),
      });
      entry.qr = qr;
    } catch (err) {
      entry.offTraffic?.();
      entry.offTraffic = undefined;
      entry.flushLogs = undefined;
      features?.close();
      entry.features = undefined;
      this.#setQr(entry, { status: 'error', error: `获取二维码失败：${describeFailure(err)}` });
      throw new GameError(502, entry.state.error ?? '获取二维码失败');
    }
    if (features === undefined) throw new GameError(500, '获取二维码失败');
    if (entry.cancelled) qr.cancel();

    let ready: () => void = () => undefined;
    const readyPromise = new Promise<void>((resolve) => {
      ready = resolve;
    });
    qr.on('qrcode', (code) => {
      if (entry.cancelled) return;
      this.#setQr(entry, {
        status: 'qrcode',
        dataUrl: code.dataUrl,
        ...(code.url === undefined ? {} : { url: code.url }),
        ...(code.appName === '' ? {} : { appName: code.appName }),
      });
      ready();
    });
    qr.on('scanned', () => {
      if (entry.cancelled) return;
      this.#setQr(entry, { status: 'scanned' });
    });

    const flow = this.#completeQr(entry, features, qr, actor);
    await Promise.race([readyPromise, flow]);
    return { ...entry.state };
  }

  qr(loginId: string, actor: GameActor): QrState | undefined {
    const entry = this.#qr.get(loginId);
    if (entry === undefined) return undefined;
    if (entry.ownerId !== actor.id) throw new GameError(403, '这不是你的扫码登录');
    return { ...entry.state };
  }

  cancelQr(loginId: string, actor: GameActor): boolean {
    const entry = this.#qr.get(loginId);
    if (entry === undefined) return false;
    if (entry.ownerId !== actor.id) throw new GameError(403, '这不是你的扫码登录');
    const pending =
      entry.state.status === 'starting' || entry.state.status === 'qrcode' || entry.state.status === 'scanned';
    if (pending) {
      entry.cancelled = true;
      entry.qr?.cancel();
      this.#setQr(entry, { status: 'cancelled' });
    }
    return true;
  }

  /** 扫码流程的其余部分在后台进行：loginResult → 登录链 → 保存账号 → 上线。 */
  async #completeQr(entry: QrEntry, features: Features, qr: QrProvider, actor: GameActor): Promise<void> {
    try {
      const loginResult = await qr.obtainLoginResult();
      if (entry.cancelled) throw new Error('cancelled');
      const { outcome, friendList, soloTowerInfo } = await this.#loginAndCapture(features, loginResult);
      const session = features.protocol.session;
      const now = this.#now();

      const xsdkUid = String(loginResult.uid ?? '');
      const target = entry.relogin;
      const sameAccount =
        target !== undefined && (xsdkUid !== '' ? xsdkUid === target.xsdkUid : session.uid === target.uid);
      let row: GameAccountRow;
      if (target !== undefined && sameAccount) {
        // 重新登录为同一个 SDK 用户：刷新该行，保留其设备 id
        this.#store.updateGameAccount(target.id, {
          openId: outcome.openId,
          url: features.protocol.url,
          uid: session.uid,
          sid: session.sid,
          serverId: session.data.serverId ?? null,
          flowType: session.data.flowType ?? null,
          registered: session.data.registered === undefined ? null : session.data.registered ? 1 : 0,
          loggedInAt: session.data.loggedInAt ?? now,
          deviceId: entry.deviceId,
          xsdkUid,
          xsdkToken: String(loginResult.token ?? ''),
          name: String(loginResult.name ?? ''),
          loginName: String(loginResult.loginName ?? ''),
          wxOpenId: loginResult.wxOpenID ?? null,
          accountType: String(loginResult.accountType ?? ''),
          newAccount: loginResult.newAccount === true || String(loginResult.newAccount) === '1' ? 1 : 0,
          now,
        });
        const updated = this.#store.gameAccount(target.id);
        if (updated === undefined) throw new Error('游戏账号更新后读不到');
        entry.state.accountId = target.id;
        row = updated;
      } else {
        // 全新的扫码绑定，或重新登录扫到了*不同的* SDK 用户：始终新增一行，
        // 复用发起本次扫码的那个账号的设备 id（通过「重新扫码登录」）
        row = this.#store.createGameAccount({
          userId: actor.id,
          openId: outcome.openId,
          url: features.protocol.url,
          uid: session.uid,
          sid: session.sid,
          serverId: session.data.serverId ?? null,
          flowType: session.data.flowType ?? null,
          registered: session.data.registered === undefined ? null : session.data.registered ? 1 : 0,
          loggedInAt: session.data.loggedInAt ?? now,
          deviceId: entry.deviceId,
          xsdkUid,
          xsdkToken: String(loginResult.token ?? ''),
          name: String(loginResult.name ?? ''),
          loginName: String(loginResult.loginName ?? ''),
          wxOpenId: loginResult.wxOpenID ?? null,
          accountType: String(loginResult.accountType ?? ''),
          newAccount: loginResult.newAccount === true || String(loginResult.newAccount) === '1' ? 1 : 0,
          now,
        });
        entry.state.accountId = row.id;
      }
      this.#saveLoginSnapshot(row.id, outcome.index, friendList, soloTowerInfo, session.uid, now);

      // 对已在线账号的重新登录会替换其会话
      this.#logs.delete(row.id);
      entry.flushLogs?.(row.id);
      const offTraffic = entry.offTraffic;
      entry.offTraffic = undefined;
      entry.flushLogs = undefined;
      this.#stopRuntime(row.id);
      const runtime: OnlineAccount = {
        accountId: row.id,
        ownerId: row.userId,
        protocol: features.protocol,
        features,
        offTraffic: offTraffic ?? (() => undefined),
        since: now,
        returnPlayer: isReturnPlayer(outcome.login),
        guildId: '0',
        messages: new Map(),
        lastActiveAt: now,
      };
      this.#online.set(row.id, runtime);
      this.#watchHeartbeat(runtime);
      await this.#fetchMainPage(row.id, runtime);
      await this.#autoClaimSigns(row, runtime);
      entry.qr = undefined;
      entry.features = undefined;
      this.#setQr(entry, { status: 'success', accountId: row.id });
      if (target !== undefined && !sameAccount) {
        // 告诉旧账号的详情页刚新增了哪一行，以便它可以链接过去
        this.#bus.publish<{ accountId: number; newAccountId: number }>(
          'relogin-added',
          {
            accountId: target.id,
            newAccountId: row.id,
          },
          { ownerId: target.userId },
        );
      }
      this.#publishAccount('online', row.id, row.userId, this.#publicAccount(row));
    } catch (err) {
      entry.offTraffic?.();
      entry.offTraffic = undefined;
      entry.flushLogs = undefined;
      features.heartbeat.stop();
      features.close();
      entry.qr = undefined;
      entry.features = undefined;
      if (entry.cancelled || stoppedError(err)) {
        this.#setQr(entry, { status: 'cancelled' });
      } else if (err instanceof GameError) {
        this.#setQr(entry, { status: 'error', error: err.message });
      } else {
        this.#setQr(entry, { status: 'error', error: `登录失败：${describeFailure(err)}` });
      }
    }
  }

  // ── 公告与版本 ──────────────────────────────────────────────────────────────

  async notices(): Promise<GameNotices> {
    const now = this.#now();
    if (this.#noticesCache !== undefined && now - this.#noticesCache.at < this.#noticesTtlMs) {
      return this.#noticesCache.view;
    }
    const notices = new Notices(this.#logger, this.#fetch === undefined ? {} : { fetch: this.#fetch });
    try {
      const result = await notices.fetch({});
      const view: GameNotices = {
        notices: result.shown.map((entry) => ({
          title: entry.title,
          content: entry.content,
          channel: entry.channel,
          device: entry.device,
          ...(entry.startDate === undefined ? {} : { startDate: entry.startDate }),
          ...(entry.endDate === undefined ? {} : { endDate: entry.endDate }),
          type: entry.type,
          tab: entry.tab,
          version: entry.version,
          ...(entry.remark === undefined ? {} : { remark: entry.remark }),
        })),
        total: result.all.length,
        url: result.url,
        fetchedAt: result.fetchedAt,
        source: result.source,
      };
      this.#noticesCache = { view, at: now };
      return view;
    } catch (err) {
      throw new GameError(502, `公告获取失败：${describeFailure(err)}`);
    }
  }

  version(): GameVersion {
    if (this.#version === undefined) {
      const catalog = this.#loadCatalog();
      // `hot-update/<hash>.decrypted/...` 带有热更新版本哈希；APK 构建的目录
      // 只有包文件名可供参考
      const source = catalog.source.bundle;
      const bundleHash =
        /hot-update\/([0-9a-f]+)\.decrypted\//.exec(source)?.[1] ?? /index\.([0-9a-f]+)\.js$/.exec(source)?.[1] ?? '';
      this.#version = {
        clientVersion: catalog.constants.clientVersion,
        buildVersion: catalog.constants.buildVersion,
        protocolVersion: catalog.constants.requestHeadVersion,
        bundleHash,
        httpCommands: HTTP_COMMAND_COUNT,
        wsCommands: WS_COMMAND_COUNT,
        zone: RELEASE_ZONE,
        zoneUrl: findZone(catalog, RELEASE_ZONE)?.url ?? '',
        zoneUrl2: findZone(catalog, RELEASE_ZONE)?.url2 ?? '',
        cdnUrl: catalog.constants.cdnUrl,
      };
    }
    return this.#version;
  }

  async versionCheck(): Promise<GameVersionCheck> {
    const now = this.#now();
    if (this.#versionCheckCache !== undefined && now - this.#versionCheckCache.at < this.#versionCheckTtlMs) {
      return this.#versionCheckCache.view;
    }
    const catalog = this.#loadCatalog();
    const local = this.version();
    const env = catalog.cloverEnv;
    const file = env.isOpt ? 'top-version-opt.json' : 'top-version.json';
    const url = `${env.cdnBaseUrl}/${env.channel}/${env.env}/${file}?t=${now}`;
    const fetchImpl =
      this.#fetch ?? ((input: string | URL, init?: RequestInit): Promise<Response> => fetch(input, init));
    try {
      const response = await fetchImpl(url, {
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (response.status < 200 || response.status >= 400) throw new Error(`HTTP ${response.status}`);
      const remote = parseTopVersion(await response.json());
      const view: GameVersionCheck = {
        currentHash: local.bundleHash,
        currentVersion: local.clientVersion,
        currentBuild: local.buildVersion,
        latestHash: remote.version.hash,
        latestTimestamp: remote.version.timestamp,
        updateAvailable: remote.version.hash !== local.bundleHash,
        forceHotUpdateHash: remote.forceHotUpdate.hash,
        forceHotUpdateTimestamp: remote.forceHotUpdate.timestamp,
        forceUpgradeHash: remote.forceUpgrade.hash,
        forceUpgradeTimestamp: remote.forceUpgrade.timestamp,
        packageUrl: remote.packageUrl,
        url,
        checkedAt: now,
      };
      this.#versionCheckCache = { view, at: now };
      return view;
    } catch (err) {
      throw new GameError(502, `版本检测失败：${describeFailure(err)}`);
    }
  }

  /** 应用运行时热更产物：替换目录（及可选的 ns wasm），并让旧版本的在线会话下线重新上线。 */
  applyHotUpdate(catalog: Catalog, ns?: Ns): void {
    this.#catalog = catalog;
    this.#version = undefined;
    this.#versionCheckCache = undefined;
    if (ns !== undefined) this.#nsPromise = Promise.resolve(ns);
    for (const entry of this.#qr.values()) {
      const pending =
        entry.state.status === 'starting' || entry.state.status === 'qrcode' || entry.state.status === 'scanned';
      if (!pending) continue;
      entry.cancelled = true;
      entry.qr?.cancel();
      this.#setQr(entry, { status: 'cancelled' });
    }
    for (const accountId of [...this.#online.keys()]) this.#offline(accountId, 'hot-update');
  }

  close(): void {
    this.#unsubscribePresence();
    this.#cdkeys.stop();
    clearInterval(this.#idleTimer);
    for (const timer of this.#awayTimers.values()) clearTimeout(timer);
    this.#awayTimers.clear();
    for (const accountId of [...this.#online.keys()]) this.#stopRuntime(accountId);
    for (const entry of this.#qr.values()) {
      entry.cancelled = true;
      entry.qr?.cancel();
      entry.offTraffic?.();
      entry.offTraffic = undefined;
      entry.flushLogs = undefined;
      entry.features?.close();
    }
    this.#qr.clear();
  }

  // ── 内部实现 ────────────────────────────────────────────────────────────────

  #loadCatalog(): Catalog {
    this.#catalog ??= loadCatalogSync();
    return this.#catalog;
  }

  async #ns(): Promise<Ns> {
    this.#nsPromise ??= this.#loadNs();
    try {
      return await this.#nsPromise;
    } catch (err) {
      this.#nsPromise = undefined;
      throw err;
    }
  }

  /** 捕获一个 `ProtocolClient` 的协议流量：请求、应答和传输失败。 */
  #attachTraffic(protocol: ProtocolClient, emit: (entry: GameLogInput) => void): () => void {
    const offRequest = protocol.on('request', (request) => {
      emit({
        at: this.#now(),
        kind: 'request',
        channel: request.channel,
        cmd: request.cmd.name,
        cmdId: request.cmd.id,
        seq: request.seq,
        body: logBody(request.body),
      });
    });
    const offResponse = protocol.on('response', (event) => {
      const response = event.response;
      const ok = response.head?.success === true && (response.head.state === undefined || response.head.state === 0);
      emit({
        at: this.#now(),
        kind: 'response',
        channel: event.request.channel,
        cmd: event.request.cmd.name,
        cmdId: event.request.cmd.id,
        seq: event.request.seq,
        down: downCommandName(protocol, event),
        downId: response.head?.cmdId,
        success: ok,
        state: response.head?.state,
        message: ok ? response.head?.msg || 'ok' : response.head?.msg || `state ${response.head?.state ?? '?'}`,
        durationMs: event.durationMs,
        httpStatus: event.status,
        body: logBody(response),
      });
    });
    const offError = protocol.on('error', (event) => {
      emit({
        at: this.#now(),
        kind: 'error',
        channel: event.request.channel,
        cmd: event.request.cmd.name,
        cmdId: event.request.cmd.id,
        seq: event.request.seq,
        message: describeFailure(event.error),
        durationMs: event.durationMs,
        ...(event.status === undefined ? {} : { httpStatus: event.status }),
        body: logBody(event.request.body),
      });
    });
    return () => {
      offRequest();
      offResponse();
      offError();
    };
  }

  #recordLog(accountId: number, input: GameLogInput, ownerId: number): void {
    const entry: GameLogEntry = { id: this.#logSeq++, accountId, ...input };
    const entries = this.#logs.get(accountId);
    if (entries === undefined) {
      this.#logs.set(accountId, [entry]);
    } else {
      entries.push(entry);
      if (entries.length > MAX_GAME_LOGS) entries.splice(0, entries.length - MAX_GAME_LOGS);
    }
    this.#bus.publish<GameLogEntry>('game-log', entry, { ownerId });
  }

  async #createFeatures(session: Session): Promise<{ protocol: ProtocolClient; features: Features }> {
    const ns = await this.#ns();
    const catalog = this.#loadCatalog();
    const protocol = new ProtocolClient({
      ns,
      session,
      catalog,
      ...(this.#fetch === undefined ? {} : { fetch: this.#fetch }),
    });
    const features = new Features({
      protocol,
      ns,
      log: this.#logger,
      heartbeat: false,
      ...(this.#heartbeatOptions === undefined ? {} : { heartbeatOptions: this.#heartbeatOptions }),
      ...(this.#pacing === undefined ? {} : { pipeline: { pacing: this.#pacing } }),
      ...(this.#fetch === undefined ? {} : { fetch: this.#fetch }),
    });
    return { protocol, features };
  }

  /** `UpCmdXsdkConfig` 返回的 UG 凭据，供扫码登录和 autoLogin 共用。 */
  #ugCredentials(config: GameResponse): UgCredentials {
    return {
      baseUrl: typeof config.url === 'string' ? config.url : '',
      appId: typeof config.id === 'string' || typeof config.id === 'number' ? String(config.id) : '',
      appKey: typeof config.key === 'string' ? config.key : '',
    };
  }

  /**
   * 客户端登录后的序列（`loginWithXsdk` 且 `pipeline: true`：UpCmdAppLogin →
   * UpCmdLogin → GetClientVars×4 → FriendList → SoloTowerInfo → PVPMatchCheck → LateLogin →
   * Index → GetClientData → 心跳）。途中捕获 `DownCmdFriendList`，用于玩家的
   * 自己条目（昵称、头像 url）。
   */
  async #loginAndCapture(
    features: Features,
    loginResult: XsdkLoginResult,
  ): Promise<{ outcome: LoginOutcome; friendList?: GameResponse; soloTowerInfo?: GameResponse }> {
    let friendList: GameResponse | undefined;
    let soloTowerInfo: GameResponse | undefined;
    const off = features.protocol.on('response', (event) => {
      if (event.request.cmd.name === 'UpCmdFriendList') friendList = event.response;
      if (event.request.cmd.name === 'UpCmdSoloTowerInfo') soloTowerInfo = event.response;
    });
    try {
      const outcome = await features.loginWithXsdk(loginResult, { pipeline: true, heartbeat: true });
      return {
        outcome,
        ...(friendList === undefined ? {} : { friendList }),
        ...(soloTowerInfo === undefined ? {} : { soloTowerInfo }),
      };
    } finally {
      off();
    }
  }

  /** 存储登录后的新快照：index、自己的好友条目，暂时没有消息。 */
  #saveLoginSnapshot(
    accountId: number,
    index: GameResponse | undefined,
    friendList: GameResponse | undefined,
    soloTowerInfo: GameResponse | undefined,
    uid: string,
    now: number,
  ): void {
    const self = selfFromFriendList(friendList, uid);
    // DownCmdFriendList 中没有自己条目时，index 仍带有昵称（`playerPo.nick`）
    if (self.nick === '') self.nick = indexNickname(index);
    const panels =
      soloTowerInfo !== undefined && isOk(soloTowerInfo)
        ? { DownCmdSoloTowerInfo: responseBody(soloTowerInfo) }
        : undefined;
    this.#store.saveSnapshot({
      accountId,
      indexJson: index === undefined ? '' : JSON.stringify(index),
      friendJson: JSON.stringify(self),
      // 新进程首次心跳会发送 maxSysMsgId 0：服务端会重新发送所有消息
      messagesJson: '[]',
      ...(panels === undefined ? {} : { panelsJson: JSON.stringify(panels) }),
      updatedAt: now,
    });
  }

  /**
   * 客户端的 `refreshIndex()`——再次发送 `UpCmdIndex`，不带 `head.data2`（只有第一次
   * 带它）——且当 `panels` 设置时再次发送主页 `UpCmdMultiRequest`；两者都会存储。
   */
  async #reload(row: GameAccountRow, runtime: OnlineAccount, panels: boolean): Promise<void> {
    const snapshot = this.#store.snapshot(row.id);
    try {
      const index = await runtime.protocol.front.send('UpCmdIndex', {});
      this.#store.saveSnapshot({
        accountId: row.id,
        indexJson: JSON.stringify(index),
        friendJson: snapshot?.friendJson ?? JSON.stringify({ uid: row.uid, nick: '', headUrl: '', friends: 0 }),
        messagesJson: JSON.stringify([...runtime.messages.values()]),
        updatedAt: this.#now(),
      });
    } catch (err) {
      throw new GameError(502, `刷新失败：${describeFailure(err)}`);
    }
    if (panels) await this.#fetchMainPage(row.id, runtime);
  }

  /**
   * 带客户端保护条件的主页 `UpCmdMultiRequest`：关卡解锁、登录时的回归玩家状态、
   * `DownCmdGuildInfo` 中最近见到的战队，以及 `DownCmdIndex.smax`。应答随快照
   * 存储；`DownCmdGuildInfo.info.guildId` 会像 `GuildMgr` 那样更新下一批次的
   * 战队状态。
   */
  async #fetchMainPage(accountId: number, runtime: OnlineAccount): Promise<void> {
    const snapshot = this.#store.snapshot(accountId);
    const index = parseJson(snapshot?.indexJson ?? '');
    const panels = await runtime.features.mainPage.fetch({
      counts: stageCountsOf(index),
      isReturnPlayer: runtime.returnPlayer,
      guildId: runtime.guildId,
      hasSMaxEquip: Boolean(recordOf(index).smax),
      now: runtime.protocol.clock.currentTime,
    });
    const guild = recordOf(panels.DownCmdGuildInfo?.info);
    if (typeof guild.guildId === 'string') runtime.guildId = guild.guildId;
    else if (typeof guild.guildId === 'number') runtime.guildId = String(guild.guildId);
    // 主页批次不包含 UpCmdGuildBossInfo；刷新时保留上一次的战队 BOSS 面板，
    // 当新的 DownCmdGuildInfo 带有玩家部分时用其刷新。
    const previous = parsePanels(parseJson(snapshot?.panelsJson ?? ''));
    let stored = panels;
    if (previous.DownCmdGuildBossInfo !== undefined) {
      const freshPlayer = recordOf(guild.bossInfo);
      const oldBoss = previous.DownCmdGuildBossInfo;
      stored = {
        ...panels,
        DownCmdGuildBossInfo:
          Object.keys(freshPlayer).length > 0
            ? { ...oldBoss, bossPlayerInfo: { ...recordOf(oldBoss.bossPlayerInfo), ...freshPlayer } }
            : oldBoss,
      };
    }
    // 主页批次不包含 UpCmdSoloTowerInfo：保留登录管线捕获的逐星长阶面板。
    if (previous.DownCmdSoloTowerInfo !== undefined && stored.DownCmdSoloTowerInfo === undefined) {
      stored = { ...stored, DownCmdSoloTowerInfo: previous.DownCmdSoloTowerInfo };
    }
    this.#store.saveSnapshotPanels(accountId, JSON.stringify(stored), this.#now());
  }

  /** 从已存储快照得到的战队视图（战队面板、详情面板、BOSS 面板）。 */
  #accountGuildView(row: GameAccountRow): AccountGuild {
    const now = this.#online.get(row.id)?.protocol.clock.currentTime ?? this.#now();
    const snapshot = this.#store.snapshot(row.id);
    const view = guildView(
      GAME_TABLES,
      parseJson(snapshot?.indexJson ?? ''),
      parsePanels(parseJson(snapshot?.panelsJson ?? '')),
      now,
    );
    return { ...view, ...(snapshot === undefined ? {} : { snapshotAt: snapshot.updatedAt }) };
  }

  /** 从已存储快照得到的扫荡视图。 */
  #accountSweepView(row: GameAccountRow): AccountSweep {
    const now = this.#online.get(row.id)?.protocol.clock.currentTime ?? this.#now();
    const snapshot = this.#store.snapshot(row.id);
    const view = sweepView(
      GAME_TABLES,
      parseJson(snapshot?.indexJson ?? ''),
      parsePanels(parseJson(snapshot?.panelsJson ?? '')),
      now,
    );
    return { ...view, ...(snapshot === undefined ? {} : { snapshotAt: snapshot.updatedAt }) };
  }

  /** 从已存储快照得到的背包装备视图。 */
  #accountEquipmentView(row: GameAccountRow): AccountEquipment {
    const now = this.#online.get(row.id)?.protocol.clock.currentTime ?? this.#now();
    const snapshot = this.#store.snapshot(row.id);
    const view = equipmentView(GAME_TABLES, parseJson(snapshot?.indexJson ?? ''), now);
    return { ...view, ...(snapshot === undefined ? {} : { snapshotAt: snapshot.updatedAt }) };
  }

  /** 用一次快照写入保存操作对 index 和 panels 的改动。 */
  #saveGameSnapshot(row: GameAccountRow, index: unknown, panels: Record<string, Record<string, unknown>>): void {
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined) throw new GameError(409, '还没有玩家数据，先刷新');
    this.#store.saveSnapshot({
      accountId: row.id,
      indexJson: JSON.stringify(index),
      friendJson: snapshot.friendJson,
      messagesJson: snapshot.messagesJson,
      panelsJson: JSON.stringify(panels),
      updatedAt: this.#now(),
    });
  }

  /**
   * 真实客户端的战队读取链：战队入口解锁时发送 `UpCmdGuildInfo`，加入战队后发送
   * `UpCmdGuildDetail`，战队 BOSS 解锁后发送 `UpCmdGuildBossInfo`。
   */
  async #reloadGuild(row: GameAccountRow, runtime: OnlineAccount): Promise<void> {
    const snapshot = this.#store.snapshot(row.id);
    const index = parseJson(snapshot?.indexJson ?? '');
    const counts = stageCountsOf(index);
    if (
      systemLock(GAME_TABLES, SYSTEM_UNLOCK.GuildShow, counts).locked ||
      systemLock(GAME_TABLES, SYSTEM_UNLOCK.GuildOpen, counts).locked
    ) {
      return;
    }
    const panels = parsePanels(parseJson(snapshot?.panelsJson ?? ''));
    let info: GameResponse;
    try {
      info = await runtime.protocol.front.send('UpCmdGuildInfo', { isWaitJumpGuildHome: false });
    } catch (err) {
      throw new GameError(502, `战队信息刷新失败：${describeFailure(err)}`);
    }
    panels.DownCmdGuildInfo = responseBody(info);
    const infoBody = recordOf(panels.DownCmdGuildInfo.info);
    const guildId =
      typeof infoBody.guildId === 'string'
        ? infoBody.guildId
        : typeof infoBody.guildId === 'number'
          ? String(infoBody.guildId)
          : '';
    if (guildId === '' || guildId === '0') {
      delete panels.DownCmdGuildDetail;
      delete panels.DownCmdGuildBossInfo;
      this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
      return;
    }
    runtime.guildId = guildId;
    try {
      const detail = await runtime.protocol.front.send('UpCmdGuildDetail', { guildId });
      panels.DownCmdGuildDetail = responseBody(detail);
    } catch (err) {
      this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
      throw new GameError(502, `战队详情刷新失败：${describeFailure(err)}`);
    }
    if (!systemLock(GAME_TABLES, SYSTEM_UNLOCK.GuildBoss, counts).locked) {
      try {
        const boss = await runtime.protocol.front.send('UpCmdGuildBossInfo', {});
        panels.DownCmdGuildBossInfo = responseBody(boss);
      } catch (err) {
        this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
        throw new GameError(502, `战队BOSS信息刷新失败：${describeFailure(err)}`);
      }
    }
    this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
  }

  /** CDKEY 视图：服务端目录中的有效兑换码加上该账号已使用的内容。 */
  #accountCdkeysView(row: GameAccountRow): AccountCdkeys {
    const now = this.#online.get(row.id)?.protocol.clock.currentTime ?? this.#now();
    const meta = this.#cdkeys.meta();
    const entries = this.#cdkeys.entries();
    const known = new Map(entries.map((entry) => [entry.code, entry]));
    const usedRows = this.#store.usedCdkeys(row.id);
    const usedByCode = new Map(usedRows.map((used) => [used.code, used]));
    const item = (entry: CdkeyCatalogEntry, used?: UsedCdkeyRow): AccountCdkey => ({
      code: entry.code,
      rewards: entry.rewards,
      expiry: entry.expiry,
      ...(entry.note === undefined ? {} : { note: entry.note }),
      isNew: entry.isNew,
      firstSeenAt: entry.firstSeenAt,
      lastSeenAt: entry.lastSeenAt,
      ...(used === undefined
        ? {}
        : { usedAt: used.usedAt, ...(used.message === '' ? {} : { usedMessage: used.message }) }),
    });
    const valid: AccountCdkey[] = [];
    const used: AccountCdkey[] = [];
    for (const entry of entries) {
      const usedRow = usedByCode.get(entry.code);
      if (usedRow !== undefined) used.push(item(entry, usedRow));
      else if (entry.listed && !isExpired(entry, now)) valid.push(item(entry));
    }
    for (const usedRow of usedRows) {
      if (known.has(usedRow.code)) continue;
      // 目录从未保存过的已用兑换码（手工编辑的数据库、旧行）：仍保持记录可见
      used.push({
        code: usedRow.code,
        rewards: [],
        expiry: { permanent: false, text: '' },
        isNew: false,
        firstSeenAt: usedRow.usedAt,
        lastSeenAt: usedRow.usedAt,
        usedAt: usedRow.usedAt,
        ...(usedRow.message === '' ? {} : { usedMessage: usedRow.message }),
      });
    }
    valid.sort(compareCdkeys);
    used.sort((left, right) => (right.usedAt ?? 0) - (left.usedAt ?? 0) || left.code.localeCompare(right.code));
    return {
      accountId: row.id,
      valid,
      used,
      ...(meta.fetchedAt === undefined ? {} : { fetchedAt: meta.fetchedAt }),
      updatedAtText: meta.updatedAtText,
      ...(meta.lastAttemptAt === undefined ? {} : { lastAttemptAt: meta.lastAttemptAt }),
      ...(meta.error === undefined ? {} : { error: meta.error }),
      serverNow: now,
    };
  }

  /** 兑换码当前不能兑换的原因，用于 409 消息；检查与视图相同的规则。 */
  #cdkeyRefusal(row: GameAccountRow, code: string, now: number): string {
    if (this.#store.usedCdkeys(row.id).some((entry) => entry.code === code)) return `兑换码 ${code} 已使用`;
    const entry = this.#cdkeys.entries().find((item) => item.code === code);
    if (entry === undefined) return `兑换码 ${code} 不在服务端兑换码列表里`;
    if (!entry.listed) return `兑换码 ${code} 已从最新列表下架`;
    if (isExpired(entry, now)) return `兑换码 ${code} 已过期`;
    return `兑换码 ${code} 当前不可用`;
  }

  /**
   * 为单个兑换码启动 `UpCmdCdKey`；成功时记为已使用，服务端给出最终拒绝
   * （已使用、已过期、无效、未知）时也记录，并保留服务端消息。
   * 暂时性拒绝（网络、会话、繁忙）不记录直接返回，以便重试。
   */
  async #sendCdkey(row: GameAccountRow, runtime: OnlineAccount, code: string): Promise<CdkeyRedeemResult> {
    if (this.#online.get(row.id) !== runtime) return { code, ok: false, message: '账号已离线' };
    let response: GameResponse;
    try {
      // 使用 allowFailure，使拒绝按单个兑换码返回，而不是作为批次错误丢弃
      response = await runtime.protocol.front.send('UpCmdCdKey', { cdkeyCode: code }, { allowFailure: true });
    } catch (err) {
      return { code, ok: false, message: describeFailure(err) };
    }
    const state = typeof response.head?.state === 'number' ? response.head.state : undefined;
    const serverMessage = typeof response.head?.msg === 'string' ? response.head.msg : '';
    if (!isOk(response)) {
      const message = serverMessage || (state === undefined ? '兑换失败' : `state ${state}`);
      if (!isCdkeyFinalRefusal(response)) {
        return { code, ok: false, message, ...(state === undefined ? {} : { state }) };
      }
      const usedAt = this.#now();
      this.#store.markCdkeyUsed({ accountId: row.id, code, usedAt, message });
      return {
        code,
        ok: false,
        message,
        ...(state === undefined ? {} : { state }),
        usedAt,
        recorded: true,
      };
    }
    const usedAt = this.#now();
    const message = serverMessage || '兑换成功';
    this.#store.markCdkeyUsed({ accountId: row.id, code, usedAt, message });
    return { code, ok: true, message, ...(state === undefined ? {} : { state }), usedAt, recorded: true };
  }

  /** 我们自己的批次节奏：带抖动的并发启动；`pacing: false` 的测试无延迟。 */
  #cdkeyBatchOptions(): JitterBatchOptions {
    if (this.#pacing === false) {
      return { concurrency: 1, minDelayMs: 0, maxDelayMs: 0, sleep: () => Promise.resolve() };
    }
    if (this.#pacing instanceof Pacing) {
      return { concurrency: 3, minDelayMs: this.#pacing.minMs, maxDelayMs: this.#pacing.maxMs };
    }
    return { concurrency: 3 };
  }

  /** 带领取校验判定的已存储快照；在线时按服务器当前时间判定。 */
  #detailFor(row: GameAccountRow): AccountDetail {
    const account = this.#publicAccount(row);
    const now = this.#online.get(row.id)?.protocol.clock.currentTime ?? this.#now();
    const snapshot = this.#store.snapshot(row.id);
    const quickClaimPrefs = this.#quickClaimPrefs(row.id);
    if (snapshot === undefined || snapshot.indexJson === '')
      return { account, player: null, rewards: null, serverNow: now, quickClaimPrefs };
    const self = parseSelf(parseJson(snapshot.friendJson));
    if (self.uid === '') self.uid = row.uid;
    const index = parseJson(snapshot.indexJson);
    const rawMessages = parseJson(snapshot.messagesJson);
    const messages = Array.isArray(rawMessages) ? rawMessages : [];
    return {
      account,
      player: playerSummary(index, self),
      rewards: accountRewards(index, messages, now, parsePanels(parseJson(snapshot.panelsJson))),
      snapshotAt: snapshot.updatedAt,
      serverNow: now,
      quickClaimPrefs,
    };
  }

  #rowFor(accountId: number, actor: GameActor): GameAccountRow {
    const row = this.#store.gameAccount(accountId);
    if (row === undefined) throw new GameError(404, '游戏账号不存在');
    if (row.userId !== actor.id) throw new GameError(403, '这不是你的游戏账号');
    return row;
  }

  /** 账号最近一次快照中的游戏内昵称；没有快照时为 ""。 */
  #nicknameOf(accountId: number): string {
    const snapshot = this.#store.snapshot(accountId);
    return snapshot === undefined ? '' : parseSelf(parseJson(snapshot.friendJson)).nick;
  }

  /** `accounts()` 会传入 `nickname`（所有行只读一次）；其它地方从快照读取。 */
  #publicAccount(row: GameAccountRow, nickname?: string): GameAccount {
    const owner = this.#store.userById(row.userId);
    const runtime = this.#online.get(row.id);
    return {
      id: row.id,
      ownerId: row.userId,
      ownerName: owner?.name ?? '',
      ownerEmail: owner?.email ?? '',
      nickname: nickname ?? this.#nicknameOf(row.id),
      name: row.name,
      loginName: row.loginName,
      xsdkUid: row.xsdkUid,
      deviceId: row.deviceId,
      gameUid: row.uid,
      ...(row.serverId === null ? {} : { serverId: row.serverId }),
      online: runtime !== undefined,
      ...(runtime === undefined ? {} : { onlineSince: runtime.since }),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      ...(row.loggedInAt === null ? {} : { lastLoginAt: row.loggedInAt }),
    };
  }

  #watchHeartbeat(runtime: OnlineAccount): void {
    runtime.features.heartbeat.on('timeout', () => {
      if (this.#online.get(runtime.accountId) !== runtime) return;
      this.#stopRuntime(runtime.accountId);
      const row = this.#store.gameAccount(runtime.accountId);
      if (row !== undefined) this.#publishAccount('offline', row.id, row.userId, this.#publicAccount(row), 'timeout');
    });
    runtime.features.heartbeat.on('sessionExpired', () => {
      if (this.#online.get(runtime.accountId) !== runtime) return;
      this.#stopRuntime(runtime.accountId);
      const row = this.#store.gameAccount(runtime.accountId);
      if (row !== undefined)
        this.#publishAccount('offline', row.id, row.userId, this.#publicAccount(row), 'session-expired');
    });
    runtime.features.heartbeat.on('response', (response) => {
      this.#captureMessages(runtime, response);
    });
  }

  /** 心跳增量携带 `sysMsgs`（`MessageMainData.addSystemMessages`）：按 id 合并。 */
  #captureMessages(runtime: OnlineAccount, response: GameResponse): void {
    const sysMsgs = (response as { sysMsgs?: unknown }).sysMsgs;
    if (!Array.isArray(sysMsgs) || sysMsgs.length === 0) return;
    let changed = false;
    for (const raw of sysMsgs) {
      if (typeof raw !== 'object' || raw === null) continue;
      const id = Number((raw as { id?: unknown }).id);
      if (!Number.isSafeInteger(id)) continue;
      runtime.messages.set(id, raw);
      changed = true;
    }
    if (!changed) return;
    this.#store.saveSnapshotMessages(runtime.accountId, JSON.stringify([...runtime.messages.values()]), this.#now());
    const row = this.#store.gameAccount(runtime.accountId);
    if (row !== undefined) this.#publishAccount('updated', row.id, row.userId, this.#publicAccount(row));
  }

  /** 标记在线账号有活动，以便重置其空闲计时器。 */
  #touch(accountId: number): void {
    const runtime = this.#online.get(accountId);
    if (runtime !== undefined) runtime.lastActiveAt = this.#now();
  }

  /** 超过 `idleOfflineMs` 没有任何控制台操作时让在线账号下线。 */
  #sweepIdle(): void {
    const cutoff = this.#now() - this.#idleOfflineMs;
    for (const runtime of [...this.#online.values()]) {
      if (runtime.lastActiveAt > cutoff) continue;
      this.#offline(runtime.accountId, 'idle');
    }
  }

  /** 让一个控制台用户的在线账号下线（其最后一条流已在宽限期后关闭）。 */
  #offlineUser(userId: number, reason: string): void {
    for (const runtime of [...this.#online.values()]) {
      if (runtime.ownerId === userId) this.#offline(runtime.accountId, reason);
    }
  }

  #offline(accountId: number, reason: string): void {
    this.#stopRuntime(accountId);
    const row = this.#store.gameAccount(accountId);
    if (row !== undefined) this.#publishAccount('offline', row.id, row.userId, this.#publicAccount(row), reason);
  }

  #stopRuntime(accountId: number): void {
    const runtime = this.#online.get(accountId);
    if (runtime === undefined) return;
    this.#online.delete(accountId);
    runtime.offTraffic();
    runtime.features.heartbeat.stop();
    runtime.features.close();
  }

  #setQr(entry: QrEntry, patch: Partial<QrState>): void {
    entry.state = { ...entry.state, ...patch, updatedAt: this.#now() };
    this.#publishQr(entry);
  }

  #publishQr(entry: QrEntry): void {
    this.#bus.publish<QrState>('qr', { ...entry.state }, { ownerId: entry.ownerId });
  }

  #publishAccount(
    action: AccountEventData['action'],
    accountId: number,
    ownerId: number,
    account?: GameAccount,
    reason?: string,
  ): void {
    this.#bus.publish<AccountEventData>(
      'account',
      {
        action,
        accountId,
        ...(account === undefined ? {} : { account }),
        ...(reason === undefined ? {} : { reason }),
      },
      { ownerId },
    );
  }

  #pruneQr(): void {
    const cutoff = this.#now() - QR_KEEP_MS;
    for (const [id, entry] of this.#qr) {
      const pending =
        entry.state.status === 'starting' || entry.state.status === 'qrcode' || entry.state.status === 'scanned';
      if (!pending && entry.createdAt < cutoff) this.#qr.delete(id);
    }
  }
}
