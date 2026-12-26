// One line per request on stderr; API calls are also published as `request` events for the browsers.

import type { MiddlewareHandler } from 'hono';
import type { EventBus } from './events.ts';
import type { RequestEventData } from '../shared/schemas.ts';

export type Note = (line: string) => void;

export const isApiPath = (path: string): boolean => path === '/api' || path.startsWith('/api/');

/** The event stream itself is left out: it would report its own start for as long as it stays open. */
const QUIET_PATHS: ReadonlySet<string> = new Set(['/api/events']);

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
