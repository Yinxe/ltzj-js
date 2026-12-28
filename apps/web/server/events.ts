// What the server tells every connected browser: publish once, every subscriber gets it. The last
// events are kept, so that a subscriber that reconnects (EventSource does that by itself, with
// `Last-Event-ID`) gets what it missed instead of a gap.

import type { ServerEvent } from '../shared/schemas.ts';

export type EventListener = (event: ServerEvent) => void;

/** Called when a console user's connected event streams cross between zero and one or more. */
export type UserPresenceListener = (userId: number, online: boolean) => void;

export interface EventBusOptions {
  /** How many past events a new or reconnecting subscriber can be given. Default 200. */
  history?: number;
}

export class EventBus {
  readonly history: number;
  #listeners = new Set<EventListener>();
  /** Open event streams per console user; anonymous streams are not tracked. */
  #userStreams = new Map<number, number>();
  #presenceListeners = new Set<UserPresenceListener>();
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
   * the last event it has seen). `userId` marks the stream as a connection of that console user so
   * that `onUserPresence` can tell when they leave; anonymous streams are not tracked. `filter`
   * narrows what the listener is given (the game stream passes only the events owned by that user).
   * Returns what stops the calls.
   */
  subscribe(
    listener: EventListener,
    after = 0,
    userId?: number,
    filter?: (event: ServerEvent) => boolean,
  ): () => void {
    for (const event of this.#past) {
      if (event.id > after && (filter === undefined || filter(event))) listener(event);
    }
    const wrapped: EventListener = filter === undefined
      ? listener
      : (event) => {
        if (filter(event)) listener(event);
      };
    this.#listeners.add(wrapped);
    if (userId !== undefined) {
      const streams = (this.#userStreams.get(userId) ?? 0) + 1;
      this.#userStreams.set(userId, streams);
      if (streams === 1) this.#notifyPresence(userId, true);
    }
    let released = false;
    return () => {
      if (released || !this.#listeners.delete(wrapped)) return;
      released = true;
      if (userId === undefined) return;
      const streams = (this.#userStreams.get(userId) ?? 1) - 1;
      if (streams > 0) this.#userStreams.set(userId, streams);
      else {
        this.#userStreams.delete(userId);
        this.#notifyPresence(userId, false);
      }
    };
  }

  /** Called when a user's stream count crosses between zero and one or more (presence tracking). */
  onUserPresence(listener: UserPresenceListener): () => void {
    this.#presenceListeners.add(listener);
    return () => {
      this.#presenceListeners.delete(listener);
    };
  }

  #notifyPresence(userId: number, online: boolean): void {
    for (const listener of [...this.#presenceListeners]) listener(userId, online);
  }

  publish<T>(kind: string, data: T, options: { at?: number; ownerId?: number } = {}): ServerEvent<T> {
    const event: ServerEvent<T> = {
      id: this.#next++,
      kind,
      at: options.at ?? Date.now(),
      data,
      ...(options.ownerId === undefined ? {} : { ownerId: options.ownerId }),
    };
    this.#past.push(event);
    if (this.#past.length > this.history) this.#past.splice(0, this.#past.length - this.history);
    for (const listener of this.#listeners) listener(event);
    return event;
  }
}
