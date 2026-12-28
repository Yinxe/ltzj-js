// `POST /api/echo`：请求体在使用前先经校验的示例。收到的内容会通过 `/api/events`
// 告知管理员，并原样回给发送者。

import { Hono } from 'hono';
import { echoInput, type ApiError, type EchoEventData, type ServerEvent } from '../../shared/schemas.ts';
import type { EventBus } from '../events.ts';
import type { AppEnv } from '../middleware.ts';

export function echoRoute(bus: EventBus): Hono<AppEnv> {
  return new Hono<AppEnv>().post('/', async (c) => {
    const user = c.get('user');
    if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
    if (user.role !== 'admin') return c.json<ApiError>({ error: '需要管理员角色' }, 403);
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      // 完全不是 JSON 的请求体是客户端的错误，不是内部错误
      return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
    }
    const parsed = echoInput.safeParse(raw);
    if (!parsed.success) {
      return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
    }
    const event = bus.publish<EchoEventData>('echo', { message: parsed.data.message });
    return c.json<{ ok: true; event: ServerEvent<EchoEventData> }>({ ok: true, event });
  });
}
