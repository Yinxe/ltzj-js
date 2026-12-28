// `GET /api/health`：本进程是否存活，以及已运行多久。

import { Hono } from 'hono';
import type { Health } from '../../shared/schemas.ts';

const startedAt = Date.now();

/** 进程已运行的时间，取整秒。 */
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
    }),
  );
}
