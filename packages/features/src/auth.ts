// The login chain of the Android build (`UILogin.ts`): what goes over which connection and in what
// order. The credentials come from the UG SDK as `loginResult`; obtaining them is not this module's
// business, see `CredentialProvider`.

import { describeFailure, type GameResponse, type ProtocolClient, type RequestInput } from '@ltzj/protocol';
import type { Logger } from './log/types.ts';

/** What `UGSDK.onUGLoginSuccess(JSON.parse(o))` receives from the native SDK. */
export interface XsdkLoginResult {
  uid: string;
  /** `loginId` */
  name: string;
  loginName: string;
  /** `XSDKLoginType`: 1 username, 2 phone, 3 silent, 4 WeChat, 5 Apple, 6 TapTap, 7 DouYin, 8 DouYin app */
  accountType: string | number;
  token: string;
  newAccount: string | boolean;
  wxOpenID?: string;
}

/** `XSDKChannel` of XSDKEnums.ts: `UILogin.doAppLogin` sends `ANDROID`, `HARMONY` on HarmonyOS, else `IOS`. */
export const XSDK_CHANNEL = { NONE: 0, ANDROID: 1, IOS: 2, HARMONY: 3 } as const;
export type XsdkChannel = (typeof XSDK_CHANNEL)[keyof typeof XSDK_CHANNEL];

export interface AppLoginOptions {
  xsdkChannel?: XsdkChannel;
  /** The login panel's user name box, forced to `""` in release builds. */
  username?: string;
  /** Default `cloverEnv.channel`, `android-official`. */
  channel?: string;
}

/** What `UILogin.doAppLogin` sets on `AppLoginRequestData`. */
export function appLoginInput(loginResult: XsdkLoginResult, options: AppLoginOptions = {}): RequestInput {
  return {
    xsdkChannel: options.xsdkChannel ?? XSDK_CHANNEL.ANDROID,
    xsdkUid: loginResult.uid,
    loginId: loginResult.name,
    loginName: loginResult.loginName,
    loginType: parseInt(String(loginResult.accountType), 10),
    token: loginResult.token,
    newAccount: String(loginResult.newAccount) === '1',
    wxOpenID: loginResult.wxOpenID,
    username: options.username ?? '',
    channel: options.channel,
  };
}

export interface LoginResult extends GameResponse {
  uid: string;
  sid: string;
  serverId?: number;
  flowType?: number;
  registered?: boolean;
  /** 1: 登录达到上限, the client shows `PopupLoginLimit` and keeps the connection closed. */
  limit?: number;
  miniGameOpenId?: string;
  unionId?: string;
  playerReturnBaseData?: unknown;
  deletionTime?: number;
}

export interface LoginParams {
  /** Default: the `openId` of the last `appLogin()` in this session. */
  openId?: string;
  /** `PlayerData.getFlowType()`; left out unless given, as before the first login. */
  flowType?: number;
  /** Default `cloverEnv.channel`. */
  paymentType?: string;
  /** Default `head.os`, `Android`. */
  paymentChannel?: string;
}

/** `DownCmdLogin` came back with `limit: 1`. */
export class LoginLimitError extends Error {
  readonly response: GameResponse;

  constructor(response: GameResponse) {
    super('登录达到上限');
    this.name = 'LoginLimitError';
    this.response = response;
  }
}

/** Where `loginResult` comes from; `Features.loginWith` takes one. The UG SDK's WeChat QR login is `@ltzj/wechat-qr`. */
export interface CredentialProvider {
  readonly kind: string;
  obtainLoginResult(): Promise<XsdkLoginResult>;
}

/** A `loginResult` the caller already has. */
export class StaticLoginResult implements CredentialProvider {
  readonly kind = 'static';
  readonly loginResult: XsdkLoginResult;

  constructor(loginResult: XsdkLoginResult) {
    this.loginResult = loginResult;
  }

  obtainLoginResult(): Promise<XsdkLoginResult> {
    return Promise.resolve(this.loginResult);
  }
}

export class Auth {
  readonly protocol: ProtocolClient;
  readonly log: Logger;

  constructor(protocol: ProtocolClient, logger: Logger) {
    this.protocol = protocol;
    this.log = logger.child('auth');
  }

  /** `TimeTool.reset()` where `UILogin.createNewPipeline` starts: a login pipeline begins on local time. */
  beginPipeline(): void {
    this.protocol.clock.reset();
  }

  /** `UpCmdXsdkConfig`, login connection: `{ url, id, key }` of the UG SDK. Needs no account. */
  xsdkConfig(): Promise<GameResponse<{ url: string; id: string; key: string }>> {
    return this.step('UpCmdXsdkConfig', () => this.protocol.login.send('UpCmdXsdkConfig')) as Promise<GameResponse<{ url: string; id: string; key: string }>>;
  }

  /** `UpCmdMaintainInfo`, login connection: maintenance notice, checked before the login pipeline. */
  maintainInfo(): Promise<GameResponse> {
    return this.step('UpCmdMaintainInfo', () => this.protocol.login.send('UpCmdMaintainInfo'));
  }

  /** `UpCmdAppLogin`, login connection: exchanges the SDK's `loginResult` for the game's `openId`. */
  async appLogin(loginResult: XsdkLoginResult, options: AppLoginOptions = {}): Promise<{ openId: string; response: GameResponse }> {
    const input = appLoginInput(loginResult, { channel: this.protocol.catalog.cloverEnv.channel, ...options });
    const response = await this.step('UpCmdAppLogin', () => this.protocol.login.send('UpCmdAppLogin', input));
    const openId = response.openId;
    if (typeof openId !== 'string' || openId === '') throw new Error('DownCmdAppLogin has no openId');
    this.protocol.session.data.openId = openId;
    return { openId, response };
  }

  /**
   * `UpCmdLogin`: the handshake that opens the front connection (`cmdSequence` 0). On success
   * `uid` and `sid` go into the session and every later request head.
   */
  async login(params: LoginParams = {}): Promise<LoginResult> {
    const openId = params.openId ?? this.protocol.session.openId;
    if (!openId) throw new Error('login needs an openId: appLogin() first, or pass { openId }');
    const response = await this.step('UpCmdLogin', () => this.protocol.front.open('UpCmdLogin', {
      openId,
      flowType: params.flowType,
      paymentType: params.paymentType ?? this.protocol.catalog.cloverEnv.channel,
      paymentChannel: params.paymentChannel ?? this.protocol.os,
    })) as LoginResult;
    if (response.limit === 1) throw new LoginLimitError(response);
    this.protocol.session.setLogin({
      uid: response.uid, sid: response.sid, openId, serverId: response.serverId, flowType: response.flowType, registered: response.registered,
    });
    return response;
  }

  /** `UpCmdLateLogin`, login connection: the `secret` the WebSocket channel logs in with. */
  async lateLogin(): Promise<{ secret?: string; response: GameResponse }> {
    const response = await this.step('UpCmdLateLogin', () => this.protocol.login.send('UpCmdLateLogin'));
    return { secret: typeof response.secret === 'string' ? response.secret : undefined, response };
  }

  private async step<T>(name: string, run: () => Promise<T>): Promise<T> {
    const startedAt = this.protocol.clock.localNow();
    this.log.debug(`${name} →`);
    try {
      const value = await run();
      this.log.info(`${name} ok`, { event: 'login.step', data: { step: name }, durationMs: this.protocol.clock.localNow() - startedAt });
      return value;
    } catch (err) {
      this.log.error(`${name} failed: ${describeFailure(err)}`, {
        event: 'login.step', data: { step: name }, durationMs: this.protocol.clock.localNow() - startedAt,
      });
      throw err;
    }
  }
}
