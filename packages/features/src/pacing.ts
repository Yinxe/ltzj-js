// 请求间隔：请求之间的停顿。
//
// 真实客户端在 `NetConnection` 空闲时会立即发送下一个请求，因此线上的间隔是往返时间加上
// 加载界面所花的时间——从来不是固定值。以固定频率连续发请求的循环才不像手机，
// 这就是这里的间隔随机生成的原因。
// 默认范围只是猜测，不是实测：本仓库尚未抓取到真实客户端的
// 请求间隔。

export type Sleep = (ms: number) => Promise<void>;

const realSleep: Sleep = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });

export interface PacingOptions {
  /** 最短停顿；默认 80 ms。 */
  minMs?: number;
  /** 最长停顿；默认 260 ms。 */
  maxMs?: number;
  /** `[0, 1)`，默认 `Math.random`。 */
  random?: () => number;
  /** 默认 `setTimeout`；测试会传入自己的实现。 */
  sleep?: Sleep;
}

export class Pacing {
  readonly minMs: number;
  readonly maxMs: number;
  readonly #random: () => number;
  readonly #sleep: Sleep;
  /** 请求过的每次停顿，按顺序记录；用于日志和测试。 */
  readonly delays: number[] = [];

  constructor(options: PacingOptions = {}) {
    this.minMs = options.minMs ?? 80;
    this.maxMs = options.maxMs ?? 260;
    if (this.minMs < 0 || this.maxMs < this.minMs) {
      throw new Error(`pacing needs 0 ≤ minMs ≤ maxMs, got minMs=${this.minMs} maxMs=${this.maxMs}`);
    }
    this.#random = options.random ?? Math.random;
    this.#sleep = options.sleep ?? realSleep;
  }

  /** 下一次停顿的时长，不实际等待。 */
  nextDelayMs(): number {
    return Math.round(this.minMs + (this.maxMs - this.minMs) * this.#random());
  }

  /** 在下一个请求前等待；resolve 为实际等待的时长。 */
  async wait(): Promise<number> {
    const delayMs = this.nextDelayMs();
    this.delays.push(delayMs);
    await this.#sleep(delayMs);
    return delayMs;
  }
}

/** 完全不等待：当网络是唯一延迟时客户端的行为。 */
export class NoPacing extends Pacing {
  constructor() {
    super({ minMs: 0, maxMs: 0, sleep: () => Promise.resolve() });
  }
}

/** 根据种子生成确定性的 `[0, 1)`（mulberry32），以便在测试中重放运行过程。 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
