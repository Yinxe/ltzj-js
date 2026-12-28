// 二维码登录为何提前结束。错误码遵循微信 OpenSDK 的 `OAuthErrCode`，并补充了 UG SDK 的
// 两次调用以及本库自身的停止原因。

export type QrLoginErrorCode =
  /** `/user/wxLoginTicket` 失败，或返回时没有 ticket。 */
  | 'ticket'
  /** `OpenSdkGetQRCodeTask` 处的 `WechatAuth_Err_NetworkErr`：微信没有应答。 */
  | 'qrcode-network'
  /** `OpenSdkGetQRCodeTask` 处的 `WechatAuth_Err_NormalErr` / `JsonDecodeErr`：`errcode` 不为 0，或返回内容不可用。 */
  | 'qrcode-failed'
  /** `OpenSdkNoopingTask` 处的 `WechatAuth_Err_NetworkErr`。 */
  | 'poll-network'
  /** `OpenSdkNoopingTask` 处的 `WechatAuth_Err_NormalErr`：`wx_errcode` 为 500、未知值，或返回内容无法读取。 */
  | 'poll-failed'
  /** `WechatAuth_Err_Timeout`：`wx_errcode` 402，二维码未及时确认。 */
  | 'expired'
  /** `WechatAuth_Err_Cancel`：`wx_errcode` 403，在手机上被拒绝。 */
  | 'cancelled'
  /** `WechatAuth_Err_Auth_Stopped`：调用了 `cancel()` 或本库超时。 */
  | 'stopped'
  /** `/user/wxLogin` 失败，或返回时没有用户。 */
  | 'ug-login';

export class QrLoginError extends Error {
  readonly code: QrLoginErrorCode;
  /** 微信二维码应答的 `errcode` 或一次轮询的 `wx_errcode`。 */
  readonly status?: number;

  constructor(code: QrLoginErrorCode, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'QrLoginError';
    this.code = code;
    this.status = options.status;
  }
}

export type UgApiErrorKind =
  /** `R_CODE_NETWORK_ERROR`：请求未能送达。 */
  | 'network'
  /** `HttpPost.execute` 只接收 200。 */
  | 'http'
  /** `R_CODE_RESPONSE_ERROR`：返回内容不是 JSON `{ code, msg, data }`。 */
  | 'parse'
  /** `R_CODE_FAIL`、`R_CODE_TOKEN_INVALID`：`code` 不为 0。 */
  | 'failed';

/** 一次未成功的 UG SDK API 调用。 */
export class UgApiError extends Error {
  readonly kind: UgApiErrorKind;
  /** API 路径，`/user/…`。 */
  readonly path: string;
  /** HTTP 状态码，或 `failed` 时的 UG 结果 `code`。 */
  readonly code?: number;

  constructor(kind: UgApiErrorKind, message: string, options: { path: string; code?: number; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'UgApiError';
    this.kind = kind;
    this.path = options.path;
    this.code = options.code;
  }
}

/** 为错误生成一行描述，无论它是否有 `code`。 */
export function describeError(err: unknown): string {
  return err instanceof Error ? (err.message || err.name) : String(err);
}
