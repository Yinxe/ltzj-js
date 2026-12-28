import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createLogger,
  convertStringToTimestamp,
  filterNotices,
  memorySink,
  NOTICE_CHANNEL,
  Notices,
  type NoticeEntry,
} from '../src/index.ts';
import type { Fetch } from '@ltzj/protocol';
import { flush, responseBytes } from './helpers.ts';

const entry = (overrides: Partial<NoticeEntry>): NoticeEntry => ({
  title: 't',
  content: 'c',
  channel: -1,
  device: -1,
  type: 1,
  tab: 0,
  version: 1,
  ...overrides,
});

test('config dates are server time, UTC+8', () => {
  assert.equal(convertStringToTimestamp('2024-09-11 00:00:00'), Date.UTC(2024, 8, 10, 16, 0, 0) / 1000);
  assert.equal(convertStringToTimestamp('2024-09-11 08:30'), Date.UTC(2024, 8, 11, 0, 30, 0) / 1000);
  assert.equal(
    convertStringToTimestamp('2024-09-11'),
    Date.UTC(2024, 8, 10, 16, 0, 0) / 1000,
    'no time part means midnight',
  );
  assert.equal(convertStringToTimestamp(''), 0);
  assert.equal(convertStringToTimestamp('x'), 0);
  assert.equal(convertStringToTimestamp(undefined), 0);
});

test('filterNotices: channel, device and time window, with the timestamps filled in', () => {
  const now = Date.UTC(2026, 5, 15);
  const list = [
    entry({ title: 'all, no window' }),
    entry({ title: 'app only', channel: NOTICE_CHANNEL.App }),
    entry({ title: 'wechat only', channel: NOTICE_CHANNEL.Wechat }),
    entry({ title: 'ios only', device: 1 }),
    entry({ title: 'not yet', startDate: '2027-01-01 00:00:00' }),
    entry({ title: 'over', endDate: '2026-01-01 00:00:00' }),
    entry({ title: 'running', startDate: '2026-06-01 00:00:00', endDate: '2126-01-01 00:00:00' }),
  ];
  const shown = filterNotices(structuredClone(list), { now });
  assert.deepEqual(
    shown.map((n) => n.title),
    ['all, no window', 'app only', 'running'],
  );
  const running = shown.find((n) => n.title === 'running')!;
  assert.equal(running.startTimestamp, Date.UTC(2026, 4, 31, 16, 0, 0));
  assert.equal(running.endTimestamp, Date.UTC(2125, 11, 31, 16, 0, 0));
  assert.deepEqual(
    filterNotices(structuredClone(list), { now, channel: NOTICE_CHANNEL.Wechat, device: 1 }).map((n) => n.title),
    ['all, no window', 'wechat only', 'ios only', 'running'],
  );
});

test('Notices.fetch gets the CDN json and shows what getCurrentNews would', async () => {
  const calls: string[] = [];
  const fetchImpl: Fetch = async (input) => {
    calls.push(String(input));
    return new Response(
      JSON.stringify([
        {
          title: 'app',
          content: 'x',
          channel: 1,
          device: -1,
          startDate: '2020-01-01 00:00:00',
          endDate: '2124-10-30 00:00:00',
          type: 1,
          tab: 0,
          version: 7,
        },
        { title: 'douyin', content: 'y', channel: 2, device: -1, type: 1, tab: 0, version: 1 },
      ]),
      { status: 200 },
    );
  };
  const memory = memorySink();
  const notices = new Notices(createLogger({ sinks: [memory] }), { fetch: fetchImpl });
  const result = await notices.fetch({ now: 1_700_000_000_000 });
  assert.deepEqual(calls, ['https://wxmini-cdn.jj5agame.com/clover/notice/cfg_news_news.json?t=1700000000000']);
  assert.deepEqual(
    result.shown.map((n) => n.title),
    ['app'],
  );
  assert.equal(result.all.length, 2);
  assert.equal(result.source, 'cdn');
  await flush();
  const record = memory.records().find((r) => r.event === 'notices');
  assert.equal(record?.message, 'notices: 1 of 2 shown (cdn)');
});

test('Notices.fetch falls back to the config table when the CDN fails, or throws without one', async () => {
  const failing: Fetch = async () => new Response('nope', { status: 404 });
  const notices = new Notices(createLogger(), { fetch: failing });
  await assert.rejects(notices.fetch(), /HTTP 404/);
  const fallback = [entry({ title: 'from excel.news' })];
  const result = await notices.fetch({ fallback });
  assert.equal(result.source, 'fallback');
  assert.deepEqual(result.shown, fallback);
});

test('responseBytes helper tags a response for the stub ns', () => {
  assert.equal(responseBytes({ a: 1 }).bytes[0], 0x52);
});
