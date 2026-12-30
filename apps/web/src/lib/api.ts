// 以带类型函数形式提供的 API：集中了解路径、共享类型以及错误
// 应答的结构。页面从不直接调用 fetch()。

import type {
  AccountCdkeyRedeemResult,
  AccountCdkeys,
  AccountDetail,
  AccountGuild,
  AccountEquipment,
  AccountSweep,
  AuthResult,
  ClaimInput,
  ClaimResult,
  EchoEventData,
  EchoInput,
  GameAccount,
  GameAccountsResult,
  GameLogEntry,
  GameLogsResult,
  GameNotices,
  GameVersion,
  GameVersionCheck,
  HotUpdateStatus,
  GuildActionInput,
  GuildActionOutcome,
  Health,
  LoginInput,
  MeResult,
  QrResult,
  QrState,
  QuickClaimPreferences,
  QuickClaimResult,
  RedeemCdkeysInput,
  RegisterInput,
  RequestCodeResult,
  ServerEvent,
  EquipmentActionInput,
  EquipmentActionOutcome,
  SweepActionInput,
  SweepActionOutcome,
  User,
  UsersResult,
} from '@shared/schemas';

/** 请求失败时服务器的应答：shared/schemas.ts 中的 `{ error, issues? }`。 */
export class ApiError extends Error {
  readonly status: number;
  readonly issues?: unknown[];

  constructor(status: number, body: { error?: string; issues?: unknown[] }) {
    super(body.error ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.issues = body.issues;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (err) {
    throw new Error(`网络错误：${String(err)}`);
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw new ApiError(response.status, (body ?? {}) as { error?: string; issues?: unknown[] });
  return body as T;
}

function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export const api = {
  health: (): Promise<Health> => request<Health>('/api/health'),
  echo: async (input: EchoInput): Promise<ServerEvent<EchoEventData>> => {
    const body = await request<{ ok: true; event: ServerEvent<EchoEventData> }>('/api/echo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return body.event;
  },
  auth: {
    /** 没有会话时为 `null` —— 此处的 401 是预期应答，而非失败。 */
    me: async (): Promise<User | null> => {
      try {
        return (await request<MeResult>('/api/auth/me')).user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    requestCode: (email: string): Promise<RequestCodeResult> => postJson('/api/auth/request-code', { email }),
    register: async (input: RegisterInput): Promise<User> =>
      (await postJson<AuthResult>('/api/auth/register', input)).user,
    login: async (input: LoginInput): Promise<User> => (await postJson<AuthResult>('/api/auth/login', input)).user,
    logout: (): Promise<{ ok: true }> => postJson('/api/auth/logout', undefined),
  },
  admin: {
    users: async (): Promise<User[]> => (await request<UsersResult>('/api/admin/users')).users,
  },
  game: {
    notices: (): Promise<GameNotices> => request<GameNotices>('/api/game/notices'),
    version: (): Promise<GameVersion> => request<GameVersion>('/api/game/version'),
    versionCheck: (): Promise<GameVersionCheck> => request<GameVersionCheck>('/api/game/version/check'),
    hotUpdate: (): Promise<HotUpdateStatus> => request<HotUpdateStatus>('/api/game/hot-update'),
    applyHotUpdate: (): Promise<HotUpdateStatus> => postJson<HotUpdateStatus>('/api/game/hot-update/apply', undefined),
    accounts: async (): Promise<GameAccount[]> => (await request<GameAccountsResult>('/api/game/accounts')).accounts,
    startQr: async (): Promise<QrState> => (await postJson<QrResult>('/api/game/qr', undefined)).qr,
    startRelogin: async (id: number): Promise<QrState> =>
      (await postJson<QrResult>(`/api/game/accounts/${id}/relogin`, undefined)).qr,
    qr: async (id: string): Promise<QrState> => (await request<QrResult>(`/api/game/qr/${encodeURIComponent(id)}`)).qr,
    cancelQr: (id: string): Promise<{ ok: true }> =>
      request<{ ok: true }>(`/api/game/qr/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    online: async (id: number): Promise<GameAccount> =>
      (await postJson<{ account: GameAccount }>(`/api/game/accounts/${id}/online`, undefined)).account,
    offline: async (id: number): Promise<GameAccount> =>
      (await postJson<{ account: GameAccount }>(`/api/game/accounts/${id}/offline`, undefined)).account,
    remove: (id: number): Promise<{ ok: true }> =>
      request<{ ok: true }>(`/api/game/accounts/${id}`, { method: 'DELETE' }),
    account: (id: number): Promise<AccountDetail> => request<AccountDetail>(`/api/game/accounts/${id}`),
    logs: async (id: number): Promise<GameLogEntry[]> =>
      (await request<GameLogsResult>(`/api/game/accounts/${id}/logs`)).entries,
    refreshAccount: (id: number): Promise<AccountDetail> =>
      postJson<AccountDetail>(`/api/game/accounts/${id}/refresh`, undefined),
    claim: (id: number, input: ClaimInput): Promise<ClaimResult> =>
      postJson<ClaimResult>(`/api/game/accounts/${id}/claim`, input),
    quickClaim: (id: number): Promise<QuickClaimResult> =>
      postJson<QuickClaimResult>(`/api/game/accounts/${id}/quick-claim`, undefined),
    updateQuickClaimPrefs: (id: number, prefs: QuickClaimPreferences): Promise<QuickClaimPreferences> =>
      postJson<QuickClaimPreferences>(`/api/game/accounts/${id}/quick-claim/preferences`, prefs),
    accountCdkeys: (id: number): Promise<AccountCdkeys> => request<AccountCdkeys>(`/api/game/accounts/${id}/cdkeys`),
    redeemCdkeys: (id: number, input: RedeemCdkeysInput): Promise<AccountCdkeyRedeemResult> =>
      postJson<AccountCdkeyRedeemResult>(`/api/game/accounts/${id}/cdkeys/redeem`, input),
    accountGuild: (id: number): Promise<AccountGuild> => request<AccountGuild>(`/api/game/accounts/${id}/guild`),
    refreshGuild: (id: number): Promise<AccountGuild> =>
      postJson<AccountGuild>(`/api/game/accounts/${id}/guild/refresh`, undefined),
    guildAction: (id: number, input: GuildActionInput): Promise<GuildActionOutcome> =>
      postJson<GuildActionOutcome>(`/api/game/accounts/${id}/guild/action`, input),
    accountSweep: (id: number): Promise<AccountSweep> => request<AccountSweep>(`/api/game/accounts/${id}/sweep`),
    sweepAction: (id: number, input: SweepActionInput): Promise<SweepActionOutcome> =>
      postJson<SweepActionOutcome>(`/api/game/accounts/${id}/sweep/action`, input),
    accountEquipment: (id: number): Promise<AccountEquipment> =>
      request<AccountEquipment>(`/api/game/accounts/${id}/equipment`),
    equipmentAction: (id: number, input: EquipmentActionInput): Promise<EquipmentActionOutcome> =>
      postJson<EquipmentActionOutcome>(`/api/game/accounts/${id}/equipment/action`, input),
  },
};
