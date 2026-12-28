// The server-sent event streams. `GET /api/events` is the full server stream for admins (every API
// request, echo, QR progress, account change and game log). `GET /api/game/events` is the stream a
// signed-in console user's game pages hold open: only events owned by that user's accounts, and
// its connection is what keeps their online accounts alive (presence).

import { type Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { ApiError, ServerEvent } from '../../shared/schemas.ts';
import type { EventBus } from '../events.ts';
import type { AppEnv } from '../middleware.ts';

/** A comment every this many ms, so that proxies do not close an idle stream. */
export const KEEPALIVE_MS = 15_000;

/** What the browser last received; 0 for a first connection. */
export function lastEventId(c: Context): number {
  const id = Number(c.req.header('Last-Event-ID'));
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

/** Like `stream.sleep`, but a keep-alive that is waiting does not hold a process up by itself. */
function idle(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    (timer as { unref?: () => void }).unref?.();
  });
}

/**
 * Opens the SSE stream for `user`, keeping their presence; `ownerId` set limits the events to the
 * ones that belong to that user (the game stream), otherwise every event goes out (admin stream).
 */
function streamEvents(c: Context<AppEnv>, bus: EventBus, userId: number, ownerId?: number) {
  return streamSSE(c, async (stream) => {
    const send = (event: ServerEvent): void => {
      // the listener is called synchronously; a closed stream only logs at most once
      stream.writeSSE({ event: event.kind, id: String(event.id), data: JSON.stringify(event) }).catch(() => undefined);
    };
    const filter = ownerId === undefined ? undefined : (event: ServerEvent) => event.ownerId === ownerId;
    const stop = bus.subscribe(send, lastEventId(c), userId, filter);
    stream.onAbort(stop);
    await stream.writeSSE({ event: 'ready', data: JSON.stringify({ listeners: bus.listenerCount }) });
    while (!stream.aborted) {
      await idle(KEEPALIVE_MS);
      if (stream.aborted) break;
      await stream.write(': keep-alive\n\n').catch(() => undefined);
    }
    stop();
  });
}

/** `GET /api/events`: the whole server stream, for admins only. */
export function eventsRoute(bus: EventBus): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/', (c) => {
    const user = c.get('user');
    if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
    if (user.role !== 'admin') return c.json<ApiError>({ error: '需要管理员角色' }, 403);
    return streamEvents(c, bus, user.id);
  });
}

/** `GET /api/game/events`: any signed-in user's own game events, and their presence stream. */
export function gameEventsRoute(bus: EventBus): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/', (c) => {
    const user = c.get('user');
    if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
    return streamEvents(c, bus, user.id, user.id);
  });
}
