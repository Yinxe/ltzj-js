// 启动 Web 控制台：一个进程负责应答 API 并提供页面。只在此机器的本进程上监听，
// 除非 LTZJ_WEB_HOST 另有指定。
//
//   LTZJ_WEB_PORT        端口，默认 3000
//   LTZJ_WEB_HOST        监听地址，默认 127.0.0.1
//   LTZJ_WEB_STATIC      已构建客户端的位置，默认本文件旁的 dist/client
//   LTZJ_WEB_DB          账号用 SQLite 文件，默认本包旁的 data/web.sqlite3
//   LTZJ_WEB_LOG         JSON-lines 游戏日志文件，默认本包旁的 data/game.log
//   LTZJ_WEB_ADMIN_EMAIL 注册为管理员的邮箱；未设置时第一个用户成为管理员
//   LTZJ_WEB_SMTP_HOST / _PORT / _USER / _PASS / _FROM
//                        注册验证码用的 SMTP；未设置时验证码会被记录，
//                        并在 API 应答中回显（开发模式）
//   LTZJ_WEB_AUTO_HOT_UPDATE
//                        设为 0 / false 关闭游戏新版本自动热更（默认开启）
//   LTZJ_WEB_HOT_UPDATE_DIR
//                        运行时热更产物目录，默认 <数据目录>/hot-update
//
// Ctrl-C 或 SIGTERM 会停止它；打开的事件流也会随之关闭。

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { applyGameTables, consoleSink, createLogger, fileSink, type SinkEntry } from '@ltzj/features';
import { loadNs } from '@ltzj/ns';
import { CdkeyService } from './cdkeys.ts';
import { EventBus } from './events.ts';
import { GameManager } from './game/manager.ts';
import { findRepoRoot, HotUpdateService, readCurrentRuntime } from './hotupdate.ts';
import { createApp } from './index.ts';
import { createMailer, type SmtpConfig } from './mailer.ts';
import { Store } from './store.ts';

const LOOPBACK: ReadonlySet<string> = new Set(['127.0.0.1', '::1', 'localhost']);

function defaultStaticDir(): string {
  if (process.env.LTZJ_WEB_STATIC) return process.env.LTZJ_WEB_STATIC;
  // dist/server/main.js → dist/client；server/main.ts → 没有该目录，由 vite 提供页面
  return fileURLToPath(new URL('../client', import.meta.url));
}

function defaultDbPath(): string {
  if (process.env.LTZJ_WEB_DB) return resolve(process.env.LTZJ_WEB_DB);
  // dist/server/main.js 和 server/main.ts 两种情况都位于包的向下两级
  return fileURLToPath(new URL('../../data/web.sqlite3', import.meta.url));
}

function smtpConfig(): SmtpConfig | undefined {
  const host = process.env.LTZJ_WEB_SMTP_HOST;
  if (host === undefined || host === '') return undefined;
  return {
    host,
    port: Number(process.env.LTZJ_WEB_SMTP_PORT ?? '465'),
    user: process.env.LTZJ_WEB_SMTP_USER,
    pass: process.env.LTZJ_WEB_SMTP_PASS,
    // QQ SMTP 要求发件人就是账号本身；最后的回退用于其它中继
    from: process.env.LTZJ_WEB_SMTP_FROM ?? process.env.LTZJ_WEB_SMTP_USER ?? `web@${host}`,
  };
}

function port(): number {
  const text = process.env.LTZJ_WEB_PORT ?? process.env.PORT ?? '3000';
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new Error(`LTZJ_WEB_PORT needs a port number, got "${text}"`);
  }
  return value;
}

const host = process.env.LTZJ_WEB_HOST ?? '127.0.0.1';
const staticDir = defaultStaticDir();
const hasClient = existsSync(staticDir);
const log = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

// store 会创建文件，但目录必须事先存在
const dbPath = defaultDbPath();
const dataDir = dirname(dbPath);
if (dbPath !== ':memory:') mkdirSync(dataDir, { recursive: true });
const logPath = process.env.LTZJ_WEB_LOG
  ? resolve(process.env.LTZJ_WEB_LOG)
  : dbPath === ':memory:'
    ? undefined
    : join(dataDir, 'game.log');
const sinks: SinkEntry[] = [{ sink: consoleSink({ stream: process.stderr }), level: 'info' }];
if (logPath !== undefined) sinks.push({ sink: fileSink(logPath), level: 'info' });
const gameLogger = createLogger({ sinks });
const bus = new EventBus();
const store = new Store({ path: dbPath });
// 每 10 分钟抓取一次公开兑换码列表；兑换码和各账号的使用记录保存在 SQLite 中
const cdkeys = new CdkeyService({ store, logger: gameLogger });
cdkeys.start();
const repoRoot = findRepoRoot();
const runtimeDir =
  process.env.LTZJ_WEB_HOT_UPDATE_DIR !== undefined && process.env.LTZJ_WEB_HOT_UPDATE_DIR !== ''
    ? resolve(process.env.LTZJ_WEB_HOT_UPDATE_DIR)
    : dbPath === ':memory:'
      ? join(process.cwd(), 'hot-update-runtime')
      : join(dataDir, 'hot-update');
const overlay = readCurrentRuntime(runtimeDir);
if (overlay !== undefined) applyGameTables(overlay.tables);
const overlayWasm = overlay?.wasmPath;
const game = new GameManager({
  store,
  bus,
  logger: gameLogger,
  cdkeys,
  ...(overlay === undefined ? {} : { catalog: overlay.catalog }),
  ...(overlayWasm === undefined ? {} : { ns: () => loadNs(overlayWasm) }),
});
const autoHotUpdateEnv = process.env.LTZJ_WEB_AUTO_HOT_UPDATE ?? '';
const autoHotUpdate = repoRoot !== undefined && !/^(?:0|false|off|no)$/i.test(autoHotUpdateEnv.trim());
const hotUpdate = new HotUpdateService({
  runtimeDir,
  repoRoot,
  logger: gameLogger,
  auto: autoHotUpdate,
  checkVersion: () => game.versionCheck(),
  applyArtifacts: async (artifacts) => {
    applyGameTables(artifacts.tables);
    const ns = artifacts.wasmPath === undefined ? undefined : await loadNs(artifacts.wasmPath);
    game.applyHotUpdate(artifacts.catalog, ns);
  },
});
const smtp = smtpConfig();
const mailer = createMailer({ smtp }, log);
const adminEmail = process.env.LTZJ_WEB_ADMIN_EMAIL?.toLowerCase().trim() || undefined;

const app = createApp({
  staticDir: hasClient ? staticDir : undefined,
  log,
  bus,
  store,
  game,
  hotUpdate,
  mailer,
  adminEmail,
});
const server = serve({ fetch: app.fetch, hostname: host, port: port() }, (info) => {
  log(`ltzj web listening on http://${info.address}:${info.port}`);
  if (!LOOPBACK.has(info.address) && !LOOPBACK.has(host)) {
    log('warning: not a loopback address; everyone who can reach this port can use the API');
  }
  if (!hasClient) log(`no built client in ${staticDir}: API only (vite serves the pages in development)`);
  log(`data in ${dbPath}`);
  if (logPath !== undefined) log(`game log in ${logPath}`);
  if (adminEmail !== undefined) log(`admin email: ${adminEmail}`);
  else log('admin email: not set — the first registered user becomes admin');
  if (smtp !== undefined) log(`verification codes go out via smtp://${smtp.host}:${smtp.port}`);
  else log('verification codes: development mode (no SMTP) — they are logged and echoed by the API');
  if (autoHotUpdate) log(`hot update: auto every 5 min (runtime dir ${runtimeDir})`);
  else log(`hot update: automatic disabled${repoRoot === undefined ? ' (repo scripts not found)' : ''}`);
});
hotUpdate.start();

let stopping = false;
function stop(signal: string): void {
  if (stopping) return;
  stopping = true;
  log(`\n${signal}: closing`);
  // 浏览器保持打开的流会让服务器永远挂起
  const force = setTimeout(() => process.exit(0), 5000);
  force.unref();
  server.close(() => {
    hotUpdate.stop();
    game.close();
    store.close();
    process.exit(0);
  });
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
