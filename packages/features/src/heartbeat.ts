// `UpCmdHeartbeat` as `NetConnectionCloverFront` sends it: every 10 s once `DownCmdLogin` has
// opened the front connection, over the same sequence counter as every other request.

import { EventEmitter } from 'node:events';
import { describeFailure, ProtocolError, type GameResponse, type ProtocolClient, type RequestInput } from '@ltzj/protocol';
import type { Logger } from './log/types.ts';

/** The running value of the ns wasm; `@ltzj/ns` satisfies it. */
export interface NsRuntime {
  n(): number;
}

/** `M.ts`: the last values of `ns.n()`, 5 of them. */
export class SomeDataRing {
  readonly capacity: number;
  #items: number[] = [];

  constructor(capacity = 5) {
    this.capacity = capacity;
  }

  push(value: number): void {
    if (this.#items.length === this.capacity) this.#items.shift();
    this.#items.push(value);
  }

  current(): number[] {
    return [...this.#items];
  }
}

/** `NetConstant.FRONT_HEART_INTERNAL_SECS` and `FRONT_HEART_TIMEOUT_SECS` */
export const HEARTBEAT_INTERVAL_MS = 10_000;
export const HEARTBEAT_TIMEOUT_MS = 30_000;
/** The server answer `head.success: false, head.state: 16` ("会话已失效，请重新登录"): log in again. */
export const HEARTBEAT_SESSION_EXPIRED_STATE = 16;

export interface HeartbeatTimers {
  set(callback: () => void, delayMs: number): unknown;
  clear(handle: unknown): void;
}

/** `unref`ed, so that a heartbeat alone does not keep a process alive. */
export const defaultTimers: HeartbeatTimers = {
  set: (callback, delayMs) => {
    const handle = setTimeout(callback, delayMs);
    (handle as { unref?: () => void }).unref?.();
    return handle;
  },
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export interface HeartbeatOptions {
  intervalMs?: number;
  timeoutMs?: number;
  /** `Common.debug`, the flag after the ring; false in release builds. */
  debug?: boolean;
  /** `PrivilegeCardMgr.skipAD`, the second flag after the ring. */
  skipAd?: boolean;
  /** The three `GalaxyBattleModelData` switches; false unless the player is in 星系争夺战. */
  galaxy?: { sync?: boolean; equip?: boolean; fight?: boolean };
  /** For tests; default the global timers. */
  timers?: HeartbeatTimers;
}

/** `MessageMainData`: the highest id of every message list, so that the server only sends what is new. */
export interface MessageIds {
  /** `notices` */
  maxSysNoticeId: number;
  /** `giftMsgs` */
  maxGiftMsgId: number;
  /** `sysMsgs` */
  maxSysMsgId: number;
  /** `sysBulletin` */
  lastBulletinId: number;
}

export interface TimeoutInfo {
  /** Heartbeats that were sent and never answered. */
  outstanding: number;
}

export interface HeartbeatEvents {
  tick: (info: { sent: number; outstanding: number }) => void;
  response: (response: GameResponse) => void;
  /** `NetConnection`: “因心跳超时而断开连接”. The heartbeat has stopped when this fires. */
  timeout: (info: TimeoutInfo) => void;
  /** The server answered the heartbeat with state 16 (“会话已失效，请重新登录”). The heartbeat has stopped. */
  sessionExpired: (response: GameResponse) => void;
}

export class Heartbeat {
  readonly log: Logger;
  readonly ids: MessageIds = { maxSysNoticeId: 0, maxGiftMsgId: 0, maxSysMsgId: 0, lastBulletinId: 0 };
  readonly intervalMs: number;
  readonly timeoutMs: number;

  private readonly protocol: ProtocolClient;
  private readonly ns: NsRuntime;
  private readonly ring = new SomeDataRing(5);
  private readonly flags: { debug: number; skipAd: number };
  private readonly galaxy: { sync: boolean; equip: boolean; fight: boolean };
  private readonly timers: HeartbeatTimers;
  private readonly listeners = new EventEmitter();
  private running = false;
  private timer: unknown;
  private nextAt = 0;
  private sentCount = 0;
  private receivedCount = 0;

  constructor(protocol: ProtocolClient, ns: NsRuntime, logger: Logger, options: HeartbeatOptions = {}) {
    this.protocol = protocol;
    this.ns = ns;
    this.log = logger.child('heartbeat');
    this.intervalMs = options.intervalMs ?? HEARTBEAT_INTERVAL_MS;
    this.timeoutMs = options.timeoutMs ?? HEARTBEAT_TIMEOUT_MS;
    this.flags = { debug: options.debug ? 1 : 0, skipAd: options.skipAd ? 1 : 0 };
    this.galaxy = { sync: false, equip: false, fight: false, ...options.galaxy };
    this.timers = options.timers ?? defaultTimers;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Heartbeats sent since `start()`. */
  get sent(): number {
    return this.sentCount;
  }

  /** Heartbeats that got a response since `start()`, a rejection included. */
  get received(): number {
    return this.receivedCount;
  }

  /** Sent and not answered. */
  get outstanding(): number {
    return this.sentCount - this.receivedCount;
  }

  on<K extends keyof HeartbeatEvents>(event: K, listener: HeartbeatEvents[K]): () => void {
    this.listeners.on(event, listener);
    return () => {
      this.listeners.off(event, listener);
    };
  }

  /**
   * `NetConnectionCloverFront.createHeartBeatRequest` + `addSomeData`: one `ns.n()` per heartbeat
   * goes through the ring, and the ring is followed by the two flags. `data1` is the native
   * collector's queue, empty unless the server switched the collector on.
   */
  buildInput(): RequestInput {
    this.ring.push(this.ns.n());
    return {
      maxSysNoticeId: this.ids.maxSysNoticeId,
      maxGiftMsgId: this.ids.maxGiftMsgId,
      maxSysMsgId: this.ids.maxSysMsgId,
      lastBulletinId: this.ids.lastBulletinId,
      pt: 0,
      someData: [...this.ring.current(), this.flags.debug, this.flags.skipAd],
      data1: [],
      gbSyncSwitch: this.galaxy.sync,
      gbEquipSync: this.galaxy.equip,
      gbFightSync: this.galaxy.fight,
    };
  }

  /** `setDoHeartbeat(true, 10, 30)` after `DownCmdLogin`. */
  start(): void {
    if (this.running) return;
    if (!this.protocol.front.isOpen) throw new Error('the heartbeat needs an open front connection: log in first');
    this.running = true;
    this.sentCount = 0;
    this.receivedCount = 0;
    // by its first heartbeat the game's ring is full: EA.ts consumed `ns.n()` for every numeric
    // property it wrapped when the modules loaded
    while (this.ring.current().length < this.ring.capacity) this.ring.push(this.ns.n());
    this.nextAt = this.protocol.clock.localNow();
    this.log.info('heartbeat started', { event: 'heartbeat.start', data: { intervalMs: this.intervalMs, timeoutMs: this.timeoutMs } });
    this.schedule(0);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.timers.clear(this.timer);
    this.timer = undefined;
    this.log.info('heartbeat stopped', { event: 'heartbeat.stop', data: { sent: this.sentCount, received: this.receivedCount } });
  }

  /** One heartbeat right away, on the front connection's counter. */
  async once(): Promise<GameResponse> {
    const response = await this.protocol.front.send('UpCmdHeartbeat', this.buildInput());
    this.observe(response);
    return response;
  }

  /** `MessageMainData.addXxxMessages`: keep the highest id of each list. Returns how many messages were seen. */
  observe(data: Record<string, unknown>): number {
    let seen = 0;
    const take = (list: unknown, key: keyof MessageIds): void => {
      if (!Array.isArray(list)) return;
      for (const item of list) {
        seen += 1;
        const id = Number((item as { id?: unknown } | null)?.id);
        if (Number.isFinite(id) && id > this.ids[key]) this.ids[key] = id;
      }
    };
    take(data.notices, 'maxSysNoticeId');
    take(data.giftMsgs, 'maxGiftMsgId');
    take(data.sysMsgs, 'maxSysMsgId');
    take(data.sysBulletin, 'lastBulletinId');
    return seen;
  }

  private schedule(delayMs: number): void {
    if (!this.running) return;
    this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = undefined;
      this.tick();
    }, delayMs);
  }

  /**
   * One tick of `NetConnection.updateConnectionState`: a heartbeat goes out every `intervalMs`
   * whether or not the previous one was answered — that is how several can be outstanding — and
   * once `(sent − received) × intervalMs ≥ timeoutMs` the connection is given up.
   */
  private tick(): void {
    if (!this.running) return;
    this.nextAt += this.intervalMs;
    if (this.outstanding * this.intervalMs >= this.timeoutMs) {
      this.running = false;
      this.log.error(`heartbeat timeout: ${this.outstanding} heartbeats without a response within ${this.timeoutMs} ms`, { event: 'heartbeat.timeout' });
      this.listeners.emit('timeout', { outstanding: this.outstanding });
      return;
    }
    this.sentCount += 1;
    this.log.debug('heartbeat →', { event: 'heartbeat.tick', data: { sent: this.sentCount, outstanding: this.outstanding } });
    this.listeners.emit('tick', { sent: this.sentCount, outstanding: this.outstanding });
    this.schedule(Math.max(0, this.nextAt - this.protocol.clock.localNow()));
    void this.exchange();
  }

  private async exchange(): Promise<void> {
    try {
      const response = await this.protocol.front.send('UpCmdHeartbeat', this.buildInput());
      this.receivedCount += 1;
      const messages = this.observe(response);
      this.log.debug(`heartbeat ok, ${messages} message(s)`, { event: 'heartbeat.response', data: { messages, received: this.receivedCount } });
      this.listeners.emit('response', response);
    } catch (err) {
      if (err instanceof ProtocolError) {
        // the server did answer; a rejected heartbeat is its error, not a lost connection
        this.receivedCount += 1;
        if (err.code === HEARTBEAT_SESSION_EXPIRED_STATE && err.response.head?.success === false) {
          this.stop();
          this.log.warn(`heartbeat session expired: ${describeFailure(err)}`, { event: 'heartbeat.expired' });
          this.listeners.emit('sessionExpired', err.response);
          return;
        }
        this.log.warn(`heartbeat rejected: ${describeFailure(err)}`, { event: 'heartbeat.rejected' });
      } else {
        this.log.warn(`heartbeat without response: ${describeFailure(err)}`, { event: 'heartbeat.missed' });
      }
    }
  }
}
