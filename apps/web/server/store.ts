// The account store: users, sessions and pending verification codes in SQLite (node:sqlite,
// built into Node — nothing to install). Time is always passed in as `now` (Unix ms) so that
// expiry rules can be tested without fake timers.

import { DatabaseSync } from 'node:sqlite';
import type { User, UserRole } from '../shared/schemas.ts';

export interface StoreOptions {
  /** A file path or ':memory:'. */
  path: string;
}

/** A user as the row is stored; the hash never leaves this module's callers. */
export interface StoredUser extends User {
  passwordHash: string;
}

export const CODE_TTL_SECONDS = 10 * 60;
export const CODE_RESEND_AFTER_SECONDS = 60;
export const CODE_MAX_ATTEMPTS = 5;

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

export type CodeRequest = { ok: true } | { ok: false; retryAfterSeconds: number };
export type CodeConsumption = 'ok' | 'wrong' | 'expired';

export class UserStore {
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
    `);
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
    this.#codeByEmail = this.#db.prepare('select code_hash, created_at, attempts, last_sent_at from email_codes where email = ?');
    this.#bumpCodeAttempts = this.#db.prepare('update email_codes set attempts = attempts + 1 where email = ?');
    this.#deleteCode = this.#db.prepare('delete from email_codes where email = ?');
    this.#deleteOldCodes = this.#db.prepare('delete from email_codes where created_at < ?');
  }

  close(): void {
    this.#db.close();
  }

  /** The user with that (already lowercased) email, hash included — for the login check. */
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
   * The account policy in one place: the configured admin email wins, otherwise the first user
   * ever registered becomes the admin, and everyone after that is a regular user.
   */
  roleFor(email: string, adminEmail: string | undefined): UserRole {
    if (adminEmail !== undefined) return email === adminEmail ? 'admin' : 'user';
    return this.userCount() === 0 ? 'admin' : 'user';
  }

  /** Inserts the row and returns the public user: the hash is only ever read back for login. */
  createUser(input: { email: string; name: string; passwordHash: string; role: UserRole; now: number }): User {
    const result = this.#insertUser.run(input.email, input.name, input.passwordHash, input.role, input.now);
    const user = this.userById(Number(result.lastInsertRowid));
    if (user === undefined) throw new Error(`user row vanished after insert (id ${result.lastInsertRowid})`);
    return user;
  }

  createSession(input: { tokenHash: string; userId: number; now: number }): void {
    this.#insertSession.run(input.tokenHash, input.userId, input.now);
  }

  /** The user a session token belongs to, via its hash. */
  userByTokenHash(tokenHash: string): User | undefined {
    const row = this.#sessionUser.get(tokenHash) as Omit<UserRow, 'password_hash'> | undefined;
    return row === undefined ? undefined : this.#public(row as UserRow);
  }

  deleteSession(tokenHash: string): void {
    this.#deleteSession.run(tokenHash);
  }

  /**
   * A new code for that email, honouring the resend cooldown. Old codes are swept as a side
   * effect — one cheap `delete` per request is plenty for a table with at most a few rows.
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
   * Checks a code against the pending one. A wrong one burns one of the attempts; with the last
   * attempt gone the row is deleted, so the next try asks for a fresh code.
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

  #stored(row: UserRow | undefined): StoredUser | undefined {
    if (row === undefined) return undefined;
    return { ...this.#public(row), passwordHash: row.password_hash };
  }

  #public(row: UserRow): User {
    return { id: Number(row.id), email: row.email, name: row.name, role: row.role as UserRole, createdAt: Number(row.created_at) };
  }
}
