// `cmdSequence` follows the connection a request goes over (`NetClientClover` keeps two):
// the login connection and the front connection.

/** Login connection (`NetClient.sendLogin` → `NetProtocolType.Direct`): every request is sent at once with `cmdSequence` 0. */
export class LoginSequence {
  next(): number {
    return 0;
  }
}

/**
 * Front connection (`NetConnection.send`): the first request of the connection — the handshake, which
 * the game sends as `UpCmdLogin` — is 0; every later one is `++requestSequence`, heartbeats included
 * because they go through the same `send()`.
 */
export class FrontSequence {
  #seq = 0;
  #opened = false;

  get isOpen(): boolean {
    return this.#opened;
  }

  /** The sequence of the handshake request. */
  open(): number {
    this.#seq = 0;
    this.#opened = true;
    return 0;
  }

  /** The sequence `next()` would return, without taking it: 0 while the connection is closed. */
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
