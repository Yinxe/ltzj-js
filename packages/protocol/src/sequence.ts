// `cmdSequence` 跟随请求所经过的连接（`NetClientClover` 维护两条）：
// 登录连接和前置连接。

/** 登录连接（`NetClient.sendLogin` → `NetProtocolType.Direct`）：每个请求都立即发送，`cmdSequence` 为 0。 */
export class LoginSequence {
  next(): number {
    return 0;
  }
}

/**
 * 前置连接（`NetConnection.send`）：连接的第一个请求——即握手，游戏以 `UpCmdLogin`
 * 发送——序号为 0；之后的每个请求都是 `++requestSequence`，包括心跳，因为
 * 心跳也经由同一个 `send()` 发送。
 */
export class FrontSequence {
  #seq = 0;
  #opened = false;

  get isOpen(): boolean {
    return this.#opened;
  }

  /** 握手请求的序号。 */
  open(): number {
    this.#seq = 0;
    this.#opened = true;
    return 0;
  }

  /** `next()` 将返回的序号，但不占用它：连接关闭时为 0。 */
  peek(): number {
    return this.#opened ? this.#seq + 1 : 0;
  }

  next(): number {
    if (!this.#opened) throw new Error('the front connection is not open: send the handshake request first');
    return ++this.#seq;
  }

  reset(): void {
    this.#seq = 0;
    this.#opened = false;
  }
}
