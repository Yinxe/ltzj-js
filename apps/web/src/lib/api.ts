// The API as typed functions: one place that knows the paths, the shared types and what an error
// answer looks like. Pages never call fetch() directly.

import type { EchoEventData, EchoInput, Health, ServerEvent, Zones } from '@shared/schemas';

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
};
