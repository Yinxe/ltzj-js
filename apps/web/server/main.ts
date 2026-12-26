// Starts the web console: one process that answers the API and hands out the pages. Only this
// process, on this machine, unless LTZJ_WEB_HOST says otherwise.
//
//   LTZJ_WEB_PORT   port, default 3000
//   LTZJ_WEB_HOST   address to listen on, default 127.0.0.1
//   LTZJ_WEB_STATIC where the built client is, default dist/client next to this file
//
// Ctrl-C or SIGTERM stops it; open event streams are closed with it.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './index.ts';

const LOOPBACK: ReadonlySet<string> = new Set(['127.0.0.1', '::1', 'localhost']);

function defaultStaticDir(): string {
  if (process.env.LTZJ_WEB_STATIC) return process.env.LTZJ_WEB_STATIC;
  // dist/server/main.js → dist/client; server/main.ts → no such directory, vite serves the pages
  return fileURLToPath(new URL('../client', import.meta.url));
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

const app = createApp({ staticDir: hasClient ? staticDir : undefined, log });
const server = serve({ fetch: app.fetch, hostname: host, port: port() }, (info) => {
  log(`ltzj web listening on http://${info.address}:${info.port}`);
  if (!LOOPBACK.has(info.address) && !LOOPBACK.has(host)) {
    log('warning: not a loopback address; everyone who can reach this port can use the API');
  }
  if (!hasClient) log(`no built client in ${staticDir}: API only (vite serves the pages in development)`);
});

let stopping = false;
function stop(signal: string): void {
  if (stopping) return;
  stopping = true;
  log(`\n${signal}: closing`);
  // a stream that a browser keeps open would hold the server up for good
  const force = setTimeout(() => process.exit(0), 5000);
  force.unref();
  server.close(() => process.exit(0));
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
