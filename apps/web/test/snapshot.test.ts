// 游戏自身数据的纯解析器：DownCmdIndex、好友列表中的自己条目以及心跳 sysMsgs。

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAME_TABLES } from '@ltzj/features';
import {
  accountRewards,
  indexNickname,
  parseJson,
  parsePanels,
  parseSelf,
  playerSummary,
  selfFromFriendList,
} from '../server/game/snapshot.ts';

/** 在 三体飞行员预览（奖励 12）于 2026-10-31 结束之前；关卡 8-2 对应剧情 关卡 58。 */
const NOW = Date.UTC(2026, 5, 1);
const EXPIRED = Date.UTC(2026, 0, 1);

const INDEX = {
  playerPo: {
    m1: 100,
    m2: 200,
    energy: 30,
    pvp_coin: 5,
    privilegeAllLife: 1,
    pack_used: 3,
    pack_capability: 100,
    stageState: '8-2',
    step: 4,
    vipLevel: 2,
    vipRecharge: 12,
    head_url: 'https://head.test/x.png',
  },
  zhanli: 54321,
  coupon: 7,
  equipFragment: 8,
  personalFragment: 9,
  equips: [{ id: 1 }],
  items: [{ id: 1 }, { id: 2 }],
  allPilots: [{ id: 1 }],
  gainedAidReward: 10,
  aidRewardLimit: 50,
  elM1: 4,
  elM1Limit: 40,
  thisWeekData: [
    { uid: 'u1', score: 900 },
    { uid: 'u2', score: 500 },
  ],
  // 任务 52（无前置）和 53（需要 52）、成就 106、未知 id，以及一个 Mars id
  rewardStatePo: { doing: '52,53,999#106##40', finished: '#0##' },
  rewardList: [
    { type: 1, sd_id: 52, collect: 1, state: 1 },
    { type: 2, sd_id: 106, collect: 0, state: 1 },
  ],
  actionAwards: [
    { actionId: 0, status: 0 },
    { actionId: 7, status: 0 },
    { actionId: 99, status: 0 },
    { actionId: 12, status: 0 },
    { actionId: 2, status: 1 },
  ],
};

const SYS_MSGS = [
  { id: 1, sysname: '补偿', msg: '10001', type: 1, state: 1, reward: 'item:1,5' },
  { id: 2, sysname: '已领', msg: '', type: 1, state: 0, reward: 'item:1,5' },
  { id: 3, sysname: '通知', msg: '', type: 1, state: 1, reward: '' },
  { id: 4, sysname: '', msg: '', type: 1, state: 1, reward: 'item:2,1', endDt: EXPIRED },
];

test('selfFromFriendList: the player own entry gives nick, head url and friend count', () => {
  const response = {
    friendsBaseInfo: [
      { uid: 'u1', nick: '机长', head_url: 'https://head.test/1.png' },
      { uid: 'f1', nick: '好友', head_url: '' },
      { uid: 'f2', nick: '好友2', head_url: '' },
    ],
  };
  assert.deepEqual(selfFromFriendList(response, 'u1'), {
    uid: 'u1',
    nick: '机长',
    headUrl: 'https://head.test/1.png',
    friends: 2,
  });
  assert.deepEqual(selfFromFriendList({}, 'u1'), { uid: 'u1', nick: '', headUrl: '', friends: 0 });
  assert.deepEqual(parseSelf({ uid: 'u1', nick: '机长', headUrl: '', friends: 2 }), {
    uid: 'u1',
    nick: '机长',
    headUrl: '',
    friends: 2,
  });
  // 好友列表中没有自己条目：昵称仍在 index 中
  assert.equal(selfFromFriendList({ friendsBaseInfo: [] }, 'u1').nick, '');
  assert.equal(indexNickname(INDEX), '');
  assert.equal(indexNickname({ playerPo: { nick: '机长' } }), '机长');
  assert.equal(indexNickname(null), '');
});

test('playerSummary: reads the currencies, vip, stage, pack, collections and weekly score', () => {
  const summary = playerSummary(INDEX, { uid: 'u1', nick: '机长', headUrl: '', friends: 2 });
  assert.equal(summary.nickname, '机长');
  assert.equal(summary.headUrl, 'https://head.test/x.png', 'falls back to playerPo.head_url');
  assert.equal(summary.power, 54321);
  assert.equal(summary.coin, 100);
  assert.equal(summary.diamond, 200);
  assert.equal(summary.energy, 30);
  assert.equal(summary.pvpCoin, 5);
  assert.equal(summary.coupon, 7);
  assert.equal(summary.skinFragment, 8);
  assert.equal(summary.personalFragment, 9);
  assert.equal(summary.privilegeAllLife, 1);
  assert.equal(summary.vipLevel, 2);
  assert.equal(summary.vipRecharge, 12);
  assert.equal(summary.stage, '8-2');
  assert.equal(summary.packUsed, 3);
  assert.equal(summary.packCapacity, 100);
  assert.equal(summary.guideStep, 4);
  assert.equal(summary.pilots, 1);
  assert.equal(summary.equips, 1);
  assert.equal(summary.items, 2);
  assert.equal(summary.friends, 2);
  assert.equal(summary.endlessWeekScore, 900, 'only the entry for the player uid');
  assert.deepEqual(summary.aidGold, { gained: 10, limit: 50 });
  assert.deepEqual(summary.endlessCoin, { gained: 4, limit: 40 });
});

test('accountRewards: the three lists, each entry with the config row and the claim verdict', () => {
  const rewards = accountRewards(INDEX, SYS_MSGS, NOW);
  const byKey = new Map(rewards.rewards.map((item) => [`${item.type}:${item.id}`, item]));
  assert.deepEqual(byKey.get('1:52'), {
    type: 1,
    category: 'task',
    categoryName: '任务',
    id: 52,
    name: '战机升级奖励进阶材料',
    desc: '战机升到25级',
    max: 1,
    progress: 1,
    judgment: { verdict: 'claimable' },
  });
  assert.equal(byKey.has('1:53'), false, 'front-locked task stays out of the doing list until #52 is finished');
  assert.deepEqual(byKey.get('1:999'), {
    type: 1,
    category: 'task',
    categoryName: '任务',
    id: 999,
    name: '奖励 #999',
    judgment: { verdict: 'unknown', reason: '配置表里没有这个奖励，客户端不会列出它' },
  });
  assert.deepEqual(byKey.get('2:106'), {
    type: 2,
    category: 'achievement',
    categoryName: '成就',
    id: 106,
    name: '“无尽模式I”',
    desc: '完成1次无尽模式 · 奖励5钻石',
    max: 1,
    progress: 0,
    judgment: { verdict: 'incomplete', reason: '进度 0/1' },
  });
  // 列出所有配置的任务/成就，而不只是服务器的 doing id
  assert.ok(rewards.rewards.length > 4);
  const dailyExample = rewards.rewards.find((item) => item.type === 1 && item.desc?.includes('完成任意关卡5次'));
  assert.ok(dailyExample);
  assert.equal(dailyExample.category, 'daily');
  assert.equal(dailyExample.categoryName, '日常任务');
  assert.deepEqual(rewards.actionAwards, [
    {
      actionId: 0,
      name: '游戏俱乐部',
      status: 0,
      judgment: { verdict: 'unknown', reason: '配置表里没有这个行动奖励，客户端不认识它' },
    },
    {
      actionId: 7,
      name: '逐星信标',
      status: 0,
      judgment: { verdict: 'locked', reason: '逐星信标：通过关卡112后开启' },
    },
    { actionId: 12, name: '三体飞行员预览奖励', status: 0, judgment: { verdict: 'claimable' } },
    {
      actionId: 99,
      name: '行动奖励 #99',
      status: 0,
      judgment: { verdict: 'unknown', reason: '配置表里没有这个行动奖励，客户端不认识它' },
    },
  ]);
  assert.deepEqual(rewards.mails, [
    {
      id: 4,
      title: '系统邮件 #4',
      msg: '',
      type: 1,
      state: 1,
      reward: 'item:2,1',
      endTime: EXPIRED,
      judgment: { verdict: 'ended', reason: '邮件已过期' },
    },
    { id: 1, title: '补偿', msg: '10001', type: 1, state: 1, reward: 'item:1,5', judgment: { verdict: 'claimable' } },
  ]);
  // 稍后查看同一快照：此时飞行员预览奖励已结束
  const later = accountRewards(INDEX, SYS_MSGS, Date.UTC(2026, 11, 27)).actionAwards.find(
    (item) => item.actionId === 12,
  );
  assert.deepEqual(later?.judgment, { verdict: 'ended', reason: '活动已于 2026-10-31 23:59:59 结束' });
  // 解锁 逐星长阶（关卡 112）后，每日信标领取会从 index.items 读取持有的 逐星信标
  const towerIndex = { ...INDEX, playerPo: { ...INDEX.playerPo, stageState: '15-7' } };
  const towerReady = accountRewards(towerIndex, SYS_MSGS, NOW).actionAwards.find((item) => item.actionId === 7);
  assert.deepEqual(towerReady?.judgment, { verdict: 'claimable' });
  const towerFull = accountRewards(
    {
      ...towerIndex,
      items: [{ id: 1, type: 14, sd_id: 131, quality: 500, level: 0, count: 150 }],
    },
    SYS_MSGS,
    NOW,
  ).actionAwards.find((item) => item.actionId === 7);
  assert.deepEqual(towerFull?.judgment, {
    verdict: 'limit',
    reason: '逐星信标已达持有上限（150/100），请先兑换逐星补给消耗信标',
  });
});

test("accountRewards: the daily items, judged from the index and the panels' answers", () => {
  // index 中只有 商店 页签的免费商品：1 未动过，3 今日已用完
  const index = {
    ...INDEX,
    storeFrees: [
      { buyCnt: 0, id: 1 },
      { buyCnt: 2, id: 3 },
    ],
  };
  const bare = accountRewards(index, SYS_MSGS, NOW).daily;
  assert.deepEqual(
    bare.map((item) => [item.key, item.groupName, item.judgment.verdict]),
    [
      ['storeFree:1', '商城', 'claimable'],
      ['storeFree:3', '商城', 'claimed'],
      ['storePeriod:1', '商城', 'unknown'],
      ['fund', '商店基金', 'unknown'],
      ['treasureAd:70', '寻宝', 'unknown'],
      ['treasureAd:71', '寻宝', 'unknown'],
      ['wheel', '转盘', 'unknown'],
      ['energyBuy', '体力', 'claimable'],
      ['energyAd', '体力', 'claimable'],
      ['starShop', '星辉兑换', 'unknown'],
      ['idle', '星际探索', 'unknown'],
      ['idleQuick', '星际探索', 'unknown'],
      ['idleQuickAd', '星际探索', 'unknown'],
      ['decadeDanmaku', '十年集结', 'unknown'],
      ['decadeInvite', '十年集结', 'unknown'],
    ],
    'the 商店 free good is judged from the index alone; every other panel has to be asked first; unasked is never claimed',
  );
  assert.deepEqual(
    bare.filter((item) => item.ad === true).map((item) => item.key),
    ['storeFree:1', 'storeFree:3', 'treasureAd:70', 'treasureAd:71', 'energyAd', 'idleQuickAd'],
    'the ad-gated items carry the 广告 mark, whatever their verdict',
  );

  const panels = parsePanels({
    // 该卡片提供 「免看广告得奖励」（以及每日一次额外的免费快速探索）
    DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: true }] },
    DownCmdTurnTableShow: { freeTime: 2 },
    DownCmdFundInfo: { funds: [{ type: 2, phaseId: 1, status: 2, nodes: [{ id: 1, freeStatus: 0, status: 0 }] }] },
    DownCmdTreasureHunt: { explores: [{ boxType: 70, adsCdTime: NOW + 5000, dayLeftNum: 3, keyNum: 0 }] },
    DownCmdIdleBonusInfo: {
      bonus: [],
      quickBonus: [],
      lastGainTime: NOW - 1000,
      quickGainCnt: 0,
      quickFreeCnt: 0,
      quickAdCnt: 0,
    },
  });
  const byKey = new Map(accountRewards(index, SYS_MSGS, NOW, panels).daily.map((item) => [item.key, item]));
  assert.deepEqual(
    byKey.get('storeFree:1')?.judgment,
    { verdict: 'claimable' },
    'the ad-gated item is claimable here either way',
  );
  assert.equal(byKey.get('storeFree:1')?.ad, true);
  assert.equal(byKey.get('storeFree:3')?.judgment.verdict, 'claimed');
  assert.deepEqual([byKey.get('wheel')?.detail, byKey.get('wheel')?.judgment], ['免费 2 次', { verdict: 'claimable' }]);
  assert.deepEqual(
    byKey.get('fund')?.judgment,
    { verdict: 'claimed', reason: '没有可领的节点' },
    'the 超维 fund is not offered before 关卡 72',
  );
  assert.deepEqual(
    [
      byKey.get('treasureAd:70')?.availableAt,
      byKey.get('treasureAd:70')?.judgment.verdict,
      byKey.get('treasureAd:70')?.ad,
    ],
    [NOW + 5000, 'cooldown', true],
    'the countdown runs to adsCdTime',
  );
  assert.equal(byKey.get('treasureAd:71')?.judgment.verdict, 'unknown', 'no answer for this box');
  assert.deepEqual(
    [
      byKey.get('idle')?.availableAt,
      byKey.get('idle')?.judgment.verdict,
      byKey.get('idleQuick')?.judgment.verdict,
      byKey.get('idleQuickAd')?.judgment.verdict,
    ],
    [NOW - 1000 + 600_000, 'cooldown', 'claimable', 'incomplete'],
    'ten minutes between two gains; the ad button only once the free spins are used up',
  );

  // 面板读取器只接受格式正确的对象
  assert.deepEqual(parsePanels(undefined), {});
  assert.deepEqual(parsePanels(JSON.parse('{"a":1,"DownCmdX":{"freeTime":1},"DownCmdY":[1]}')), {
    DownCmdX: { freeTime: 1 },
  });
});

test('malformed or missing fields never throw', () => {
  assert.equal(parseJson(''), undefined);
  assert.equal(parseJson('{bad'), undefined);
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
  assert.deepEqual(playerSummary(null, { uid: 'u1', nick: '', headUrl: '', friends: 0 }).aidGold, {
    gained: 0,
    limit: 0,
  });
  const malformed = accountRewards(
    { rewardStatePo: { doing: 'bad#x#1#1' }, actionAwards: 'not a list' },
    [null, 42, {}],
    NOW,
  );
  assert.deepEqual(malformed.actionAwards, []);
  assert.deepEqual(malformed.mails, []);
  assert.deepEqual(
    malformed.rewards.filter((item) => item.type === 3).map((item) => [item.type, item.id, item.judgment.verdict]),
    [[3, 1, 'unknown']],
  );
  assert.ok(malformed.rewards.length > 1, 'the configured task/achievement rows are listed too');
});

test('accountRewards: daily tasks and tasks share the Task segment, split by isClean/isCycle', () => {
  const taskRows = Object.entries(GAME_TABLES.rewards.task).map(([id, row]) => ({ ...row, id: Number(id) }));
  const dailyRow = taskRows.find((row) => (row.clean > 0 || row.cycle > 0) && row.front.length === 0);
  const taskRow = taskRows.find((row) => row.clean === 0 && row.cycle === 0 && row.front.length === 0);
  assert.ok(dailyRow);
  assert.ok(taskRow);
  const index = {
    rewardStatePo: { doing: `${dailyRow.id},${taskRow.id}#`, finished: '#' },
    rewardList: [
      { type: 1, sd_id: dailyRow.id, collect: dailyRow.max, state: 1 },
      { type: 1, sd_id: taskRow.id, collect: taskRow.max, state: 1 },
    ],
  };
  const rewards = accountRewards(index, [], NOW);
  const byId = new Map(rewards.rewards.map((item) => [item.id, item]));
  assert.deepEqual(
    [byId.get(dailyRow.id), byId.get(taskRow.id)].map((item) => [
      item?.id,
      item?.category,
      item?.categoryName,
      item?.judgment.verdict,
    ]),
    [
      [dailyRow.id, 'daily', '日常任务', 'claimable'],
      [taskRow.id, 'task', '任务', 'claimable'],
    ],
  );
});

test('accountRewards: includes the activity and pass views even when empty', () => {
  const rewards = accountRewards({}, [], NOW);
  assert.equal(rewards.activity.value, 0);
  assert.equal(rewards.activity.stages.length, 5);
  assert.ok(Array.isArray(rewards.passes));
  assert.ok(rewards.passes.some((entry) => entry.kind === 'fuel'));
});
