/** `head` of a response as `NetResponseClover` reads it. */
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

/** A decrypted response: `head` plus the body fields at the same level (there is no `data` wrapper). */
export type GameResponse<T = Record<string, unknown>> = T & { head: ResponseHead };

export function parseResponse(text: string): GameResponse {
  const json: unknown = JSON.parse(text);
  if (json === null || typeof json !== 'object' || (json as { head?: unknown }).head === null
    || typeof (json as { head?: unknown }).head !== 'object') {
    throw new Error('response has no head');
  }
  return json as GameResponse;
}

/** `head.success === true` and `head.state` is 0 or absent: what the client treats as a good response. */
export function isOk(response: GameResponse): boolean {
  return response.head?.success === true && (response.head.state === undefined || response.head.state === 0);
}

/** The bits of `head.refresh` as `XTool.checkTenToTwo` + `NetResponseClover.handleRecvJsonData` read them. */
export function parseRefresh(refresh: number): { refreshDaily: number; refreshHighestEndlessValue: number } {
  const digits = refresh.toString(2).split('').reverse().map(Number);
  let refreshDaily = 0;
  if (digits.length > 1 && digits[1]) refreshDaily = digits[1]! > 0 ? 2 : 0;
  if (refreshDaily === 0 && digits.length > 0 && digits[0]) refreshDaily = digits[0]!;
  return { refreshDaily, refreshHighestEndlessValue: digits.length > 2 ? digits[2]! : 0 };
}

/** `head.properties`: comma separated `KEY:value` entries (`NetHandleCloverImpl.checkChangeValues`). */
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
