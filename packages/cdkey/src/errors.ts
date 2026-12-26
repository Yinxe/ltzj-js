// Why the list could not be read. The RunJS answer and the document inside it are written by
// others, so both are checked: the server's `code` is `source`, anything that is not the shape
// this package reads is `parse`.

export type CdkeyErrorKind =
  /** The request did not get through, or the answer broke off. */
  | 'network'
  /** No answer within the timeout. */
  | 'timeout'
  /** A status other than 200: RunJS is down, or the endpoint has moved. */
  | 'http'
  /** RunJS answered `code` other than 0, as HTTP 200: `项目不存在` for an unknown or private project. */
  | 'source'
  /** Not the shape this package reads: not JSON, no `code`, no JS source, no `data` list, or a row without a code. */
  | 'parse';

export class CdkeyError extends Error {
  readonly kind: CdkeyErrorKind;
  /** HTTP status for `http`, RunJS's `code` for `source`. */
  readonly code?: number;

  constructor(kind: CdkeyErrorKind, message: string, options: { code?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'CdkeyError';
    this.kind = kind;
    this.code = options.code;
  }
}

/** One line for an error, whether or not it has a `code`. */
export function describeError(err: unknown): string {
  return err instanceof Error ? (err.message || err.name) : String(err);
}
