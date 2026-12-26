// What the server tells every connected browser: publish once, every subscriber gets it. The last
// events are kept, so that a subscriber that reconnects (EventSource does that by itself, with
// `Last-Event-ID`) gets what it missed instead of a gap.

import type { ServerEvent } from '../shared/schemas.ts';

export type EventListener = (event: ServerEvent) => void;

export interface EventBusOptions {
  /** How many past events a new or reconnecting subscriber can be given. Default 200. */
  history?: number;
}

export class EventBus {
  readonly history: number;
  #listeners = new Set<EventListener>();
  #past: ServerEvent[] = [];
  #next = 1;

  constructor(options: EventBusOptions = {}) {
    this.history = options.history ?? 200;
  }

  get listenerCount(): number {
    return this.#listeners.size;
  }

  /** The events kept from before, oldest first. */
  pastEvents(): ServerEvent[] {
    return [...this.#past];
  }

  /**
   * Calls `listener` for every event from now on, first with the kept ones after `after` (the id of
   * the last event it has seen). Returns what stops the calls.
   */
  subscribe(listener: EventListener, after = 0): () => void {
    for (const event of this.#past) {
      if (event.id > after) listener(event);
    }
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  publish<T>(kind: string, data: T, at = Date.now()): ServerEvent<T> {
    const event: ServerEvent<T> = { id: this.#next++, kind, at, data };
    this.#past.push(event);
    if (this.#past.length > this.history) this.#past.splice(0, this.#past.length - this.history);
    for (const listener of this.#listeners) listener(event);
    return event;
  }
}
