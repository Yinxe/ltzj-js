// The server's event stream as one hook: it subscribes to `/api/events`, forwards every event to
// the callback and reports whether the connection is up. EventSource reconnects by itself, and a
// reconnect gets the events it missed (Last-Event-ID).

import { useEffect, useRef, useState } from 'react';
import type { ServerEvent } from '@shared/schemas';

export type StreamStatus = 'connecting' | 'open' | 'closed';

/** The event kinds the server publishes today; a new kind goes here so that pages receive it. */
const KINDS: readonly string[] = ['request', 'echo', 'qr', 'account', 'game-log', 'relogin-added'];

export function useServerEvents(onEvent: (event: ServerEvent) => void): StreamStatus {
  const [status, setStatus] = useState<StreamStatus>('connecting');
  const deliver = useRef(onEvent);
  useEffect(() => {
    deliver.current = onEvent;
  });

  useEffect(() => {
    const source = new EventSource('/api/events');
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
  }, []);

  return status;
}
