// The QR-code OAuth of the WeChat OpenSDK (`com.tencent.mm.opensdk.diffdev`, classes4.dex), the way
// `WXLoginPlugin.requireQRCode` drives it: one GET for the QR code, then long-polls until the phone
// confirms.

import { createHash, randomInt } from 'node:crypto';
import { QrLoginError, describeError } from './errors.ts';
import type { Fetch } from './types.ts';

/** `OpenSdkGetQRCodeTask` */
export const WECHAT_QRCONNECT_URL = 'https://open.weixin.qq.com/connect/sdk/qrconnect';
/** `OpenSdkNoopingTask` */
export const WECHAT_QR_POLL_URL = 'https://long.open.weixin.qq.com/connect/l/qrconnect';
/** `WXLoginPlugin.requireQRCode` */
export const WECHAT_QR_SCOPE = 'snsapi_userinfo';
/** `NetUtil.httpGet`: connect and read timeout of both GETs. The server holds a poll open, so it is long. */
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

/** `WechatAuth_Err_Auth_Stopped`, as `IDiffDevOAuth.stopAuth` ends a running authentication. */
export function stoppedError(cause?: unknown, message = 'the QR login was stopped'): QrLoginError {
  return new QrLoginError('stopped', message, { cause });
}

/** `EncryptUtils.generateRandomString(8)`: eight characters of `A–Z a–z 0–9`. */
export function randomNonce(random: (maxExclusive: number) => number = randomInt): string {
  let nonce = '';
  for (let i = 0; i < 8; i++) nonce += NONCE_ALPHABET[random(NONCE_ALPHABET.length)] ?? 'A';
  return nonce;
}

/** `EncryptUtils.sha1` of the string `WXLoginPlugin.requireQRCode` signs; lower-case hex. */
export function qrSignature(appId: string, nonce: string, ticket: string, timestamp: string): string {
  return createHash('sha1')
    .update(`appid=${appId}&noncestr=${nonce}&sdk_ticket=${ticket}&timestamp=${timestamp}`, 'utf8')
    .digest('hex');
}

/** `OpenSdkGetQRCodeTask`: the five values go into the query as `String.format` wrote them, unencoded. */
export function qrConnectUrl(input: {
  appId: string;
  nonce: string;
  timestamp: string;
  scope?: string;
  signature: string;
}): string {
  const scope = input.scope ?? WECHAT_QR_SCOPE;
  return `${WECHAT_QRCONNECT_URL}?appid=${input.appId}&noncestr=${input.nonce}&timestamp=${input.timestamp}`
    + `&scope=${scope}&signature=${input.signature}`;
}

/** `OpenSdkNoopingTask`: `last` is the `wx_errcode` of the poll before; the first poll leaves it out. */
export function pollUrl(uuid: string, last?: number): string {
  const tail = last === undefined || last === 0 ? '' : `&last=${last}`;
  return `${WECHAT_QR_POLL_URL}?f=json&uuid=${encodeURIComponent(uuid)}${tail}`;
}

function parseJson(bytes: Uint8Array, stage: 'qrcode' | 'poll'): Record<string, unknown> {
  let answer: unknown;
  try {
    answer = JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    throw new QrLoginError(`${stage}-failed`, `WeChat's ${stage} answer is not JSON (${bytes.length} bytes)`, { cause: err });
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
  /** `qrcode.qrcodebase64`, decoded. A JPEG today; `WXQRCodeFragment` hands it to `BitmapFactory` as it is. */
  image: Uint8Array;
}

/** One poll: the `wx_errcode`, and `wx_code` once it is 405. */
export interface QrPoll {
  status: number;
  code?: string;
}

export interface WeChatQrClientOptions {
  /** Default the global `fetch`. */
  fetch?: Fetch;
  /** Default `WECHAT_TIMEOUT_MS`. */
  timeoutMs?: number;
}

export class WeChatQrClient {
  private readonly fetch: Fetch;
  private readonly timeoutMs: number;

  constructor(options: WeChatQrClientOptions = {}) {
    this.fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? WECHAT_TIMEOUT_MS;
  }

  /** `OpenSdkGetQRCodeTask.doInBackground` and `GetQRCodeResult`. */
  async fetchQrcode(
    input: { appId: string; nonce: string; timestamp: string; ticket: string },
    signal?: AbortSignal,
  ): Promise<QrCodeAnswer> {
    const signature = qrSignature(input.appId, input.nonce, input.ticket, input.timestamp);
    const bytes = await this.get(qrConnectUrl({ ...input, signature }), 'qrcode', signal);
    const answer = parseJson(bytes, 'qrcode');
    // `getInt("errcode")`: anything but 0 is `WechatAuth_Err_NormalErr`, with WeChat's `errmsg`
    const errcode = answer.errcode;
    if (typeof errcode !== 'number') throw new QrLoginError('qrcode-failed', "WeChat's QR answer has no errcode");
    if (errcode !== 0) {
      const errmsg = typeof answer.errmsg === 'string' ? ` ${answer.errmsg}` : '';
      throw new QrLoginError('qrcode-failed', `WeChat did not hand out a QR code: errcode ${errcode}${errmsg}`, { status: errcode });
    }
    const qrcode = answer.qrcode;
    const base64 = qrcode !== null && typeof qrcode === 'object' ? (qrcode as Record<string, unknown>).qrcodebase64 : undefined;
    const image = typeof base64 === 'string' ? new Uint8Array(Buffer.from(base64, 'base64')) : new Uint8Array(0);
    if (image.length === 0) throw new QrLoginError('qrcode-failed', "WeChat's QR answer has no qrcodebase64 image");
    if (typeof answer.uuid !== 'string' || typeof answer.appname !== 'string') {
      throw new QrLoginError('qrcode-failed', "WeChat's QR answer has no uuid or appname");
    }
    return { uuid: answer.uuid, appName: answer.appname, image };
  }

  /** One `OpenSdkNoopingTask` round: a long-poll that returns with the next `wx_errcode`. */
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
        if (code === '') throw new QrLoginError('poll-failed', 'WeChat confirmed the login with an empty wx_code', { status });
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

  /** `NetUtil.httpGet`: nothing on any failure or a status from 300 up, which both tasks report as a network error. */
  private async get(url: string, stage: 'qrcode' | 'poll', signal?: AbortSignal): Promise<Uint8Array> {
    let response: Response;
    try {
      response = await this.fetch(url, {
        method: 'GET',
        signal: AbortSignal.any([AbortSignal.timeout(this.timeoutMs), ...(signal ? [signal] : [])]),
      });
    } catch (err) {
      if (signal?.aborted) throw stoppedError(err);
      throw new QrLoginError(`${stage}-network`, `the ${stage} request to WeChat failed (${describeError(err)})`, { cause: err });
    }
    if (response.status >= 300) {
      throw new QrLoginError(`${stage}-network`, `the ${stage} request to WeChat answered HTTP ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }
}
