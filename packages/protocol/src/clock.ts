// `head.timestamp` is `TimeTool.currentTime`: local time until the first response is processed, then
// local time plus an offset kept in sync from every response's `head.timestamp` (`TimeTool.ts`).

const OFFSET_JUMP_MS = 30_000;

export class ServerClock {
  #offset?: number;
  #rtt?: number;
  readonly localNow: () => number;

  constructor(localNow: () => number = () => Date.now()) {
    this.localNow = localNow;
  }

  /** `TimeTool.reset`: the login pipeline starts with no offset. */
  reset(): void {
    this.#offset = undefined;
    this.#rtt = undefined;
  }

  /** `TimeTool.syncFromResponse`: a non-positive server time is ignored, a negative or missing RTT counts as 0. */
  syncFromResponse(serverTime: number, sendAt: number, receiveAt: number): void {
    if (!(serverTime > 0)) return;
    const raw = receiveAt - sendAt;
    const rtt = sendAt > 0 && Number.isFinite(raw) && raw >= 0 ? raw : 0;
    this.syncServerTime(serverTime, rtt);
  }

  /**
   * `TimeTool.syncServerTime`: the offset is adopted on the first call, when it moved by more than
   * 30 s, or when this response had a smaller RTT than the one in use.
   */
  syncServerTime(serverTime: number, rtt: number): void {
    const offset = serverTime - this.localNow() + rtt / 2;
    if (this.#offset === undefined || this.#rtt === undefined
      || Math.abs(this.#offset - offset) > OFFSET_JUMP_MS || rtt < this.#rtt) {
      this.#offset = offset;
      this.#rtt = rtt;
    }
  }

  /** `TimeTool.currentTime`: what goes into `head.timestamp`. */
  get currentTime(): number {
    const local = this.localNow();
    return this.#offset === undefined ? local : local + this.#offset;
  }

  /** The offset in use, undefined before the first sync. */
  get offset(): number | undefined {
    return this.#offset;
  }

  get rtt(): number | undefined {
    return this.#rtt;
  }
}
