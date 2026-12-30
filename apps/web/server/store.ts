// 存储层：控制台保存在 SQLite 中的所有内容（node:sqlite，Node 内置——无需安装任何
// 依赖）。控制台账号、其登录会话和邮箱验证码；游戏账号（UG SDK 的 `loginResult`、
// 每个账号的游戏会话及其自己的设备 id）。时间始终以 `now`（Unix 毫秒）传入，
// 以便不用假定时器也能测试过期规则。

import { DatabaseSync } from 'node:sqlite';
import type { Cdkey } from '@ltzj/cdkey';
import type { User, UserRole } from '../shared/schemas.ts';

export interface StoreOptions {
  /** 文件路径或 ':memory:'。 */
  path: string;
}

/** 存储行对应的控制台用户；哈希永远不会离开本模块的调用方。 */
export interface StoredUser extends User {
  passwordHash: string;
}

/** 游戏账号行，包含凭据。调用方自行将其转为公开结构。 */
export interface GameAccountRow {
  id: number;
  /** 绑定它的控制台用户。 */
  userId: number;
  /** `DownCmdAppLogin.openId`：发送 `UpCmdLogin` 时使用。服务端每次登录都会更新——不是身份标识。 */
  openId: string;
  /** 开启会话所用的区服 url。 */
  url: string;
  /** `DownCmdLogin.uid` */
  uid: string;
  /** `DownCmdLogin.sid` */
  sid: string;
  serverId: number | null;
  flowType: number | null;
  registered: number | null;
  loggedInAt: number | null;
  /** 此账号自己的 `ug_device_id`：每个游戏账号一个，永不共享，重新登录后保持不变。 */
  deviceId: string;
  /** 扫码登录 `loginResult` 中的 UG SDK 身份：多行可以共享它，每行各有自己的设备 id。 */
  xsdkUid: string;
  /** `UpCmdAppLogin` 所需的内容；每次「上线」时由 `/user/autoLogin` 刷新。 */
  xsdkToken: string;
  name: string;
  loginName: string;
  wxOpenId: string | null;
  accountType: string;
  /** 首次扫码登录前为 null 的 `loginResult.newAccount`，以 0 或 1 表示。 */
  newAccount: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface NewGameAccount {
  userId: number;
  openId: string;
  url: string;
  uid: string;
  sid: string;
  serverId: number | null;
  flowType: number | null;
  registered: number | null;
  loggedInAt: number | null;
  deviceId: string;
  xsdkUid: string;
  xsdkToken: string;
  name: string;
  loginName: string;
  wxOpenId: string | null;
  accountType: string;
  newAccount: number | null;
  now: number;
}

export interface GameAccountUpdate {
  openId: string;
  url: string;
  uid: string;
  sid: string;
  serverId: number | null;
  flowType: number | null;
  registered: number | null;
  loggedInAt: number | null;
  deviceId: string;
  xsdkUid: string;
  xsdkToken: string;
  name: string;
  loginName: string;
  wxOpenId: string | null;
  accountType: string;
  newAccount: number | null;
  now: number;
}

/** 服务端保存的一个兑换码；完整的 `Cdkey` 对象以 JSON 存储，因此结构跟随来源。 */
export interface StoredCdkeyRow {
  code: string;
  dataJson: string;
  firstSeenAt: number;
  lastSeenAt: number;
  /** 最近一次成功抓取是否仍列出该兑换码。 */
  listed: boolean;
}

/** 服务端兑换码目录的元数据。 */
export interface CdkeyCatalogRow {
  fetchedAt?: number;
  updatedAtText: string;
  pageUrl: string;
  url: string;
  lastAttemptAt?: number;
  lastError?: string;
}

export interface SaveCdkeyFetchInput {
  codes: readonly Cdkey[];
  updatedAt: string;
  pageUrl: string;
  url: string;
  fetchedAt: number;
  attemptAt: number;
}

/** 某个游戏账号成功兑换过的一个兑换码。 */
export interface UsedCdkeyRow {
  code: string;
  usedAt: number;
  message: string;
}

export const CODE_TTL_SECONDS = 10 * 60;
export const CODE_RESEND_AFTER_SECONDS = 60;
export const CODE_MAX_ATTEMPTS = 5;

/**
 * 账号的最近一次玩家快照：原始 `DownCmdIndex`、自己的好友条目、`sysMsgs`，
 * 以及每日物品背后的主页批次应答（`MainPage.fetch`），按 `DownCmd` 名称索引。
 */
export interface PlayerSnapshot {
  accountId: number;
  indexJson: string;
  friendJson: string;
  messagesJson: string;
  /** 作为 JSON 的 `PanelData`；从未请求过面板前为 `{}`。 */
  panelsJson: string;
  updatedAt: number;
}

interface UserRow {
  id: number;
  email: string;
  name: string;
  password_hash: string;
  role: string;
  created_at: number;
}

interface CodeRow {
  code_hash: string;
  created_at: number;
  attempts: number;
  last_sent_at: number;
}

interface GameAccountDbRow {
  id: number;
  user_id: number;
  open_id: string;
  url: string;
  uid: string;
  sid: string;
  server_id: number | null;
  flow_type: number | null;
  registered: number | null;
  logged_in_at: number | null;
  xsdk_uid: string;
  xsdk_token: string;
  name: string;
  login_name: string;
  wx_open_id: string | null;
  account_type: string;
  new_account: number | null;
  device_id: string;
  created_at: number;
  updated_at: number;
}

interface CdkeyDbRow {
  code: string;
  data_json: string;
  first_seen_at: number;
  last_seen_at: number;
  listed: number;
}

interface CdkeyCatalogDbRow {
  fetched_at: number | null;
  updated_at_text: string;
  page_url: string;
  url: string;
  last_attempt_at: number | null;
  last_error: string | null;
}

interface UsedCdkeyDbRow {
  code: string;
  used_at: number;
  message: string;
}

export type CodeRequest = { ok: true } | { ok: false; retryAfterSeconds: number };
export type CodeConsumption = 'ok' | 'wrong' | 'expired';

export class Store {
  readonly #db: DatabaseSync;
  readonly #byEmail;
  readonly #byId;
  readonly #insertUser;
  readonly #countUsers;
  readonly #allUsers;
  readonly #insertSession;
  readonly #sessionUser;
  readonly #deleteSession;
  readonly #upsertCode;
  readonly #codeByEmail;
  readonly #bumpCodeAttempts;
  readonly #deleteCode;
  readonly #deleteOldCodes;
  readonly #allGameAccounts;
  readonly #gameAccountById;
  readonly #gameAccountByOpenId;
  readonly #gameAccountBySdkUid;
  readonly #gameAccountByGameUid;
  readonly #insertGameAccount;
  readonly #updateGameAccount;
  readonly #deleteGameAccount;
  readonly #snapshotByAccount;
  readonly #snapshotSelves;
  readonly #upsertSnapshot;
  readonly #updateSnapshotMessages;
  readonly #updateSnapshotPanels;
  readonly #cdkeyRows;
  readonly #cdkeyUnlist;
  readonly #cdkeyUpsert;
  readonly #cdkeyCatalog;
  readonly #cdkeyCatalogSave;
  readonly #cdkeyCatalogError;
  readonly #usedCdkeysByAccount;
  readonly #insertUsedCdkey;
  readonly #quickClaimPrefsByAccount;
  readonly #upsertQuickClaimPrefs;

  constructor(options: StoreOptions) {
    this.#db = new DatabaseSync(options.path);
    this.#db.exec('pragma journal_mode = wal');
    this.#db.exec('pragma foreign_keys = on');
    this.#db.exec(`
      create table if not exists users (
        id integer primary key autoincrement,
        email text not null unique,
        name text not null default '',
        password_hash text not null,
        role text not null default 'user',
        created_at integer not null
      );
      create table if not exists sessions (
        token_hash text primary key,
        user_id integer not null references users(id) on delete cascade,
        created_at integer not null
      );
      create table if not exists email_codes (
        email text primary key,
        code_hash text not null,
        created_at integer not null,
        attempts integer not null default 0,
        last_sent_at integer not null
      );
      create table if not exists game_accounts (
        id integer primary key autoincrement,
        user_id integer not null references users(id) on delete cascade,
        open_id text not null unique,
        url text not null default '',
        uid text not null default '',
        sid text not null default '',
        server_id integer,
        flow_type integer,
        registered integer,
        logged_in_at integer,
        xsdk_uid text not null default '',
        xsdk_token text not null default '',
        name text not null default '',
        login_name text not null default '',
        wx_open_id text,
        account_type text not null default '',
        new_account integer,
        device_id text not null default '',
        created_at integer not null,
        updated_at integer not null
      );
      create table if not exists player_snapshots (
        account_id integer primary key references game_accounts(id) on delete cascade,
        index_json text not null default '',
        friend_json text not null default '{}',
        messages_json text not null default '[]',
        panels_json text not null default '{}',
        updated_at integer not null
      );
      create table if not exists cdkeys (
        code text primary key,
        data_json text not null,
        first_seen_at integer not null,
        last_seen_at integer not null,
        listed integer not null default 1
      );
      create table if not exists cdkey_catalog (
        id integer primary key check (id = 1),
        fetched_at integer,
        updated_at_text text not null default '',
        page_url text not null default '',
        url text not null default '',
        last_attempt_at integer,
        last_error text
      );
      create table if not exists game_account_cdkeys (
        account_id integer not null references game_accounts(id) on delete cascade,
        code text not null,
        used_at integer not null,
        message text not null default '',
        primary key (account_id, code)
      );
      create table if not exists game_account_quick_claim_preferences (
        account_id integer primary key references game_accounts(id) on delete cascade,
        prefs_json text not null default '{}'
      );
    `);
    // 在这些列存在之前创建的表会在原表中补上缺少的列
    const columns = new Set(
      (this.#db.prepare('pragma table_info(game_accounts)').all() as Array<{ name: string }>).map(
        (column) => column.name,
      ),
    );
    if (!columns.has('device_id'))
      this.#db.exec("alter table game_accounts add column device_id text not null default ''");
    if (!columns.has('xsdk_token'))
      this.#db.exec("alter table game_accounts add column xsdk_token text not null default ''");
    if (!columns.has('new_account')) this.#db.exec('alter table game_accounts add column new_account integer');
    const snapshotColumns = new Set(
      (this.#db.prepare('pragma table_info(player_snapshots)').all() as Array<{ name: string }>).map(
        (column) => column.name,
      ),
    );
    if (!snapshotColumns.has('panels_json'))
      this.#db.exec("alter table player_snapshots add column panels_json text not null default '{}'");
    this.#byEmail = this.#db.prepare('select * from users where email = ?');
    this.#byId = this.#db.prepare('select id, email, name, role, created_at from users where id = ?');
    this.#insertUser = this.#db.prepare(
      'insert into users (email, name, password_hash, role, created_at) values (?, ?, ?, ?, ?)',
    );
    this.#countUsers = this.#db.prepare('select count(*) as n from users');
    this.#allUsers = this.#db.prepare('select id, email, name, role, created_at from users order by id');
    this.#insertSession = this.#db.prepare('insert into sessions (token_hash, user_id, created_at) values (?, ?, ?)');
    this.#sessionUser = this.#db.prepare(
      `select u.id, u.email, u.name, u.role, u.created_at
       from sessions s join users u on u.id = s.user_id
       where s.token_hash = ?`,
    );
    this.#deleteSession = this.#db.prepare('delete from sessions where token_hash = ?');
    this.#upsertCode = this.#db.prepare(`
      insert into email_codes (email, code_hash, created_at, attempts, last_sent_at)
      values (?, ?, ?, 0, ?)
      on conflict(email) do update set
        code_hash = excluded.code_hash,
        created_at = excluded.created_at,
        attempts = 0,
        last_sent_at = excluded.last_sent_at
    `);
    this.#codeByEmail = this.#db.prepare(
      'select code_hash, created_at, attempts, last_sent_at from email_codes where email = ?',
    );
    this.#bumpCodeAttempts = this.#db.prepare('update email_codes set attempts = attempts + 1 where email = ?');
    this.#deleteCode = this.#db.prepare('delete from email_codes where email = ?');
    this.#deleteOldCodes = this.#db.prepare('delete from email_codes where created_at < ?');
    this.#allGameAccounts = this.#db.prepare('select * from game_accounts order by id');
    this.#gameAccountById = this.#db.prepare('select * from game_accounts where id = ?');
    this.#gameAccountByOpenId = this.#db.prepare('select * from game_accounts where open_id = ?');
    this.#gameAccountBySdkUid = this.#db.prepare("select * from game_accounts where xsdk_uid = ? and xsdk_uid <> ''");
    // 账号还没有 SDK uid 之前的行通过游戏 uid 来识别
    this.#gameAccountByGameUid = this.#db.prepare("select * from game_accounts where uid = ? and xsdk_uid = ''");
    this.#insertGameAccount = this.#db.prepare(`
      insert into game_accounts (
        user_id, open_id, url, uid, sid, server_id, flow_type, registered, logged_in_at,
        device_id, xsdk_uid, xsdk_token, name, login_name, wx_open_id, account_type, new_account,
        created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.#updateGameAccount = this.#db.prepare(`
      update game_accounts set
        open_id = ?, url = ?, uid = ?, sid = ?, server_id = ?, flow_type = ?, registered = ?, logged_in_at = ?,
        device_id = ?, xsdk_uid = ?, xsdk_token = ?, name = ?, login_name = ?, wx_open_id = ?,
        account_type = ?, new_account = ?, updated_at = ?
      where id = ?
    `);
    this.#deleteGameAccount = this.#db.prepare('delete from game_accounts where id = ?');
    this.#snapshotByAccount = this.#db.prepare('select * from player_snapshots where account_id = ?');
    this.#upsertSnapshot = this.#db.prepare(`
      insert into player_snapshots (account_id, index_json, friend_json, messages_json, panels_json, updated_at)
      values (?, ?, ?, ?, ?, ?)
      on conflict(account_id) do update set
        index_json = excluded.index_json,
        friend_json = excluded.friend_json,
        messages_json = excluded.messages_json,
        panels_json = excluded.panels_json,
        updated_at = excluded.updated_at
    `);
    this.#updateSnapshotMessages = this.#db.prepare(
      'update player_snapshots set messages_json = ?, updated_at = ? where account_id = ?',
    );
    this.#updateSnapshotPanels = this.#db.prepare(
      'update player_snapshots set panels_json = ?, updated_at = ? where account_id = ?',
    );
    this.#snapshotSelves = this.#db.prepare('select account_id, friend_json from player_snapshots');
    this.#cdkeyRows = this.#db.prepare(
      'select code, data_json, first_seen_at, last_seen_at, listed from cdkeys order by first_seen_at, code',
    );
    this.#cdkeyUnlist = this.#db.prepare('update cdkeys set listed = 0');
    this.#cdkeyUpsert = this.#db.prepare(`
      insert into cdkeys (code, data_json, first_seen_at, last_seen_at, listed)
      values (?, ?, ?, ?, 1)
      on conflict(code) do update set
        data_json = excluded.data_json,
        last_seen_at = excluded.last_seen_at,
        listed = 1
    `);
    this.#cdkeyCatalog = this.#db.prepare(
      'select fetched_at, updated_at_text, page_url, url, last_attempt_at, last_error from cdkey_catalog where id = 1',
    );
    this.#cdkeyCatalogSave = this.#db.prepare(`
      insert into cdkey_catalog (id, fetched_at, updated_at_text, page_url, url, last_attempt_at, last_error)
      values (1, ?, ?, ?, ?, ?, null)
      on conflict(id) do update set
        fetched_at = excluded.fetched_at,
        updated_at_text = excluded.updated_at_text,
        page_url = excluded.page_url,
        url = excluded.url,
        last_attempt_at = excluded.last_attempt_at,
        last_error = null
    `);
    this.#cdkeyCatalogError = this.#db.prepare(`
      insert into cdkey_catalog (id, last_attempt_at, last_error)
      values (1, ?, ?)
      on conflict(id) do update set
        last_attempt_at = excluded.last_attempt_at,
        last_error = excluded.last_error
    `);
    this.#usedCdkeysByAccount = this.#db.prepare(
      'select code, used_at, message from game_account_cdkeys where account_id = ? order by used_at desc, code',
    );
    this.#insertUsedCdkey = this.#db.prepare(
      'insert into game_account_cdkeys (account_id, code, used_at, message) values (?, ?, ?, ?) on conflict(account_id, code) do nothing',
    );
    this.#quickClaimPrefsByAccount = this.#db.prepare(
      'select prefs_json from game_account_quick_claim_preferences where account_id = ?',
    );
    this.#upsertQuickClaimPrefs = this.#db.prepare(`
      insert into game_account_quick_claim_preferences (account_id, prefs_json)
      values (?, ?)
      on conflict(account_id) do update set prefs_json = excluded.prefs_json
    `);
    // 2026-12-28 之前重新扫码产生的行是同一账号在不同 open_ids 下的多个行：
    // 一次性将它们合并为一行（user_version 0 → 1），然后删除唯一索引，
    // 以便同一 SDK 账号可以用自己的设备 id 再次添加
    this.mergeDuplicateGameAccounts();
    this.#db.exec('drop index if exists game_accounts_sdk_uid');
    this.#db.exec("create index if not exists game_accounts_sdk_uid on game_accounts(xsdk_uid) where xsdk_uid <> ''");
    this.#db.exec('pragma user_version = 1');
  }

  close(): void {
    this.#db.close();
  }

  /** 具有该（已小写化的）邮箱的用户，包含哈希——用于登录校验。 */
  userByEmail(email: string): StoredUser | undefined {
    return this.#stored(this.#byEmail.get(email) as UserRow | undefined);
  }

  userById(id: number): User | undefined {
    const row = this.#byId.get(id) as Omit<UserRow, 'password_hash'> | undefined;
    return row === undefined ? undefined : this.#public(row as UserRow);
  }

  users(): User[] {
    return (this.#allUsers.all() as Array<Omit<UserRow, 'password_hash'>>).map((row) => this.#public(row as UserRow));
  }

  userCount(): number {
    const row = this.#countUsers.get() as { n: number | bigint };
    return Number(row.n);
  }

  /**
   * 账号策略集中在一处：配置的管理员邮箱优先，否则有史以来注册的第一个用户
   * 成为管理员，之后注册的所有人都是普通用户。
   */
  roleFor(email: string, adminEmail: string | undefined): UserRole {
    if (adminEmail !== undefined) return email === adminEmail ? 'admin' : 'user';
    return this.userCount() === 0 ? 'admin' : 'user';
  }

  /** 插入该行并返回公开用户：哈希只会为登录而读回。 */
  createUser(input: { email: string; name: string; passwordHash: string; role: UserRole; now: number }): User {
    const result = this.#insertUser.run(input.email, input.name, input.passwordHash, input.role, input.now);
    const user = this.userById(Number(result.lastInsertRowid));
    if (user === undefined) throw new Error(`user row vanished after insert (id ${result.lastInsertRowid})`);
    return user;
  }

  createSession(input: { tokenHash: string; userId: number; now: number }): void {
    this.#insertSession.run(input.tokenHash, input.userId, input.now);
  }

  /** 会话令牌（通过其哈希）所属的用户。 */
  userByTokenHash(tokenHash: string): User | undefined {
    const row = this.#sessionUser.get(tokenHash) as Omit<UserRow, 'password_hash'> | undefined;
    return row === undefined ? undefined : this.#public(row as UserRow);
  }

  deleteSession(tokenHash: string): void {
    this.#deleteSession.run(tokenHash);
  }

  /**
   * 为该邮箱生成新验证码，遵守重发冷却时间。作为副作用会清理旧验证码——
   * 对最多只有几行的表来说，每个请求一次廉价的 `delete` 就足够了。
   */
  requestCode(input: { email: string; codeHash: string; now: number }): CodeRequest {
    this.#deleteOldCodes.run(input.now - CODE_TTL_SECONDS * 1000);
    const row = this.#codeByEmail.get(input.email) as CodeRow | undefined;
    if (row !== undefined) {
      const elapsedSeconds = Math.floor((input.now - row.last_sent_at) / 1000);
      if (elapsedSeconds < CODE_RESEND_AFTER_SECONDS) {
        return { ok: false, retryAfterSeconds: CODE_RESEND_AFTER_SECONDS - elapsedSeconds };
      }
    }
    this.#upsertCode.run(input.email, input.codeHash, input.now, input.now);
    return { ok: true };
  }

  /**
   * 将验证码与待验证的那个比对。错误会消耗一次尝试机会；最后一次尝试用完
   * 后该行被删除，因此下次重试会要求新的验证码。
   */
  consumeCode(input: { email: string; codeHash: string; now: number }): CodeConsumption {
    const row = this.#codeByEmail.get(input.email) as CodeRow | undefined;
    if (row === undefined || input.now - row.created_at > CODE_TTL_SECONDS * 1000) {
      this.#deleteCode.run(input.email);
      return 'expired';
    }
    if (row.code_hash === input.codeHash) {
      this.#deleteCode.run(input.email);
      return 'ok';
    }
    if (row.attempts + 1 >= CODE_MAX_ATTEMPTS) this.#deleteCode.run(input.email);
    else this.#bumpCodeAttempts.run(input.email);
    return 'wrong';
  }

  gameAccounts(): GameAccountRow[] {
    return (this.#allGameAccounts.all() as unknown as GameAccountDbRow[]).map((row) => this.#gameRow(row));
  }

  gameAccount(id: number): GameAccountRow | undefined {
    const row = this.#gameAccountById.get(id) as GameAccountDbRow | undefined;
    return row === undefined ? undefined : this.#gameRow(row);
  }

  gameAccountByOpenId(openId: string): GameAccountRow | undefined {
    const row = this.#gameAccountByOpenId.get(openId) as GameAccountDbRow | undefined;
    return row === undefined ? undefined : this.#gameRow(row);
  }

  /**
   * 通过仅有的身份字段查找 UG SDK 用户的旧行，仅供一次性去重迁移使用。
   * 现在两行可以共享一个 `xsdk_uid`（两台设备），因此常规调用方改为按 id
   * 定位账号。
   */
  gameAccountByIdentity(xsdkUid: string, gameUid: string): GameAccountRow | undefined {
    if (xsdkUid !== '') {
      const bySdk = this.#gameAccountBySdkUid.get(xsdkUid) as GameAccountDbRow | undefined;
      if (bySdk !== undefined) return this.#gameRow(bySdk);
    }
    if (gameUid !== '') {
      const byUid = this.#gameAccountByGameUid.get(gameUid) as GameAccountDbRow | undefined;
      if (byUid !== undefined) return this.#gameRow(byUid);
    }
    return undefined;
  }

  /**
   * 一次性迁移：本控制台曾用 `open_id` 来区分这些行，而服务端每次登录都会更新
   * `open_id`，因此在 2026-12-28 之前重新扫码会多生成一行。按身份（SDK uid，否则
   * 游戏 uid）保留最旧的一行及其 id 和所有者；最新登录的凭据和最新快照移到它
   * 上面，其余行删除。当存储打开一个仍带有旧 `xsdk_uid` 唯一索引的数据库时运行
   * 一次（user_version 0 → 1）；返回删除的行数。
   */
  mergeDuplicateGameAccounts(): number {
    const version = Number(
      (this.#db.prepare('pragma user_version').get() as { user_version: number | bigint }).user_version,
    );
    if (version >= 1) return 0;
    const groups = new Map<string, GameAccountDbRow[]>();
    for (const row of this.#allGameAccounts.all() as unknown as GameAccountDbRow[]) {
      const key = row.xsdk_uid !== '' ? `sdk:${row.xsdk_uid}` : row.uid !== '' ? `uid:${row.uid}` : `id:${row.id}`;
      const group = groups.get(key);
      if (group === undefined) groups.set(key, [row]);
      else group.push(row);
    }
    const snapshotTime = this.#db.prepare('select updated_at from player_snapshots where account_id = ?');
    const moveSnapshot = this.#db.prepare(`
      insert into player_snapshots (account_id, index_json, friend_json, messages_json, panels_json, updated_at)
      select :keeper, index_json, friend_json, messages_json, panels_json, updated_at from player_snapshots where account_id = :other
      on conflict(account_id) do update set
        index_json = excluded.index_json,
        friend_json = excluded.friend_json,
        messages_json = excluded.messages_json,
        panels_json = excluded.panels_json,
        updated_at = excluded.updated_at
      where excluded.updated_at > player_snapshots.updated_at
    `);
    const timeOf = (accountId: number): number =>
      Number((snapshotTime.get(accountId) as { updated_at: number } | undefined)?.updated_at ?? 0);
    let removed = 0;
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const [keeper, ...others] = [...group].sort((a, b) => Number(a.id) - Number(b.id));
      if (keeper === undefined) continue;
      const newest = this.#gameRow(
        [...group].reduce((best, row) => (Number(row.updated_at) > Number(best.updated_at) ? row : best)),
      );
      // 组内最新的快照最终落到保留行上（`open_id` 唯一，所以先删除其它行）
      for (const row of [...others].sort((a, b) => timeOf(Number(a.id)) - timeOf(Number(b.id)))) {
        moveSnapshot.run({ keeper: keeper.id, other: Number(row.id) });
      }
      for (const row of others) {
        this.#deleteGameAccount.run(row.id);
        removed += 1;
      }
      this.#updateGameAccount.run(
        newest.openId,
        newest.url,
        newest.uid,
        newest.sid,
        newest.serverId,
        newest.flowType,
        newest.registered,
        newest.loggedInAt,
        newest.deviceId,
        newest.xsdkUid,
        newest.xsdkToken,
        newest.name,
        newest.loginName,
        newest.wxOpenId,
        newest.accountType,
        newest.newAccount,
        newest.updatedAt,
        keeper.id,
      );
    }
    return removed;
  }

  createGameAccount(input: NewGameAccount): GameAccountRow {
    const result = this.#insertGameAccount.run(
      input.userId,
      input.openId,
      input.url,
      input.uid,
      input.sid,
      input.serverId,
      input.flowType,
      input.registered,
      input.loggedInAt,
      input.deviceId,
      input.xsdkUid,
      input.xsdkToken,
      input.name,
      input.loginName,
      input.wxOpenId,
      input.accountType,
      input.newAccount,
      input.now,
      input.now,
    );
    const account = this.gameAccount(Number(result.lastInsertRowid));
    if (account === undefined) throw new Error(`game account row vanished after insert (id ${result.lastInsertRowid})`);
    return account;
  }

  updateGameAccount(id: number, input: GameAccountUpdate): void {
    this.#updateGameAccount.run(
      input.openId,
      input.url,
      input.uid,
      input.sid,
      input.serverId,
      input.flowType,
      input.registered,
      input.loggedInAt,
      input.deviceId,
      input.xsdkUid,
      input.xsdkToken,
      input.name,
      input.loginName,
      input.wxOpenId,
      input.accountType,
      input.newAccount,
      input.now,
      id,
    );
  }

  deleteGameAccount(id: number): void {
    this.#deleteGameAccount.run(id);
  }

  /** 该账号保存的快速领取偏好 JSON；没有保存过时返回 undefined。 */
  quickClaimPrefsJson(accountId: number): string | undefined {
    const row = this.#quickClaimPrefsByAccount.get(accountId) as { prefs_json: string } | undefined;
    return row?.prefs_json;
  }

  saveQuickClaimPrefsJson(accountId: number, prefsJson: string): void {
    this.#upsertQuickClaimPrefs.run(accountId, prefsJson);
  }

  /** 新的 index；省略 `panelsJson` 时保留现有面板。 */
  saveSnapshot(input: {
    accountId: number;
    indexJson: string;
    friendJson: string;
    messagesJson: string;
    panelsJson?: string;
    updatedAt: number;
  }): void {
    const panelsJson = input.panelsJson ?? this.snapshot(input.accountId)?.panelsJson ?? '{}';
    this.#upsertSnapshot.run(
      input.accountId,
      input.indexJson,
      input.friendJson,
      input.messagesJson,
      panelsJson,
      input.updatedAt,
    );
  }

  snapshot(accountId: number): PlayerSnapshot | undefined {
    const row = this.#snapshotByAccount.get(accountId) as
      | {
          account_id: number;
          index_json: string;
          friend_json: string;
          messages_json: string;
          panels_json?: string;
          updated_at: number;
        }
      | undefined;
    if (row === undefined) return undefined;
    return {
      accountId: Number(row.account_id),
      indexJson: row.index_json,
      friendJson: row.friend_json,
      messagesJson: row.messages_json,
      panelsJson: row.panels_json ?? '{}',
      updatedAt: Number(row.updated_at),
    };
  }

  /** 心跳带来了新的 `sysMsgs`：只更新现有快照的消息。 */
  saveSnapshotMessages(accountId: number, messagesJson: string, updatedAt: number): void {
    this.#updateSnapshotMessages.run(messagesJson, updatedAt, accountId);
  }

  /** 面板已被请求（或在领取后更新）：只更新这些面板。 */
  saveSnapshotPanels(accountId: number, panelsJson: string, updatedAt: number): void {
    this.#updateSnapshotPanels.run(panelsJson, updatedAt, accountId);
  }

  /**
   * 保存一次公开列表的成功抓取：来源列出的每个兑换码都 upsert
   * （已知的保留 `first_seen_at`），不再列出的兑换码留在表中作为历史并置
   * `listed = 0`，目录元数据记录抓取时间。
   */
  saveCdkeyFetch(input: SaveCdkeyFetchInput): void {
    this.#db.exec('begin immediate');
    try {
      this.#cdkeyUnlist.run();
      for (const code of input.codes) {
        this.#cdkeyUpsert.run(code.code, JSON.stringify(code), input.fetchedAt, input.fetchedAt);
      }
      this.#cdkeyCatalogSave.run(input.fetchedAt, input.updatedAt, input.pageUrl, input.url, input.attemptAt);
      this.#db.exec('commit');
    } catch (err) {
      this.#db.exec('rollback');
      throw err;
    }
  }

  /** 最近一次抓取失败：保留已存储的兑换码和元数据，记录失败原因。 */
  saveCdkeyFetchError(input: { attemptAt: number; error: string }): void {
    this.#cdkeyCatalogError.run(input.attemptAt, input.error);
  }

  cdkeyCatalog(): CdkeyCatalogRow {
    const row = this.#cdkeyCatalog.get() as CdkeyCatalogDbRow | undefined;
    if (row === undefined) return { updatedAtText: '', pageUrl: '', url: '' };
    return {
      ...(row.fetched_at === null ? {} : { fetchedAt: Number(row.fetched_at) }),
      updatedAtText: row.updated_at_text,
      pageUrl: row.page_url,
      url: row.url,
      ...(row.last_attempt_at === null ? {} : { lastAttemptAt: Number(row.last_attempt_at) }),
      ...(row.last_error === null ? {} : { lastError: row.last_error }),
    };
  }

  cdkeyRows(): StoredCdkeyRow[] {
    return (this.#cdkeyRows.all() as unknown as CdkeyDbRow[]).map((row) => ({
      code: row.code,
      dataJson: row.data_json,
      firstSeenAt: Number(row.first_seen_at),
      lastSeenAt: Number(row.last_seen_at),
      listed: Number(row.listed) === 1,
    }));
  }

  /** 此游戏账号成功兑换过的兑换码，最新的在前。 */
  usedCdkeys(accountId: number): UsedCdkeyRow[] {
    return (this.#usedCdkeysByAccount.all(accountId) as unknown as UsedCdkeyDbRow[]).map((row) => ({
      code: row.code,
      usedAt: Number(row.used_at),
      message: row.message,
    }));
  }

  /** 记录一次成功兑换；对同一账号和兑换码重复调用会保留第一次的记录。 */
  markCdkeyUsed(input: { accountId: number; code: string; usedAt: number; message?: string }): boolean {
    const result = this.#insertUsedCdkey.run(input.accountId, input.code, input.usedAt, input.message ?? '');
    return Number(result.changes) > 0;
  }

  /** 每个有快照的账号的游戏内昵称（`friendJson.nick`），按账号 id 索引。 */
  playerNicknames(): Map<number, string> {
    const names = new Map<number, string>();
    for (const row of this.#snapshotSelves.all() as Array<{ account_id: number; friend_json: string }>) {
      try {
        const nick = (JSON.parse(row.friend_json) as { nick?: unknown }).nick;
        if (typeof nick === 'string' && nick !== '') names.set(Number(row.account_id), nick);
      } catch {
        // 没有可读自己条目的快照没有昵称可展示
      }
    }
    return names;
  }

  #stored(row: UserRow | undefined): StoredUser | undefined {
    if (row === undefined) return undefined;
    return { ...this.#public(row), passwordHash: row.password_hash };
  }

  #public(row: UserRow): User {
    return {
      id: Number(row.id),
      email: row.email,
      name: row.name,
      role: row.role as UserRole,
      createdAt: Number(row.created_at),
    };
  }

  #gameRow(row: GameAccountDbRow): GameAccountRow {
    const nullable = (value: number | null): number | null => (value === null ? null : Number(value));
    return {
      id: Number(row.id),
      userId: Number(row.user_id),
      openId: row.open_id,
      url: row.url,
      uid: row.uid,
      sid: row.sid,
      serverId: nullable(row.server_id),
      flowType: nullable(row.flow_type),
      registered: nullable(row.registered),
      loggedInAt: nullable(row.logged_in_at),
      deviceId: row.device_id,
      xsdkUid: row.xsdk_uid,
      xsdkToken: row.xsdk_token,
      name: row.name,
      loginName: row.login_name,
      wxOpenId: row.wx_open_id,
      accountType: row.account_type,
      newAccount: nullable(row.new_account),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }
}
