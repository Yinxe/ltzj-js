import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GAME_TABLES,
  parseStageState,
  SOLO_TOWER_DAILY_BEACON_ID,
  SOLO_TOWER_SWEEP_MAX_TIMES,
  soloTowerView,
  stageCounts,
  SYSTEM_UNLOCK,
  systemLock,
} from '../src/index.ts';

const NOW = Date.UTC(2026, 11, 28, 12);

function index(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    playerPo: { stageState: '15-7' },
    items: [],
    actionAwards: [],
    ...overrides,
  };
}

function ticketItem(count: number): Record<string, unknown> {
  return { id: 1, type: 14, sd_id: 131, quality: 500, level: 0, count };
}

test('soloTowerView: locked below 关卡 112, loaded from DownCmdSoloTowerInfo, supply gate and reward', () => {
  const locked = soloTowerView(
    GAME_TABLES,
    index({ playerPo: { stageState: '6-0' }, actionAwards: [{ actionId: SOLO_TOWER_DAILY_BEACON_ID, status: 0 }] }),
    {},
    NOW,
  );
  assert.equal(locked.unlocked, false);
  assert.equal(locked.loaded, false);
  assert.equal(locked.dailyBeacon.judgment.verdict, 'locked');
  assert.match(locked.dailyBeacon.judgment.reason ?? '', /通过关卡112后开启/);
  assert.equal(locked.supply.available, false);

  const noInfo = soloTowerView(GAME_TABLES, index({ items: [ticketItem(5)] }), {}, NOW);
  assert.equal(noInfo.unlocked, true);
  assert.equal(noInfo.loaded, false);
  assert.equal(noInfo.supply.available, false);
  assert.match(noInfo.supply.reason ?? '', /还没有逐星长阶数据/);

  const lockedLevel = soloTowerView(
    GAME_TABLES,
    index({ items: [ticketItem(5)] }),
    { DownCmdSoloTowerInfo: { maxStageLevel: 29, drawnStageLevel: 29 } },
    NOW,
  );
  assert.equal(lockedLevel.loaded, true);
  assert.equal(lockedLevel.sweepUnlocked, false);
  assert.equal(lockedLevel.supply.available, false);
  assert.match(lockedLevel.supply.reason ?? '', /通过第 30 阶后开启逐星补给/);

  const ready = soloTowerView(
    GAME_TABLES,
    index({
      items: [ticketItem(5)],
      actionAwards: [{ actionId: SOLO_TOWER_DAILY_BEACON_ID, status: 0 }],
    }),
    { DownCmdSoloTowerInfo: { maxStageLevel: 30, drawnStageLevel: 30 } },
    NOW,
  );
  assert.equal(ready.loaded, true);
  assert.equal(ready.currentLevel, 30);
  assert.equal(ready.levelCount, 500);
  assert.equal(ready.isLastLevel, false);
  assert.equal(ready.sweepUnlocked, true);
  assert.equal(ready.ticketCount, 5);
  assert.equal(ready.ticketLimit, 100);
  assert.equal(ready.ticketFull, false);
  assert.equal(ready.supply.available, true);
  assert.equal(ready.supply.maxTimes, SOLO_TOWER_SWEEP_MAX_TIMES);
  assert.deepEqual(ready.sweepRewardItems, GAME_TABLES.soloTower.sweepRewards[30]);
  assert.equal(ready.dailyBeacon.status, 0);
  assert.equal(ready.dailyBeacon.judgment.verdict, 'claimable');
});

test('soloTowerView: full tickets block the daily beacon and prompt for supply exchange', () => {
  const full = soloTowerView(
    GAME_TABLES,
    index({
      items: [ticketItem(105)],
      actionAwards: [{ actionId: SOLO_TOWER_DAILY_BEACON_ID, status: 0 }],
    }),
    { DownCmdSoloTowerInfo: { maxStageLevel: 30, drawnStageLevel: 30 } },
    NOW,
  );
  assert.equal(full.ticketFull, true);
  assert.equal(full.dailyBeacon.judgment.verdict, 'limit');
  assert.match(full.dailyBeacon.judgment.reason ?? '', /请先兑换逐星补给/);
  assert.equal(full.supply.available, true);
  assert.equal(full.supply.maxTimes, 5);

  const claimed = soloTowerView(
    GAME_TABLES,
    index({ items: [ticketItem(0)], actionAwards: [{ actionId: SOLO_TOWER_DAILY_BEACON_ID, status: 1 }] }),
    { DownCmdSoloTowerInfo: { maxStageLevel: 30, drawnStageLevel: 30 } },
    NOW,
  );
  assert.equal(claimed.dailyBeacon.status, 1);
  assert.equal(claimed.dailyBeacon.judgment.verdict, 'claimed');
  assert.equal(claimed.supply.available, false);
  assert.match(claimed.supply.reason ?? '', /逐星信标不足/);
});

test('soloTowerView: the last level disables supply, and maxTimes follows held tickets', () => {
  const last = soloTowerView(
    GAME_TABLES,
    index({ items: [ticketItem(5)] }),
    { DownCmdSoloTowerInfo: { maxStageLevel: 500, drawnStageLevel: 500 } },
    NOW,
  );
  assert.equal(last.isLastLevel, true);
  assert.equal(last.supply.available, false);
  assert.deepEqual(last.sweepRewardItems, GAME_TABLES.soloTower.sweepRewards.at(-1));

  const few = soloTowerView(
    GAME_TABLES,
    index({ items: [ticketItem(3)] }),
    { DownCmdSoloTowerInfo: { maxStageLevel: 30, drawnStageLevel: 30 } },
    NOW,
  );
  assert.equal(few.supply.maxTimes, 3);

  const missing = soloTowerView(
    GAME_TABLES,
    index(),
    { DownCmdSoloTowerInfo: { maxStageLevel: 30, drawnStageLevel: 30 } },
    NOW,
  );
  assert.equal(missing.supply.available, false);
  assert.equal(missing.supply.maxTimes, 0);
  assert.equal(missing.dailyBeacon.status, -1);
  assert.equal(missing.dailyBeacon.judgment.verdict, 'unknown');
});

test('soloTower unlock uses the same SystemUnlock row as the daily beacon', () => {
  const counts = stageCounts(GAME_TABLES, parseStageState('15-7'));
  assert.equal(systemLock(GAME_TABLES, SYSTEM_UNLOCK.SoloTower, counts).locked, false);
  assert.equal(GAME_TABLES.soloTower.sweepUnlockLevel, 30);
  assert.equal(GAME_TABLES.soloTower.sweepRewards.length, 500);
});
