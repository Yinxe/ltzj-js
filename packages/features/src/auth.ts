// Android 构建版的登录链（`UILogin.ts`）：哪些请求走哪条连接，以及它们的先后顺序。
// 凭据以 `loginResult` 的形式来自 UG SDK；获取凭据不是本模块的职责，
// 见 `CredentialProvider`。

import { describeFailure, type GameResponse, type ProtocolClient, type RequestInput } from '@ltzj/protocol';
import type { Logger } from './log/types.ts';

/** 原生 SDK 通过 `UGSDK.onUGLoginSuccess(JSON.parse(o))` 传给 `XsdkLoginResult` 的内容。 */
export interface XsdkLoginResult {
  uid: string;
  /** `loginId` */
  name: string;
  loginName: string;
  /** `XSDKLoginType`：1 用户名，2 手机，3 静默，4 微信，5 Apple，6 TapTap，7 抖音，8 抖音 App */
  accountType: string | number;
  token: string;
  newAccount: string | boolean;
  wxOpenID?: string;
}

/** XSDKEnums.ts 的 `XSDKChannel`：`UILogin.doAppLogin` 会发送 `ANDROID`，在 HarmonyOS 上发送 `HARMONY`，否则发送 `IOS`。 */
export const XSDK_CHANNEL = { NONE: 0, ANDROID: 1, IOS: 2, HARMONY: 3 } as const;
export type XsdkChannel = (typeof XSDK_CHANNEL)[keyof typeof XSDK_CHANNEL];

export interface AppLoginOptions {
  xsdkChannel?: XsdkChannel;
  /** 登录面板的用户名输入框，在发布版本中强制为 `""`。 */
  username?: string;
  /** 默认取 `cloverEnv.channel`，即 `android-official`。 */
  channel?: string;
}

/** `UILogin.doAppLogin` 在 `AppLoginRequestData` 上设置的字段。 */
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
  /** 1：登录达到上限，客户端会显示 `PopupLoginLimit` 并保持连接关闭。 */
  limit?: number;
  miniGameOpenId?: string;
  unionId?: string;
  playerReturnBaseData?: unknown;
  deletionTime?: number;
}

export interface LoginParams {
  /** 默认值：本次会话中最后一次 `appLogin()` 得到的 `openId`。 */
  openId?: string;
  /** `PlayerData.getFlowType()`；除非显式给出，否则不传，与首次登录前的行为一致。 */
  flowType?: number;
  /** 默认取 `cloverEnv.channel`。 */
  paymentType?: string;
  /** 默认取 `head.os`，即 `Android`。 */
  paymentChannel?: string;
}

/** `DownCmdLogin` 返回了 `limit: 1`。 */
export class LoginLimitError extends Error {
  readonly response: GameResponse;

  constructor(response: GameResponse) {
    super('登录达到上限');
    this.name = 'LoginLimitError';
    this.response = response;
  }
}

/** `loginResult` 的来源；`Features.loginWith` 接收一个该对象。UG SDK 的微信扫码登录是 `@ltzj/wechat-qr`。 */
export interface CredentialProvider {
  readonly kind: string;
  obtainLoginResult(): Promise<XsdkLoginResult>;
}

/** 调用方已经持有的 `loginResult`。 */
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

  /** `UILogin.createNewPipeline` 起始处的 `TimeTool.reset()`：登录流水线从本地时间开始计时。 */
  beginPipeline(): void {
    this.protocol.clock.reset();
  }

  /** `UpCmdXsdkConfig`，走登录连接：获取 UG SDK 的 `{ url, id, key }`。不需要账号。 */
  xsdkConfig(): Promise<GameResponse<{ url: string; id: string; key: string }>> {
    return this.step('UpCmdXsdkConfig', () => this.protocol.login.send('UpCmdXsdkConfig')) as Promise<
      GameResponse<{ url: string; id: string; key: string }>
    >;
  }

  /** `UpCmdMaintainInfo`，走登录连接：维护公告，在登录流水线之前检查。 */
  maintainInfo(): Promise<GameResponse> {
    return this.step('UpCmdMaintainInfo', () => this.protocol.login.send('UpCmdMaintainInfo'));
  }

  /** `UpCmdAppLogin`，走登录连接：用 SDK 的 `loginResult` 换取游戏的 `openId`。 */
  async appLogin(
    loginResult: XsdkLoginResult,
    options: AppLoginOptions = {},
  ): Promise<{ openId: string; response: GameResponse }> {
    const input = appLoginInput(loginResult, { channel: this.protocol.catalog.cloverEnv.channel, ...options });
    const response = await this.step('UpCmdAppLogin', () => this.protocol.login.send('UpCmdAppLogin', input));
    const openId = response.openId;
    if (typeof openId !== 'string' || openId === '') throw new Error('DownCmdAppLogin has no openId');
    this.protocol.session.data.openId = openId;
    return { openId, response };
  }

  /**
   * `UpCmdLogin`：打开前置连接（`cmdSequence` 0）的握手。成功后 `uid` 和 `sid` 会写入会话，
   * 并出现在之后每个请求的 head 中。
   */
  async login(params: LoginParams = {}): Promise<LoginResult> {
    const openId = params.openId ?? this.protocol.session.openId;
    if (!openId) throw new Error('login needs an openId: appLogin() first, or pass { openId }');
    const response = (await this.step('UpCmdLogin', () =>
      this.protocol.front.open('UpCmdLogin', {
        openId,
        flowType: params.flowType,
        paymentType: params.paymentType ?? this.protocol.catalog.cloverEnv.channel,
        paymentChannel: params.paymentChannel ?? this.protocol.os,
      }),
    )) as LoginResult;
    if (response.limit === 1) throw new LoginLimitError(response);
    this.protocol.session.setLogin({
      uid: response.uid,
      sid: response.sid,
      openId,
      serverId: response.serverId,
      flowType: response.flowType,
      registered: response.registered,
    });
    return response;
  }

  /** `UpCmdLateLogin`，走登录连接：WebSocket 通道登录所使用的 `secret`。 */
  async lateLogin(): Promise<{ secret?: string; response: GameResponse }> {
    const response = await this.step('UpCmdLateLogin', () => this.protocol.login.send('UpCmdLateLogin'));
    return { secret: typeof response.secret === 'string' ? response.secret : undefined, response };
  }

  private async step<T>(name: string, run: () => Promise<T>): Promise<T> {
    const startedAt = this.protocol.clock.localNow();
    this.log.debug(`${name} →`);
    try {
      const value = await run();
      this.log.info(`${name} ok`, {
        event: 'login.step',
        data: { step: name },
        durationMs: this.protocol.clock.localNow() - startedAt,
      });
      return value;
    } catch (err) {
      this.log.error(`${name} failed: ${describeFailure(err)}`, {
        event: 'login.step',
        data: { step: name },
        durationMs: this.protocol.clock.localNow() - startedAt,
      });
      throw err;
    }
  }
}
