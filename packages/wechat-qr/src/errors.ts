// Why a QR login ended early. The codes follow `OAuthErrCode` of the WeChat OpenSDK, with the UG SDK's
// two calls and the library's own stops added.

export type QrLoginErrorCode =
  /** `/user/wxLoginTicket` failed, or came back without a ticket. */
  | 'ticket'
  /** `WechatAuth_Err_NetworkErr` at `OpenSdkGetQRCodeTask`: WeChat did not answer. */
  | 'qrcode-network'
  /** `WechatAuth_Err_NormalErr` / `JsonDecodeErr` at `OpenSdkGetQRCodeTask`: `errcode` is not 0, or the answer is unusable. */
  | 'qrcode-failed'
  /** `WechatAuth_Err_NetworkErr` at `OpenSdkNoopingTask`. */
  | 'poll-network'
  /** `WechatAuth_Err_NormalErr` at `OpenSdkNoopingTask`: `wx_errcode` 500, an unknown one, or an unreadable answer. */
  | 'poll-failed'
  /** `WechatAuth_Err_Timeout`: `wx_errcode` 402, the QR code was not confirmed in time. */
  | 'expired'
  /** `WechatAuth_Err_Cancel`: `wx_errcode` 403, refused on the phone. */
  | 'cancelled'
  /** `WechatAuth_Err_Auth_Stopped`: `cancel()` or the timeout of this library. */
  | 'stopped'
  /** `/user/wxLogin` failed, or came back without a user. */
  | 'ug-login';

export class QrLoginError extends Error {
  readonly code: QrLoginErrorCode;
  /** `errcode` of WeChat's QR answer or `wx_errcode` of a poll. */
  readonly status?: number;

  constructor(code: QrLoginErrorCode, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'QrLoginError';
    this.code = code;
    this.status = options.status;
  }
}

export type UgApiErrorKind =
  /** `R_CODE_NETWORK_ERROR`: the request did not get through. */
  | 'network'
  /** `HttpPost.execute` only reads a 200. */
  | 'http'
  /** `R_CODE_RESPONSE_ERROR`: the answer is not the JSON `{ code, msg, data }`. */
  | 'parse'
  /** `R_CODE_FAIL`, `R_CODE_TOKEN_INVALID`: `code` is not 0. */
  | 'failed';

/** A UG SDK API call that did not succeed. */
export class UgApiError extends Error {
  readonly kind: UgApiErrorKind;
  /** The API path, `/user/…`. */
  readonly path: string;
  /** HTTP status, or the UG result `code` for `failed`. */
  readonly code?: number;

  constructor(kind: UgApiErrorKind, message: string, options: { path: string; code?: number; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'UgApiError';
    this.kind = kind;
    this.path = options.path;
    this.code = options.code;
  }
}

/** One line for an error, whether or not it has a `code`. */
export function describeError(err: unknown): string {
  return err instanceof Error ? (err.message || err.name) : String(err);
}
