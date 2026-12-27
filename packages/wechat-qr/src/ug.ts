// The UG SDK's API client as far as the QR login uses it (`ApiRequest`, `SignUtils` and `UserApi` of
// classes2.dex): form POSTs to the server that `UpCmdXsdkConfig` names, signed with the app key.

import { createHash } from 'node:crypto';
import type { XsdkLoginResult } from '@ltzj/features';
import { UgApiError, describeError } from './errors.ts';
import type { Fetch } from './types.ts';

export interface UgCredentials {
  /** `url` of `DownCmdXsdkConfig`: `UGSDKForCocos.doInitAndLogin` passes it as the SDK's server. */
  baseUrl: string;
  /** `id` of `DownCmdXsdkConfig`: `UInitParams.appID`. */
  appId: string;
  /** `key` of `DownCmdXsdkConfig`: `UInitParams.appKey`. */
  appKey: string;
}

export type UgParams = Record<string, string | number | undefined>;

/**
 * `SignUtils.sign`: the parameters by key as `k=v&` — empty ones and `sign` itself left out — then
 * `secretKey=<appKey>`; MD5 of that, in upper case.
 */
export function signUg(params: UgParams, appKey: string): string {
  const text = Object.keys(params)
    .filter((key) => key !== 'sign' && params[key] !== undefined && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}&`)
    .join('');
  return createHash('md5').update(`${text}secretKey=${appKey}`, 'utf8').digest('hex').toUpperCase();
}

/** What `UGSDK.onUGLoginSuccess` receives: `UUser.buildFromJSON` followed by `UGSDKForCocos.loginResult2Json`. */
export function loginResultFrom(data: Record<string, unknown>): XsdkLoginResult & { age?: number } {
  // `getString` throws on a missing `uid` or `name`; `optInt` and `optString` fall back to 0 and ""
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
  /** Default the global `fetch`. */
  fetch?: Fetch;
  /** `HttpPost.execute`: connect and read timeout. Default 10 s. */
  timeoutMs?: number;
  /** For tests; default `Date.now`. */
  now?: () => number;
}

/** `HTTP.TIMEOUT_MILLIS` */
export const UG_TIMEOUT_MS = 10_000;

/** `ApiRequest.execute`: `code` 0 is success, 2 an invalid token, anything else a failure. */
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

  /** Adds `appID`, `timestamp` and `sign`, POSTs the form and resolves with `data` once `code` is 0. */
  async request(path: string, params: UgParams = {}): Promise<Record<string, unknown>> {
    const form: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      // `ApiRequest.Builder.addParam` drops empty values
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
        path, code: answer.code,
      });
    }
    const { data } = answer;
    return data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  }

  /** `UserApi.wxLoginTicket`: `data.ticket`, the `sdk_ticket` the QR code is signed with; "" without one. */
  async wxLoginTicket(): Promise<string> {
    const data = await this.request('/user/wxLoginTicket');
    return typeof data.ticket === 'string' ? data.ticket : '';
  }

  /** `UserApi.wxLogin`: the WeChat OAuth `code` for the SDK's `loginResult` (`UUser`, login type 4). */
  async wxLogin(input: { deviceId: string; code: string; channelId: number }): Promise<XsdkLoginResult & { age?: number }> {
    const data = await this.request('/user/wxLogin', {
      deviceID: input.deviceId,
      code: input.code,
      channelID: input.channelId,
    });
    return loginResultFrom(data);
  }

  /**
   * `UserApi.autoLogin`: what `AutoLoginDialog` calls on every launch — the saved `uid`/`token`
   * plus this account's `deviceID` are exchanged for a fresh `loginResult` (with a fresh token).
   * `loginType` is the UG login type of the account (4 for WeChat QR).
   */
  async autoLogin(input: { loginType: number; uid: string; token: string; deviceId: string }): Promise<XsdkLoginResult & { age?: number }> {
    const data = await this.request('/user/autoLogin', {
      uid: input.uid,
      token: input.token,
      deviceID: input.deviceId,
    });
    return loginResultFrom(data);
  }
}
