// The whole app: the JSON API under /api, and next to it the built React app. Nothing listens on a
// port here; `app.request()` answers without one, which is what the tests use, and main.ts serves it.

import { existsSync } from 'node:fs';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context, type Next } from 'hono';
import type { ApiError } from '../shared/schemas.ts';
import { EventBus } from './events.ts';
import { isApiPath, requestLog, type Note } from './middleware.ts';
import { echoRoute } from './routes/echo.ts';
import { eventsRoute } from './routes/events.ts';
import { healthRoute } from './routes/health.ts';
import { zonesRoute } from './routes/zones.ts';

export interface AppOptions {
  /** Default: a new one. */
  bus?: EventBus;
  /**
   * Where the built client is (dist/client), as an absolute path. Given, the pages and their assets
   * are served from it; left out (development, when vite serves them), only the API is.
   */
  staticDir?: string;
  /** One line per request; default stderr. */
  log?: Note;
}

/** Vite hashes the names of what it writes under /assets/, so a file there never changes. */
const IMMUTABLE_PREFIX = '/assets/';

function cacheHeaders(path: string, c: Context): void {
  const immutable = path.replaceAll('\\', '/').includes(IMMUTABLE_PREFIX);
  c.header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
}

function errorBody(error: unknown): ApiError {
  return { error: error instanceof Error ? error.message : String(error) };
}

/** The API alone, as mounted at /api. */
export function createApi(bus: EventBus, note: Note): Hono {
  const api = new Hono()
    .route('/health', healthRoute())
    .route('/zones', zonesRoute())
    .route('/echo', echoRoute(bus))
    .route('/events', eventsRoute(bus));
  api.onError((error, c) => {
    note(`error: ${errorBody(error).error}`);
    return c.json<ApiError>({ error: 'internal error' }, 500);
  });
  return api;
}

export function createApp(options: AppOptions = {}): Hono {
  const bus = options.bus ?? new EventBus();
  const note = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const app = new Hono();
  app.use('*', requestLog(bus, note));
  app.route('/api', createApi(bus, note));
  app.notFound((c) => {
    if (isApiPath(c.req.path)) return c.json<ApiError>({ error: 'not found' }, 404);
    return c.body('Not Found', 404);
  });
  if (options.staticDir !== undefined && existsSync(options.staticDir)) {
    const root = options.staticDir;
    app.use('*', serveStatic({ root, onFound: cacheHeaders }));
    // a page of the single-page app: any other GET is its router that decides
    const index = serveStatic({ root, path: 'index.html', onFound: cacheHeaders });
    app.get('*', (c: Context, next: Next) => (isApiPath(c.req.path) ? next() : index(c, next)));
  }
  return app;
}
