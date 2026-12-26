// `POST /api/echo`: the example of a request body that is validated before anything is done with it.
// What arrives is told to every browser on `/api/events`, and given back to the one that sent it.

import { Hono } from 'hono';
import { echoInput, type ApiError, type EchoEventData, type ServerEvent } from '../../shared/schemas.ts';
import type { EventBus } from '../events.ts';

export function echoRoute(bus: EventBus): Hono {
  return new Hono().post('/', async (c) => {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      // a body that is not JSON at all is the client's mistake, not an internal error
      return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
    }
    const parsed = echoInput.safeParse(raw);
    if (!parsed.success) {
      return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
    }
    const event = bus.publish<EchoEventData>('echo', { message: parsed.data.message });
    return c.json<{ ok: true; event: ServerEvent<EchoEventData> }>({ ok: true, event });
  });
}
