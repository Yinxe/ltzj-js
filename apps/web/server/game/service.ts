// What the game routes need from the game layer, and the error that carries an HTTP status.

import type {
  AccountCdkeyRedeemResult, AccountCdkeys, AccountDetail, AccountGuild, ClaimInput, GameAccount, GameLogEntry,
  GameNotices, GameVersion, GuildActionInput, GuildActionOutcome, QrState, RedeemCdkeysInput,
} from '../../shared/schemas.ts';

/** The console user making the call. Every account and QR login is visible and controllable only by its owner. */
export interface GameActor {
  id: number;
}

/** A refusal or failure with the status the API should answer: 400, 403, 404, 409, 502. */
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
  /** Starts a QR login that binds a new game account and returns once the QR code is ready (or it failed). */
  startQr(actor: GameActor): Promise<QrState>;
  /** Starts a QR login for an existing account, keeping its device id; returns once the QR code is ready (or it failed). */
  startRelogin(accountId: number, actor: GameActor): Promise<QrState>;
  qr(loginId: string, actor: GameActor): QrState | undefined;
  cancelQr(loginId: string, actor: GameActor): boolean;
  /** Opens the front connection with the stored `openId` and starts the heartbeat. */
  online(accountId: number, actor: GameActor): Promise<GameAccount>;
  offline(accountId: number, actor: GameActor): GameAccount;
  remove(accountId: number, actor: GameActor): void;
  /** Account info plus the last stored player snapshot and claimable rewards. */
  detail(accountId: number, actor: GameActor): AccountDetail;
  /** Recent protocol traffic captured for this account in this server process. */
  logs(accountId: number, actor: GameActor): GameLogEntry[];
  /** Asks the online account for a fresh `UpCmdIndex` (the client's refreshIndex) and stores it. */
  refresh(accountId: number, actor: GameActor): Promise<AccountDetail>;
  /** Claims one reward / action award / system mail with the client's own request, then refreshes. */
  claim(accountId: number, actor: GameActor, input: ClaimInput): Promise<AccountDetail>;
  /** The account's CDKEY view: valid codes not yet used by it, and the codes it redeemed. */
  accountCdkeys(accountId: number, actor: GameActor): AccountCdkeys;
  /** Redeems one code or all valid unused ones as individual UpCmdCdKey requests; records only successes. */
  redeemCdkeys(accountId: number, actor: GameActor, input: RedeemCdkeysInput): Promise<AccountCdkeyRedeemResult>;
  /** The account's 战队 view: guild info, boss state/rewards, sweep conditions and contribution options. */
  accountGuild(accountId: number, actor: GameActor): AccountGuild;
  /** Refreshes guild info/detail and the guild boss info for an online account. */
  refreshGuild(accountId: number, actor: GameActor): Promise<AccountGuild>;
  /** Sweeps the guild boss, claims a boss reward, or contributes to the guild. */
  guildAction(accountId: number, actor: GameActor, input: GuildActionInput): Promise<GuildActionOutcome>;
  /** The CDN announcements; no login involved. */
  notices(): Promise<GameNotices>;
  version(): GameVersion;
  /** Stops every online account (graceful shutdown). */
  close(): void;
}
