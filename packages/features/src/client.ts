// `Features`：建立在协议层和 ns wasm 之上的游戏功能——登录链、
// 登出、心跳、公告、主页的 `UpCmdMultiRequest` 批处理——以及
// 记录收发内容的日志器。

import { EventEmitter } from 'node:events';
import {
  decryptText,
  describeFailure,
  parseProperties,
  parseResponse,
  type Fetch,
  type GameResponse,
  type NsCodec,
  type ProtocolClient,
  type RequestInput,
} from '@ltzj/protocol';
import { Auth, type CredentialProvider, type LoginResult, type LoginParams, type XsdkLoginResult } from './auth.ts';
import { Heartbeat, type HeartbeatEvents, type HeartbeatOptions, type NsRuntime } from './heartbeat.ts';
import { logTraffic, noopLogger } from './log/index.ts';
import type { Logger } from './log/types.ts';
import { ClientPipeline, type ClientPipelineOptions, type ClientPipelineReport } from './pipeline.ts';
import { Notices, type FetchNoticesOptions, type NoticesResult } from './notice.ts';
import { MainPage, type MainPageOptions } from './main-page.ts';
import { Player } from './player.ts';
import { Telemetry, type NsTelemetry } from './telemetry.ts';

export interface FeaturesOptions {
  protocol: ProtocolClient;
  /** 直接用于 `ns.n()`（心跳的 `someData`）；`@ltzj/ns` 满足该接口。 */
  ns: NsRuntime & Partial<NsTelemetry>;
  /** 默认：不记录任何内容。 */
  log?: Logger;
  /** 在 `login()` 成功后启动心跳，与客户端在 `DownCmdLogin` 之后的行为一致。默认 true。 */
  heartbeat?: boolean;
  heartbeatOptions?: HeartbeatOptions;
  /** 用于公告的 CDN 请求；默认使用全局 `fetch`。 */
  fetch?: Fetch;
  noticesBaseUrl?: string;
  /** 用于 `pipeline`：请求间隔以及要执行哪些可选步骤。 */
  pipeline?: ClientPipelineOptions;
  /** 用于 `mainPage`：内置的游戏配置表和它的日志器。 */
  mainPage?: Pick<MainPageOptions, 'tables'>;
}

export interface FeaturesEvents {
  /** 服务器通过 `head.properties` 中的 `D007` 切换了原生反作弊采集器。 */
  anticheat: (info: { enabled: boolean; raw: string }) => void;
}

export interface LoginOutcome {
  openId: string;
  login: LoginResult;
  /** `DownCmdLateLogin`：WebSocket 通道登录所用的内容。 */
  secret?: string;
  index?: GameResponse;
  /** 当 `loginWithXsdk` 以 `pipeline` 运行时设置。 */
  pipeline?: ClientPipelineReport;
}

export interface CredentialLoginOutcome extends LoginOutcome {
  /** 由该提供方获取到的结果。 */
  loginResult: XsdkLoginResult;
}

/** `loginWithXsdk()` 的选项：握手之后要执行哪些流水线步骤。 */
export interface LoginWithXsdkOptions extends LoginParams {
  /** 是否发送 `UpCmdLateLogin`；默认 true，若运行 `pipeline` 则跳过（由流水线负责）。 */
  lateLogin?: boolean;
  /** 是否发送 `UpCmdIndex`；默认 true，若运行 `pipeline` 则跳过（由流水线负责）。 */
  index?: boolean;
  /** 之后是否启动心跳；默认取构造函数的 `heartbeat` 选项。 */
  heartbeat?: boolean;
  /**
   * 握手之后发送客户端会发送的请求：`UpCmdGetClientVars` ×4、`UpCmdFriendList`、
   * `UpCmdSoloTowerInfo`、`UpCmdPVPMatchCheck`、`UpCmdLateLogin`、`UpCmdIndex`、`UpCmdGetClientData`。
   * `true` 表示使用默认选项，也可以传入本次运行的选项。默认关闭：简单链路更短。
   */
  pipeline?: boolean | ClientPipelineOptions;
}

export class Features {
  readonly protocol: ProtocolClient;
  readonly ns: NsRuntime;
  readonly log: Logger;
  readonly auth: Auth;
  readonly heartbeat: Heartbeat;
  readonly player: Player;
  readonly notices: Notices;
  /** `UILogin.ts` 中登录后的请求序列，带请求间隔。 */
  readonly pipeline: ClientPipeline;
  /** 客户端主页的 `UpCmdMultiRequest` 批处理（`main-page.ts`）。 */
  readonly mainPage: MainPage;
  /** 原生采集器的状态，以服务器最近一次设置为准。 */
  readonly anticheat = { enabled: false, raw: '' };
  /** wasm 自身的反作弊通道：`ns.ga` / `ns.fp` / `ns.gs`。 */
  readonly telemetry: Telemetry;

  private readonly autoHeartbeat: boolean;
  private readonly events = new EventEmitter();
  private readonly offTraffic: () => void;
  private readonly offProtocol: () => void;

  constructor(options: FeaturesOptions) {
    this.protocol = options.protocol;
    this.ns = options.ns;
    this.log = (options.log ?? noopLogger).child('features');
    this.telemetry = new Telemetry(options.ns, this.log);
    this.autoHeartbeat = options.heartbeat ?? true;
    this.auth = new Auth(this.protocol, this.log);
    this.heartbeat = new Heartbeat(this.protocol, options.ns, this.log, options.heartbeatOptions);
    this.player = new Player(this.protocol, this.log, this.anticheat);
    this.notices = new Notices(this.log, { fetch: options.fetch, baseUrl: options.noticesBaseUrl });
    this.pipeline = new ClientPipeline(this.protocol, this.log, options.pipeline);
    this.mainPage = new MainPage(this.protocol, { log: options.log ?? noopLogger, ...options.mainPage });
    this.offTraffic = logTraffic(this.protocol, this.log);
    this.offProtocol = this.protocol.on('response', (event) => this.readSwitches(event.response));
  }

  on<K extends keyof FeaturesEvents>(event: K, listener: FeaturesEvents[K]): () => void {
    this.events.on(event, listener);
    return () => {
      this.events.off(event, listener);
    };
  }

  /**
   * Android 的登录流水线（`UILogin.startOwnAccountLogin`）：`UpCmdAppLogin` → `UpCmdLogin`
   * → `UpCmdLateLogin` → `UpCmdIndex` → 心跳。跳过 `FriendList` 和 `PVPMatchCheck`，客户端会在它们之间
   * 发送这些请求，但没有任何逻辑依赖它们。
   */
  async loginWithXsdk(loginResult: XsdkLoginResult, options: LoginWithXsdkOptions = {}): Promise<LoginOutcome> {
    this.auth.beginPipeline();
    const { openId } = await this.auth.appLogin(loginResult, { channel: this.protocol.catalog.cloverEnv.channel });
    const login = await this.login({ ...options, openId });
    let secret: string | undefined;
    let index: GameResponse | undefined;
    let pipeline: ClientPipelineReport | undefined;
    if (options.pipeline) {
      // 完整序列：它自己完成 lateLogin 和 index
      pipeline = await this.pipeline.run(typeof options.pipeline === 'object' ? options.pipeline : {});
      secret = pipeline.secret;
      index = pipeline.index;
    } else {
      if (options.lateLogin !== false) secret = (await this.auth.lateLogin()).secret;
      if (options.index !== false) index = await this.player.index();
    }
    if (options.heartbeat ?? this.autoHeartbeat) this.heartbeat.start();
    return { openId, login, secret, index, pipeline };
  }

  /**
   * `loginWithXsdk`，但 `loginResult` 由 `CredentialProvider` 获取——扫码登录用 `@ltzj/wechat-qr`，
   * 已经持有则用 `StaticLoginResult`。
   */
  async loginWith(provider: CredentialProvider, options: LoginWithXsdkOptions = {}): Promise<CredentialLoginOutcome> {
    const loginResult = await provider.obtainLoginResult();
    const outcome = await this.loginWithXsdk(loginResult, options);
    return { ...outcome, loginResult };
  }

  /** 使用 `openId` 发送 `UpCmdLogin`，然后启动心跳。新进程就是新的前置连接：需要重新登录。 */
  async login(params: LoginParams = {}): Promise<LoginResult> {
    const login = await this.auth.login(params);
    if (this.autoHeartbeat && !this.heartbeat.isRunning) this.heartbeat.start();
    return login;
  }

  /**
   * 供已经找到保存的会话的进程使用：本进程的前置连接仍然关闭，因此用保存的 `openId` 发送
   * `UpCmdLogin` 打开它。已经打开时无需操作。
   */
  async ensureLoggedIn(): Promise<LoginResult | undefined> {
    const session = this.protocol.session;
    if (this.protocol.front.isOpen && session.isLoggedIn) return undefined;
    if (!session.openId) throw new Error('not logged in, and the session has no openId to log in with');
    return this.login({ openId: session.openId });
  }

  /**
   * 客户端的登出是调用 SDK 的 `logout()` 并重启：不会发出任何请求。这里会停止心跳并忘记
   * `uid`、`sid` 和 `openId`。
   */
  logout(): void {
    if (this.heartbeat.isRunning) this.heartbeat.stop();
    this.protocol.session.clear();
    this.log.info('logged out', { event: 'logout' });
  }

  /** 直接从 CDN 获取公告；不需要会话。 */
  fetchNotices(options: FetchNoticesOptions = {}): Promise<NoticesResult> {
    return this.notices.fetch(options);
  }

  /** 使用 ns wasm 解密响应体，例如从抓包中保存下来的响应体。 */
  decryptResponse(bytes: Uint8Array): GameResponse {
    return parseResponse(decryptText(this.ns as unknown as NsCodec, bytes));
  }

  /** 按协议层的方式为 `cmd` 加密请求体；用于检查和测试。 */
  encryptRequest(
    cmd: string | number,
    input: RequestInput = {},
  ): { json: string; plain: Uint8Array; cipher: Uint8Array } {
    const request = this.protocol.prepare('login', cmd, input);
    return { json: request.json, plain: request.plain, cipher: request.cipher };
  }

  /** 停止日志器对协议层的订阅；心跳保持不变。 */
  close(): void {
    this.offTraffic();
    this.offProtocol();
  }

  /** `NetHandleCloverImpl.checkChangeValues`：`head.properties` 的格式为 `KEY:value,KEY:value`。 */
  private readSwitches(response: GameResponse): void {
    const properties = parseProperties(response.head?.properties);
    if ('D007' in properties) {
      const raw = properties.D007 ?? '';
      const enabled = parseInt(raw, 10) === 1;
      if (enabled !== this.anticheat.enabled) {
        this.anticheat.enabled = enabled;
        this.anticheat.raw = raw;
        if (enabled) {
          this.log.warn(
            'the server switched the native anti-cheat collector on (D007:1); this library has no such data and keeps sending none',
            {
              event: 'anticheat',
              data: { enabled },
            },
          );
        } else {
          this.log.info('the server switched the native anti-cheat collector off (D007:0)', {
            event: 'anticheat',
            data: { enabled },
          });
        }
        this.events.emit('anticheat', { enabled, raw });
      }
    }
  }
}

export { describeFailure };
export type { HeartbeatEvents };
