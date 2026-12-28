// 登录流水线中的 `UpCmdIndex` 及玩家数据请求。

import type { GameResponse, ProtocolClient } from '@ltzj/protocol';
import type { Logger } from './log/types.ts';

export class Player {
  readonly log: Logger;

  private readonly protocol: ProtocolClient;
  private readonly anticheat: { enabled: boolean };

  constructor(protocol: ProtocolClient, logger: Logger, anticheat: { enabled: boolean }) {
    this.protocol = protocol;
    this.log = logger.child('player');
    this.anticheat = anticheat;
  }

  /**
   * `UpCmdIndex`：玩家的全部数据。它是每个进程中唯一携带 `head.data2` 的请求
   * （`IndexRequestData` 只添加一次）：除非原生采集器已开启，否则为 `""`。
   */
  async index(): Promise<GameResponse> {
    if (this.anticheat.enabled) {
      this.log.warn(
        'UpCmdIndex: the server switched the native collector on (D007); this library has no such data and sends ""',
      );
    }
    const startedAt = this.protocol.clock.localNow();
    const response = await this.protocol.front.send('UpCmdIndex', {}, { data2: '' });
    this.log.info('UpCmdIndex ok', { event: 'index', durationMs: this.protocol.clock.localNow() - startedAt });
    return response;
  }
}
