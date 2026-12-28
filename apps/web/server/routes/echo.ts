// `POST /api/echo`: the example of a request body that is validated before anything is done with it.
// What arrives is told to admins on `/api/events`, and given back to the one that sent it.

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
      // a body that is not JSON at all is the client's mistake, not an internal error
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
