import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GAME_TABLES,
  judgeActionAward,
  judgeMail,
  judgeReward,
  parseStageState,
  REWARD_TYPE,
  stageCounts,
  subStageNum,
  SYSTEM_UNLOCK,
  systemLock,
} from '../src/index.ts';

// 内置表来自热更新 1.33.10；下面的数据即为其中的行。
const at = (stageState: string) => stageCounts(GAME_TABLES, parseStageState(stageState));
const data = (overrides: Partial<{ doing: string; finished: string; list: unknown[] }> = {}) => ({
  doing: '',
  finished: '',
  list: [],
  ...overrides,
});
const NOW = Date.UTC(2026, 11, 27, 12);

test('the tables name the bundle they were read from', () => {
  assert.equal(GAME_TABLES.source.clientVersion, '1.33.10');
  assert.equal(Object.keys(GAME_TABLES.stages.normal.subStages).length, GAME_TABLES.stages.normal.ids.length);
  assert.equal(GAME_TABLES.systemUnlock['5700']?.min, 112);
  assert.equal(GAME_TABLES.actionAwards['14']?.typeName, 'CoopCardBattleDailyFuel');
  assert.equal(GAME_TABLES.soloTower.ticketLimit, 100);
  assert.deepEqual(GAME_TABLES.soloTower.ticket, { type: 14, id: 131, star: 500, level: 0 });
  assert.equal(GAME_TABLES.rewards.achievement['8']?.max, 1000);
});

test('subStageNum counts the sub-stages reached, as the tips number them', () => {
  assert.equal(subStageNum(GAME_TABLES.stages.normal, parseStageState('0-0')), 1, 'the first sub-stage is 关卡 1');
  assert.equal(subStageNum(GAME_TABLES.stages.normal, parseStageState('0-4')), 5);
  // 15 个完整大关，每关 8 个小关，然后是第 16 关的第 8 个小关
  assert.equal(subStageNum(GAME_TABLES.stages.normal, parseStageState('15-7')), 128);
  assert.equal(subStageNum(GAME_TABLES.stages.normal, parseStageState('14-7')), 120);
  assert.equal(subStageNum(GAME_TABLES.stages.normal, parseStageState('21-0')), 169, 'past the last stage: one more');
  assert.deepEqual(parseStageState(undefined), { stage: 0, subStage: 0 });
  assert.deepEqual(parseStageState('x-y'), { stage: 0, subStage: 0 });
  assert.deepEqual(parseStageState(''), { stage: 0, subStage: 0 });
  assert.deepEqual(parseStageState('12'), { stage: 12, subStage: 0 }, 'no sub-stage part');
});

test('systemLock follows the stage progress and the unlock row', () => {
  const veteran = at('15-7');
  assert.equal(systemLock(GAME_TABLES, SYSTEM_UNLOCK.Mars, veteran).locked, false, '关卡 72 is behind');
  assert.equal(systemLock(GAME_TABLES, SYSTEM_UNLOCK.SoloTower, veteran).locked, false, '关卡 112 is behind');
  const rookie = at('0-4');
  const mars = systemLock(GAME_TABLES, SYSTEM_UNLOCK.Mars, rookie);
  assert.equal(mars.locked, true);
  assert.equal(mars.system, 'Mars');
  assert.match(mars.tip, /^通过关卡72/);
  // 1201 是带最大值的英雄关配置行：从英雄 关卡 10 显示到 关卡 32
  assert.equal(systemLock(GAME_TABLES, 1201, at('0-4')).locked, true);
  const heroMid = { normal: 5, hero: 20 };
  assert.equal(systemLock(GAME_TABLES, 1201, heroMid).locked, false);
  assert.equal(systemLock(GAME_TABLES, 1201, { normal: 5, hero: 40 }).locked, true, 'past its maximum');
  assert.deepEqual(
    systemLock(GAME_TABLES, 999999, rookie),
    { system: '', locked: false, tip: '' },
    'no row: never locked',
  );
});

test('judgeReward: what the client lists as claimable', () => {
  // doing / finished 的格式为 "<tasks>#<achievements>#<activities>#<mars>"
  const doing = ',102,106,103,1106,#,8,#,';
  const finished = ',109,1105,106#,7#';
  const list = [
    { sd_id: 102, type: 1, state: 0, collect: 1 },
    { sd_id: 1106, type: 1, state: 0, collect: 1 },
  ];
  const state = data({ doing, finished, list });
  assert.deepEqual(
    judgeReward(GAME_TABLES, REWARD_TYPE.Task, 102, state, NOW),
    { verdict: 'claimable' },
    'the daily login was counted',
  );
  assert.deepEqual(
    judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1106, state, NOW),
    { verdict: 'claimable' },
    'its front reward 1105 is finished',
  );
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 106, state, NOW), { verdict: 'claimed' });
  assert.equal(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 99999, state, NOW).verdict, 'unknown', 'not in the config');
  // 此版本中 Mars 从不会进入客户端的 doing 映射
  assert.equal(
    judgeReward(
      GAME_TABLES,
      REWARD_TYPE.Mars,
      4,
      data({ doing: '###4', list: [{ sd_id: 4, type: 4, collect: 1 }] }),
      NOW,
    ).verdict,
    'unsupported',
  );
  // 也接受服务器自己的编号（RewardServerType，从 0 开始）
  const serverNumbered = data({ doing: ',102#', list: [{ sd_id: 102, type: 0, collect: 1 }] });
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 102, serverNumbered, NOW), { verdict: 'claimable' });
});

test('judgeReward: the reasons a reward stays unclaimed', () => {
  const base = data({
    doing: ',102,1106,1003,#,8#',
    finished: ',109#7#',
    list: [
      { sd_id: 102, type: 1, collect: 0 },
      { sd_id: 8, type: 2, collect: 805 },
      { sd_id: 1003, type: 1, collect: 1 },
    ],
  });
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 102, base, NOW), {
    verdict: 'incomplete',
    reason: '进度 0/1，VIP7 专属',
  });
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Achievement, 8, base, NOW), {
    verdict: 'incomplete',
    reason: '进度 805/1000',
  });
  // 1105 尚未完成：客户端不会把 1106 放进其 doing 列表
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1106, base, NOW), {
    verdict: 'unknown',
    reason: '前置奖励 #1105 尚未领取',
  });
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 103, base, NOW), {
    verdict: 'incomplete',
    reason: '进度 0/1，VIP8 专属',
  });
  // 配置中有该奖励但没有前置链，且没有上报进度：curNum 从 0 开始
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1003, { ...base, list: [] }, NOW), {
    verdict: 'incomplete',
    reason: '进度 0/1',
  });
  // 13 会保留更大的计数（`checkRewardProgress`）：2026 表中已无此任务行，因此这里是进度 1/1 的 1003
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1003, base, NOW), { verdict: 'claimable' });
});

test('judgeActionAward: only what the console can verify is claimable', () => {
  const veteran = at('15-7');
  const rookie = at('0-4');
  assert.deepEqual(judgeActionAward(GAME_TABLES, { actionId: 12, status: 0 }, veteran, Date.UTC(2026, 9, 1)), {
    verdict: 'claimable',
  });
  assert.deepEqual(judgeActionAward(GAME_TABLES, { actionId: 12, status: 0 }, veteran, NOW), {
    verdict: 'ended',
    reason: '活动已于 2026-10-31 23:59:59 结束',
  });
  assert.deepEqual(judgeActionAward(GAME_TABLES, { actionId: 12, status: 1 }, veteran, NOW), { verdict: 'claimed' });
  assert.deepEqual(judgeActionAward(GAME_TABLES, { actionId: 7, status: 0 }, rookie, NOW), {
    verdict: 'locked',
    reason: '逐星信标：通过关卡112后开启',
  });
  assert.deepEqual(
    judgeActionAward(GAME_TABLES, { actionId: 7, status: 0 }, veteran, NOW),
    { verdict: 'claimable' },
    '逐星长阶 unlocked and no beacon held: the daily claim goes out',
  );
  const ticket = (count: number | string, extra: Record<string, unknown> = {}) => ({
    items: [{ id: 1, type: 14, sd_id: 131, quality: 500, level: 0, ...extra, count }],
  });
  assert.deepEqual(
    judgeActionAward(GAME_TABLES, { actionId: 7, status: 0 }, veteran, NOW, ticket(100)),
    { verdict: 'claimable' },
    'the client blocks only when the held count is strictly above ticketLimit (100)',
  );
  assert.deepEqual(judgeActionAward(GAME_TABLES, { actionId: 7, status: 0 }, veteran, NOW, ticket('101')), {
    verdict: 'limit',
    reason: '逐星信标已达持有上限（101/100），请先兑换逐星补给消耗信标',
  });
  assert.deepEqual(
    judgeActionAward(GAME_TABLES, { actionId: 7, status: 0 }, veteran, NOW, {
      items: [{ id: 1, type: 14, sd_id: 131, quality: 100, level: 0, count: 200 }],
    }),
    { verdict: 'claimable' },
    'a different quality is not the 逐星信标 item',
  );
  for (const actionId of [6, 8, 9, 10, 11, 13, 14, 16]) {
    const verdict = judgeActionAward(GAME_TABLES, { actionId, status: 0 }, rookie, NOW).verdict;
    assert.ok(verdict === 'locked' || verdict === 'unknown', `#${actionId}: ${verdict}`);
    assert.equal(
      judgeActionAward(GAME_TABLES, { actionId, status: 0 }, veteran, NOW).verdict,
      'unknown',
      `#${actionId} needs activity data`,
    );
  }
  for (const actionId of [1, 2, 3, 4, 5, 15]) {
    assert.equal(
      judgeActionAward(GAME_TABLES, { actionId, status: 0 }, veteran, NOW).verdict,
      'unsupported',
      `#${actionId}`,
    );
  }
  assert.equal(judgeActionAward(GAME_TABLES, { actionId: 999, status: 0 }, veteran, NOW).verdict, 'unknown');
});

test("judgeMail: the message popup's 领取 filter, plus expiry", () => {
  const mail = { id: 1, state: 1, type: 1, reward: 'M2x68', endDt: NOW + 3_600_000 };
  assert.deepEqual(judgeMail(mail, NOW), { verdict: 'claimable' });
  assert.deepEqual(judgeMail({ ...mail, state: 0 }, NOW), { verdict: 'claimed' });
  assert.deepEqual(judgeMail({ ...mail, endDt: NOW }, NOW), { verdict: 'ended', reason: '邮件已过期' });
  assert.deepEqual(judgeMail({ ...mail, endDt: 0 }, NOW), { verdict: 'claimable' }, 'no expiry');
  assert.equal(judgeMail({ ...mail, type: 0 }, NOW).verdict, 'unsupported', 'CannotGain');
  assert.equal(judgeMail({ ...mail, type: 11 }, NOW).verdict, 'unsupported', 'the gift tab');
  assert.equal(judgeMail({ ...mail, reward: '' }, NOW).verdict, 'unsupported', 'nothing to gain');
  assert.equal(judgeMail({ ...mail, state: 3 }, NOW).verdict, 'unknown');
});
