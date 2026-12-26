// Pacing: the pause between requests.
//
// The real client sends the next request as soon as `NetConnection` is free, so the gaps on the wire
// are round-trip time plus whatever the loading screen took — never a constant. A loop that fires
// requests back to back at a fixed rate is the thing that does not look like a phone, which is why
// the gaps here are drawn at random. The default range is a guess, not a measurement: nothing in
// this repository has captured the gaps of a real client yet.

export type Sleep = (ms: number) => Promise<void>;

const realSleep: Sleep = (ms) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms);
  timer.unref?.();
});

export interface PacingOptions {
  /** Shortest pause; default 80 ms. */
  minMs?: number;
  /** Longest pause; default 260 ms. */
  maxMs?: number;
  /** `[0, 1)`, default `Math.random`. */
  random?: () => number;
  /** Default `setTimeout`; the tests pass their own. */
  sleep?: Sleep;
}

export class Pacing {
  readonly minMs: number;
  readonly maxMs: number;
  readonly #random: () => number;
  readonly #sleep: Sleep;
  /** Every pause that was asked for, in order; for the log and the tests. */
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

  /** The next pause, without waiting. */
  nextDelayMs(): number {
    return Math.round(this.minMs + (this.maxMs - this.minMs) * this.#random());
  }

  /** Wait before the next request; resolves with how long it waited. */
  async wait(): Promise<number> {
    const delayMs = this.nextDelayMs();
    this.delays.push(delayMs);
    await this.#sleep(delayMs);
    return delayMs;
  }
}

/** No pause at all: what the client does when the network is the only delay. */
export class NoPacing extends Pacing {
  constructor() {
    super({ minMs: 0, maxMs: 0, sleep: () => Promise.resolve() });
  }
}

/** Deterministic `[0, 1)` from a seed (mulberry32), so that a run can be replayed in the tests. */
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
