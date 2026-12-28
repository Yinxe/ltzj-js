// The server-side cdkey catalog: fetching, merging into SQLite, keeping delisted codes as history,
// recording failed fetches without dropping old data, and per-account used-code rows.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fetch } from '@ltzj/protocol';
import { CDKEY_REFRESH_INTERVAL_MS, CdkeyService } from '../server/cdkeys.ts';
import { Store } from '../server/store.ts';

const NOW = Date.UTC(2026, 5, 1);

type Row = { c: string; r?: string[]; e?: string; n?: boolean; t?: string };

function envelope(rows: Row[], updatedAt = '2026/06/01'): string {
  const source = JSON.stringify({
    url: 'https://runjs.work/projects/e73c35',
    updateTime: updatedAt,
    rewardKeyMap: ['钻石', '金币', '体力'],
    IDList: [],
    data: rows,
  });
  return JSON.stringify({ code: 0, data: { js: { source } } });
}

async function waitFor(check: () => boolean, timeoutMs = 1000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test('CdkeyService.refresh keeps every code, marks delisted ones and records metadata', async () => {
  const store = new Store({ path: ':memory:' });
  let now = NOW;
  let calls = 0;
  let rows: Row[] = [
    { c: 'A', r: ['20', '', ''], e: '2026/06/10', n: true },
    { c: 'B', r: ['', '500', ''], e: '永久' },
  ];
  let fail = false;
  const fetch: Fetch = async () => {
    calls += 1;
    if (fail) return new Response('down', { status: 500 });
    return new Response(envelope(rows), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const service = new CdkeyService({ store, fetch, now: () => now });
  assert.equal(CDKEY_REFRESH_INTERVAL_MS, 10 * 60 * 1000);

  const first = await service.refresh();
  assert.equal(first.ok, true);
  assert.equal(first.count, 2);
  assert.equal(calls, 1);
  let entries = service.entries();
  assert.deepEqual(entries.map((entry) => [entry.code, entry.listed, entry.firstSeenAt, entry.isNew]), [
    ['A', true, NOW, true],
    ['B', true, NOW, false],
  ]);
  assert.deepEqual(entries[0]?.rewards, [{ name: '钻石', amount: 20 }]);
  assert.equal(entries[0]?.expiry.endsAt, Date.UTC(2026, 5, 10, 16));
  let meta = service.meta();
  assert.equal(meta.fetchedAt, NOW);
  assert.equal(meta.updatedAtText, '2026/06/01');
  assert.equal(meta.error, undefined);
  assert.equal(meta.url, 'https://runjs.work/transformer/project?id=e73c35');

  // A is dropped by the source, B changed, C is new; all timestamps move with the mock clock
  now = NOW + 1000;
  rows = [
    { c: 'B', r: ['', '900', ''], e: '永久', n: true },
    { c: 'C', r: ['', '', '50'], e: '2026/06/05' },
  ];
  const second = await service.refresh();
  assert.equal(second.ok, true);
  assert.equal(second.count, 2);
  entries = service.entries();
  assert.deepEqual(entries.map((entry) => [entry.code, entry.listed, entry.firstSeenAt, entry.lastSeenAt, entry.isNew]), [
    ['A', false, NOW, NOW, true],
    ['B', true, NOW, NOW + 1000, true],
    ['C', true, NOW + 1000, NOW + 1000, false],
  ]);
  assert.deepEqual(entries.find((entry) => entry.code === 'B')?.rewards, [{ name: '金币', amount: 900 }]);
  assert.equal(service.meta().fetchedAt, NOW + 1000);
  assert.deepEqual(service.valid(now).map((entry) => entry.code), ['B', 'C'], 'delisted A is not valid');

  // a failed fetch keeps the codes and the last successful metadata, recording the error
  now = NOW + 2000;
  fail = true;
  const failed = await service.refresh();
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? '', /HTTP 500/);
  meta = service.meta();
  assert.equal(meta.fetchedAt, NOW + 1000, 'the last successful fetch time stays');
  assert.equal(meta.lastAttemptAt, NOW + 2000);
  assert.match(meta.error ?? '', /HTTP 500/);
  assert.deepEqual(service.entries().map((entry) => entry.code), ['A', 'B', 'C']);
  assert.equal(service.entries().find((entry) => entry.code === 'B')?.listed, true, 'B stays listed from the last success');

  // the next success clears the error
  now = NOW + 3000;
  fail = false;
  rows = [{ c: 'B', r: ['', '900', ''], e: '永久' }];
  await service.refresh();
  meta = service.meta();
  assert.equal(meta.error, undefined);
  assert.equal(meta.fetchedAt, NOW + 3000);
  assert.deepEqual(service.entries().map((entry) => [entry.code, entry.listed]), [
    ['A', false],
    ['B', true],
    ['C', false],
  ]);
  store.close();
});

test('CdkeyService.start fetches immediately and stop clears the timer', async () => {
  const store = new Store({ path: ':memory:' });
  let calls = 0;
  const fetch: Fetch = async () => {
    calls += 1;
    return new Response(envelope([{ c: 'A', e: '永久' }]), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const service = new CdkeyService({ store, fetch, now: () => NOW, intervalMs: 60_000 });
  service.start();
  service.start(); // idempotent: one timer, one initial fetch
  await waitFor(() => calls === 1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 1);
  assert.deepEqual(service.entries().map((entry) => entry.code), ['A']);
  service.stop();
  store.close();
});

test('Store keeps used cdkeys per game account and keeps the first success', () => {
  const store = new Store({ path: ':memory:' });
  const user = store.createUser({ email: 'u@qq.com', name: 'u', passwordHash: 'h', role: 'admin', now: 1 });
  const account = store.createGameAccount({
    userId: user.id, openId: 'open-a', url: '', uid: 'u1', sid: '', serverId: null, flowType: null,
    registered: null, loggedInAt: null, deviceId: 'a'.repeat(32), xsdkUid: 'sdk-a', xsdkToken: 'tok',
    name: 'n', loginName: 'l', wxOpenId: null, accountType: '4', newAccount: 0, now: 1,
  });
  const other = store.createGameAccount({
    userId: user.id, openId: 'open-b', url: '', uid: 'u2', sid: '', serverId: null, flowType: null,
    registered: null, loggedInAt: null, deviceId: 'b'.repeat(32), xsdkUid: 'sdk-b', xsdkToken: 'tok',
    name: 'n', loginName: 'l', wxOpenId: null, accountType: '4', newAccount: 0, now: 1,
  });
  assert.equal(store.markCdkeyUsed({ accountId: account.id, code: 'A', usedAt: 100, message: 'ok' }), true);
  assert.equal(store.markCdkeyUsed({ accountId: account.id, code: 'A', usedAt: 200, message: 'again' }), false);
  assert.equal(store.markCdkeyUsed({ accountId: account.id, code: 'B', usedAt: 150 }), true);
  assert.equal(store.markCdkeyUsed({ accountId: other.id, code: 'A', usedAt: 120 }), true);
  assert.deepEqual(store.usedCdkeys(account.id), [
    { code: 'B', usedAt: 150, message: '' },
    { code: 'A', usedAt: 100, message: 'ok' },
  ]);
  assert.deepEqual(store.usedCdkeys(other.id), [{ code: 'A', usedAt: 120, message: '' }]);
  store.deleteGameAccount(account.id);
  assert.deepEqual(store.usedCdkeys(account.id), [], 'used rows go with the account');
  assert.deepEqual(store.usedCdkeys(other.id), [{ code: 'A', usedAt: 120, message: '' }]);
  store.close();
});
