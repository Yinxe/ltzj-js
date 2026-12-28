// `NetConnectionCloverFront` 发送的 `UpCmdHeartbeat`：`DownCmdLogin` 打开前置连接后每 10 秒
// 一次，使用与其他请求相同的序列计数器。

import { EventEmitter } from 'node:events';
import {
  describeFailure,
  ProtocolError,
  type GameResponse,
  type ProtocolClient,
  type RequestInput,
} from '@ltzj/protocol';
import type { Logger } from './log/types.ts';

/** ns wasm 的运行时值；`@ltzj/ns` 满足该接口。 */
export interface NsRuntime {
  n(): number;
}

/** `M.ts`：`ns.n()` 的最后若干个值，共 5 个。 */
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

/** `NetConstant.FRONT_HEART_INTERNAL_SECS` 和 `FRONT_HEART_TIMEOUT_SECS`。 */
export const HEARTBEAT_INTERVAL_MS = 10_000;
export const HEARTBEAT_TIMEOUT_MS = 30_000;
/** 服务器响应 `head.success: false, head.state: 16`（"会话已失效，请重新登录"）：需要重新登录。 */
export const HEARTBEAT_SESSION_EXPIRED_STATE = 16;

export interface HeartbeatTimers {
  set(callback: () => void, delayMs: number): unknown;
  clear(handle: unknown): void;
}

/** 已 `unref`，因此仅有心跳不会让进程保持存活。 */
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
  /** `Common.debug`，环之后的标志位；发布版本中为 false。 */
  debug?: boolean;
  /** `PrivilegeCardMgr.skipAD`，环之后的第二个标志位。 */
  skipAd?: boolean;
  /** `GalaxyBattleModelData` 的三个开关；玩家不在星系争夺战中时为 false。 */
  galaxy?: { sync?: boolean; equip?: boolean; fight?: boolean };
  /** 用于测试；默认使用全局定时器。 */
  timers?: HeartbeatTimers;
}

/** `MessageMainData`：每个消息列表的最大 id，以便服务器只发送新内容。 */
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
  /** 已发送但从未收到响应的心跳数。 */
  outstanding: number;
}

export interface HeartbeatEvents {
  tick: (info: { sent: number; outstanding: number }) => void;
  response: (response: GameResponse) => void;
  /** `NetConnection`：“因心跳超时而断开连接”。触发时心跳已经停止。 */
  timeout: (info: TimeoutInfo) => void;
  /** 服务器以状态 16 响应心跳（“会话已失效，请重新登录”）。心跳已停止。 */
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

  /** 自 `start()` 以来已发送的心跳数。 */
  get sent(): number {
    return this.sentCount;
  }

  /** 自 `start()` 以来收到响应的心跳数，包括被拒绝的。 */
  get received(): number {
    return this.receivedCount;
  }

  /** 已发送但未收到响应。 */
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
   * `NetConnectionCloverFront.createHeartBeatRequest` + `addSomeData`：每个心跳的一次 `ns.n()`
   * 会经过环，环之后跟着两个标志位。`data1` 是原生采集器的队列，
   * 除非服务器启用了采集器，否则为空。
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

  /** 在 `DownCmdLogin` 之后调用 `setDoHeartbeat(true, 10, 30)`。 */
  start(): void {
    if (this.running) return;
    if (!this.protocol.front.isOpen) throw new Error('the heartbeat needs an open front connection: log in first');
    this.running = true;
    this.sentCount = 0;
    this.receivedCount = 0;
    // 到第一次心跳时，游戏的环已经满了：模块加载时 EA.ts
    // 为它包装的每个数值属性都消耗了 `ns.n()`
    while (this.ring.current().length < this.ring.capacity) this.ring.push(this.ns.n());
    this.nextAt = this.protocol.clock.localNow();
    this.log.info('heartbeat started', {
      event: 'heartbeat.start',
      data: { intervalMs: this.intervalMs, timeoutMs: this.timeoutMs },
    });
    this.schedule(0);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.timers.clear(this.timer);
    this.timer = undefined;
    this.log.info('heartbeat stopped', {
      event: 'heartbeat.stop',
      data: { sent: this.sentCount, received: this.receivedCount },
    });
  }

  /** 立即在前置连接的计数器上发送一次心跳。 */
  async once(): Promise<GameResponse> {
    const response = await this.protocol.front.send('UpCmdHeartbeat', this.buildInput());
    this.observe(response);
    return response;
  }

  /** `MessageMainData.addXxxMessages`：保留每个列表的最大 id。返回看到的消息数量。 */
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
   * `NetConnection.updateConnectionState` 的一个 tick：无论上一个心跳是否收到响应，每隔 `intervalMs`
   * 都会发出一个心跳——这就是为什么可以同时有多个未响应——一旦
   * `(sent − received) × intervalMs ≥ timeoutMs` 就放弃连接。
   */
  private tick(): void {
    if (!this.running) return;
    this.nextAt += this.intervalMs;
    if (this.outstanding * this.intervalMs >= this.timeoutMs) {
      this.running = false;
      this.log.error(
        `heartbeat timeout: ${this.outstanding} heartbeats without a response within ${this.timeoutMs} ms`,
        { event: 'heartbeat.timeout' },
      );
      this.listeners.emit('timeout', { outstanding: this.outstanding });
      return;
    }
    this.sentCount += 1;
    this.log.debug('heartbeat →', {
      event: 'heartbeat.tick',
      data: { sent: this.sentCount, outstanding: this.outstanding },
    });
    this.listeners.emit('tick', { sent: this.sentCount, outstanding: this.outstanding });
    this.schedule(Math.max(0, this.nextAt - this.protocol.clock.localNow()));
    void this.exchange();
  }

  private async exchange(): Promise<void> {
    try {
      const response = await this.protocol.front.send('UpCmdHeartbeat', this.buildInput());
      this.receivedCount += 1;
      const messages = this.observe(response);
      this.log.debug(`heartbeat ok, ${messages} message(s)`, {
        event: 'heartbeat.response',
        data: { messages, received: this.receivedCount },
      });
      this.listeners.emit('response', response);
    } catch (err) {
      if (err instanceof ProtocolError) {
        // 服务器确实响应了；被拒绝的心跳是它的错误，而不是连接丢失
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
