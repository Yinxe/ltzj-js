import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GAME_TABLES, judgeActionAward, judgeMail, judgeReward, parseStageState, REWARD_TYPE, stageCounts, subStageNum,
  SYSTEM_UNLOCK, systemLock,
} from '../src/index.ts';

// The shipped tables are the hot-update 1.33.1 ones; the numbers below are rows of them.
const at = (stageState: string) => stageCounts(GAME_TABLES, parseStageState(stageState));
const data = (overrides: Partial<{ doing: string; finished: string; list: unknown[] }> = {}) => ({
  doing: '', finished: '', list: [], ...overrides,
});
const NOW = Date.UTC(2026, 11, 27, 12);

test('the tables name the bundle they were read from', () => {
  assert.equal(GAME_TABLES.source.clientVersion, '1.33.1');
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
  // 15 full stages of 8 sub-stages, then the 8th sub-stage of the 16th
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
  // 1201 is a hero-stage row with a maximum: shown from hero 关卡 10 until 关卡 32
  assert.equal(systemLock(GAME_TABLES, 1201, at('0-4')).locked, true);
  const heroMid = { normal: 5, hero: 20 };
  assert.equal(systemLock(GAME_TABLES, 1201, heroMid).locked, false);
  assert.equal(systemLock(GAME_TABLES, 1201, { normal: 5, hero: 40 }).locked, true, 'past its maximum');
  assert.deepEqual(systemLock(GAME_TABLES, 999999, rookie), { system: '', locked: false, tip: '' }, 'no row: never locked');
});

test('judgeReward: what the client lists as claimable', () => {
  // doing / finished are "<tasks>#<achievements>#<activities>#<mars>"
  const doing = ',102,106,103,1106,#,8,#,';
  const finished = ',109,1105,106#,7#';
  const list = [{ sd_id: 102, type: 1, state: 0, collect: 1 }, { sd_id: 1106, type: 1, state: 0, collect: 1 }];
  const state = data({ doing, finished, list });
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 102, state, NOW), { verdict: 'claimable' }, 'the daily login was counted');
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1106, state, NOW), { verdict: 'claimable' }, 'its front reward 1105 is finished');
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 106, state, NOW), { verdict: 'claimed' });
  assert.equal(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 99999, state, NOW).verdict, 'unknown', 'not in the config');
  // Mars never enters the client's doing map in this build
  assert.equal(judgeReward(GAME_TABLES, REWARD_TYPE.Mars, 4, data({ doing: '###4', list: [{ sd_id: 4, type: 4, collect: 1 }] }), NOW).verdict, 'unsupported');
  // the server's own numbering (RewardServerType, from 0) is accepted too
  const serverNumbered = data({ doing: ',102#', list: [{ sd_id: 102, type: 0, collect: 1 }] });
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 102, serverNumbered, NOW), { verdict: 'claimable' });
});

test('judgeReward: the reasons a reward stays unclaimed', () => {
  const base = data({
    doing: ',102,1106,1003,#,8#',
    finished: ',109#7#',
    list: [{ sd_id: 102, type: 1, collect: 0 }, { sd_id: 8, type: 2, collect: 805 }, { sd_id: 1003, type: 1, collect: 1 }],
  });
  assert.deepEqual(
    judgeReward(GAME_TABLES, REWARD_TYPE.Task, 102, base, NOW),
    { verdict: 'incomplete', reason: '进度 0/1，VIP7 专属' },
  );
  assert.deepEqual(
    judgeReward(GAME_TABLES, REWARD_TYPE.Achievement, 8, base, NOW),
    { verdict: 'incomplete', reason: '进度 805/1000' },
  );
  // 1105 is not finished: the client keeps 1106 out of its doing list
  assert.deepEqual(
    judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1106, base, NOW),
    { verdict: 'unknown', reason: '前置奖励 #1105 尚未领取' },
  );
  assert.deepEqual(
    judgeReward(GAME_TABLES, REWARD_TYPE.Task, 103, base, NOW),
    { verdict: 'incomplete', reason: '进度 0/1，VIP8 专属' },
  );
  // a reward the config knows with no front chain, but no progress reported: curNum starts at 0
  assert.deepEqual(
    judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1003, { ...base, list: [] }, NOW),
    { verdict: 'incomplete', reason: '进度 0/1' },
  );
  // 13 keeps the higher count (`checkRewardProgress`): the 2026 table has no such task row left, so this is 1003 at 1/1
  assert.deepEqual(judgeReward(GAME_TABLES, REWARD_TYPE.Task, 1003, base, NOW), { verdict: 'claimable' });
});

test('judgeActionAward: only what the console can verify is claimable', () => {
  const veteran = at('15-7');
  const rookie = at('0-4');
  assert.deepEqual(judgeActionAward(GAME_TABLES, { actionId: 12, status: 0 }, veteran, Date.UTC(2026, 9, 1)), { verdict: 'claimable' });
  assert.deepEqual(
    judgeActionAward(GAME_TABLES, { actionId: 12, status: 0 }, veteran, NOW),
    { verdict: 'ended', reason: '活动已于 2026-10-31 23:59:59 结束' },
  );
  assert.deepEqual(judgeActionAward(GAME_TABLES, { actionId: 12, status: 1 }, veteran, NOW), { verdict: 'claimed' });
  assert.deepEqual(
    judgeActionAward(GAME_TABLES, { actionId: 7, status: 0 }, rookie, NOW),
    { verdict: 'locked', reason: '逐星信标：通过关卡112后开启' },
  );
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
  assert.deepEqual(
    judgeActionAward(GAME_TABLES, { actionId: 7, status: 0 }, veteran, NOW, ticket('101')),
    { verdict: 'limit', reason: '逐星信标持有数超过上限（101/100）' },
  );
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
    assert.equal(judgeActionAward(GAME_TABLES, { actionId, status: 0 }, veteran, NOW).verdict, 'unknown', `#${actionId} needs activity data`);
  }
  for (const actionId of [1, 2, 3, 4, 5, 15]) {
    assert.equal(judgeActionAward(GAME_TABLES, { actionId, status: 0 }, veteran, NOW).verdict, 'unsupported', `#${actionId}`);
  }
  assert.equal(judgeActionAward(GAME_TABLES, { actionId: 999, status: 0 }, veteran, NOW).verdict, 'unknown');
});

test('judgeMail: the message popup\'s 领取 filter, plus expiry', () => {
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
