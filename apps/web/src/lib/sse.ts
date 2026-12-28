// The server's event stream as one hook: it subscribes to the admin stream `/api/events` or the
// signed-in user's own game stream `/api/game/events`, forwards every event to the callback and
// reports whether the connection is up. EventSource reconnects by itself, and a reconnect gets
// the events it missed (Last-Event-ID).

import { useEffect, useRef, useState } from 'react';
import type { ServerEvent } from '@shared/schemas';

export type StreamStatus = 'connecting' | 'open' | 'closed';

/** `admin`: the full server stream (admins only); `game`: this user's own account events. */
export type EventScope = 'admin' | 'game';

const STREAM_PATHS: Record<EventScope, string> = {
  admin: '/api/events',
  game: '/api/game/events',
};

/** The event kinds the server publishes today; a new kind goes here so that pages receive it. */
const KINDS: readonly string[] = ['request', 'echo', 'qr', 'account', 'game-log', 'relogin-added'];

export function useServerEvents(onEvent: (event: ServerEvent) => void, scope: EventScope = 'game'): StreamStatus {
  const [status, setStatus] = useState<StreamStatus>('connecting');
  const deliver = useRef(onEvent);
  useEffect(() => {
    deliver.current = onEvent;
  });

  useEffect(() => {
    const source = new EventSource(STREAM_PATHS[scope]);
    const forward = (message: MessageEvent): void => {
      try {
        deliver.current(JSON.parse(message.data) as ServerEvent);
      } catch {
        // a malformed event is not worth breaking the page over
      }
    };
    source.onopen = () => setStatus('open');
    source.onerror = () => setStatus(source.readyState === EventSource.CLOSED ? 'closed' : 'connecting');
    source.addEventListener('ready', () => setStatus('open'));
    for (const kind of KINDS) source.addEventListener(kind, forward);
    return () => {
      for (const kind of KINDS) source.removeEventListener(kind, forward);
      source.close();
    };
  }, [scope]);

  return status;
}
