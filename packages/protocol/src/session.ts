// `uid` and `sid` of `DownCmdLogin`: `RequestDataBase.uid / .sid`, copied into every request head.
// The client keeps them in memory only; this class can also persist them, for a CLI that logs in
// once and sends further requests in later processes.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface SessionData {
  /** Zone url the session belongs to. */
  url?: string;
  uid?: string;
  sid?: string;
  /** What `UpCmdLogin` was sent with, needed to open a new front connection. */
  openId?: string;
  serverId?: number;
  flowType?: number;
  registered?: boolean;
  loggedInAt?: number;
}

export interface LoginCredentials {
  uid: string;
  sid: string;
  openId?: string;
  serverId?: number;
  flowType?: number;
  registered?: boolean;
}

export class Session {
  data: SessionData;
  /** The file `load()` read, `save()` writes back to unless told otherwise. */
  path?: string;

  constructor(data: SessionData = {}, path?: string) {
    this.data = data;
    this.path = path;
  }

  get uid(): string {
    return this.data.uid ?? '';
  }

  get sid(): string {
    return this.data.sid ?? '';
  }

  get openId(): string {
    return this.data.openId ?? '';
  }

  get url(): string | undefined {
    return this.data.url;
  }

  /** `RequestDataBase.uid` and `.sid` are set: what `DownCmdLogin` leaves behind. */
  get isLoggedIn(): boolean {
    return this.uid !== '' && this.sid !== '';
  }

  setLogin(credentials: LoginCredentials, now: number = Date.now()): void {
    this.data = {
      ...this.data,
      uid: credentials.uid,
      sid: credentials.sid,
      openId: credentials.openId ?? this.data.openId,
      serverId: credentials.serverId,
      flowType: credentials.flowType,
      registered: credentials.registered,
      loggedInAt: now,
    };
  }

  /** The client's logout: SDK logout and restart, nothing kept. */
  clear(): void {
    this.data = {};
  }

  /** Writes the session file with owner-only permissions: it holds `uid` and `sid`. */
  save(file: string | undefined = this.path): void {
    if (file === undefined) throw new Error('no session file: pass a path or load() the session from one');
    file = path.resolve(file);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, `${JSON.stringify(this.data, null, 1)}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);
  }

  /** An empty session for a missing file; a corrupt file is an error rather than a silent re-login. */
  static load(path: string): Session {
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return new Session({}, path);
      throw err;
    }
    const data: unknown = JSON.parse(text);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error(`${path} is not a session file`);
    }
    return new Session(data as SessionData, path);
  }
}
