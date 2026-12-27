// The API as typed functions: one place that knows the paths, the shared types and what an error
// answer looks like. Pages never call fetch() directly.

import type {
  AuthResult,
  EchoEventData,
  EchoInput,
  Health,
  LoginInput,
  MeResult,
  RegisterInput,
  RequestCodeResult,
  ServerEvent,
  User,
  UsersResult,
  Zones,
} from '@shared/schemas';

/** What the server answers when a request is not OK: the `{ error, issues? }` of shared/schemas.ts. */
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
  zones: (): Promise<Zones> => request<Zones>('/api/zones'),
  echo: async (input: EchoInput): Promise<ServerEvent<EchoEventData>> => {
    const body = await request<{ ok: true; event: ServerEvent<EchoEventData> }>('/api/echo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return body.event;
  },
  auth: {
    /** `null` when there is no session — the 401 is an expected answer here, not a failure. */
    me: async (): Promise<User | null> => {
      try {
        return (await request<MeResult>('/api/auth/me')).user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    requestCode: (email: string): Promise<RequestCodeResult> => postJson('/api/auth/request-code', { email }),
    register: async (input: RegisterInput): Promise<User> => (await postJson<AuthResult>('/api/auth/register', input)).user,
    login: async (input: LoginInput): Promise<User> => (await postJson<AuthResult>('/api/auth/login', input)).user,
    logout: (): Promise<{ ok: true }> => postJson('/api/auth/logout', undefined),
  },
  admin: {
    users: async (): Promise<User[]> => (await request<UsersResult>('/api/admin/users')).users,
  },
};
