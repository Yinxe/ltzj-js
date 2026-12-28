// 扫码登录所用的 UG SDK API 客户端（classes2.dex 中的 `ApiRequest`、`SignUtils` 和 `UserApi`）：
// 向 `UpCmdXsdkConfig` 指定的服务器发送表单 POST 请求，并用 app key 签名。

import { createHash } from 'node:crypto';
import type { XsdkLoginResult } from '@ltzj/features';
import { UgApiError, describeError } from './errors.ts';
import type { Fetch } from './types.ts';

export interface UgCredentials {
  /** `DownCmdXsdkConfig` 的 `url`：`UGSDKForCocos.doInitAndLogin` 将其作为 SDK 的服务器传入。 */
  baseUrl: string;
  /** `DownCmdXsdkConfig` 的 `id`：`UInitParams.appID`。 */
  appId: string;
  /** `DownCmdXsdkConfig` 的 `key`：`UInitParams.appKey`。 */
  appKey: string;
}

export type UgParams = Record<string, string | number | undefined>;

/**
 * `SignUtils.sign`：参数按 key 排列成 `k=v&`——空值和 `sign` 本身被排除——然后加上
 * `secretKey=<appKey>`；对其取 MD5，转为大写。
 */
export function signUg(params: UgParams, appKey: string): string {
  const text = Object.keys(params)
    .filter((key) => key !== 'sign' && params[key] !== undefined && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}&`)
    .join('');
  return createHash('md5').update(`${text}secretKey=${appKey}`, 'utf8').digest('hex').toUpperCase();
}

/** `UGSDK.onUGLoginSuccess` 接收的内容：先 `UUser.buildFromJSON`，再 `UGSDKForCocos.loginResult2Json`。 */
export function loginResultFrom(data: Record<string, unknown>): XsdkLoginResult & { age?: number } {
  // `getString` 在缺少 `uid` 或 `name` 时抛出异常；`optInt` 和 `optString` 回退到 0 和 ""
  if (typeof data.uid !== 'string' || typeof data.name !== 'string') {
    throw new UgApiError('parse', '/user/wxLogin: the user has no uid or name', { path: '/user/wxLogin' });
  }
  const optInt = (key: string): number => {
    const value = data[key];
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return Math.trunc(parsed);
    }
    return 0;
  };
  const optString = (key: string): string => (typeof data[key] === 'string' ? (data[key] as string) : '');
  return {
    uid: data.uid,
    name: data.name,
    loginName: optString('loginName'),
    token: optString('token'),
    newAccount: optInt('newAccount') === 1 ? '1' : '0',
    accountType: optInt('accountType'),
    wxOpenID: typeof data.wxOpenID === 'string' ? data.wxOpenID : undefined,
    age: optInt('age'),
  };
}

export interface UgClientOptions {
  /** 默认为全局 `fetch`。 */
  fetch?: Fetch;
  /** `HttpPost.execute`：连接和读取超时。默认 10 秒。 */
  timeoutMs?: number;
  /** 用于测试；默认 `Date.now`。 */
  now?: () => number;
}

/** `HTTP.TIMEOUT_MILLIS` */
export const UG_TIMEOUT_MS = 10_000;

/** `ApiRequest.execute`：`code` 0 表示成功，2 表示 token 无效，其他均为失败。 */
export interface UgAnswer {
  code: number;
  msg?: string;
  data?: unknown;
}

export class UgClient {
  private readonly credentials: UgCredentials;
  private readonly fetch: Fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;

  constructor(credentials: UgCredentials, options: UgClientOptions = {}) {
    this.credentials = credentials;
    this.fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? UG_TIMEOUT_MS;
    this.now = options.now ?? (() => Date.now());
  }

  /** 添加 `appID`、`timestamp` 和 `sign`，POST 表单，并在 `code` 为 0 时以 `data` 解析。 */
  async request(path: string, params: UgParams = {}): Promise<Record<string, unknown>> {
    const form: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      // `ApiRequest.Builder.addParam` 会丢弃空值
      if (value !== undefined && value !== '') form[key] = String(value);
    }
    form.appID = this.credentials.appId;
    form.timestamp = String(Math.floor(this.now() / 1000));
    form.sign = signUg(form, this.credentials.appKey);

    let response: Response;
    try {
      response = await this.fetch(`${this.credentials.baseUrl.replace(/\/+$/, '')}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new UgApiError('network', `${path}: no answer (${describeError(err)})`, { path, cause: err });
    }
    if (response.status !== 200) {
      throw new UgApiError('http', `${path}: HTTP ${response.status}`, { path, code: response.status });
    }
    const text = await response.text();
    let answer: UgAnswer;
    try {
      answer = JSON.parse(text) as UgAnswer;
    } catch (err) {
      throw new UgApiError('parse', `${path}: the answer is not JSON`, { path, cause: err });
    }
    if (answer === null || typeof answer !== 'object' || typeof answer.code !== 'number') {
      throw new UgApiError('parse', `${path}: the answer has no code (${text.slice(0, 80)})`, { path });
    }
    if (answer.code !== 0) {
      throw new UgApiError('failed', `${path}: code ${answer.code}${answer.msg ? `: ${answer.msg}` : ''}`, {
        path,
        code: answer.code,
      });
    }
    const { data } = answer;
    return data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  }

  /** `UserApi.wxLoginTicket`：`data.ticket`，用于签名二维码的 `sdk_ticket`；没有则为 ""。 */
  async wxLoginTicket(): Promise<string> {
    const data = await this.request('/user/wxLoginTicket');
    return typeof data.ticket === 'string' ? data.ticket : '';
  }

  /** `UserApi.wxLogin`：以微信 OAuth `code` 换取 SDK 的 `loginResult`（`UUser`，登录类型 4）。 */
  async wxLogin(input: {
    deviceId: string;
    code: string;
    channelId: number;
  }): Promise<XsdkLoginResult & { age?: number }> {
    const data = await this.request('/user/wxLogin', {
      deviceID: input.deviceId,
      code: input.code,
      channelID: input.channelId,
    });
    return loginResultFrom(data);
  }

  /**
   * `UserApi.autoLogin`：每次启动时 `AutoLoginDialog` 调用的接口——用保存的 `uid`/`token`
   * 加上该账号的 `deviceID` 换取新的 `loginResult`（带新的 token）。
   * `loginType` 是该账号的 UG 登录类型（微信扫码为 4）。
   */
  async autoLogin(input: {
    loginType: number;
    uid: string;
    token: string;
    deviceId: string;
  }): Promise<XsdkLoginResult & { age?: number }> {
    const data = await this.request('/user/autoLogin', {
      uid: input.uid,
      token: input.token,
      deviceID: input.deviceId,
    });
    return loginResultFrom(data);
  }
}
