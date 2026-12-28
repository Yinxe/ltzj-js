// 微信 OpenSDK 的二维码 OAuth（`com.tencent.mm.opensdk.diffdev`，classes4.dex），
// `WXLoginPlugin.requireQRCode` 的驱动方式：一次 GET 获取二维码，然后长轮询
// 直到手机确认。

import { createHash, randomInt } from 'node:crypto';
import { QrLoginError, describeError } from './errors.ts';
import type { Fetch } from './types.ts';

/** `OpenSdkGetQRCodeTask` */
export const WECHAT_QRCONNECT_URL = 'https://open.weixin.qq.com/connect/sdk/qrconnect';
/** `OpenSdkNoopingTask` */
export const WECHAT_QR_POLL_URL = 'https://long.open.weixin.qq.com/connect/l/qrconnect';
/** `WXLoginPlugin.requireQRCode` */
export const WECHAT_QR_SCOPE = 'snsapi_userinfo';
/** `NetUtil.httpGet`：两次 GET 的连接和读取超时。服务器会让轮询保持打开，因此超时较长。 */
export const WECHAT_TIMEOUT_MS = 60_000;

const NONCE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** `UUIDStatusCode` */
export const WX_QR_STATUS = {
  EXPIRED: 402,
  CANCELLED: 403,
  SCANNED: 404,
  CONFIRMED: 405,
  ERROR: 500,
  KEEP_CONNECT: 408,
} as const;

/** `WechatAuth_Err_Auth_Stopped`，`IDiffDevOAuth.stopAuth` 以此结束正在运行的认证。 */
export function stoppedError(cause?: unknown, message = 'the QR login was stopped'): QrLoginError {
  return new QrLoginError('stopped', message, { cause });
}

/** `EncryptUtils.generateRandomString(8)`：`A–Z a–z 0–9` 中的八个字符。 */
export function randomNonce(random: (maxExclusive: number) => number = randomInt): string {
  let nonce = '';
  for (let i = 0; i < 8; i++) nonce += NONCE_ALPHABET[random(NONCE_ALPHABET.length)] ?? 'A';
  return nonce;
}

/** `EncryptUtils.sha1`，作用于 `WXLoginPlugin.requireQRCode` 签名的字符串；小写十六进制。 */
export function qrSignature(appId: string, nonce: string, ticket: string, timestamp: string): string {
  return createHash('sha1')
    .update(`appid=${appId}&noncestr=${nonce}&sdk_ticket=${ticket}&timestamp=${timestamp}`, 'utf8')
    .digest('hex');
}

/** `OpenSdkGetQRCodeTask`：五个值按 `String.format` 的原样放入查询串，不做编码。 */
export function qrConnectUrl(input: {
  appId: string;
  nonce: string;
  timestamp: string;
  scope?: string;
  signature: string;
}): string {
  const scope = input.scope ?? WECHAT_QR_SCOPE;
  return (
    `${WECHAT_QRCONNECT_URL}?appid=${input.appId}&noncestr=${input.nonce}&timestamp=${input.timestamp}` +
    `&scope=${scope}&signature=${input.signature}`
  );
}

/** `OpenSdkNoopingTask`：`last` 是上一次轮询的 `wx_errcode`；首次轮询不带它。 */
export function pollUrl(uuid: string, last?: number): string {
  const tail = last === undefined || last === 0 ? '' : `&last=${last}`;
  return `${WECHAT_QR_POLL_URL}?f=json&uuid=${encodeURIComponent(uuid)}${tail}`;
}

function parseJson(bytes: Uint8Array, stage: 'qrcode' | 'poll'): Record<string, unknown> {
  let answer: unknown;
  try {
    answer = JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    throw new QrLoginError(`${stage}-failed`, `WeChat's ${stage} answer is not JSON (${bytes.length} bytes)`, {
      cause: err,
    });
  }
  if (answer === null || typeof answer !== 'object' || Array.isArray(answer)) {
    throw new QrLoginError(`${stage}-failed`, `WeChat's ${stage} answer is not an object`);
  }
  return answer as Record<string, unknown>;
}

export interface QrCodeAnswer {
  uuid: string;
  /** `appname`: 雷霆战机集结 */
  appName: string;
  /** `qrcode.qrcodebase64`，已解码。如今是 JPEG；`WXQRCodeFragment` 原样交给 `BitmapFactory`。 */
  image: Uint8Array;
}

/** 一次轮询：`wx_errcode`，以及为 405 时的 `wx_code`。 */
export interface QrPoll {
  status: number;
  code?: string;
}

export interface WeChatQrClientOptions {
  /** 默认为全局 `fetch`。 */
  fetch?: Fetch;
  /** 默认 `WECHAT_TIMEOUT_MS`。 */
  timeoutMs?: number;
}

export class WeChatQrClient {
  private readonly fetch: Fetch;
  private readonly timeoutMs: number;

  constructor(options: WeChatQrClientOptions = {}) {
    this.fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? WECHAT_TIMEOUT_MS;
  }

  /** `OpenSdkGetQRCodeTask.doInBackground` 和 `GetQRCodeResult`。 */
  async fetchQrcode(
    input: { appId: string; nonce: string; timestamp: string; ticket: string },
    signal?: AbortSignal,
  ): Promise<QrCodeAnswer> {
    const signature = qrSignature(input.appId, input.nonce, input.ticket, input.timestamp);
    const bytes = await this.get(qrConnectUrl({ ...input, signature }), 'qrcode', signal);
    const answer = parseJson(bytes, 'qrcode');
    // `getInt("errcode")`：任何非 0 值都是 `WechatAuth_Err_NormalErr`，并带上微信的 `errmsg`
    const errcode = answer.errcode;
    if (typeof errcode !== 'number') throw new QrLoginError('qrcode-failed', "WeChat's QR answer has no errcode");
    if (errcode !== 0) {
      const errmsg = typeof answer.errmsg === 'string' ? ` ${answer.errmsg}` : '';
      throw new QrLoginError('qrcode-failed', `WeChat did not hand out a QR code: errcode ${errcode}${errmsg}`, {
        status: errcode,
      });
    }
    const qrcode = answer.qrcode;
    const base64 =
      qrcode !== null && typeof qrcode === 'object' ? (qrcode as Record<string, unknown>).qrcodebase64 : undefined;
    const image = typeof base64 === 'string' ? new Uint8Array(Buffer.from(base64, 'base64')) : new Uint8Array(0);
    if (image.length === 0) throw new QrLoginError('qrcode-failed', "WeChat's QR answer has no qrcodebase64 image");
    if (typeof answer.uuid !== 'string' || typeof answer.appname !== 'string') {
      throw new QrLoginError('qrcode-failed', "WeChat's QR answer has no uuid or appname");
    }
    return { uuid: answer.uuid, appName: answer.appname, image };
  }

  /** `OpenSdkNoopingTask` 的一轮：一次长轮询，带着下一个 `wx_errcode` 返回。 */
  async poll(uuid: string, last?: number, signal?: AbortSignal): Promise<QrPoll> {
    const bytes = await this.get(pollUrl(uuid, last), 'poll', signal);
    const answer = parseJson(bytes, 'poll');
    const status = answer.wx_errcode;
    if (typeof status !== 'number') throw new QrLoginError('poll-failed', "WeChat's poll answer has no wx_errcode");
    switch (status) {
      case WX_QR_STATUS.KEEP_CONNECT:
      case WX_QR_STATUS.SCANNED:
        return { status };
      case WX_QR_STATUS.CONFIRMED: {
        const code = typeof answer.wx_code === 'string' ? answer.wx_code : '';
        if (code === '')
          throw new QrLoginError('poll-failed', 'WeChat confirmed the login with an empty wx_code', { status });
        return { status, code };
      }
      case WX_QR_STATUS.EXPIRED:
        throw new QrLoginError('expired', 'the QR code expired before it was confirmed', { status });
      case WX_QR_STATUS.CANCELLED:
        throw new QrLoginError('cancelled', 'the login was refused on the phone', { status });
      default:
        throw new QrLoginError('poll-failed', `WeChat's poll answered wx_errcode ${status}`, { status });
    }
  }

  /** `NetUtil.httpGet`：任何失败或状态码从 300 起都返回空，这两个任务都会把它当作网络错误。 */
  private async get(url: string, stage: 'qrcode' | 'poll', signal?: AbortSignal): Promise<Uint8Array> {
    let response: Response;
    try {
      response = await this.fetch(url, {
        method: 'GET',
        signal: AbortSignal.any([AbortSignal.timeout(this.timeoutMs), ...(signal ? [signal] : [])]),
      });
    } catch (err) {
      if (signal?.aborted) throw stoppedError(err);
      throw new QrLoginError(`${stage}-network`, `the ${stage} request to WeChat failed (${describeError(err)})`, {
        cause: err,
      });
    }
    if (response.status >= 300) {
      throw new QrLoginError(`${stage}-network`, `the ${stage} request to WeChat answered HTTP ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }
}
