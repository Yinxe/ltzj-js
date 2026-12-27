// The whole app: the JSON API under /api, and next to it the built React app. Nothing listens on a
// port here; `app.request()` answers without one, which is what the tests use, and main.ts serves it.

import { existsSync } from 'node:fs';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context, type Next } from 'hono';
import type { ApiError } from '../shared/schemas.ts';
import { EventBus } from './events.ts';
import { GameManager } from './game/manager.ts';
import type { GameService } from './game/service.ts';
import type { Mailer } from './mailer.ts';
import { isApiPath, requestLog, sessionAuth, type AppEnv, type Note } from './middleware.ts';
import { adminRoute } from './routes/admin.ts';
import { authRoute } from './routes/auth.ts';
import { echoRoute } from './routes/echo.ts';
import { eventsRoute } from './routes/events.ts';
import { gameRoute } from './routes/game.ts';
import { healthRoute } from './routes/health.ts';
import { zonesRoute } from './routes/zones.ts';
import { Store } from './store.ts';

export interface AppOptions {
  /** Default: a new one. */
  bus?: EventBus;
  /**
   * Where everything is kept. Default: an in-memory SQLite, which is right for tests and for a
   * server you restart without wanting anything kept; main.ts passes a file for real deployments.
   */
  store?: Store;
  /** The game layer. Default: a `GameManager` over that store and bus. */
  game?: GameService;
  /** The email that always registers as admin. Default: none — the first user becomes admin. */
  adminEmail?: string;
  /** Sends verification codes. Default: the development fallback that logs and echoes them. */
  mailer?: Mailer;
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

export interface ApiDependencies {
  bus: EventBus;
  note: Note;
  store: Store;
  game: GameService;
  adminEmail?: string;
  mailer: Mailer;
}

/** The API alone, as mounted at /api. */
export function createApi(deps: ApiDependencies): Hono<AppEnv> {
  const api = new Hono<AppEnv>()
    .route('/health', healthRoute())
    .route('/zones', zonesRoute())
    .route('/echo', echoRoute(deps.bus))
    .route('/events', eventsRoute(deps.bus))
    .route('/auth', authRoute({ store: deps.store, mailer: deps.mailer, adminEmail: deps.adminEmail }))
    .route('/admin', adminRoute(deps.store))
    .route('/game', gameRoute(deps.game));
  api.onError((error, c) => {
    deps.note(`error: ${errorBody(error).error}`);
    return c.json<ApiError>({ error: 'internal error' }, 500);
  });
  return api;
}

export function createApp(options: AppOptions = {}): Hono<AppEnv> {
  const bus = options.bus ?? new EventBus();
  const note = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const store = options.store ?? new Store({ path: ':memory:' });
  const game = options.game ?? new GameManager({ store, bus });
  const mailer = options.mailer ?? { mode: 'dev', sendCode: () => Promise.resolve() };
  const app = new Hono<AppEnv>();
  app.use('*', requestLog(bus, note));
  app.use('/api/*', sessionAuth(store));
  app.route('/api', createApi({ bus, note, store, game, adminEmail: options.adminEmail, mailer }));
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
