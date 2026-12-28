// `GET /api/events`: server-sent events, one JSON object per event. This is the template for what
// the QR login and the request log will need later: the server talks when it has something to say.

import { type Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { ServerEvent } from '../../shared/schemas.ts';
import type { EventBus } from '../events.ts';
import type { AppEnv } from '../middleware.ts';

/** A comment every this many ms, so that proxies do not close an idle stream. */
export const KEEPALIVE_MS = 15_000;

/** What the browser last received; 0 for a first connection. */
export function lastEventId(c: Context): number {
  const id = Number(c.req.header('Last-Event-ID'));
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

/** Like `stream.sleep`, but a keep-alive that is waiting does not hold a process up by itself. */
function idle(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    (timer as { unref?: () => void }).unref?.();
  });
}

export function eventsRoute(bus: EventBus): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/', (c) =>
    streamSSE(c, async (stream) => {
      const send = (event: ServerEvent): void => {
        // the listener is called synchronously; a closed stream only logs at most once
        stream.writeSSE({ event: event.kind, id: String(event.id), data: JSON.stringify(event) }).catch(() => undefined);
      };
      // the signed-in user, if any: their open streams are what keeps their game accounts online
      const stop = bus.subscribe(send, lastEventId(c), c.get('user')?.id);
      stream.onAbort(stop);
      await stream.writeSSE({ event: 'ready', data: JSON.stringify({ listeners: bus.listenerCount }) });
      while (!stream.aborted) {
        await idle(KEEPALIVE_MS);
        if (stream.aborted) break;
        await stream.write(': keep-alive\n\n').catch(() => undefined);
      }
      stop();
    }));
}
