import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseExpiry } from '../src/parse.ts';
import { activeCdkeys, expiredCdkeys, findCdkey, isExpired, newCdkeys } from '../src/select.ts';
import type { Cdkey } from '../src/types.ts';

const code = (c: string, e?: string, isNew = false): Cdkey => ({ code: c, rewards: [], expiry: parseExpiry(e), isNew });
/** 2027-01-01T00:00:00+08:00: the moment a code dated 2026/12/31 ends. */
const DAY_END = Date.UTC(2026, 11, 31, 16);
const codes = [
  code('old', '2026/12/30'),
  code('last', '2026/12/31'),
  code('forever', '永久'),
  code('unknown', 'soon'),
  code('bare'),
  code('star', '2026/12/31', true),
];

test('isExpired: the expiry day itself is still good, until it is over in Beijing time', () => {
  assert.equal(isExpired(codes[1]!, DAY_END - 1), false);
  assert.equal(isExpired(codes[1]!, DAY_END), true);
  assert.equal(isExpired(codes[0]!, DAY_END), true);
  // never: 永久, an `e` that could not be read, no `e`
  for (const entry of [codes[2]!, codes[3]!, codes[4]!]) assert.equal(isExpired(entry, DAY_END * 4), false);
});

test('activeCdkeys, expiredCdkeys and newCdkeys pick from a list', () => {
  const at = Date.UTC(2026, 11, 31, 10);
  assert.deepEqual(activeCdkeys(codes, at).map((entry) => entry.code), ['last', 'forever', 'unknown', 'bare', 'star']);
  assert.deepEqual(expiredCdkeys(codes, at).map((entry) => entry.code), ['old']);
  assert.deepEqual(newCdkeys(codes).map((entry) => entry.code), ['star']);
  assert.deepEqual(activeCdkeys([], at), []);
});

test('findCdkey: blanks around the code do not count, the case does', () => {
  assert.equal(findCdkey(codes, ' last ')?.code, 'last');
  assert.equal(findCdkey(codes, 'LAST'), undefined);
  assert.equal(findCdkey(codes, 'nope'), undefined);
});
