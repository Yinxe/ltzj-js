// 战队视图与应用辅助函数：解析战队/BOSS 状态、扫荡/奖励/捐献的前置判断，
// 以及在服务器应答后更新本地快照。

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyGuildBossReward,
  applyGuildBossSweep,
  applyGuildContribute,
  GAME_TABLES,
  guildView,
  itemText,
} from '../src/index.ts';

const NOW = Date.UTC(2026, 5, 1);
const SWEEP_CARD_ID = 999001;

function indexFixture(): Record<string, unknown> {
  return {
    playerPo: { m1: 123456, m2: 6789, stageState: '12-3' },
    items: [
      { id: 1, sd_id: 2, type: 6, quality: 1, level: 0, count: 1 },
      { id: SWEEP_CARD_ID, sd_id: 1, type: 14, quality: 100, level: 0, count: 10 },
    ],
  };
}

function panelsFixture(): Record<string, Record<string, unknown>> {
  return {
    DownCmdGuildInfo: {
      info: {
        guildId: '30470',
        coin: 3160,
        title: 0,
        joinCd: 0,
        transferCd: 0,
        version: 1,
        invitations: [],
        shopItems: [],
        contributeData: [
          { type: 1, count: 0 },
          { type: 2, count: 0 },
        ],
        bossInfo: {
          bossDamage: '20000000',
          dailyDmgMax: '20000000',
          weekDmgMax: '20000000',
          bossChallengeTimes: 0,
          bossCurStage: 2,
          bossCurHpPercent: 50,
          dailyRewardGainedIds: [],
          stageRewardGainedIds: [],
        },
      },
    },
    DownCmdGuildDetail: {
      info: {
        guildInfo: {
          guildId: '30470',
          name: '测试战队',
          shortName: 'TEST',
          exp: 1000,
          level: 3,
          memberNum: 5,
          declaration: '宣言',
          notice: '公告',
          autoJoin: false,
          requireCombatPower: 0,
        },
        appliers: [],
        members: [],
      },
    },
    DownCmdGuildBossInfo: {
      bossInfo: {
        bossId: 1,
        activityId: 'guild-boss-1',
        bossBattleOverTime: NOW + 86_400_000,
        bossRefreshTime: NOW + 3_600_000,
        canChallengeTime: NOW - 1000,
        chosenEquipIds: [1, 2],
      },
      bossPlayerInfo: {
        bossDamage: '20000000',
        dailyDmgMax: '20000000',
        weekDmgMax: '20000000',
        bossChallengeTimes: 0,
        bossCurStage: 2,
        bossCurHpPercent: 50,
        dailyRewardGainedIds: [],
        stageRewardGainedIds: [],
      },
    },
  };
}

test('itemText: the guild currencies have names', () => {
  assert.equal(itemText([13, 11, 20, 0, 100]), '战队贡献币×20');
  assert.equal(itemText([13, 12, 50, 0, 100]), '战队经验值×50');
});

test('guildView: guild info, contributes, boss sweep estimates and reward verdicts', () => {
  const view = guildView(GAME_TABLES, indexFixture(), panelsFixture(), NOW);
  assert.equal(view.unlocked, true);
  assert.equal(view.inGuild, true);
  assert.equal(view.guild?.id, '30470');
  assert.equal(view.guild?.name, '测试战队');
  assert.equal(view.guild?.shortName, 'TEST');
  assert.equal(view.guild?.level, 3);
  assert.equal(view.guild?.exp, 1000);
  assert.equal(view.guild?.maxExp, GAME_TABLES.guild.levels['3']?.exp);
  assert.equal(view.guild?.memberNum, 5);
  assert.equal(view.guild?.memberMaxNum, GAME_TABLES.guild.levels['3']?.memberMaxNum);
  assert.equal(view.guild?.coin, 3160);

  assert.deepEqual(
    view.contributes.map((option) => [option.type, option.name, option.used, option.remainTimes]),
    [
      [1, '金币捐献', 0, 3],
      [2, '钻石捐献', 0, 3],
    ],
  );
  assert.equal(view.contributes[0]?.single.available, true);
  assert.equal(view.contributes[0]?.all.available, true);
  assert.match(view.contributes[0]?.rewardsText ?? '', /战队贡献币×20/);
  assert.match(view.contributes[0]?.rewardsText ?? '', /战队经验值\+20/);
  assert.match(view.contributes[1]?.rewardsText ?? '', /战队贡献币×100/);
  assert.match(view.contributes[1]?.rewardsText ?? '', /战队经验值\+50/);

  const boss = view.boss;
  assert.ok(boss);
  assert.equal(boss.unlocked, true);
  assert.equal(boss.loaded, true);
  assert.equal(boss.bossId, 1);
  assert.equal(boss.activityId, 'guild-boss-1');
  assert.deepEqual(boss.chosenEquipIds, [1, 2]);
  assert.equal(boss.canBattle, true);
  assert.equal(boss.canChallenge, true);
  assert.equal(boss.challengeRemainTimes, 3);
  assert.equal(boss.maxStageId, 15);
  assert.equal(boss.stageMax, false);
  assert.equal(boss.sweep.available, true);
  assert.deepEqual([boss.sweep.cardCount, boss.sweep.cardNeed, boss.sweep.cardItemId], [10, 5, SWEEP_CARD_ID]);
  assert.equal(boss.sweep.percent, 80);
  assert.equal(boss.sweep.weekEstimate, 16_000_000);
  assert.equal(boss.sweep.todayEstimate, 20_000_000);
  assert.equal(boss.sweep.estimate, 20_000_000);
  assert.equal(boss.sweep.isWeekHigher, false);

  assert.deepEqual(
    boss.dailyRewards.map((row) => [row.id, row.damage, row.lastDamage, row.judgment.verdict]),
    [
      [1, 15_000_000, 0, 'claimable'],
      [2, 30_000_000, 15_000_000, 'incomplete'],
      [3, 50_000_000, 30_000_000, 'incomplete'],
    ],
  );
  assert.equal(boss.dailyRewards[0]?.progress, 1);
  assert.equal(boss.dailyRewards[1]?.progress, 1 / 3);
  assert.equal(boss.dailyRewardAction.available, true);
  assert.equal(boss.stageRewards[0]?.stage, 1);
  assert.equal(boss.stageRewards[0]?.judgment.verdict, 'claimable');
  assert.equal(boss.stageRewards[1]?.stage, 2);
  assert.equal(boss.stageRewards[1]?.judgment.verdict, 'incomplete');
  assert.equal(boss.stageRewardAction.available, true);
});

test('guildView: locked entrance, not in a guild, and boss sweep blockers', () => {
  const locked = guildView(GAME_TABLES, { playerPo: { stageState: '5-0' } }, panelsFixture(), NOW);
  assert.equal(locked.unlocked, false);
  assert.match(locked.lockReason ?? '', /关卡48/);
  assert.equal(locked.guild, null);
  assert.equal(locked.boss, null);
  assert.equal(locked.contributes[0]?.single.available, false);
  assert.match(locked.contributes[0]?.single.reason ?? '', /关卡48|尚未解锁/);

  const guildless = guildView(
    GAME_TABLES,
    indexFixture(),
    {
      DownCmdGuildInfo: { info: { guildId: '0', contributeData: [] } },
    },
    NOW,
  );
  assert.equal(guildless.unlocked, true);
  assert.equal(guildless.inGuild, false);
  assert.equal(guildless.guild, null);
  assert.equal(guildless.boss, null);
  assert.equal(guildless.contributes[0]?.single.available, false);
  assert.equal(guildless.contributes[0]?.single.reason, '未加入战队');

  const noWeek = panelsFixture();
  (noWeek.DownCmdGuildBossInfo!.bossPlayerInfo as Record<string, unknown>).weekDmgMax = '0';
  const noWeekBoss = guildView(GAME_TABLES, indexFixture(), noWeek, NOW).boss;
  assert.equal(noWeekBoss?.sweep.available, false);
  assert.match(noWeekBoss?.sweep.reason ?? '', /本周还没有/);

  const noCards = guildView(GAME_TABLES, { ...indexFixture(), items: [] }, panelsFixture(), NOW).boss;
  assert.equal(noCards?.sweep.available, false);
  assert.match(noCards?.sweep.reason ?? '', /扫荡卡不足/);

  const noTimes = panelsFixture();
  (noTimes.DownCmdGuildBossInfo!.bossPlayerInfo as Record<string, unknown>).bossChallengeTimes = 3;
  const noTimesBoss = guildView(GAME_TABLES, indexFixture(), noTimes, NOW).boss;
  assert.equal(noTimesBoss?.challengeRemainTimes, 0);
  assert.equal(noTimesBoss?.sweep.available, false);
  assert.match(noTimesBoss?.sweep.reason ?? '', /挑战次数已用完/);

  const over = panelsFixture();
  (over.DownCmdGuildBossInfo!.bossInfo as Record<string, unknown>).bossBattleOverTime = NOW - 1;
  const overBoss = guildView(GAME_TABLES, indexFixture(), over, NOW).boss;
  assert.equal(overBoss?.canBattle, false);
  assert.match(overBoss?.sweep.reason ?? '', /挑战时间/);

  const early = panelsFixture();
  (early.DownCmdGuildBossInfo!.bossInfo as Record<string, unknown>).canChallengeTime = NOW + 1000;
  const earlyBoss = guildView(GAME_TABLES, indexFixture(), early, NOW).boss;
  assert.equal(earlyBoss?.canChallenge, false);
  assert.match(earlyBoss?.sweep.reason ?? '', /挑战时间/);

  const notLoaded = guildView(
    GAME_TABLES,
    indexFixture(),
    {
      DownCmdGuildInfo: panelsFixture().DownCmdGuildInfo,
      DownCmdGuildDetail: panelsFixture().DownCmdGuildDetail,
    },
    NOW,
  ).boss;
  assert.equal(notLoaded?.loaded, false);
  assert.equal(notLoaded?.sweep.available, false);
  assert.match(notLoaded?.sweep.reason ?? '', /拉取战队BOSS信息/);
  assert.equal(
    notLoaded?.dailyRewards.every((row) => row.judgment.verdict === 'unknown'),
    true,
  );
  assert.equal(notLoaded?.dailyRewardAction.available, false);

  // 在最后一关且满血时，所有未领取的阶段奖励都可领取
  const maxed = panelsFixture();
  (maxed.DownCmdGuildBossInfo!.bossPlayerInfo as Record<string, unknown>).bossCurStage = 15;
  (maxed.DownCmdGuildBossInfo!.bossPlayerInfo as Record<string, unknown>).bossCurHpPercent = 100;
  const maxedBoss = guildView(GAME_TABLES, indexFixture(), maxed, NOW).boss;
  assert.equal(maxedBoss?.stageMax, true);
  assert.equal(
    maxedBoss?.stageRewards.every((row) => row.judgment.verdict === 'claimable'),
    true,
  );
});

test('apply helpers update both boss player copies, sweep cards, guild coin and contribution counts', () => {
  const index = indexFixture();
  const panels = panelsFixture();
  applyGuildBossReward(panels, 1, [1, 2]);
  applyGuildBossReward(panels, 2, [1]);
  const infoHolder = (panels.DownCmdGuildInfo!.info as Record<string, unknown>).bossInfo as Record<string, unknown>;
  const bossHolder = panels.DownCmdGuildBossInfo!.bossPlayerInfo as Record<string, unknown>;
  assert.deepEqual(infoHolder.dailyRewardGainedIds, [1, 2]);
  assert.deepEqual(bossHolder.dailyRewardGainedIds, [1, 2]);
  assert.deepEqual(infoHolder.stageRewardGainedIds, [1]);
  assert.deepEqual(bossHolder.stageRewardGainedIds, [1]);

  applyGuildBossSweep(GAME_TABLES, index, panels, {
    bossDamage: '40000000',
    bossChallengeTimes: 1,
    bossCurStage: 3,
    bossCurHpPercent: 25,
    dailyDmgMax: '20000000',
    weekDmgMax: '30000000',
  });
  assert.equal(bossHolder.bossDamage, '40000000');
  assert.equal(bossHolder.bossChallengeTimes, 1);
  assert.equal(bossHolder.bossCurStage, 3);
  assert.equal(bossHolder.bossCurHpPercent, 25);
  assert.equal(bossHolder.weekDmgMax, '30000000');
  assert.equal(infoHolder.bossDamage, '40000000');
  const card = (index.items as Array<Record<string, unknown>>).find((item) => item.id === SWEEP_CARD_ID);
  assert.equal(card?.count, 5, 'five sweep cards were spent');

  applyGuildContribute(GAME_TABLES, index, panels, 1, 2, {
    state: 0,
    count: 2,
    level: 4,
    exp: 2000,
    coin: 3200,
  });
  const playerPo = index.playerPo as Record<string, unknown>;
  assert.equal(playerPo.m1, 123456 - 4000);
  const info = panels.DownCmdGuildInfo!.info as Record<string, unknown>;
  assert.equal(info.coin, 3200);
  assert.deepEqual(info.contributeData, [
    { type: 1, count: 2 },
    { type: 2, count: 0 },
  ]);
  const detail = (panels.DownCmdGuildDetail!.info as Record<string, unknown>).guildInfo as Record<string, unknown>;
  assert.equal(detail.level, 4);
  assert.equal(detail.exp, 2000);

  const view = guildView(GAME_TABLES, index, panels, NOW);
  assert.equal(view.guild?.level, 4);
  assert.equal(view.guild?.exp, 2000);
  assert.equal(view.guild?.maxExp, GAME_TABLES.guild.levels['4']?.exp);
  assert.equal(view.guild?.coin, 3200);
  assert.equal(view.contributes[0]?.used, 2);
  assert.equal(view.contributes[0]?.remainTimes, 1);
  assert.equal(view.boss?.dailyRewards.find((row) => row.id === 1)?.judgment.verdict, 'claimed');
  assert.equal(view.boss?.dailyRewards.find((row) => row.id === 3)?.judgment.verdict, 'incomplete');
  assert.equal(view.boss?.stageRewards.find((row) => row.stage === 1)?.judgment.verdict, 'claimed');
});
