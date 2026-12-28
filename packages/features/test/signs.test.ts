import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applySignClaim,
  claimSign,
  GAME_TABLES,
  parseStageState,
  signClaimable,
  signJudgement,
  signViews,
  stageCounts,
} from '../src/index.ts';
import type { DailyClaimResult, PanelData } from '../src/index.ts';
import type { GameResponse } from '@ltzj/protocol';

const NOW = Date.UTC(2026, 11, 28, 12);
const veteran = stageCounts(GAME_TABLES, parseStageState('15-7'));
const rookie = stageCounts(GAME_TABLES, parseStageState('0-5'));

const panels = (overrides: Partial<PanelData> = {}): PanelData => ({
  DownCmdNewbieBonusInfo: { days: 2, gainDays: [1] },
  DownCmdDailyBonusInfo: {
    days: 2,
    gainDays: [1],
    totalDays: 8,
    curTotalDays: 12,
    totalPeriodSize: 10,
    gainTotalDays: [],
  },
  ...overrides,
});

const recorder = (answers: Record<string, Record<string, unknown>> = {}) => {
  const calls: Array<{ cmd: string; input: Record<string, unknown> }> = [];
  const send = async (cmd: string, input: Record<string, unknown>): Promise<GameResponse> => {
    calls.push({ cmd, input });
    const head = { success: true, state: 0, timestamp: NOW } as GameResponse['head'];
    return { head, ...structuredClone(answers[cmd] ?? {}) } as GameResponse;
  };
  return { send, calls };
};

test('sign tables: 新手 7 天、每日 7 天与 5 个累计宝箱', () => {
  assert.deepEqual(
    GAME_TABLES.signs.newbie.map((row) => row.day),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    GAME_TABLES.signs.daily.map((row) => row.day),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    GAME_TABLES.signs.dailyTotal.map((row) => row.day),
    [2, 4, 6, 8, 10],
  );
  assert.equal(GAME_TABLES.signs.newbie[0]?.rewards.length, 1);
  assert.equal(
    GAME_TABLES.signs.dailyTotal.every((row) => row.rewards.length > 0),
    true,
  );
});

test('signViews: 新手与每日签到按 days / gainDays 判定，累计宝箱按本地天数换算', () => {
  const signs = signViews(GAME_TABLES, panels(), veteran);
  assert.equal(signs.newbie.claimDays.includes(2), true);
  assert.deepEqual(
    signs.newbie.days.map((day) => [day.day, day.judgment.verdict]),
    [
      [1, 'claimed'],
      [2, 'claimable'],
      [3, 'incomplete'],
      [4, 'incomplete'],
      [5, 'incomplete'],
      [6, 'incomplete'],
      [7, 'incomplete'],
    ],
  );
  assert.equal(signs.newbie.judgment.verdict, 'claimable');
  assert.equal(signs.newbie.detail, '第 2 天 · 已领 1/7 天');
  assert.deepEqual(signs.daily.claimDays, [2]);
  assert.equal(signs.daily.judgment.verdict, 'claimable');
  // offset = curTotalDays - totalPeriodSize = 2；宝箱天数为 4,6,8,10,12；totalDays = 8
  assert.deepEqual(
    signs.total.chests.map((chest) => [chest.day, chest.judgment.verdict]),
    [
      [4, 'claimable'],
      [6, 'claimable'],
      [8, 'claimable'],
      [10, 'incomplete'],
      [12, 'incomplete'],
    ],
  );
  assert.equal(signs.total.detail, '累计登录 8 天');
  assert.equal(signs.total.curTotalDays, 12);
  assert.equal(signs.total.totalPeriodSize, 10);

  // 全部已领
  const done = signViews(
    GAME_TABLES,
    panels({
      DownCmdNewbieBonusInfo: { days: 7, gainDays: [1, 2, 3, 4, 5, 6, 7] },
      DownCmdDailyBonusInfo: {
        days: 7,
        gainDays: [1, 2, 3, 4, 5, 6, 7],
        totalDays: 8,
        curTotalDays: 12,
        totalPeriodSize: 10,
        gainTotalDays: [4, 6, 8],
      },
    }),
    veteran,
  );
  assert.equal(done.newbie.judgment.verdict, 'claimed');
  assert.equal(done.daily.judgment.verdict, 'claimed');
  assert.equal(
    done.total.chests.every((chest) => chest.judgment.verdict !== 'claimable'),
    true,
  );

  // 没有签到记录（账号面板 days / totalDays / curTotalDays 都为 0）：宝箱不能得到负数天数，也不能领取
  const empty = signViews(
    GAME_TABLES,
    panels({
      DownCmdNewbieBonusInfo: { days: 0, gainDays: [] },
      DownCmdDailyBonusInfo: {
        days: 0,
        gainDays: [],
        totalDays: 0,
        curTotalDays: 0,
        totalPeriodSize: 10,
        gainTotalDays: [],
      },
    }),
    veteran,
  );
  assert.deepEqual(
    empty.total.chests.map((chest) => [chest.day, chest.judgment.verdict]),
    [
      [2, 'incomplete'],
      [4, 'incomplete'],
      [6, 'incomplete'],
      [8, 'incomplete'],
      [10, 'incomplete'],
    ],
  );
  assert.equal(empty.daily.judgment.verdict, 'incomplete');
  assert.equal(signClaimable(empty, { kind: 'total', day: 2 }), false);

  // 未解锁（关卡 0-5）与缺少面板
  const locked = signViews(GAME_TABLES, panels(), rookie);
  assert.equal(locked.newbie.judgment.verdict, 'locked');
  assert.equal(locked.daily.judgment.verdict, 'locked');
  assert.equal(
    locked.total.chests.every((chest) => chest.judgment.verdict === 'locked'),
    true,
  );
  const missing = signViews(GAME_TABLES, {}, veteran);
  assert.equal(missing.newbie.judgment.verdict, 'unknown');
  assert.equal(missing.daily.judgment.verdict, 'unknown');
  assert.equal(
    missing.total.chests.every((chest) => chest.judgment.verdict === 'unknown'),
    true,
  );
});

test('claimSign sends the SignMgr requests, and applySignClaim updates the stored panels', async () => {
  const base = panels();
  const data = { panels: base, counts: veteran };
  const signs = signViews(GAME_TABLES, base, veteran);
  assert.equal(signClaimable(signs, { kind: 'newbie' }), true);
  assert.equal(signJudgement(signs, { kind: 'daily' }).verdict, 'claimable');
  assert.equal(signClaimable(signs, { kind: 'total', day: 4 }), true);
  assert.equal(signClaimable(signs, { kind: 'total', day: 10 }), false);

  const calls = recorder({
    UpCmdGainNewbieBonus: { days: 2, gainDays: [1, 2] },
    UpCmdGainDailyBonus: {
      days: 2,
      gainDays: [1, 2],
      totalDays: 8,
      curTotalDays: 12,
      totalPeriodSize: 10,
      gainTotalDays: [],
    },
    UpCmdGainTotalDailyBonus: {
      days: 2,
      gainDays: [1, 2],
      totalDays: 8,
      curTotalDays: 12,
      totalPeriodSize: 10,
      gainTotalDays: [4],
    },
  });
  const newbieResults: DailyClaimResult[] = await claimSign(GAME_TABLES, { kind: 'newbie' }, data, calls.send);
  const dailyResults = await claimSign(GAME_TABLES, { kind: 'daily' }, data, calls.send);
  const chestResults = await claimSign(GAME_TABLES, { kind: 'total', day: 4 }, data, calls.send);
  assert.deepEqual(calls.calls, [
    { cmd: 'UpCmdGainNewbieBonus', input: { days: [2] } },
    { cmd: 'UpCmdGainDailyBonus', input: { days: [2] } },
    { cmd: 'UpCmdGainTotalDailyBonus', input: { day: 4 } },
  ]);
  applySignClaim({ kind: 'newbie' }, newbieResults, base);
  applySignClaim({ kind: 'daily' }, dailyResults, base);
  applySignClaim({ kind: 'total', day: 4 }, chestResults, base);
  assert.deepEqual(base.DownCmdNewbieBonusInfo, { days: 2, gainDays: [1, 2] });
  assert.deepEqual(base.DownCmdDailyBonusInfo, {
    days: 2,
    gainDays: [1, 2],
    totalDays: 8,
    curTotalDays: 12,
    totalPeriodSize: 10,
    gainTotalDays: [4],
  });
  const after = signViews(GAME_TABLES, base, veteran);
  assert.equal(after.newbie.judgment.verdict, 'claimed');
  assert.equal(after.daily.judgment.verdict, 'claimed');
  assert.deepEqual(
    after.total.chests.filter((chest) => chest.judgment.verdict === 'claimable').map((chest) => chest.day),
    [6, 8],
  );

  // 不可领取的 key 不发送请求
  const bad = recorder();
  await assert.rejects(claimSign(GAME_TABLES, { kind: 'total', day: 10 }, { panels: base, counts: veteran }, bad.send));
  assert.deepEqual(bad.calls, []);
});
