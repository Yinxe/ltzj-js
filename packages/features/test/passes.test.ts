import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityRewards, claimPass, GAME_TABLES, parseStageState, passRewards, stageCounts } from '../src/index.ts';
import type { GameResponse } from '@ltzj/protocol';
import type { PanelData } from '../src/index.ts';
import { okResponse } from './helpers.ts';

const NOW = Date.UTC(2026, 11, 28, 12);
const counts = stageCounts(GAME_TABLES, parseStageState('21-0'));
const data = (index: unknown, panels: PanelData, now = NOW) => ({ index, panels, counts, now });
const ok = (body: Record<string, unknown> = {}): GameResponse => okResponse(0, body) as unknown as GameResponse;

test('activityRewards: the active value is the sum of task counts times valuePerTime', () => {
  const index = { dailyTaskPo: { nums: '0-5,1-0,2-4,3-0,4-0,', flags: '1,1,0,0,0,' } };
  const activity = activityRewards(GAME_TABLES, index);
  assert.equal(activity.value, 50);
  assert.equal(activity.max, 100);
  assert.equal(activity.tasks.length, 5);
  assert.deepEqual(activity.tasks[0], {
    type: 0,
    name: '完成一次闯关模式',
    desc: '完成一次闯关模式',
    progress: 5,
    max: 5,
    value: 6,
  });
  assert.deepEqual(
    activity.stages.map((stage) => [stage.threshold, stage.state, stage.judgment.verdict]),
    [
      [20, 1, 'claimed'],
      [40, 1, 'claimed'],
      [60, 0, 'incomplete'],
      [80, 0, 'incomplete'],
      [100, 0, 'incomplete'],
    ],
  );
  assert.equal(activity.stages[2]?.judgment.reason, '活跃度 50/60');

  const ready = activityRewards(GAME_TABLES, {
    dailyTaskPo: { nums: '0-5,1-3,2-4,', flags: '1,0,0,0,0,' },
  });
  assert.equal(ready.value, 80);
  assert.deepEqual(
    ready.stages.map((stage) => stage.judgment.verdict),
    ['claimed', 'claimable', 'claimable', 'claimable', 'incomplete'],
  );
  assert.equal(ready.stages[0]?.rewards.includes('金币') || ready.stages[0]?.rewards.includes('×'), true);
  // 没有 index 的 dailyTaskPo 时，没有任何阶段会显示已领取或可领取
  const bare = activityRewards(GAME_TABLES, {});
  assert.equal(bare.value, 0);
  assert.equal(
    bare.stages.every((stage) => stage.judgment.verdict === 'unknown'),
    true,
  );
});

test('passRewards: monthly fund 月度基金 splits free / paid and keeps the server nodes', () => {
  const panels: PanelData = {
    DownCmdFundMonthlyInfo: {
      fundMonthly: {
        id: 27,
        num: 127,
        status: 0,
        nodes: [
          { id: 1, freeStatus: 1, status: 0 },
          { id: 2, freeStatus: 0, status: 0 },
        ],
      },
    },
  };
  const rewards = passRewards(GAME_TABLES, data({}, panels));
  const monthly = rewards.find((entry) => entry.kind === 'monthly');
  assert.ok(monthly);
  assert.equal(monthly.name, '月度基金');
  assert.equal(monthly.detail, '第27期 · 进度 127 · 未购买');
  assert.equal(monthly.levels.length, 21);
  const [l1, l2, l3] = monthly.levels;
  assert.ok(l1 && l2 && l3);
  assert.deepEqual(
    l1.cells.map((cell) => [cell.tier, cell.judgment.verdict]),
    [
      ['free', 'claimed'],
      ['ordinary', 'notPurchased'],
    ],
  );
  assert.equal(l2.unlocked, true);
  assert.equal(l2.cells[0]?.judgment.verdict, 'claimable');
  assert.equal(l2.cells[0]?.key, 'monthly:27:2');
  assert.equal(l2.cells[1]?.judgment.verdict, 'notPurchased');
  assert.equal(l3.unlocked, false);
  assert.equal(l3.cells[0]?.judgment.verdict, 'incomplete');
  assert.match(l3.cells[0]?.judgment.reason ?? '', /进度 127\//);
});

test('passRewards: 三体战令 has 免费 / 普通 / 高级 tiers and one quick claim', async () => {
  const panels: PanelData = {
    DownCmdFuelFundInfo: {
      activityId: 1,
      level: 2,
      cost: 500,
      freeGainLevel: 1,
      ordinaryGainLevel: 1,
      advancedGainLevel: 0,
      ordinaryBuy: true,
      advancedBuy: false,
    },
  };
  const fuelNow = Date.UTC(2026, 4, 10, 12);
  const rewards = passRewards(GAME_TABLES, data({}, panels, fuelNow));
  const fuel = rewards.find((entry) => entry.key === 'fuel:1');
  assert.ok(fuel);
  assert.equal(fuel.name, '漫游战令');
  assert.equal(fuel.active, true);
  assert.equal(fuel.levels.length, 30);
  const [l1, l2] = fuel.levels;
  assert.ok(l1 && l2);
  assert.deepEqual(
    l1.cells.map((cell) => [cell.tier, cell.judgment.verdict]),
    [
      ['free', 'claimed'],
      ['ordinary', 'claimed'],
      ['advanced', 'notPurchased'],
    ],
  );
  assert.deepEqual(
    l2.cells.map((cell) => cell.judgment.verdict),
    ['claimable', 'claimable', 'notPurchased'],
  );
  assert.deepEqual(
    fuel.claims.map((claim) => [claim.key, claim.judgment.verdict]),
    [['fuel:1', 'claimable']],
  );

  const sent: Array<[string, Record<string, unknown>]> = [];
  const results = await claimPass(GAME_TABLES, 'fuel:1', data({}, panels, fuelNow), async (cmd, input) => {
    sent.push([cmd, input]);
    return ok();
  });
  assert.equal(results.length, 1);
  assert.deepEqual(sent, [['UpCmdFuelFundGain', { nodes: [] }]]);
  // 已结束的战令无法再领取
  const ended = passRewards(GAME_TABLES, data({}, panels, NOW)).find((entry) => entry.key === 'fuel:1');
  assert.equal(ended?.active, false);
  assert.equal(ended?.claims[0]?.judgment.verdict, 'ended');
});

test('passRewards: catch-up fund nodes and tasks judge from server status and send quick claims', async () => {
  const panels: PanelData = {
    DownCmdCatchUpFundInfo: {
      funds: [
        {
          type: 0,
          phaseId: 1,
          progress: 5,
          status: 1,
          nodes: [
            { id: 1, freeStatus: 0, status: 0 },
            { id: 2, freeStatus: 1, status: 1 },
          ],
          tasks: [
            { taskId: 3000, progress: 1, status: 0, targetDetail: '' },
            { taskId: 3001, progress: 2, status: 1, targetDetail: '' },
            { taskId: 3002, progress: 1, status: 2, targetDetail: '' },
          ],
        },
      ],
    },
  };
  const rewards = passRewards(GAME_TABLES, data({}, panels));
  const pass = rewards.find((entry) => entry.key === 'catchUp:0:1');
  assert.ok(pass);
  assert.equal(pass.name, '装备追赶基金 · 第1期');
  assert.equal(pass.active, true);
  assert.equal(pass.levels.length, 21);
  assert.deepEqual(
    pass.levels[0]?.cells.map((cell) => cell.judgment.verdict),
    ['claimable', 'claimable'],
  );
  assert.deepEqual(
    pass.levels[1]?.cells.map((cell) => cell.judgment.verdict),
    ['claimed', 'claimed'],
  );
  assert.equal(pass.tasks.length, 3);
  assert.deepEqual(
    pass.tasks.map((task) => [task.id, task.judgment.verdict]),
    [
      [3000, 'claimable'],
      [3001, 'incomplete'],
      [3002, 'claimed'],
    ],
  );
  assert.deepEqual(
    pass.claims.map((claim) => [claim.key, claim.judgment.verdict]),
    [
      ['catchUp:0:1:nodes', 'claimable'],
      ['catchUp:0:1:tasks', 'claimable'],
    ],
  );

  const sent: Array<[string, Record<string, unknown>]> = [];
  const send = async (cmd: string, input: Record<string, unknown>) => {
    sent.push([cmd, input]);
    return ok();
  };
  await claimPass(GAME_TABLES, 'catchUp:0:1:nodes', data({}, panels), send);
  assert.deepEqual(sent[0], [
    'UpCmdCatchUpFundGain',
    {
      type: 0,
      phaseId: 1,
      nodes: [{ id: 1, freeBonus: true, bonus: true, options: [] }],
    },
  ]);
  await claimPass(GAME_TABLES, 'catchUp:0:1:tasks', data({}, panels), send);
  assert.deepEqual(sent[1], [
    'UpCmdCatchUpFundGainTask',
    {
      type: 0,
      phaseId: 1,
      tasks: [{ id: 3000, options: [] }],
    },
  ]);
});

test('passRewards: every pass stays within its unlock / activity window', () => {
  // 新手看到追赶基金处于锁定状态；5900 在 关卡 1 开启，而 5910 在 关卡 40 开启
  const rookiePanels: PanelData = {
    DownCmdCatchUpFundInfo: {
      funds: [
        {
          type: 0,
          phaseId: 2,
          progress: 0,
          status: 0,
          nodes: [{ id: 1, freeStatus: 0, status: 0 }],
          tasks: [],
        },
      ],
    },
  };
  const rookie = passRewards(GAME_TABLES, {
    index: {},
    panels: rookiePanels,
    now: NOW,
    counts: stageCounts(GAME_TABLES, parseStageState('0-5')),
  });
  const pass = rookie.find((entry) => entry.key === 'catchUp:0:2');
  assert.equal(pass?.active, false);
  assert.equal(pass?.levels[0]?.cells[0]?.judgment.verdict, 'locked');
});
