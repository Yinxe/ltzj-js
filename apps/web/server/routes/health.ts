// `GET /api/health`: whether this process is up, and for how long.

import { Hono } from 'hono';
import type { Health } from '../../shared/schemas.ts';

const startedAt = Date.now();

/** The time the process has been up, in whole seconds. */
export function uptimeSeconds(now = Date.now()): number {
  return Math.max(0, Math.round((now - startedAt) / 1000));
}

export function healthRoute(): Hono {
  return new Hono().get('/', (c) =>
    c.json<Health>({
      ok: true,
      startedAt,
      uptimeSeconds: uptimeSeconds(),
      pid: process.pid,
      node: process.versions.node,
    }));
}
