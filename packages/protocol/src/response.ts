/** 响应中 `head` 的形态，按 `NetResponseClover` 的读取方式。 */
export interface ResponseHead {
  headVersion: number;
  cmdId: number;
  cmdVersion: number;
  cmdLength: number;
  cmdSequence: number;
  timestamp: number;
  cmdDataSplitLength: number;
  success: boolean;
  state: number;
  msg: string;
  gain: string;
  properties: string;
  refresh: number;
  crcVerify: number;
  extensions?: unknown;
}

/** 解密后的响应：`head` 与正文字段处于同一层级（没有 `data` 包装层）。 */
export type GameResponse<T = Record<string, unknown>> = T & { head: ResponseHead };

export function parseResponse(text: string): GameResponse {
  const json: unknown = JSON.parse(text);
  if (
    json === null ||
    typeof json !== 'object' ||
    (json as { head?: unknown }).head === null ||
    typeof (json as { head?: unknown }).head !== 'object'
  ) {
    throw new Error('response has no head');
  }
  return json as GameResponse;
}

/** `head.success === true` 且 `head.state` 为 0 或缺失：客户端视为正常响应的情况。 */
export function isOk(response: GameResponse): boolean {
  return response.head?.success === true && (response.head.state === undefined || response.head.state === 0);
}

/** `head.refresh` 各位的含义，按 `XTool.checkTenToTwo` + `NetResponseClover.handleRecvJsonData` 的读取方式。 */
export function parseRefresh(refresh: number): { refreshDaily: number; refreshHighestEndlessValue: number } {
  const digits = refresh.toString(2).split('').reverse().map(Number);
  let refreshDaily = 0;
  if (digits.length > 1 && digits[1]) refreshDaily = digits[1]! > 0 ? 2 : 0;
  if (refreshDaily === 0 && digits.length > 0 && digits[0]) refreshDaily = digits[0]!;
  return { refreshDaily, refreshHighestEndlessValue: digits.length > 2 ? digits[2]! : 0 };
}

/** `head.properties`：以逗号分隔的 `KEY:value` 项（`NetHandleCloverImpl.checkChangeValues`）。 */
export function parseProperties(properties: string | undefined | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of (properties ?? '').split(',')) {
    if (entry === '') continue;
    const colon = entry.indexOf(':');
    if (colon < 0) out[entry] = '';
    else out[entry.slice(0, colon)] = entry.slice(colon + 1);
  }
  return out;
}
