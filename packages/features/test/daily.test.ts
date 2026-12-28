import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyDailyClaim,
  claimDaily,
  dailyEntries,
  festivalSignInProgress,
  fundMonthlyIsStart,
  GAME_TABLES,
  MainPage,
  moonBonusIsStart,
  multiTowerFundIsOpen,
  parseStageState,
  stageCounts,
  type DailyClaimResult,
  type PanelData,
} from '../src/index.ts';
import type { GameResponse } from '@ltzj/protocol';
import { harness, okResponse, requestJson, responseBytes } from './helpers.ts';

// 内置表来自热更新 1.33.1；下面的数据即为其中的行。
const NOW = Date.UTC(2026, 11, 27, 12);
const veteran = stageCounts(GAME_TABLES, parseStageState('15-7'));
const rookie = stageCounts(GAME_TABLES, parseStageState('0-5'));

/** 资深玩家各面板的应答，所有每日项都还可领取；覆盖值为 `undefined` 表示该面板没有应答。 */
function panels(overrides: Record<string, Record<string, unknown> | undefined> = {}): PanelData {
  const data: PanelData = {
    DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: false, days: 0, dailyCnt: 0, deadline: 0 }] },
    DownCmdStorePeriodInfo: { storePeriods: [{ id: 1, buyCnt: 0, refreshTime: NOW + 3_600_000 }] },
    DownCmdIdleBonusInfo: {
      bonus: [{ type: 13, id: 1, count: 20 }],
      quickBonus: [{ type: 13, id: 0, count: 3000 }],
      lastGainTime: NOW - 700_000,
      quickGainCnt: 0,
      quickFreeCnt: 0,
      quickAdCnt: 0,
    },
    DownCmdFundInfo: {
      funds: [
        {
          type: 0,
          phaseId: 1,
          status: 2,
          cond: 30,
          nodes: [
            { id: 1, freeStatus: 0, status: 2 },
            { id: 2, freeStatus: 0, status: 2 },
            { id: 3, freeStatus: 1, status: 1 },
          ],
        },
        { type: 1, phaseId: 2, status: 1, cond: 5000, nodes: [{ id: 1, freeStatus: 1, status: 0 }] },
      ],
    },
    DownCmdTreasureHunt: {
      explores: [
        { boxType: 70, adsCdTime: NOW + 3_600_000, dayLeftNum: 3, mustLeftNum: 0, sMustLeftNum: 5, keyNum: 0 },
        { boxType: 71, adsCdTime: NOW - 1000, dayLeftNum: 2, mustLeftNum: 0, sMustLeftNum: 3, keyNum: 1 },
      ],
    },
    DownCmdDecadeUniteInfo: {
      nickList: [],
      firstSend: true,
      invite: { invitedNum: 2, inviteRewardState: 0 },
      regDeadline: 0,
    },
    DownCmdTurnTableShow: {
      freeTime: 1,
      time: [{ hour: 0, minute: 0 }],
      m2Cost: '10,20',
      preTurnTableResult: [],
      list: [],
      buyTime: 5,
      refreshTime: 1,
      refreshCostTime: 1,
      refreshCost: 10,
      refreshMillis: 1_700_000_000_000,
      alreadyBuyTime: 0,
    },
    DownCmdSEquipShopInfo: {
      coin: 12,
      manualOpened: false,
      shopItems: [
        { id: 1, buyCount: 0 },
        { id: 2, buyCount: 1 },
      ],
    },
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete data[key];
    else data[key] = value;
  }
  return data;
}

const INDEX = {
  storeFrees: [
    { buyCnt: 0, id: 1 },
    { buyCnt: 1, id: 2 },
    { buyCnt: 2, id: 3 },
    { buyCnt: 0, id: 4 },
  ],
  playerPo: { stageState: '15-7' },
};
const withCard = (data: PanelData): PanelData => ({
  ...data,
  DownCmdPrivilegeCardInfo: {
    privilegeCards: [{ id: 1, activating: true, days: 20, dailyCnt: 1, deadline: NOW + 86_400_000 }],
  },
});

const entry = (data: PanelData, key: string, index: unknown = INDEX, counts = veteran) =>
  dailyEntries(GAME_TABLES, { index, panels: data, counts, now: NOW }).find((item) => item.key === key);
const allKeys = (data: PanelData, index: unknown = INDEX, counts = veteran) =>
  dailyEntries(GAME_TABLES, { index, panels: data, counts, now: NOW }).map((item) => item.key);

test('the tables behind the daily items are the ones the client reads', () => {
  assert.deepEqual(Object.keys(GAME_TABLES.store.free), ['1', '2', '3', '4']);
  assert.equal(GAME_TABLES.store.free['4']?.dailyLimit, 5);
  assert.equal(GAME_TABLES.store.goods['1']?.priceType, 1, '免费福利(钻石) is behind an ad');
  assert.equal(GAME_TABLES.store.goods['10001']?.priceType, 0, '每日免费礼包 is free');
  assert.equal(GAME_TABLES.store.period['1']?.type, 0);
  assert.equal(GAME_TABLES.store.goods[String(GAME_TABLES.store.period['1']?.storeId)]?.name, '每日免费礼包');
  assert.deepEqual(Object.keys(GAME_TABLES.starShop), ['1'], 'only the free 星辉 product is kept');
  assert.deepEqual(GAME_TABLES.starShop['1']?.item, [13, 7, 1, 0, 100]);
  assert.deepEqual(Object.keys(GAME_TABLES.treasureAd), ['70', '71']);
  assert.equal(GAME_TABLES.treasureAd['70']?.adstime, 86400);
  assert.equal(GAME_TABLES.idle['1'], 600);
  assert.equal(GAME_TABLES.idle['5'], 1);
  assert.equal(GAME_TABLES.privilege.privileges['3']?.type, 2, '免看广告得奖励');
  assert.equal(GAME_TABLES.funds['0']?.[0]?.name, '闯关基金第一期');
  assert.equal(GAME_TABLES.decade.minInviteNum, 1);
  assert.equal(GAME_TABLES.decade.danmaku.length, 5);
  assert.equal(GAME_TABLES.energy.buy?.prize, 50);
  assert.equal(GAME_TABLES.energy.buy?.time, 2);
  assert.equal(GAME_TABLES.energy.buy?.shopItem.sortId, 8);
  assert.equal(GAME_TABLES.energy.buy?.shopItem.itemId, 0);
  assert.equal(GAME_TABLES.energy.ad?.time, 4);
  assert.equal(GAME_TABLES.energy.ad?.prizeType, 3);
  assert.equal(GAME_TABLES.energy.ad?.shopItem.itemId, 1);
  assert.equal(GAME_TABLES.energy.buyAmount, 100);
  assert.equal(GAME_TABLES.energy.adAmount, 50);
  assert.equal(GAME_TABLES.energy.vipBuyTimes['1'], 0);
  assert.equal(GAME_TABLES.energy.vipBuyTimes['5'], 1);
  assert.equal(GAME_TABLES.energy.vipBuyTimes['9'], 2);
  assert.equal(GAME_TABLES.energy.playerEnergyLimit, 2000);
});

test('every item is listed, in the order of the game panels', () => {
  assert.deepEqual(allKeys(panels()), [
    'storeFree:1',
    'storeFree:2',
    'storeFree:3',
    'storeFree:4',
    'storePeriod:1',
    'fund',
    'treasureAd:70',
    'treasureAd:71',
    'wheel',
    'energyBuy',
    'energyAd',
    'starShop',
    'idle',
    'idleQuick',
    'idleQuickAd',
    'decadeDanmaku',
    'decadeInvite',
  ]);
  assert.deepEqual(
    dailyEntries(GAME_TABLES, { index: INDEX, panels: panels(), counts: veteran, now: NOW })
      .filter((item) => item.ad === true)
      .map((item) => item.key),
    [
      'storeFree:1',
      'storeFree:2',
      'storeFree:3',
      'storeFree:4',
      'treasureAd:70',
      'treasureAd:71',
      'energyAd',
      'idleQuickAd',
    ],
    'the items whose claim the client puts behind a rewarded video ad',
  );
});

test('商店: the 「免费」 goods are ad items marked 广告, the gift pack is not', () => {
  const data = panels();
  const diamond = entry(data, 'storeFree:1');
  assert.equal(diamond?.name, '免费福利(钻石)');
  assert.equal(diamond?.detail, '每日 1 次 · 钻石×20');
  assert.deepEqual(
    diamond?.judgment,
    { verdict: 'claimable' },
    'behind an ad, but the console sends the request directly',
  );
  assert.equal(diamond?.ad, true);
  assert.deepEqual(entry(data, 'storeFree:2')?.judgment, { verdict: 'claimable' }, 'one of two left');
  assert.equal(entry(data, 'storeFree:2')?.ad, true);
  assert.equal(entry(data, 'storeFree:2')?.progress, 1);
  assert.equal(entry(data, 'storeFree:2')?.max, 2);
  assert.equal(entry(data, 'storeFree:3')?.judgment.verdict, 'claimed');
  assert.equal(entry(data, 'storeFree:3')?.ad, true, 'the mark stays on a spent item');
  assert.equal(entry(data, 'storePeriod:1')?.ad, undefined, 'the free pack needs no ad');
  const pack = entry(data, 'storePeriod:1');
  assert.equal(pack?.name, '每日免费礼包');
  assert.equal(pack?.detail, '每日免费限购 1 次 · 钻石×10 · 道具#2×1 · 物品4#0×1');
  assert.deepEqual(pack?.judgment, { verdict: 'claimable' });
  // 已售罄，以及周期结束
  assert.equal(
    entry(
      panels({ DownCmdStorePeriodInfo: { storePeriods: [{ id: 1, buyCnt: 1, refreshTime: NOW + 1 }] } }),
      'storePeriod:1',
    )?.judgment.verdict,
    'claimed',
  );
  assert.equal(
    entry(
      panels({ DownCmdStorePeriodInfo: { storePeriods: [{ id: 1, buyCnt: 0, refreshTime: NOW - 1_000 }] } }),
      'storePeriod:1',
    )?.judgment.verdict,
    'ended',
  );
  assert.equal(
    entry(panels({ DownCmdStorePeriodInfo: { storePeriods: [] } }), 'storePeriod:1')?.judgment.verdict,
    'unknown',
  );
});

test('商店基金: every fund with a node to gain, in one 一键领取', () => {
  const data = panels();
  const fund = entry(data, 'fund');
  assert.equal(fund?.detail, '闯关基金第一期 ×3');
  assert.equal(fund?.progress, 3);
  assert.deepEqual(fund?.judgment, { verdict: 'claimable' });
  // 无可领取：免费部分已领，付费部分已领或从未购买
  const done = panels({
    DownCmdFundInfo: {
      funds: [
        {
          type: 0,
          phaseId: 1,
          status: 2,
          nodes: [
            { id: 1, freeStatus: 1, status: 2 },
            { id: 2, freeStatus: 1, status: 0 },
          ],
        },
        { type: 1, phaseId: 2, status: 1, nodes: [{ id: 1, freeStatus: 1, status: 0 }] },
      ],
    },
  });
  assert.equal(entry(done, 'fund')?.judgment.verdict, 'claimed');
  assert.equal(entry(panels({ DownCmdFundInfo: undefined }), 'fund')?.judgment.verdict, 'unknown');
  // 关卡 72 之前不提供 超维基金
  const hero = panels({
    DownCmdFundInfo: { funds: [{ type: 2, phaseId: 1, status: 2, nodes: [{ id: 1, freeStatus: 0, status: 0 }] }] },
  });
  assert.equal(
    entry(hero, 'fund', INDEX, stageCounts(GAME_TABLES, parseStageState('8-7')))?.judgment.verdict,
    'claimed',
  );
  assert.equal(entry(hero, 'fund')?.detail, '超维基金第一期 ×1');
});

test('寻宝: the free draw counts down to adsCdTime, then is claimable behind the 广告 mark', () => {
  const data = panels();
  const cooling = entry(data, 'treasureAd:70');
  assert.equal(cooling?.name, '寻宝 B 箱 免费抽');
  assert.equal(cooling?.judgment.verdict, 'cooldown');
  assert.equal(cooling?.availableAt, NOW + 3_600_000);
  assert.equal(cooling?.ad, true);
  assert.deepEqual(entry(data, 'treasureAd:71')?.judgment, { verdict: 'claimable' });
  assert.equal(entry(data, 'treasureAd:71')?.ad, true);
  assert.equal(entry(withCard(data), 'treasureAd:71')?.judgment.verdict, 'claimable', '免看广告得奖励');
  // 今日次数已用完，以及完全没有应答
  const out = panels({ DownCmdTreasureHunt: { explores: [{ boxType: 70, adsCdTime: 0, dayLeftNum: 0, keyNum: 0 }] } });
  assert.equal(entry(out, 'treasureAd:70')?.judgment.verdict, 'claimed');
  assert.equal(entry(out, 'treasureAd:71')?.judgment.verdict, 'unknown');
});

test("转盘: free while freeTime is, within the day's spins", () => {
  const data = panels();
  assert.equal(entry(data, 'wheel')?.detail, '免费 1 次');
  assert.deepEqual(entry(data, 'wheel')?.judgment, { verdict: 'claimable' });
  assert.equal(
    entry(panels({ DownCmdTurnTableShow: { ...panels().DownCmdTurnTableShow, freeTime: 0 } }), 'wheel')?.judgment
      .verdict,
    'claimed',
  );
  assert.equal(
    entry(panels({ DownCmdTurnTableShow: { ...panels().DownCmdTurnTableShow, buyTime: 0 } }), 'wheel')?.judgment
      .verdict,
    'claimed',
    'no spins left, free or not',
  );
  assert.equal(entry(panels({ DownCmdTurnTableShow: undefined }), 'wheel')?.judgment.verdict, 'unknown');
});

test('星辉兑换 and 星际探索', () => {
  const data = panels();
  const star = entry(data, 'starShop');
  assert.equal(star?.detail, '星辉×1 · 每期 1 次');
  assert.deepEqual(star?.judgment, { verdict: 'claimable' });
  const taken = panels({ DownCmdSEquipShopInfo: { coin: 8, shopItems: [{ id: 1, buyCount: 1 }] } });
  assert.equal(entry(taken, 'starShop')?.judgment.verdict, 'claimed');
  assert.equal(
    entry(panels({ DownCmdSEquipShopInfo: { coin: 8, shopItems: [{ id: 2, buyCount: 0 }] } }), 'starShop')?.judgment
      .verdict,
    'claimed',
    'the free product is not offered',
  );

  assert.equal(entry(data, 'idle')?.judgment.verdict, 'claimable', 'ten minutes past the last gain');
  assert.equal(entry(data, 'idle')?.detail, '探索收益 1 项');
  const cooling = panels({ DownCmdIdleBonusInfo: { ...panels().DownCmdIdleBonusInfo, lastGainTime: NOW - 100_000 } });
  assert.equal(entry(cooling, 'idle')?.judgment.verdict, 'cooldown');
  assert.equal(entry(cooling, 'idle')?.availableAt, NOW - 100_000 + 600_000);
  assert.equal(
    entry(panels({ DownCmdIdleBonusInfo: { ...panels().DownCmdIdleBonusInfo, bonus: [] } }), 'idle')?.judgment.verdict,
    'incomplete',
  );
  assert.equal(
    entry(panels({ DownCmdIdleBonusInfo: { ...panels().DownCmdIdleBonusInfo, lastGainTime: 0 } }), 'idle')?.judgment
      .verdict,
    'incomplete',
  );

  assert.equal(entry(data, 'idleQuick')?.detail, '立即获得 180 分钟探索收益 · 每日免费 1 次');
  assert.deepEqual(entry(data, 'idleQuick')?.judgment, { verdict: 'claimable' });
  assert.equal(
    entry(data, 'idleQuickAd')?.judgment.verdict,
    'incomplete',
    'the ad button only comes once the free spin is used',
  );
  const usedUp = panels({ DownCmdIdleBonusInfo: { ...panels().DownCmdIdleBonusInfo, quickFreeCnt: 1 } });
  assert.equal(entry(usedUp, 'idleQuick')?.judgment.verdict, 'claimed');
  assert.deepEqual(entry(usedUp, 'idleQuickAd')?.judgment, { verdict: 'claimable' }, 'the ad button, claimable here');
  assert.equal(entry(usedUp, 'idleQuickAd')?.ad, true);
  // 该卡片还会额外给一次免费次数，因此广告按钮要在那之后才出现
  assert.equal(entry(withCard(usedUp), 'idleQuickAd')?.judgment.verdict, 'incomplete');
  assert.equal(
    entry(
      withCard(panels({ DownCmdIdleBonusInfo: { ...panels().DownCmdIdleBonusInfo, quickFreeCnt: 2 } })),
      'idleQuickAd',
    )?.judgment.verdict,
    'claimable',
  );
  assert.equal(entry(withCard(data), 'idleQuick')?.max, 2, '每天免费快速探索次数+1');
  // `setCardInfo` 从应答中读取 `activating`：1 也视为 true；广告项不需要卡片状态
  assert.equal(
    entry(panels({ DownCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: 1 }] } }), 'storeFree:1')?.judgment
      .verdict,
    'claimable',
  );
  assert.equal(entry(panels({ DownCmdPrivilegeCardInfo: undefined }), 'storeFree:1')?.judgment.verdict, 'claimable');
  assert.equal(entry(panels({ DownCmdPrivilegeCardInfo: undefined }), 'storeFree:1')?.ad, true);
});

test('十年集结: the first danmaku of the day, and the invite chest once a day', () => {
  const data = panels();
  assert.deepEqual(entry(data, 'decadeDanmaku')?.judgment, { verdict: 'claimable' });
  assert.deepEqual(entry(data, 'decadeInvite')?.judgment, { verdict: 'claimable' });
  assert.equal(entry(data, 'decadeInvite')?.detail, '已召集 2/1 人 · 每日可领 1 次');
  const sent = panels({
    DownCmdDecadeUniteInfo: {
      ...panels().DownCmdDecadeUniteInfo,
      firstSend: false,
      invite: { invitedNum: 0, inviteRewardState: 1 },
    },
  });
  assert.equal(entry(sent, 'decadeDanmaku')?.judgment.verdict, 'claimed');
  assert.equal(entry(sent, 'decadeInvite')?.judgment.verdict, 'claimed');
  const few = panels({ DownCmdDecadeUniteInfo: { firstSend: false, invite: { invitedNum: 0, inviteRewardState: 0 } } });
  assert.equal(entry(few, 'decadeInvite')?.judgment.verdict, 'incomplete');
  assert.equal(entry(panels({ DownCmdDecadeUniteInfo: undefined }), 'decadeDanmaku')?.judgment.verdict, 'unknown');
});

test('体力: 每日钻石购买与广告领取按 index 里的次数和体力上限判定', () => {
  const nums = (buyUsed: number, adUsed: number): string => {
    const parts = Array.from({ length: 40 }, () => '0');
    parts[3] = String(buyUsed);
    parts[39] = String(adUsed);
    return parts.join(',');
  };
  const energyIndex = (po: Record<string, unknown> = {}) => ({
    ...INDEX,
    playerPo: {
      ...INDEX.playerPo,
      m1: 500,
      m2: 100,
      energy: 100,
      vipLevel: 5,
      nums_limit: nums(0, 0),
      ...po,
    },
  });
  const data = panels();
  const buy = entry(data, 'energyBuy', energyIndex());
  assert.equal(buy?.name, '体力购买（钻石）');
  assert.equal(buy?.detail, '钻石 ×50 · 体力 +100 · 每日 3 次（含 VIP +1）');
  assert.deepEqual([buy?.progress, buy?.max, buy?.judgment.verdict], [0, 3, 'claimable']);
  assert.deepEqual(buy?.cost, { currency: 'diamond', amount: 50 });
  const ad = entry(data, 'energyAd', energyIndex());
  assert.equal(ad?.cost, undefined, '广告领取不需要花费');
  assert.equal(ad?.detail, '免费 · 体力 +50 · 每日 4 次');
  assert.deepEqual([ad?.progress, ad?.max, ad?.judgment.verdict, ad?.ad], [0, 4, 'claimable', true]);

  // VIP 1 没有每日购买次数加成
  assert.equal(entry(data, 'energyBuy', energyIndex({ vipLevel: 1 }))?.max, 2);
  // 已用次数来自 nums_limit 的第 4 / 第 40 项
  const partly = entry(data, 'energyBuy', energyIndex({ nums_limit: nums(2, 3) }));
  assert.deepEqual([partly?.progress, partly?.judgment.verdict], [2, 'claimable']);
  const usedUp = entry(data, 'energyBuy', energyIndex({ nums_limit: nums(3, 4) }));
  assert.equal(usedUp?.judgment.verdict, 'claimed');
  assert.equal(entry(data, 'energyAd', energyIndex({ nums_limit: nums(3, 4) }))?.judgment.verdict, 'claimed');
  // 体力达到 PlayerEnergyLimit(2000) 时客户端直接拦下
  for (const key of ['energyBuy', 'energyAd']) {
    const capped = entry(data, key, energyIndex({ energy: 2000 }));
    assert.equal(capped?.judgment.verdict, 'limit');
    assert.match(capped?.judgment.reason ?? '', /体力已达上限/);
  }
  // 钻石不足
  const poor = entry(data, 'energyBuy', energyIndex({ m2: 49 }));
  assert.equal(poor?.judgment.verdict, 'insufficient');
  assert.match(poor?.judgment.reason ?? '', /钻石不足/);
  // 没有玩家数据时都不领取
  const missing = entry(data, 'energyBuy', {});
  assert.equal(missing?.judgment.verdict, 'unknown');
  assert.equal(entry(data, 'energyAd', {})?.judgment.verdict, 'unknown');
});

test('what the stage progress locks', () => {
  const data = panels();
  const early = { ...INDEX, playerPo: { stageState: '0-5' } };
  assert.deepEqual(allKeys(data, early, rookie), allKeys(data), 'locked or not, every item is listed');
  const at = (key: string) => entry(data, key, early, rookie)?.judgment;
  assert.equal(at('wheel')?.verdict, 'locked');
  assert.match(at('wheel')?.reason ?? '', /开启转盘功能/);
  for (const key of ['idle', 'idleQuick', 'idleQuickAd']) assert.equal(at(key)?.verdict, 'locked', key);
  for (const key of ['decadeDanmaku', 'decadeInvite']) assert.equal(at(key)?.verdict, 'locked', key);
  assert.equal(at('starShop')?.verdict, 'claimable', '星辉兑换 opens at 关卡 2');
  assert.equal(at('treasureAd:70')?.verdict, 'cooldown', '寻宝 opens at 关卡 2');
});

// ── 请求 ─────────────────────────────────────────────────────────────────────

function recorder(answers: Record<string, Record<string, unknown>> = {}): {
  send: (cmd: string, input: Record<string, unknown>) => Promise<GameResponse>;
  calls: Array<{ cmd: string; input: Record<string, unknown> }>;
} {
  const calls: Array<{ cmd: string; input: Record<string, unknown> }> = [];
  const send = async (cmd: string, input: Record<string, unknown>) => {
    calls.push({ cmd, input });
    const head = { success: true, state: 0, timestamp: NOW } as GameResponse['head'];
    return { head, ...structuredClone(answers[cmd] ?? {}) } as GameResponse;
  };
  return { send, calls };
}

test('claimDaily sends what the panel sends, in its order', async () => {
  const data = { index: INDEX, panels: panels(), counts: veteran, now: NOW };
  // 转盘：先查刷新时间；仅当自那之后有变化时才重新拉取转盘表
  const same = recorder({ UpCmdTurnTableLastRefreshTime: { refreshMillis: 1_700_000_000_000 } });
  await claimDaily(GAME_TABLES, 'wheel', data, same.send);
  assert.deepEqual(
    same.calls.map((call) => call.cmd),
    ['UpCmdTurnTableLastRefreshTime', 'UpCmdTurnTableBuy'],
  );
  const changed = recorder({ UpCmdTurnTableLastRefreshTime: { refreshMillis: 1_700_000_009_000 } });
  await claimDaily(GAME_TABLES, 'wheel', data, changed.send);
  assert.deepEqual(changed.calls, [
    { cmd: 'UpCmdTurnTableLastRefreshTime', input: {} },
    { cmd: 'UpCmdTurnTableShow', input: { isRefresh: false } },
    { cmd: 'UpCmdTurnTableBuy', input: {} },
  ]);

  // 基金：每个基金发一次 GainFund，可领取节点同时标记免费和付费两部分
  const fund = recorder();
  await claimDaily(GAME_TABLES, 'fund', data, fund.send);
  assert.deepEqual(fund.calls, [
    {
      cmd: 'UpCmdGainFund',
      input: {
        type: 0,
        phaseId: 1,
        nodes: [
          { id: 1, freeBonus: true, bonus: false },
          { id: 2, freeBonus: true, bonus: false },
          { id: 3, freeBonus: false, bonus: true },
        ],
      },
    },
  ]);

  // 寻宝：广告抽奖是对该宝箱单次抽取的 UpCmdBuy
  const treasure = recorder();
  await claimDaily(GAME_TABLES, 'treasureAd:71', data, treasure.send);
  assert.deepEqual(treasure.calls, [
    {
      cmd: 'UpCmdBuy',
      input: {
        shopIndex: 4,
        sdTargetData: { type: 12, sd_id: 22, quality: 4, level: 0, num: 1 },
        adBuy: '1',
        specialTreasureId: 0,
        clientContext: { buyItemType: 2, gainShowType: 4 },
      },
    },
  ]);

  // 体力：钻石购买与广告领取都是 ShopIndexType.Rmb 的 UpCmdBuy，购买在 clientContext 区分
  const energy = recorder();
  await claimDaily(GAME_TABLES, 'energyBuy', data, energy.send);
  await claimDaily(GAME_TABLES, 'energyAd', data, energy.send);
  assert.deepEqual(energy.calls, [
    {
      cmd: 'UpCmdBuy',
      input: {
        shopIndex: 3,
        sdTargetData: { type: 8, sd_id: 0, quality: 3, level: 0, num: 1 },
        adBuy: '0',
        specialTreasureId: 0,
        clientContext: { buyItemType: 1, gainShowType: 0 },
      },
    },
    {
      cmd: 'UpCmdBuy',
      input: {
        shopIndex: 3,
        sdTargetData: { type: 8, sd_id: 1, quality: 3, level: 0, num: 1 },
        adBuy: '0',
        specialTreasureId: 0,
        clientContext: { buyItemType: 4, gainShowType: 0 },
      },
    },
  ]);

  const idle = recorder();
  await claimDaily(GAME_TABLES, 'idle', data, idle.send);
  assert.deepEqual(
    idle.calls,
    [
      { cmd: 'UpCmdGainIdleBonus', input: {} },
      { cmd: 'UpCmdIdleBonusInfo', input: {} },
    ],
    'the client asks for the info again after a gain',
  );
  const quick = recorder();
  await claimDaily(GAME_TABLES, 'idleQuick', data, quick.send);
  await claimDaily(GAME_TABLES, 'idleQuickAd', data, quick.send);
  assert.deepEqual(quick.calls, [
    { cmd: 'UpCmdGainQuickIdleBonus', input: { type: 0 } },
    { cmd: 'UpCmdGainQuickIdleBonus', input: { type: 1 } },
  ]);

  const danmaku = recorder();
  await claimDaily(GAME_TABLES, 'decadeDanmaku', data, danmaku.send);
  assert.deepEqual(danmaku.calls, [
    { cmd: 'UpCmdDecadeUniteSendBullet', input: { message: '', presetMessage: '三亿手机的忠实陪伴！' } },
  ]);
  const rest = recorder();
  for (const key of ['storePeriod:1', 'storeFree:4', 'starShop', 'decadeInvite'])
    await claimDaily(GAME_TABLES, key, data, rest.send);
  assert.deepEqual(
    rest.calls,
    [
      { cmd: 'UpCmdBuyStorePeriod', input: { id: 1, orderId: '' } },
      { cmd: 'UpCmdBuyStoreFree', input: { id: 4, num: 1 } },
      { cmd: 'UpCmdSEquipShopBuy', input: { shopItemId: 1 } },
      { cmd: 'UpCmdGainDecadeUniteInviteReward', input: {} },
    ],
    'without 「免看广告」 the free good is taken one at a time',
  );
  // 拥有 「免看广告得奖励」 时，当天剩余的领取全部放在一个请求里
  const carded = recorder();
  await claimDaily(GAME_TABLES, 'storeFree:4', { ...data, panels: withCard(panels()) }, carded.send);
  assert.deepEqual(carded.calls, [{ cmd: 'UpCmdBuyStoreFree', input: { id: 4, num: 5 } }]);
  await assert.rejects(claimDaily(GAME_TABLES, 'mail:1', data, rest.send), /not a daily item/);
});

test('applyDailyClaim keeps the stored panels and index at what the client would show', async () => {
  const base = panels();
  const index: Record<string, unknown> = structuredClone(INDEX);
  const data = { index, panels: base, counts: veteran, now: NOW };
  const claim = async (key: string, answers: Record<string, Record<string, unknown>>) => {
    const { send, calls } = recorder(answers);
    const results: DailyClaimResult[] = await claimDaily(GAME_TABLES, key, data, send);
    assert.equal(results.length, calls.length);
    applyDailyClaim(GAME_TABLES, key, results, base, index);
  };

  await claim('fund', {});
  assert.deepEqual((base.DownCmdFundInfo?.funds as { nodes: unknown }[] | undefined)?.[0]?.nodes, [
    { id: 1, freeStatus: 1, status: 2 },
    { id: 2, freeStatus: 1, status: 2 },
    { id: 3, freeStatus: 1, status: 2 },
  ]);
  assert.equal(entry(base, 'fund', index)?.judgment.verdict, 'claimed');
  // 应答中的 `num` 是当天已领取的总数（`refreshStoreFrees(id, num)`）：先每次广告一个，再一次性领剩余
  await claim('storeFree:4', { UpCmdBuyStoreFree: { id: 4, num: 1 } });
  assert.deepEqual(
    (index.storeFrees as unknown[]).find((item) => (item as { id: number }).id === 4),
    { id: 4, buyCnt: 1 },
  );
  assert.equal(entry(base, 'storeFree:4', index)?.judgment.verdict, 'claimable', 'four left of five');
  await claim('storeFree:4', { UpCmdBuyStoreFree: { id: 4, num: 5 } });
  assert.deepEqual(
    (index.storeFrees as unknown[]).find((item) => (item as { id: number }).id === 4),
    { id: 4, buyCnt: 5 },
  );
  assert.equal(entry(base, 'storeFree:4', index)?.judgment.verdict, 'claimed');
  await claim('storePeriod:1', {});
  assert.equal(entry(base, 'storePeriod:1')?.judgment.verdict, 'claimed');
  await claim('treasureAd:71', {
    UpCmdBuy: { boxType: 71, adsCdTime: NOW + 259_200_000, dayLeftNum: 1, mustLeftNum: 0, sMustLeftNum: 2, keyNum: 1 },
  });
  assert.equal(
    entry(base, 'treasureAd:71', index)?.availableAt,
    NOW + 259_200_000,
    "the answer is the box's new state",
  );
  assert.deepEqual((base.DownCmdTreasureHunt?.explores as unknown[] | undefined)?.[1], {
    boxType: 71,
    adsCdTime: NOW + 259_200_000,
    dayLeftNum: 1,
    mustLeftNum: 0,
    sMustLeftNum: 2,
    keyNum: 1,
  });
  await claim('wheel', { UpCmdTurnTableLastRefreshTime: { refreshMillis: 1_700_000_000_000 } });
  assert.equal(base.DownCmdTurnTableShow?.freeTime, 0);
  assert.equal(base.DownCmdTurnTableShow?.buyTime, 4);
  assert.equal(base.DownCmdTurnTableShow?.alreadyBuyTime, 1);
  await claim('starShop', { UpCmdSEquipShopBuy: { id: 1, buyCount: 1, coin: 12 } });
  assert.deepEqual((base.DownCmdSEquipShopInfo?.shopItems as unknown[] | undefined)?.[0], { id: 1, buyCount: 1 });
  await claim('idle', { UpCmdIdleBonusInfo: { ...panels().DownCmdIdleBonusInfo, lastGainTime: NOW, bonus: [] } });
  assert.equal(base.DownCmdIdleBonusInfo?.lastGainTime, NOW);
  await claim('idleQuick', {});
  assert.equal(base.DownCmdIdleBonusInfo?.quickFreeCnt, 1);
  await claim('decadeDanmaku', { UpCmdDecadeUniteSendBullet: { message: '三亿手机的忠实陪伴！' } });
  await claim('decadeInvite', { UpCmdGainDecadeUniteInviteReward: { invitedNum: 2 } });
  assert.deepEqual(base.DownCmdDecadeUniteInfo, {
    nickList: [],
    firstSend: false,
    invite: { invitedNum: 2, inviteRewardState: 1 },
    regDeadline: 0,
  });
  for (const key of ['idleQuick', 'starShop', 'wheel', 'decadeDanmaku', 'decadeInvite']) {
    assert.equal(entry(base, key, index)?.judgment.verdict, 'claimed', key);
  }
  assert.equal(entry(base, 'idle', index)?.judgment.verdict, 'cooldown', 'a gain starts the cooldown over');
  assert.equal(entry(base, 'treasureAd:71', index)?.judgment.verdict, 'cooldown');
});

test('applyDailyClaim: 体力领取把 playerPo.nums_limit 的第 4 / 第 40 项加一', async () => {
  const base = panels();
  const index: Record<string, unknown> = {
    ...structuredClone(INDEX),
    playerPo: {
      ...(structuredClone(INDEX).playerPo as Record<string, unknown>),
      m1: 0,
      m2: 1000,
      energy: 100,
      vipLevel: 0,
    },
  };
  const data = { index, panels: base, counts: veteran, now: NOW };
  const claim = async (key: string) => {
    const { send } = recorder();
    const results = await claimDaily(GAME_TABLES, key, data, send);
    applyDailyClaim(GAME_TABLES, key, results, base, index);
  };
  await claim('energyBuy');
  const po = index.playerPo as { nums_limit: string };
  assert.equal(po.nums_limit.split(',')[3], '1');
  assert.equal(po.nums_limit.split(',').length >= 40, true);
  assert.deepEqual(
    [entry(base, 'energyBuy', index)?.progress, entry(base, 'energyBuy', index)?.judgment.verdict],
    [1, 'claimable'],
    'one of two diamond purchases used',
  );
  await claim('energyAd');
  assert.equal(po.nums_limit.split(',')[39], '1');
  assert.deepEqual(
    [entry(base, 'energyAd', index)?.progress, entry(base, 'energyAd', index)?.judgment.verdict],
    [1, 'claimable'],
  );
});

// ── 主页批量请求 ─────────────────────────────────────────────────────────────

const CMD = {
  multi: 300,
  idleBonusInfo: 86,
  fundInfo: 111,
  privilegeCardInfo: 113,
  treasureHunt: 112,
  storePeriodInfo: 116,
  decadeUniteInfo: 121,
  turnTableShow: 63,
  sEquipShopInfo: 273,
};
const fields = (body: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'head'));

/** 应答一个 UpCmdMultiRequest：按子 cmdId 返回内容，`failing` 中的子命令返回 state 172。 */
function batchScript(bodies: Record<number, Record<string, unknown>>, failing: ReadonlySet<number>) {
  return (request: { cmdId: number; body: Record<string, unknown> }) => {
    assert.equal(request.cmdId, CMD.multi, 'the whole main page is one UpCmdMultiRequest');
    const children = request.body.requests as Array<{ head: { cmdId: number } }>;
    const responses = children.map((child) => {
      const cmdId = child.head.cmdId;
      const failed = failing.has(cmdId);
      return {
        cmdId,
        data: okResponse(
          cmdId + 1000,
          failed ? {} : (bodies[cmdId] ?? {}),
          failed ? { success: false, state: 172 } : {},
        ),
      };
    });
    return responseBytes(okResponse(1300, { responses }));
  };
}

test('MainPage.fetch sends the main-page requests in one UpCmdMultiRequest, each as the client sends it', async () => {
  const bodies: Record<number, Record<string, unknown>> = {
    [CMD.idleBonusInfo]: {
      bonus: [],
      quickBonus: [],
      lastGainTime: 5,
      quickGainCnt: 0,
      quickFreeCnt: 0,
      quickAdCnt: 0,
    },
    [CMD.fundInfo]: { funds: [] },
    [CMD.privilegeCardInfo]: { privilegeCards: [] },
    [CMD.treasureHunt]: { explores: [] },
    [CMD.storePeriodInfo]: { storePeriods: [] },
    [CMD.decadeUniteInfo]: { firstSend: true },
    [CMD.turnTableShow]: { freeTime: 0 },
  };
  // 失败的那个会被略过，就像客户端不会设置该面板的数据
  const { protocol, sent } = harness(batchScript(bodies, new Set([CMD.sEquipShopInfo])));
  protocol.front.adopt();
  const page = new MainPage(protocol);
  const ctx = { counts: veteran, now: NOW };
  const expected = page.requests(ctx);
  const fetched = await page.fetch(ctx);
  assert.equal(sent.length, 1, 'one HTTP request');
  const outer = requestJson(sent[0]!);
  const outerHead = outer.head as { cmdId: number; cmdSequence: number };
  const children = outer.requests as Array<Record<string, unknown> & { head: { cmdId: number; cmdSequence: number } }>;
  assert.equal(outerHead.cmdId, CMD.multi);
  assert.equal(children.length, expected.length);
  assert.equal(
    outerHead.cmdSequence,
    children.length + 1,
    'every child consumes a sequence number, then the outer request',
  );
  assert.deepEqual(
    children.map((child) => child.head.cmdSequence),
    children.map((_, index) => index + 1),
  );
  assert.deepEqual(
    children.slice(0, 11).map((child) => child.head.cmdId),
    [495, 27, 110, 86, 111, 59, 113, 112, 116, 121, 150],
    "in the order of the client's main-page handlers",
  );
  const childOf = (cmd: string): Record<string, unknown> => {
    const index = expected.findIndex((entry) => entry.cmd === cmd);
    assert.notEqual(index, -1, `${cmd} is sent`);
    return children[index]!;
  };
  assert.deepEqual(fields(childOf('UpCmdTurnTableShow')), { isRefresh: false });
  assert.deepEqual(fields(childOf('UpCmdSEquipShopInfo')), { manualOpen: false });
  assert.deepEqual(fields(childOf('UpCmdGuildInfo')), { isWaitJumpGuildHome: false });
  assert.deepEqual(fields(childOf('UpCmdFriendRank')), { rankType: 1 });
  assert.deepEqual(fields(childOf('UpCmdMultiTowerInfo')), { protocolId: 402, stageType: 13 });
  assert.deepEqual(fields(childOf('UpCmdRefreshShopInfo')), { protocolId: 501, shopType: 1 });
  assert.deepEqual(fields(childOf('UpCmdPVPShopShow')), { refresh: false });
  const relationships = children.filter((_, index) => expected[index]?.cmd === 'UpCmdRelationshipInfo');
  assert.deepEqual(relationships.map(fields), [{ type: 1 }, { type: 2 }]);
  const expectedDowns = new Set(expected.map((entry) => entry.down));
  expectedDowns.delete('DownCmdSEquipShopInfo');
  assert.deepEqual(
    Object.keys(fetched).sort(),
    [...expectedDowns].sort(),
    'every successful child is kept by DownCmd name',
  );
  assert.equal(fetched.DownCmdSEquipShopInfo, undefined, 'a failed child is left out');
  assert.deepEqual(fetched.DownCmdTurnTableShow, { freeTime: 0 }, 'without the head');
});

test('MainPage runs only the requests its client guards allow', () => {
  const { protocol } = harness(() => undefined);
  const page = new MainPage(protocol);
  const commands = (ctx: Parameters<MainPage['requests']>[0]) => new Set(page.requests(ctx).map((entry) => entry.cmd));

  const rookieCmds = commands({ counts: rookie, now: NOW });
  assert.equal(rookieCmds.has('UpCmdDecadeUniteInfo'), false, '十年集结 opens at 关卡 16');
  assert.equal(rookieCmds.has('UpCmdMultiTowerFundInfo'), false, '多维基金 is locked and outside its window');
  assert.equal(rookieCmds.has('UpCmdGuildInfo'), false, '帮派 opens at 关卡 32');
  assert.equal(rookieCmds.has('UpCmdSEquipShopInfo'), true, '星辉兑换 opens at 关卡 2');

  const startCmds = commands({ counts: stageCounts(GAME_TABLES, parseStageState('0-0')), now: NOW });
  assert.equal(startCmds.has('UpCmdSEquipShopInfo'), false);
  assert.equal(startCmds.has('UpCmdProtosparInfo'), false, '源能核心 locked without an SMax equip');
  assert.equal(
    commands({ counts: stageCounts(GAME_TABLES, parseStageState('0-0')), now: NOW, hasSMaxEquip: true }).has(
      'UpCmdProtosparInfo',
    ),
    true,
    'an SMax equip opens the Protospar panel without the unlock',
  );
  assert.equal(startCmds.has('UpCmdPlayerReturnInfo'), false);
  assert.equal(startCmds.has('UpCmdProcurementStationInfo'), false);
  const returning = commands({
    counts: stageCounts(GAME_TABLES, parseStageState('0-0')),
    now: NOW,
    isReturnPlayer: true,
    guildId: 'g-1',
    advantageEquips: true,
    isDouyinApp: true,
  });
  for (const cmd of [
    'UpCmdPlayerReturnInfo',
    'UpCmdProcurementStationInfo',
    'UpCmdGuildDetail',
    'UpCmdAdvantageEquipInfo',
    'UpCmdDouyinUrlLink',
  ]) {
    assert.equal(returning.has(cmd), true, cmd);
  }
  assert.deepEqual(
    page.requests({ counts: veteran, now: NOW, guildId: 'g-1' }).find((entry) => entry.cmd === 'UpCmdGuildDetail')
      ?.input,
    { guildId: 'g-1' },
  );
  assert.equal(
    commands({ counts: veteran, now: NOW, guildId: '0' }).has('UpCmdGuildDetail'),
    false,
    'a player without a guild sends no guild detail',
  );

  assert.equal(moonBonusIsStart(GAME_TABLES, Date.UTC(2026, 8, 16)), true, '2024/9/15–9/20: Sep 16 is in');
  assert.equal(moonBonusIsStart(GAME_TABLES, Date.UTC(2026, 8, 20)), false, 'the end day is exclusive');
  assert.equal(festivalSignInProgress(GAME_TABLES, Date.UTC(2026, 1, 15)), true, '2026-02-10–2026-03-05');
  assert.equal(festivalSignInProgress(GAME_TABLES, Date.UTC(2026, 5, 1)), false);
  assert.equal(fundMonthlyIsStart(GAME_TABLES, Date.UTC(2026, 5, 1)), true);
  assert.equal(
    fundMonthlyIsStart(GAME_TABLES, Date.UTC(2027, 1, 1)),
    false,
    'after the last phase ends 2027-01-31 24:00',
  );
  assert.equal(multiTowerFundIsOpen(GAME_TABLES, Date.UTC(2026, 5, 1)), false, 'before 2026-11-16');
  assert.equal(multiTowerFundIsOpen(GAME_TABLES, Date.UTC(2026, 11, 27)), true);
});
