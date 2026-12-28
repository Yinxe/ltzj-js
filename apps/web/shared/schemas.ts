// What the client and the server agree on: the request bodies with their rules, and the shapes of the
// JSON answers. The client imports the types only (`import type`), so zod stays on the server.

import type { Expiry, Reward } from '@ltzj/cdkey';
import type {
  AccountGuild, ActivityRewardData, BattlePassView, ClaimJudgement, ClaimVerdict, DailyGroup, PassCellView, PassLevelView,
} from '@ltzj/features';
import { z } from 'zod';

/** `POST /api/echo` */
export const echoInput = z.object({ message: z.string().trim().min(1).max(200) });
export type EchoInput = z.infer<typeof echoInput>;

// ── accounts ─────────────────────────────────────────────────────────────────

/** Registration only accepts QQ addresses: exactly the `@qq.com` domain, no subdomains. */
export const qqEmail = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => /^[^@\s]+@qq\.com$/.test(value), { error: '仅支持 @qq.com 邮箱' });

/** `POST /api/auth/request-code` */
export const requestCodeInput = z.object({ email: qqEmail });
export type RequestCodeInput = z.infer<typeof requestCodeInput>;

/** `POST /api/auth/register`: the code came from `POST /api/auth/request-code`. */
export const registerInput = z.object({
  email: qqEmail,
  code: z.string().trim().regex(/^\d{6}$/, { error: '验证码是 6 位数字' }),
  password: z.string().min(8, { error: '密码至少 8 位' }).max(72),
  name: z.string().trim().min(1).max(30).optional(),
});
export type RegisterInput = z.infer<typeof registerInput>;

/** `POST /api/auth/login`. The email is not restricted here; an unknown one is just a 401. */
export const loginInput = z.object({
  email: z.string().trim().toLowerCase().min(3).max(320),
  password: z.string().min(1).max(72),
});
export type LoginInput = z.infer<typeof loginInput>;

export type UserRole = 'admin' | 'user';

/** A console account. The password hash never leaves the server. */
export interface User {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  /** Unix ms. */
  createdAt: number;
}

/** `POST /api/auth/request-code`. */
export interface RequestCodeResult {
  ok: true;
  /** The code stays valid for this many seconds. */
  ttlSeconds: number;
  /** Ask for the next code after this many seconds. */
  resendAfter: number;
  /**
   * Only present when SMTP is not configured (development): the code itself, so a local run
   * works without a mailbox. Configure `LTZJ_WEB_SMTP_*` in production and this goes away.
   */
  devCode?: string;
}

/** `POST /api/auth/register` and `POST /api/auth/login`; the session cookie is set alongside. */
export interface AuthResult {
  ok: true;
  user: User;
}

/** `GET /api/auth/me` without a session is a 401; with one, this. */
export interface MeResult {
  user: User;
}

/** `GET /api/admin/users`, which only admins may call. */
export interface UsersResult {
  users: User[];
}

/** `GET /api/health` */
export interface Health {
  ok: true;
  /** When the process started, Unix ms. */
  startedAt: number;
  uptimeSeconds: number;
  pid: number;
  node: string;
}

/** One event of `GET /api/events` or `GET /api/game/events`: the SSE `event` is `kind`, the SSE `id` is `id`. */
export interface ServerEvent<T = unknown> {
  id: number;
  kind: string;
  /** Unix ms. */
  at: number;
  data: T;
  /** Set on events that belong to one console user (qr / account / game-log / relogin-added); absent on global events. */
  ownerId?: number;
}

/** `kind: "request"`: one API call that was answered. */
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

/** The body of every error answer. */
export interface ApiError {
  error: string;
  /** The zod issues of a request body that did not validate. */
  issues?: unknown[];
}

// ── game ─────────────────────────────────────────────────────────────────────

export type QrStatus = 'starting' | 'qrcode' | 'scanned' | 'success' | 'error' | 'cancelled';

/** One WeChat QR login attempt: `POST /api/game/qr` or `.../relogin`, `GET /api/game/qr/:id`, SSE `kind: "qr"`. */
export interface QrState {
  id: string;
  status: QrStatus;
  /** `add` binds a new game account; `relogin` refreshes an existing one without changing its device id. */
  mode: 'add' | 'relogin';
  /** The account once the login succeeded. */
  accountId?: number;
  /** The QR code as an `<img src>` data URL, from `qrcode` on. */
  dataUrl?: string;
  /** What the QR code encodes, when it could be read. */
  url?: string;
  appName?: string;
  /** Why it failed. */
  error?: string;
  createdAt: number;
  updatedAt: number;
}

/** `POST /api/game/qr`, `POST /api/game/accounts/:id/relogin` and `GET /api/game/qr/:id`. */
export interface QrResult {
  qr: QrState;
}

/** A bound game account as the API shows it: no `sid`, no `openId`. */
export interface GameAccount {
  id: number;
  ownerId: number;
  ownerName: string;
  ownerEmail: string;
  /** The in-game nickname of the last snapshot (`DownCmdFriendList` self entry, else `playerPo.nick`); "" without one. */
  nickname: string;
  /** The UG SDK identity from the QR login's `loginResult`: `name` is what `UpCmdAppLogin` sends as `loginId` — an id, not a display name. */
  name: string;
  loginName: string;
  xsdkUid: string;
  /** This account's own `ug_device_id` (32 hex): one per game account, never shared, kept across re-logins. */
  deviceId: string;
  /** `DownCmdLogin.uid`; "" before the first login. */
  gameUid: string;
  serverId?: number;
  online: boolean;
  /** Unix ms, while online. */
  onlineSince?: number;
  createdAt: number;
  updatedAt: number;
  /** Unix ms of the last `DownCmdLogin`. */
  lastLoginAt?: number;
}

/** `GET /api/game/accounts`. */
export interface GameAccountsResult {
  accounts: GameAccount[];
}

/** One captured game protocol frame, as `kind: "game-log"` on the SSE stream and `GET .../logs`. */
export interface GameLogEntry {
  /** Monotonic id inside this server process. */
  id: number;
  accountId: number;
  /** Unix ms. */
  at: number;
  kind: 'request' | 'response' | 'error';
  channel: 'login' | 'front';
  cmd: string;
  cmdId: number;
  seq: number;
  /** The answering `DownCmd` name and id, for a response. */
  down?: string;
  downId?: number;
  /** Whether the response was `success: true` with `state: 0`. */
  success?: boolean;
  /** `head.state` of the response. */
  state?: number;
  /** Response `msg`, `ok`, or the transport/protocol failure description. */
  message?: string;
  durationMs?: number;
  /** HTTP status when the transport returned one. */
  httpStatus?: number;
  /** Redacted JSON body (request body or response body), truncated when large. */
  body?: string;
}

/** `GET /api/game/accounts/:id/logs`. */
export interface GameLogsResult {
  entries: GameLogEntry[];
}

/** `kind: "relogin-added"` on the SSE stream: a re-login scanned a different SDK user, adding a row sharing the device id. */
export interface ReloginAddedData {
  accountId: number;
  newAccountId: number;
}

/** `kind: "account"` on the SSE stream, and what the game service broadcasts. */
export interface AccountEventData {
  /** `updated`: the stored player snapshot changed (a heartbeat brought new mail). */
  action: 'online' | 'offline' | 'removed' | 'updated';
  accountId: number;
  account?: GameAccount;
  /** e.g. `timeout` when the heartbeat gave up. */
  reason?: string;
}

/** One announcement from the CDN list. */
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

/** `GET /api/game/notices`; no login needed. */
export interface GameNotices {
  notices: GameNotice[];
  /** How many the CDN sent before the channel/time filter. */
  total: number;
  url: string;
  fetchedAt: number;
  source: 'cdn' | 'fallback';
}

/** `GET /api/game/version`: from the packaged catalog, no network. */
export interface GameVersion {
  clientVersion: string;
  buildVersion: number;
  /** `head.headVersion` (`NetConstant.CLIENT_REQUEST_HEAD_VERSION`). */
  protocolVersion: number;
  /** Hash of the game bundle the catalog was read from, e.g. `0af104ac`. */
  bundleHash: string;
  httpCommands: number;
  wsCommands: number;
  /** Release zone id. */
  zone: number;
  /** Release zone (正式服) server address from `cfg_zone_data`. */
  zoneUrl: string;
  /** Compatibility mode: the release zone's backup address; "" when none. */
  zoneUrl2: string;
  cdnUrl: string;
}

// ── account detail ───────────────────────────────────────────────────────────

/** `POST /api/game/accounts/:id/claim`: what to claim; the fields mirror the client's requests. */
export const claimInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reward'), type: z.number().int(), id: z.number().int() }),
  z.object({ kind: z.literal('actionAward'), actionId: z.number().int() }),
  z.object({ kind: z.literal('mail'), id: z.number().int() }),
  /** One entry of `AccountRewards.daily`, by its `key`. */
  z.object({ kind: z.literal('daily'), key: z.string().min(1).max(64) }),
  /** One stage of `AccountRewards.activity`, by its `index`. */
  z.object({ kind: z.literal('activityStage'), index: z.number().int().min(0).max(64) }),
  /** One pass reward / quick claim of `AccountRewards.passes`, by its `key`. */
  z.object({ kind: z.literal('pass'), key: z.string().min(1).max(128) }),
]);
export type ClaimInput = z.infer<typeof claimInput>;

/** The player data the client reads out of `DownCmdIndex`, flattened. */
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
  /** `playerPo.stageState`, e.g. `12-3`. */
  stage: string;
  packUsed: number;
  packCapacity: number;
  guideStep: number;
  pilots: number;
  equips: number;
  items: number;
  friends: number;
  endlessWeekScore: number;
  /** `gainedAidReward` / `aidRewardLimit`: the help gold gained today and its cap. */
  aidGold: { gained: number; limit: number };
  /** `elM1` / `elM1Limit`: the endless coin gained today and its cap. */
  endlessCoin: { gained: number; limit: number };
}

export type { ActivityRewardData, BattlePassView, ClaimJudgement, ClaimVerdict, DailyGroup, PassCellView, PassLevelView };
export type {
  AccountGuild, AccountGuildBoss, AccountGuildBossDailyReward, AccountGuildBossStageReward, AccountGuildBossSweep,
  AccountGuildContributeOption, AccountGuildInfo, GuildActionCheck,
} from '@ltzj/features';

/**
 * One daily free item — a 商城 free good or pack, a store fund, a 寻宝 free draw, a 转盘 free
 * spin, the 星辉兑换 free item, a 星际探索 bonus, a 十年集结 reward — with whether the client's
 * own panel would send its claim.
 */
export interface DailyItem {
  /** What the claim takes (`kind: 'daily'`): `storeFree:3`, `fund`, `wheel`, … */
  key: string;
  group: DailyGroup;
  /** The group's name in the game: 商城, 商店基金, 寻宝, … */
  groupName: string;
  name: string;
  /** What it gives and how often, in short. */
  detail: string;
  progress?: number;
  max?: number;
  /** Server time (ms) it is free again at; the page counts down to it. */
  availableAt?: number;
  /** The client only sends this claim after a rewarded video ad: the page shows an 「广告」 badge. */
  ad?: boolean;
  judgment: ClaimJudgement;
}

/**
 * One entry of the reward center that is in progress (`rewardStatePo.doing`), with what the
 * config table says about it and whether the real client would claim it.
 */
export interface RewardCenterItem {
  /** `RewardType`: 1 Task, 2 Achievement, 3 Activity — what `UpCmdGainReward` takes. */
  type: number;
  category: 'daily' | 'task' | 'achievement' | 'activity';
  categoryName: string;
  id: number;
  /** The config row's name; `奖励 #id` when the table has no such row. */
  name: string;
  desc?: string;
  /** `rewardList[].collect`, when the list has the entry, and the row's `maxNum`. */
  progress?: number;
  max?: number;
  judgment: ClaimJudgement;
}

/** One unclaimed action award (`actionAwards[].status === 0`). */
export interface ActionAwardItem {
  actionId: number;
  name: string;
  status: number;
  judgment: ClaimJudgement;
}

/** One unclaimed system mail from the heartbeat's `sysMsgs` (`state === 1`). */
export interface SystemMail {
  id: number;
  title: string;
  msg: string;
  type: number;
  /** 0 已领取 (`HasGain`), 1 未领取 (`HasNotGain`). */
  state: number;
  reward: string;
  /** `endDt`, when the mail expires. */
  endTime?: number;
  judgment: ClaimJudgement;
}

/**
 * What the reward center, the action awards, the mail and the daily items hold for the account.
 * Only an item whose `judgment.verdict` is `claimable` is claimed; the others say why not.
 */
export interface AccountRewards {
  rewards: RewardCenterItem[];
  actionAwards: ActionAwardItem[];
  mails: SystemMail[];
  daily: DailyItem[];
  /** 活跃度: daily task progress and activity stage rewards. */
  activity: ActivityRewardData;
  /** 战令 / 基金 passes, their tiers and task rewards. */
  passes: BattlePassView[];
}

/** `GET /api/game/accounts/:id`, `POST .../refresh`, `POST .../claim`. */
export interface AccountDetail {
  account: GameAccount;
  /** `null` before the first snapshot (never online yet). */
  player: PlayerSummary | null;
  rewards: AccountRewards | null;
  /** Unix ms of the stored snapshot. */
  snapshotAt?: number;
  /** The game server's time (Unix ms) the verdicts were judged at: online the server's own clock, else this machine's. */
  serverNow: number;
}

// ── account cdkeys ───────────────────────────────────────────────────────────

/** One code as this game account's CDKEY module shows it. */
export interface AccountCdkey {
  code: string;
  rewards: Reward[];
  expiry: Expiry;
  note?: string;
  /** The source marks the code as new (`n`). */
  isNew: boolean;
  /** Unix ms: when the server first saw the code. */
  firstSeenAt: number;
  /** Unix ms: when the server last saw the code in the source list. */
  lastSeenAt: number;
  /** Unix ms: set when this account redeemed the code, or the server declared it already used/invalid. */
  usedAt?: number;
  /** The server's message when this account redeemed it (success or a final refusal). */
  usedMessage?: string;
}

/**
 * `GET /api/game/accounts/:id/cdkeys`: the server-side list's valid codes not yet used by this
 * account, and every code this account redeemed successfully.
 */
export interface AccountCdkeys {
  accountId: number;
  /** Listed in the latest fetch, not expired, and not used by this account. Sorted new first, then latest expiry. */
  valid: AccountCdkey[];
  /** Redeemed by this account (or declared already used/invalid by the server), newest first. */
  used: AccountCdkey[];
  /** Unix ms of the server's last successful fetch of the public list. */
  fetchedAt?: number;
  /** The source's `updateTime` (`YYYY/MM/DD`); "" when unknown. */
  updatedAtText: string;
  /** Unix ms of the last fetch attempt. */
  lastAttemptAt?: number;
  /** Why the last fetch attempt failed; absent after a success. */
  error?: string;
  /** Server time (Unix ms) at which this view was built. */
  serverNow: number;
}

/** `POST /api/game/accounts/:id/cdkeys/redeem`: one code, or every valid unused code. */
export const redeemCdkeysInput = z.union([
  z.object({ code: z.string().trim().min(1).max(128) }),
  z.object({ all: z.literal(true) }),
]);
export type RedeemCdkeysInput = z.infer<typeof redeemCdkeysInput>;

/** What happened to one code of a redeem call. */
export interface CdkeyRedeemResult {
  code: string;
  ok: boolean;
  /** The server's message on success, or the failure description when ok is false. */
  message?: string;
  /** `head.state` of a server refusal, when it answered one. */
  state?: number;
  /** Whether this attempt was written to the account's used records (success or a final refusal). */
  recorded?: boolean;
  /** Unix ms when this attempt was recorded as used (success or a final refusal). */
  usedAt?: number;
}

/** `POST /api/game/accounts/:id/cdkeys/redeem`; results are in the requested order. */
export interface AccountCdkeyRedeemResult {
  results: CdkeyRedeemResult[];
  cdkeys: AccountCdkeys;
}

// ── account guild (战队) ─────────────────────────────────────────────────────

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

/** `POST /api/game/accounts/:id/guild/action`, and what one guild action answered. */
export interface GuildActionOutcome {
  ok: boolean;
  message?: string;
  /** The server's state field for a refusal, when it answered one. */
  state?: number;
  /** `DownCmdGainGuildBossReward.gainRewardIds` when a boss reward was claimed. */
  gainRewardIds?: number[];
  /** The guild view after the action (unchanged on a refusal). */
  guild: AccountGuild;
}
