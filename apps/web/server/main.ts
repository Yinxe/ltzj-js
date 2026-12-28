// Starts the web console: one process that answers the API and hands out the pages. Only this
// process, on this machine, unless LTZJ_WEB_HOST says otherwise.
//
//   LTZJ_WEB_PORT        port, default 3000
//   LTZJ_WEB_HOST        address to listen on, default 127.0.0.1
//   LTZJ_WEB_STATIC      where the built client is, default dist/client next to this file
//   LTZJ_WEB_DB          SQLite file for accounts, default data/web.sqlite3 next to this package
//   LTZJ_WEB_LOG         JSON-lines game log file, default data/game.log next to this package
//   LTZJ_WEB_ADMIN_EMAIL the email that registers as admin; without it the first user does
//   LTZJ_WEB_SMTP_HOST / _PORT / _USER / _PASS / _FROM
//                        SMTP for registration codes; without them the code is logged and
//                        echoed in the API answer (development mode)
//
// Ctrl-C or SIGTERM stops it; open event streams are closed with it.

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { consoleSink, createLogger, fileSink, type SinkEntry } from '@ltzj/features';
import { CdkeyService } from './cdkeys.ts';
import { EventBus } from './events.ts';
import { GameManager } from './game/manager.ts';
import { createApp } from './index.ts';
import { createMailer, type SmtpConfig } from './mailer.ts';
import { Store } from './store.ts';

const LOOPBACK: ReadonlySet<string> = new Set(['127.0.0.1', '::1', 'localhost']);

function defaultStaticDir(): string {
  if (process.env.LTZJ_WEB_STATIC) return process.env.LTZJ_WEB_STATIC;
  // dist/server/main.js → dist/client; server/main.ts → no such directory, vite serves the pages
  return fileURLToPath(new URL('../client', import.meta.url));
}

function defaultDbPath(): string {
  if (process.env.LTZJ_WEB_DB) return resolve(process.env.LTZJ_WEB_DB);
  // dist/server/main.js and server/main.ts sit two levels under the package in both cases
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
    // QQ SMTP requires the sender to be the account itself; the last fallback is for other relays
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

// the store creates the file, the directory has to exist first
const dbPath = defaultDbPath();
const dataDir = dirname(dbPath);
if (dbPath !== ':memory:') mkdirSync(dataDir, { recursive: true });
const logPath = process.env.LTZJ_WEB_LOG
  ? resolve(process.env.LTZJ_WEB_LOG)
  : (dbPath === ':memory:' ? undefined : join(dataDir, 'game.log'));
const sinks: SinkEntry[] = [
  { sink: consoleSink({ stream: process.stderr }), level: 'info' },
];
if (logPath !== undefined) sinks.push({ sink: fileSink(logPath), level: 'info' });
const gameLogger = createLogger({ sinks });
const bus = new EventBus();
const store = new Store({ path: dbPath });
// the public cdkey list is fetched every 10 minutes; the codes and per-account uses live in SQLite
const cdkeys = new CdkeyService({ store, logger: gameLogger });
cdkeys.start();
const game = new GameManager({ store, bus, logger: gameLogger, cdkeys });
const smtp = smtpConfig();
const mailer = createMailer({ smtp }, log);
const adminEmail = process.env.LTZJ_WEB_ADMIN_EMAIL?.toLowerCase().trim() || undefined;

const app = createApp({ staticDir: hasClient ? staticDir : undefined, log, bus, store, game, mailer, adminEmail });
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
});

let stopping = false;
function stop(signal: string): void {
  if (stopping) return;
  stopping = true;
  log(`\n${signal}: closing`);
  // a stream that a browser keeps open would hold the server up for good
  const force = setTimeout(() => process.exit(0), 5000);
  force.unref();
  server.close(() => {
    game.close();
    store.close();
    process.exit(0);
  });
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
