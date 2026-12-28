// The game layer of the web console: QR login (via @ltzj/wechat-qr), the accounts in SQLite, their
// online sessions (one ProtocolClient + Features + heartbeat per account), the CDN announcements and
// the catalog's version numbers. Nothing here is tied to a port or a request, so the tests drive it
// with a fake ns, a fake fetch and a fake QR provider.

import { randomBytes } from 'node:crypto';
import { isExpired } from '@ltzj/cdkey';
import {
  applyDailyClaim, applyGuildBossReward, applyGuildBossSweep, applyGuildContribute, applyPassClaim, bodyOf, claimDaily,
  claimPass, consoleSink, createLogger, Features, GAME_TABLES, guildView, LoginLimitError, NoPacing, Notices, Pacing, redact,
  SYSTEM_UNLOCK, systemLock, type BattlePassView, type ClaimJudgement, type HeartbeatOptions, type Logger,
  type LoginOutcome, type XsdkLoginResult,
} from '@ltzj/features';
import { loadNs, type Ns } from '@ltzj/ns';
import {
  describeFailure, findZone, HTTP_COMMAND_COUNT, isOk, loadCatalogSync, ProtocolClient, RELEASE_ZONE, Session, WS_COMMAND_COUNT,
  type Fetch, type GameResponse, type ResponseEvent,
} from '@ltzj/protocol';
import {
  newDeviceId, QrLoginError, UgClient, WeChatQrLogin, type QrCodeEvent, type UgCredentials,
  type WeChatQrLoginOptions,
} from '@ltzj/wechat-qr';
import type {
  AccountCdkey, AccountCdkeyRedeemResult, AccountCdkeys, AccountDetail, AccountEventData, AccountGuild, CdkeyRedeemResult,
  ClaimInput, GameAccount, GameLogEntry, GameNotices, GameVersion, GuildActionInput, GuildActionOutcome, QrState,
  RedeemCdkeysInput,
} from '../../shared/schemas.ts';
import { CdkeyService, type CdkeyCatalogEntry } from '../cdkeys.ts';
import type { EventBus } from '../events.ts';
import type { GameAccountRow, Store, UsedCdkeyRow } from '../store.ts';
import { redeemCdkeys, type JitterBatchOptions } from './cdkey-batch.ts';
import { GameError, type GameActor, type GameService } from './service.ts';
import {
  accountRewards, indexNickname, parseJson, parsePanels, parseSelf, playerSummary, recordOf, selfFromFriendList, stageCountsOf,
} from './snapshot.ts';

/** What the QR login emits; `WeChatQrLogin` is the real one, tests pass their own. */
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
  /** Default: `loadNs()` from @ltzj/ns, loaded once on first use. */
  ns?: () => Promise<Ns>;
  /** Tests only: replaces the fetch of the protocol, the QR login and the notices. */
  fetch?: Fetch;
  /** Default: `new WeChatQrLogin(options)`. */
  qrFactory?: (options: WeChatQrLoginOptions) => QrProvider;
  /** Default: `new UgClient(credentials, { fetch })`. Tests can inject a fake. */
  ugFactory?: (credentials: UgCredentials) => Pick<UgClient, 'autoLogin'>;
  logger?: Logger;
  now?: () => number;
  /** How long notices are cached, default 60 s. */
  noticesTtlMs?: number;
  /** How long without console operations before an online account is taken offline; default 5 min. */
  idleOfflineMs?: number;
  /** How long a console user may have no event stream before their accounts go offline; default 10 s. */
  presenceGraceMs?: number;
  /**
   * Pacing of the post-login `ClientPipeline`; default its own (80–260 ms, like the client).
   * Tests pass `false`.
   */
  pacing?: Pacing | false;
  /** Options of the per-account heartbeat; tests inject manual timers. */
  heartbeatOptions?: HeartbeatOptions;
  /** The server-side cdkey catalog; default an unstarted `CdkeyService` over the same store. */
  cdkeys?: CdkeyService;
}

interface OnlineAccount {
  accountId: number;
  ownerId: number;
  protocol: ProtocolClient;
  features: Features;
  /** Stops this account's protocol log listeners. */
  offTraffic: () => void;
  since: number;
  /** `PlayerData.isReturnPlayer`: `DownCmdLogin.playerReturnBaseData.returnState > 0`. */
  returnPlayer: boolean;
  /** `GuildMgr.guildId`: updated from each main-page `DownCmdGuildInfo`, `"0"` when guildless. */
  guildId: string;
  /** `sysMsgs` the heartbeat has delivered, by id. */
  messages: Map<number, unknown>;
  /** Unix ms of the last console operation for this account; drives idle auto-offline. */
  lastActiveAt: number;
}

interface QrEntry {
  state: QrState;
  ownerId: number;
  /**
   * The `ug_device_id` of this QR attempt: a fresh one for `add` (the new account's own id), or the
   * existing account's id for `relogin` so a re-scan keeps its device identity.
   */
  deviceId: string;
  /** The account row to refresh in `relogin` mode; `undefined` in `add` mode. */
  relogin?: GameAccountRow;
  qr?: QrProvider;
  features?: Features;
  /** Protocol logs before the QR login has an account id; flushed once the row is saved. */
  offTraffic?: () => void;
  flushLogs?: (accountId: number) => void;
  cancelled: boolean;
  createdAt: number;
}

type GameLogInput = Omit<GameLogEntry, 'id' | 'accountId'>;

  /** How long a finished QR login stays readable through `GET /api/game/qr/:id`. */
const QR_KEEP_MS = 30 * 60 * 1000;
const DEFAULT_NOTICES_TTL_MS = 60 * 1000;
/** An online account with no console activity for this long is taken offline automatically. */
const IDLE_OFFLINE_MS = 5 * 60 * 1000;
/** How often idle sessions are checked. */
const IDLE_CHECK_MS = 60 * 1000;
/** How long a console user may stay away before their online accounts go offline. */
const PRESENCE_GRACE_MS = 10_000;
/** How many protocol log frames are kept per account in process memory. */
const MAX_GAME_LOGS = 300;
/** Bodies are compact JSON; anything longer is cut so a main-page batch cannot flood SSE. */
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

/** What to call a response: the request's down command when ids match, else the command with that down id. */
function downCommandName(protocol: ProtocolClient, event: ResponseEvent): string {
  const id = event.response.head?.cmdId;
  const ok = event.response.head?.success === true && (event.response.head.state === undefined || event.response.head.state === 0);
  if (event.request.cmd.downId === id && event.request.cmd.down) return event.request.cmd.down;
  const match = protocol.catalog.commands.find((command) => command.downId === id)?.down;
  if (match !== undefined && match !== null) return match;
  if (ok && event.request.cmd.down) return event.request.cmd.down;
  return ok ? `cmd ${String(id)}` : 'error reply';
}

const stoppedError = (err: unknown): boolean => err instanceof QrLoginError && err.code === 'stopped';

/** `PlayerData.isReturnPlayer` off `DownCmdLogin.playerReturnBaseData`. */
function isReturnPlayer(login: LoginOutcome['login']): boolean {
  const base = recordOf(login.playerReturnBaseData);
  return Number(base.returnState) > 0;
}

/** The claimable verdict of a pass cell / quick claim / task key. */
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
 * Server refusals that mean the code itself is already used / expired / invalid / unknown (as
 * opposed to a transient refusal like a busy server, a lost session or a transport failure).
 * Per the console's rule these are recorded as used for the account too, with the server's message.
 */
const CDKEY_FINAL_STATES: ReadonlySet<number> = new Set([
  15, // DataExpired
  18, // DataAlreadyHandled
  1000, // ParamError
  1001, // ParamInvalid
]);
const CDKEY_FINAL_MESSAGE = /已(?:经)?(?:被)?(?:使用|兑换|领取|领过|失效|过期)|重复使用|不能重复|不可重复|无法重复|不能再次|不可再次|无法再次|不能再|不可再|无法再|失效|无效|过期|不存在|兑换码(?:错误|不对|不正确)/;

function isCdkeyFinalRefusal(response: GameResponse): boolean {
  const state = response.head?.state;
  if (typeof state === 'number' && CDKEY_FINAL_STATES.has(state)) return true;
  const message = typeof response.head?.msg === 'string' ? response.head.msg : '';
  return CDKEY_FINAL_MESSAGE.test(message);
}

/** New codes first, then latest expiry first; permanent codes go after dated ones. */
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

/** A response's body without `head`: what the client's handlers read as `e.data`. */
function responseBody(response: GameResponse): Record<string, unknown> {
  return bodyOf(response as unknown as Record<string, unknown>) as Record<string, unknown>;
}

/** `GuildNetResultState` (`GuildEnum.ts`) messages the console can meet on a guild request. */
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

function guildResultMessage(state: number): string {
  return GUILD_STATE_MESSAGES[state] ?? `战队返回状态 ${state}`;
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
  readonly #idleOfflineMs: number;
  readonly #presenceGraceMs: number;
  readonly #pacing: Pacing | false | undefined;
  readonly #heartbeatOptions: HeartbeatOptions | undefined;
  readonly #cdkeys: CdkeyService;
  /** Accounts with a redemption call in progress; one batch at a time per account. */
  readonly #redeemLocks = new Set<number>();
  /** Accounts with a guild operation in progress; one at a time per account. */
  readonly #guildLocks = new Set<number>();

  #nsPromise: Promise<Ns> | undefined;
  #catalog: ReturnType<typeof loadCatalogSync> | undefined;
  #version: GameVersion | undefined;
  #noticesCache: { view: GameNotices; at: number } | undefined;

  readonly #online = new Map<number, OnlineAccount>();
  readonly #qr = new Map<string, QrEntry>();
  readonly #logs = new Map<number, GameLogEntry[]>();
  #logSeq = 1;
  readonly #idleTimer: ReturnType<typeof setInterval>;
  readonly #unsubscribePresence: () => void;
  /** Per-user grace timers: userId → what cancels the pending disconnect-offline. */
  readonly #awayTimers = new Map<number, ReturnType<typeof setTimeout>>();

  constructor(options: GameManagerOptions) {
    this.#store = options.store;
    this.#bus = options.bus;
    this.#loadNs = options.ns ?? (() => loadNs());
    this.#fetch = options.fetch;
    this.#qrFactory = options.qrFactory ?? ((qrOptions) => new WeChatQrLogin(qrOptions));
    this.#ugFactory = options.ugFactory ?? ((credentials) =>
      new UgClient(credentials, this.#fetch === undefined ? {} : { fetch: this.#fetch }));
    this.#logger = options.logger ?? createLogger({ sinks: [{ sink: consoleSink({ stream: process.stderr }), level: 'info' }] });
    this.#now = options.now ?? (() => Date.now());
    this.#noticesTtlMs = options.noticesTtlMs ?? DEFAULT_NOTICES_TTL_MS;
    this.#idleOfflineMs = options.idleOfflineMs ?? IDLE_OFFLINE_MS;
    this.#presenceGraceMs = options.presenceGraceMs ?? PRESENCE_GRACE_MS;
    this.#pacing = options.pacing;
    this.#heartbeatOptions = options.heartbeatOptions;
    this.#cdkeys = options.cdkeys ?? new CdkeyService({
      store: options.store,
      ...(options.now === undefined ? {} : { now: options.now }),
    });
    this.#idleTimer = setInterval(() => this.#sweepIdle(), Math.min(IDLE_CHECK_MS, Math.max(100, this.#idleOfflineMs / 2)));
    this.#idleTimer.unref();
    // When a console user's last event stream closes (tab closed, network lost, client crashed),
    // take *their* online accounts offline once a short grace has passed. The grace covers an SPA
    // page switch, where the old stream closes a moment before the new one opens; another user's
    // presence does not keep this user's sessions alive, and vice versa.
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

  // ── accounts ────────────────────────────────────────────────────────────────

  accounts(actor: GameActor): GameAccount[] {
    const rows = this.#store.gameAccounts().filter((row) => row.userId === actor.id);
    const nicknames = this.#store.playerNicknames();
    return rows.map((row) => this.#publicAccount(row, nicknames.get(row.id) ?? ''));
  }

  async online(accountId: number, actor: GameActor): Promise<GameAccount> {
    const row = this.#rowFor(accountId, actor);
    if (this.#online.has(row.id)) return this.#publicAccount(row);
    if (row.xsdkUid === '' || row.xsdkToken === '') throw new GameError(400, '这个账号没有保存的 SDK 登录结果，请重新扫码登录');

    // What a restarted client does: AutoLoginDialog sends uid/token/deviceID to /user/autoLogin to
    // get a fresh loginResult, then UpCmdAppLogin (with that fresh token) → UpCmdLogin (empty head)
    // → full post-login pipeline → heartbeat. Replaying the old token to UpCmdAppLogin makes the
    // server reject it with DecryptError(2) 登录失败，请重试.
    const session = new Session(row.url === '' ? {} : { url: row.url });
    this.#logs.delete(row.id);
    const { protocol, features } = await this.#createFeatures(session);
    const offTraffic = this.#attachTraffic(protocol, (entry) => this.#recordLog(row.id, entry, row.userId));
    let loginResult: XsdkLoginResult;
    let outcome: LoginOutcome;
    let friendList: GameResponse | undefined;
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
    } catch (err) {
      offTraffic();
      features.heartbeat.stop();
      features.close();
      if (err instanceof LoginLimitError) throw new GameError(409, err.message);
      // a failed /user/autoLogin (token expired) or login chain means this account needs a fresh QR
      // login on its existing device id, not a new account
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
    this.#saveLoginSnapshot(row.id, outcome.index, friendList, data.uid, now);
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
    const updated = this.#store.gameAccount(row.id) ?? row;
    this.#publishAccount('online', row.id, row.userId, this.#publicAccount(updated));
    return this.#publicAccount(updated);
  }

  // ── detail, refresh, claim ──────────────────────────────────────────────────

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
   * Redeems one code or every valid unused code. Each code is its own `UpCmdCdKey` request, started
   * by our own concurrent jittered pool — not the client's `UpCmdMultiRequest` batch, which only
   * belongs where the real client uses it. A code is recorded as used only after the server
   * answered success.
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
        results = await redeemCdkeys(
          codes,
          (code) => this.#sendCdkey(row, runtime, code),
          this.#cdkeyBatchOptions(),
        );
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

  /** Opening the guild screens on the real client: GuildInfo → GuildDetail → GuildBossInfo. */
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
        if (view.boss === undefined || view.boss === null || check === undefined || !check.available || check.cardItemId === undefined) {
          throw new GameError(409, check?.reason ?? '当前不能扫荡战队BOSS');
        }
        let response: GameResponse;
        try {
          response = await runtime.protocol.front.send('UpCmdGuildBossSweep', { sweepCardId: check.cardItemId }, { allowFailure: true });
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
        this.#saveGuildSnapshot(row, index, panels);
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
        this.#saveGuildSnapshot(row, index, panels);
        return { ok: true, gainRewardIds: ids, guild: this.#accountGuildView(row) };
      }
      const option = view.contributes.find((entry) => entry.type === input.type);
      if (option === undefined) throw new GameError(409, '没有这种战队捐献方式');
      // The client only offers two buttons: one contribution, or all remaining ones.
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
      this.#saveGuildSnapshot(row, index, panels);
      return { ok: true, guild: this.#accountGuildView(row) };
    } finally {
      this.#guildLocks.delete(row.id);
    }
  }

  /** `UpCmdIndex` again and the main-page batch again, as the client's `refreshDaily` does; both stored. */
  async refresh(accountId: number, actor: GameActor): Promise<AccountDetail> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再刷新');
    this.#touch(row.id);
    await this.#reload(row, runtime, true);
    return this.#detailFor(this.#store.gameAccount(row.id) ?? row);
  }

  async claim(accountId: number, actor: GameActor, input: ClaimInput): Promise<AccountDetail> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再领取');
    this.#touch(row.id);
    const before = this.#detailFor(row);
    if (before.rewards === null) throw new GameError(409, '还没有玩家数据，先刷新再领取');

    // Nothing goes out that the real client would not send: the claim gate decides from the same
    // config tables and the same server data (`@ltzj/features` rewards.ts)
    let target: ClaimJudgement | undefined;
    let command: string;
    let payload: Record<string, unknown>;
    if (input.kind === 'reward') {
      const item = before.rewards.rewards.find((entry) => entry.type === input.type && entry.id === input.id);
      if (item === undefined) throw new GameError(409, '该奖励不在可领列表里');
      target = item.judgment;
      // RewardMgr.sendGainRewardRequest: type = rewardType, ids = [id], rewardIndex = chooseRewardId (0)
      command = 'UpCmdGainReward';
      payload = { type: input.type, ids: [input.id], rewardIndex: 0 };
    } else if (input.kind === 'actionAward') {
      const item = before.rewards.actionAwards.find((entry) => entry.actionId === input.actionId);
      if (item === undefined) throw new GameError(409, '该行动奖励不在可领列表里');
      target = item.judgment;
      // ActionAwardMgr.sendGainActionAwardRequestData(actionId, false)
      command = 'UpCmdGainActionAward';
      payload = { actionId: input.actionId, isNotShowReward: false };
    } else if (input.kind === 'mail') {
      const item = before.rewards.mails.find((entry) => entry.id === input.id);
      if (item === undefined) throw new GameError(409, '该邮件不在可领列表里');
      target = item.judgment;
      // MessageMgr.sendSysmsgItemRequestData: ids as strings, type = MessageType.System (3)
      command = 'UpCmdSysmsgItem';
      payload = { ids: [String(input.id)], type: 3 };
    } else if (input.kind === 'activityStage') {
      const item = before.rewards.activity.stages.find((entry) => entry.index === input.index);
      if (item === undefined) throw new GameError(409, '这个活跃度阶段不在列表里');
      target = item.judgment;
      // DailyTaskMgr.sendGainDailyTaskRewardRequestData(index)
      command = 'UpCmdGainDailyTaskReward';
      payload = { index: input.index };
    } else if (input.kind === 'pass') {
      const item = passClaimJudgement(before.rewards.passes, input.key);
      if (item === undefined) throw new GameError(409, '这一项不在战令奖励列表里');
      target = item;
      command = '';
      payload = {};
    } else {
      // a daily item: its panel's own request(s), several for some of them (`claimDaily`)
      const item = before.rewards.daily.find((entry) => entry.key === input.key);
      if (item === undefined) throw new GameError(409, '这一项不在每日免费列表里');
      target = item.judgment;
      command = '';
      payload = {};
    }
    if (target === undefined || target.verdict !== 'claimable') {
      throw new GameError(409, `不能领取：${target.reason ?? target.verdict}（客户端不会发这个请求）`);
    }
    if (input.kind === 'daily') return this.#claimDaily(row, runtime, input.key);
    if (input.kind === 'pass') return this.#claimPass(row, runtime, input.key);
    try {
      await runtime.protocol.front.send(command, payload);
    } catch (err) {
      throw new GameError(502, `领取失败：${describeFailure(err)}`);
    }
    if (input.kind === 'mail') {
      // DownCmdSysmsgItem: the client marks the message HasGain (state 0) locally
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
    return this.#detailFor(this.#store.gameAccount(row.id) ?? row);
  }

  /**
   * A daily item: `claimDaily` sends what its panel sends; the answers are applied the way the
   * client applies them (`applyDailyClaim`) rather than asking the panels again; then the index.
   */
  async #claimDaily(row: GameAccountRow, runtime: OnlineAccount, key: string): Promise<AccountDetail> {
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新再领取');
    const index = recordOf(parseJson(snapshot.indexJson));
    const panels = parsePanels(parseJson(snapshot.panelsJson));
    const now = runtime.protocol.clock.currentTime;
    const data = { index, panels, counts: stageCountsOf(index), now };
    const pacing = this.#pacing === false ? new NoPacing() : this.#pacing ?? new Pacing();
    try {
      const results = await claimDaily(GAME_TABLES, key, data, (cmd, input) => runtime.protocol.front.send(cmd, input), pacing);
      applyDailyClaim(GAME_TABLES, key, results, panels, index);
      this.#store.saveSnapshotPanels(row.id, JSON.stringify(panels), this.#now());
    } catch (err) {
      // part of a claim of several requests may have gone out: read the main page again before reporting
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
   * A pass reward: `claimPass` sends the client's own request(s) from the current snapshot and
   * `applyPassClaim` updates the panels the way the client's handlers do, then the index is read again.
   */
  async #claimPass(row: GameAccountRow, runtime: OnlineAccount, key: string): Promise<AccountDetail> {
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined || snapshot.indexJson === '') throw new GameError(409, '还没有玩家数据，先刷新再领取');
    const index = recordOf(parseJson(snapshot.indexJson));
    const panels = parsePanels(parseJson(snapshot.panelsJson));
    const now = runtime.protocol.clock.currentTime;
    const data = { index, panels, counts: stageCountsOf(index), now };
    const pacing = this.#pacing === false ? new NoPacing() : this.#pacing ?? new Pacing();
    try {
      const results = await claimPass(GAME_TABLES, key, data, (cmd, input) => runtime.protocol.front.send(cmd, input), pacing);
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

  // ── QR login ────────────────────────────────────────────────────────────────

  async startQr(actor: GameActor): Promise<QrState> {
    return this.#startQr({ mode: 'add' }, actor, { deviceId: newDeviceId() });
  }

  async startRelogin(accountId: number, actor: GameActor): Promise<QrState> {
    const row = this.#rowFor(accountId, actor);
    // an account without a device id would change identity here; ask for a fresh QR bind instead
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
      // UpCmdXsdkConfig on the login connection: the UG SDK server and key, no account needed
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
    const pending = entry.state.status === 'starting' || entry.state.status === 'qrcode' || entry.state.status === 'scanned';
    if (pending) {
      entry.cancelled = true;
      entry.qr?.cancel();
      this.#setQr(entry, { status: 'cancelled' });
    }
    return true;
  }

  /** The rest of the QR flow, in the background: loginResult → login chain → account saved → online. */
  async #completeQr(entry: QrEntry, features: Features, qr: QrProvider, actor: GameActor): Promise<void> {
    try {
      const loginResult = await qr.obtainLoginResult();
      if (entry.cancelled) throw new Error('cancelled');
      const { outcome, friendList } = await this.#loginAndCapture(features, loginResult);
      const session = features.protocol.session;
      const now = this.#now();

      const xsdkUid = String(loginResult.uid ?? '');
      const target = entry.relogin;
      const sameAccount = target !== undefined
        && (xsdkUid !== '' ? xsdkUid === target.xsdkUid : session.uid === target.uid);
      if (target !== undefined && sameAccount) {
        // re-logged in as the same SDK user: refresh this row, keeping its device id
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
        var row: GameAccountRow = updated;
      } else {
        // a fresh QR bind, or a re-login that scanned a *different* SDK user: always add a new row,
        // reusing the device id of the account whose 「重新扫码登录」 started this QR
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
      this.#saveLoginSnapshot(row.id, outcome.index, friendList, session.uid, now);

      // a re-login of an account that is already online replaces its session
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
      entry.qr = undefined;
      entry.features = undefined;
      this.#setQr(entry, { status: 'success', accountId: row.id });
      if (target !== undefined && !sameAccount) {
        // tell the detail page of the old account which new row was just added, so it can link there
        this.#bus.publish<{ accountId: number; newAccountId: number }>('relogin-added', {
          accountId: target.id,
          newAccountId: row.id,
        }, { ownerId: target.userId });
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

  // ── notices & version ───────────────────────────────────────────────────────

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
      const catalog = this.#catalog ?? loadCatalogSync();
      this.#catalog = catalog;
      // `hot-update/<hash>.decrypted/...` carries the hot-update version hash; an APK-built catalog
      // only has the bundle file name to go by
      const source = catalog.source.bundle;
      const bundleHash = /hot-update\/([0-9a-f]+)\.decrypted\//.exec(source)?.[1]
        ?? /index\.([0-9a-f]+)\.js$/.exec(source)?.[1] ?? '';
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

  // ── internals ───────────────────────────────────────────────────────────────

  async #ns(): Promise<Ns> {
    this.#nsPromise ??= this.#loadNs();
    try {
      return await this.#nsPromise;
    } catch (err) {
      this.#nsPromise = undefined;
      throw err;
    }
  }

  /** Captures the protocol traffic of one `ProtocolClient`: request, response and transport failures. */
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
        message: ok
          ? response.head?.msg || 'ok'
          : response.head?.msg || `state ${response.head?.state ?? '?'}`,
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
    const protocol = new ProtocolClient({
      ns,
      session,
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

  /** The UG credentials `UpCmdXsdkConfig` returns, shared by QR login and autoLogin. */
  #ugCredentials(config: GameResponse): UgCredentials {
    return {
      baseUrl: typeof config.url === 'string' ? config.url : '',
      appId: typeof config.id === 'string' || typeof config.id === 'number' ? String(config.id) : '',
      appKey: typeof config.key === 'string' ? config.key : '',
    };
  }

  /**
   * The client's post-login sequence (`loginWithXsdk` with `pipeline: true`: UpCmdAppLogin →
   * UpCmdLogin → GetClientVars×4 → FriendList → SoloTowerInfo → PVPMatchCheck → LateLogin →
   * Index → GetClientData → heartbeat). `DownCmdFriendList` is captured on the way, for the
   * player's own entry (nickname, head url).
   */
  async #loginAndCapture(
    features: Features,
    loginResult: XsdkLoginResult,
  ): Promise<{ outcome: LoginOutcome; friendList?: GameResponse }> {
    let friendList: GameResponse | undefined;
    const off = features.protocol.on('response', (event) => {
      if (event.request.cmd.name === 'UpCmdFriendList') friendList = event.response;
    });
    try {
      const outcome = await features.loginWithXsdk(loginResult, { pipeline: true, heartbeat: true });
      return { outcome, ...(friendList === undefined ? {} : { friendList }) };
    } finally {
      off();
    }
  }

  /** Stores the fresh snapshot of a login: the index, the self friend entry, and no messages yet. */
  #saveLoginSnapshot(
    accountId: number,
    index: GameResponse | undefined,
    friendList: GameResponse | undefined,
    uid: string,
    now: number,
  ): void {
    const self = selfFromFriendList(friendList, uid);
    // without a self entry in DownCmdFriendList the index still carries the nickname (`playerPo.nick`)
    if (self.nick === '') self.nick = indexNickname(index);
    this.#store.saveSnapshot({
      accountId,
      indexJson: index === undefined ? '' : JSON.stringify(index),
      friendJson: JSON.stringify(self),
      // a new process sends maxSysMsgId 0 on its first heartbeat: the server sends every message again
      messagesJson: '[]',
      updatedAt: now,
    });
  }

  /**
   * The client's `refreshIndex()` — `UpCmdIndex` again, without `head.data2` (only the first one
   * carries it — and, when `panels` is set, the main-page `UpCmdMultiRequest` again; both stored.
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
   * The main-page `UpCmdMultiRequest` with the client's guards: stage unlocks, the login's return
   * player state, the guild last seen in `DownCmdGuildInfo`, and `DownCmdIndex.smax`. The answers
   * are stored with the snapshot; `DownCmdGuildInfo.info.guildId` updates the guild state for the
   * next batch, as `GuildMgr` does.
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
    // The main-page batch has no UpCmdGuildBossInfo; keep the last guild boss panel across refreshes,
    // refreshing its player half from the fresh DownCmdGuildInfo when that carries one.
    const previous = parsePanels(parseJson(snapshot?.panelsJson ?? ''));
    let stored = panels;
    if (previous.DownCmdGuildBossInfo !== undefined) {
      const freshPlayer = recordOf(guild.bossInfo);
      const oldBoss = previous.DownCmdGuildBossInfo;
      stored = {
        ...panels,
        DownCmdGuildBossInfo: Object.keys(freshPlayer).length > 0
          ? { ...oldBoss, bossPlayerInfo: { ...recordOf(oldBoss.bossPlayerInfo), ...freshPlayer } }
          : oldBoss,
      };
    }
    this.#store.saveSnapshotPanels(accountId, JSON.stringify(stored), this.#now());
  }

  /** The 战队 view from the stored snapshot (guild panel, detail panel, boss panel). */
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

  /** Saves the guild action's changes to the index and panels in one snapshot write. */
  #saveGuildSnapshot(row: GameAccountRow, index: unknown, panels: Record<string, Record<string, unknown>>): void {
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
   * The real client's guild read chain: `UpCmdGuildInfo` while the guild entrance is unlocked, then
   * `UpCmdGuildDetail` when in a guild, then `UpCmdGuildBossInfo` when the guild boss is unlocked.
   */
  async #reloadGuild(row: GameAccountRow, runtime: OnlineAccount): Promise<void> {
    const snapshot = this.#store.snapshot(row.id);
    const index = parseJson(snapshot?.indexJson ?? '');
    const counts = stageCountsOf(index);
    if (systemLock(GAME_TABLES, SYSTEM_UNLOCK.GuildShow, counts).locked
      || systemLock(GAME_TABLES, SYSTEM_UNLOCK.GuildOpen, counts).locked) {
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
    const guildId = typeof infoBody.guildId === 'string'
      ? infoBody.guildId
      : typeof infoBody.guildId === 'number' ? String(infoBody.guildId) : '';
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

  /** The CDKEY view: valid codes from the server catalog plus what this account already used. */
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
      // a used code the catalog never kept (hand-edited database, older row): keep the record visible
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

  /** Why a code cannot be redeemed now, for the 409 message; checks the same rules as the view. */
  #cdkeyRefusal(row: GameAccountRow, code: string, now: number): string {
    if (this.#store.usedCdkeys(row.id).some((entry) => entry.code === code)) return `兑换码 ${code} 已使用`;
    const entry = this.#cdkeys.entries().find((item) => item.code === code);
    if (entry === undefined) return `兑换码 ${code} 不在服务端兑换码列表里`;
    if (!entry.listed) return `兑换码 ${code} 已从最新列表下架`;
    if (isExpired(entry, now)) return `兑换码 ${code} 已过期`;
    return `兑换码 ${code} 当前不可用`;
  }

  /**
   * Starts `UpCmdCdKey` for one code; records it as used on success, and also when the server
   * answers a final refusal (already used, expired, invalid, unknown), keeping the server's message.
   * Transient refusals (network, session, busy) are returned without a record so they can be retried.
   */
  async #sendCdkey(row: GameAccountRow, runtime: OnlineAccount, code: string): Promise<CdkeyRedeemResult> {
    if (this.#online.get(row.id) !== runtime) return { code, ok: false, message: '账号已离线' };
    let response: GameResponse;
    try {
      // allowFailure so a refusal is returned per code, not thrown away as a batch error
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

  /** Our own batch pacing: jittered concurrent starts; tests with `pacing: false` get no delay. */
  #cdkeyBatchOptions(): JitterBatchOptions {
    if (this.#pacing === false) {
      return { concurrency: 1, minDelayMs: 0, maxDelayMs: 0, sleep: () => Promise.resolve() };
    }
    if (this.#pacing instanceof Pacing) {
      return { concurrency: 3, minDelayMs: this.#pacing.minMs, maxDelayMs: this.#pacing.maxMs };
    }
    return { concurrency: 3 };
  }

  /** The stored snapshot with the claim gate's verdicts, judged at the server's now while online. */
  #detailFor(row: GameAccountRow): AccountDetail {
    const account = this.#publicAccount(row);
    const now = this.#online.get(row.id)?.protocol.clock.currentTime ?? this.#now();
    const snapshot = this.#store.snapshot(row.id);
    if (snapshot === undefined || snapshot.indexJson === '') return { account, player: null, rewards: null, serverNow: now };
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
    };
  }

  #rowFor(accountId: number, actor: GameActor): GameAccountRow {
    const row = this.#store.gameAccount(accountId);
    if (row === undefined) throw new GameError(404, '游戏账号不存在');
    if (row.userId !== actor.id) throw new GameError(403, '这不是你的游戏账号');
    return row;
  }

  /** The `loginResult` the UG SDK handed over at the QR login, as `UpCmdAppLogin` takes it. */
  #loginResultOf(row: GameAccountRow): XsdkLoginResult {
    return {
      uid: row.xsdkUid,
      name: row.name,
      loginName: row.loginName,
      accountType: row.accountType,
      token: row.xsdkToken,
      newAccount: row.newAccount === 1 ? '1' : '0',
      ...(row.wxOpenId === null ? {} : { wxOpenID: row.wxOpenId }),
    };
  }

  /** The in-game nickname of the account's last snapshot; "" without one. */
  #nicknameOf(accountId: number): string {
    const snapshot = this.#store.snapshot(accountId);
    return snapshot === undefined ? '' : parseSelf(parseJson(snapshot.friendJson)).nick;
  }

  /** `nickname` is passed by `accounts()` (one read for all rows); elsewhere it comes from the snapshot. */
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
      if (row !== undefined) this.#publishAccount('offline', row.id, row.userId, this.#publicAccount(row), 'session-expired');
    });
    runtime.features.heartbeat.on('response', (response) => {
      this.#captureMessages(runtime, response);
    });
  }

  /** Heartbeats carry `sysMsgs` incrementally (`MessageMainData.addSystemMessages`): merge by id. */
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

  /** Mark activity for an online account, so its idle timer is reset. */
  #touch(accountId: number): void {
    const runtime = this.#online.get(accountId);
    if (runtime !== undefined) runtime.lastActiveAt = this.#now();
  }

  /** Take online accounts offline when no console operation happened for `idleOfflineMs`. */
  #sweepIdle(): void {
    const cutoff = this.#now() - this.#idleOfflineMs;
    for (const runtime of [...this.#online.values()]) {
      if (runtime.lastActiveAt > cutoff) continue;
      this.#offline(runtime.accountId, 'idle');
    }
  }

  /** Take one console user's online accounts offline (their last stream closed past the grace). */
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
    this.#bus.publish<AccountEventData>('account', {
      action,
      accountId,
      ...(account === undefined ? {} : { account }),
      ...(reason === undefined ? {} : { reason }),
    }, { ownerId });
  }

  #pruneQr(): void {
    const cutoff = this.#now() - QR_KEEP_MS;
    for (const [id, entry] of this.#qr) {
      const pending = entry.state.status === 'starting' || entry.state.status === 'qrcode' || entry.state.status === 'scanned';
      if (!pending && entry.createdAt < cutoff) this.#qr.delete(id);
    }
  }
}
