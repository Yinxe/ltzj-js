// A request is the `JSON.stringify` of a `RequestDataBase` subclass: `head` first (the `HeadData`
// constructor order), then the fields of the request class in constructor order. The body-level
// `sid, uid, reconnect, platform, crcVerify` that `RequestDataBase` declares stay `void 0` and are
// never assigned, so they never reach the wire.

import type { Command, Constants } from './catalog.ts';

export interface RequestHead {
  cmdDataSplitLength: number;
  cmdId: number;
  cmdLength: number;
  cmdSequence: number;
  cmdVersion: number;
  headVersion: number;
  timestamp: number;
  crcVerify: number;
  platform: number;
  reconnect: boolean;
  sid: string;
  uid: string;
  os: string;
  /** Only `UpCmdIndex` (once per process), `UpCmdPveGame1` and `UpCmdPveGameEnd` carry it. */
  data2?: string;
}

export interface HeadOptions {
  seq: number;
  sid: string;
  uid: string;
  /** `TimeTool.currentTime` */
  timestamp: number;
  /** `sys.os`, `"Android"` on the Android build */
  os: string;
  /** `Common.buildVersion` */
  buildVersion: number;
  data2?: string;
}

/** Fields given by the caller; unknown ones are passed through, as the game would send any property set on the data object. */
export type RequestInput = Record<string, unknown>;

export interface RequestBody {
  head: RequestHead;
  [field: string]: unknown;
}

/** `PlatformType.Android`: hard-coded for every platform by `RequestDataBase.doCreate`. */
export const PLATFORM_ANDROID = 0;

export function buildHead(cmd: Command, constants: Pick<Constants, 'requestHeadVersion'>, opts: HeadOptions): RequestHead {
  const head: RequestHead = {
    cmdDataSplitLength: 0,
    cmdId: cmd.id,
    cmdLength: 0,
    cmdSequence: opts.seq,
    cmdVersion: opts.buildVersion,
    headVersion: constants.requestHeadVersion,
    timestamp: opts.timestamp,
    crcVerify: 0,
    platform: PLATFORM_ANDROID,
    reconnect: false,
    sid: opts.sid,
    uid: opts.uid,
    os: opts.os,
  };
  if (opts.data2 !== undefined) head.data2 = opts.data2;
  return head;
}

function copyDefault(value: unknown): unknown {
  return Array.isArray(value) ? [...value] : value;
}

/** The JSON the game would send for `cmd`: `head`, then each class field the caller set or that has a literal default. */
export function buildBody(
  cmd: Command,
  constants: Pick<Constants, 'requestHeadVersion'>,
  input: RequestInput | undefined,
  opts: HeadOptions,
): RequestBody {
  const body: RequestBody = { head: buildHead(cmd, constants, opts) };
  const unknown = new Set(Object.keys(input ?? {}));
  for (const field of cmd.fields) {
    if (input && field.name in input) body[field.name] = input[field.name];
    else if (field.kind === 'literal') body[field.name] = copyDefault(field.default);
    else continue; // unset: dropped by JSON.stringify; expr: the game computes it at runtime
    unknown.delete(field.name);
  }
  for (const name of unknown) body[name] = input?.[name];
  return body;
}

/** `name=value` for literal defaults, bare `name` otherwise; for listings. */
export function listFields(cmd: Command, limit = 0): string {
  const parts = cmd.fields.map((f) => (f.kind === 'literal' ? `${f.name}=${JSON.stringify(f.default)}` : f.name));
  return limit > 0 && parts.length > limit ? `${parts.slice(0, limit).join(', ')} …(+${parts.length - limit})` : parts.join(', ');
}
