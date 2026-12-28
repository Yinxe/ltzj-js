// `DownCmdLogin` 的 `uid` 和 `sid`：即 `RequestDataBase.uid / .sid`，会复制到每个请求头中。
// 客户端只在内存中保存它们；需要在进程间保留的调用方（Web 控制台）将 `SessionData`
// 存入自己的数据库，并通过构造函数传回。

export interface SessionData {
  /** 会话所属的区服 url。 */
  url?: string;
  uid?: string;
  sid?: string;
  /** 发送 `UpCmdLogin` 时使用的参数，打开新的前置连接需要它们。 */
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

  /** `RequestDataBase.uid` 与 `.sid` 已设置：即 `DownCmdLogin` 留下的内容。 */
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

  /** 客户端的登出：SDK 登出并重启，不保留任何内容。 */
  clear(): void {
    this.data = {};
  }
}
