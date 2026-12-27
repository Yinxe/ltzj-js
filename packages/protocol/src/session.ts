// `uid` and `sid` of `DownCmdLogin`: `RequestDataBase.uid / .sid`, copied into every request head.
// The client keeps them in memory only; callers that need them across processes (the web console)
// store `SessionData` in their own database and hand it back through the constructor.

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

  constructor(data: SessionData = {}) {
    this.data = data;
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
}
