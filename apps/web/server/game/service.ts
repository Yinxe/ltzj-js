// 游戏路由从游戏层需要的接口，以及携带 HTTP 状态码的错误。

import type {
  AccountCdkeyRedeemResult,
  AccountCdkeys,
  AccountDetail,
  AccountEquipment,
  AccountGuild,
  AccountSweep,
  ClaimInput,
  ClaimResult,
  GameAccount,
  GameLogEntry,
  GameNotices,
  EquipmentActionInput,
  EquipmentActionOutcome,
  GameVersion,
  GameVersionCheck,
  GuildActionInput,
  GuildActionOutcome,
  QrState,
  QuickClaimPreferences,
  QuickClaimResult,
  RedeemCdkeysInput,
  SweepActionInput,
  SweepActionOutcome,
} from '../../shared/schemas.ts';

/** 发起调用的控制台用户。每个账号和扫码登录仅对其所有者可见且可控。 */
export interface GameActor {
  id: number;
}

/** 带 API 应答状态码的拒绝或失败：400、403、404、409、502。 */
export class GameError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'GameError';
    this.status = status;
  }
}

export interface GameService {
  accounts(actor: GameActor): GameAccount[];
  /** 启动绑定新游戏账号的扫码登录，二维码就绪（或失败）后返回。 */
  startQr(actor: GameActor): Promise<QrState>;
  /** 为已有账号启动扫码登录，保留其设备 id；二维码就绪（或失败）后返回。 */
  startRelogin(accountId: number, actor: GameActor): Promise<QrState>;
  qr(loginId: string, actor: GameActor): QrState | undefined;
  cancelQr(loginId: string, actor: GameActor): boolean;
  /** 用已保存的 `openId` 打开前置连接并启动心跳。 */
  online(accountId: number, actor: GameActor): Promise<GameAccount>;
  offline(accountId: number, actor: GameActor): GameAccount;
  remove(accountId: number, actor: GameActor): void;
  /** 账号信息，加上最近保存的玩家快照和可领取奖励。 */
  detail(accountId: number, actor: GameActor): AccountDetail;
  /** 本服务进程内为该账号捕获的最近协议流量。 */
  logs(accountId: number, actor: GameActor): GameLogEntry[];
  /** 请求在线账号发送新的 `UpCmdIndex`（客户端 refreshIndex 的动作）并存储。 */
  refresh(accountId: number, actor: GameActor): Promise<AccountDetail>;
  /** 用客户端自己的请求领取一项奖励/行动奖励/系统邮件，然后刷新；附带领取物品回显。 */
  claim(accountId: number, actor: GameActor, input: ClaimInput): Promise<ClaimResult>;
  /**
   * 服务端快速领取：批处理所有可领取的奖励、每日与商店条目，并执行战队
   * 可扫荡/领奖/捐献；带单飞锁与短时间防抖。
   */
  quickClaim(accountId: number, actor: GameActor): Promise<QuickClaimResult>;
  /** 保存该账号的快速领取偏好（消耗资源行为的开关与次数）。 */
  updateQuickClaimPrefs(accountId: number, actor: GameActor, prefs: QuickClaimPreferences): QuickClaimPreferences;
  /** 账号的 CDKEY 视图：其尚未使用的有效兑换码，以及已兑换的兑换码。 */
  accountCdkeys(accountId: number, actor: GameActor): AccountCdkeys;
  /** 将单个或全部有效未使用的兑换码作为独立的 UpCmdCdKey 请求兑换；只记录成功的。 */
  redeemCdkeys(accountId: number, actor: GameActor, input: RedeemCdkeysInput): Promise<AccountCdkeyRedeemResult>;
  /** 账号的战队视图：战队信息、BOSS 状态/奖励、扫荡条件和捐献选项。 */
  accountGuild(accountId: number, actor: GameActor): AccountGuild;
  /** 为在线账号刷新战队信息和详情以及战队 BOSS 信息。 */
  refreshGuild(accountId: number, actor: GameActor): Promise<AccountGuild>;
  /** 扫荡战队 BOSS、领取 BOSS 奖励或向战队捐献。 */
  guildAction(accountId: number, actor: GameActor, input: GuildActionInput): Promise<GuildActionOutcome>;
  /** 账号的扫荡视图：普通/英雄关卡列表与 BOSS 模式难度、消耗与条件。 */
  accountSweep(accountId: number, actor: GameActor): AccountSweep;
  /** 普通/英雄关卡扫荡（`UpCmdSweep`）或 BOSS 模式扫荡（`UpCmdBossSweep`）。 */
  sweepAction(accountId: number, actor: GameActor, input: SweepActionInput): Promise<SweepActionOutcome>;
  /** 账号的背包 / 装备视图：装备强化、进阶、出售、分解、合成与转换。 */
  accountEquipment(accountId: number, actor: GameActor): AccountEquipment;
  /** 强化 / 进阶 / 出售 / 分解 / 合成 / 道具转换。 */
  equipmentAction(accountId: number, actor: GameActor, input: EquipmentActionInput): Promise<EquipmentActionOutcome>;
  /** CDN 公告；无需登录。 */
  notices(): Promise<GameNotices>;
  version(): GameVersion;
  /** 对照线上 `top-version.json` 检测是否有新的热更版本；结果会短暂缓存。 */
  versionCheck(): Promise<GameVersionCheck>;
  /** 停止所有在线账号（优雅关闭）。 */
  close(): void;
}
