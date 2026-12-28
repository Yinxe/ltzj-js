// `head.timestamp` 是 `TimeTool.currentTime`：处理第一个响应之前为本地时间，之后为
// 本地时间加上一个偏移量，该偏移量根据每个响应的 `head.timestamp` 保持同步（`TimeTool.ts`）。

const OFFSET_JUMP_MS = 30_000;

export class ServerClock {
  #offset?: number;
  #rtt?: number;
  readonly localNow: () => number;

  constructor(localNow: () => number = () => Date.now()) {
    this.localNow = localNow;
  }

  /** `TimeTool.reset`：登录流程开始时没有偏移量。 */
  reset(): void {
    this.#offset = undefined;
    this.#rtt = undefined;
  }

  /** `TimeTool.syncFromResponse`：非正的服务器时间会被忽略，负数或缺失的 RTT 按 0 计算。 */
  syncFromResponse(serverTime: number, sendAt: number, receiveAt: number): void {
    if (!(serverTime > 0)) return;
    const raw = receiveAt - sendAt;
    const rtt = sendAt > 0 && Number.isFinite(raw) && raw >= 0 ? raw : 0;
    this.syncServerTime(serverTime, rtt);
  }

  /**
   * `TimeTool.syncServerTime`：在首次调用、偏移量变化超过 30 秒，或本次响应的 RTT
   * 小于当前使用的 RTT 时采用该偏移量。
   */
  syncServerTime(serverTime: number, rtt: number): void {
    const offset = serverTime - this.localNow() + rtt / 2;
    if (
      this.#offset === undefined ||
      this.#rtt === undefined ||
      Math.abs(this.#offset - offset) > OFFSET_JUMP_MS ||
      rtt < this.#rtt
    ) {
      this.#offset = offset;
      this.#rtt = rtt;
    }
  }

  /** `TimeTool.currentTime`：写入 `head.timestamp` 的值。 */
  get currentTime(): number {
    const local = this.localNow();
    return this.#offset === undefined ? local : local + this.#offset;
  }

  /** 当前使用的偏移量，首次同步前为 undefined。 */
  get offset(): number | undefined {
    return this.#offset;
  }

  get rtt(): number | undefined {
    return this.#rtt;
  }
}
