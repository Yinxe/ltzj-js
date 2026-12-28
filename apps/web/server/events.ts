// 服务端向每个连接的浏览器广播的内容：发布一次，所有订阅者都能收到。最近的事件会保留，
// 以便订阅者重连时（EventSource 会自行携带 `Last-Event-ID` 这样做）拿到错过的事件，
// 而不是出现缺口。

import type { ServerEvent } from '../shared/schemas.ts';

export type EventListener = (event: ServerEvent) => void;

/** 控制台用户连接的事件流在零与一个或多个之间切换时调用。 */
export type UserPresenceListener = (userId: number, online: boolean) => void;

export interface EventBusOptions {
  /** 新订阅者或重连订阅者可以收到多少条历史事件。默认 200。 */
  history?: number;
}

export class EventBus {
  readonly history: number;
  #listeners = new Set<EventListener>();
  /** 每个控制台用户打开的事件流数量；匿名流不跟踪。 */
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

  /** 之前保留的事件，最早的在前。 */
  pastEvents(): ServerEvent[] {
    return [...this.#past];
  }

  /**
   * 从现在起对每个事件调用 `listener`，首先补发 `after`（它见过的最后一条事件 id）之后保留的事件。
   * `userId` 将该流标记为该控制台用户的连接，以便 `onUserPresence` 判断其何时离开；
   * 匿名流不跟踪。
   * `filter` 缩小传给 listener 的事件范围（游戏流只传属于该用户的事件）。
   * 返回一个用于停止调用的函数。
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

  /** 用户的流数量在零与一个或多个之间切换时调用（在线状态跟踪）。 */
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
