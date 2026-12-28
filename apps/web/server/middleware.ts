// 每个请求向 stderr 输出一行；API 调用还会作为 `request` 事件发布给浏览器。
// 另外还有路由需要的两个横切部分：类型化上下文和会话中间件。

import { getCookie } from 'hono/cookie';
import type { MiddlewareHandler } from 'hono';
import { sha256 } from './auth.ts';
import type { EventBus } from './events.ts';
import type { Store } from './store.ts';
import type { RequestEventData, User } from '../shared/schemas.ts';

export type Note = (line: string) => void;

/** 每个处理器都可以依赖的 Variables。 */
export interface AppEnv {
  Variables: {
    /** 已登录用户，由会话 Cookie 解析；匿名请求为 undefined。 */
    user?: User;
  };
}

export const SESSION_COOKIE = 'ltzj_session';

export const isApiPath = (path: string): boolean => path === '/api' || path.startsWith('/api/');

/** 事件流本身排除在外：它会持续报告自己的启动，只要它一直打开。 */
const QUIET_PATHS: ReadonlySet<string> = new Set(['/api/events', '/api/game/events']);

/** 在每个 API 请求前将会话 Cookie 解析为用户（或解析不到）。 */
export function sessionAuth(store: Store): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    c.set('user', token === undefined ? undefined : store.userByTokenHash(sha256(token)));
    await next();
  };
}

export function requestLog(bus: EventBus, note: Note): MiddlewareHandler {
  return async (c, next) => {
    const startedAt = performance.now();
    await next();
    const durationMs = Math.round(performance.now() - startedAt);
    const method = c.req.method;
    const path = c.req.path;
    const status = c.res.status;
    note(`${method} ${path} ${status} ${durationMs} ms`);
    // 仅限 API：页面及其资源会在浏览器的流中淹没真正值得关注的调用
    if (isApiPath(path) && !QUIET_PATHS.has(path))
      bus.publish<RequestEventData>('request', { method, path, status, durationMs });
  };
}
