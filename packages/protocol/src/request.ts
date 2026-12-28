// 请求是 `RequestDataBase` 子类的 `JSON.stringify`：先是 `head`（`HeadData`
// 构造函数的顺序），然后是请求类的字段（按构造函数顺序）。`RequestDataBase` 声明的
// 顶层字段 `sid, uid, reconnect, platform, crcVerify` 保持为 `void 0` 且
// 从未赋值，因此不会出现在网络上。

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
  /** 只有 `UpCmdIndex`（每进程一次）、`UpCmdPveGame1` 和 `UpCmdPveGameEnd` 会携带它。 */
  data2?: string;
}

export interface HeadOptions {
  seq: number;
  sid: string;
  uid: string;
  /** `TimeTool.currentTime` */
  timestamp: number;
  /** `sys.os`，Android 版本上为 `"Android"` */
  os: string;
  /** `Common.buildVersion` */
  buildVersion: number;
  data2?: string;
}

/** 调用方给出的字段；未知字段会原样透传，因为游戏会发送数据对象上设置的任何属性。 */
export type RequestInput = Record<string, unknown>;

export interface RequestBody {
  head: RequestHead;
  [field: string]: unknown;
}

/** `PlatformType.Android`：`RequestDataBase.doCreate` 对所有平台都硬编码为此值。 */
export const PLATFORM_ANDROID = 0;

export function buildHead(
  cmd: Command,
  constants: Pick<Constants, 'requestHeadVersion'>,
  opts: HeadOptions,
): RequestHead {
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

/** 游戏会为 `cmd` 发送的 JSON：先是 `head`，然后依次是调用方设置的每个类字段或带有字面量默认值的字段。 */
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
    else continue; // unset：被 JSON.stringify 丢弃；expr：游戏在运行时计算
    unknown.delete(field.name);
  }
  for (const name of unknown) body[name] = input?.[name];
  return body;
}

/** 字面量默认值显示为 `name=value`，否则只显示 `name`；用于列表展示。 */
export function listFields(cmd: Command, limit = 0): string {
  const parts = cmd.fields.map((f) => (f.kind === 'literal' ? `${f.name}=${JSON.stringify(f.default)}` : f.name));
  return limit > 0 && parts.length > limit
    ? `${parts.slice(0, limit).join(', ')} …(+${parts.length - limit})`
    : parts.join(', ');
}
