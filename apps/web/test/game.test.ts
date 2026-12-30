// 通过 app.request() 端到端测试游戏层：假的 ns（恒等编解码器）、应答协议命令和公告 CDN 的假 fetch，
// 以及假的二维码提供方。不走网络，不用 wasm。

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { GAME_TABLES, noopLogger, type HeartbeatOptions, type XsdkLoginResult } from '@ltzj/features';
import type { Ns } from '@ltzj/ns';
import { HTTP_COMMAND_COUNT, loadCatalogSync, WS_COMMAND_COUNT, type Fetch } from '@ltzj/protocol';
import { QrLoginError, type QrCodeEvent, type WeChatQrLoginOptions } from '@ltzj/wechat-qr';
import { CdkeyService } from '../server/cdkeys.ts';
import { EventBus } from '../server/events.ts';
import { GameManager, type QrProvider, type QrProviderEvents } from '../server/game/manager.ts';
import { parseGainText, parseRewardText } from '../server/game/reward-summary.ts';
import { GameError, type GameService } from '../server/game/service.ts';
import { createApp } from '../server/index.ts';
import { Store } from '../server/store.ts';
import type {
  AccountCdkeyRedeemResult,
  AccountCdkeys,
  AccountDetail,
  AccountEquipment,
  AccountEventData,
  AccountGuild,
  AccountSweep,
  ApiError,
  AuthResult,
  EquipmentActionOutcome,
  GameAccount,
  GameAccountsResult,
  GameLogEntry,
  GameLogsResult,
  GameNotices,
  GameVersion,
  GameVersionCheck,
  GuildActionOutcome,
  QrResult,
  QrState,
  QuickClaimEventData,
  QuickClaimPreferences,
  QuickClaimResult,
  RequestCodeResult,
  ServerEvent,
  SweepActionOutcome,
  User,
} from '../shared/schemas.ts';

const catalog = loadCatalogSync();
/** 假服务器的时钟：2026-06-01，此时 三体飞行员预览（2026-10-31 结束）仍在进行中。 */
const SERVER_NOW = Date.UTC(2026, 5, 1);

/** 客户端登录后由 `ClientPipeline` 发送的序列（GetClientVars ×4、FriendList、……）。 */
const PIPELINE_CALLS = [
  'UpCmdGetClientVars',
  'UpCmdGetClientVars',
  'UpCmdFriendList',
  'UpCmdSoloTowerInfo',
  'UpCmdPVPMatchCheck',
  'UpCmdLateLogin',
  'UpCmdIndex',
  'UpCmdGetClientVars',
  'UpCmdGetClientData',
  'UpCmdGetClientVars',
];
/**
 * 每日项及其领取校验所读取应答的面板，它们作为控制台在 pipeline 之后
 * 发送的单个主页 `UpCmdMultiRequest` 的子请求。
 */
const PANEL_CALLS = [
  'UpCmdIdleBonusInfo',
  'UpCmdFundInfo',
  'UpCmdPrivilegeCardInfo',
  'UpCmdTreasureHunt',
  'UpCmdStorePeriodInfo',
  'UpCmdDecadeUniteInfo',
  'UpCmdTurnTableShow',
  'UpCmdSEquipShopInfo',
];
const MAIN_PAGE_CALL = 'UpCmdMultiRequest';
const LOGIN_CALLS = ['UpCmdAppLogin', 'UpCmdLogin', ...PIPELINE_CALLS, MAIN_PAGE_CALL];
/** 上线时先获取 UpCmdXsdkConfig，以拿到 /user/autoLogin 所需的 UG 服务器凭据。 */
const ONLINE_CALLS = ['UpCmdXsdkConfig', ...LOGIN_CALLS];

/** 恒等编解码器：`e/ge/d` 原样返回字节，因此假 fetch 可直接读取 JSON。 */
const fakeNs: Ns = {
  d: (bytes) => bytes,
  e: (bytes) => bytes,
  ge: (bytes) => bytes,
  gs: () => undefined,
  ga: () => undefined,
  fp: () => undefined,
  n: () => 7,
};

const NOTICES = [
  {
    title: '维护公告',
    content: '今晚维护',
    channel: 1,
    device: -1,
    startDate: '2020-01-01 00:00:00',
    endDate: '2099-01-01 00:00:00',
    type: 1,
    tab: 0,
    version: 1,
  },
  {
    title: '旧公告',
    content: '已经结束',
    channel: 1,
    device: -1,
    startDate: '2019-01-01 00:00:00',
    endDate: '2020-01-01 00:00:00',
    type: 1,
    tab: 0,
    version: 1,
  },
  {
    title: '微信渠道',
    content: '渠道不同',
    channel: 0,
    device: -1,
    startDate: '2020-01-01 00:00:00',
    endDate: '2099-01-01 00:00:00',
    type: 1,
    tab: 0,
    version: 1,
  },
];

/** 假 RunJS 端点应答的社区兑换码列表。 */
const CDKEY_ROWS = [
  { c: 'NEWCODE', r: ['20', '', ''], e: '2026/06/10', n: 1 },
  { c: 'SOONCODE', r: ['', '', '50'], e: '2026/06/01' },
  { c: 'PERMCODE', r: ['', '500', ''], e: '永久' },
  { c: 'EXPIRED', r: ['1', '', ''], e: '2026/05/31' },
  { c: 'FAILCODE', r: ['30', '', ''], e: '2026/06/30' },
];
function cdkeyEnvelope(rows = CDKEY_ROWS): string {
  const source = JSON.stringify({
    url: 'https://runjs.work/projects/e73c35',
    updateTime: '2026/06/01',
    rewardKeyMap: ['钻石', '金币', '体力'],
    IDList: [],
    data: rows,
  });
  return JSON.stringify({ code: 0, data: { js: { source } } });
}

/** 假服务器的战队状态（已加入战队、BOSS 活动中、背包里扫荡卡充足）。 */
interface FakeGuildState {
  guildId: string;
  name: string;
  shortName: string;
  level: number;
  exp: number;
  coin: number;
  memberNum: number;
  declaration: string;
  notice: string;
  contributeData: Array<{ type: number; count: number }>;
  bossId: number;
  activityId: string;
  bossBattleOverTime: number;
  bossRefreshTime: number;
  canChallengeTime: number;
  chosenEquipIds: number[];
  bossDamage: number;
  dailyDmgMax: number;
  weekDmgMax: number;
  bossChallengeTimes: number;
  bossCurStage: number;
  bossCurHpPercent: number;
  dailyRewardGainedIds: number[];
  stageRewardGainedIds: number[];
  sweepCardCount: number;
  sweepFail: boolean;
  contributeFailState: number | undefined;
}

function guildFixture(): FakeGuildState {
  return {
    guildId: '30470',
    name: '测试战队',
    shortName: 'TEST',
    level: 3,
    exp: 1000,
    coin: 3160,
    memberNum: 5,
    declaration: '欢迎加入',
    notice: '战队公告',
    contributeData: [
      { type: 1, count: 0 },
      { type: 2, count: 0 },
    ],
    bossId: 1,
    activityId: 'guild-boss-1',
    bossBattleOverTime: SERVER_NOW + 86_400_000,
    bossRefreshTime: SERVER_NOW + 3_600_000,
    canChallengeTime: SERVER_NOW - 1000,
    chosenEquipIds: [],
    bossDamage: 20_000_000,
    dailyDmgMax: 20_000_000,
    weekDmgMax: 20_000_000,
    bossChallengeTimes: 0,
    bossCurStage: 2,
    bossCurHpPercent: 50,
    dailyRewardGainedIds: [],
    stageRewardGainedIds: [],
    sweepCardCount: 10,
    sweepFail: false,
    contributeFailState: undefined,
  };
}

function guildPlayerInfo(guild: FakeGuildState): Record<string, unknown> {
  return {
    bossDamage: String(guild.bossDamage),
    dailyDmgMax: String(guild.dailyDmgMax),
    weekDmgMax: String(guild.weekDmgMax),
    bossChallengeTimes: guild.bossChallengeTimes,
    bossCurStage: guild.bossCurStage,
    bossCurHpPercent: guild.bossCurHpPercent,
    dailyRewardGainedIds: [...guild.dailyRewardGainedIds],
    stageRewardGainedIds: [...guild.stageRewardGainedIds],
  };
}

/** 假服务器应答所用的可变游戏状态：一个 index、一个邮件列表、各面板的应答。 */
interface FakeState {
  index: Record<string, unknown>;
  sysMsgs: Array<Record<string, unknown>>;
  /** 各面板 `*Info` 请求按请求名对应的应答。 */
  panels: Record<string, Record<string, unknown>>;
  /** 要返回失败的面板请求，模拟服务器对不提供的功能返回失败。 */
  failPanels: Set<string>;
  /** 其他任意要返回失败的请求。 */
  failCommands: Set<string>;
  uid: string;
  heartbeats: number;
  /** 用会话失效时服务器返回的 state-16 应答来响应心跳。 */
  heartbeatExpired: boolean;
  /** 假服务器已接受为已兑换的兑换码。 */
  cdkeyUsed: Set<string>;
  /** 假服务器拒绝的兑换码，附带它应答的 state 和消息。 */
  cdkeyRejects: Map<string, { state: number; msg: string }>;
  /** 账号所属的战队及其 BOSS 状态。 */
  guild: FakeGuildState;
  /** 让下一次扫荡请求被服务端拒绝（记录 state 和消息）。 */
  sweepRefuse: { state: number; msg: string } | undefined;
}

/** 所有每日项都仍可领取，且没有特权卡：需要看广告的项在此可领取，并标记为 广告。 */
function panelsFixture(): Record<string, Record<string, unknown>> {
  return {
    UpCmdPrivilegeCardInfo: { privilegeCards: [{ id: 1, activating: false, days: 0, dailyCnt: 0, deadline: 0 }] },
    UpCmdStorePeriodInfo: { storePeriods: [{ id: 1, buyCnt: 0, refreshTime: SERVER_NOW + 3_600_000 }] },
    UpCmdIdleBonusInfo: {
      bonus: [{ type: 13, id: 1, count: 20 }],
      quickBonus: [],
      lastGainTime: SERVER_NOW - 700_000,
      quickGainCnt: 0,
      quickFreeCnt: 0,
      quickAdCnt: 0,
    },
    UpCmdFundInfo: {
      funds: [{ type: 0, phaseId: 1, status: 2, cond: 30, nodes: [{ id: 1, freeStatus: 0, status: 2 }] }],
    },
    UpCmdTreasureHunt: {
      explores: [
        { boxType: 70, adsCdTime: SERVER_NOW + 3_600_000, dayLeftNum: 3, mustLeftNum: 0, sMustLeftNum: 5, keyNum: 0 },
        { boxType: 71, adsCdTime: SERVER_NOW - 1000, dayLeftNum: 2, mustLeftNum: 0, sMustLeftNum: 3, keyNum: 1 },
      ],
    },
    UpCmdDecadeUniteInfo: {
      nickList: [],
      firstSend: true,
      invite: { invitedNum: 2, inviteRewardState: 0 },
      regDeadline: 0,
    },
    UpCmdTurnTableShow: {
      freeTime: 1,
      time: [],
      m2Cost: '10',
      preTurnTableResult: [],
      list: [],
      buyTime: 5,
      refreshTime: 1,
      refreshCostTime: 1,
      refreshCost: 10,
      refreshMillis: 1_700_000_000_000,
      alreadyBuyTime: 0,
    },
    UpCmdSEquipShopInfo: { coin: 12, manualOpened: false, shopItems: [{ id: 1, buyCount: 0 }] },
    UpCmdFundMonthlyInfo: {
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
    // 关卡扫荡读取的关卡进度：普通模式进度 12-3，12-0/12-2/12-3 三星
    UpCmdBattleArray: {
      battleArrayPo: {
        battle_array: 12,
        b_location: 3,
        unlockId: 12,
        stars: '#12,0-3#12,2-3#12,3-3',
        nums: '#12,0-1',
      },
    },
    UpCmdHeroPkData: { unlock: 0, stage: 0, subStage: 0, stars: [], nums: [] },
    // BOSS 模式：战机关卡 0，普通难度（subId 1）已击败；2 张免费券 + 4 次可购买
    UpCmdBossPkData: {
      dailyNum: 2,
      dailyBuyNum: 4,
      finished: [{ id: 0, subId: 1 }],
      nums: [
        { id: 0, subId: 0, remains: 8 },
        { id: 0, subId: 1, remains: 5 },
        { id: 0, subId: 2, remains: 3 },
        { id: 0, subId: 3, remains: 3 },
        { id: 0, subId: 4, remains: 1 },
      ],
    },
    UpCmdBattleOptionPrizeInfo: { infos: [] },
    // 活动关卡：陨石陷阱（id 0）今日开放、剩余 2 次、简单已通关；激光迷宫开放但未通关；导弹猎场次数 0
    UpCmdPeriodPkData: {
      nums: [
        { id: 0, remains: 2, isOpen: true },
        { id: 1, remains: 2, isOpen: true },
        { id: 2, remains: 0, isOpen: true },
      ],
      finished: [{ id: 0, subId: 0 }],
    },
  };
}

function indexFixture(): Record<string, unknown> {
  return {
    playerPo: {
      m1: 123456,
      m2: 6789,
      energy: 120,
      pvp_coin: 50,
      privilegeAllLife: 1,
      pack_used: 10,
      pack_capability: 200,
      head_url: 'https://head.test/self.png',
      isNicknameInvalid: false,
      isHeadUrlInvalid: false,
      filterFriendApply: false,
      combatPowerFriendApply: false,
      nums_limit: '',
      stageState: '12-3',
      changeNameTime: 0,
      vipLevel: 5,
      vipRecharge: 60,
      step: 7,
    },
    zhanli: 98765,
    coupon: 30,
    equipFragment: 40,
    personalFragment: 25,
    maxBatchSplit: 0,
    equipSkins: [],
    equips: [{ id: 1 }, { id: 2 }],
    // 扫荡卡（`stageWipOutStr` "14,1,100,0"）：sortID 14、itemID 1、star 100、level 0
    items: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 999001, sd_id: 1, type: 14, quality: 100, level: 0, count: 10 }],
    moduleMap: {},
    allMixLuckys: [],
    payTest: false,
    // 12（三体飞行员预览）在 SERVER_NOW 可领取，2（添加到小程序）在此永远不可领取
    actionAwards: [
      { actionId: 12, status: 0, data: '' },
      { actionId: 2, status: 0, data: '' },
      { actionId: 1, status: 1, data: '' },
    ],
    gainedAidReward: 100,
    aidRewardLimit: 500,
    elM1: 20,
    elM1Limit: 300,
    // 任务 52 已完成，1106 仍在等待首次击杀和 1105；成就 106 已完成，8 的进度为 805/1000
    rewardStatePo: { doing: '52,1106#106,8##4', finished: '#109,7##' },
    rewardList: [
      { type: 1, sd_id: 52, collect: 1, state: 1 },
      { type: 1, sd_id: 1106, collect: 0, state: 1 },
      { type: 2, sd_id: 106, collect: 1, state: 1 },
      { type: 2, sd_id: 8, collect: 805, state: 1 },
      { type: 4, sd_id: 4, collect: 0, state: 1 },
    ],
    thisWeekData: [{ uid: 'u-sdk-a', score: 7777 }],
    allPilots: [{ id: 1 }],
    // 商店 页签的免费商品：1 和 4 未动过，3 今日已用完
    storeFrees: [
      { buyCnt: 0, id: 1 },
      { buyCnt: 2, id: 3 },
      { buyCnt: 0, id: 4 },
    ],
    // 活跃度：三个任务共 50 点，尚无阶段已领取（阶段 20 和 40 可领取）
    dailyTaskPo: { nums: '0-5,1-0,2-4,3-0,4-0,', flags: '0,0,0,0,0,' },
  };
}

function systemMessages(): Array<Record<string, unknown>> {
  return [
    {
      id: 5,
      sysname: '系统邮件',
      msg: '10001',
      type: 1,
      state: 1,
      reward: 'item:1,10',
      endDt: SERVER_NOW + 86_400_000,
    },
    { id: 4, sysname: '已领取', msg: '', type: 1, state: 0, reward: 'item:2,1' },
    { id: 6, sysname: '无奖励', msg: '', type: 1, state: 1, reward: '' },
  ];
}

interface FakeNet {
  fetch: Fetch;
  /** 按发送顺序排列的命令名，CDN 请求记为 `notices`。 */
  calls: string[];
  /** 每个解密后的请求体，用于断言 head 和字段。 */
  requests: Array<{ name: string; body: Record<string, unknown> }>;
  /** 假服务器在领取时修改的状态。 */
  state: FakeState;
  /** 上线过程中发起 `/user/autoLogin` 调用的次数。 */
  autoLoginCalls: number;
  /** 目前 `UpCmdAppLogin` 的调用次数：每次都像真实服务器一样获得新的 openId。 */
  appLogins: number;
  /** openId → 获得它的登录对应的 SDK uid。 */
  sdkUids: Map<string, string>;
  autoLoginRequests: Array<Record<string, string>>;
  noticesRequests: number;
  failNotices: boolean;
  /** 热更版本检测请求（`top-version.json`）次数。 */
  versionCheckRequests: number;
  /** 让热更版本检测返回 HTTP 500。 */
  failVersionCheck: boolean;
  /** 假 CDN 上 `top-version.json` 的 `version.hash`。 */
  versionHash: string;
  /** 让 `/user/autoLogin` 拒绝已存储的 token，就像过期的 SDK token 一样。 */
  failAutoLogin: boolean;
  /** 请求 RunJS 兑换码列表的次数。 */
  cdkeyFetches: number;
  /** 让 RunJS 兑换码列表返回 HTTP 500。 */
  failCdkeys: boolean;
}

function makeNet(): FakeNet {
  const calls: string[] = [];
  const requests: Array<{ name: string; body: Record<string, unknown> }> = [];
  const state: FakeState = {
    index: indexFixture(),
    sysMsgs: systemMessages(),
    panels: panelsFixture(),
    failPanels: new Set(),
    failCommands: new Set(),
    uid: '',
    heartbeats: 0,
    heartbeatExpired: false,
    cdkeyUsed: new Set(),
    cdkeyRejects: new Map(),
    guild: guildFixture(),
    sweepRefuse: undefined,
  };
  const net: FakeNet = {
    calls,
    requests,
    state,
    autoLoginCalls: 0,
    autoLoginRequests: [],
    appLogins: 0,
    sdkUids: new Map(),
    noticesRequests: 0,
    failNotices: false,
    versionCheckRequests: 0,
    failVersionCheck: false,
    versionHash: '50a1b2c3',
    failAutoLogin: false,
    cdkeyFetches: 0,
    failCdkeys: false,
    fetch: async (input, init) => {
      const url = String(input);
      if (url === 'https://ugsrv.test/user/autoLogin') {
        if (net.failAutoLogin) {
          return new Response(JSON.stringify({ code: 2, msg: 'token 失效' }), { status: 200 });
        }
        const form = new URLSearchParams(String(init?.body ?? ''));
        const refreshed = `tok-${String(form.get('token') ?? '')}-${net.autoLoginCalls}`;
        net.autoLoginCalls += 1;
        const data = {
          uid: form.get('uid'),
          name: `玩家${String(form.get('uid') ?? '')}`,
          loginName: `login-${String(form.get('uid') ?? '')}`,
          accountType: 4,
          token: refreshed,
          newAccount: 0,
          wxOpenID: 'wx-refreshed',
          age: 23,
        };
        net.autoLoginRequests.push(Object.fromEntries(form));
        return new Response(JSON.stringify({ code: 0, msg: '', data }), { status: 200 });
      }
      if (url.includes('cfg_news_news.json')) {
        net.noticesRequests += 1;
        if (net.failNotices) return new Response('nope', { status: 500 });
        return new Response(JSON.stringify(NOTICES), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/top-version.json')) {
        net.versionCheckRequests += 1;
        if (net.failVersionCheck) return new Response('nope', { status: 500 });
        return new Response(
          JSON.stringify({
            version: { hash: net.versionHash, timestamp: 1798510867 },
            forceHotUpdate: { hash: net.versionHash, timestamp: 1798510867 },
            forceUpgrade: { hash: '69b3e070', timestamp: 1793684429 },
            packageUrl: 'https://wxmini-cdn.jj5agame.com/clover-app/android-official/prod/pkg/69b3e070.apk',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.startsWith('https://runjs.work/transformer/project')) {
        net.cdkeyFetches += 1;
        if (net.failCdkeys) return new Response('nope', { status: 500 });
        return new Response(cdkeyEnvelope(), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const raw = init?.body;
      const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
      const body = JSON.parse(new TextDecoder().decode(bytes)) as {
        head: { cmdId: number; cmdSequence: number; data2?: string; requests?: unknown };
      } & Record<string, unknown>;
      const command = catalog.commands.find((entry) => entry.id === body.head.cmdId && entry.channel === 'http');
      const name = command?.name ?? `unknown-${body.head.cmdId}`;
      calls.push(name);
      requests.push({ name, body: body as unknown as Record<string, unknown> });
      /** 某个面板的状态；fixture 定义了每日项读取的每个面板。 */
      const stored = <T>(panelName: string): T => state.panels[panelName] as T;
      const periodOf = (id: unknown) =>
        stored<{ storePeriods: Array<{ id: number; buyCnt: number }> }>('UpCmdStorePeriodInfo').storePeriods.find(
          (entry) => entry.id === Number(id),
        );
      const head = (
        cmdId: number,
        seq: number,
        failed: boolean,
        state = failed ? 172 : 0,
        msg = failed ? '功能尚未解锁' : '',
      ) => ({
        headVersion: 0,
        cmdId,
        cmdVersion: catalog.constants.buildVersion,
        cmdLength: 0,
        cmdSequence: seq,
        timestamp: SERVER_NOW,
        cmdDataSplitLength: 0,
        success: !failed,
        state,
        msg,
        gain: '',
        properties: '',
        refresh: 0,
        crcVerify: 0,
      });
      const encode = (rawHead: Record<string, unknown>, reply: Record<string, unknown>) =>
        new Response(new TextEncoder().encode(JSON.stringify({ head: rawHead, ...reply })), { status: 200 });

      /** 单个请求造成的状态变化和应答体；被拒绝的请求不产生任何改动。 */
      const apply = (
        commandName: string,
        requestBody: Record<string, unknown>,
      ): { failed: boolean; reply: Record<string, unknown>; state?: number; msg?: string } => {
        const reply: Record<string, unknown> = {};
        const panel = state.panels[commandName];
        if ((panel !== undefined && state.failPanels.has(commandName)) || state.failCommands.has(commandName)) {
          return { failed: true, reply };
        }
        if (commandName === 'UpCmdXsdkConfig') Object.assign(reply, { url: 'https://ugsrv.test', id: 2, key: 'k3y' });
        else if (commandName === 'UpCmdAppLogin') {
          // 真实服务器每次登录都会换新 openId；玩家就是该 SDK 用户
          net.appLogins += 1;
          const openId = `open-${String(requestBody.token ?? '')}-${net.appLogins}`;
          net.sdkUids.set(openId, String(requestBody.xsdkUid ?? ''));
          Object.assign(reply, { openId });
        } else if (commandName === 'UpCmdLogin') {
          state.uid = `u-${net.sdkUids.get(String(requestBody.openId ?? '')) ?? 'unknown'}`;
          state.heartbeats = 0;
          Object.assign(reply, {
            uid: state.uid,
            sid: `sid-${String(requestBody.openId ?? '')}`,
            serverId: 1,
            flowType: 2,
            registered: true,
          });
        } else if (commandName === 'UpCmdLateLogin') Object.assign(reply, { secret: 's' });
        else if (commandName === 'UpCmdGetClientVars') Object.assign(reply, { value: '' });
        else if (commandName === 'UpCmdRelationshipInfo') {
          const type = Number(requestBody.type);
          const panel =
            type === 1 ? state.panels.UpCmdRelationshipInfoFriends : state.panels.UpCmdRelationshipInfoApply;
          if (panel !== undefined) Object.assign(reply, panel);
        } else if (commandName === 'UpCmdFriendList') {
          const token = state.uid.replace(/^u-sdk-/, '');
          Object.assign(reply, {
            friendsBaseInfo: [
              { uid: state.uid, nick: `玩家${token}`, head_url: `https://head.test/${token}.png`, platform: 0 },
              { uid: 'friend-1', nick: '好友一', head_url: '', platform: 0 },
            ],
            lastScoreData: [],
            highestScoreData: { score: 0, wave: 0 },
          });
        } else if (commandName === 'UpCmdIndex') {
          Object.assign(reply, state.index);
        } else if (commandName === 'UpCmdHeartbeat') {
          if (state.heartbeatExpired) return { failed: true, reply: {}, state: 16, msg: '会话已失效，请重新登录' };
          if (state.heartbeats === 0)
            Object.assign(reply, { sysMsgs: state.sysMsgs.map((message) => ({ ...message })) });
          state.heartbeats += 1;
        } else if (commandName === 'UpCmdGainReward') {
          const type = Number(requestBody.type);
          const ids = Array.isArray(requestBody.ids) ? (requestBody.ids as unknown[]).map(Number) : [];
          const statePo = state.index.rewardStatePo as { doing: string; finished: string };
          const segments = statePo.doing.split('#');
          const segment = segments[type - 1];
          if (segment !== undefined) {
            segments[type - 1] = segment
              .split(',')
              .filter((part) => part !== '' && !ids.includes(Number(part)))
              .join(',');
            statePo.doing = segments.join('#');
          }
          const finished = statePo.finished.split('#');
          while (finished.length < 4) finished.push('');
          const done = new Set(
            (finished[type - 1] ?? '')
              .split(',')
              .filter((part) => part !== '')
              .map(Number),
          );
          for (const id of ids) done.add(id);
          finished[type - 1] = [...done].join(',');
          statePo.finished = finished.join('#');
          for (const entry of state.index.rewardList as Array<{ type: number; sd_id: number; state: number }>) {
            if ((entry.type === type || entry.type === type - 1) && ids.includes(entry.sd_id)) entry.state = 0;
          }
        } else if (commandName === 'UpCmdSoloTowerSweep') {
          const num = Number(requestBody.num);
          const items = state.index.items as Array<Record<string, unknown>>;
          const ticket = items.find(
            (item) => item.type === 14 && item.sd_id === 131 && item.quality === 500 && item.level === 0,
          );
          const count = Number(ticket?.count ?? 0);
          if (ticket === undefined || !Number.isInteger(num) || num <= 0 || count < num) {
            return { failed: true, reply: {}, state: 172, msg: '剩余逐星信标数量不足' };
          }
          ticket.count = count - num;
          Object.assign(reply, { items: [] });
        } else if (commandName === 'UpCmdGiveAndGainAllFriendsEnergy') {
          const panel = state.panels.UpCmdRelationshipInfoFriends as Record<string, unknown> | undefined;
          const players = Array.isArray(panel?.playersInfo)
            ? (panel.playersInfo as Array<Record<string, unknown>>)
            : [];
          const friendsState = players.map((friend) => {
            const base = friend.baseInfo as Record<string, unknown> | undefined;
            return {
              fuid: String(base?.uid ?? friend.uid ?? ''),
              isFocus: friend.isFocus === true,
              canRecvEnergy: false,
              canSendEnergy: false,
            };
          });
          const received = players.filter((friend) => friend.canRecvEnergy === true).length;
          const po = state.index.playerPo as Record<string, unknown>;
          const values = String(po.nums_limit ?? '')
            .split(',')
            .map((part) => Number(part) || 0);
          while (values.length <= 52) values.push(0);
          values[52] = (values[52] ?? 0) + received;
          po.nums_limit = values.join(',');
          po.energy = Number(po.energy ?? 0) + received * 2;
          Object.assign(reply, { friendsState, recvEnergyNum: values[52] });
        } else if (commandName === 'UpCmdGainActionAward') {
          for (const award of state.index.actionAwards as Array<{ actionId: number; status: number }>) {
            if (award.actionId === Number(requestBody.actionId)) award.status = 1;
          }
        } else if (commandName === 'UpCmdSysmsgItem') {
          const ids = Array.isArray(requestBody.ids) ? (requestBody.ids as unknown[]).map(String) : [];
          for (const message of state.sysMsgs) {
            if (ids.includes(String(message.id))) message.state = 0;
          }
        } else if (commandName === 'UpCmdCdKey') {
          const code = String(requestBody.cdkeyCode ?? '');
          const reject = state.cdkeyRejects.get(code);
          if (reject !== undefined) return { failed: true, reply: {}, state: reject.state, msg: reject.msg };
          if (state.cdkeyUsed.has(code)) return { failed: true, reply: {}, state: 198, msg: '兑换码已使用' };
          state.cdkeyUsed.add(code);
          Object.assign(reply, { items: [{ id: 1, num: 1 }] });
        } else if (commandName === 'UpCmdGuildInfo') {
          const g = state.guild;
          Object.assign(reply, {
            info: {
              guildId: g.guildId,
              joinCd: 0,
              transferCd: 0,
              coin: g.coin,
              title: 0,
              version: 1,
              invitations: [],
              shopItems: [],
              contributeData: g.contributeData.map((entry) => ({ ...entry })),
              bossInfo: guildPlayerInfo(g),
            },
          });
        } else if (commandName === 'UpCmdGuildDetail') {
          const g = state.guild;
          Object.assign(reply, {
            info: {
              guildInfo: {
                guildId: g.guildId,
                name: g.name,
                shortName: g.shortName,
                exp: g.exp,
                level: g.level,
                leaderInfo: null,
                badge: '[]',
                autoJoin: false,
                requireCombatPower: 0,
                combatPower: 100000,
                memberNum: g.memberNum,
                declaration: g.declaration,
                notice: g.notice,
                showShortName: false,
                tag: 0,
              },
              appliers: [],
              members: [],
              bossInfo: guildPlayerInfo(g),
              modifyCdList: [],
            },
          });
        } else if (commandName === 'UpCmdGuildBossInfo') {
          const g = state.guild;
          Object.assign(reply, {
            bossInfo: {
              bossId: g.bossId,
              activityId: g.activityId,
              bossBattleOverTime: g.bossBattleOverTime,
              bossRefreshTime: g.bossRefreshTime,
              canChallengeTime: g.canChallengeTime,
              chosenEquipIds: [...g.chosenEquipIds],
            },
            bossPlayerInfo: guildPlayerInfo(g),
          });
        } else if (commandName === 'UpCmdGuildBossSweep') {
          const g = state.guild;
          if (g.sweepFail) return { failed: true, reply: {}, state: 172, msg: '功能尚未解锁' };
          const percent = GAME_TABLES.guild.constants.guildBossSweepPercent;
          const estimate = Math.max(Math.floor((g.weekDmgMax * percent) / 100), g.dailyDmgMax);
          g.bossDamage += estimate;
          g.dailyDmgMax = Math.max(g.dailyDmgMax, estimate);
          g.weekDmgMax = Math.max(g.weekDmgMax, estimate);
          g.bossChallengeTimes += 1;
          g.sweepCardCount = Math.max(0, g.sweepCardCount - GAME_TABLES.guild.constants.sweepConsumptionNum);
          for (const rawItem of state.index.items as Array<Record<string, unknown>>) {
            if (rawItem.id === 999001) rawItem.count = g.sweepCardCount;
          }
          Object.assign(reply, {
            bossDamage: String(g.bossDamage),
            bossChallengeTimes: g.bossChallengeTimes,
            bossCurStage: g.bossCurStage,
            bossCurHpPercent: g.bossCurHpPercent,
            dailyDmgMax: String(g.dailyDmgMax),
            weekDmgMax: String(g.weekDmgMax),
          });
        } else if (commandName === 'UpCmdGainGuildBossReward') {
          const g = state.guild;
          const type = Number(requestBody.type);
          const ids: number[] = [];
          if (type === 1) {
            for (const row of GAME_TABLES.guild.dailyRewards) {
              if (!g.dailyRewardGainedIds.includes(row.id) && g.bossDamage >= row.damage) ids.push(row.id);
            }
            g.dailyRewardGainedIds.push(...ids);
          } else {
            const maxStage = GAME_TABLES.guild.stageRewards.reduce((max, row) => Math.max(max, row.stage), 0);
            const stageMax = g.bossCurStage > maxStage || (g.bossCurStage === maxStage && g.bossCurHpPercent >= 100);
            for (const row of GAME_TABLES.guild.stageRewards) {
              if (!g.stageRewardGainedIds.includes(row.stage) && (g.bossCurStage > row.stage || stageMax))
                ids.push(row.stage);
            }
            g.stageRewardGainedIds.push(...ids);
          }
          Object.assign(reply, { gainRewardIds: ids });
        } else if (commandName === 'UpCmdGuildContribute') {
          const g = state.guild;
          if (g.contributeFailState !== undefined) {
            Object.assign(reply, { state: g.contributeFailState });
          } else {
            const type = Number(requestBody.type);
            const num = Number(requestBody.num);
            const row = GAME_TABLES.guild.contributes[String(type)];
            const entry = g.contributeData.find((item) => item.type === type);
            if (row !== undefined && entry !== undefined && num > 0 && entry.count + num <= row.limitNum) {
              entry.count += num;
              const cost = row.costNum * num;
              const po = state.index.playerPo as Record<string, unknown>;
              if (type === 1) po.m1 = Math.max(0, Number(po.m1) - cost);
              if (type === 2) po.m2 = Math.max(0, Number(po.m2) - cost);
              g.exp += row.addGuildExp;
              for (const ref of row.rewards) {
                if (ref[0] === 13 && ref[1] === 11) g.coin += ref[2] * num;
              }
              Object.assign(reply, {
                state: 0,
                count: entry.count,
                level: g.level,
                exp: g.exp,
                coin: g.coin,
                weeklyContribute: entry.count,
                totalContribute: entry.count,
              });
            } else {
              Object.assign(reply, { state: 10 });
            }
          }
        } else if (commandName === 'UpCmdGainNewbieBonus') {
          const panel = stored<Record<string, unknown>>('UpCmdNewbieBonusInfo');
          const gained = Array.isArray(panel.gainDays) ? (panel.gainDays as unknown[]).map(Number) : [];
          const added = Array.isArray(requestBody.days) ? (requestBody.days as unknown[]).map(Number) : [];
          panel.gainDays = [...new Set([...gained, ...added])].sort((left, right) => left - right);
          Object.assign(reply, panel);
        } else if (commandName === 'UpCmdGainDailyBonus') {
          const panel = stored<Record<string, unknown>>('UpCmdDailyBonusInfo');
          const gained = Array.isArray(panel.gainDays) ? (panel.gainDays as unknown[]).map(Number) : [];
          const added = Array.isArray(requestBody.days) ? (requestBody.days as unknown[]).map(Number) : [];
          panel.gainDays = [...new Set([...gained, ...added])].sort((left, right) => left - right);
          Object.assign(reply, panel);
        } else if (commandName === 'UpCmdGainTotalDailyBonus') {
          const panel = stored<Record<string, unknown>>('UpCmdDailyBonusInfo');
          const gained = Array.isArray(panel.gainTotalDays) ? (panel.gainTotalDays as unknown[]).map(Number) : [];
          panel.gainTotalDays = [...new Set([...gained, Number(requestBody.day)])].sort((left, right) => left - right);
          Object.assign(reply, panel);
        } else if (commandName === 'UpCmdSweep') {
          if (state.sweepRefuse) {
            return { failed: true, reply: {}, state: state.sweepRefuse.state, msg: state.sweepRefuse.msg };
          }
          const mode = Number(requestBody.type) === 3 ? GAME_TABLES.stages.hero : GAME_TABLES.stages.normal;
          const stageId = Number(requestBody.id);
          const subStageId = Number(requestBody.subId);
          const row = mode.info[String(stageId)]?.find((entry) => entry.subId === subStageId);
          const po = state.index.playerPo as Record<string, unknown>;
          const items = state.index.items as Array<Record<string, unknown>>;
          const card = items.find((item) => item.id === Number(requestBody.sweepCardId));
          if (row === undefined || card === undefined || Number(card.count ?? 0) <= 0) {
            return { failed: true, reply: {}, state: 16, msg: '扫荡卡不足' };
          }
          if (Number(po.energy ?? 0) < row.energy) {
            return { failed: true, reply: {}, state: 16, msg: '体力不足' };
          }
          po.energy = Number(po.energy) - row.energy;
          card.count = Number(card.count) - 1;
          Object.assign(reply, { m1: po.m1 });
        } else if (commandName === 'UpCmdBossSweep') {
          if (state.sweepRefuse) {
            return { failed: true, reply: {}, state: state.sweepRefuse.state, msg: state.sweepRefuse.msg };
          }
          const stageId = Number(requestBody.id);
          const subId = Number(requestBody.subId);
          const count = Number(requestBody.count);
          const stage = GAME_TABLES.boss.stages.find((entry) => entry.id === stageId);
          const sub = stage?.subs.find((entry) => entry.subId === subId);
          const panel = stored<{
            dailyNum: number;
            dailyBuyNum: number;
            nums: Array<{ id: number; subId: number; remains: number }>;
          }>('UpCmdBossPkData');
          const row = panel.nums.find((entry) => entry.id === stageId && entry.subId === subId);
          if (
            sub === undefined ||
            row === undefined ||
            count < 1 ||
            row.remains < count ||
            panel.dailyNum + panel.dailyBuyNum < count
          ) {
            return { failed: true, reply: {}, state: 16, msg: '次数不足' };
          }
          const po = state.index.playerPo as Record<string, unknown>;
          const free = Math.min(count, panel.dailyNum);
          const buy = count - free;
          const prices = String(state.index.bossPkCost1 ?? '')
            .split(',')
            .map((part) => Number.parseInt(part.trim(), 10))
            .filter((value) => Number.isFinite(value));
          let diamond = 0;
          if (buy > 0 && panel.dailyBuyNum > 0 && panel.dailyBuyNum <= prices.length) {
            const start = prices.length - panel.dailyBuyNum;
            for (let offset = 0; offset < Math.min(buy, prices.length); offset++)
              diamond += prices[start + offset] ?? 0;
          }
          po.m1 = Math.max(0, Number(po.m1 ?? 0) - sub.prize * count);
          po.m2 = Math.max(0, Number(po.m2 ?? 0) - diamond);
          panel.dailyNum -= free;
          panel.dailyBuyNum -= buy;
          row.remains -= count;
          Object.assign(reply, { m1: po.m1 });
        } else if (commandName === 'UpCmdPeriodSweep') {
          if (state.sweepRefuse) {
            return { failed: true, reply: {}, state: state.sweepRefuse.state, msg: state.sweepRefuse.msg };
          }
          const stageId = Number(requestBody.id);
          const subId = Number(requestBody.subId);
          const count = Number(requestBody.count);
          const stage = GAME_TABLES.period.stages.find((entry) => entry.id === stageId);
          const sub = stage?.subs.find((entry) => entry.subId === subId);
          const panel = stored<{
            nums: Array<{ id: number; remains: number; isOpen: boolean }>;
          }>('UpCmdPeriodPkData');
          const row = panel.nums.find((entry) => entry.id === stageId);
          const po = state.index.playerPo as Record<string, unknown>;
          const energyCost = (sub?.energy ?? 0) * count;
          if (
            sub === undefined ||
            row === undefined ||
            !row.isOpen ||
            row.remains < count ||
            Number(po.energy ?? 0) < energyCost
          ) {
            return { failed: true, reply: {}, state: 16, msg: '次数或体力不足' };
          }
          po.energy = Number(po.energy) - energyCost;
          row.remains -= count;
          Object.assign(reply, { m1: po.m1 });
        } else if (panel !== undefined) {
          Object.assign(reply, panel);
        } else if (commandName === 'UpCmdBuyStorePeriod') {
          const period = periodOf(requestBody.id);
          if (period) period.buyCnt += 1;
        } else if (commandName === 'UpCmdTurnTableLastRefreshTime') {
          // 转盘表自展示以来未被刷新
          Object.assign(reply, { refreshMillis: stored<Record<string, unknown>>('UpCmdTurnTableShow').refreshMillis });
        } else if (commandName === 'UpCmdTurnTableBuy') {
          // `NWheel.onLotterySuccess`：优先消耗免费次数
          const table = stored<{ freeTime: number; alreadyBuyTime: number }>('UpCmdTurnTableShow');
          table.freeTime = Math.max(0, table.freeTime - 1);
          table.alreadyBuyTime += 1;
          Object.assign(reply, { result: [] });
        } else if (commandName === 'UpCmdSEquipShopBuy') {
          const shop = stored<{ shopItems: Array<{ id: number; buyCount: number }> }>('UpCmdSEquipShopInfo');
          const item = shop.shopItems.find((entry) => entry.id === Number(requestBody.shopItemId));
          if (item) item.buyCount += 1;
          Object.assign(reply, { id: requestBody.shopItemId, buyCount: item?.buyCount ?? 1, coin: 12 });
        } else if (commandName === 'UpCmdGainIdleBonus') {
          // 奖励已领取：冷却重新开始
          Object.assign(stored<Record<string, unknown>>('UpCmdIdleBonusInfo'), { lastGainTime: SERVER_NOW, bonus: [] });
          Object.assign(reply, { lastGainTime: SERVER_NOW });
        } else if (commandName === 'UpCmdGainQuickIdleBonus') {
          const idle = stored<{ quickAdCnt: number; quickFreeCnt: number }>('UpCmdIdleBonusInfo');
          if (requestBody.type === 1) idle.quickAdCnt += 1;
          else idle.quickFreeCnt += 1;
          Object.assign(reply, { quickBonus: [] });
        } else if (commandName === 'UpCmdGainDailyTaskReward') {
          const po = state.index.dailyTaskPo as { flags: string };
          const flags = po.flags.split(',');
          const index = Number(requestBody.index);
          if (index >= 0 && index < flags.length) flags[index] = '1';
          po.flags = flags.join(',');
        } else if (commandName === 'UpCmdFundMonthlyGain') {
          const monthly = stored<{ fundMonthly: { nodes: Array<{ id: number; freeStatus: number; status: number }> } }>(
            'UpCmdFundMonthlyInfo',
          ).fundMonthly;
          for (const sent of (requestBody.nodes as Array<{ id: number; freeBonus: boolean; bonus: boolean }>) ?? []) {
            const node = monthly.nodes.find((entry) => entry.id === sent.id);
            if (node === undefined) continue;
            if (sent.freeBonus) node.freeStatus = 1;
            if (sent.bonus) node.status = 1;
          }
        } else if (commandName === 'UpCmdGainFund') {
          // `StoreFundPayData.refreshNodesState`：请求的每一部分都被标记为已领取
          for (const fund of stored<{ funds: Fund[] }>('UpCmdFundInfo').funds) {
            if (fund.type !== requestBody.type || fund.phaseId !== requestBody.phaseId) continue;
            for (const sent of requestBody.nodes as GainNode[]) {
              const node = fund.nodes.find((entry) => entry.id === sent.id);
              if (node === undefined) continue;
              if (sent.freeBonus) node.freeStatus = 1;
              if (sent.bonus) node.status = 2;
            }
          }
        } else if (commandName === 'UpCmdBuyStoreFree') {
          // `StoreMgr.refreshStoreFrees(t.id, t.num)`：应答带有商品及当天已领取的总数
          const free = (state.index.storeFrees as Array<{ id: number; buyCnt: number }>).find(
            (entry) => entry.id === Number(requestBody.id),
          );
          if (free) free.buyCnt += Number(requestBody.num);
          Object.assign(reply, { id: requestBody.id, num: free?.buyCnt ?? Number(requestBody.num) });
        } else if (commandName === 'UpCmdBuy') {
          const buyType = Number((requestBody.clientContext as { buyItemType?: number } | undefined)?.buyItemType ?? 0);
          if (buyType === 1 || buyType === 4) {
            // 每日体力：把 nums_limit 的第 4 / 第 40 项加一，并更新体力 / 钻石
            const po = state.index.playerPo as Record<string, unknown>;
            const raw = typeof po.nums_limit === 'string' ? po.nums_limit : '';
            const parts = raw === '' ? [] : raw.split(',').map((part) => part.trim() || '0');
            while (parts.length < 40) parts.push('0');
            const position = buyType === 1 ? 3 : 39;
            parts[position] = String((Number.parseInt(parts[position] ?? '', 10) || 0) + 1);
            po.nums_limit = parts.join(',');
            if (buyType === 1) {
              po.m2 = Math.max(0, Number(po.m2) - 50);
              po.energy = Number(po.energy) + 100;
            } else {
              po.energy = Number(po.energy) + 50;
            }
            Object.assign(reply, {});
          } else {
            // 寻宝广告抽奖：`setOneTreasureHuntData(a)` —— 应答就是该宝箱，其免费抽取重新进入冷却
            const box = stored<{ explores: Array<{ boxType: number; adsCdTime: number; dayLeftNum: number }> }>(
              'UpCmdTreasureHunt',
            ).explores.find(
              (entry) => entry.boxType === ((requestBody.sdTargetData as { sd_id: number }).sd_id === 21 ? 70 : 71),
            );
            if (box !== undefined) {
              box.adsCdTime = SERVER_NOW + 3_600_000;
              box.dayLeftNum -= 1;
            }
            Object.assign(reply, box ?? {});
          }
        } else if (commandName === 'UpCmdDecadeUniteSendBullet') {
          // `danmakuDiamondGained = !0`：当天首次发送已支付钻石
          stored<{ firstSend: boolean }>('UpCmdDecadeUniteInfo').firstSend = false;
          Object.assign(reply, { message: requestBody.presetMessage });
        } else if (commandName === 'UpCmdGainDecadeUniteInviteReward') {
          stored<{ invite: Record<string, unknown> }>('UpCmdDecadeUniteInfo').invite.inviteRewardState = 1;
          Object.assign(reply, { invitedNum: 2 });
        }
        return { failed: false, reply };
      };

      if (name === 'UpCmdMultiRequest') {
        if (state.failCommands.has(name)) {
          return encode(head(2000 + (command?.id ?? 0), body.head.cmdSequence, true), {});
        }
        const childBodies = Array.isArray(body.requests) ? (body.requests as Array<Record<string, unknown>>) : [];
        const responses = childBodies.map((childBody) => {
          const childHead = childBody.head as { cmdId: number; cmdSequence: number };
          const childCommand = catalog.commands.find(
            (entry) => entry.id === childHead.cmdId && entry.channel === 'http',
          );
          const childName = childCommand?.name ?? `unknown-${childHead.cmdId}`;
          requests.push({ name: childName, body: childBody });
          const result = apply(childName, childBody);
          return {
            cmdId: childHead.cmdId,
            data: {
              head: head(
                2000 + (childCommand?.id ?? 0),
                childHead.cmdSequence,
                result.failed,
                result.state,
                result.msg,
              ),
              ...result.reply,
            },
          };
        });
        return encode(head(2000 + (command?.id ?? 0), body.head.cmdSequence, false), { responses });
      }
      const result = apply(name, body);
      return encode(
        head(2000 + (command?.id ?? 0), body.head.cmdSequence, result.failed, result.state, result.msg),
        result.reply,
      );
    },
  };
  return net;
}

/** `DownCmdFundInfo.funds` 中的一项。 */
interface Fund {
  type: number;
  phaseId: number;
  status: number;
  nodes: Array<{ id: number; freeStatus: number; status: number }>;
}

/** `GainFundRequestData.nodes` 中的一项，按领取时的发送格式。 */
interface GainNode {
  id: number;
  freeBonus: boolean;
  bonus: boolean;
}

function loginResult(token: string): XsdkLoginResult {
  return {
    uid: `sdk-${token}`,
    name: `玩家${token}`,
    loginName: `login-${token}`,
    accountType: 4,
    token,
    newAccount: '0',
    wxOpenID: `wx-${token}`,
  };
}

/** 测试可驱动的二维码提供方：自行发出二维码，然后等待 finish() 或 fail()。 */
class FakeQr implements QrProvider {
  readonly options: WeChatQrLoginOptions;
  cancelled = false;
  #listeners: { qrcode: Array<(code: QrCodeEvent) => void>; scanned: Array<() => void> } = { qrcode: [], scanned: [] };
  #resolve: ((value: XsdkLoginResult) => void) | undefined;
  #reject: ((err: Error) => void) | undefined;
  readonly #result: Promise<XsdkLoginResult>;

  constructor(options: WeChatQrLoginOptions) {
    this.options = options;
    this.#result = new Promise<XsdkLoginResult>((resolve, reject) => {
      this.#resolve = resolve;
      this.#reject = reject;
    });
    this.#result.catch(() => undefined);
    queueMicrotask(() => this.emitQrcode());
  }

  on<K extends keyof QrProviderEvents>(event: K, listener: QrProviderEvents[K]): () => void {
    if (event === 'qrcode') {
      const fn = listener as (code: QrCodeEvent) => void;
      this.#listeners.qrcode.push(fn);
      return () => {
        const index = this.#listeners.qrcode.indexOf(fn);
        if (index >= 0) this.#listeners.qrcode.splice(index, 1);
      };
    }
    const fn = listener as () => void;
    this.#listeners.scanned.push(fn);
    return () => {
      const index = this.#listeners.scanned.indexOf(fn);
      if (index >= 0) this.#listeners.scanned.splice(index, 1);
    };
  }

  cancel(): void {
    this.cancelled = true;
    this.#reject?.(new QrLoginError('stopped', 'the QR login was stopped'));
  }

  obtainLoginResult(): Promise<XsdkLoginResult> {
    return this.#result;
  }

  emitQrcode(): void {
    const code: QrCodeEvent = {
      uuid: 'uuid-1',
      appName: '雷霆战机集结',
      image: new Uint8Array([1, 2, 3]),
      dataUrl: 'data:image/jpeg;base64,AQID',
      url: 'https://open.weixin.qq.com/connect/confirm?uuid=uuid-1',
    };
    for (const fn of [...this.#listeners.qrcode]) fn(code);
  }

  emitScanned(): void {
    for (const fn of [...this.#listeners.scanned]) fn();
  }

  finish(token: string): void {
    this.#resolve?.(loginResult(token));
  }

  fail(err: Error): void {
    this.#reject?.(err);
  }
}

async function waitFor<T>(check: () => T | undefined, timeoutMs = 3000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = check();
    if (value !== undefined) return value;
    if (Date.now() - started > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

type App = ReturnType<typeof createApp>;

interface Reply<T> {
  status: number;
  body: T;
}

async function registerOn(app: App, email: string, name?: string): Promise<{ cookie: string; user: User }> {
  const codeResponse = await app.request('/api/auth/request-code', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(codeResponse.status, 200);
  const code = (await codeResponse.json()) as RequestCodeResult;
  const response = await app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email,
      code: code.devCode,
      password: 'password-123',
      ...(name === undefined ? {} : { name }),
    }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? '';
  const body = (await response.json()) as AuthResult;
  return { cookie, user: body.user };
}

function setup(
  options: {
    idleOfflineMs?: number;
    presenceGraceMs?: number;
    heartbeatOptions?: HeartbeatOptions;
    versionCheckTtlMs?: number;
    quickClaimDebounceMs?: number;
  } = {},
) {
  const store = new Store({ path: ':memory:' });
  const bus = new EventBus();
  const net = makeNet();
  const qrs: FakeQr[] = [];
  const events: ServerEvent[] = [];
  const cdkeys = new CdkeyService({ store, fetch: net.fetch, now: () => SERVER_NOW });
  const game = new GameManager({
    store,
    bus,
    ns: async () => fakeNs,
    fetch: net.fetch,
    cdkeys,
    qrFactory: (options) => {
      const qr = new FakeQr(options);
      qrs.push(qr);
      return qr;
    },
    logger: noopLogger,
    pacing: false,
    ...(options.idleOfflineMs === undefined ? {} : { idleOfflineMs: options.idleOfflineMs }),
    ...(options.presenceGraceMs === undefined ? {} : { presenceGraceMs: options.presenceGraceMs }),
    ...(options.heartbeatOptions === undefined ? {} : { heartbeatOptions: options.heartbeatOptions }),
    ...(options.versionCheckTtlMs === undefined ? {} : { versionCheckTtlMs: options.versionCheckTtlMs }),
    ...(options.quickClaimDebounceMs === undefined ? {} : { quickClaimDebounceMs: options.quickClaimDebounceMs }),
  });
  const app = createApp({ store, bus, game, log: () => undefined });
  const stopTestEvents = bus.subscribe((event) => events.push(event));

  const call = async <T>(method: string, url: string, cookie?: string, payload?: unknown): Promise<Reply<T>> => {
    const response = await app.request(url, {
      method,
      headers: {
        ...(cookie === undefined ? {} : { cookie }),
        ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const body = (await response.json().catch(() => undefined)) as T;
    return { status: response.status, body };
  };
  const qrState = (id: string, user: User): QrState | undefined => game.qr(id, { id: user.id });

  const qrLogin = async (cookie: string, token: string): Promise<number> => {
    const started = await call<QrResult>('POST', '/api/game/qr', cookie);
    assert.equal(started.status, 200);
    const provider = qrs.at(-1);
    assert.ok(provider, 'a QR provider was created');
    provider.finish(token);
    const success = await waitFor(() =>
      events.find(
        (event) =>
          event.kind === 'qr' &&
          (event.data as QrState).id === started.body.qr.id &&
          (event.data as QrState).status === 'success',
      ),
    );
    return (success.data as QrState).accountId ?? 0;
  };

  return {
    app,
    store,
    bus,
    net,
    qrs,
    events,
    game,
    cdkeys,
    call,
    qrState,
    qrLogin,
    stopTestEvents,
    register: (email: string, name?: string) => registerOn(app, email, name),
  };
}

test('game version and notices need no login; notices are filtered and cached', async () => {
  const h = setup();
  const version = await h.call<GameVersion>('GET', '/api/game/version');
  assert.equal(version.status, 200);
  assert.deepEqual(version.body, {
    clientVersion: '1.33.10',
    buildVersion: 13310,
    protocolVersion: 0,
    bundleHash: '39edeb29',
    httpCommands: HTTP_COMMAND_COUNT,
    wsCommands: WS_COMMAND_COUNT,
    zone: 3,
    zoneUrl: 'https://wxmini.jj5agame.com/p.f',
    zoneUrl2: 'https://clover-wxmini.lightboat.games/p.f',
    cdnUrl: catalog.constants.cdnUrl,
  });

  const notices = await h.call<GameNotices>('GET', '/api/game/notices');
  assert.equal(notices.status, 200);
  assert.deepEqual(
    notices.body.notices.map((notice) => notice.title),
    ['维护公告'],
    'only the current App-channel notice',
  );
  assert.equal(notices.body.total, 3);
  assert.equal(notices.body.source, 'cdn');
  assert.equal(h.net.noticesRequests, 1);
  await h.call<GameNotices>('GET', '/api/game/notices');
  assert.equal(h.net.noticesRequests, 1, 'the second call is served from the cache');
});

test('notices failure is a 502 with the reason', async () => {
  const h = setup();
  h.net.failNotices = true;
  const reply = await h.call<ApiError>('GET', '/api/game/notices');
  assert.equal(reply.status, 502);
  assert.match(reply.body.error, /公告获取失败/);
});

test('applyHotUpdate reloads the catalog and the reported game version', async () => {
  const h = setup();
  const next = {
    ...catalog,
    source: { ...catalog.source, bundle: 'hot-update/deadbeef.decrypted/assets/main/index.11111.js' },
    constants: { ...catalog.constants, buildVersion: 77777, clientVersion: '9.9.9' },
  };
  h.game.applyHotUpdate(next);
  const version = await h.call<GameVersion>('GET', '/api/game/version');
  assert.equal(version.status, 200);
  assert.equal(version.body.buildVersion, 77777);
  assert.equal(version.body.clientVersion, '9.9.9');
  assert.equal(version.body.bundleHash, 'deadbeef');
});

test('game version check compares the local catalog with the published hot-update version', async () => {
  const h = setup();
  const before = Date.now();
  const check = await h.call<GameVersionCheck>('GET', '/api/game/version/check');
  const after = Date.now();
  assert.equal(check.status, 200);
  const { url, checkedAt, ...rest } = check.body;
  assert.deepEqual(rest, {
    currentHash: '39edeb29',
    currentVersion: '1.33.10',
    currentBuild: 13310,
    latestHash: '50a1b2c3',
    latestTimestamp: 1798510867,
    updateAvailable: true,
    forceHotUpdateHash: '50a1b2c3',
    forceHotUpdateTimestamp: 1798510867,
    forceUpgradeHash: '69b3e070',
    forceUpgradeTimestamp: 1793684429,
    packageUrl: 'https://wxmini-cdn.jj5agame.com/clover-app/android-official/prod/pkg/69b3e070.apk',
  });
  assert.ok(checkedAt >= before && checkedAt <= after);
  assert.equal(url, `https://wxmini-cdn.jj5agame.com/clover-app/android-official/prod/top-version.json?t=${checkedAt}`);
  assert.equal(h.net.versionCheckRequests, 1);
  await h.call<GameVersionCheck>('GET', '/api/game/version/check');
  assert.equal(h.net.versionCheckRequests, 1, 'the second call is served from the cache');
});

test('game version check reports up to date, refetches after expiry, and reports failures', async () => {
  const h = setup({ versionCheckTtlMs: 0 });
  h.net.versionHash = '39edeb29';
  const current = await h.call<GameVersionCheck>('GET', '/api/game/version/check');
  assert.equal(current.status, 200);
  assert.equal(current.body.updateAvailable, false, 'the online hash matches the local bundle');

  h.net.versionHash = '50a1b2c3';
  const next = await h.call<GameVersionCheck>('GET', '/api/game/version/check');
  assert.equal(next.status, 200);
  assert.equal(next.body.updateAvailable, true);
  assert.equal(h.net.versionCheckRequests, 2, 'a zero TTL skips the cache');

  h.net.failVersionCheck = true;
  const failed = await h.call<ApiError>('GET', '/api/game/version/check');
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /版本检测失败/);
});

test('anonymous callers are refused on the account and QR routes', async () => {
  const h = setup();
  const endpoints: Array<[string, string]> = [
    ['GET', '/api/game/accounts'],
    ['POST', '/api/game/qr'],
    ['GET', '/api/game/qr/x'],
    ['DELETE', '/api/game/qr/x'],
    ['POST', '/api/game/accounts/1/relogin'],
    ['POST', '/api/game/accounts/1/quick-claim/preferences'],
    ['POST', '/api/game/accounts/1/quick-claim'],
    ['POST', '/api/game/accounts/1/online'],
    ['POST', '/api/game/accounts/1/offline'],
    ['DELETE', '/api/game/accounts/1'],
    ['GET', '/api/game/accounts/1/logs'],
    ['GET', '/api/game/accounts/1/cdkeys'],
    ['POST', '/api/game/accounts/1/cdkeys/redeem'],
    ['GET', '/api/game/accounts/1/guild'],
    ['POST', '/api/game/accounts/1/guild/refresh'],
    ['POST', '/api/game/accounts/1/guild/action'],
    ['GET', '/api/game/accounts/1/equipment'],
    ['POST', '/api/game/accounts/1/equipment/action'],
  ];
  for (const [method, url] of endpoints) {
    const reply = await h.call<ApiError>(method, url);
    assert.equal(reply.status, 401, `${method} ${url}`);
  }
});

test('QR login binds the account, saves the session in SQLite and brings it online', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com', '站长');

  const started = await h.call<QrResult>('POST', '/api/game/qr', owner.cookie);
  assert.equal(started.status, 200);
  assert.equal(started.body.qr.status, 'qrcode');
  assert.match(started.body.qr.dataUrl ?? '', /^data:image\/jpeg;base64,/);
  assert.equal(started.body.qr.appName, '雷霆战机集结');
  const loginId = started.body.qr.id;
  assert.ok(h.events.some((event) => event.kind === 'qr' && (event.data as QrState).status === 'qrcode'));

  const provider = h.qrs[0];
  assert.ok(provider);
  assert.match(provider.options.deviceId ?? '', /^[0-9a-f]{32}$/);
  assert.equal(provider.options.ug.baseUrl, 'https://ugsrv.test');
  assert.ok(h.net.calls.includes('UpCmdXsdkConfig'));

  provider.emitScanned();
  await waitFor(() => h.events.find((event) => event.kind === 'qr' && (event.data as QrState).status === 'scanned'));

  provider.finish('a');
  const success = await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'qr' && (event.data as QrState).id === loginId && (event.data as QrState).status === 'success',
    ),
  );
  assert.equal((success.data as QrState).accountId, 1);
  assert.ok(
    h.events.some(
      (event) =>
        event.kind === 'account' &&
        (event.data as AccountEventData).action === 'online' &&
        (event.data as AccountEventData).accountId === 1,
    ),
  );

  const listed = await h.call<GameAccountsResult>('GET', '/api/game/accounts', owner.cookie);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.accounts.length, 1);
  const account = listed.body.accounts[0]!;
  assert.equal(account.id, 1);
  assert.equal(account.ownerId, owner.user.id);
  assert.equal(account.ownerName, '站长');
  assert.equal(account.ownerEmail, 'owner@qq.com');
  assert.equal(account.name, '玩家a');
  assert.equal(account.nickname, '玩家a', 'the in-game nickname comes from the self entry of DownCmdFriendList');
  assert.equal(account.loginName, 'login-a');
  assert.equal(account.xsdkUid, 'sdk-a');
  assert.equal(account.deviceId, provider.options.deviceId, 'the account keeps the device id its QR login used');
  assert.equal(account.gameUid, 'u-sdk-a');
  assert.equal(account.serverId, 1);
  assert.equal(account.online, true);
  assert.ok((account.onlineSince ?? 0) > 0);
  assert.ok((account.lastLoginAt ?? 0) > 0);
  const json = JSON.stringify(listed.body);
  assert.equal(json.includes('sid-'), false, 'no session credential leaves the server');
  assert.equal(json.includes('"open-a-1"'), false, 'no openId leaves the server');
  assert.equal(json.includes('openId'), false, 'no openId field leaves the server');

  const row = h.store.gameAccount(1);
  assert.equal(row?.openId, 'open-a-1');
  assert.equal(row?.sid, 'sid-open-a-1');
  assert.equal(row?.uid, 'u-sdk-a');
  assert.equal(row?.deviceId, provider.options.deviceId);
  assert.equal(row?.xsdkToken, 'a', 'the SDK loginResult token is kept for the next UpCmdAppLogin');
  assert.equal(row?.newAccount, 0);
  assert.deepEqual(
    h.net.calls.filter((name) => name !== 'UpCmdHeartbeat'),
    ['UpCmdXsdkConfig', ...LOGIN_CALLS],
    'the QR login runs the client post-login pipeline in order',
  );
  const firstIndex = h.net.requests.find((request) => request.name === 'UpCmdIndex');
  assert.ok(firstIndex);
  assert.equal(
    (firstIndex.body.head as Record<string, unknown>).data2,
    '',
    'the first UpCmdIndex of a process carries head.data2',
  );

  const fetched = await h.call<QrResult>('GET', `/api/game/qr/${loginId}`, owner.cookie);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.qr.status, 'success');
  assert.equal(fetched.body.qr.accountId, 1);

  // 普通扫码登录总会新增一个使用独立设备 ID 的账号，即使是同一个 SDK 用户
  const again = await h.call<QrResult>('POST', '/api/game/qr', owner.cookie);
  assert.equal(again.status, 200);
  assert.equal(again.body.qr.mode, 'add');
  const second = h.qrs[1];
  assert.ok(second);
  assert.notEqual(second.options.deviceId, provider.options.deviceId, 'each QR attempt uses its own device id');
  await h.call<{ ok: true }>('DELETE', `/api/game/qr/${again.body.qr.id}`, owner.cookie);

  const added = await h.call<QrResult>('POST', '/api/game/qr', owner.cookie);
  assert.equal(added.status, 200);
  const third = h.qrs[2];
  assert.ok(third);
  third.finish('a');
  const addedDone = await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'qr' &&
        (event.data as QrState).id === added.body.qr.id &&
        (event.data as QrState).status === 'success',
    ),
  );
  assert.equal((addedDone.data as QrState).accountId, 2, 'scanning the same SDK user again adds a second row');
  assert.equal(h.store.gameAccounts().length, 2);
  assert.equal(h.store.gameAccount(1)?.deviceId, provider.options.deviceId, 'the first row keeps its device id');
  assert.equal(h.store.gameAccount(2)?.deviceId, third.options.deviceId);
  assert.equal(h.store.gameAccount(2)?.xsdkUid, 'sdk-a');

  // 已有账号重新登录会保留其设备 ID，且只更新该行
  const relogin = await h.call<QrResult>('POST', '/api/game/accounts/1/relogin', owner.cookie);
  assert.equal(relogin.status, 200);
  assert.equal(relogin.body.qr.mode, 'relogin');
  assert.equal(relogin.body.qr.accountId, 1);
  const fourth = h.qrs[3];
  assert.ok(fourth);
  assert.equal(fourth.options.deviceId, provider.options.deviceId, "re-login uses the account's own device id");
  fourth.finish('a');
  const reloginDone = await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'qr' &&
        (event.data as QrState).id === relogin.body.qr.id &&
        (event.data as QrState).status === 'success',
    ),
  );
  assert.equal((reloginDone.data as QrState).accountId, 1);
  assert.equal(h.store.gameAccounts().length, 2, 're-login does not add a row');
  assert.equal(h.store.gameAccount(1)?.deviceId, provider.options.deviceId, 'the device id is unchanged');
  assert.notEqual(h.store.gameAccount(1)?.openId, 'open-a-1', 'the session credentials were refreshed');
  assert.equal(h.store.gameAccount(2)?.deviceId, third.options.deviceId);
});

test('each game account is visible and controllable only by its owner, admins included', async () => {
  const h = setup();
  const admin = await h.register('admin@qq.com', '管理员'); // 第一个用户 → admin
  const bob = await h.register('bob@qq.com', '小B'); // 第二个 → user
  assert.equal(admin.user.role, 'admin');
  assert.equal(bob.user.role, 'user');

  assert.equal(await h.qrLogin(admin.cookie, 'a'), 1);
  assert.equal(await h.qrLogin(bob.cookie, 'b'), 2);

  const adminList = await h.call<GameAccountsResult>('GET', '/api/game/accounts', admin.cookie);
  assert.deepEqual(
    adminList.body.accounts.map((account) => [account.id, account.ownerEmail]),
    [[1, 'admin@qq.com']],
  );
  const bobList = await h.call<GameAccountsResult>('GET', '/api/game/accounts', bob.cookie);
  assert.deepEqual(
    bobList.body.accounts.map((account) => account.id),
    [2],
  );
  assert.deepEqual(
    adminList.body.accounts.map((account) => account.nickname),
    ['玩家a'],
    'only their own account, with its nickname',
  );
  assert.deepEqual(
    bobList.body.accounts.map((account) => account.nickname),
    ['玩家b'],
  );
  const adminDevice = adminList.body.accounts[0]?.deviceId ?? '';
  const bobDevice = bobList.body.accounts[0]?.deviceId ?? '';
  assert.match(adminDevice, /^[0-9a-f]{32}$/);
  assert.match(bobDevice, /^[0-9a-f]{32}$/);
  assert.notEqual(adminDevice, bobDevice, 'each game account has its own device id');

  // 账号的每项功能都仅限所有者：管理员操作他人账号同样被拒绝
  const endpoints: Array<[string, string, unknown?]> = [
    ['GET', '/api/game/accounts/2'],
    ['GET', '/api/game/accounts/2/logs'],
    ['GET', '/api/game/accounts/2/cdkeys'],
    ['POST', '/api/game/accounts/2/cdkeys/redeem', { all: true }],
    ['POST', '/api/game/accounts/2/relogin'],
    ['POST', '/api/game/accounts/2/refresh'],
    ['POST', '/api/game/accounts/2/claim', { kind: 'mail', id: 1 }],
    ['POST', '/api/game/accounts/2/online'],
    ['POST', '/api/game/accounts/2/offline'],
    ['DELETE', '/api/game/accounts/2'],
  ];
  for (const [method, url, payload] of endpoints) {
    const denied = await h.call<ApiError>(method, url, admin.cookie, payload);
    assert.equal(denied.status, 403, `admin ${method} ${url}`);
    assert.equal(denied.body.error, '这不是你的游戏账号');
  }
  for (const [method, url] of [
    ['POST', '/api/game/accounts/1/offline'],
    ['POST', '/api/game/accounts/1/online'],
    ['DELETE', '/api/game/accounts/1'],
  ] as const) {
    const denied = await h.call<ApiError>(method, url, bob.cookie);
    assert.equal(denied.status, 403, `bob ${method} ${url}`);
    assert.equal(denied.body.error, '这不是你的游戏账号');
  }
  // 所有者仍可控制自己的账号
  const off = await h.call<{ account: GameAccount }>('POST', '/api/game/accounts/2/offline', bob.cookie);
  assert.equal(off.status, 200);
  assert.equal(off.body.account.online, false);

  // 扫码登录同样仅限所有者，管理员也不例外
  const bobQr = await h.call<QrResult>('POST', '/api/game/qr', bob.cookie);
  assert.equal(bobQr.status, 200);
  assert.equal((await h.call<ApiError>('GET', `/api/game/qr/${bobQr.body.qr.id}`, admin.cookie)).status, 403);
  assert.equal((await h.call<ApiError>('DELETE', `/api/game/qr/${bobQr.body.qr.id}`, admin.cookie)).status, 403);
  await h.call<{ ok: true }>('DELETE', `/api/game/qr/${bobQr.body.qr.id}`, bob.cookie);

  // 通过扫码添加对所有人开放：另一个控制台用户可以在新设备上绑定同一个 SDK 用户
  const carol = await h.register('carol@qq.com');
  const started = await h.call<QrResult>('POST', '/api/game/qr', carol.cookie);
  const provider = h.qrs.at(-1);
  assert.ok(provider);
  provider.finish('a'); // sdk-a 也是管理员的
  const failed = await waitFor(() => {
    const state = h.qrState(started.body.qr.id, carol.user);
    return state?.status === 'success' ? state : undefined;
  });
  assert.equal(failed.accountId, 3);
  const carolAccounts = (await h.call<GameAccountsResult>('GET', '/api/game/accounts', carol.cookie)).body.accounts;
  assert.equal(carolAccounts.length, 1);
  assert.equal(carolAccounts[0]?.deviceId, provider.options.deviceId);
  assert.equal(h.store.gameAccounts().length, 3);

  // 重新登录也仅限该账号的所有者
  const deniedRelogin = await h.call<ApiError>('POST', '/api/game/accounts/1/relogin', carol.cookie);
  assert.equal(deniedRelogin.status, 403);
  assert.equal((await h.call<ApiError>('POST', '/api/game/accounts/2/relogin', admin.cookie)).status, 403);
  assert.equal((await h.call<ApiError>('POST', '/api/game/accounts/999/relogin', carol.cookie)).status, 404);
  assert.equal((await h.call<ApiError>('POST', '/api/game/accounts/abc/relogin', carol.cookie)).status, 400);
  assert.equal((await h.call<ApiError>('POST', '/api/game/accounts/1/relogin')).status, 401);
});

test('offline stops the heartbeat, online logs in again, remove deletes the account', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  assert.equal(accountId, 1);
  await waitFor(() => (h.net.calls.includes('UpCmdHeartbeat') ? true : undefined));

  const off = await h.call<{ account: GameAccount }>('POST', `/api/game/accounts/${accountId}/offline`, owner.cookie);
  assert.equal(off.status, 200);
  assert.equal(off.body.account.online, false);
  assert.equal(h.store.gameAccount(accountId)?.openId, 'open-a-1', 'the row and its openId stay for the next online');

  const callsBefore = h.net.calls.length;
  const appLoginsBefore = h.net.calls.filter((name) => name === 'UpCmdAppLogin').length;
  const loginsBefore = h.net.calls.filter((name) => name === 'UpCmdLogin').length;
  const deviceBefore = h.store.gameAccount(accountId)?.deviceId;
  assert.equal(h.net.autoLoginCalls, 0, 'the QR login does not call /user/autoLogin');
  const on = await h.call<{ account: GameAccount }>('POST', `/api/game/accounts/${accountId}/online`, owner.cookie);
  assert.equal(on.status, 200);
  assert.equal(on.body.account.online, true);
  assert.equal(on.body.account.gameUid, 'u-sdk-a', "the game uid is the player's: it does not change with the login");
  assert.equal(on.body.account.deviceId, deviceBefore, 'going online keeps the account on its own device id');
  assert.equal(
    h.net.calls.filter((name) => name === 'UpCmdAppLogin').length,
    appLoginsBefore + 1,
    'going online logs in from the stored SDK loginResult again, as a restarted client does',
  );
  assert.equal(
    h.net.calls.filter((name) => name === 'UpCmdLogin').length,
    loginsBefore + 1,
    'going online opens a new front connection with UpCmdLogin',
  );
  assert.deepEqual(
    h.net.calls
      .slice(callsBefore)
      .filter((name) => name !== 'UpCmdHeartbeat')
      .slice(0, ONLINE_CALLS.length),
    ONLINE_CALLS,
    'the whole launch chain runs again, in the client order',
  );
  // 上线会在 UpCmdAppLogin 之前通过 SDK 的 /user/autoLogin 刷新 token
  assert.equal(h.net.autoLoginCalls, 1);
  assert.deepEqual(
    {
      uid: h.net.autoLoginRequests[0]?.uid,
      token: h.net.autoLoginRequests[0]?.token,
      deviceID: h.net.autoLoginRequests[0]?.deviceID,
      appID: h.net.autoLoginRequests[0]?.appID,
    },
    { uid: 'sdk-a', token: 'a', deviceID: deviceBefore, appID: '2' },
  );
  const freshToken = 'tok-a-0';
  assert.equal(h.store.gameAccount(accountId)?.xsdkToken, freshToken, 'the refreshed token is saved');

  // UpCmdAppLogin 携带刷新后的 loginResult 发送
  const appLogin = h.net.requests.filter((request) => request.name === 'UpCmdAppLogin').at(-1);
  assert.ok(appLogin);
  assert.equal(appLogin.body.token, freshToken);
  assert.equal(appLogin.body.xsdkUid, 'sdk-a');
  assert.equal(appLogin.body.loginId, '玩家sdk-a');
  assert.equal(appLogin.body.loginName, 'login-sdk-a');
  assert.equal(appLogin.body.loginType, 4);
  assert.equal((appLogin.body.head as Record<string, unknown>).sid, '', 'no stale sid in the UpCmdAppLogin head');
  // 握手是全新的：head 中没有上次登录的 uid/sid，只有 openId
  const handshake = h.net.requests.filter((request) => request.name === 'UpCmdLogin').at(-1);
  assert.ok(handshake);
  const head = handshake.body.head as Record<string, unknown>;
  assert.equal(head.sid, '', 'no stale sid in the UpCmdLogin head');
  assert.equal(head.uid, '', 'no stale uid in the UpCmdLogin head');
  assert.equal(head.cmdSequence, 0);
  assert.equal(handshake.body.openId, 'open-tok-a-0-2', 'a renewed openId');
  assert.ok(
    h.events.some(
      (event) =>
        event.kind === 'account' &&
        (event.data as AccountEventData).action === 'online' &&
        (event.data as AccountEventData).accountId === accountId,
    ),
  );

  // 下线是幂等的
  assert.equal((await h.call('POST', `/api/game/accounts/${accountId}/offline`, owner.cookie)).status, 200);
  const third = await h.call<{ account: GameAccount }>('POST', `/api/game/accounts/${accountId}/offline`, owner.cookie);
  assert.equal(third.status, 200);
  assert.equal(third.body.account.online, false);

  const removed = await h.call<{ ok: true }>('DELETE', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(removed.status, 200);
  assert.equal(h.store.gameAccount(accountId), undefined);
  assert.deepEqual((await h.call<GameAccountsResult>('GET', '/api/game/accounts', owner.cookie)).body.accounts, []);
  assert.ok(
    h.events.some(
      (event) =>
        event.kind === 'account' &&
        (event.data as AccountEventData).action === 'removed' &&
        (event.data as AccountEventData).accountId === accountId,
    ),
  );

  assert.equal((await h.call<ApiError>('POST', '/api/game/accounts/999/online', owner.cookie)).status, 404);
  assert.equal((await h.call<ApiError>('POST', '/api/game/accounts/abc/online', owner.cookie)).status, 400);
  assert.equal((await h.call<ApiError>('DELETE', '/api/game/accounts/999', owner.cookie)).status, 404);
});

test('a QR login can be cancelled, and only by its owner', async () => {
  const h = setup();
  const alice = await h.register('alice@qq.com');
  const bob = await h.register('bob@qq.com');
  const started = await h.call<QrResult>('POST', '/api/game/qr', alice.cookie);
  const loginId = started.body.qr.id;
  const provider = h.qrs.at(-1);
  assert.ok(provider);

  assert.equal((await h.call<ApiError>('GET', `/api/game/qr/${loginId}`, bob.cookie)).status, 403);
  assert.equal((await h.call<ApiError>('DELETE', `/api/game/qr/${loginId}`, bob.cookie)).status, 403);
  assert.equal((await h.call<ApiError>('GET', '/api/game/qr/nope', alice.cookie)).status, 404);

  const cancelled = await h.call<{ ok: true }>('DELETE', `/api/game/qr/${loginId}`, alice.cookie);
  assert.equal(cancelled.status, 200);
  assert.equal(provider.cancelled, true);
  const state = await waitFor(() => {
    const current = h.qrState(loginId, alice.user);
    return current?.status === 'cancelled' ? current : undefined;
  });
  assert.equal(state.status, 'cancelled');
  assert.ok(h.events.some((event) => event.kind === 'qr' && (event.data as QrState).status === 'cancelled'));
});

test('route errors from any GameService become their status and message', async () => {
  const store = new Store({ path: ':memory:' });
  const bus = new EventBus();
  const fake: GameService = {
    accounts: () => [],
    startQr: async () => {
      throw new GameError(503, 'qr down');
    },
    startRelogin: async () => {
      throw new GameError(503, 'relogin down');
    },
    qr: () => undefined,
    cancelQr: () => false,
    online: async () => {
      throw new GameError(409, '登录达到上限');
    },
    offline: () => {
      throw new GameError(403, 'no');
    },
    remove: () => {
      throw new GameError(404, 'missing');
    },
    detail: () => {
      throw new GameError(404, 'missing');
    },
    logs: () => {
      throw new GameError(404, 'missing');
    },
    refresh: async () => {
      throw new GameError(409, '账号不在线，先上线再刷新');
    },
    claim: async () => {
      throw new GameError(409, '该奖励不在可领列表里');
    },
    quickClaim: async () => {
      throw new GameError(409, '账号不在线，先上线再快速领取');
    },
    accountCdkeys: () => {
      throw new GameError(404, 'missing');
    },
    redeemCdkeys: async () => {
      throw new GameError(409, '账号不在线，先上线再兑换');
    },
    updateQuickClaimPrefs: () => {
      throw new GameError(404, 'missing');
    },
    accountGuild: () => {
      throw new GameError(404, 'missing');
    },
    refreshGuild: async () => {
      throw new GameError(409, '账号不在线，先上线再刷新战队');
    },
    guildAction: async () => {
      throw new GameError(409, '账号不在线，先上线再操作战队');
    },
    accountSweep: () => {
      throw new GameError(404, 'missing');
    },
    sweepAction: async () => {
      throw new GameError(409, '账号不在线，先上线再扫荡');
    },
    accountEquipment: () => {
      throw new GameError(404, 'missing');
    },
    equipmentAction: async () => {
      throw new GameError(409, '账号不在线，先上线再操作装备');
    },
    notices: async () => {
      throw new GameError(502, '公告获取失败：x');
    },
    version: () => ({
      clientVersion: 'x',
      buildVersion: 1,
      protocolVersion: 0,
      bundleHash: '',
      httpCommands: 0,
      wsCommands: 0,
      zone: 3,
      zoneUrl: '',
      zoneUrl2: '',
      cdnUrl: '',
    }),
    versionCheck: async () => {
      throw new GameError(502, '版本检测失败：x');
    },
    close: () => undefined,
  };
  const app = createApp({ store, bus, game: fake, log: () => undefined });
  const user = await registerOn(app, 'x@qq.com');
  const call = async <T>(method: string, url: string, cookie?: string): Promise<Reply<T>> => {
    const response = await app.request(url, { method, headers: cookie === undefined ? {} : { cookie } });
    return { status: response.status, body: (await response.json().catch(() => undefined)) as T };
  };

  assert.equal((await call<ApiError>('POST', '/api/game/qr', user.cookie)).status, 503);
  assert.equal((await call<ApiError>('POST', '/api/game/accounts/1/relogin', user.cookie)).status, 503);
  assert.equal((await call<ApiError>('POST', '/api/game/accounts/1/online', user.cookie)).status, 409);
  assert.equal((await call<ApiError>('POST', '/api/game/accounts/1/offline', user.cookie)).status, 403);
  assert.equal((await call<ApiError>('DELETE', '/api/game/accounts/1', user.cookie)).status, 404);
  assert.equal((await call<ApiError>('GET', '/api/game/accounts/1', user.cookie)).status, 404);
  assert.equal((await call<ApiError>('GET', '/api/game/accounts/1/logs', user.cookie)).status, 404);
  assert.equal((await call<ApiError>('GET', '/api/game/accounts/1/cdkeys', user.cookie)).status, 404);
  assert.equal(
    (await call<ApiError>('POST', '/api/game/accounts/1/cdkeys/redeem', user.cookie)).status,
    400,
    'no body is a 400',
  );
  assert.equal((await call<ApiError>('GET', '/api/game/accounts/1/guild', user.cookie)).status, 404);
  assert.equal((await call<ApiError>('POST', '/api/game/accounts/1/guild/refresh', user.cookie)).status, 409);
  assert.equal(
    (await call<ApiError>('POST', '/api/game/accounts/1/guild/action', user.cookie)).status,
    400,
    'no body is a 400',
  );
  assert.equal((await call<ApiError>('POST', '/api/game/accounts/1/refresh', user.cookie)).status, 409);
  assert.equal(
    (await call<ApiError>('POST', '/api/game/accounts/1/claim', user.cookie)).status,
    400,
    'no body is a 400',
  );
  assert.equal((await call<ApiError>('POST', '/api/game/accounts/1/quick-claim', user.cookie)).status, 409);
  assert.equal((await call<ApiError>('GET', '/api/game/qr/x', user.cookie)).status, 404);
  assert.equal((await call<ApiError>('DELETE', '/api/game/qr/x', user.cookie)).status, 404);
  assert.equal((await call<ApiError>('GET', '/api/game/notices')).status, 502);
  assert.deepEqual((await call<GameAccountsResult>('GET', '/api/game/accounts', user.cookie)).body, { accounts: [] });
});

test('each game account keeps its own device id and SDK token in SQLite across a reopen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ltzj-web-game-'));
  try {
    const file = join(dir, 'web.sqlite3');
    const first = new Store({ path: file });
    const user = first.createUser({ email: 'u@qq.com', name: 'u', passwordHash: 'h', role: 'admin', now: 1 });
    const base = {
      userId: user.id,
      url: 'https://zone.test/p.f',
      uid: 'u1',
      sid: 's1',
      serverId: 1,
      flowType: 2,
      registered: 1,
      loggedInAt: 10,
      xsdkToken: 'tok',
      name: 'n',
      loginName: 'l',
      wxOpenId: null,
      accountType: '4',
      newAccount: 0,
      now: 10,
    };
    const a = first.createGameAccount({ ...base, openId: 'open-a', deviceId: 'a'.repeat(32), xsdkUid: 'sdk-a' });
    const b = first.createGameAccount({ ...base, openId: 'open-b', deviceId: 'b'.repeat(32), xsdkUid: 'sdk-b' });
    assert.equal(a.deviceId, 'a'.repeat(32));
    assert.equal(b.deviceId, 'b'.repeat(32));
    assert.notEqual(a.deviceId, b.deviceId);
    assert.equal(a.xsdkToken, 'tok');
    first.close();

    const second = new Store({ path: file });
    assert.equal(second.gameAccount(a.id)?.deviceId, 'a'.repeat(32));
    assert.equal(second.gameAccount(b.id)?.deviceId, 'b'.repeat(32));
    assert.equal(second.gameAccount(a.id)?.xsdkToken, 'tok');
    assert.equal(second.gameAccount(a.id)?.newAccount, 0);
    second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a game_accounts table from before the device_id / xsdk_token columns is migrated in place', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ltzj-web-game-'));
  try {
    const file = join(dir, 'web.sqlite3');
    const db = new DatabaseSync(file);
    db.exec(`
      create table game_accounts (
        id integer primary key autoincrement, user_id integer not null, open_id text not null unique,
        url text not null default '', uid text not null default '', sid text not null default '',
        server_id integer, flow_type integer, registered integer, logged_in_at integer,
        xsdk_uid text not null default '', name text not null default '', login_name text not null default '',
        wx_open_id text, account_type text not null default '', created_at integer not null, updated_at integer not null
      );
      insert into game_accounts (user_id, open_id, created_at, updated_at) values (1, 'old', 1, 1);
    `);
    db.close();
    const store = new Store({ path: file });
    const row = store.gameAccount(1);
    assert.equal(row?.openId, 'old');
    assert.equal(row?.deviceId, '');
    assert.equal(row?.xsdkToken, '');
    assert.equal(row?.newAccount, null);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rows that are one account under renewed open_ids fold into one when the store opens', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ltzj-web-dup-'));
  try {
    const file = join(dir, 'web.sqlite3');
    // 本控制台创建的表结构，以及旧控制台留下的数据：同一个微信
    // 账号扫两次码会得到两行，因为每次登录的 open_id 都不同
    new Store({ path: file }).close();
    const db = new DatabaseSync(file);
    // 模拟一次性迁移之前写入的数据库：user_version 为 0 且没有唯一索引
    db.exec('pragma user_version = 0');
    db.exec('drop index game_accounts_sdk_uid');
    db.exec(
      "insert into users (email, name, password_hash, role, created_at) values ('u@qq.com', 'u', 'h', 'admin', 1)",
    );
    const insert =
      db.prepare(`insert into game_accounts (user_id, open_id, uid, xsdk_uid, xsdk_token, device_id, created_at, updated_at)
      values (1, ?, ?, ?, ?, ?, ?, ?)`);
    const A = '1264101444643574739';
    insert.run('open-old', '16594605010', A, 'tok-old', 'a'.repeat(32), 1000, 2000);
    insert.run('open-new', '16594605010', A, 'tok-new', 'b'.repeat(32), 3000, 4000);
    // 一个无关账号，以及账号还有 SDK uid 之前的一行
    insert.run('open-other', '309686245089', '1373753793661536052', 'tok-other', 'c'.repeat(32), 100, 100);
    insert.run('open-legacy', '777', '', '', '', 50, 60);
    db.prepare(
      "insert into player_snapshots (account_id, index_json, friend_json, messages_json, updated_at) values (2, '{\"zhanli\":34580}', '{}', '[]', 4000)",
    ).run();
    db.close();

    const store = new Store({ path: file });
    const rows = store.gameAccounts();
    assert.deepEqual(
      rows.map((row) => [row.id, row.openId, row.uid, row.xsdkUid, row.xsdkToken]),
      [
        [1, 'open-new', '16594605010', '1264101444643574739', 'tok-new'],
        [3, 'open-other', '309686245089', '1373753793661536052', 'tok-other'],
        [4, 'open-legacy', '777', '', ''],
      ],
      'the oldest row keeps its id, with the newest login on it',
    );
    assert.equal(rows[0]?.deviceId, 'b'.repeat(32), 'the device id of the newest login');
    assert.equal(rows[0]?.createdAt, 1000, 'the binding time stays');
    assert.equal(rows[0]?.updatedAt, 4000);
    assert.equal(store.snapshot(1)?.indexJson, '{"zhanli":34580}', 'the snapshot of the removed row moved over');
    assert.equal(store.snapshot(2), undefined);
    // 同一账号通过其 SDK uid 再次被找到，遗留行则通过其游戏 uid 找到
    assert.equal(store.gameAccountByIdentity('1264101444643574739', 'something-else')?.id, 1);
    assert.equal(store.gameAccountByIdentity('', '777')?.id, 4);
    assert.equal(
      store.gameAccountByIdentity('', '16594605010')?.id,
      undefined,
      'a row with an SDK uid is not matched by its game uid alone',
    );
    assert.equal(store.gameAccountByIdentity('nobody', ''), undefined);
    // 唯一索引已移除：同一个 SDK 用户现在可以带着自己的设备 ID 再次被添加
    const extra = store.createGameAccount({
      userId: 1,
      openId: 'open-again',
      url: '',
      uid: '16594605010',
      sid: '',
      serverId: null,
      flowType: null,
      registered: null,
      loggedInAt: null,
      deviceId: 'd'.repeat(32),
      xsdkUid: '1264101444643574739',
      xsdkToken: 'x',
      name: 'n',
      loginName: 'l',
      wxOpenId: null,
      accountType: '4',
      newAccount: 0,
      now: 1,
    });
    assert.equal(extra.deviceId, 'd'.repeat(32));
    store.close();
    // 再次打开不会产生任何变化
    const again = new Store({ path: file });
    assert.equal(again.gameAccounts().length, 4);
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('account detail after login: player summary, reward center, action awards and heartbeat mail', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  const detail = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.account.id, accountId);
  assert.equal(detail.body.account.online, true);
  assert.ok((detail.body.snapshotAt ?? 0) > 0);
  const player = detail.body.player;
  assert.ok(player);
  assert.equal(player.nickname, '玩家a', 'the nickname comes from the self entry of DownCmdFriendList');
  assert.equal(player.headUrl, 'https://head.test/a.png');
  assert.equal(player.power, 98765);
  assert.equal(player.coin, 123456);
  assert.equal(player.diamond, 6789);
  assert.equal(player.energy, 120);
  assert.equal(player.vipLevel, 5);
  assert.equal(player.stage, '12-3');
  assert.equal(player.packUsed, 10);
  assert.equal(player.packCapacity, 200);
  assert.equal(player.pilots, 1);
  assert.equal(player.equips, 2);
  assert.equal(player.items, 4);
  assert.equal(player.friends, 1);
  assert.equal(player.endlessWeekScore, 7777);
  assert.deepEqual(player.aidGold, { gained: 100, limit: 500 });
  assert.deepEqual(player.endlessCoin, { gained: 20, limit: 300 });

  const rewards = detail.body.rewards;
  assert.ok(rewards);
  const byKey = new Map(rewards.rewards.map((item) => [`${item.type}:${item.id}`, item]));
  assert.deepEqual(
    ['1:52', '2:106', '2:8'].map((key) => {
      const item = byKey.get(key);
      return [item?.category, item?.id, item?.name, item?.progress, item?.judgment.verdict];
    }),
    [
      ['task', 52, '战机升级奖励进阶材料', 1, 'claimable'],
      ['achievement', 106, '“无尽模式I”', 1, 'claimable'],
      ['achievement', 8, '“无尽模式IV”', 805, 'incomplete'],
    ],
    'Mars ids are not listed; each row carries the config name and the claim verdict',
  );
  assert.equal(byKey.has('1:1106'), false, 'front-locked task stays hidden until #1105 is finished');
  assert.deepEqual(byKey.get('2:8')?.judgment, { verdict: 'incomplete', reason: '进度 805/1000' });
  assert.ok(
    rewards.rewards.some((item) => item.category === 'daily' && item.id === 80),
    'completed daily tasks are listed as claimable',
  );
  assert.deepEqual(
    rewards.actionAwards.map((item) => [item.actionId, item.name, item.judgment.verdict]),
    [
      [2, '添加到小程序', 'unsupported'],
      [12, '三体飞行员预览奖励', 'claimable'],
    ],
    'at the server clock of 2026-06-01 the pilot preview award is still running',
  );
  assert.deepEqual(
    rewards.mails.map((mail) => [mail.id, mail.judgment.verdict]),
    [[5, 'claimable']],
    'only unclaimed system mail with a reward is shown',
  );

  assert.ok(
    h.events.some((event) => event.kind === 'account' && (event.data as AccountEventData).action === 'updated'),
    'heartbeat mail publishes an account updated event',
  );
  assert.equal(
    (await h.call<ApiError>('GET', `/api/game/accounts/${accountId}`)).status,
    401,
    'anonymous detail is 401',
  );
  assert.equal((await h.call<ApiError>('GET', '/api/game/accounts/999', owner.cookie)).status, 404);
});

test('refresh and claim: the client requests, validation, and updated detail', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  // 刷新发送的 UpCmdIndex 不带 head.data2（只有进程的第一次 index 携带它）
  const indexCallsBefore = h.net.requests.filter((request) => request.name === 'UpCmdIndex').length;
  const refreshed = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/refresh`, owner.cookie);
  assert.equal(refreshed.status, 200);
  const indexAfter = h.net.requests.filter((request) => request.name === 'UpCmdIndex');
  assert.equal(indexAfter.length, indexCallsBefore + 1);
  const lastIndex = indexAfter.at(-1);
  assert.ok(lastIndex);
  assert.equal((lastIndex.body.head as Record<string, unknown>).data2, undefined);

  // 领取奖励中心的一项：UpCmdGainReward { type, ids, rewardIndex }
  const gainCalls = () => h.net.requests.filter((request) => request.name === 'UpCmdGainReward');
  const claimedReward = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'reward',
    type: 1,
    id: 52,
  });
  assert.equal(claimedReward.status, 200);
  const rewardCall = gainCalls().at(-1);
  assert.ok(rewardCall);
  assert.deepEqual(
    { type: rewardCall.body.type, ids: rewardCall.body.ids, rewardIndex: rewardCall.body.rewardIndex },
    { type: 1, ids: [52], rewardIndex: 0 },
  );
  assert.equal(
    claimedReward.body.rewards?.rewards.some((item) => item.type === 1 && item.id === 52),
    false,
    'a claimed reward leaves the doing list',
  );

  // 真实客户端不会领取的项会在此被拒绝，且不会发送任何请求
  const gainBefore = gainCalls().length;
  const incomplete = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'reward',
    type: 2,
    id: 8,
  });
  assert.equal(incomplete.status, 409);
  assert.match(incomplete.body.error, /进度 805\/1000/);
  const frontMissing = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'reward',
    type: 1,
    id: 1106,
  });
  assert.equal(frontMissing.status, 409);
  assert.match(frontMissing.body.error, /不在可领列表/);
  const platformOnly = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'actionAward',
    actionId: 2,
  });
  assert.equal(platformOnly.status, 409);
  assert.match(platformOnly.body.error, /添加到我的小程序/);
  assert.equal(gainCalls().length, gainBefore, 'no UpCmdGainReward went out for a refused claim');
  assert.equal(h.net.requests.filter((request) => request.name === 'UpCmdGainActionAward').length, 0);

  // 领取行动奖励：UpCmdGainActionAward { actionId, isNotShowReward }
  const claimedAward = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'actionAward',
    actionId: 12,
  });
  assert.equal(claimedAward.status, 200);
  const awardCall = h.net.requests.filter((request) => request.name === 'UpCmdGainActionAward').at(-1);
  assert.ok(awardCall);
  assert.deepEqual(
    { actionId: awardCall.body.actionId, isNotShowReward: awardCall.body.isNotShowReward },
    { actionId: 12, isNotShowReward: false },
  );
  assert.deepEqual(
    claimedAward.body.rewards?.actionAwards.map((item) => item.actionId),
    [2],
  );

  // 领取系统邮件：UpCmdSysmsgItem { ids: [String(id)], type: 3 }
  const claimedMail = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'mail',
    id: 5,
  });
  assert.equal(claimedMail.status, 200);
  const mailCall = h.net.requests.filter((request) => request.name === 'UpCmdSysmsgItem').at(-1);
  assert.ok(mailCall);
  assert.deepEqual({ ids: mailCall.body.ids, type: mailCall.body.type }, { ids: ['5'], type: 3 });
  assert.equal(h.net.state.sysMsgs.find((message) => message.id === 5)?.state, 0);
  assert.deepEqual(claimedMail.body.rewards?.mails, []);
  assert.ok(
    ((claimedReward.body as { claimSummary?: { items?: unknown[] } }).claimSummary?.items?.length ?? 0) > 0,
    'single claim returns a reward summary',
  );

  // 拒绝不在当前快照中的领取请求，以及格式错误的请求体
  const stale = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'reward',
    type: 1,
    id: 99999,
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, '该奖励不在可领列表里');
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, { kind: 'weird' })).status,
    400,
  );
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/refresh`, owner.cookie, undefined)).status,
    200,
  );

  // 其他用户无法查看、刷新或领取该账号；匿名请求返回 401
  const bob = await h.register('bob@qq.com');
  assert.equal((await h.call<ApiError>('GET', `/api/game/accounts/${accountId}`, bob.cookie)).status, 403);
  assert.equal((await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/refresh`, bob.cookie)).status, 403);
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, bob.cookie, { kind: 'mail', id: 5 }))
      .status,
    403,
  );
  assert.equal((await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/refresh`)).status, 401);
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, undefined, { kind: 'mail', id: 5 }))
      .status,
    401,
  );
});

test('quick claim batches every claimable reward, shop daily item and guild action on the server', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  await h.cdkeys.refresh();
  const savedPrefs = await h.call<QuickClaimPreferences>(
    'POST',
    `/api/game/accounts/${accountId}/quick-claim/preferences`,
    owner.cookie,
    { energyBuy: true, guildSweep: true, guildCoinContribute: true, guildDiamondContribute: true },
  );
  assert.equal(savedPrefs.status, 200);
  assert.deepEqual(savedPrefs.body, {
    energyBuy: true,
    guildSweep: true,
    guildCoinContribute: true,
    guildDiamondContribute: true,
  });

  const before = h.net.requests.length;
  const first = await h.call<QuickClaimResult>('POST', `/api/game/accounts/${accountId}/quick-claim`, owner.cookie);
  assert.equal(first.status, 200);
  assert.equal(first.body.debounced, undefined);
  const results = first.body.items;

  // 奖励中心、行动奖励、系统邮件、活跃度阶段、战令与每日 / 商店条目都被服务端批处理。
  const keys = results.map((item) => item.key);
  assert.ok(keys.includes('reward:1:52'), 'completed task reward is claimed');
  assert.ok(keys.includes('reward:2:106'), 'completed achievement reward is claimed');
  assert.ok(keys.includes('actionAward:12'), 'claimable action award is claimed');
  assert.ok(keys.includes('mail:5'), 'claimable mail is claimed');
  assert.ok(keys.includes('activityStage:0') && keys.includes('activityStage:1'), 'activity stages are claimed');
  assert.ok(
    results.some((item) => item.group === 'pass' && item.ok),
    'monthly pass reward is claimed',
  );
  assert.ok(
    results.some((item) => item.group === 'shop' && item.ok),
    'shop daily items are included',
  );
  assert.ok(
    results.some((item) => item.group === 'daily' && item.ok),
    'non-shop daily items are included',
  );
  const cdkeyItem = results.find((item) => item.key === 'cdkeys');
  assert.equal(cdkeyItem?.ok, true, 'valid redeem codes are redeemed in the same batch');
  assert.ok((cdkeyItem?.rewards?.items.length ?? 0) > 0, 'redeemed cdkey rewards are summarized');
  assert.equal(
    h.net.requests.slice(before).filter((request) => request.name === 'UpCmdCdKey').length,
    4,
    'each valid unused cdkey is sent as its own UpCmdCdKey',
  );
  assert.equal(first.body.failed, 0, JSON.stringify(results.filter((item) => !item.ok)));
  assert.equal(first.body.succeeded, results.length);
  assert.ok((first.body.summary?.items.length ?? 0) > 0, 'quick claim aggregates obtained items');
  assert.ok(
    results.some((item) => item.ok && (item.rewards?.items.length ?? 0) > 0),
    'each executed item carries its own reward summary',
  );

  // 限次可多次领取的每日项在同一次快速领取里连续领取到不可领为止。
  assert.equal(results.find((item) => item.key === 'daily:storeFree:4')?.times, 5);
  assert.equal(
    h.net.requests.slice(before).filter((request) => request.name === 'UpCmdBuyStoreFree').length,
    6,
    'storeFree 4 claims 5 times and storeFree 1 once',
  );
  const energyAdCalls = h.net.requests
    .slice(before)
    .filter(
      (request) =>
        request.name === 'UpCmdBuy' &&
        Number((request.body.clientContext as { buyItemType?: number } | undefined)?.buyItemType) === 4,
    );
  assert.equal(energyAdCalls.length, 4, 'daily ad energy is claimed all 4 allowed times');
  assert.equal(results.find((item) => item.key === 'daily:energyAd')?.times, 4);
  const energyBuyCalls = h.net.requests
    .slice(before)
    .filter(
      (request) =>
        request.name === 'UpCmdBuy' &&
        Number((request.body.clientContext as { buyItemType?: number } | undefined)?.buyItemType) === 1,
    );
  assert.equal(energyBuyCalls.length, 3, 'energy buy switch exhausts all 3 allowed purchases');
  assert.equal(results.find((item) => item.key === 'daily:energyBuy')?.times, 3);
  const quickEvents = h.events
    .filter((event) => event.kind === 'quick-claim')
    .map((event) => event.data as QuickClaimEventData);
  assert.ok(
    quickEvents.some((event) => event.running),
    'quick claim publishes live progress',
  );
  assert.ok(
    quickEvents.some((event) => !event.running),
    'quick claim publishes a done snapshot',
  );
  assert.ok(
    quickEvents.some((event) => event.tasks.some((task) => task.key === 'reward:1:52' && task.status === 'ok')),
  );

  const quickRequests = h.net.requests.slice(before).map((request) => request.name);
  assert.ok(quickRequests.includes('UpCmdGainReward'));
  assert.ok(quickRequests.includes('UpCmdGainDailyTaskReward'));
  assert.ok(quickRequests.includes('UpCmdSysmsgItem'));

  // 战队部分：自动按客户端顺序刷新 BOSS 信息，然后扫荡、领取两类奖励并捐献两种方式。
  assert.ok(results.some((item) => item.key === 'guild:sweep' && item.ok));
  assert.ok(results.some((item) => item.key === 'guild:reward:1' && item.ok));
  assert.ok(results.some((item) => item.key === 'guild:reward:2' && item.ok));
  assert.ok(results.some((item) => item.key === 'guild:contribute:1' && item.ok));
  assert.ok(results.some((item) => item.key === 'guild:contribute:2' && item.ok));
  assert.equal(results.find((item) => item.key === 'guild:sweep')?.times, 2, 'sweep switch exhausts cards');
  assert.equal(
    h.net.requests.slice(before).filter((request) => request.name === 'UpCmdGuildBossSweep').length,
    2,
    'fixture has 10 sweep cards and each sweep costs 5',
  );
  const contributeCalls = h.net.requests
    .slice(before)
    .filter((request) => request.name === 'UpCmdGuildContribute')
    .map((request) => ({ type: Number(request.body.type), num: Number(request.body.num) }));
  assert.deepEqual(contributeCalls, [
    { type: 1, num: 3 },
    { type: 2, num: 3 },
  ]);
  assert.equal(results.find((item) => item.key === 'guild:contribute:1')?.times, 1);
  assert.equal(results.find((item) => item.key === 'guild:contribute:2')?.times, 1);
  assert.deepEqual(
    h.net.requests
      .slice(before)
      .filter((request) => request.name === 'UpCmdGainGuildBossReward')
      .map((request) => request.body.type),
    [1, 2],
  );
  assert.deepEqual(
    first.body.guild.contributes.map((option) => option.remainTimes),
    [0, 0],
  );
  assert.equal(
    first.body.detail.rewards?.rewards.some((item) => item.type === 1 && item.id === 52),
    false,
  );
  assert.equal(h.net.state.sysMsgs.find((message) => message.id === 5)?.state, 0);
  assert.equal(
    h.net.requests.slice(before).filter((request) => request.name === 'UpCmdMultiRequest').length,
    0,
    'quick claim never uses the game multi-request batch',
  );

  // 服务端防抖：窗口内的重复请求直接返回上次结果，不发送新的游戏请求。
  const callsBeforeRepeat = h.net.requests.length;
  const second = await h.call<QuickClaimResult>('POST', `/api/game/accounts/${accountId}/quick-claim`, owner.cookie);
  assert.equal(second.status, 200);
  assert.equal(second.body.debounced, true);
  assert.deepEqual(second.body.items, first.body.items);
  assert.equal(h.net.requests.length, callsBeforeRepeat, 'debounced call sent no game requests');

  // 其他用户仍然不能对该账号快速领取。
  const bob = await h.register('bob@qq.com');
  assert.equal((await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/quick-claim`, bob.cookie)).status, 403);
});

test('quick claim preferences skip resource spending by default and persist per account', async () => {
  const h = setup({ quickClaimDebounceMs: 0 });
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  const initialDetail = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(initialDetail.status, 200);
  assert.deepEqual(initialDetail.body.quickClaimPrefs, {
    energyBuy: false,
    guildSweep: false,
    guildCoinContribute: false,
    guildDiamondContribute: false,
  });

  const before = h.net.requests.length;
  const first = await h.call<QuickClaimResult>('POST', `/api/game/accounts/${accountId}/quick-claim`, owner.cookie);
  assert.equal(first.status, 200);
  assert.ok(
    first.body.items.some((item) => item.key === 'reward:1:52' && item.ok),
    'free rewards are still claimed with zero preferences',
  );
  assert.equal(
    first.body.items.some((item) => item.key === 'daily:energyBuy'),
    false,
  );
  assert.equal(
    first.body.items.some((item) => item.key === 'guild:sweep'),
    false,
  );
  assert.equal(
    first.body.items.some((item) => item.key?.startsWith('guild:contribute')),
    false,
  );
  const firstNames = h.net.requests.slice(before).map((request) => request.name);
  assert.equal(firstNames.includes('UpCmdGuildBossSweep'), false);
  assert.equal(firstNames.includes('UpCmdGuildContribute'), false);
  assert.equal(
    h.net.requests
      .slice(before)
      .filter(
        (request) =>
          request.name === 'UpCmdBuy' &&
          Number((request.body.clientContext as { buyItemType?: number } | undefined)?.buyItemType) === 1,
      ).length,
    0,
    'energy buy is skipped when its preference is 0',
  );
  assert.ok(first.body.skipped?.includes('购买体力（钻石）'));
  assert.ok(first.body.skipped?.includes('战队 BOSS 扫荡（消耗扫荡卡）'));
  assert.ok(first.body.skipped?.includes('金币捐献'));
  assert.ok(first.body.skipped?.includes('钻石捐献'));

  const invalid = await h.call<ApiError>(
    'POST',
    `/api/game/accounts/${accountId}/quick-claim/preferences`,
    owner.cookie,
    { energyBuy: 'yes' },
  );
  assert.equal(invalid.status, 400);

  const saved = await h.call<QuickClaimPreferences>(
    'POST',
    `/api/game/accounts/${accountId}/quick-claim/preferences`,
    owner.cookie,
    { energyBuy: true, guildSweep: false, guildCoinContribute: true, guildDiamondContribute: false },
  );
  assert.equal(saved.status, 200);
  const persisted = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.deepEqual(persisted.body.quickClaimPrefs, saved.body);
  const bob = await h.register('bob@qq.com');
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/quick-claim/preferences`, bob.cookie, saved.body))
      .status,
    403,
  );

  const beforeSecond = h.net.requests.length;
  const second = await h.call<QuickClaimResult>('POST', `/api/game/accounts/${accountId}/quick-claim`, owner.cookie);
  assert.equal(second.status, 200);
  assert.equal(second.body.debounced, undefined);
  const energyBuyCalls = h.net.requests
    .slice(beforeSecond)
    .filter(
      (request) =>
        request.name === 'UpCmdBuy' &&
        Number((request.body.clientContext as { buyItemType?: number } | undefined)?.buyItemType) === 1,
    );
  assert.equal(energyBuyCalls.length, 3, 'energy buy switch exhausts remaining daily purchases');
  assert.equal(second.body.items.find((item) => item.key === 'daily:energyBuy')?.times, 3);
  assert.equal(
    h.net.requests.slice(beforeSecond).filter((request) => request.name === 'UpCmdGuildBossSweep').length,
    0,
  );
  const coinCalls = h.net.requests
    .slice(beforeSecond)
    .filter((request) => request.name === 'UpCmdGuildContribute')
    .map((request) => ({ type: Number(request.body.type), num: Number(request.body.num) }));
  assert.deepEqual(coinCalls, [{ type: 1, num: 3 }]);
  assert.ok(second.body.skipped?.includes('钻石捐献'));
  assert.ok(second.body.skipped?.includes('战队 BOSS 扫荡（消耗扫荡卡）'));
});

test('account CDKEY: single and batch redemption, per-account used records, no game batch request', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  const refreshed = await h.cdkeys.refresh();
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.count, 5);

  const before = await h.call<AccountCdkeys>('GET', `/api/game/accounts/${accountId}/cdkeys`, owner.cookie);
  assert.equal(before.status, 200);
  assert.deepEqual(
    before.body.valid.map((entry) => entry.code),
    ['NEWCODE', 'FAILCODE', 'SOONCODE', 'PERMCODE'],
    'new first, then latest expiry first, permanent last; expired codes are left out',
  );
  assert.deepEqual(before.body.used, []);
  assert.equal(before.body.updatedAtText, '2026/06/01');
  assert.equal(before.body.error, undefined);
  assert.ok((before.body.fetchedAt ?? 0) > 0);
  assert.equal(before.body.valid[0]?.isNew, true);
  assert.deepEqual(before.body.valid[0]?.rewards, [{ name: '钻石', amount: 20 }]);

  const cdkeyCalls = () => h.net.requests.filter((request) => request.name === 'UpCmdCdKey');
  const multiCalls = () => h.net.requests.filter((request) => request.name === 'UpCmdMultiRequest');

  // 单个兑换：一个精确兑换码的独立 UpCmdCdKey，绝不使用 UpCmdMultiRequest
  const multiBefore = multiCalls().length;
  const single = await h.call<AccountCdkeyRedeemResult>(
    'POST',
    `/api/game/accounts/${accountId}/cdkeys/redeem`,
    owner.cookie,
    {
      code: 'NEWCODE',
    },
  );
  assert.equal(single.status, 200);
  assert.equal(single.body.results.length, 1);
  assert.equal(single.body.results[0]?.ok, true);
  assert.ok((single.body.results[0]?.usedAt ?? 0) > 0);
  assert.equal(cdkeyCalls().length, 1);
  assert.equal(cdkeyCalls()[0]?.body.cdkeyCode, 'NEWCODE');
  assert.equal(multiCalls().length, multiBefore, 'redeeming never uses the game batch request');
  assert.deepEqual(
    single.body.cdkeys.valid.map((entry) => entry.code),
    ['FAILCODE', 'SOONCODE', 'PERMCODE'],
  );
  assert.deepEqual(
    single.body.cdkeys.used.map((entry) => entry.code),
    ['NEWCODE'],
  );
  assert.equal(single.body.cdkeys.used[0]?.usedAt, single.body.results[0]?.usedAt);

  // 已使用、已过期和未知的兑换码会在发送前被拒绝
  const sentBeforeRefusals = cdkeyCalls().length;
  const repeat = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, owner.cookie, {
    code: 'NEWCODE',
  });
  assert.equal(repeat.status, 409);
  assert.match(repeat.body.error, /已使用/);
  const expired = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, owner.cookie, {
    code: 'EXPIRED',
  });
  assert.equal(expired.status, 409);
  assert.match(expired.body.error, /已过期/);
  const unknown = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, owner.cookie, {
    code: 'NOPE',
  });
  assert.equal(unknown.status, 409);
  assert.match(unknown.body.error, /不在服务端兑换码列表/);
  assert.equal(cdkeyCalls().length, sentBeforeRefusals, 'refused codes send nothing');

  // 临时的服务器拒绝按兑换码逐个上报，且不记录为已使用
  h.net.state.cdkeyRejects.set('FAILCODE', { state: 172, msg: '服务器繁忙' });
  const failed = await h.call<AccountCdkeyRedeemResult>(
    'POST',
    `/api/game/accounts/${accountId}/cdkeys/redeem`,
    owner.cookie,
    {
      code: 'FAILCODE',
    },
  );
  assert.equal(failed.status, 200);
  assert.equal(failed.body.results[0]?.ok, false);
  assert.equal(failed.body.results[0]?.state, 172);
  assert.equal(failed.body.results[0]?.message, '服务器繁忙');
  assert.notEqual(failed.body.results[0]?.recorded, true, 'a transient refusal is not recorded');
  assert.equal(failed.body.results[0]?.usedAt, undefined);
  assert.ok(failed.body.cdkeys.valid.some((entry) => entry.code === 'FAILCODE'));
  assert.equal(
    failed.body.cdkeys.used.some((entry) => entry.code === 'FAILCODE'),
    false,
  );

  // 一键兑换全部有效码：每个兑换码一个独立 UpCmdCdKey，不使用游戏批量请求；只记录成功项
  const multiBeforeBatch = multiCalls().length;
  const sentBeforeBatch = cdkeyCalls().length;
  const batch = await h.call<AccountCdkeyRedeemResult>(
    'POST',
    `/api/game/accounts/${accountId}/cdkeys/redeem`,
    owner.cookie,
    {
      all: true,
    },
  );
  assert.equal(batch.status, 200);
  assert.deepEqual(
    batch.body.results.map((result) => [result.code, result.ok]),
    [
      ['FAILCODE', false],
      ['SOONCODE', true],
      ['PERMCODE', true],
    ],
  );
  assert.equal(multiCalls().length, multiBeforeBatch, 'the batch is our own pool of individual requests');
  const batchSent = cdkeyCalls()
    .slice(sentBeforeBatch)
    .map((request) => request.body.cdkeyCode);
  assert.deepEqual([...batchSent].sort(), ['FAILCODE', 'PERMCODE', 'SOONCODE']);
  assert.deepEqual(
    batch.body.cdkeys.valid.map((entry) => entry.code),
    ['FAILCODE'],
    'failures stay available',
  );
  assert.deepEqual(
    batch.body.cdkeys.used.map((entry) => entry.code).sort(),
    ['NEWCODE', 'PERMCODE', 'SOONCODE'],
    'only the successes were recorded for this account',
  );

  // 已使用记录按游戏账号区分：另一个账号仍可兑换同一兑换码
  const secondId = await h.qrLogin(owner.cookie, 'b');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  const other = await h.call<AccountCdkeys>('GET', `/api/game/accounts/${secondId}/cdkeys`, owner.cookie);
  assert.equal(other.status, 200);
  assert.deepEqual(other.body.used, []);
  assert.ok(
    other.body.valid.some((entry) => entry.code === 'NEWCODE'),
    'account 2 has its own used list',
  );
  assert.equal(
    other.body.valid.some((entry) => entry.code === 'EXPIRED'),
    false,
  );

  // 离线账号不能兑换；同样应用所有权与校验规则
  assert.equal(
    (await h.call<{ account: GameAccount }>('POST', `/api/game/accounts/${secondId}/offline`, owner.cookie)).status,
    200,
  );
  const offline = await h.call<ApiError>('POST', `/api/game/accounts/${secondId}/cdkeys/redeem`, owner.cookie, {
    code: 'NEWCODE',
  });
  assert.equal(offline.status, 409);
  assert.match(offline.body.error, /先上线/);
  const bob = await h.register('bob@qq.com');
  assert.equal((await h.call<ApiError>('GET', `/api/game/accounts/${accountId}/cdkeys`, bob.cookie)).status, 403);
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, bob.cookie, { code: 'SOONCODE' }))
      .status,
    403,
  );
  assert.equal((await h.call<ApiError>('GET', `/api/game/accounts/${accountId}/cdkeys`)).status, 401);
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, undefined, { code: 'SOONCODE' }))
      .status,
    401,
  );
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, owner.cookie, {})).status,
    400,
  );
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, owner.cookie, { code: '' }))
      .status,
    400,
  );
});

test('account CDKEY: server-declared already-used or invalid codes are recorded as used', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  await h.cdkeys.refresh();

  // 消息表明无法重复使用时：按服务器返回的原样消息记录为已使用
  h.net.state.cdkeyRejects.set('NEWCODE', { state: 1, msg: '无法重复使用同一个兑换码' });
  const first = await h.call<AccountCdkeyRedeemResult>(
    'POST',
    `/api/game/accounts/${accountId}/cdkeys/redeem`,
    owner.cookie,
    {
      code: 'NEWCODE',
    },
  );
  assert.equal(first.status, 200);
  assert.equal(first.body.results[0]?.ok, false);
  assert.equal(first.body.results[0]?.recorded, true);
  assert.ok((first.body.results[0]?.usedAt ?? 0) > 0);
  assert.equal(first.body.results[0]?.message, '无法重复使用同一个兑换码');
  assert.deepEqual(
    first.body.cdkeys.valid.map((entry) => entry.code),
    ['FAILCODE', 'SOONCODE', 'PERMCODE'],
  );
  const usedNew = first.body.cdkeys.used.find((entry) => entry.code === 'NEWCODE');
  assert.ok(usedNew);
  assert.equal(usedNew.usedMessage, '无法重复使用同一个兑换码');

  // 没有明确消息的终态（DataExpired 15）同样会被记录
  h.net.state.cdkeyRejects.set('SOONCODE', { state: 15, msg: '' });
  const second = await h.call<AccountCdkeyRedeemResult>(
    'POST',
    `/api/game/accounts/${accountId}/cdkeys/redeem`,
    owner.cookie,
    {
      code: 'SOONCODE',
    },
  );
  assert.equal(second.status, 200);
  assert.equal(second.body.results[0]?.ok, false);
  assert.equal(second.body.results[0]?.state, 15);
  assert.equal(second.body.results[0]?.recorded, true);
  assert.ok(second.body.cdkeys.used.some((entry) => entry.code === 'SOONCODE'));
  assert.equal(
    second.body.cdkeys.valid.some((entry) => entry.code === 'SOONCODE'),
    false,
  );

  // 一旦记录为已使用，就不会再为该账号发送
  const sentBefore = h.net.requests.filter((request) => request.name === 'UpCmdCdKey').length;
  const repeat = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/cdkeys/redeem`, owner.cookie, {
    code: 'NEWCODE',
  });
  assert.equal(repeat.status, 409);
  assert.match(repeat.body.error, /已使用/);
  assert.equal(h.net.requests.filter((request) => request.name === 'UpCmdCdKey').length, sentBefore);

  // 没有终态措辞的临时拒绝会保留以便重试
  h.net.state.cdkeyRejects.set('PERMCODE', { state: 1, msg: '服务器繁忙' });
  const transient = await h.call<AccountCdkeyRedeemResult>(
    'POST',
    `/api/game/accounts/${accountId}/cdkeys/redeem`,
    owner.cookie,
    {
      code: 'PERMCODE',
    },
  );
  assert.equal(transient.status, 200);
  assert.equal(transient.body.results[0]?.ok, false);
  assert.notEqual(transient.body.results[0]?.recorded, true);
  assert.equal(transient.body.results[0]?.usedAt, undefined);
  assert.ok(transient.body.cdkeys.valid.some((entry) => entry.code === 'PERMCODE'));
  assert.equal(
    transient.body.cdkeys.used.some((entry) => entry.code === 'PERMCODE'),
    false,
  );
});

test('account guild: refresh, boss sweep, boss rewards and contributions follow the client rules', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  const initial = await h.call<AccountGuild>('GET', `/api/game/accounts/${accountId}/guild`, owner.cookie);
  assert.equal(initial.status, 200);
  assert.equal(initial.body.unlocked, true);
  assert.equal(initial.body.inGuild, true);
  assert.equal(initial.body.guild?.id, '30470');
  assert.equal(initial.body.guild?.name, '', 'the guild detail has not been fetched yet');
  assert.equal(initial.body.boss?.loaded, false);
  assert.equal(initial.body.boss?.sweep.available, false);
  assert.match(initial.body.boss?.sweep.reason ?? '', /拉取战队BOSS信息/);
  assert.deepEqual(
    initial.body.contributes.map((option) => [option.type, option.used, option.remainTimes]),
    [
      [1, 0, 3],
      [2, 0, 3],
    ],
  );

  const beforeRefresh = h.net.requests.length;
  const refreshed = await h.call<AccountGuild>('POST', `/api/game/accounts/${accountId}/guild/refresh`, owner.cookie);
  assert.equal(refreshed.status, 200);
  assert.deepEqual(
    h.net.requests
      .slice(beforeRefresh)
      .map((request) => request.name)
      .filter((name) => name !== 'UpCmdHeartbeat'),
    ['UpCmdGuildInfo', 'UpCmdGuildDetail', 'UpCmdGuildBossInfo'],
    'the guild screens send GuildInfo, GuildDetail and GuildBossInfo in order',
  );
  const infoRequest = h.net.requests.slice(beforeRefresh).find((request) => request.name === 'UpCmdGuildInfo');
  assert.equal(infoRequest?.body.isWaitJumpGuildHome, false);
  const detailRequest = h.net.requests.slice(beforeRefresh).find((request) => request.name === 'UpCmdGuildDetail');
  assert.equal(detailRequest?.body.guildId, '30470');

  assert.equal(refreshed.body.guild?.name, '测试战队');
  assert.equal(refreshed.body.guild?.shortName, 'TEST');
  assert.equal(refreshed.body.guild?.level, 3);
  assert.equal(refreshed.body.guild?.maxExp, GAME_TABLES.guild.levels['3']?.exp);
  const boss = refreshed.body.boss;
  assert.ok(boss);
  assert.equal(boss.loaded, true);
  assert.equal(boss.bossId, 1);
  assert.equal(boss.activityId, 'guild-boss-1');
  assert.equal(boss.sweep.available, true);
  assert.deepEqual([boss.sweep.cardCount, boss.sweep.cardNeed, boss.sweep.cardItemId], [10, 5, 999001]);
  assert.deepEqual(
    [boss.sweep.weekEstimate, boss.sweep.todayEstimate, boss.sweep.estimate, boss.sweep.isWeekHigher],
    [16_000_000, 20_000_000, 20_000_000, false],
  );
  assert.deepEqual(
    boss.dailyRewards.map((row) => [row.id, row.judgment.verdict]),
    [
      [1, 'claimable'],
      [2, 'incomplete'],
      [3, 'incomplete'],
    ],
  );
  assert.deepEqual(
    boss.stageRewards.slice(0, 3).map((row) => [row.stage, row.judgment.verdict]),
    [
      [1, 'claimable'],
      [2, 'incomplete'],
      [3, 'incomplete'],
    ],
  );
  assert.equal(boss.dailyRewardAction.available, true);
  assert.equal(boss.stageRewardAction.available, true);

  // 客户端只提供捐献 1 次或剩余次数；其他数量会被拒绝且不发送请求
  const callsBeforeRefusal = h.net.requests.length;
  const tooMany = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'contribute',
    type: 1,
    num: 2,
  });
  assert.equal(tooMany.status, 409);
  assert.match(tooMany.body.error, /只能捐献 1 次或剩余 3 次/);
  assert.equal(h.net.requests.length, callsBeforeRefusal);

  const beforeSweep = h.net.requests.length;
  const sweep = await h.call<GuildActionOutcome>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'sweep',
  });
  assert.equal(sweep.status, 200);
  assert.equal(sweep.body.ok, true);
  const sweepRequest = h.net.requests.slice(beforeSweep).find((request) => request.name === 'UpCmdGuildBossSweep');
  assert.ok(sweepRequest);
  assert.equal(sweepRequest.body.sweepCardId, 999001);
  assert.equal(sweep.body.guild.boss?.bossDamage, 40_000_000);
  assert.equal(sweep.body.guild.boss?.challengeRemainTimes, 2);
  assert.equal(sweep.body.guild.boss?.sweep.cardCount, 5);
  assert.equal(sweep.body.guild.boss?.dailyRewards[1]?.judgment.verdict, 'claimable');
  const snapshotIndex = JSON.parse(h.store.snapshot(accountId)?.indexJson ?? '{}') as {
    items: Array<{ id: number; count?: number }>;
  };
  assert.equal(snapshotIndex.items.find((item) => item.id === 999001)?.count, 5, 'five sweep cards were spent');

  const beforeDaily = h.net.requests.length;
  const daily = await h.call<GuildActionOutcome>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'reward',
    type: 1,
  });
  assert.equal(daily.status, 200);
  assert.equal(daily.body.ok, true);
  const dailyRequest = h.net.requests.slice(beforeDaily).find((request) => request.name === 'UpCmdGainGuildBossReward');
  assert.ok(dailyRequest);
  assert.deepEqual(
    { activityId: dailyRequest.body.activityId, type: dailyRequest.body.type },
    { activityId: 'guild-boss-1', type: 1 },
  );
  assert.deepEqual(daily.body.gainRewardIds, [1, 2]);
  assert.deepEqual(
    daily.body.guild.boss?.dailyRewards.map((row) => [row.id, row.judgment.verdict]),
    [
      [1, 'claimed'],
      [2, 'claimed'],
      [3, 'incomplete'],
    ],
  );
  const callsBeforeRepeat = h.net.requests.length;
  const repeatDaily = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'reward',
    type: 1,
  });
  assert.equal(repeatDaily.status, 409);
  assert.match(repeatDaily.body.error, /伤害档位|每日/);
  assert.equal(h.net.requests.length, callsBeforeRepeat, 'a reward with nothing claimable sends nothing');

  const beforeStage = h.net.requests.length;
  const stage = await h.call<GuildActionOutcome>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'reward',
    type: 2,
  });
  assert.equal(stage.status, 200);
  assert.equal(stage.body.ok, true);
  const stageRequest = h.net.requests.slice(beforeStage).find((request) => request.name === 'UpCmdGainGuildBossReward');
  assert.equal(stageRequest?.body.type, 2);
  assert.deepEqual(stage.body.gainRewardIds, [1]);
  assert.equal(stage.body.guild.boss?.stageRewards.find((row) => row.stage === 1)?.judgment.verdict, 'claimed');
  const stageAgain = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'reward',
    type: 2,
  });
  assert.equal(stageAgain.status, 409);

  const beforeSingle = h.net.requests.length;
  const single = await h.call<GuildActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/guild/action`,
    owner.cookie,
    {
      kind: 'contribute',
      type: 1,
      num: 1,
    },
  );
  assert.equal(single.status, 200);
  assert.equal(single.body.ok, true);
  const singleRequest = h.net.requests.slice(beforeSingle).find((request) => request.name === 'UpCmdGuildContribute');
  assert.ok(singleRequest);
  assert.deepEqual({ type: singleRequest.body.type, num: singleRequest.body.num }, { type: 1, num: 1 });
  assert.deepEqual(
    single.body.guild.contributes.map((option) => [option.type, option.used, option.remainTimes]),
    [
      [1, 1, 2],
      [2, 0, 3],
    ],
  );
  assert.equal(single.body.guild.guild?.coin, 3180);
  assert.equal(single.body.guild.guild?.exp, 1020);
  const detailAfterSingle = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(detailAfterSingle.body.player?.coin, 121456, '2000 gold was paid for the coin contribution');

  const all = await h.call<GuildActionOutcome>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'contribute',
    type: 1,
    num: 2,
  });
  assert.equal(all.status, 200);
  assert.equal(all.body.ok, true);
  const allRequest = h.net.requests.filter((request) => request.name === 'UpCmdGuildContribute').at(-1);
  assert.equal(allRequest?.body.num, 2);
  assert.deepEqual(
    all.body.guild.contributes.map((option) => [option.type, option.used, option.remainTimes]),
    [
      [1, 3, 0],
      [2, 0, 3],
    ],
  );
  const detailAfterAll = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(detailAfterAll.body.player?.coin, 117456);
  const callsBeforeLimit = h.net.requests.length;
  const limit = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, {
    kind: 'contribute',
    type: 1,
    num: 1,
  });
  assert.equal(limit.status, 409);
  assert.match(limit.body.error, /上限/);
  assert.equal(h.net.requests.length, callsBeforeLimit);

  const diamond = await h.call<GuildActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/guild/action`,
    owner.cookie,
    {
      kind: 'contribute',
      type: 2,
      num: 1,
    },
  );
  assert.equal(diamond.status, 200);
  assert.equal(diamond.body.ok, true);
  assert.equal(diamond.body.guild.contributes.find((option) => option.type === 2)?.used, 1);
  const detailAfterDiamond = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(detailAfterDiamond.body.player?.diamond, 6739);

  // 战队级的拒绝（`state: 16 NotInGuild`）以 ok: false 返回，不应用
  h.net.state.guild.contributeFailState = 16;
  const serverRefused = await h.call<GuildActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/guild/action`,
    owner.cookie,
    {
      kind: 'contribute',
      type: 2,
      num: 1,
    },
  );
  assert.equal(serverRefused.status, 200);
  assert.equal(serverRefused.body.ok, false);
  assert.equal(serverRefused.body.state, 16);
  assert.equal(serverRefused.body.message, '未加入战队');
  assert.equal(serverRefused.body.guild.contributes.find((option) => option.type === 2)?.used, 1);
  h.net.state.guild.contributeFailState = undefined;

  // 普通的主页刷新会保留战队 BOSS 面板
  assert.equal(
    (await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/refresh`, owner.cookie)).status,
    200,
  );
  const afterRefresh = await h.call<AccountGuild>('GET', `/api/game/accounts/${accountId}/guild`, owner.cookie);
  assert.equal(afterRefresh.body.boss?.loaded, true);
  assert.equal(afterRefresh.body.boss?.bossId, 1);

  // 离线状态、所有权与校验
  assert.equal(
    (await h.call<{ account: GameAccount }>('POST', `/api/game/accounts/${accountId}/offline`, owner.cookie)).status,
    200,
  );
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/refresh`, owner.cookie)).status,
    409,
  );
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, { kind: 'sweep' }))
      .status,
    409,
  );
  const bob = await h.register('bob@qq.com');
  assert.equal((await h.call<ApiError>('GET', `/api/game/accounts/${accountId}/guild`, bob.cookie)).status, 403);
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/refresh`, bob.cookie)).status,
    403,
  );
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/action`, bob.cookie, { kind: 'sweep' }))
      .status,
    403,
  );
  assert.equal(
    (await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/guild/action`, owner.cookie, { kind: 'nope' }))
      .status,
    400,
  );
});

test('account sweep: normal stage sweep consumes sweep card and energy, boss sweep consumes coin and tickets', async () => {
  const h = setup();
  const owner = await h.register('sweeper@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  const initial = await h.call<AccountSweep>('GET', `/api/game/accounts/${accountId}/sweep`, owner.cookie);
  assert.equal(initial.status, 200);
  assert.equal(initial.body.card.count, 10);
  assert.equal(initial.body.card.need, 1);
  assert.equal(initial.body.card.itemId, 999001);
  assert.equal(initial.body.normal.unlocked, true);
  assert.equal(initial.body.hero.unlocked, false);
  assert.equal(initial.body.normal.sweepable, 3, '12-0 / 12-2 / 12-3 三星可扫荡');
  const stage120 = initial.body.normal.stages.find((stage) => stage.stageId === 12 && stage.subStageId === 0);
  assert.equal(stage120?.sweep.available, true);
  assert.equal(stage120?.energyCost, 5);
  assert.equal(stage120?.remainTimes, 9998, '不限次数的关卡 9999 - 今日 1 次');
  assert.equal(initial.body.boss.privilege, false);
  assert.equal(
    initial.body.boss.stages.every((stage) => !stage.sweep.available),
    true,
  );

  // BOSS 模式：未激活特权卡时正常拒绝且不发请求；force 探查模式会跳过客户端校验直接发送
  const callsBeforeBossGate = h.net.requests.length;
  const bossRefused = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/sweep/action`, owner.cookie, {
    kind: 'boss',
    stageId: 0,
    subId: 1,
    count: 1,
  });
  assert.equal(bossRefused.status, 409);
  assert.match(bossRefused.body.error, /特权卡/);
  assert.equal(h.net.requests.length, callsBeforeBossGate);

  h.net.state.sweepRefuse = { state: 1001, msg: '未激活特权卡' };
  const forced = await h.call<SweepActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/sweep/action`,
    owner.cookie,
    {
      kind: 'boss',
      stageId: 0,
      subId: 1,
      count: 1,
      force: true,
    },
  );
  assert.equal(forced.status, 200);
  assert.equal(forced.body.ok, false);
  assert.equal(forced.body.state, 1001);
  assert.equal(forced.body.message, '未激活特权卡');
  const forcedRequest = h.net.requests.slice(callsBeforeBossGate).find((request) => request.name === 'UpCmdBossSweep');
  assert.ok(forcedRequest, 'force 模式确实发出了 UpCmdBossSweep');
  assert.deepEqual([forcedRequest.body.id, forcedRequest.body.subId, forcedRequest.body.count], [0, 1, 1]);
  h.net.state.sweepRefuse = undefined;

  // 活动模式同样需要特权卡：未激活时拒绝且不发请求
  const periodRefused = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/sweep/action`, owner.cookie, {
    kind: 'period',
    stageId: 0,
    subId: 0,
    count: 1,
  });
  assert.equal(periodRefused.status, 409);
  assert.match(periodRefused.body.error, /特权卡/);

  // 未三星的关卡会被拒绝，且不发送请求
  const callsBefore = h.net.requests.length;
  const refused = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/sweep/action`, owner.cookie, {
    kind: 'stage',
    mode: 'normal',
    stageId: 12,
    subStageId: 1,
  });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /三星/);
  assert.equal(h.net.requests.length, callsBefore);

  const beforeStage = h.net.requests.length;
  const stageSweep = await h.call<SweepActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/sweep/action`,
    owner.cookie,
    {
      kind: 'stage',
      mode: 'normal',
      stageId: 12,
      subStageId: 0,
    },
  );
  assert.equal(stageSweep.status, 200);
  assert.equal(stageSweep.body.ok, true);
  const sweepRequest = h.net.requests.slice(beforeStage).find((request) => request.name === 'UpCmdSweep');
  assert.ok(sweepRequest);
  assert.deepEqual(
    [sweepRequest.body.type, sweepRequest.body.id, sweepRequest.body.subId, sweepRequest.body.sweepCardId],
    [0, 12, 0, 999001],
  );
  const reloaded = h.net.requests.slice(beforeStage).some((request) => request.name === 'UpCmdIndex');
  assert.equal(reloaded, true, '扫荡后像领取一样重读索引');
  assert.equal(stageSweep.body.sweep.energy, 115, '120 - 12-0 的 5 体力');
  assert.equal(stageSweep.body.sweep.card.count, 9);
  const after = stageSweep.body.sweep.normal.stages.find((stage) => stage.stageId === 12 && stage.subStageId === 0);
  assert.equal(after?.todayTimes, 2);

  // 服务端拒绝：返回 ok=false、保留 state，快照不变
  h.net.state.sweepRefuse = { state: 172, msg: '功能尚未解锁' };
  const rejected = await h.call<SweepActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/sweep/action`,
    owner.cookie,
    { kind: 'stage', mode: 'normal', stageId: 12, subStageId: 2 },
  );
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.ok, false);
  assert.equal(rejected.body.state, 172);
  assert.equal(rejected.body.message, '功能尚未解锁');
  h.net.state.sweepRefuse = undefined;

  // 激活特权卡后读取 BOSS 模式视图（走主页批次刷新面板）
  h.net.state.panels.UpCmdPrivilegeCardInfo = { privilegeCards: [{ id: 1, activating: true }] };
  const refreshed = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/refresh`, owner.cookie);
  assert.equal(refreshed.status, 200);
  const bossView = await h.call<AccountSweep>('GET', `/api/game/accounts/${accountId}/sweep`, owner.cookie);
  assert.equal(bossView.body.boss.privilege, true);
  assert.equal(bossView.body.boss.ticketCount, 2);
  const bossNormal = bossView.body.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 1);
  assert.equal(bossNormal?.sweep.available, true);
  assert.equal(bossNormal?.maxCount, 5);

  const beforeBoss = h.net.requests.length;
  const bossSweep = await h.call<SweepActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/sweep/action`,
    owner.cookie,
    {
      kind: 'boss',
      stageId: 0,
      subId: 1,
      count: 2,
    },
  );
  assert.equal(bossSweep.status, 200);
  assert.equal(bossSweep.body.ok, true);
  const bossRequest = h.net.requests.slice(beforeBoss).find((request) => request.name === 'UpCmdBossSweep');
  assert.ok(bossRequest);
  assert.deepEqual([bossRequest.body.id, bossRequest.body.subId, bossRequest.body.count], [0, 1, 2]);
  assert.equal(bossSweep.body.sweep.coin, 123456 - 2000, '2 次 × 普通难度 1000 金币');
  assert.equal(bossSweep.body.sweep.boss.ticketCount, 0);
  const afterBoss = bossSweep.body.sweep.boss.stages.find((stage) => stage.stageId === 0 && stage.subId === 1);
  assert.equal(afterBoss?.leftTimes, 3);
  assert.equal(bossSweep.body.sweep.boss.ticketBuyCount, 4, '2 次都用了免费券，可购买次数未动');
  assert.equal(afterBoss?.sweep.available, true, '免费券用完后仍可用钻石购买次数扫荡');

  // 活动模式扫荡：消耗体力（energyCost × count）并减少今日剩余次数
  const periodView = await h.call<AccountSweep>('GET', `/api/game/accounts/${accountId}/sweep`, owner.cookie);
  assert.equal(periodView.body.period.privilege, true);
  const periodSimple = periodView.body.period.stages.find((stage) => stage.stageId === 0 && stage.subId === 0);
  assert.equal(periodSimple?.sweep.available, true);
  assert.equal(periodSimple?.maxCount, 2);
  const beforePeriod = h.net.requests.length;
  const periodSweep = await h.call<SweepActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/sweep/action`,
    owner.cookie,
    { kind: 'period', stageId: 0, subId: 0, count: 2 },
  );
  assert.equal(periodSweep.status, 200);
  assert.equal(periodSweep.body.ok, true);
  const periodRequest = h.net.requests.slice(beforePeriod).find((request) => request.name === 'UpCmdPeriodSweep');
  assert.ok(periodRequest);
  assert.deepEqual([periodRequest.body.id, periodRequest.body.subId, periodRequest.body.count], [0, 0, 2]);
  assert.equal(periodSweep.body.sweep.energy, 95, '115 - 10×2');
  const afterPeriod = periodSweep.body.sweep.period.stages.find((stage) => stage.stageId === 0 && stage.subId === 0);
  assert.equal(afterPeriod?.leftTimes, 0);

  // 次数超过客户端范围（maxCount）会被拒绝且不发送请求
  const callsBeforeCount = h.net.requests.length;
  const tooMany = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/sweep/action`, owner.cookie, {
    kind: 'boss',
    stageId: 0,
    subId: 1,
    count: 99,
  });
  assert.equal(tooMany.status, 409);
  assert.equal(h.net.requests.length, callsBeforeCount);

  // 其他用户不可访问
  const bob = await h.register('bob-sweep@qq.com');
  assert.equal((await h.call<ApiError>('GET', `/api/game/accounts/${accountId}/sweep`, bob.cookie)).status, 403);
  assert.equal(
    (
      await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/sweep/action`, bob.cookie, {
        kind: 'stage',
        mode: 'normal',
        stageId: 12,
        subStageId: 0,
      })
    ).status,
    403,
  );
});

test('account guild: resource, membership and stage locks gate the actions', async () => {
  // 钻石不足以进行钻石捐献：判定为无力承担，不发送任何请求
  const poor = setup();
  (poor.net.state.index.playerPo as Record<string, unknown>).m2 = 10;
  const owner1 = await poor.register('owner1@qq.com');
  const account1 = await poor.qrLogin(owner1.cookie, 'a');
  await waitFor(() => (poor.net.state.heartbeats > 0 ? true : undefined));
  assert.equal(
    (await poor.call<AccountGuild>('POST', `/api/game/accounts/${account1}/guild/refresh`, owner1.cookie)).status,
    200,
  );
  const viewPoor = await poor.call<AccountGuild>('GET', `/api/game/accounts/${account1}/guild`, owner1.cookie);
  const diamondOption = viewPoor.body.contributes.find((option) => option.type === 2);
  assert.equal(diamondOption?.single.available, false);
  assert.match(diamondOption?.single.reason ?? '', /钻石不足/);
  const poorCalls = poor.net.requests.length;
  const poorRefused = await poor.call<ApiError>('POST', `/api/game/accounts/${account1}/guild/action`, owner1.cookie, {
    kind: 'contribute',
    type: 2,
    num: 1,
  });
  assert.equal(poorRefused.status, 409);
  assert.match(poorRefused.body.error, /钻石不足/);
  assert.equal(poor.net.requests.length, poorCalls);

  // 不在战队中：只查询 GuildInfo，没有战队/BOSS 视图，也不允许操作
  const guildless = setup();
  guildless.net.state.guild.guildId = '0';
  const owner2 = await guildless.register('owner2@qq.com');
  const account2 = await guildless.qrLogin(owner2.cookie, 'b');
  await waitFor(() => (guildless.net.state.heartbeats > 0 ? true : undefined));
  const guildlessBefore = guildless.net.requests.length;
  const guildlessRefresh = await guildless.call<AccountGuild>(
    'POST',
    `/api/game/accounts/${account2}/guild/refresh`,
    owner2.cookie,
  );
  assert.equal(guildlessRefresh.status, 200);
  assert.deepEqual(
    guildless.net.requests
      .slice(guildlessBefore)
      .map((request) => request.name)
      .filter((name) => name !== 'UpCmdHeartbeat'),
    ['UpCmdGuildInfo'],
    'not in a guild: no GuildDetail or GuildBossInfo',
  );
  assert.equal(guildlessRefresh.body.inGuild, false);
  assert.equal(guildlessRefresh.body.guild, null);
  assert.equal(guildlessRefresh.body.boss, null);
  const guildlessCalls = guildless.net.requests.length;
  const guildlessRefused = await guildless.call<ApiError>(
    'POST',
    `/api/game/accounts/${account2}/guild/action`,
    owner2.cookie,
    {
      kind: 'contribute',
      type: 1,
      num: 1,
    },
  );
  assert.equal(guildlessRefused.status, 409);
  assert.match(guildlessRefused.body.error, /未加入战队/);
  assert.equal(guildless.net.requests.length, guildlessCalls);

  // 关卡进度低于 关卡48：战队入口锁定，不发送任何战队请求
  const locked = setup();
  (locked.net.state.index.playerPo as Record<string, unknown>).stageState = '5-0';
  const owner3 = await locked.register('owner3@qq.com');
  const account3 = await locked.qrLogin(owner3.cookie, 'c');
  await waitFor(() => (locked.net.state.heartbeats > 0 ? true : undefined));
  const lockedView = await locked.call<AccountGuild>('GET', `/api/game/accounts/${account3}/guild`, owner3.cookie);
  assert.equal(lockedView.body.unlocked, false);
  assert.match(lockedView.body.lockReason ?? '', /关卡48/);
  const lockedBefore = locked.net.requests.length;
  const lockedRefresh = await locked.call<AccountGuild>(
    'POST',
    `/api/game/accounts/${account3}/guild/refresh`,
    owner3.cookie,
  );
  assert.equal(lockedRefresh.status, 200);
  assert.deepEqual(
    locked.net.requests
      .slice(lockedBefore)
      .map((request) => request.name)
      .filter((name) => name !== 'UpCmdHeartbeat'),
    [],
    'a locked guild entrance sends nothing',
  );
  const lockedAction = await locked.call<ApiError>(
    'POST',
    `/api/game/accounts/${account3}/guild/action`,
    owner3.cookie,
    {
      kind: 'contribute',
      type: 1,
      num: 1,
    },
  );
  assert.equal(lockedAction.status, 409);
  assert.match(lockedAction.body.error, /关卡48|尚未解锁/);
});

test('protocol logs: account-scoped history, redaction and live game-log events', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  const listed = await h.call<GameLogsResult>('GET', `/api/game/accounts/${accountId}/logs`, owner.cookie);
  assert.equal(listed.status, 200);
  const entries = listed.body.entries;
  assert.ok(entries.length > 0);
  assert.ok(
    entries.some((entry) => entry.kind === 'request' && entry.cmd === 'UpCmdIndex' && entry.channel === 'front'),
  );
  const indexResponse = entries.find((entry) => entry.kind === 'response' && entry.cmd === 'UpCmdIndex');
  assert.ok(indexResponse);
  assert.equal(indexResponse.success, true);
  assert.equal(indexResponse.state, 0);
  assert.equal(indexResponse.down, 'DownCmdIndex');
  assert.ok(indexResponse.body?.includes('"head"'));
  assert.ok(
    entries.some(
      (entry) => entry.kind === 'response' && entry.cmd === 'UpCmdMultiRequest' && entry.down === 'DownCmdMultiRequest',
    ),
  );
  assert.ok(
    entries.some((entry) => entry.kind === 'request' && entry.cmd === 'UpCmdXsdkConfig' && entry.channel === 'login'),
  );
  assert.ok(entries.every((entry) => entry.accountId === accountId));
  assert.deepEqual(
    entries.map((entry) => entry.id),
    entries
      .map((entry) => entry.id)
      .slice()
      .sort((a, b) => a - b),
  );

  const loginResponse = entries.find((entry) => entry.kind === 'response' && entry.cmd === 'UpCmdLogin');
  assert.ok(loginResponse?.body?.includes('"sid"'));
  const json = JSON.stringify(entries);
  assert.equal(json.includes('sid-open-a-1'), false, 'the session sid is masked in request logs');
  assert.equal(json.includes('k3y'), false, 'the UpCmdXsdkConfig key is masked in request logs');

  const before = entries.length;
  const refreshed = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/refresh`, owner.cookie);
  assert.equal(refreshed.status, 200);
  const live = h.events
    .filter((event) => event.kind === 'game-log')
    .map((event) => event.data as GameLogEntry)
    .filter((entry) => entry.accountId === accountId);
  assert.ok(live.length > before, 'live logs are published as game-log events');
  assert.ok(live.some((entry) => entry.kind === 'request' && entry.cmd === 'UpCmdIndex'));
  assert.ok(live.some((entry) => entry.kind === 'response' && entry.cmd === 'UpCmdIndex' && entry.success === true));
  const after = await h.call<GameLogsResult>('GET', `/api/game/accounts/${accountId}/logs`, owner.cookie);
  assert.ok(after.body.entries.length > before);
  assert.equal(after.body.entries.at(-1)?.accountId, accountId);

  const bob = await h.register('bob@qq.com');
  assert.equal((await h.call<ApiError>('GET', `/api/game/accounts/${accountId}/logs`, bob.cookie)).status, 403);
  assert.equal((await h.call<ApiError>('GET', `/api/game/accounts/${accountId}/logs`)).status, 401);
  const claimed = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'reward',
    type: 1,
    id: 52,
  });
  assert.equal(claimed.status, 200);
  const afterClaim = await h.call<GameLogsResult>('GET', `/api/game/accounts/${accountId}/logs`, owner.cookie);
  assert.ok(afterClaim.body.entries.some((entry) => entry.kind === 'request' && entry.cmd === 'UpCmdGainReward'));
});

test('activity and pass rewards: activity stages and monthly fund nodes are claimed with client requests', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  const path = `/api/game/accounts/${accountId}`;
  const detail = async () => {
    const shown = await h.call<AccountDetail>('GET', path, owner.cookie);
    assert.equal(shown.status, 200);
    return shown.body.rewards!;
  };

  const before = await detail();
  assert.equal(before.activity.value, 50);
  assert.deepEqual(
    before.activity.stages.map((stage) => stage.judgment.verdict),
    ['claimable', 'claimable', 'incomplete', 'incomplete', 'incomplete'],
  );
  const monthlyBefore = before.passes.find((pass) => pass.kind === 'monthly');
  assert.ok(monthlyBefore);
  assert.equal(monthlyBefore.levels[1]?.cells[0]?.judgment.verdict, 'claimable');

  const stageClaim = await h.call<AccountDetail>('POST', `${path}/claim`, owner.cookie, {
    kind: 'activityStage',
    index: 0,
  });
  assert.equal(stageClaim.status, 200);
  const stageCall = h.net.requests.filter((request) => request.name === 'UpCmdGainDailyTaskReward').at(-1);
  assert.ok(stageCall);
  assert.equal(stageCall.body.index, 0);
  assert.deepEqual(
    stageClaim.body.rewards?.activity.stages.map((stage) => stage.judgment.verdict),
    ['claimed', 'claimable', 'incomplete', 'incomplete', 'incomplete'],
  );

  const nodeClaim = await h.call<AccountDetail>('POST', `${path}/claim`, owner.cookie, {
    kind: 'pass',
    key: 'monthly:27:2',
  });
  assert.equal(nodeClaim.status, 200);
  const passCall = h.net.requests.filter((request) => request.name === 'UpCmdFundMonthlyGain').at(-1);
  assert.ok(passCall);
  const { head: _passHead, ...passBody } = passCall.body;
  assert.deepEqual(passBody, {
    phaseId: 27,
    nodes: [{ id: 2, freeBonus: true, bonus: false, option: { id: -1, index: 0, groupId: 0 } }],
  });
  const monthlyAfter = nodeClaim.body.rewards?.passes.find((pass) => pass.kind === 'monthly');
  assert.equal(monthlyAfter?.levels[1]?.cells[0]?.judgment.verdict, 'claimed');

  // 客户端不会领取的战令项会被拒绝，且不发送请求
  const callsBefore = h.net.requests.length;
  const refused = await h.call<ApiError>('POST', `${path}/claim`, owner.cookie, {
    kind: 'pass',
    key: 'monthly:27:2',
  });
  assert.equal(refused.status, 409);
  assert.equal(h.net.requests.length, callsBefore, 'nothing was sent for a refused pass claim');
});

test("daily items: judged from the panels, refused like the client, claimed with each panel's own requests", async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  const path = `/api/game/accounts/${accountId}`;
  const detail = async () => {
    const shown = await h.call<AccountDetail>('GET', path, owner.cookie);
    assert.equal(shown.status, 200);
    assert.ok(shown.body.rewards);
    return { ...shown.body, rewards: shown.body.rewards };
  };
  const daily = async () => new Map((await detail()).rewards.daily.map((item) => [item.key, item]));
  /** 假服务器的 星际探索 面板，用于将其改到另一天或另一个计数。 */
  const idlePanel = () => h.net.state.panels.UpCmdIdleBonusInfo as Record<string, unknown>;
  const claim = (key: string) =>
    h.call<AccountDetail | ApiError>('POST', `${path}/claim`, owner.cookie, { kind: 'daily', key });
  const refresh = () => h.call<AccountDetail>('POST', `${path}/refresh`, owner.cookie);
  /** 从 `mark` 之后发出的内容，不计心跳。 */
  const sentSince = (mark: number) => h.net.calls.slice(mark).filter((name) => name !== 'UpCmdHeartbeat');
  /** 去掉 `head` 后的请求体。 */
  const fields = (body: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'head'));
  const last = (name: string) => fields(h.net.requests.filter((request) => request.name === name).at(-1)?.body ?? {});

  // 各面板在登录后立即被查询一次，每个都带上客户端给它的字段
  assert.deepEqual(
    h.net.requests
      .filter((request) => (PANEL_CALLS as string[]).includes(request.name))
      .map((request) => [request.name, fields(request.body)]),
    [
      ['UpCmdIdleBonusInfo', {}],
      ['UpCmdFundInfo', {}],
      ['UpCmdPrivilegeCardInfo', {}],
      ['UpCmdTreasureHunt', {}],
      ['UpCmdStorePeriodInfo', {}],
      ['UpCmdDecadeUniteInfo', {}],
      ['UpCmdTurnTableShow', { isRefresh: false }],
      ['UpCmdSEquipShopInfo', { manualOpen: false }],
    ],
  );
  const shown = await detail();
  assert.ok(Math.abs(shown.serverNow - SERVER_NOW) < 60_000, 'the countdowns run on the server clock');
  assert.deepEqual(
    shown.rewards.daily.map((item) => [item.key, item.groupName, item.judgment.verdict]),
    [
      ['storeFree:1', '商城', 'claimable'],
      ['storeFree:3', '商城', 'claimed'],
      ['storeFree:4', '商城', 'claimable'],
      ['storePeriod:1', '商城', 'claimable'],
      ['fund', '商店基金', 'claimable'],
      ['treasureAd:70', '寻宝', 'cooldown'],
      ['treasureAd:71', '寻宝', 'claimable'],
      ['wheel', '转盘', 'claimable'],
      ['energyBuy', '体力', 'claimable'],
      ['energyAd', '体力', 'claimable'],
      ['starShop', '星辉兑换', 'claimable'],
      ['idle', '星际探索', 'claimable'],
      ['idleQuick', '星际探索', 'claimable'],
      ['idleQuickAd', '星际探索', 'incomplete'],
      ['decadeDanmaku', '十年集结', 'claimable'],
      ['decadeInvite', '十年集结', 'claimable'],
    ],
    'the ad-gated items are claimable here even without the privilege: the console sends their requests directly',
  );
  const byKey = new Map(shown.rewards.daily.map((item) => [item.key, item]));
  assert.deepEqual(
    shown.rewards.daily.filter((item) => item.ad === true).map((item) => item.key),
    ['storeFree:1', 'storeFree:3', 'storeFree:4', 'treasureAd:70', 'treasureAd:71', 'energyAd', 'idleQuickAd'],
    'the items whose claim the client puts behind an ad carry the 广告 mark, whatever their verdict',
  );
  assert.equal(byKey.get('treasureAd:70')?.availableAt, SERVER_NOW + 3_600_000, 'the countdown ends at adsCdTime');

  // 真实客户端不会领取的项会在此被拒绝，且不会发送任何请求
  let from = h.net.calls.length;
  for (const key of ['storeFree:3', 'treasureAd:70', 'idleQuickAd']) {
    const refused = await claim(key);
    assert.equal(refused.status, 409, key);
    assert.match((refused.body as ApiError).error, /^不能领取：/);
  }
  const notListed = await claim('wheel:9');
  assert.equal(notListed.status, 409);
  assert.equal((notListed.body as ApiError).error, '这一项不在每日免费列表里');
  assert.deepEqual(sentSince(from), [], 'nothing went out for a refused claim');

  // 每次领取都会发送对应面板所发的请求，本地应用应答，然后只请求 index
  from = h.net.calls.length;
  assert.equal((await claim('storePeriod:1')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdBuyStorePeriod')],
    [['UpCmdBuyStorePeriod', 'UpCmdIndex'], { id: 1, orderId: '' }],
  );
  assert.equal((await daily()).get('storePeriod:1')?.judgment.verdict, 'claimed', 'one free pack a day');

  from = h.net.calls.length;
  assert.equal((await claim('fund')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdGainFund')],
    [['UpCmdGainFund', 'UpCmdIndex'], { type: 0, phaseId: 1, nodes: [{ id: 1, freeBonus: true, bonus: false }] }],
    "the fund's free node, not the bought one",
  );
  assert.equal((await daily()).get('fund')?.judgment.verdict, 'claimed');

  from = h.net.calls.length;
  assert.equal((await claim('wheel')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdTurnTableLastRefreshTime'), last('UpCmdTurnTableBuy')],
    [['UpCmdTurnTableLastRefreshTime', 'UpCmdTurnTableBuy', 'UpCmdIndex'], {}, {}],
    'the table is asked its last refresh time first, and shown again only when that changed',
  );
  assert.equal((await daily()).get('wheel')?.judgment.verdict, 'claimed', 'the one free spin is used');

  from = h.net.calls.length;
  assert.equal((await claim('starShop')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdSEquipShopBuy')],
    [['UpCmdSEquipShopBuy', 'UpCmdIndex'], { shopItemId: 1 }],
  );
  assert.equal((await daily()).get('starShop')?.judgment.verdict, 'claimed');

  // 每日体力：VIP 5 每天可买 2+1 次（每次 50 钻石换 100 体力），广告领取 4 次（每次 50 体力）
  from = h.net.calls.length;
  assert.equal((await claim('energyBuy')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdBuy')],
    [
      ['UpCmdBuy', 'UpCmdIndex'],
      {
        shopIndex: 3,
        sdTargetData: { type: 8, sd_id: 0, quality: 3, level: 0, num: 1 },
        adBuy: '0',
        specialTreasureId: 0,
        clientContext: { buyItemType: 1, gainShowType: 0 },
      },
    ],
  );
  const energyBuy = (await daily()).get('energyBuy');
  assert.deepEqual([energyBuy?.progress, energyBuy?.max, energyBuy?.judgment.verdict], [1, 3, 'claimable']);
  for (let taken = 0; taken < 2; taken++) assert.equal((await claim('energyBuy')).status, 200);
  assert.equal((await daily()).get('energyBuy')?.judgment.verdict, 'claimed');
  from = h.net.calls.length;
  assert.equal((await claim('energyAd')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdBuy')],
    [
      ['UpCmdBuy', 'UpCmdIndex'],
      {
        shopIndex: 3,
        sdTargetData: { type: 8, sd_id: 1, quality: 3, level: 0, num: 1 },
        adBuy: '0',
        specialTreasureId: 0,
        clientContext: { buyItemType: 4, gainShowType: 0 },
      },
    ],
  );
  const energyAd = (await daily()).get('energyAd');
  assert.deepEqual([energyAd?.progress, energyAd?.max, energyAd?.judgment.verdict], [1, 4, 'claimable']);
  for (let taken = 0; taken < 3; taken++) assert.equal((await claim('energyAd')).status, 200);
  assert.equal((await daily()).get('energyAd')?.judgment.verdict, 'claimed');

  from = h.net.calls.length;
  assert.equal((await claim('idle')).status, 200);
  assert.deepEqual(
    sentSince(from),
    ['UpCmdGainIdleBonus', 'UpCmdIdleBonusInfo', 'UpCmdIndex'],
    'DownCmdGainIdleBonus makes the client ask the idle bonus again',
  );
  const idle = (await daily()).get('idle');
  assert.deepEqual(
    [idle?.judgment.verdict, idle?.availableAt],
    ['cooldown', SERVER_NOW + 600_000],
    'the cooldown starts over at the gain',
  );

  from = h.net.calls.length;
  assert.equal((await claim('idleQuick')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdGainQuickIdleBonus')],
    [['UpCmdGainQuickIdleBonus', 'UpCmdIndex'], { type: 0 }],
  );
  const afterQuick = await daily();
  assert.equal(afterQuick.get('idleQuick')?.judgment.verdict, 'claimed');
  assert.deepEqual(
    afterQuick.get('idleQuickAd')?.judgment,
    { verdict: 'claimable' },
    'the ad button is shown now, and it is claimable here',
  );
  assert.equal(afterQuick.get('idleQuickAd')?.ad, true);

  from = h.net.calls.length;
  assert.equal((await claim('decadeDanmaku')).status, 200);
  assert.equal((await claim('decadeInvite')).status, 200);
  assert.deepEqual(sentSince(from), [
    'UpCmdDecadeUniteSendBullet',
    'UpCmdIndex',
    'UpCmdGainDecadeUniteInviteReward',
    'UpCmdIndex',
  ]);
  assert.deepEqual(
    [last('UpCmdDecadeUniteSendBullet'), last('UpCmdGainDecadeUniteInviteReward')],
    [{ message: '', presetMessage: '三亿手机的忠实陪伴！' }, {}],
    'the first preset danmaku, as the client sends it',
  );

  // 需要看广告的项会发送客户端看完视频后所发的相同请求；此处不需要特权
  from = h.net.calls.length;
  assert.equal((await claim('storeFree:4')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdBuyStoreFree')],
    [['UpCmdBuyStoreFree', 'UpCmdIndex'], { id: 4, num: 1 }],
    'without 「免看广告」 the client takes one per ad, so the console sends the one',
  );
  const partly = (await daily()).get('storeFree:4');
  assert.deepEqual([partly?.judgment.verdict, partly?.progress, partly?.max], ['claimable', 1, 5], 'four are left');

  from = h.net.calls.length;
  assert.equal((await claim('treasureAd:71')).status, 200);
  assert.deepEqual(sentSince(from), ['UpCmdBuy', 'UpCmdIndex']);
  assert.deepEqual(last('UpCmdBuy'), {
    shopIndex: 4,
    sdTargetData: { type: 12, sd_id: 22, quality: 4, level: 0, num: 1 },
    adBuy: '1',
    specialTreasureId: 0,
    clientContext: { buyItemType: 2, gainShowType: 4 },
  });
  assert.equal(
    (await daily()).get('treasureAd:71')?.availableAt,
    SERVER_NOW + 3_600_000,
    'the answer is the box, cooling down again',
  );

  from = h.net.calls.length;
  for (let taken = 0; taken < 3; taken++) assert.equal((await claim('idleQuickAd')).status, 200);
  assert.deepEqual(sentSince(from), [
    'UpCmdGainQuickIdleBonus',
    'UpCmdIndex',
    'UpCmdGainQuickIdleBonus',
    'UpCmdIndex',
    'UpCmdGainQuickIdleBonus',
    'UpCmdIndex',
  ]);
  assert.deepEqual(
    h.net.requests
      .filter((request) => request.name === 'UpCmdGainQuickIdleBonus')
      .slice(-3)
      .map((request) => fields(request.body)),
    [{ type: 1 }, { type: 1 }, { type: 1 }],
  );
  assert.equal((await daily()).get('idleQuickAd')?.judgment.verdict, 'claimed', 'three ad quick explorations a day');

  // 没有任何领取再次查询面板：剩下未领的只有剩余免费商品和冷却中的项
  const left = await daily();
  assert.deepEqual(
    [...left.values()].filter((item) => item.judgment.verdict === 'claimable').map((item) => item.key),
    ['storeFree:1', 'storeFree:4'],
    'nothing else is claimable',
  );
  for (const name of ['UpCmdFundInfo', 'UpCmdTurnTableShow', 'UpCmdStorePeriodInfo', 'UpCmdDecadeUniteInfo']) {
    assert.equal(
      h.net.requests.filter((request) => request.name === name).length,
      1,
      `${name} was only asked in the login's main-page batch`,
    );
  }

  // 刷新会请求 index 并再次发送主页批量请求
  from = h.net.calls.length;
  assert.equal((await refresh()).status, 200);
  assert.deepEqual(sentSince(from), ['UpCmdIndex', MAIN_PAGE_CALL]);
  assert.deepEqual(
    [...(await daily()).values()].filter((item) => item.judgment.verdict === 'claimable').map((item) => item.key),
    ['storeFree:1', 'storeFree:4'],
    'the server says what the claims applied locally',
  );

  // 服务器不应答的面板会让其项目保持 unknown，而 unknown 永不领取
  h.net.state.failPanels.add('UpCmdTurnTableShow');
  assert.equal((await refresh()).status, 200);
  assert.deepEqual((await daily()).get('wheel')?.judgment, {
    verdict: 'unknown',
    reason: '服务器没有下发转盘数据（DownCmdTurnTableShow）',
  });
  from = h.net.calls.length;
  assert.equal((await claim('wheel')).status, 409);
  assert.deepEqual(sentSince(from), []);

  // 服务器拒绝的领取：部分请求可能已发出，因此在失败前会重新读取面板
  h.net.state.failPanels.clear();
  idlePanel().quickFreeCnt = 0; // 新的一天
  assert.equal((await refresh()).status, 200);
  assert.equal((await daily()).get('idleQuick')?.judgment.verdict, 'claimable');
  h.net.state.failCommands.add('UpCmdGainQuickIdleBonus');
  from = h.net.calls.length;
  const failed = await claim('idleQuick');
  assert.equal(failed.status, 502);
  assert.match((failed.body as ApiError).error, /^领取失败：/);
  assert.deepEqual(sentSince(from), ['UpCmdGainQuickIdleBonus', MAIN_PAGE_CALL]);
  assert.equal((await daily()).get('idleQuick')?.judgment.verdict, 'claimable', 'nothing was applied locally');

  // 拥有特权卡的 「免看广告得奖励」 时，商店 一次领取即拿走当天剩余全部，且
  // 免费快速探索次数加一（因此两次免费后广告按钮再次出现）
  h.net.state.failCommands.clear();
  h.net.state.panels.UpCmdPrivilegeCardInfo = {
    privilegeCards: [{ id: 1, activating: true, days: 30, dailyCnt: 0, deadline: SERVER_NOW + 30 * 86_400_000 }],
  };
  idlePanel().quickFreeCnt = 2;
  idlePanel().quickAdCnt = 0;
  assert.equal((await refresh()).status, 200);
  const privileged = await daily();
  assert.deepEqual(
    ['storeFree:1', 'storeFree:4', 'treasureAd:70', 'treasureAd:71', 'idleQuick', 'idleQuickAd'].map((key) => [
      key,
      privileged.get(key)?.judgment.verdict,
      privileged.get(key)?.ad,
    ]),
    [
      ['storeFree:1', 'claimable', true],
      ['storeFree:4', 'claimable', true],
      ['treasureAd:70', 'cooldown', true],
      ['treasureAd:71', 'cooldown', true],
      ['idleQuick', 'claimed', undefined],
      ['idleQuickAd', 'claimable', true],
    ],
    'the cooldown of a box comes before its ad; the ad items stay marked',
  );
  from = h.net.calls.length;
  assert.equal((await claim('storeFree:1')).status, 200);
  assert.equal((await claim('storeFree:4')).status, 200);
  assert.deepEqual(
    h.net.requests
      .filter((request) => request.name === 'UpCmdBuyStoreFree')
      .slice(-2)
      .map((request) => fields(request.body)),
    [
      { id: 1, num: 1 },
      { id: 4, num: 4 },
    ],
    'with the privilege the whole rest of the day goes at once (id 4 has four left of five)',
  );
  const afterPrivileged = await daily();
  assert.deepEqual(
    [afterPrivileged.get('storeFree:1')?.judgment.verdict, afterPrivileged.get('storeFree:4')?.judgment.verdict],
    ['claimed', 'claimed'],
  );
  from = h.net.calls.length;
  assert.equal((await claim('idleQuickAd')).status, 200);
  assert.deepEqual(
    [sentSince(from), last('UpCmdGainQuickIdleBonus')],
    [['UpCmdGainQuickIdleBonus', 'UpCmdIndex'], { type: 1 }],
  );

  // 尚未到达 关卡 16 的玩家：十年集结 处于锁定状态，其面板不在批量请求中
  (h.net.state.index.playerPo as Record<string, unknown>).stageState = '1-1';
  from = h.net.calls.length;
  const rookieId = await h.qrLogin(owner.cookie, 'b');
  assert.deepEqual(sentSince(from), ONLINE_CALLS);
  const rookieBatch = h.net.requests.filter((request) => request.name === MAIN_PAGE_CALL).at(-1);
  assert.ok(rookieBatch);
  const rookieChildren = rookieBatch.body.requests as Array<{ head: { cmdId: number } }>;
  assert.equal(
    rookieChildren.some((child) => child.head.cmdId === 121),
    false,
    'UpCmdDecadeUniteInfo is left out',
  );
  const rookie = await h.call<AccountDetail>('GET', `/api/game/accounts/${rookieId}`, owner.cookie);
  assert.deepEqual(
    (rookie.body.rewards?.daily ?? []).filter((item) => item.group === 'decade').map((item) => item.judgment),
    [
      { verdict: 'locked', reason: '通关关卡16开启十年集结' },
      { verdict: 'locked', reason: '通关关卡16开启十年集结' },
    ],
  );
});

test('sign-in rewards: auto-claimed on login when claimable, then shown and claimable manually', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  h.net.state.panels.UpCmdNewbieBonusInfo = { days: 2, gainDays: [1] };
  h.net.state.panels.UpCmdDailyBonusInfo = {
    days: 2,
    gainDays: [1],
    totalDays: 8,
    curTotalDays: 12,
    totalPeriodSize: 10,
    gainTotalDays: [],
  };
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  const path = `/api/game/accounts/${accountId}`;
  const fields = (body: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'head'));
  const signCalls = () =>
    h.net.requests
      .filter((request) =>
        ['UpCmdGainNewbieBonus', 'UpCmdGainDailyBonus', 'UpCmdGainTotalDailyBonus'].includes(request.name),
      )
      .map((request) => [request.name, fields(request.body)]);

  // 登录后立即自动领取所有可领的签到奖励：新手签到第 2 天、每日签到第 2 天、累计宝箱 4/6/8 天
  assert.deepEqual(signCalls(), [
    ['UpCmdGainNewbieBonus', { days: [2] }],
    ['UpCmdGainDailyBonus', { days: [2] }],
    ['UpCmdGainTotalDailyBonus', { day: 4 }],
    ['UpCmdGainTotalDailyBonus', { day: 6 }],
    ['UpCmdGainTotalDailyBonus', { day: 8 }],
  ]);
  const detail = async () => {
    const shown = await h.call<AccountDetail>('GET', path, owner.cookie);
    assert.equal(shown.status, 200);
    assert.ok(shown.body.rewards);
    return shown.body.rewards;
  };
  const afterLogin = await detail();
  assert.equal(afterLogin.signs.newbie.judgment.verdict, 'claimed');
  assert.equal(afterLogin.signs.daily.judgment.verdict, 'claimed');
  assert.deepEqual(
    afterLogin.signs.total.chests.map((chest) => [chest.day, chest.judgment.verdict]),
    [
      [4, 'claimed'],
      [6, 'claimed'],
      [8, 'claimed'],
      [10, 'incomplete'],
      [12, 'incomplete'],
    ],
  );

  // 同一天再次上线不会重复发送（已经没有可领项）
  assert.equal((await h.call('POST', `${path}/offline`, owner.cookie)).status, 200);
  assert.equal((await h.call('POST', `${path}/online`, owner.cookie)).status, 200);
  assert.equal(signCalls().length, 5, 'nothing claimable on the second login of the day');

  // 模拟新的一天：刷新不会自动领取，但详情能看到可领状态
  h.net.state.panels.UpCmdNewbieBonusInfo = { days: 3, gainDays: [1, 2] };
  h.net.state.panels.UpCmdDailyBonusInfo = {
    days: 3,
    gainDays: [1, 2],
    totalDays: 10,
    curTotalDays: 12,
    totalPeriodSize: 10,
    gainTotalDays: [4, 6, 8],
  };
  const refreshed = await h.call<AccountDetail>('POST', `${path}/refresh`, owner.cookie);
  assert.equal(refreshed.status, 200);
  const manual = refreshed.body.rewards?.signs;
  assert.deepEqual(manual?.newbie.claimDays, [3]);
  assert.equal(manual?.newbie.judgment.verdict, 'claimable');
  assert.deepEqual(manual?.daily.claimDays, [3]);
  assert.equal(manual?.daily.judgment.verdict, 'claimable');
  assert.deepEqual(
    manual?.total.chests.filter((chest) => chest.judgment.verdict === 'claimable').map((chest) => chest.day),
    [10],
  );

  // 手动领取：每日签到一次领可领的全部天数
  let from = h.net.calls.length;
  const claimedDaily = await h.call<AccountDetail>('POST', `${path}/claim`, owner.cookie, { kind: 'dailySign' });
  assert.equal(claimedDaily.status, 200);
  assert.deepEqual(
    h.net.calls.slice(from).filter((name) => name !== 'UpCmdHeartbeat'),
    ['UpCmdGainDailyBonus', 'UpCmdIndex'],
  );
  assert.deepEqual(h.net.requests.filter((request) => request.name === 'UpCmdGainDailyBonus').at(-1)?.body.days, [3]);
  assert.equal(claimedDaily.body.rewards?.signs.daily.judgment.verdict, 'claimed');

  // 新手签到
  from = h.net.calls.length;
  const claimedNewbie = await h.call<AccountDetail>('POST', `${path}/claim`, owner.cookie, { kind: 'newbieSign' });
  assert.equal(claimedNewbie.status, 200);
  assert.deepEqual(
    h.net.calls.slice(from).filter((name) => name !== 'UpCmdHeartbeat'),
    ['UpCmdGainNewbieBonus', 'UpCmdIndex'],
  );
  assert.deepEqual(h.net.requests.filter((request) => request.name === 'UpCmdGainNewbieBonus').at(-1)?.body.days, [3]);
  assert.equal(claimedNewbie.body.rewards?.signs.newbie.judgment.verdict, 'claimed');

  // 累计宝箱按天单独领取
  from = h.net.calls.length;
  const claimedChest = await h.call<AccountDetail>('POST', `${path}/claim`, owner.cookie, {
    kind: 'totalDailySign',
    day: 10,
  });
  assert.equal(claimedChest.status, 200);
  assert.deepEqual(
    h.net.calls.slice(from).filter((name) => name !== 'UpCmdHeartbeat'),
    ['UpCmdGainTotalDailyBonus', 'UpCmdIndex'],
  );
  assert.equal(h.net.requests.filter((request) => request.name === 'UpCmdGainTotalDailyBonus').at(-1)?.body.day, 10);
  assert.equal(
    claimedChest.body.rewards?.signs.total.chests.find((chest) => chest.day === 10)?.judgment.verdict,
    'claimed',
  );

  // 已经领过的宝箱与新的一天未达到的天数都不会发送请求
  from = h.net.calls.length;
  const refused = await h.call<ApiError>('POST', `${path}/claim`, owner.cookie, {
    kind: 'totalDailySign',
    day: 4,
  });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /^不能领取：/);
  assert.deepEqual(
    h.net.calls.slice(from).filter((name) => name !== 'UpCmdHeartbeat'),
    [],
  );
});

test('offline accounts still show their snapshot, but refresh and claim refuse with 409', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  await h.call('POST', `/api/game/accounts/${accountId}/offline`, owner.cookie);

  const detail = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.account.online, false);
  assert.notEqual(detail.body.player, null, 'the last snapshot stays available offline');
  assert.ok((detail.body.rewards?.rewards.length ?? 0) > 0);

  const refresh = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/refresh`, owner.cookie);
  assert.equal(refresh.status, 409);
  assert.equal(refresh.body.error, '账号不在线，先上线再刷新');
  const claim = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'reward',
    type: 1,
    id: 101,
  });
  assert.equal(claim.status, 409);
  assert.equal(claim.body.error, '账号不在线，先上线再领取');
});

test('a failed online asks for a QR re-login on the same device id, not a new account', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  const deviceId = h.store.gameAccount(accountId)?.deviceId;
  assert.ok(deviceId);
  await h.call('POST', `/api/game/accounts/${accountId}/offline`, owner.cookie);

  h.net.failAutoLogin = true;
  const failed = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/online`, owner.cookie);
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /上线失败/);
  assert.match(failed.body.error, /请重新扫码登录/);
  assert.equal(h.store.gameAccounts().length, 1);

  // 该账号重新登录会复用其设备 ID 并刷新 token
  const started = await h.call<QrResult>('POST', `/api/game/accounts/${accountId}/relogin`, owner.cookie);
  assert.equal(started.status, 200);
  const provider = h.qrs.at(-1);
  assert.ok(provider);
  assert.equal(provider.options.deviceId, deviceId);
  h.net.failAutoLogin = false;
  provider.finish('a');
  await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'qr' &&
        (event.data as QrState).id === started.body.qr.id &&
        (event.data as QrState).status === 'success',
    ),
  );
  assert.equal(h.store.gameAccounts().length, 1);
  assert.equal(h.store.gameAccount(accountId)?.deviceId, deviceId);
  assert.equal(
    (await h.call<{ account: GameAccount }>('POST', `/api/game/accounts/${accountId}/offline`, owner.cookie)).status,
    200,
  );
  const on = await h.call<{ account: GameAccount }>('POST', `/api/game/accounts/${accountId}/online`, owner.cookie);
  assert.equal(on.status, 200, 'the fresh token from re-login works for online');
});

test('re-login scanning a different SDK user adds a new row sharing the device id', async () => {
  const h = setup();
  const owner = await h.register('owner@qq.com');
  const first = await h.qrLogin(owner.cookie, 'a');
  const deviceId = h.store.gameAccount(first)?.deviceId;
  assert.ok(deviceId);

  const started = await h.call<QrResult>('POST', `/api/game/accounts/${first}/relogin`, owner.cookie);
  assert.equal(started.status, 200);
  assert.equal(started.body.qr.mode, 'relogin');
  assert.equal(started.body.qr.accountId, first);
  const provider = h.qrs.at(-1);
  assert.ok(provider);
  assert.equal(provider.options.deviceId, deviceId, "re-login uses the account's device id");
  provider.finish('b'); // 不同的 SDK 用户
  const success = await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'qr' &&
        (event.data as QrState).id === started.body.qr.id &&
        (event.data as QrState).status === 'success',
    ),
  );
  const newId = (success.data as QrState).accountId;
  assert.ok(newId !== undefined && newId !== first);
  assert.equal(h.store.gameAccounts().length, 2, 'the different account was added rather than replacing the first');
  assert.equal(h.store.gameAccount(first)?.xsdkUid, 'sdk-a');
  assert.equal(h.store.gameAccount(newId)?.xsdkUid, 'sdk-b');
  assert.equal(h.store.gameAccount(newId)?.deviceId, deviceId, 'the new row shares the same device id');
  assert.ok(
    h.events.some(
      (event) =>
        event.kind === 'relogin-added' &&
        (event.data as { accountId: number; newAccountId: number }).newAccountId === newId,
    ),
    'the old account detail page is told where to navigate',
  );
});

test('a heartbeat answered with state 16 takes the account offline', async () => {
  let next: (() => void) | undefined;
  const timers = {
    set(callback: () => void): unknown {
      next = callback;
      return 1;
    },
    clear(): void {
      next = undefined;
    },
    run(): void {
      const callback = next;
      next = undefined;
      callback?.();
    },
    get pending(): boolean {
      return next !== undefined;
    },
  };
  const h = setup({ heartbeatOptions: { timers } });
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  // 第一次心跳正常发出，之后服务器表示会话已失效
  timers.run();
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));
  assert.equal(
    (await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie)).body.account.online,
    true,
  );
  h.net.state.heartbeatExpired = true;
  timers.run();
  const offline = await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'account' &&
        (event.data as AccountEventData).action === 'offline' &&
        (event.data as AccountEventData).accountId === accountId &&
        (event.data as AccountEventData).reason === 'session-expired',
    ),
  );
  assert.equal((offline.data as AccountEventData).account?.online, false);
  assert.equal(
    (await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie)).body.account.online,
    false,
  );
  assert.equal(timers.pending, false, 'the heartbeat is stopped');
});

test('an online account with no console operations goes offline automatically', async () => {
  const h = setup({ idleOfflineMs: 60 });
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  assert.equal(h.store.gameAccounts().length, 1);
  assert.equal(
    (await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie)).body.account.online,
    true,
  );

  // 读取账号详情算作活动：计时器从最后一次操作开始
  const offline = await waitFor(
    () =>
      h.events.find(
        (event) =>
          event.kind === 'account' &&
          (event.data as AccountEventData).accountId === accountId &&
          (event.data as AccountEventData).action === 'offline',
      ),
    5000,
  );
  assert.equal((offline.data as AccountEventData).reason, 'idle');
  const detail = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  assert.equal(detail.body.account.online, false);
  assert.equal((await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/refresh`, owner.cookie)).status, 409);
});

test('a console user leaving takes only their own accounts offline, with a reconnect grace', async () => {
  const h = setup({ idleOfflineMs: 60 * 60 * 1000, presenceGraceMs: 60 }); // 此处不涉及空闲超时
  const owner = await h.register('owner@qq.com');
  const other = await h.register('other@qq.com');
  const ownedId = await h.qrLogin(owner.cookie, 'a');
  const otherId = await h.qrLogin(other.cookie, 'b');
  assert.equal(
    (await h.call<AccountDetail>('GET', `/api/game/accounts/${ownedId}`, owner.cookie)).body.account.online,
    true,
  );

  const stopOwner = h.bus.subscribe(() => undefined, 0, owner.user.id);
  const stopOther = h.bus.subscribe(() => undefined, 0, other.user.id);

  // SPA 页面切换的流在宽限期内关闭并重开：会话得以保留
  stopOwner();
  const backOwner = h.bus.subscribe(() => undefined, 0, owner.user.id);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(
    h.events.some(
      (event) =>
        event.kind === 'account' &&
        (event.data as AccountEventData).accountId === ownedId &&
        (event.data as AccountEventData).action === 'offline',
    ),
    false,
    'a reconnect within the grace cancels the disconnect',
  );

  // 另一个用户确实离开：只有其自己的账号下线，所有者保留其账号
  stopOther();
  const offline = await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'account' &&
        (event.data as AccountEventData).accountId === otherId &&
        (event.data as AccountEventData).action === 'offline',
    ),
  );
  assert.equal((offline.data as AccountEventData).reason, 'disconnected');
  assert.equal(
    (await h.call<AccountDetail>('GET', `/api/game/accounts/${ownedId}`, owner.cookie)).body.account.online,
    true,
    'another user connected does not matter, and the owner still has a stream',
  );

  backOwner(); // 所有者的最后一条流在超过宽限期后关闭：其账号下线
  const offlineOwner = await waitFor(() =>
    h.events.find(
      (event) =>
        event.kind === 'account' &&
        (event.data as AccountEventData).accountId === ownedId &&
        (event.data as AccountEventData).action === 'offline',
    ),
  );
  assert.equal((offlineOwner.data as AccountEventData).reason, 'disconnected');
});

test('the snapshot is kept in SQLite and removed with its account', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ltzj-web-snapshot-'));
  try {
    const store = new Store({ path: join(dir, 'web.sqlite3') });
    const user = store.createUser({ email: 'u@qq.com', name: 'u', passwordHash: 'h', role: 'admin', now: 1 });
    const account = store.createGameAccount({
      userId: user.id,
      openId: 'open',
      url: '',
      uid: '',
      sid: '',
      serverId: null,
      flowType: null,
      registered: null,
      loggedInAt: null,
      deviceId: 'd'.repeat(32),
      xsdkUid: 'sdk',
      xsdkToken: 'tok',
      name: 'n',
      loginName: 'l',
      wxOpenId: null,
      accountType: '4',
      newAccount: 0,
      now: 1,
    });
    assert.equal(store.snapshot(account.id), undefined);
    store.saveSnapshot({
      accountId: account.id,
      indexJson: '{"zhanli":1}',
      friendJson: '{"uid":"1"}',
      messagesJson: '[]',
      updatedAt: 2,
    });
    assert.equal(store.snapshot(account.id)?.indexJson, '{"zhanli":1}');
    store.saveSnapshotMessages(account.id, '[{"id":5}]', 3);
    assert.equal(store.snapshot(account.id)?.messagesJson, '[{"id":5}]');
    assert.equal(store.snapshot(account.id)?.updatedAt, 3);
    store.deleteGameAccount(account.id);
    assert.equal(store.snapshot(account.id), undefined, 'deleting the account cascades to its snapshot');
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('solo tower supply: consumes beacons, rejects other counts, and auto-exchanges 5 before the daily beacon', async () => {
  const h = setup();
  const state = h.net.state;
  const po = state.index.playerPo as Record<string, unknown>;
  po.stageState = '15-7';
  const items = state.index.items as Array<Record<string, unknown>>;
  items.push({ id: 777001, type: 14, sd_id: 131, quality: 500, level: 0, count: 105 });
  (state.index.actionAwards as Array<Record<string, unknown>>).push({ actionId: 7, status: 0, data: '' });
  state.panels.UpCmdSoloTowerInfo = { maxStageLevel: 30, drawnStageLevel: 30 };
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (state.heartbeats > 0 ? true : undefined));

  const detail = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  const tower = detail.body.rewards?.soloTower;
  assert.equal(tower?.loaded, true, 'the login pipeline captured DownCmdSoloTowerInfo');
  assert.equal(tower?.currentLevel, 30);
  assert.equal(tower?.sweepUnlocked, true);
  assert.equal(tower?.ticketCount, 105);
  assert.equal(tower?.ticketFull, true);
  assert.equal(tower?.dailyBeacon.judgment.verdict, 'limit');
  assert.match(tower?.dailyBeacon.judgment.reason ?? '', /请先兑换逐星补给/);
  assert.equal(tower?.supply.available, true);
  assert.equal(tower?.supply.maxTimes, 5);
  assert.ok(tower?.sweepRewardText.includes('金币'));

  // 手动兑换一次逐星补给：UpCmdSoloTowerSweep { num: 1 }
  const sweepCalls = () => h.net.requests.filter((request) => request.name === 'UpCmdSoloTowerSweep');
  const sweepsBefore = sweepCalls().length;
  const one = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'soloSupply',
    num: 1,
  });
  assert.equal(one.status, 200);
  assert.equal(sweepCalls().length, sweepsBefore + 1);
  assert.equal(sweepCalls().at(-1)?.body.num, 1);
  assert.equal(one.body.rewards?.soloTower.ticketCount, 104);

  // 客户端弹窗只有 1 次和 min(5, 持有数) 次：其他次数在发送前就拒绝
  const invalid = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'soloSupply',
    num: 2,
  });
  assert.equal(invalid.status, 409);
  assert.match(invalid.body.error, /只能兑换 1 次或 5 次/);
  assert.equal(sweepCalls().length, sweepsBefore + 1, 'no sweep went out for a count the popup cannot send');

  // 持有信标 104 > 上限 100：领取每日逐星信标前自动先兑换 5 次逐星补给，再发 UpCmdGainActionAward
  const requestStart = h.net.requests.length;
  const claimed = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'actionAward',
    actionId: 7,
  });
  assert.equal(claimed.status, 200);
  const sent = h.net.requests.slice(requestStart);
  const sweepIndex = sent.findIndex((request) => request.name === 'UpCmdSoloTowerSweep');
  const awardIndex = sent.findIndex((request) => request.name === 'UpCmdGainActionAward');
  assert.ok(sweepIndex >= 0 && awardIndex > sweepIndex, 'the auto sweep goes out before the daily claim');
  assert.equal(sent[sweepIndex]?.body.num, 5);
  assert.deepEqual(
    { actionId: sent[awardIndex]?.body.actionId, isNotShowReward: sent[awardIndex]?.body.isNotShowReward },
    { actionId: 7, isNotShowReward: false },
  );
  assert.equal(claimed.body.rewards?.soloTower.ticketCount, 99);
  assert.equal(claimed.body.rewards?.soloTower.dailyBeacon.status, 1);
  assert.equal(claimed.body.rewards?.soloTower.dailyBeacon.judgment.verdict, 'claimed');
  assert.equal(
    claimed.body.rewards?.actionAwards.some((item) => item.actionId === 7),
    false,
  );
});

test('solo tower supply: a full 100/100 beacon still auto-exchanges 5 supplies before the daily beacon', async () => {
  const h = setup();
  const state = h.net.state;
  (state.index.playerPo as Record<string, unknown>).stageState = '15-7';
  const items = state.index.items as Array<Record<string, unknown>>;
  items.push({ id: 777002, type: 14, sd_id: 131, quality: 500, level: 0, count: 100 });
  (state.index.actionAwards as Array<Record<string, unknown>>).push({ actionId: 7, status: 0, data: '' });
  state.panels.UpCmdSoloTowerInfo = { maxStageLevel: 30, drawnStageLevel: 30 };
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (state.heartbeats > 0 ? true : undefined));

  const before = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  const tower = before.body.rewards?.soloTower;
  assert.equal(tower?.ticketCount, 100);
  assert.equal(tower?.ticketFull, true);
  assert.equal(tower?.dailyBeacon.judgment.verdict, 'claimable', 'client allows the claim at exactly 100');

  const requestStart = h.net.requests.length;
  const claimed = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'actionAward',
    actionId: 7,
  });
  assert.equal(claimed.status, 200);
  const sent = h.net.requests.slice(requestStart);
  const sweepIndex = sent.findIndex((request) => request.name === 'UpCmdSoloTowerSweep');
  const awardIndex = sent.findIndex((request) => request.name === 'UpCmdGainActionAward');
  assert.ok(sweepIndex >= 0 && awardIndex > sweepIndex, 'full beacon is exchanged before the daily claim');
  assert.equal(sent[sweepIndex]?.body.num, 5);
  assert.equal(claimed.body.rewards?.soloTower.ticketCount, 95);
  assert.equal(claimed.body.rewards?.soloTower.dailyBeacon.status, 1);
});

test('friend energy: one-click collect and return uses UpCmdGiveAndGainAllFriendsEnergy with no fields', async () => {
  const h = setup();
  const state = h.net.state;
  const po = state.index.playerPo as Record<string, unknown>;
  const nums = String(po.nums_limit ?? '')
    .split(',')
    .map((part) => Number(part) || 0);
  while (nums.length <= 52) nums.push(0);
  nums[52] = 21;
  po.nums_limit = nums.join(',');
  state.panels.UpCmdRelationshipInfoFriends = {
    type: 1,
    playersInfo: [
      { baseInfo: { uid: 'f1' }, canRecvEnergy: true, canSendEnergy: false, isFocus: false },
      { baseInfo: { uid: 'f2' }, canRecvEnergy: true, canSendEnergy: true, isFocus: false },
      { baseInfo: { uid: 'f3' }, canRecvEnergy: false, canSendEnergy: true, isFocus: false },
    ],
  };
  state.panels.UpCmdRelationshipInfoApply = { type: 2, playersInfo: [] };
  const owner = await h.register('owner@qq.com');
  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (state.heartbeats > 0 ? true : undefined));

  const detail = await h.call<AccountDetail>('GET', `/api/game/accounts/${accountId}`, owner.cookie);
  const energy = detail.body.rewards?.friendEnergy;
  assert.equal(energy?.loaded, true, 'type 1 friends panel is kept separately from the type 2 apply panel');
  assert.equal(energy?.friendCount, 3);
  assert.equal(energy?.receiveCount, 21);
  assert.equal(energy?.receiveLimit, 30);
  assert.equal(energy?.canReceiveCount, 2);
  assert.equal(energy?.canSendCount, 2);
  assert.equal(energy?.receiveAvailable, true);
  assert.equal(energy?.sendAvailable, true);
  assert.equal(energy?.oneClick.available, true);

  const start = h.net.requests.length;
  const claimed = await h.call<AccountDetail>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'friendEnergy',
  });
  assert.equal(claimed.status, 200);
  const sent = h.net.requests.slice(start).filter((request) => request.name === 'UpCmdGiveAndGainAllFriendsEnergy');
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.body.uids, undefined, 'the client one-click request has no uids field');
  assert.equal(sent[0]?.body.type, undefined, 'the client one-click request has no type field');
  assert.equal(claimed.body.rewards?.friendEnergy.receiveCount, 23);
  assert.equal(claimed.body.rewards?.friendEnergy.canReceiveCount, 0);
  assert.equal(claimed.body.rewards?.friendEnergy.canSendCount, 0);
  assert.equal(claimed.body.rewards?.friendEnergy.oneClick.available, false);
  assert.equal(claimed.body.player?.energy, 124, 'two received friend energies add 2 each');

  const again = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/claim`, owner.cookie, {
    kind: 'friendEnergy',
  });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /不能收赠/);
  assert.equal(
    h.net.requests.filter((request) => request.name === 'UpCmdGiveAndGainAllFriendsEnergy').length,
    1,
    'no request is sent when nothing can be received or sent',
  );
});

test('account equipment: view plus upgrade, advance, sell, split, mix and convert follow client rules', async () => {
  const h = setup();
  const owner = await h.register('equipment@qq.com');
  const extra = GAME_TABLES.equipment.extras.find((row) => row.exp >= 2 && row.max === row.min);
  assert.ok(extra);
  const advance = GAME_TABLES.equipment.advance.find((row) => row.evolution === 1 && row.quality === 200);
  assert.ok(advance);
  const splitRow = GAME_TABLES.equipment.splits.find(
    (row) => row.sortId === 0 && row.itemId === 0 && row.starId === 401,
  );
  assert.ok(splitRow);
  const convertExp = GAME_TABLES.equipment.convertExp.find((row) => row.tabType === 0 && row.cost[0]?.[1] === 13);
  assert.ok(convertExp);
  const convertCost = convertExp.cost[0]!;
  const exchange = GAME_TABLES.equipment.convert[0];
  assert.ok(exchange);
  const exchangeCondition = exchange.condition[0]!;
  const index = h.net.state.index;
  index.playerPo = {
    ...(index.playerPo as Record<string, unknown>),
    m1: 100_000,
    m2: 1_000,
    pack_used: 10,
    pack_capability: 500,
  };
  index.itemConvertLimit = 40;
  index.itemConvertDelLimit = 150;
  index.equips = [
    { id: 1001, type: 0, sd_id: 0, quality: 200, level: 0, exp: 0, state: 1 },
    { id: 1010, type: 0, sd_id: 0, quality: 200, level: advance.needsLevel, exp: 0, state: 0 },
    { id: 1003, type: 0, sd_id: 0, quality: 401, level: splitRow.minLevel, exp: 0, state: 0 },
    { id: 1004, type: 0, sd_id: 0, quality: 401, level: splitRow.minLevel, exp: 0, state: 0 },
    { id: 1101, type: 1, sd_id: 0, quality: 200, level: 0, exp: 0, state: 0 },
    { id: 1102, type: 2, sd_id: 0, quality: 200, level: 0, exp: 0, state: 0 },
    { id: 1103, type: 3, sd_id: 0, quality: 200, level: 0, exp: 0, state: 0 },
    { id: 1104, type: 0, sd_id: 1, quality: 200, level: 0, exp: 0, state: 0 },
  ];
  const items: Array<Record<string, unknown>> = [
    ...Array.from({ length: 40 }, (_, i) => ({
      id: 2001 + i,
      type: 6,
      sd_id: extra.id,
      quality: extra.star,
      level: extra.min,
      count: 1,
    })),
    ...advance.specialConsume.map(([type, id, num, level, star], i) => ({
      id: 3001 + i,
      type,
      sd_id: id,
      quality: star,
      level,
      count: num + 2,
    })),
    ...Array.from({ length: convertCost[2] * 2 }, (_, i) => ({
      id: 4001 + i,
      type: convertCost[0],
      sd_id: convertCost[1],
      quality: convertCost[4],
      level: convertCost[3],
      count: 1,
    })),
    {
      id: 4101,
      type: exchangeCondition[0],
      sd_id: exchangeCondition[1],
      quality: exchangeCondition[4],
      level: exchangeCondition[3],
      count: 3,
    },
  ];
  index.items = items;

  const accountId = await h.qrLogin(owner.cookie, 'a');
  await waitFor(() => (h.net.state.heartbeats > 0 ? true : undefined));

  const view = await h.call<AccountEquipment>('GET', `/api/game/accounts/${accountId}/equipment`, owner.cookie);
  assert.equal(view.status, 200);
  const equipped = view.body.equips.find((equip) => equip.id === 1001);
  assert.equal(equipped?.name, '突击零式');
  assert.equal(equipped?.equipped, true);
  assert.equal(equipped?.maxLevel, 24);
  assert.equal(equipped?.upgrade.available, true);
  assert.equal(view.body.slots.length, 4);
  assert.equal(view.body.slots[0]?.equip?.id, 1001);
  assert.ok((equipped?.icon ?? '') !== '');
  const advanceTarget = view.body.equips.find((equip) => equip.id === 1010);
  assert.equal(advanceTarget?.advance.available, true);
  const stacked = view.body.materials.find((item) => item.itemId === extra.id);
  assert.ok(stacked !== undefined, '同属性同价值的材料堆叠展示');
  assert.ok(stacked.count >= 40);
  assert.ok((view.body.mix.find((recipe) => recipe.mixType === 1)?.eligible ?? 0) >= 5);
  assert.equal(view.body.convertExp.exp.find((recipe) => recipe.id === convertExp.id)?.conversions, 2);
  assert.equal(view.body.convertExchange.find((row) => row.id === exchange.id)?.maxCount, 3);

  // 不能出售已装备的装备，且不会发送请求
  const beforeRefused = h.net.requests.length;
  const refused = await h.call<ApiError>('POST', `/api/game/accounts/${accountId}/equipment/action`, owner.cookie, {
    kind: 'sell',
    itemIds: [1001],
  });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /已装备/);
  assert.equal(h.net.requests.length, beforeRefused);

  // 强化：自动选材，每批最多 5 个材料，并重读 UpCmdIndex
  const beforeUpgrade = h.net.requests.length;
  const upgraded = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'upgrade', targetId: 1001 },
  );
  assert.equal(upgraded.status, 200);
  assert.equal(upgraded.body.ok, true);
  assert.ok((upgraded.body.steps ?? 0) >= 1);
  const upgradeRequests = h.net.requests.slice(beforeUpgrade).filter((request) => request.name === 'UpCmdUpgrade');
  assert.ok(upgradeRequests.length >= 1);
  for (const request of upgradeRequests) {
    assert.equal(request.body.id, 1001);
    const ids = request.body.ids as Array<Record<string, number>>;
    assert.ok(ids.length >= 1 && ids.length <= 5);
    for (const ref of ids) assert.equal(ref.num, 1);
  }
  assert.ok(
    h.net.requests.slice(beforeUpgrade).some((request) => request.name === 'UpCmdIndex'),
    '强化后重读索引',
  );

  // 一键强化：先强化，满级后可进阶时继续进阶（这里 1010 已满级，直接进阶）
  const beforeAuto = h.net.requests.length;
  const auto = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'autoUpgrade', targetId: 1010 },
  );
  assert.equal(auto.status, 200);
  assert.equal(auto.body.ok, true);
  assert.ok((auto.body.steps ?? 0) >= 1);
  const autoCalls = h.net.requests.slice(beforeAuto).map((request) => request.name);
  assert.ok(autoCalls.includes('UpCmdAdvance'));
  const advanceRequest = h.net.requests.slice(beforeAuto).find((request) => request.name === 'UpCmdAdvance');
  assert.ok(advanceRequest);
  assert.equal(advanceRequest.body.id, 1010);
  assert.equal(advanceRequest.body.index, 1);
  assert.ok(Array.isArray(advanceRequest.body.ids) && advanceRequest.body.ids.length > 0);

  // 单个进阶
  const beforeAdvance = h.net.requests.length;
  const advanceOnly = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'advance', targetId: 1010 },
  );
  assert.equal(advanceOnly.status, 200);
  assert.equal(advanceOnly.body.ok, true);
  assert.ok(h.net.requests.slice(beforeAdvance).some((request) => request.name === 'UpCmdAdvance'));

  // 出售消耗品
  const beforeSell = h.net.requests.length;
  const sold = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'sell', itemIds: [2001] },
  );
  assert.equal(sold.status, 200);
  assert.equal(sold.body.ok, true);
  const sellRequest = h.net.requests.slice(beforeSell).find((request) => request.name === 'UpCmdSell');
  assert.ok(sellRequest);
  const sellIds = sellRequest.body.ids as Array<Record<string, number>>;
  assert.deepEqual(sellIds, [{ id: 2001, type: 6, sd_id: extra.id, quality: extra.star, level: extra.min, num: 1 }]);

  // 单件分解与批量分解
  const beforeSplit = h.net.requests.length;
  const split = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'split', targetId: 1003 },
  );
  assert.equal(split.body.ok, true);
  const splitRequest = h.net.requests.slice(beforeSplit).find((request) => request.name === 'UpCmdSplit');
  assert.deepEqual(splitRequest?.body, { ...splitRequest?.body, id: 1003 });
  const beforeBatch = h.net.requests.length;
  const batch = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'batchSplit', itemIds: [1003, 1004] },
  );
  assert.equal(batch.body.ok, true);
  const batchRequest = h.net.requests.slice(beforeBatch).find((request) => request.name === 'UpCmdBatchSplit');
  assert.deepEqual(batchRequest?.body.ids, [1003, 1004]);

  // 合成
  const beforeMix = h.net.requests.length;
  const mix = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'mix', mixType: 1 },
  );
  assert.equal(mix.body.ok, true);
  const mixRequest = h.net.requests.slice(beforeMix).find((request) => request.name === 'UpCmdMix');
  assert.equal(mixRequest?.body.id, 1);
  const mixIds = mixRequest?.body.ids as Array<Record<string, number>>;
  assert.equal(mixIds.length, 5);

  // 道具转换 / 经验合并（按配方 tabType 发送 type，并带 items[{ id, ids }]）
  const beforeConvert = h.net.requests.length;
  const converted = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'convertExp', recipeId: convertExp.id },
  );
  assert.equal(converted.body.ok, true);
  const convertRequest = h.net.requests.slice(beforeConvert).find((request) => request.name === 'UpCmdItemConvert');
  assert.ok(convertRequest);
  assert.equal(convertRequest.body.type, convertExp.tabType);
  const groups = convertRequest.body.items as Array<{ id: number; ids: Array<Record<string, number>> }>;
  assert.equal(groups[0]?.id, convertExp.id);
  assert.equal(groups[0]?.ids.length, convertCost[2] * 2);

  // 构造交换（type = 2）
  const beforeExchange = h.net.requests.length;
  const exchanged = await h.call<EquipmentActionOutcome>(
    'POST',
    `/api/game/accounts/${accountId}/equipment/action`,
    owner.cookie,
    { kind: 'convertExchange', convertId: exchange.id },
  );
  assert.equal(exchanged.body.ok, true);
  const exchangeRequest = h.net.requests.slice(beforeExchange).find((request) => request.name === 'UpCmdItemConvert');
  assert.ok(exchangeRequest);
  assert.equal(exchangeRequest.body.type, 2);
  const exchangeGroups = exchangeRequest.body.items as Array<{ id: number; ids: Array<Record<string, number>> }>;
  assert.equal(exchangeGroups[0]?.id, exchange.id);
  assert.equal(exchangeGroups[0]?.ids[0]?.num, 3);
});

test('reward summary parses head.gain and reward text into named items with icons', () => {
  assert.deepEqual(
    parseGainText('M1x100,M2x20,ENERGYx5#ignored').map((item) => [item.name, item.count]),
    [
      ['金币', 100],
      ['钻石', 20],
      ['体力', 5],
    ],
  );
  assert.equal(parseGainText('M1x100,M2x20').find((item) => item.name === '钻石')?.icon, 'i-gem');
  assert.deepEqual(
    parseRewardText('钻石×30 · 强化魔方×2 · 自选奖励 #1').map((item) => [item.name, item.count]),
    [
      ['钻石', 30],
      ['强化魔方', 2],
    ],
  );
});
