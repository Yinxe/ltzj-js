// The game layer of the web console: QR login (via @ltzj/wechat-qr), the accounts in SQLite, their
// online sessions (one ProtocolClient + Features + heartbeat per account), the CDN announcements and
// the catalog's version numbers. Nothing here is tied to a port or a request, so the tests drive it
// with a fake ns, a fake fetch and a fake QR provider.

import { randomBytes } from 'node:crypto';
import {
  applyDailyClaim, claimDaily, consoleSink, createLogger, Features, GAME_TABLES, LoginLimitError, NoPacing, Notices, Pacing,
  type ClaimJudgement, type Logger, type LoginOutcome, type XsdkLoginResult,
} from '@ltzj/features';
import { loadNs, type Ns } from '@ltzj/ns';
import {
  describeFailure, HTTP_COMMAND_COUNT, loadCatalogSync, ProtocolClient, RELEASE_ZONE, Session, WS_COMMAND_COUNT,
  type Fetch, type GameResponse,
} from '@ltzj/protocol';
import {
  newDeviceId, QrLoginError, UgClient, WeChatQrLogin, type QrCodeEvent, type UgCredentials,
  type WeChatQrLoginOptions,
} from '@ltzj/wechat-qr';
import type {
  AccountDetail, AccountEventData, ClaimInput, GameAccount, GameNotices, GameVersion, QrState,
} from '../../shared/schemas.ts';
import type { EventBus } from '../events.ts';
import type { GameAccountRow, Store } from '../store.ts';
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
  /**
   * Pacing of the post-login `ClientPipeline`; default its own (80–260 ms, like the client).
   * Tests pass `false`.
   */
  pacing?: Pacing | false;
}

interface OnlineAccount {
  accountId: number;
  ownerId: number;
  protocol: ProtocolClient;
  features: Features;
  since: number;
  /** `sysMsgs` the heartbeat has delivered, by id. */
  messages: Map<number, unknown>;
}

interface QrEntry {
  state: QrState;
  ownerId: number;
  /** The `ug_device_id` of this QR attempt: it becomes the account's own device id when the login succeeds. */
  deviceId: string;
  qr?: QrProvider;
  features?: Features;
  cancelled: boolean;
  createdAt: number;
}

/** How long a finished QR login stays readable through `GET /api/game/qr/:id`. */
const QR_KEEP_MS = 30 * 60 * 1000;
const DEFAULT_NOTICES_TTL_MS = 60 * 1000;

const stoppedError = (err: unknown): boolean => err instanceof QrLoginError && err.code === 'stopped';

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
  readonly #pacing: Pacing | false | undefined;

  #nsPromise: Promise<Ns> | undefined;
  #catalog: ReturnType<typeof loadCatalogSync> | undefined;
  #version: GameVersion | undefined;
  #noticesCache: { view: GameNotices; at: number } | undefined;

  readonly #online = new Map<number, OnlineAccount>();
  readonly #qr = new Map<string, QrEntry>();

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
    this.#pacing = options.pacing;
  }

  // ── accounts ────────────────────────────────────────────────────────────────

  accounts(actor: GameActor): GameAccount[] {
    const rows = this.#store.gameAccounts().filter((row) => actor.role === 'admin' || row.userId === actor.id);
    const nicknames = this.#store.playerNicknames();
    return rows.map((row) => this.#publicAccount(row, nicknames.get(row.id) ?? ''));
  }

  async online(accountId: number, actor: GameActor): Promise<GameAccount> {
    const row = this.#rowFor(accountId, actor);
    if (this.#online.has(row.id)) return this.#publicAccount(row);
    if (row.xsdkUid === '' || row.xsdkToken === '') throw new GameError(400, '这个账号没有保存的 SDK 登录结果，请重新扫码');

    // What a restarted client does: AutoLoginDialog sends uid/token/deviceID to /user/autoLogin to
    // get a fresh loginResult, then UpCmdAppLogin (with that fresh token) → UpCmdLogin (empty head)
    // → full post-login pipeline → heartbeat. Replaying the old token to UpCmdAppLogin makes the
    // server reject it with DecryptError(2) 登录失败，请重试.
    const session = new Session(row.url === '' ? {} : { url: row.url });
    const { protocol, features } = await this.#createFeatures(session);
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
      features.heartbeat.stop();
      features.close();
      if (err instanceof LoginLimitError) throw new GameError(409, err.message);
      throw new GameError(502, `上线失败：${describeFailure(err)}`);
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
      since: now,
      messages: new Map(),
    };
    this.#online.set(row.id, runtime);
    this.#watchHeartbeat(runtime);
    await this.#fetchPanels(row.id, runtime);
    const updated = this.#store.gameAccount(row.id) ?? row;
    this.#publishAccount('online', row.id, this.#publicAccount(updated));
    return this.#publicAccount(updated);
  }

  // ── detail, refresh, claim ──────────────────────────────────────────────────

  detail(accountId: number, actor: GameActor): AccountDetail {
    return this.#detailFor(this.#rowFor(accountId, actor));
  }

  /** `UpCmdIndex` again and the panels' `*Info` requests again, as the client's `refreshDaily` does; both stored. */
  async refresh(accountId: number, actor: GameActor): Promise<AccountDetail> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再刷新');
    await this.#reload(row, runtime, true);
    return this.#detailFor(this.#store.gameAccount(row.id) ?? row);
  }

  async claim(accountId: number, actor: GameActor, input: ClaimInput): Promise<AccountDetail> {
    const row = this.#rowFor(accountId, actor);
    const runtime = this.#online.get(row.id);
    if (runtime === undefined) throw new GameError(409, '账号不在线，先上线再领取');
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
      // part of a claim of several requests may have gone out: read the panels again before reporting
      await this.#fetchPanels(row.id, runtime).catch(() => undefined);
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
    if (wasOnline) this.#publishAccount('offline', row.id, account);
    return account;
  }

  remove(accountId: number, actor: GameActor): void {
    const row = this.#rowFor(accountId, actor);
    this.#stopRuntime(row.id);
    this.#store.deleteGameAccount(row.id);
    this.#publishAccount('removed', row.id);
  }

  // ── QR login ────────────────────────────────────────────────────────────────

  async startQr(actor: GameActor): Promise<QrState> {
    this.#pruneQr();
    const now = this.#now();
    const id = randomBytes(16).toString('base64url');
    const entry: QrEntry = {
      state: { id, status: 'starting', createdAt: now, updatedAt: now },
      ownerId: actor.id,
      deviceId: newDeviceId(),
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
    if (actor.role !== 'admin' && entry.ownerId !== actor.id) throw new GameError(403, '这不是你的扫码登录');
    return { ...entry.state };
  }

  cancelQr(loginId: string, actor: GameActor): boolean {
    const entry = this.#qr.get(loginId);
    if (entry === undefined) return false;
    if (actor.role !== 'admin' && entry.ownerId !== actor.id) throw new GameError(403, '这不是你的扫码登录');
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

      // `openId` is renewed at every login: the account is the SDK user (`loginResult.uid`)
      const existing = this.#store.gameAccountByIdentity(String(loginResult.uid ?? ''), session.uid);
      if (existing !== undefined && existing.userId !== actor.id && actor.role !== 'admin') {
        throw new GameError(409, '该游戏账号已绑定到其他用户');
      }
      const data = {
        openId: outcome.openId,
        url: features.protocol.url,
        uid: session.uid,
        sid: session.sid,
        serverId: session.data.serverId ?? null,
        flowType: session.data.flowType ?? null,
        registered: session.data.registered === undefined ? null : session.data.registered ? 1 : 0,
        loggedInAt: session.data.loggedInAt ?? now,
        deviceId: entry.deviceId,
        xsdkUid: String(loginResult.uid ?? ''),
        xsdkToken: String(loginResult.token ?? ''),
        name: String(loginResult.name ?? ''),
        loginName: String(loginResult.loginName ?? ''),
        wxOpenId: loginResult.wxOpenID ?? null,
        accountType: String(loginResult.accountType ?? ''),
        newAccount: loginResult.newAccount === true || String(loginResult.newAccount) === '1' ? 1 : 0,
        now,
      };
      let row: GameAccountRow;
      if (existing !== undefined) {
        this.#store.updateGameAccount(existing.id, data);
        const updated = this.#store.gameAccount(existing.id);
        if (updated === undefined) throw new Error('游戏账号更新后读不到');
        row = updated;
      } else {
        row = this.#store.createGameAccount({ userId: actor.id, ...data });
      }
      this.#saveLoginSnapshot(row.id, outcome.index, friendList, session.uid, now);

      // a re-scan of an account that is already online replaces its session
      this.#stopRuntime(row.id);
      const runtime: OnlineAccount = {
        accountId: row.id,
        ownerId: row.userId,
        protocol: features.protocol,
        features,
        since: now,
        messages: new Map(),
      };
      this.#online.set(row.id, runtime);
      this.#watchHeartbeat(runtime);
      await this.#fetchPanels(row.id, runtime);
      entry.qr = undefined;
      entry.features = undefined;
      this.#setQr(entry, { status: 'success', accountId: row.id });
      this.#publishAccount('online', row.id, this.#publicAccount(row));
    } catch (err) {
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
        cdnUrl: catalog.constants.cdnUrl,
      };
    }
    return this.#version;
  }

  close(): void {
    for (const accountId of [...this.#online.keys()]) this.#stopRuntime(accountId);
    for (const entry of this.#qr.values()) {
      entry.cancelled = true;
      entry.qr?.cancel();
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
      ...(this.#pacing === undefined ? {} : { pipeline: { pacing: this.#pacing }, panels: { pacing: this.#pacing } }),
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
   * carries it — and, with `panels`, the panels' `*Info` requests again; both stored.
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
    if (panels) await this.#fetchPanels(row.id, runtime);
  }

  /** `Panels.fetch`: the `*Info` requests of the daily items' panels, in the order the client sends them; stored with the snapshot. */
  async #fetchPanels(accountId: number, runtime: OnlineAccount): Promise<void> {
    const snapshot = this.#store.snapshot(accountId);
    const panels = await runtime.features.panels.fetch(stageCountsOf(parseJson(snapshot?.indexJson ?? '')));
    this.#store.saveSnapshotPanels(accountId, JSON.stringify(panels), this.#now());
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
    if (actor.role !== 'admin' && row.userId !== actor.id) throw new GameError(403, '这不是你的游戏账号');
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
      if (row !== undefined) this.#publishAccount('offline', row.id, this.#publicAccount(row), 'timeout');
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
    if (row !== undefined) this.#publishAccount('updated', row.id, this.#publicAccount(row));
  }

  #stopRuntime(accountId: number): void {
    const runtime = this.#online.get(accountId);
    if (runtime === undefined) return;
    this.#online.delete(accountId);
    runtime.features.heartbeat.stop();
    runtime.features.close();
  }

  #setQr(entry: QrEntry, patch: Partial<QrState>): void {
    entry.state = { ...entry.state, ...patch, updatedAt: this.#now() };
    this.#publishQr(entry);
  }

  #publishQr(entry: QrEntry): void {
    this.#bus.publish<QrState>('qr', { ...entry.state });
  }

  #publishAccount(action: AccountEventData['action'], accountId: number, account?: GameAccount, reason?: string): void {
    this.#bus.publish<AccountEventData>('account', {
      action,
      accountId,
      ...(account === undefined ? {} : { account }),
      ...(reason === undefined ? {} : { reason }),
    });
  }

  #pruneQr(): void {
    const cutoff = this.#now() - QR_KEEP_MS;
    for (const [id, entry] of this.#qr) {
      const pending = entry.state.status === 'starting' || entry.state.status === 'qrcode' || entry.state.status === 'scanned';
      if (!pending && entry.createdAt < cutoff) this.#qr.delete(id);
    }
  }
}
