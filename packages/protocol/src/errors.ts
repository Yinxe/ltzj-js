import { errorCodeNameOf, type ErrorCodes, type ErrorCodeName } from './catalog.ts';
import type { GameResponse } from './response.ts';

/** `NetError.createWithResponse`: these two make the client give up the session (KickToLogin | Disconnect). */
export const KICK_TO_LOGIN_CODES: ReadonlySet<number> = new Set([
  3, // ErrorSequence
  4, // SessionInvalid
]);

/** The server answered and reported a failure: `head.success` is false or `head.state` is not 0. */
export class ProtocolError extends Error {
  /** `head.state`, a `NetErrorCode` */
  readonly code: number;
  readonly codeName: ErrorCodeName | undefined;
  /** `head.msg` */
  readonly serverMessage: string;
  /** `head.cmdId` of the response */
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

  /** `ErrorSequence` or `SessionInvalid`: the session is gone, log in again. */
  get isKickToLogin(): boolean {
    return KICK_TO_LOGIN_CODES.has(this.code);
  }
}

/** No usable response: network failure, timeout, unexpected HTTP status, or a body `ns.d` cannot decrypt. */
export class TransportError extends Error {
  /** HTTP status when there was one */
  readonly status?: number;

  constructor(message: string, options?: { status?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'TransportError';
    this.status = options?.status;
  }
}

/** One line for logs and CLIs. */
export function describeFailure(error: unknown): string {
  if (error instanceof ProtocolError) {
    return `${error.codeName ?? 'Unknown'}(${error.code})${error.serverMessage ? `: ${error.serverMessage}` : ''}`;
  }
  if (error instanceof TransportError) return `transport: ${error.message}`;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}
