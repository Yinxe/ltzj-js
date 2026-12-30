// 客户端与服务端约定好的内容：带规则的请求体，以及 JSON 应答的形状。客户端只导入类型（`import type`），
// 因此 zod 留在服务端。

import type { Expiry, Reward } from '@ltzj/cdkey';
import type {
  AccountEquipment,
  AccountGuild,
  AccountSweep,
  AccountFriendEnergy,
  AccountSigns,
  AccountSoloTower,
  ActivityRewardData,
  BattlePassView,
  ClaimJudgement,
  ClaimVerdict,
  DailyGroup,
  PassCellView,
  PassLevelView,
} from '@ltzj/features';
import { z } from 'zod';

/** `POST /api/echo` */
export const echoInput = z.object({ message: z.string().trim().min(1).max(200) });
export type EchoInput = z.infer<typeof echoInput>;

// ── 账号 ─────────────────────────────────────────────────────────────────────

/** 注册只接受 QQ 邮箱：必须是 `@qq.com` 域名本身，不接受子域名。 */
export const qqEmail = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => /^[^@\s]+@qq\.com$/.test(value), { error: '仅支持 @qq.com 邮箱' });

/** `POST /api/auth/request-code` */
export const requestCodeInput = z.object({ email: qqEmail });
export type RequestCodeInput = z.infer<typeof requestCodeInput>;

/** `POST /api/auth/register`：验证码来自 `POST /api/auth/request-code`。 */
export const registerInput = z.object({
  email: qqEmail,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, { error: '验证码是 6 位数字' }),
  password: z.string().min(8, { error: '密码至少 8 位' }).max(72),
  name: z.string().trim().min(1).max(30).optional(),
});
export type RegisterInput = z.infer<typeof registerInput>;

/** `POST /api/auth/login`。此处不限制邮箱格式；未知邮箱只会返回 401。 */
export const loginInput = z.object({
  email: z.string().trim().toLowerCase().min(3).max(320),
  password: z.string().min(1).max(72),
});
export type LoginInput = z.infer<typeof loginInput>;

export type UserRole = 'admin' | 'user';

/** 一个控制台账号。密码哈希永远不会离开服务端。 */
export interface User {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  /** Unix 毫秒时间戳。 */
  createdAt: number;
}

/** `POST /api/auth/request-code`. */
export interface RequestCodeResult {
  ok: true;
  /** 验证码的有效秒数。 */
  ttlSeconds: number;
  /** 多少秒后可以再次请求验证码。 */
  resendAfter: number;
  /**
   * 仅在未配置 SMTP（开发环境）时出现：直接返回验证码本身，使本地运行无需邮箱也能走通。
   * 生产环境请配置 `LTZJ_WEB_SMTP_*`，该字段就不会出现。
   */
  devCode?: string;
}

/** `POST /api/auth/register` 和 `POST /api/auth/login`；同时会设置会话 Cookie。 */
export interface AuthResult {
  ok: true;
  user: User;
}

/** `GET /api/auth/me`：没有会话时返回 401；有会话时返回此结构。 */
export interface MeResult {
  user: User;
}

/** `GET /api/admin/users`，仅管理员可调用。 */
export interface UsersResult {
  users: User[];
}

/** `GET /api/health` */
export interface Health {
  ok: true;
  /** 进程启动时间，Unix 毫秒时间戳。 */
  startedAt: number;
  uptimeSeconds: number;
  pid: number;
  node: string;
}

/** `GET /api/events` 或 `GET /api/game/events` 的一条事件：SSE 的 `event` 为 `kind`，SSE 的 `id` 为 `id`。 */
export interface ServerEvent<T = unknown> {
  id: number;
  kind: string;
  /** Unix 毫秒时间戳。 */
  at: number;
  data: T;
  /** 属于某个控制台用户的事件（qr / account / game-log / relogin-added）会设置；全局事件没有此字段。 */
  ownerId?: number;
}

/** `kind: "request"`：一次已得到应答的 API 调用。 */
export interface RequestEventData {
  method: string;
  path: string;
  status: number;
  durationMs: number;
}

/** `kind: "echo"` */
export interface EchoEventData {
  message: string;
}

/** 每个错误应答的响应体。 */
export interface ApiError {
  error: string;
  /** 未通过校验的请求体所对应的 zod 问题列表。 */
  issues?: unknown[];
}

// ── 游戏 ─────────────────────────────────────────────────────────────────────

export type QrStatus = 'starting' | 'qrcode' | 'scanned' | 'success' | 'error' | 'cancelled';

/** 一次微信扫码登录尝试：`POST /api/game/qr` 或 `.../relogin`、`GET /api/game/qr/:id`、SSE `kind: "qr"`。 */
export interface QrState {
  id: string;
  status: QrStatus;
  /** `add` 绑定新游戏账号；`relogin` 刷新已有账号且不改变其设备 id。 */
  mode: 'add' | 'relogin';
  /** 登录成功后的账号。 */
  accountId?: number;
  /** 从 `qrcode` 阶段起，作为 `<img src>` data URL 的二维码。 */
  dataUrl?: string;
  /** 二维码编码的内容（若能读出）。 */
  url?: string;
  appName?: string;
  /** 失败原因。 */
  error?: string;
  createdAt: number;
  updatedAt: number;
}

/** `POST /api/game/qr`、`POST /api/game/accounts/:id/relogin` 和 `GET /api/game/qr/:id`。 */
export interface QrResult {
  qr: QrState;
}

/** API 展示的已绑定游戏账号：不含 `sid` 和 `openId`。 */
export interface GameAccount {
  id: number;
  ownerId: number;
  ownerName: string;
  ownerEmail: string;
  /** 上一次快照中的游戏内昵称（优先取 `DownCmdFriendList` 自己的条目，否则取 `playerPo.nick`）；没有快照时为 ""。 */
  nickname: string;
  /** 扫码登录 `loginResult` 中的 UG SDK 身份：`name` 是 `UpCmdAppLogin` 作为 `loginId` 发送的值——它是 id，不是显示昵称。 */
  name: string;
  loginName: string;
  xsdkUid: string;
  /** 此账号自己的 `ug_device_id`（32 位十六进制）：每个游戏账号一个，永不共享，重新登录后保持不变。 */
  deviceId: string;
  /** `DownCmdLogin.uid`；首次登录前为 ""。 */
  gameUid: string;
  serverId?: number;
  online: boolean;
  /** 在线时为 Unix 毫秒时间戳。 */
  onlineSince?: number;
  createdAt: number;
  updatedAt: number;
  /** 最近一次 `DownCmdLogin` 的 Unix 毫秒时间戳。 */
  lastLoginAt?: number;
}

/** `GET /api/game/accounts`. */
export interface GameAccountsResult {
  accounts: GameAccount[];
}

/** 捕获到的一条游戏协议帧，在 SSE 流中表现为 `kind: "game-log"`，也用于 `GET .../logs`。 */
export interface GameLogEntry {
  /** 本服务进程内单调递增的 id。 */
  id: number;
  accountId: number;
  /** Unix 毫秒时间戳。 */
  at: number;
  kind: 'request' | 'response' | 'error';
  channel: 'login' | 'front';
  cmd: string;
  cmdId: number;
  seq: number;
  /** 应答的 `DownCmd` 名称与 id（仅 response 有）。 */
  down?: string;
  downId?: number;
  /** 应答是否为 `success: true` 且 `state: 0`。 */
  success?: boolean;
  /** 应答的 `head.state`。 */
  state?: number;
  /** 应答的 `msg`、`ok`，或传输/协议失败描述。 */
  message?: string;
  durationMs?: number;
  /** 传输层返回时的 HTTP 状态码。 */
  httpStatus?: number;
  /** 脱敏后的 JSON 体（请求体或应答体），过长时截断。 */
  body?: string;
}

/** `GET /api/game/accounts/:id/logs`. */
export interface GameLogsResult {
  entries: GameLogEntry[];
}

/** SSE 流中的 `kind: "relogin-added"`：重新登录扫到了另一个 SDK 用户，新增了一行并共用设备 id。 */
export interface ReloginAddedData {
  accountId: number;
  newAccountId: number;
}

/** SSE 流中的 `kind: "account"`，也是游戏服务广播的内容。 */
export interface AccountEventData {
  /** `updated`：已保存的玩家快照发生变化（心跳带来了新邮件）。 */
  action: 'online' | 'offline' | 'removed' | 'updated';
  accountId: number;
  account?: GameAccount;
  /** 例如心跳放弃时的 `timeout`。 */
  reason?: string;
}

/** CDN 列表中的一条公告。 */
export interface GameNotice {
  title: string;
  content: string;
  channel: number;
  device: number;
  startDate?: string;
  endDate?: string;
  type: number;
  tab: number;
  version: number;
  remark?: string | null;
}

/** `GET /api/game/notices`；无需登录。 */
export interface GameNotices {
  notices: GameNotice[];
  /** 在按渠道/时间筛选前，CDN 返回的总条数。 */
  total: number;
  url: string;
  fetchedAt: number;
  source: 'cdn' | 'fallback';
}

/** `GET /api/game/version`：来自打包的目录数据，不访问网络。 */
export interface GameVersion {
  clientVersion: string;
  buildVersion: number;
  /** `head.headVersion`（`NetConstant.CLIENT_REQUEST_HEAD_VERSION`）。 */
  protocolVersion: number;
  /** 读取目录数据所用游戏包的哈希，例如 `0af104ac`。 */
  bundleHash: string;
  httpCommands: number;
  wsCommands: number;
  /** 发布区 id。 */
  zone: number;
  /** 来自 `cfg_zone_data` 的发布区（正式服）服务器地址。 */
  zoneUrl: string;
  /** 兼容模式：发布区的备用地址；没有时为 ""。 */
  zoneUrl2: string;
  cdnUrl: string;
}

/** `GET /api/game/version/check`：本地目录版本与线上热更 `top-version.json` 的对比。 */
export interface GameVersionCheck {
  /** 本地目录的版本 hash，例如 `0af104ac`。 */
  currentHash: string;
  /** 本地目录的客户端版本，例如 `1.33.1`。 */
  currentVersion: string;
  /** 本地目录的 `Common.buildVersion`。 */
  currentBuild: number;
  /** 线上最新热更版本的 hash。 */
  latestHash: string;
  /** 线上最新版本的发布时间（Unix 秒）。 */
  latestTimestamp: number;
  /** 线上 hash 与本地不同：说明线上已经发布了新版本。 */
  updateAvailable: boolean;
  /** `forceHotUpdate`：不早于这个时间的客户端必须热更。 */
  forceHotUpdateHash: string;
  forceHotUpdateTimestamp: number;
  /** `forceUpgrade`：早于这个时间的客户端必须重新安装 APK。 */
  forceUpgradeHash: string;
  forceUpgradeTimestamp: number;
  /** 新 APK 的下载地址（`packageUrl`）。 */
  packageUrl: string;
  /** 本次检测请求的 CDN 地址。 */
  url: string;
  /** 检测时间（Unix 毫秒）。 */
  checkedAt: number;
}

/** 运行时热更的阶段。 */
export type HotUpdatePhase = 'disabled' | 'idle' | 'checking' | 'updating' | 'updated' | 'failed';

/** `GET /api/game/hot-update` 与 `POST /api/game/hot-update/apply`：服务端热更状态。 */
export interface HotUpdateStatus {
  /** 是否开启自动热更（定时检测并应用）。 */
  auto: boolean;
  phase: HotUpdatePhase;
  /** 最近一次版本检测的本地版本。 */
  currentHash: string;
  currentVersion: string;
  /** 最近一次版本检测的线上版本。 */
  latestHash?: string;
  updateAvailable?: boolean;
  /** 当前运行时生效的热更版本（有运行时产物时）。 */
  appliedHash?: string;
  appliedVersion?: string;
  appliedBuild?: number;
  appliedAt?: number;
  checkedAt?: number;
  /** 最近一次失败原因。 */
  error?: string;
  message?: string;
}

// ── 账号详情 ─────────────────────────────────────────────────────────────────

/** `POST /api/game/accounts/:id/claim`：要领取的内容；字段与客户端的请求一一对应。 */
export const claimInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reward'), type: z.number().int(), id: z.number().int() }),
  z.object({ kind: z.literal('actionAward'), actionId: z.number().int() }),
  z.object({ kind: z.literal('mail'), id: z.number().int() }),
  /** `AccountRewards.daily` 中的一项，按其 `key` 定位。 */
  z.object({ kind: z.literal('daily'), key: z.string().min(1).max(64) }),
  /** `AccountRewards.activity` 的一个阶段，按其 `index` 定位。 */
  z.object({ kind: z.literal('activityStage'), index: z.number().int().min(0).max(64) }),
  /** `AccountRewards.passes` 的一项通行证奖励/快捷领取，按其 `key` 定位。 */
  z.object({ kind: z.literal('pass'), key: z.string().min(1).max(128) }),
  /** 新手签到：一次领取当前可领的全部天数（`UpCmdGainNewbieBonus`）。 */
  z.object({ kind: z.literal('newbieSign') }),
  /** 每日累计签到：一次领取当前可领的全部天数（`UpCmdGainDailyBonus`）。 */
  z.object({ kind: z.literal('dailySign') }),
  /** 累计天数宝箱：按本地累计天数领取某一个宝箱（`UpCmdGainTotalDailyBonus`）。 */
  z.object({ kind: z.literal('totalDailySign'), day: z.number().int().min(0).max(1_000_000) }),
  /** 逐星补给：消耗 `num` 个逐星信标兑换一次/多次补给（`UpCmdSoloTowerSweep { num }`）。 */
  z.object({ kind: z.literal('soloSupply'), num: z.number().int().min(1).max(5) }),
  /** 一键领取并回赠好友体力（`UpCmdGiveAndGainAllFriendsEnergy`，不带字段）。 */
  z.object({ kind: z.literal('friendEnergy') }),
]);
export type ClaimInput = z.infer<typeof claimInput>;

/** 客户端从 `DownCmdIndex` 读出的玩家数据，已展平。 */
export interface PlayerSummary {
  nickname: string;
  headUrl: string;
  power: number;
  coin: number;
  diamond: number;
  energy: number;
  pvpCoin: number;
  coupon: number;
  skinFragment: number;
  personalFragment: number;
  privilegeAllLife: number;
  vipLevel: number;
  vipRecharge: number;
  /** `playerPo.stageState`，例如 `12-3`。 */
  stage: string;
  packUsed: number;
  packCapacity: number;
  guideStep: number;
  pilots: number;
  equips: number;
  items: number;
  friends: number;
  endlessWeekScore: number;
  /** `gainedAidReward` / `aidRewardLimit`：今日已获得的协助金币及其上限。 */
  aidGold: { gained: number; limit: number };
  /** `elM1` / `elM1Limit`：今日已获得的无限金币及其上限。 */
  endlessCoin: { gained: number; limit: number };
}

export type {
  ActivityRewardData,
  BattlePassView,
  ClaimJudgement,
  ClaimVerdict,
  DailyGroup,
  PassCellView,
  PassLevelView,
};
export type {
  AccountSigns,
  SignChestView,
  SignDayView,
  SignGroupView,
  SignTotalView,
} from '@ltzj/features';
export type { AccountSoloTower, AccountSoloTowerSupply } from '@ltzj/features';
export type { AccountFriendEnergy } from '@ltzj/features';
export type {
  AccountGuild,
  AccountGuildBoss,
  AccountGuildBossDailyReward,
  AccountGuildBossStageReward,
  AccountGuildBossSweep,
  AccountGuildContributeOption,
  AccountGuildInfo,
  GuildActionCheck,
} from '@ltzj/features';
export type {
  AccountEquipment,
  AdvanceStepPlan,
  BatchSplitPlan,
  ConvertExchangePlan,
  ConvertExchangeView,
  ConvertExpPlan,
  ConvertExpRecipeView,
  EquipActionCheck,
  EquipAdvanceView,
  EquipItemInput,
  EquipMaterialView,
  EquipSlotView,
  EquipSplitItemView,
  EquipSplitView,
  EquipUpgradeView,
  EquipView,
  MixPlan,
  MixRecipeView,
  PlanResult,
  SellPlan,
  SellableItemView,
  SplitPlan,
  UpgradeStepPlan,
} from '@ltzj/features';
export type {
  AccountSweep,
  BossSweepStageView,
  BossSweepView,
  PeriodSweepStageView,
  PeriodSweepView,
  SweepActionCheck,
  SweepMode,
  SweepModeView,
  SweepStageView,
} from '@ltzj/features';

/**
 * 一项每日免费物品——商城的免费商品或礼包、商店基金、寻宝免费抽、转盘免费
 * 抽、星辉兑换免费物品、星际探索加成、十年集结奖励——以及客户端的
 * 自有面板是否会发送其领取请求。
 */
export interface DailyItem {
  /** 领取时使用的值（`kind: 'daily'`）：`storeFree:3`、`fund`、`wheel` 等。 */
  key: string;
  group: DailyGroup;
  /** 该组在游戏中的名称：商城、商店基金、寻宝等。 */
  groupName: string;
  name: string;
  /** 奖励内容与频率的简述。 */
  detail: string;
  progress?: number;
  max?: number;
  /** 服务端时间（毫秒），到此时再次免费；页面据此倒计时。 */
  availableAt?: number;
  /** 客户端只有在看完激励视频广告后才会发送此领取：页面会显示「广告」标记。 */
  ad?: boolean;
  /** 需要花费货币的购买条目：页面按「购买」而不是「领取」展示。 */
  cost?: { currency: 'coin' | 'diamond'; amount: number };
  judgment: ClaimJudgement;
}

/**
 * 奖励中心中正在进行的一项（`rewardStatePo.doing`），
 * 附带配置表的说明，以及真实客户端是否会领取。
 */
export interface RewardCenterItem {
  /** `RewardType`：1 任务，2 成就，3 活动——即 `UpCmdGainReward` 接收的值。 */
  type: number;
  category: 'daily' | 'task' | 'achievement' | 'activity';
  categoryName: string;
  id: number;
  /** 配置行的名称；表中没有该行时为 `奖励 #id`。 */
  name: string;
  desc?: string;
  /** `rewardList[].collect`（列表中有对应条目时）以及配置行的 `maxNum`。 */
  progress?: number;
  max?: number;
  judgment: ClaimJudgement;
}

/** 一项未领取的行动奖励（`actionAwards[].status === 0`）。 */
export interface ActionAwardItem {
  actionId: number;
  name: string;
  status: number;
  judgment: ClaimJudgement;
}

/** 心跳 `sysMsgs` 中一封未领取的系统邮件（`state === 1`）。 */
export interface SystemMail {
  id: number;
  title: string;
  msg: string;
  type: number;
  /** 0 已领取 (`HasGain`), 1 未领取 (`HasNotGain`). */
  state: number;
  reward: string;
  /** 邮件过期时的 `endDt`。 */
  endTime?: number;
  judgment: ClaimJudgement;
}

/**
 * 奖励中心、行动奖励、邮件和每日物品中为账号保留的可领取内容。
 * 只领取 `judgment.verdict` 为 `claimable` 的项；其他项会说明不能领取的原因。
 */
export interface AccountRewards {
  rewards: RewardCenterItem[];
  actionAwards: ActionAwardItem[];
  mails: SystemMail[];
  daily: DailyItem[];
  /** 活跃度：每日任务进度与活动阶段奖励。 */
  activity: ActivityRewardData;
  /** 战令 / 基金通行证、其等级与任务奖励。 */
  passes: BattlePassView[];
  /** 签到奖励：新手签到、每日累计签到与累计天数宝箱。 */
  signs: AccountSigns;
  /** 逐星长阶：每日逐星信标与消耗信标兑换逐星补给。 */
  soloTower: AccountSoloTower;
  /** 好友体力：一键领取并回赠与今日次数。 */
  friendEnergy: AccountFriendEnergy;
}

/** 快速领取偏好（按账号保存）：开关打开时耗尽该项今日可用次数，关闭时跳过。 */
export const quickClaimPreferences = z.object({
  /** 购买体力（消耗钻石）：打开后耗尽今日可购买次数。 */
  energyBuy: z.boolean(),
  /** 战队 BOSS 扫荡（消耗扫荡卡）：打开后耗尽今日可扫荡次数。 */
  guildSweep: z.boolean(),
  /** 金币捐献：打开后耗尽今日剩余捐献次数。 */
  guildCoinContribute: z.boolean(),
  /** 钻石捐献：打开后耗尽今日剩余捐献次数。 */
  guildDiamondContribute: z.boolean(),
});
export type QuickClaimPreferences = z.infer<typeof quickClaimPreferences>;
export const DEFAULT_QUICK_CLAIM_PREFERENCES: QuickClaimPreferences = {
  energyBuy: false,
  guildSweep: false,
  guildCoinContribute: false,
  guildDiamondContribute: false,
};

/** `GET /api/game/accounts/:id`, `POST .../refresh`, `POST .../claim`. */
export interface AccountDetail {
  account: GameAccount;
  /** 首次快照（从未上线）之前为 `null`。 */
  player: PlayerSummary | null;
  rewards: AccountRewards | null;
  /** 已保存快照的 Unix 毫秒时间戳。 */
  snapshotAt?: number;
  /** 判定时使用的游戏服务器时间（Unix 毫秒）：在线时用服务器自己的时钟，否则用本机时钟。 */
  serverNow: number;
  /** 该账号的快速领取偏好。 */
  quickClaimPrefs?: QuickClaimPreferences;
}

/** 领取回显里的单个物品及其数量。 */
export interface RewardSummaryItem {
  /** 配置表里的物品名称。 */
  name: string;
  /** 数量。 */
  count: number;
  /** 配置表里的图标标识；前端找不到图片文件时用文字回退。 */
  icon?: string;
}

/** 一次领取 / 执行获得的物品汇总。 */
export interface ClaimSummary {
  items: RewardSummaryItem[];
  /** 没有可枚举物品时的文字说明（例如随机奖励或好友体力）。 */
  note?: string;
}

/** `POST /api/game/accounts/:id/claim`：保留 AccountDetail 字段，并附带领取回显。 */
export interface ClaimResult extends AccountDetail {
  /** 本次领取获得的物品汇总。 */
  claimSummary?: ClaimSummary;
}

/** 快速领取结果中的分类：奖励信息、商店每日项与战队功能。 */
export type QuickClaimGroup =
  'activity' | 'pass' | 'sign' | 'friend' | 'tower' | 'reward' | 'mail' | 'daily' | 'shop' | 'guild' | 'cdkey';

/** 快速领取服务端批处理中的单个条目结果。 */
export interface QuickClaimItemResult {
  /** 与单个领取 key 一致（例如 `reward:1:52`、`daily:storeFree:1`、`guild:sweep`）。 */
  key: string;
  /** 中文名称，用于结果提示。 */
  label: string;
  group: QuickClaimGroup;
  ok: boolean;
  /** 失败原因（`ok` 为 false 时）。 */
  message?: string;
  /** 该条目成功执行的次数（限次可多次领取的每日项 / 战队扫荡可能大于 1）。 */
  times?: number;
  /** 该条目获得的物品汇总。 */
  rewards?: ClaimSummary;
}

/** 快速领取实时任务状态。 */
export type QuickClaimTaskStatus = 'pending' | 'running' | 'ok' | 'failed';

/** 快速领取实时任务列表中的一项。 */
export interface QuickClaimTaskState {
  key: string;
  label: string;
  group: QuickClaimGroup;
  status: QuickClaimTaskStatus;
  message?: string;
  times?: number;
  rewards?: ClaimSummary;
}

/** SSE `kind: "quick-claim"`：服务端快速领取的实时任务列表快照。 */
export interface QuickClaimEventData {
  accountId: number;
  tasks: QuickClaimTaskState[];
  /** 快速领取是否仍在进行。 */
  running: boolean;
  /** 当前附加状态文字（例如刷新战队 BOSS 信息）。 */
  stage?: string;
  succeeded?: number;
  failed?: number;
  /** 防抖命中：没有重新执行任务。 */
  debounced?: boolean;
}

/** `POST /api/game/accounts/:id/quick-claim`：服务端批处理奖励、商店与战队可执行项。 */
export interface QuickClaimResult {
  /** 没有失败条目时为 true（没有可执行条目时也为 true）。 */
  ok: boolean;
  /** 是否因服务端防抖直接返回了上一次结果（没有再次发送游戏请求）。 */
  debounced?: boolean;
  /** 本次执行（或防抖命中前那次执行）的条目，按执行顺序。 */
  items: QuickClaimItemResult[];
  succeeded: number;
  failed: number;
  /** 本次所有成功条目的物品汇总。 */
  summary?: ClaimSummary;
  /** 因偏好设置为 0 而跳过的消耗资源项目（中文名称）。 */
  skipped?: string[];
  detail: AccountDetail;
  guild: AccountGuild;
}

// ── 账号 CDKEY ───────────────────────────────────────────────────────────────

/** 该游戏账号的 CDKEY 模块展示的一个兑换码。 */
export interface AccountCdkey {
  code: string;
  rewards: Reward[];
  expiry: Expiry;
  note?: string;
  /** 来源将该兑换码标记为新（`n`）。 */
  isNew: boolean;
  /** Unix 毫秒：服务端首次看到该兑换码的时间。 */
  firstSeenAt: number;
  /** Unix 毫秒：服务端最近一次在来源列表中看到该兑换码的时间。 */
  lastSeenAt: number;
  /** Unix 毫秒：该账号兑换该码的时间，或服务端判定其已使用/无效的时间。 */
  usedAt?: number;
  /** 该账号兑换时服务端返回的消息（成功或最终拒绝）。 */
  usedMessage?: string;
}

/**
 * `GET /api/game/accounts/:id/cdkeys`：服务端列表中的有效兑换码里，该账号尚未使用过的，
 * 以及该账号成功兑换过的所有兑换码。
 */
export interface AccountCdkeys {
  accountId: number;
  /** 出现在最近一次抓取中、未过期且该账号未使用。排序：新的在前，其次到期时间越晚越前。 */
  valid: AccountCdkey[];
  /** 该账号已兑换（或被服务端判定已使用/无效）的兑换码，最新的在前。 */
  used: AccountCdkey[];
  /** Unix 毫秒：服务端最近一次成功抓取公开列表的时间。 */
  fetchedAt?: number;
  /** 来源的 `updateTime`（`YYYY/MM/DD`）；未知时为 ""。 */
  updatedAtText: string;
  /** Unix 毫秒：最近一次抓取尝试的时间。 */
  lastAttemptAt?: number;
  /** 最近一次抓取尝试失败的原因；成功后不存在。 */
  error?: string;
  /** 构建此视图时的服务器时间（Unix 毫秒）。 */
  serverNow: number;
}

/** `POST /api/game/accounts/:id/cdkeys/redeem`：兑换一个兑换码，或全部有效未使用的兑换码。 */
export const redeemCdkeysInput = z.union([
  z.object({ code: z.string().trim().min(1).max(128) }),
  z.object({ all: z.literal(true) }),
]);
export type RedeemCdkeysInput = z.infer<typeof redeemCdkeysInput>;

/** 一次兑换调用中单个兑换码的结果。 */
export interface CdkeyRedeemResult {
  code: string;
  ok: boolean;
  /** 成功时的服务端消息，或 ok 为 false 时的失败描述。 */
  message?: string;
  /** 服务端拒绝时的 `head.state`（若其返回了）。 */
  state?: number;
  /** 本次尝试是否已写入该账号的使用记录（成功或最终拒绝）。 */
  recorded?: boolean;
  /** 本次尝试被记录为已使用的 Unix 毫秒时间（成功或最终拒绝）。 */
  usedAt?: number;
}

/** `POST /api/game/accounts/:id/cdkeys/redeem`；结果按请求顺序排列。 */
export interface AccountCdkeyRedeemResult {
  results: CdkeyRedeemResult[];
  cdkeys: AccountCdkeys;
}

// ── 账号战队（guild） ────────────────────────────────────────────────────────

/** `POST /api/game/accounts/:id/guild/action`. */
export const guildActionInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('sweep') }),
  z.object({ kind: z.literal('reward'), type: z.union([z.literal(1), z.literal(2)]) }),
  z.object({
    kind: z.literal('contribute'),
    type: z.union([z.literal(1), z.literal(2)]),
    num: z.number().int().min(1).max(100),
  }),
]);
export type GuildActionInput = z.infer<typeof guildActionInput>;

/** `POST /api/game/accounts/:id/guild/action`，以及一次战队操作的结果。 */
export interface GuildActionOutcome {
  ok: boolean;
  message?: string;
  /** 服务端拒绝时的 state 字段（若其返回了）。 */
  state?: number;
  /** 领取 BOSS 奖励时的 `DownCmdGainGuildBossReward.gainRewardIds`。 */
  gainRewardIds?: number[];
  /** 操作后的战队视图（被拒绝时不变）。 */
  guild: AccountGuild;
}

// ── 账号扫荡（sweep） ─────────────────────────────────────────────────────────

/** `POST /api/game/accounts/:id/sweep/action`. */
export const sweepActionInput = z.discriminatedUnion('kind', [
  /** 普通/英雄模式关卡扫荡：`UpCmdSweep { type, id, subId, sweepCardId }`。 */
  z.object({
    kind: z.literal('stage'),
    mode: z.union([z.literal('normal'), z.literal('hero')]),
    stageId: z.number().int().min(0).max(10_000),
    subStageId: z.number().int().min(0).max(10_000),
  }),
  /** BOSS 模式扫荡：`UpCmdBossSweep { count, id, subId }`。 */
  z.object({
    kind: z.literal('boss'),
    stageId: z.number().int().min(0).max(10_000),
    subId: z.number().int().min(0).max(10_000),
    count: z.number().int().min(1).max(100),
    /**
     * 仅用于探查服务端是否强制校验客户端条件（例如未激活特权卡时是否可以扫荡）：
     * 为 true 时跳过客户端前置校验直接发送，明确偏离真实客户端行为。
     */
    force: z.boolean().optional(),
  }),
  /** 活动关卡（Period）扫荡：`UpCmdPeriodSweep { count, id, subId }`。 */
  z.object({
    kind: z.literal('period'),
    stageId: z.number().int().min(0).max(10_000),
    subId: z.number().int().min(0).max(10_000),
    count: z.number().int().min(1).max(100),
    /** 与 BOSS 扫荡相同的探查开关。 */
    force: z.boolean().optional(),
  }),
]);
export type SweepActionInput = z.infer<typeof sweepActionInput>;

/** `POST /api/game/accounts/:id/sweep/action` 的结果。 */
export interface SweepActionOutcome {
  ok: boolean;
  message?: string;
  /** 服务端拒绝时的 state 字段（若其返回了）。 */
  state?: number;
  /** 操作后的扫荡视图（被拒绝时不变）。 */
  sweep: AccountSweep;
}

// ── 账号装备（equipment） ──────────────────────────────────────────────────────

/** `POST /api/game/accounts/:id/equipment/action`. */
export const equipmentActionInput = z.discriminatedUnion('kind', [
  /** 强化到当前品质满级（普通 `UpCmdUpgrade`，自动挑经验材料）。 */
  z.object({ kind: z.literal('upgrade'), targetId: z.number().int().positive() }),
  /** 一键强化：按规则先强化，满级且材料足够时自动进阶，再继续强化。 */
  z.object({ kind: z.literal('autoUpgrade'), targetId: z.number().int().positive() }),
  /** 进阶一次（`UpCmdAdvance`）。 */
  z.object({ kind: z.literal('advance'), targetId: z.number().int().positive() }),
  /** 出售选中的装备 / 消耗品（`UpCmdSell`）。 */
  z.object({
    kind: z.literal('sell'),
    itemIds: z.array(z.number().int().positive()).min(1).max(200),
  }),
  /** 分解一件装备（`UpCmdSplit`）。 */
  z.object({ kind: z.literal('split'), targetId: z.number().int().positive() }),
  /** 批量分解同品质装备（`UpCmdBatchSplit`）。 */
  z.object({
    kind: z.literal('batchSplit'),
    itemIds: z.array(z.number().int().positive()).min(1).max(200),
  }),
  /** 合成一次（`UpCmdMix`，自动挑选最低等级的 5 件材料）。 */
  z.object({
    kind: z.literal('mix'),
    mixType: z.number().int().min(1).max(10),
  }),
  /** 道具转换 / 经验合并（`UpCmdItemConvert`，`type` 由配方决定）。 */
  z.object({
    kind: z.literal('convertExp'),
    recipeId: z.number().int().positive(),
    count: z.number().int().min(1).max(10_000).optional(),
  }),
  /** 构造交换（`UpCmdItemConvert`，`type = 2`）。 */
  z.object({
    kind: z.literal('convertExchange'),
    convertId: z.number().int().positive(),
    count: z.number().int().min(1).max(10_000).optional(),
  }),
]);
export type EquipmentActionInput = z.infer<typeof equipmentActionInput>;

/** `POST /api/game/accounts/:id/equipment/action` 的结果。 */
export interface EquipmentActionOutcome {
  ok: boolean;
  message?: string;
  /** 服务端拒绝时的 state 字段（若其返回了）。 */
  state?: number;
  /** 本次操作实际发送的请求数。 */
  steps?: number;
  /** 操作后的装备视图（被拒绝时不变或为已完成的部分）。 */
  equipment: AccountEquipment;
}
