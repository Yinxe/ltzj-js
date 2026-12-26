// `UpCmdIndex` and the player data requests of the login pipeline.

import { type GameResponse, type ProtocolClient } from '@ltzj/protocol';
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
   * `UpCmdIndex`: all of the player's data. It is the one request per process that carries
   * `head.data2` (`IndexRequestData` adds it once): `""` unless the native collector is on.
   */
  async index(): Promise<GameResponse> {
    if (this.anticheat.enabled) {
      this.log.warn('UpCmdIndex: the server switched the native collector on (D007); this library has no such data and sends ""');
    }
    const startedAt = this.protocol.clock.localNow();
    const response = await this.protocol.front.send('UpCmdIndex', {}, { data2: '' });
    this.log.info('UpCmdIndex ok', { event: 'index', durationMs: this.protocol.clock.localNow() - startedAt });
    return response;
  }
}
