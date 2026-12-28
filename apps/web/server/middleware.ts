// One line per request on stderr; API calls are also published as `request` events for the browsers.
// Plus the two cross-cutting pieces the routes need: the typed context and the session middleware.

import { getCookie } from 'hono/cookie';
import type { MiddlewareHandler } from 'hono';
import { sha256 } from './auth.ts';
import type { EventBus } from './events.ts';
import type { Store } from './store.ts';
import type { RequestEventData, User } from '../shared/schemas.ts';

export type Note = (line: string) => void;

/** The Variables every handler may rely on. */
export interface AppEnv {
  Variables: {
    /** The signed-in user, resolved from the session cookie; undefined for anonymous requests. */
    user?: User;
  };
}

export const SESSION_COOKIE = 'ltzj_session';

export const isApiPath = (path: string): boolean => path === '/api' || path.startsWith('/api/');

/** The event stream itself is left out: it would report its own start for as long as it stays open. */
const QUIET_PATHS: ReadonlySet<string> = new Set(['/api/events', '/api/game/events']);

/** Resolves the session cookie to a user (or not) before every API request. */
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
    // only the API: pages and their assets would drown the interesting calls in the browser's stream
    if (isApiPath(path) && !QUIET_PATHS.has(path)) bus.publish<RequestEventData>('request', { method, path, status, durationMs });
  };
}
