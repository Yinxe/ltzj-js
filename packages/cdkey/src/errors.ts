// 列表读取失败的原因。RunJS 的应答及其中的文档由他人编写，
// 因此两者都会校验：服务端返回的 `code` 对应 `source`，不符合本包
// 所读结构的内容对应 `parse`。

export type CdkeyErrorKind =
  /** 请求未成功送达，或应答中断。 */
  | 'network'
  /** 超时内没有应答。 */
  | 'timeout'
  /** 状态码不是 200：RunJS 宕机，或端点已迁移。 */
  | 'http'
  /** RunJS 以 HTTP 200 返回了非 0 的 `code`：未知或私有项目的 `项目不存在`。 */
  | 'source'
  /** 不符合本包所读的结构：不是 JSON、没有 `code`、没有 JS 源码、没有 `data` 列表，或某行没有 code。 */
  | 'parse';

export class CdkeyError extends Error {
  readonly kind: CdkeyErrorKind;
  /** `http` 时为 HTTP 状态码，`source` 时为 RunJS 的 `code`。 */
  readonly code?: number;

  constructor(kind: CdkeyErrorKind, message: string, options: { code?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'CdkeyError';
    this.kind = kind;
    this.code = options.code;
  }
}

/** 用于错误的一行描述，无论是否带有 `code`。 */
export function describeError(err: unknown): string {
  return err instanceof Error ? (err.message || err.name) : String(err);
}
