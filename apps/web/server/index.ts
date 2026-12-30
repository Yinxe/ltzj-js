// 整个应用：/api 下的 JSON API，以及旁边的已构建 React 应用。这里不监听端口；
// `app.request()` 无需端口即可应答，测试用的就是它，main.ts 负责对外提供服务。

import { existsSync } from 'node:fs';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context, type Next } from 'hono';
import type { ApiError } from '../shared/schemas.ts';
import { EventBus } from './events.ts';
import { GameManager } from './game/manager.ts';
import type { GameService } from './game/service.ts';
import type { HotUpdateHandle } from './hotupdate.ts';
import type { Mailer } from './mailer.ts';
import { isApiPath, requestLog, sessionAuth, type AppEnv, type Note } from './middleware.ts';
import { adminRoute } from './routes/admin.ts';
import { authRoute } from './routes/auth.ts';
import { echoRoute } from './routes/echo.ts';
import { eventsRoute, gameEventsRoute } from './routes/events.ts';
import { gameRoute } from './routes/game.ts';
import { healthRoute } from './routes/health.ts';
import { Store } from './store.ts';

export interface AppOptions {
  /** 默认：新建一个。 */
  bus?: EventBus;
  /**
   * 所有数据的存放位置。默认：内存 SQLite，适合测试，也适合不希望在重启后保留任何
   * 数据的服务器；main.ts 在真实部署中会传入文件路径。
   */
  store?: Store;
  /** 游戏层。默认：基于该 store 和 bus 的 `GameManager`。 */
  game?: GameService;
  /** 运行时热更服务；不提供时热更接口报告 disabled。 */
  hotUpdate?: HotUpdateHandle;
  /** 始终注册为管理员的邮箱。默认：无——第一个用户成为管理员。 */
  adminEmail?: string;
  /** 发送验证码。默认：记录并回显验证码的开发回退实现。 */
  mailer?: Mailer;
  /**
   * 已构建客户端（dist/client）的位置，绝对路径。提供后会从该目录提供页面及其资源；
   * 省略时（开发环境，由 vite 提供这些内容）只提供 API。
   */
  staticDir?: string;
  /** 每个请求一行日志；默认输出到 stderr。 */
  log?: Note;
}

/** Vite 会为写入 /assets/ 下的文件名加哈希，因此那里的文件永远不会变。 */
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
  hotUpdate?: HotUpdateHandle;
  adminEmail?: string;
  mailer: Mailer;
}

/** 仅 API 部分，挂载在 /api 下。 */
export function createApi(deps: ApiDependencies): Hono<AppEnv> {
  const api = new Hono<AppEnv>()
    .route('/health', healthRoute())
    .route('/echo', echoRoute(deps.bus))
    .route('/events', eventsRoute(deps.bus))
    .route('/auth', authRoute({ store: deps.store, mailer: deps.mailer, adminEmail: deps.adminEmail }))
    .route('/admin', adminRoute(deps.store))
    .route('/game/events', gameEventsRoute(deps.bus))
    .route('/game', gameRoute(deps.game, deps.hotUpdate));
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
  app.route(
    '/api',
    createApi({ bus, note, store, game, hotUpdate: options.hotUpdate, adminEmail: options.adminEmail, mailer }),
  );
  app.notFound((c) => {
    if (isApiPath(c.req.path)) return c.json<ApiError>({ error: 'not found' }, 404);
    return c.body('Not Found', 404);
  });
  if (options.staticDir !== undefined && existsSync(options.staticDir)) {
    const root = options.staticDir;
    app.use('*', serveStatic({ root, onFound: cacheHeaders }));
    // 单页应用的一个页面：任何其它 GET 都交给它的路由器决定
    const index = serveStatic({ root, path: 'index.html', onFound: cacheHeaders });
    app.get('*', (c: Context, next: Next) => (isApiPath(c.req.path) ? next() : index(c, next)));
  }
  return app;
}
