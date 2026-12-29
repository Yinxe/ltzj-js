// 扫荡视图与快照应用：普通/英雄关卡扫荡（UpCmdSweep）与 BOSS 模式扫荡（UpCmdBossSweep）
// 的客户端条件、消耗计算与本地快照更新。

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyBossSweep,
  applyPeriodSweep,
  applyStageSweep,
  bossSweepCost,
  GAME_TABLES,
  periodSweepCost,
  sweepView,
} from '../src/index.ts';

const NOW = Date.UTC(2026, 11, 29, 12);
const SWEEP_CARD_ID = 999001;

function indexFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    playerPo: { m1: 5000, m2: 300, energy: 100, stageState: '8-2', vipLevel: 9, pack_used: 10, pack_capability: 200 },
    bossPkCost1: '20,30,50,100,',
    items: [{ id: SWEEP_CARD_ID, sd_id: 1, type: 14, quality: 100, level: 0, count: 3 }],
    ...overrides,
  };
}

function panelsFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    // 普通模式：进度 8-2，8-0/8-1/8-2 已三星；8-1 今日打了 4 次（上限 4，VIP 无 storyHard）
    DownCmdBattleArray: {
      battleArrayPo: {
        battle_array: 8,
        b_location: 2,
        unlockId: 8,
        stars: '#8,0-3#8,1-3#8,2-2',
        nums: '#8,1-4',
      },
    },
    // 英雄模式：进度 4-1，4-1 已三星、今日已打 1 次（上限 1 + VIP heroBoss 1 = 2）
    DownCmdHeroPkData: {
      unlock: 4,
      stage: 4,
      subStage: 1,
      stars: [
        { stageId: 4, subStageId: 0, star: 3 },
        { stageId: 4, subStageId: 1, star: 3 },
      ],
      nums: [{ stageId: 4, subStageId: 1, dailyNum: 1 }],
    },
    // BOSS：战机关卡 0 的简单（未通关）、普通（已通关）、极难（已通关但自选奖励未选）
    DownCmdBossPkData: {
      dailyNum: 2,
      dailyBuyNum: 4,
      finished: [
        { id: 0, subId: 1 },
        { id: 0, subId: 3 },
      ],
      nums: [
        { id: 0, subId: 0, remains: 8 },
        { id: 0, subId: 1, remains: 5 },
        { id: 0, subId: 2, remains: 3 },
        { id: 0, subId: 3, remains: 3 },
        { id: 0, subId: 4, remains: 1 },
      ],
    },
    DownCmdBattleOptionPrizeInfo: {
      infos: [
        // 极难（sub3）需要 3 个选项，这里只选了 2 个
        {
          mode: 2,
          stageId: 0,
          subStageId: 3,
          prizeUpIndex: 0,
          optionPrizes: [
            { prizeIndex: 1, optionIndex: 0 },
            { prizeIndex: 2, optionIndex: 1 },
          ],
        },
      ],
    },
    // 活动关卡：陨石陷阱（id 0）今日开放、剩余 2 次、已通关简单/极难；激光迷宫（id 1）今日关闭；导弹猎场（id 2）开放但次数 0
    DownCmdPeriodPkData: {
      nums: [
        { id: 0, remains: 2, isOpen: true },
        { id: 1, remains: 2, isOpen: false },
        { id: 2, remains: 0, isOpen: true },
      ],
      finished: [
        { id: 0, subId: 0 },
        { id: 0, subId: 3 },
        { id: 2, subId: 0 },
      ],
    },
    ...overrides,
  };
}

test('sweepView: normal/hero stages follow the client gates and sorting', () => {
  const view = sweepView(GAME_TABLES, indexFixture(), panelsFixture(), NOW);
  assert.equal(view.card.count, 3);
  assert.equal(view.card.need, 1);
  assert.equal(view.card.itemId, SWEEP_CARD_ID);
  assert.equal(view.normal.unlocked, true);
  assert.equal(view.normal.sweepUnlocked, true);
  assert.equal(view.hero.unlocked, true);

  const normal = view.normal.stages;
  assert.ok(normal.length > 0);
  // 可扫荡的关卡排在前面；8-0 / 8-1 三星，8-2 只有 2 星
  assert.equal(normal[0]?.stageId, 8);
  assert.equal(normal[0]?.subStageId, 0, '剩余次数 > 0 的 8-0 排在次数已用完的 8-1 前');
  assert.equal(normal[0]?.sweep.available, true);
  assert.equal(normal[0]?.remainTimes, 9999, 'limitNum<0 视为不限');
  assert.equal(normal[0]?.sweep.reason, undefined);
  const s81 = normal.find((stage) => stage.stageId === 8 && stage.subStageId === 1);
  assert.equal(s81?.stars, 3);
  assert.equal(s81?.remainTimes, 0, '8-1 上限 4、今日 4 次，已用完');
  assert.equal(s81?.sweep.available, false);
  assert.match(s81?.sweep.reason ?? '', /次数/);
  const s82 = normal.find((stage) => stage.stageId === 8 && stage.subStageId === 2);
  assert.equal(s82?.stars, 2);
  assert.equal(s82?.sweep.available, false);
  assert.match(s82?.sweep.reason ?? '', /三星/);
  assert.equal(view.normal.sweepable, 1);
  // 8-3 在进度 8-2 之后，不在列表里
  assert.equal(
    normal.some((stage) => stage.stageId === 8 && stage.subStageId === 3),
    false,
  );

  const hero = view.hero.stages;
  const h41 = hero.find((stage) => stage.stageId === 4 && stage.subStageId === 1);
  assert.equal(h41?.sweep.available, true);
  assert.equal(h41?.remainTimes, 1, '英雄关卡上限 1 + VIP HeroModeCostTimesAdd 1 - 今日 1 次');
  assert.equal(h41?.energyCost, 20);
});

test('sweepView: locks, cards, energy and bag full gate the stages', () => {
  // 新手进度：扫荡（关卡 24）与英雄快速扫荡入口未开
  const rookie = sweepView(
    GAME_TABLES,
    indexFixture({ playerPo: { m1: 5000, m2: 300, energy: 100, stageState: '2-0', vipLevel: 0 } }),
    panelsFixture({
      DownCmdBattleArray: {
        battleArrayPo: { battle_array: 2, b_location: 0, unlockId: 2, stars: '#2,0-3', nums: '#' },
      },
      DownCmdHeroPkData: { unlock: 0, stage: 0, subStage: 0, stars: [], nums: [] },
    }),
    NOW,
  );
  assert.equal(rookie.normal.unlocked, false, 'QuickSweepNormal 需要关卡 64');
  assert.match(rookie.normal.lockReason ?? '', /64/);
  assert.equal(rookie.normal.sweepUnlocked, false);
  assert.match(rookie.normal.sweepLockReason ?? '', /24/);
  assert.equal(rookie.normal.sweepable, 0);
  assert.equal(rookie.hero.unlocked, false);
  assert.match(rookie.hero.lockReason ?? '', /英雄/);

  const noCard = sweepView(GAME_TABLES, indexFixture({ items: [] }), panelsFixture(), NOW);
  assert.equal(noCard.card.count, 0);
  assert.equal(noCard.normal.sweepable, 0);
  assert.match(noCard.normal.stages[0]?.sweep.reason ?? '', /扫荡卡/);

  const tired = sweepView(
    GAME_TABLES,
    indexFixture({ playerPo: { m1: 5000, m2: 300, energy: 0, stageState: '8-2', vipLevel: 9 } }),
    panelsFixture(),
    NOW,
  );
  assert.equal(tired.normal.sweepable, 0);
  assert.match(tired.normal.stages[0]?.sweep.reason ?? '', /体力不足/);

  const full = sweepView(
    GAME_TABLES,
    indexFixture({
      playerPo: {
        m1: 5000,
        m2: 300,
        energy: 100,
        stageState: '8-2',
        vipLevel: 9,
        pack_used: 200,
        pack_capability: 200,
      },
    }),
    panelsFixture(),
    NOW,
  );
  assert.equal(full.bagFull, true);
  assert.equal(full.normal.sweepable, 0);
  assert.match(full.normal.stages[0]?.sweep.reason ?? '', /背包已满/);
});

test('sweepView: BOSS sweep requires privilege, pass, option prizes, tickets and coins', () => {
  const locked = sweepView(GAME_TABLES, indexFixture(), panelsFixture(), NOW);
  assert.equal(locked.boss.privilege, false);
  assert.match(locked.boss.privilegeReason ?? '', /特权卡/);
  assert.equal(
    locked.boss.stages.every((stage) => !stage.sweep.available),
    true,
  );
  assert.match(locked.boss.stages[0]?.sweep.reason ?? '', /特权卡/);

  const panels = panelsFixture({
    DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: true }] },
  });
  // 关卡进度 12-0（通过关卡 96）解锁全部 5 个 BOSS 难度（最高需要通过关卡 92）
  const veteran = indexFixture({
    playerPo: { m1: 5000, m2: 300, energy: 100, stageState: '12-0', vipLevel: 9 },
  });
  const veteranPanels = {
    ...panels,
    DownCmdBattleArray: {
      battleArrayPo: { battle_array: 12, b_location: 0, unlockId: 12, stars: '#8,0-3', nums: '#' },
    },
  };
  const unlocked = sweepView(GAME_TABLES, veteran, veteranPanels, NOW);
  assert.equal(unlocked.boss.privilege, true);
  assert.equal(unlocked.boss.unlocked, true);
  assert.deepEqual(unlocked.boss.ticketBuyPrices, [20, 30, 50, 100], 'bossPkCost1 解析到价格表');
  assert.equal(unlocked.boss.ticketNextPrice, 20, '每日可买 4 次时下一张为 20 钻');
  assert.equal(unlocked.boss.ticketCount, 2);
  assert.equal(unlocked.boss.ticketBuyCount, 4);

  const simple = unlocked.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 0);
  assert.ok(simple);
  assert.equal(simple.unlocked, true);
  assert.equal(simple.passed, false);
  assert.equal(simple.sweep.available, false);
  assert.equal(simple.sweep.reason, '通关后才能扫荡');
  assert.equal(simple.maxCount, 6);

  const normal = unlocked.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 1);
  assert.ok(normal);
  assert.equal(normal.passed, true);
  assert.equal(normal.sweep.available, true);
  assert.equal(normal.maxCount, 5, 'min(剩余 5, 免费券 2 + 可买 4)');
  assert.equal(normal.weekly, false);

  const hard = unlocked.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 3);
  assert.ok(hard);
  assert.equal(hard.optionPrizeBlocked, true);
  assert.equal(hard.sweep.available, false);
  assert.match(hard.sweep.reason ?? '', /自选奖励/);

  const nightmare = unlocked.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 4);
  assert.ok(nightmare);
  assert.equal(nightmare.weekly, true);
  assert.equal(nightmare.unlocked, true);
  assert.equal(nightmare.passed, false);
  assert.equal(nightmare.maxCount, 1, '周刷新难度一次只能扫荡 1 次');

  // VIP/关卡进度不足：把 stageState 降到 2-0（BOSS 模式未开）
  const early = sweepView(
    GAME_TABLES,
    indexFixture({ playerPo: { m1: 5000, m2: 300, energy: 100, stageState: '2-0', vipLevel: 0 } }),
    {
      ...panels,
      DownCmdBattleArray: {
        battleArrayPo: { battle_array: 2, b_location: 0, unlockId: 2, stars: '#2,0-3', nums: '#' },
      },
    },
    NOW,
  );
  assert.equal(early.boss.unlocked, false);
  assert.match(early.boss.lockReason ?? '', /32/);
  assert.equal(
    early.boss.stages.every((stage) => !stage.sweep.available),
    true,
  );

  // 没有挑战券
  const noTicket = sweepView(
    GAME_TABLES,
    indexFixture(),
    panelsFixture({
      DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: true }] },
      DownCmdBossPkData: {
        dailyNum: 0,
        dailyBuyNum: 0,
        finished: [{ id: 0, subId: 1 }],
        nums: [{ id: 0, subId: 1, remains: 5 }],
      },
    }),
    NOW,
  );
  const noTicketStage = noTicket.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 1);
  assert.equal(noTicketStage?.sweep.available, false);
  assert.match(noTicketStage?.sweep.reason ?? '', /挑战券/);

  // 金币不足：简单难度每次 500 金币
  const poor = sweepView(
    GAME_TABLES,
    indexFixture({ playerPo: { m1: 100, m2: 300, energy: 100, stageState: '8-2', vipLevel: 9 } }),
    panelsFixture({
      DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: true }] },
    }),
    NOW,
  );
  const poorStage = poor.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 1);
  assert.equal(poorStage?.sweep.available, false);
  assert.match(poorStage?.sweep.reason ?? '', /金币不足/);
});

test('bossSweepCost and apply helpers update the snapshot like the client', () => {
  const index = indexFixture();
  const panels = panelsFixture();
  const cost = bossSweepCost(GAME_TABLES, index, panels, 0, 1, 3);
  assert.deepEqual(cost, { coin: 3000, ticketsUsed: 2, buyUsed: 1, diamond: 20 });
  const big = bossSweepCost(GAME_TABLES, index, panels, 0, 1, 5);
  assert.deepEqual(big, { coin: 5000, ticketsUsed: 2, buyUsed: 3, diamond: 100 });

  applyBossSweep(index, panels, 0, 1, 2, bossSweepCost(GAME_TABLES, index, panels, 0, 1, 2));
  const po = index.playerPo as Record<string, unknown>;
  assert.equal(po.m1, 3000, '5000 - 500×2');
  assert.equal(po.m2, 300);
  const bossPanel = panels.DownCmdBossPkData as { dailyNum: number; dailyBuyNum: number; nums: unknown[] };
  assert.equal(bossPanel.dailyNum, 0);
  assert.equal(bossPanel.dailyBuyNum, 4);
  const row = (bossPanel.nums as Array<Record<string, unknown>>).find((entry) => entry.id === 0 && entry.subId === 1);
  assert.equal(row?.remains, 3);

  const energyPo = indexFixture();
  const stagePanels = panelsFixture();
  applyStageSweep(GAME_TABLES, energyPo, stagePanels, 'normal', 8, 0);
  assert.equal((energyPo.playerPo as Record<string, unknown>).energy, 95, '8-0 体力 5');
  const items = energyPo.items as Array<Record<string, unknown>>;
  assert.equal(items[0]?.count, 2);
  const battle = (stagePanels.DownCmdBattleArray as { battleArrayPo: { nums: string } }).battleArrayPo;
  assert.match(battle.nums, /8,0-1/);
  assert.match(battle.nums, /8,1-4/);

  applyStageSweep(GAME_TABLES, energyPo, stagePanels, 'normal', 8, 1);
  assert.match((stagePanels.DownCmdBattleArray as { battleArrayPo: { nums: string } }).battleArrayPo.nums, /8,1-5/);
});

test('sweepView: period (activity) sweep follows open/pass/unlock/privilege and energy rules', () => {
  const index = indexFixture();
  const panels = panelsFixture({ DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: true }] } });
  const view = sweepView(GAME_TABLES, index, panels, NOW);
  assert.equal(view.period.unlocked, true);
  assert.equal(view.period.privilege, true);
  const simple = view.period.stages.find((stage) => stage.stageId === 0 && stage.subId === 0);
  assert.ok(simple);
  assert.equal(simple.open, true);
  assert.equal(simple.passed, true);
  assert.equal(simple.unlocked, true);
  assert.equal(simple.energyCost, 10);
  assert.equal(simple.leftTimes, 2);
  assert.equal(simple.sweep.available, true);
  assert.equal(simple.maxCount, 2, '剩余 2 次、体力 100 足够 10 次以上');
  assert.equal(simple.name, '陨石陷阱 · 简单');

  const normal = view.period.stages.find((stage) => stage.stageId === 0 && stage.subId === 1);
  assert.equal(normal?.passed, false);
  assert.equal(normal?.sweep.available, false);
  assert.equal(normal?.sweep.reason, '通关后才能扫荡');

  const hardest = view.period.stages.find((stage) => stage.stageId === 0 && stage.subId === 3);
  assert.equal(hardest?.passed, true);
  assert.equal(hardest?.sweep.available, false);
  assert.match(hardest?.sweep.reason ?? '', /88/);

  const closed = view.period.stages.find((stage) => stage.stageId === 1 && stage.subId === 0);
  assert.equal(closed?.open, false);
  assert.match(closed?.sweep.reason ?? '', /未开放/);

  const empty = view.period.stages.find((stage) => stage.stageId === 2 && stage.subId === 0);
  assert.match(empty?.sweep.reason ?? '', /次数/);

  // 无特权卡时活动模式不可扫荡
  const noPrivilege = sweepView(GAME_TABLES, index, panelsFixture(), NOW);
  assert.equal(noPrivilege.period.privilege, false);
  assert.match(noPrivilege.period.stages[0]?.sweep.reason ?? '', /特权卡/);

  // 导弹猎场（id 2）不受背包已满影响；其他关卡受
  const fullPanels = panelsFixture({
    DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: true }] },
    DownCmdPeriodPkData: {
      nums: [
        { id: 0, remains: 2, isOpen: true },
        { id: 2, remains: 2, isOpen: true },
      ],
      finished: [
        { id: 0, subId: 0 },
        { id: 2, subId: 0 },
      ],
    },
  });
  const fullIndex = indexFixture({
    playerPo: { m1: 5000, m2: 300, energy: 100, stageState: '8-2', vipLevel: 0, pack_used: 200, pack_capability: 200 },
  });
  const full = sweepView(GAME_TABLES, fullIndex, fullPanels, NOW);
  const bagBlocked = full.period.stages.find((stage) => stage.stageId === 0 && stage.subId === 0);
  assert.match(bagBlocked?.sweep.reason ?? '', /背包已满/);
  const missile = full.period.stages.find((stage) => stage.stageId === 2 && stage.subId === 0);
  assert.equal(missile?.sweep.available, true, '导弹猎场跳过背包检查');

  // 消耗与快照应用
  assert.deepEqual(periodSweepCost(GAME_TABLES, 0, 1, 2), { energy: 40 });
  const appliedIndex = indexFixture();
  const appliedPanels = panelsFixture();
  applyPeriodSweep(appliedIndex, appliedPanels, 0, 2, periodSweepCost(GAME_TABLES, 0, 0, 2));
  assert.equal((appliedIndex.playerPo as Record<string, unknown>).energy, 80, '100 - 10×2');
  const periodPanel = appliedPanels.DownCmdPeriodPkData as { nums: Array<{ id: number; remains: number }> };
  assert.equal(periodPanel.nums.find((row) => row.id === 0)?.remains, 0);
});
