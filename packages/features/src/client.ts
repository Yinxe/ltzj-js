// `Features`: the game functions on top of the protocol layer and the ns wasm — the login chain,
// logout, heartbeat, announcements, the main-page `UpCmdMultiRequest` batch — plus the logger that
// records what they send and receive.

import { EventEmitter } from 'node:events';
import {
  decryptText, describeFailure, parseProperties, parseResponse,
  type Fetch, type GameResponse, type NsCodec, type ProtocolClient, type RequestInput,
} from '@ltzj/protocol';
import { Auth, type CredentialProvider, type LoginResult, type LoginParams, type XsdkLoginResult } from './auth.ts';
import { Heartbeat, type HeartbeatEvents, type HeartbeatOptions, type NsRuntime } from './heartbeat.ts';
import { createLogger, logTraffic, noopLogger } from './log/index.ts';
import type { Logger } from './log/types.ts';
import { ClientPipeline, type ClientPipelineOptions, type ClientPipelineReport } from './pipeline.ts';
import { Notices, type FetchNoticesOptions, type NoticesResult } from './notice.ts';
import { MainPage, type MainPageOptions } from './main-page.ts';
import { Player } from './player.ts';
import { Telemetry, type NsTelemetry } from './telemetry.ts';

export interface FeaturesOptions {
  protocol: ProtocolClient;
  /** Used directly for `ns.n()` (the heartbeat's `someData`); `@ltzj/ns` satisfies it. */
  ns: NsRuntime & Partial<NsTelemetry>;
  /** Default: logs nothing. */
  log?: Logger;
  /** Start the heartbeat once `login()` succeeded, as the client does after `DownCmdLogin`. Default true. */
  heartbeat?: boolean;
  heartbeatOptions?: HeartbeatOptions;
  /** For the announcements' CDN request; default the global `fetch`. */
  fetch?: Fetch;
  noticesBaseUrl?: string;
  /** For `pipeline`: pacing and which optional steps to take. */
  pipeline?: ClientPipelineOptions;
  /** For `mainPage`: the packaged game tables and its logger. */
  mainPage?: Pick<MainPageOptions, 'tables'>;
}

export interface FeaturesEvents {
  /** The server switched the native anti-cheat collector through `D007` in `head.properties`. */
  anticheat: (info: { enabled: boolean; raw: string }) => void;
}

export interface LoginOutcome {
  openId: string;
  login: LoginResult;
  /** `DownCmdLateLogin`: what the WebSocket channel logs in with. */
  secret?: string;
  index?: GameResponse;
  /** Set when `loginWithXsdk` ran with `pipeline`. */
  pipeline?: ClientPipelineReport;
}

export interface CredentialLoginOutcome extends LoginOutcome {
  /** What the provider came up with. */
  loginResult: XsdkLoginResult;
}

/** Options of `loginWithXsdk()`: which pipeline steps after the handshake to run. */
export interface LoginWithXsdkOptions extends LoginParams {
  /** `UpCmdLateLogin`; default true, and skipped when `pipeline` runs (the pipeline does it). */
  lateLogin?: boolean;
  /** `UpCmdIndex`; default true, and skipped when `pipeline` runs (the pipeline does it). */
  index?: boolean;
  /** Start the heartbeat afterwards; default the `heartbeat` option of the constructor. */
  heartbeat?: boolean;
  /**
   * After the handshake, send what the client sends: `UpCmdGetClientVars` ×4, `UpCmdFriendList`,
   * `UpCmdSoloTowerInfo`, `UpCmdPVPMatchCheck`, `UpCmdLateLogin`, `UpCmdIndex`, `UpCmdGetClientData`.
   * `true` for the defaults, or options of this run. Off by default: the plain chain is shorter.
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
  /** The post-login request sequence of `UILogin.ts`, with pacing. */
  readonly pipeline: ClientPipeline;
  /** The client's main-page `UpCmdMultiRequest` batch (`main-page.ts`). */
  readonly mainPage: MainPage;
  /** State of the native collector as the server last set it. */
  readonly anticheat = { enabled: false, raw: '' };
  /** The wasm's own anti-cheat channel: `ns.ga` / `ns.fp` / `ns.gs`. */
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
   * The Android login pipeline (`UILogin.startOwnAccountLogin`): `UpCmdAppLogin` → `UpCmdLogin`
   * → `UpCmdLateLogin` → `UpCmdIndex` → heartbeat. Skips `FriendList` and `PVPMatchCheck`, which
   * the client sends in between and which nothing depends on.
   */
  async loginWithXsdk(loginResult: XsdkLoginResult, options: LoginWithXsdkOptions = {}): Promise<LoginOutcome> {
    this.auth.beginPipeline();
    const { openId } = await this.auth.appLogin(loginResult, { channel: this.protocol.catalog.cloverEnv.channel });
    const login = await this.login({ ...options, openId });
    let secret: string | undefined;
    let index: GameResponse | undefined;
    let pipeline: ClientPipelineReport | undefined;
    if (options.pipeline) {
      // the full sequence: it does the lateLogin and the index itself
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
   * `loginWithXsdk` with a `loginResult` a `CredentialProvider` obtains — `@ltzj/wechat-qr` for the
   * QR code login, `StaticLoginResult` for one already at hand.
   */
  async loginWith(provider: CredentialProvider, options: LoginWithXsdkOptions = {}): Promise<CredentialLoginOutcome> {
    const loginResult = await provider.obtainLoginResult();
    const outcome = await this.loginWithXsdk(loginResult, options);
    return { ...outcome, loginResult };
  }

  /** `UpCmdLogin` with an `openId`, then the heartbeat. A new process is a new front connection: log in again. */
  async login(params: LoginParams = {}): Promise<LoginResult> {
    const login = await this.auth.login(params);
    if (this.autoHeartbeat && !this.heartbeat.isRunning) this.heartbeat.start();
    return login;
  }

  /**
   * For a process that found a saved session: the front connection of this process is still closed,
   * so open it with `UpCmdLogin` using the saved `openId`. Nothing to do once it is open.
   */
  async ensureLoggedIn(): Promise<LoginResult | undefined> {
    const session = this.protocol.session;
    if (this.protocol.front.isOpen && session.isLoggedIn) return undefined;
    if (!session.openId) throw new Error('not logged in, and the session has no openId to log in with');
    return this.login({ openId: session.openId });
  }

  /**
   * The client's logout is the SDK's `logout()` and a restart: no request goes out. This stops the
   * heartbeat and forgets `uid`, `sid` and `openId`.
   */
  logout(): void {
    if (this.heartbeat.isRunning) this.heartbeat.stop();
    this.protocol.session.clear();
    this.log.info('logged out', { event: 'logout' });
  }

  /** The announcements, straight from the CDN; no session needed. */
  fetchNotices(options: FetchNoticesOptions = {}): Promise<NoticesResult> {
    return this.notices.fetch(options);
  }

  /** Decrypt a response body with the ns wasm, e.g. one saved from a capture. */
  decryptResponse(bytes: Uint8Array): GameResponse {
    return parseResponse(decryptText(this.ns as unknown as NsCodec, bytes));
  }

  /** Encrypt a request body for `cmd` the way the protocol layer would; for inspections and tests. */
  encryptRequest(cmd: string | number, input: RequestInput = {}): { json: string; plain: Uint8Array; cipher: Uint8Array } {
    const request = this.protocol.prepare('login', cmd, input);
    return { json: request.json, plain: request.plain, cipher: request.cipher };
  }

  /** Stops the logger's subscription to the protocol layer; the heartbeat is left as it is. */
  close(): void {
    this.offTraffic();
    this.offProtocol();
  }

  /** `NetHandleCloverImpl.checkChangeValues`: `head.properties` is `KEY:value,KEY:value`. */
  private readSwitches(response: GameResponse): void {
    const properties = parseProperties(response.head?.properties);
    if ('D007' in properties) {
      const raw = properties.D007 ?? '';
      const enabled = parseInt(raw, 10) === 1;
      if (enabled !== this.anticheat.enabled) {
        this.anticheat.enabled = enabled;
        this.anticheat.raw = raw;
        if (enabled) {
          this.log.warn('the server switched the native anti-cheat collector on (D007:1); this library has no such data and keeps sending none', {
            event: 'anticheat', data: { enabled },
          });
        } else {
          this.log.info('the server switched the native anti-cheat collector off (D007:0)', { event: 'anticheat', data: { enabled } });
        }
        this.events.emit('anticheat', { enabled, raw });
      }
    }
  }
}

export { describeFailure };
export type { HeartbeatEvents };
