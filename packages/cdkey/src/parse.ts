// RunJS 项目中保存的列表。该项目的 JS 不是程序：其源码是一份 JSON 文档文本
// `{ url, updateTime, rewardKeyMap, IDList, data: [{ c, r, e, t?, n? }] }`，
// 读取于 2026-12-26。这些行是手工填写的，因此可选字段按宽松方式读取；
// 没有 code 的行不算兑换码，会被拒绝。

import { CdkeyError } from './errors.ts';
import type { Cdkey, CdkeyDocument, Expiry, Reward } from './types.ts';

/**
 * `e` 是不带时区的日期。按北京时间读取，与游戏自身的日期处理一致
 * （`TimeTool.SERVER_TIMEZONE_OFFSET_HOURS`）；这是一项推断。
 */
export const EXPIRY_TIMEZONE_OFFSET_HOURS = 8;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** `2026/12/31`，来源的写法；各部分之间的 `-` 和 `.` 同样可读。 */
const DATE = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/;
const PERMANENT = '永久';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * `e`：`永久`，或兑换码可用的最后一天。当天按整天计算——日期为读取当天的
 * 兑换码仍在列表中——因此 `endsAt` 是北京时间次日的第一刻。
 * 两者都不是的 `e` 没有 `endsAt`，因此永不过期。
 */
export function parseExpiry(value: unknown): Expiry {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return { permanent: false, text };
  if (text === PERMANENT) return { permanent: true, text };
  const match = DATE.exec(text);
  if (!match) return { permanent: false, text };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const offset = EXPIRY_TIMEZONE_OFFSET_HOURS * 60 * MINUTE_MS;
  // 该日北京时间 00:00 对应的 UTC 时间戳
  const dayStart = Date.UTC(year, month - 1, day) - offset;
  const utc = new Date(dayStart + offset);
  // `Date.UTC` 会将不存在的日期顺延而非拒绝：2026/02/30 会变成 3 月 2 日
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) {
    return { permanent: false, text };
  }
  const pad = (part: number): string => String(part).padStart(2, '0');
  return { permanent: false, text, date: `${match[1]}-${pad(month)}-${pad(day)}`, endsAt: dayStart + DAY_MS };
}

/** `r[i]` 是 `rewardKeyMap[i]` 所指的奖励；空槽位会被省略。 */
function parseRewards(values: unknown, rewardKeys: readonly string[]): Reward[] {
  const rewards: Reward[] = [];
  if (!Array.isArray(values)) return rewards;
  values.forEach((value, index) => {
    if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) return;
    const amount = typeof value === 'number' ? value : Number(value);
    const name = rewardKeys[index] ?? `#${index}`;
    rewards.push(Number.isFinite(amount) ? { name, amount } : { name, amount: 0, text: String(value) });
  });
  return rewards;
}

function parseRow(row: unknown, index: number, rewardKeys: readonly string[]): Cdkey {
  const record = isRecord(row) ? row : {};
  const code = record.c;
  if (typeof code !== 'string' || code.trim() === '') {
    throw new CdkeyError('parse', `data[${index}] has no code ("c")`);
  }
  const note = typeof record.t === 'string' && record.t.trim() !== '' ? record.t : undefined;
  return {
    code: code.trim(),
    rewards: parseRewards(record.r, rewardKeys),
    expiry: parseExpiry(record.e),
    ...(note === undefined ? {} : { note }),
    isNew: Boolean(record.n),
  };
}

/** 文档：即 `JSON.parse(data.js.source)`，读取为兑换码。 */
export function parseCdkeys(source: string): CdkeyDocument {
  let content: unknown;
  try {
    content = JSON.parse(source);
  } catch (err) {
    throw new CdkeyError('parse', 'the project source is not JSON', { cause: err });
  }
  if (!isRecord(content)) throw new CdkeyError('parse', 'the project source is not an object');
  if (!Array.isArray(content.data)) throw new CdkeyError('parse', 'the project source has no data list');
  const map = content.rewardKeyMap;
  const rewardKeys = Array.isArray(map) ? map.filter((key): key is string => typeof key === 'string') : [];
  const { updateTime, url, IDList } = content;
  return {
    codes: content.data.map((row, index) => parseRow(row, index, rewardKeys)),
    updatedAt: typeof updateTime === 'string' ? updateTime : '',
    rewardKeys,
    pageUrl: typeof url === 'string' ? url : '',
    idList: Array.isArray(IDList) ? IDList : [],
  };
}

/**
 * transformer 端点的应答，`{ code, data }`：`code` 为 0 时项目位于 `data` 中，
 * 其 JS 编辑器文本位于 `data.js.source`。其他情况都是 RunJS 以 HTTP 200 表示拒绝。
 */
export function parseEnvelope(text: string): string {
  let envelope: unknown;
  try {
    envelope = JSON.parse(text);
  } catch (err) {
    throw new CdkeyError('parse', 'the answer is not JSON', { cause: err });
  }
  if (!isRecord(envelope) || typeof envelope.code !== 'number') {
    throw new CdkeyError('parse', `the answer has no code (${text.slice(0, 80)})`);
  }
  if (envelope.code !== 0) {
    const message = typeof envelope.message === 'string' ? envelope.message : '';
    throw new CdkeyError('source', `RunJS: ${message || `code ${envelope.code}`}`, { code: envelope.code });
  }
  const data = envelope.data;
  const source = isRecord(data) && isRecord(data.js) ? data.js.source : undefined;
  if (typeof source !== 'string' || source === '') throw new CdkeyError('parse', 'the project has no JS source');
  return source;
}
