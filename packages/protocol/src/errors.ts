import { errorCodeNameOf, type ErrorCodes, type ErrorCodeName } from './catalog.ts';
import type { GameResponse } from './response.ts';

/** `NetError.createWithResponse`：这两个错误会让客户端放弃会话（KickToLogin | Disconnect）。 */
export const KICK_TO_LOGIN_CODES: ReadonlySet<number> = new Set([
  3, // ErrorSequence
  4, // SessionInvalid
]);

/** 服务器已应答但报告失败：`head.success` 为 false 或 `head.state` 不为 0。 */
export class ProtocolError extends Error {
  /** `head.state`，一个 `NetErrorCode` */
  readonly code: number;
  readonly codeName: ErrorCodeName | undefined;
  /** `head.msg` */
  readonly serverMessage: string;
  /** 响应的 `head.cmdId` */
  readonly cmdId: number;
  readonly response: GameResponse;

  constructor(response: GameResponse, errorCodes: ErrorCodes) {
    const code = response.head?.state ?? 0;
    const serverMessage = response.head?.msg ?? '';
    const name = errorCodeNameOf(errorCodes, code) ?? 'UnknownError';
    super(`${name}(${code})${serverMessage ? `: ${serverMessage}` : ''}`);
    this.name = 'ProtocolError';
    this.code = code;
    this.codeName = errorCodeNameOf(errorCodes, code);
    this.serverMessage = serverMessage;
    this.cmdId = response.head?.cmdId ?? 0;
    this.response = response;
  }

  /** `ErrorSequence` 或 `SessionInvalid`：会话已失效，需要重新登录。 */
  get isKickToLogin(): boolean {
    return KICK_TO_LOGIN_CODES.has(this.code);
  }
}

/** 没有可用的响应：网络失败、超时、意外 HTTP 状态，或响应体无法被 `ns.d` 解密。 */
export class TransportError extends Error {
  /** 存在时的 HTTP 状态 */
  readonly status?: number;

  constructor(message: string, options?: { status?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'TransportError';
    this.status = options?.status;
  }
}

/** 用于日志和 CLI 的单行描述。 */
export function describeFailure(error: unknown): string {
  if (error instanceof ProtocolError) {
    return `${error.codeName ?? 'Unknown'}(${error.code})${error.serverMessage ? `: ${error.serverMessage}` : ''}`;
  }
  if (error instanceof TransportError) return `transport: ${error.message}`;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}
