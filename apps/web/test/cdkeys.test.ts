// The 兑换码 store behind the overview card: what localStorage holds, how a new fetch is folded
// in without duplicates, and how copied codes are remembered. Pure functions, no DOM.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Cdkey } from '@ltzj/cdkey';
import {
  CDKEYS_STORAGE_KEY,
  describeExpiry,
  describeRewards,
  emptyStore,
  isExpiringSoon,
  loadStore,
  markCdkeyUsed,
  mergeCdkeys,
  parseStore,
  partitionCdkeys,
  saveStore,
  type KeyValueStorage,
} from '../src/lib/cdkeys.ts';

function cdkey(code: string, overrides: Partial<Cdkey> = {}): Cdkey {
  return {
    code,
    rewards: [{ name: '钻石', amount: 20 }],
    expiry: { permanent: true, text: '永久' },
    isNew: false,
    ...overrides,
  };
}

function list(codes: Cdkey[], updatedAt = '2026/12/27'): { codes: Cdkey[]; updatedAt: string } {
  return { codes, updatedAt };
}

function memoryStorage(initial?: string): KeyValueStorage & { value: string | null } {
  const storage = {
    value: initial ?? null,
    getItem(key: string): string | null {
      assert.equal(key, CDKEYS_STORAGE_KEY);
      return storage.value;
    },
    setItem(key: string, value: string): void {
      assert.equal(key, CDKEYS_STORAGE_KEY);
      storage.value = value;
    },
  };
  return storage;
}

test('parseStore: nothing or garbage is an empty store; a saved store round-trips', () => {
  for (const raw of [null, '', '{not json', '{"version":2,"codes":[]}', '{"version":1,"codes":"nope"}', '[]']) {
    assert.deepEqual(parseStore(raw), emptyStore(), String(raw));
  }
  const store = mergeCdkeys(emptyStore(), list([cdkey('abc')]), 1000);
  const storage = memoryStorage();
  saveStore(storage, store);
  assert.deepEqual(loadStore(storage), store);
});

test('parseStore: invalid and repeated entries are dropped, valid ones kept', () => {
  const good = mergeCdkeys(emptyStore(), list([cdkey('keep')]), 1000).codes[0];
  const raw = JSON.stringify({
    version: 1,
    updatedAt: 1000,
    updatedAtText: '2026/12/27',
    codes: [
      good,
      { ...good }, // same code again: one copy only
      { ...good, code: 'bad-rewards', rewards: [{ name: '钻石', amount: 'a lot' }] },
      { ...good, code: '', },
      'not an entry',
    ],
  });
  const parsed = parseStore(raw);
  assert.deepEqual(parsed.codes.map((entry) => entry.code), ['keep']);
  assert.equal(parsed.updatedAt, 1000);
  assert.equal(parsed.updatedAtText, '2026/12/27');
});

test('mergeCdkeys: dedupes by code, updates known codes, keeps firstSeenAt and usedAt', () => {
  const first = mergeCdkeys(emptyStore(), list([cdkey('A'), cdkey('B')]), 1000);
  assert.deepEqual(first.codes.map((entry) => entry.code), ['A', 'B']);
  assert.equal(first.updatedAt, 1000);
  assert.equal(first.updatedAtText, '2026/12/27');

  const copied = markCdkeyUsed(first, 'A', 1500);
  const second = mergeCdkeys(
    copied,
    list(
      [
        cdkey('B', { rewards: [{ name: '金币', amount: 5000 }], isNew: true }),
        cdkey('C'),
        cdkey('C'), // the source repeating itself must not duplicate either
      ],
      '2026/12/28',
    ),
    2000,
  );
  assert.deepEqual(second.codes.map((entry) => entry.code), ['A', 'B', 'C'], 'no duplicates; A stays although delisted');
  const a = second.codes.find((entry) => entry.code === 'A');
  assert.equal(a?.firstSeenAt, 1000);
  assert.equal(a?.lastSeenAt, 1000, 'A was not in the second list');
  assert.equal(a?.usedAt, 1500, 'the used mark survives every merge');
  const b = second.codes.find((entry) => entry.code === 'B');
  assert.equal(b?.firstSeenAt, 1000);
  assert.equal(b?.lastSeenAt, 2000);
  assert.equal(b?.isNew, true);
  assert.deepEqual(b?.rewards, [{ name: '金币', amount: 5000 }]);
  const c = second.codes.find((entry) => entry.code === 'C');
  assert.equal(c?.firstSeenAt, 2000);
  assert.equal(c?.lastSeenAt, 2000);
  assert.equal(second.updatedAt, 2000);
  assert.equal(second.updatedAtText, '2026/12/28');
});

test('markCdkeyUsed: the first copy is remembered, later copies and unknown codes change nothing', () => {
  const store = mergeCdkeys(emptyStore(), list([cdkey('A'), cdkey('B')]), 1000);
  const used = markCdkeyUsed(store, 'A', 5000);
  assert.equal(used.codes.find((entry) => entry.code === 'A')?.usedAt, 5000);
  const again = markCdkeyUsed(used, 'A', 9000);
  assert.equal(again, used, 'already used: the same store comes back');
  assert.equal(markCdkeyUsed(used, 'NOPE', 9000), used);
});

test('partitionCdkeys: active is limited-time and unexpired, latest expiry first; permanent ones live in history', () => {
  const dated = (code: string, endsAt: number) =>
    cdkey(code, { expiry: { permanent: false, text: `until ${endsAt}`, endsAt } });
  const A = cdkey('A'); // permanent, still listed → history
  const B = dated('B', 10_000); // listed but expired at `now` → history
  const C = cdkey('C'); // permanent, dropped from the list → history
  const D = dated('D', 30_000); // listed, sooner expiry → active after E
  const E = dated('E', 50_000); // listed, latest expiry → active first
  const F = cdkey('F', { expiry: { permanent: false, text: '' } }); // no readable date → active last
  let store = mergeCdkeys(emptyStore(), list([A, B, C, D, E, F]), 1000);
  store = markCdkeyUsed(store, 'D', 1500);
  store = mergeCdkeys(store, list([E, F, D, A, B], '2026/12/27'), 2000);

  const now = 20_000; // past B's endsAt
  const { active, history } = partitionCdkeys(store, list([E, F, D, A, B]), now);
  assert.deepEqual(active.map((entry) => entry.code), ['E', 'D', 'F'], 'latest expiry first, unknown date last; used D is still copyable');
  assert.deepEqual(history.map((entry) => entry.code), ['A', 'B', 'C'], 'permanent A, expired B, then delisted C (last seen 1000)');

  const withoutList = partitionCdkeys(store, undefined, now);
  assert.deepEqual(withoutList.active.map((entry) => entry.code), ['E', 'D', 'F'], 'no list: same order among the unexpired limited ones');
  assert.deepEqual(withoutList.history.map((entry) => entry.code), ['A', 'B', 'C'], 'no list: permanent, expired and delisted stay in history');
});

test('partitionCdkeys: codes the source marks new are pinned to the top of their section', () => {
  const dated = (code: string, endsAt: number, isNew = false) =>
    cdkey(code, { isNew, expiry: { permanent: false, text: `until ${endsAt}`, endsAt } });
  const A = dated('A', 50_000);
  const B = dated('B', 30_000, true); // new and earlier expiry: pinned above A
  const C = dated('C', 40_000);
  const D = cdkey('D', { isNew: true }); // new permanent: pinned at the top of history
  const E = cdkey('E');
  const F = dated('F', 10_000);
  const store = mergeCdkeys(emptyStore(), list([A, B, C, D, E, F]), 1000);
  const now = 20_000;

  const withList = partitionCdkeys(store, list([A, B, C, D, E, F]), now);
  assert.deepEqual(withList.active.map((entry) => entry.code), ['B', 'A', 'C'], 'new B above the later-expiring A');
  assert.deepEqual(withList.history.map((entry) => entry.code), ['D', 'E', 'F'], 'new D above the other history entries');

  const withoutList = partitionCdkeys(store, undefined, now);
  assert.deepEqual(withoutList.active.map((entry) => entry.code), ['B', 'A', 'C']);
  assert.deepEqual(withoutList.history.map((entry) => entry.code), ['D', 'E', 'F']);
});

test('isExpiringSoon: limited-time codes within 24 hours of their end', () => {
  const now = 1_000_000;
  const hour = 60 * 60 * 1000;
  const limited = (endsAt: number | undefined, permanent = false) => ({
    expiry: { permanent, text: '', ...(endsAt === undefined ? {} : { endsAt }) },
  });
  assert.equal(isExpiringSoon(limited(now + 23 * hour), now), true);
  assert.equal(isExpiringSoon(limited(now + 24 * hour), now), true, 'exactly 24 h counts');
  assert.equal(isExpiringSoon(limited(now + 24 * hour + 1), now), false, 'just past the window');
  assert.equal(isExpiringSoon(limited(now - 1), now), false, 'already expired is not "soon"');
  assert.equal(isExpiringSoon(limited(undefined), now), false, 'no readable date');
  assert.equal(isExpiringSoon(limited(now + hour, true), now), false, 'permanent');
});

test('describeRewards and describeExpiry: what the card shows per code', () => {
  assert.equal(
    describeRewards({
      rewards: [
        { name: '钻石', amount: 20 },
        { name: '金币', amount: 2000 },
      ],
    }),
    '钻石×20、金币×2000',
  );
  assert.equal(describeRewards({ rewards: [{ name: '钻石', amount: 0, text: '随机' }] }), '钻石×随机');
  assert.equal(describeRewards({ rewards: [], note: '6烈火,6圣光' }), '6烈火,6圣光');
  assert.equal(describeRewards({ rewards: [{ name: '钻石', amount: 1 }], note: '额外' }), '钻石×1（额外）');
  assert.equal(describeRewards({ rewards: [] }), '');

  assert.equal(describeExpiry({ permanent: true, text: '永久' }), '永久');
  assert.equal(describeExpiry({ permanent: false, text: '2026/12/31' }), '2026/12/31');
  assert.equal(describeExpiry({ permanent: false, text: '', date: '2026-12-31' }), '2026-12-31');
  assert.equal(describeExpiry({ permanent: false, text: '' }), '未知');
});
