// The list as the RunJS project keeps it. The project's JS is not a program: its source is the JSON
// text of a document, `{ url, updateTime, rewardKeyMap, IDList, data: [{ c, r, e, t?, n? }] }`, read on
// 2026-12-26. The rows are written by hand, so what is optional is read leniently; a row without a
// code is not a code, and is refused.

import { CdkeyError } from './errors.ts';
import type { Cdkey, CdkeyDocument, Expiry, Reward } from './types.ts';

/**
 * `e` is a day without a zone. It is read as Beijing time, as the game's own dates are
 * (`TimeTool.SERVER_TIMEZONE_OFFSET_HOURS`); that is an inference.
 */
export const EXPIRY_TIMEZONE_OFFSET_HOURS = 8;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** `2026/12/31`, as the source writes it; `-` and `.` between the parts read the same. */
const DATE = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/;
const PERMANENT = '永久';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * `e`: `永久`, or the last day the code can be used. The day counts as a whole — codes dated the day
 * of the reading are still in the list — so `endsAt` is the next day's first moment in Beijing time.
 * An `e` that is neither has no `endsAt`, and so is never expired.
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
  // 00:00 of that day in Beijing time, as a UTC timestamp
  const dayStart = Date.UTC(year, month - 1, day) - offset;
  const utc = new Date(dayStart + offset);
  // `Date.UTC` rolls an impossible day over instead of refusing it: 2026/02/30 is 2 March
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) {
    return { permanent: false, text };
  }
  const pad = (part: number): string => String(part).padStart(2, '0');
  return { permanent: false, text, date: `${match[1]}-${pad(month)}-${pad(day)}`, endsAt: dayStart + DAY_MS };
}

/** `r[i]` is the reward `rewardKeyMap[i]` names; an empty slot is left out. */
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

/** The document: `JSON.parse(data.js.source)`, read into codes. */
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
 * The answer of the transformer endpoint, `{ code, data }`: with `code` 0 the project is in `data`,
 * its JS editor's text in `data.js.source`. Anything else is RunJS saying no, as HTTP 200.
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
