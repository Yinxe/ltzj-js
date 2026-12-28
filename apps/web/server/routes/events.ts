// 服务器发送事件流。`GET /api/events` 是管理员的完整服务端流（每次 API 请求、
// echo、扫码进度、账号变化和游戏日志）。`GET /api/game/events` 是已登录控制台用户
// 的游戏页面保持打开的流：只包含属于该用户账号的事件，并且其连接是保持
// 这些在线账号存活（在线状态）的依据。

import { type Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { ApiError, ServerEvent } from '../../shared/schemas.ts';
import type { EventBus } from '../events.ts';
import type { AppEnv } from '../middleware.ts';

/** 每隔这么多毫秒发送一条注释，避免代理关闭空闲流。 */
export const KEEPALIVE_MS = 15_000;

/** 浏览器最后收到的内容；首次连接为 0。 */
export function lastEventId(c: Context): number {
  const id = Number(c.req.header('Last-Event-ID'));
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

/** 类似 `stream.sleep`，但等待中的 keep-alive 不会独自拖住进程。 */
function idle(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    (timer as { unref?: () => void }).unref?.();
  });
}

/**
 * 为用户 `user` 打开 SSE 流并维护其在线状态；设置 `ownerId` 时只发送属于该用户的事件
 * （游戏流），否则发送所有事件（管理员流）。
 */
function streamEvents(c: Context<AppEnv>, bus: EventBus, userId: number, ownerId?: number) {
  return streamSSE(c, async (stream) => {
    const send = (event: ServerEvent): void => {
      // listener 是同步调用的；已关闭的流最多只会记录一次日志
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

/** `GET /api/events`：完整的服务器流，仅管理员可用。 */
export function eventsRoute(bus: EventBus): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/', (c) => {
    const user = c.get('user');
    if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
    if (user.role !== 'admin') return c.json<ApiError>({ error: '需要管理员角色' }, 403);
    return streamEvents(c, bus, user.id);
  });
}

/** `GET /api/game/events`：任意已登录用户自己的游戏事件及其在线状态流。 */
export function gameEventsRoute(bus: EventBus): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/', (c) => {
    const user = c.get('user');
    if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
    return streamEvents(c, bus, user.id, user.id);
  });
}
