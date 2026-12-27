// The `*Info` requests of the panels the daily items live in (`daily.ts`): what the client sends
// when the player opens those panels, and inside the one `UpCmdMultiRequest` its main page sends at
// every login (`NetHandleCloverImpl.fetchPlayerData`). The console sends them one by one, right
// after the login pipeline, each with the fields the client gives it.
//
// This is a subset of that main-page request — the panels behind the daily items plus the
// privilege card, which decides whether an ad-gated item can be taken without an ad. The rest of
// the main page's data is not fetched; see docs/claims.md.

import { isOk, type GameResponse, type ProtocolClient } from '@ltzj/protocol';
import { GAME_TABLES, type GameTables } from './game-tables.ts';
import { noopLogger } from './log/index.ts';
import type { Logger } from './log/types.ts';
import { NoPacing, Pacing } from './pacing.ts';
import { SYSTEM_UNLOCK, systemLock, type StageCounts } from './unlock.ts';

/** One panel request: the `UpCmd`, the fields the client sets, and the `DownCmd` that answers it. */
export interface PanelRequest {
  cmd: string;
  input: Record<string, unknown>;
  /** The key of a `PanelData`: the answering command's name. */
  down: string;
  /**
   * Only sent while this `SystemUnlock` is not locked — `sendDecadeUniteInfoRequestData` and
   * `sendSEquipShopInfoRequestData` return without sending otherwise.
   */
  unlock?: number;
}

/** In the order of the client's main-page request. */
export const PANEL_REQUESTS: readonly PanelRequest[] = [
  { cmd: 'UpCmdIdleBonusInfo', input: {}, down: 'DownCmdIdleBonusInfo' },
  { cmd: 'UpCmdFundInfo', input: {}, down: 'DownCmdFundInfo' },
  { cmd: 'UpCmdPrivilegeCardInfo', input: {}, down: 'DownCmdPrivilegeCardInfo' },
  { cmd: 'UpCmdTreasureHunt', input: {}, down: 'DownCmdTreasureHunt' },
  { cmd: 'UpCmdStorePeriodInfo', input: {}, down: 'DownCmdStorePeriodInfo' },
  { cmd: 'UpCmdDecadeUniteInfo', input: {}, down: 'DownCmdDecadeUniteInfo', unlock: SYSTEM_UNLOCK.DecadeUnite },
  // `sendTurnTableShowRequestData`: `isRefresh = false`
  { cmd: 'UpCmdTurnTableShow', input: { isRefresh: false }, down: 'DownCmdTurnTableShow' },
  // the main page sends `manualOpen = false`; only the 兑换 tab's own request sets it
  { cmd: 'UpCmdSEquipShopInfo', input: { manualOpen: false }, down: 'DownCmdSEquipShopInfo', unlock: SYSTEM_UNLOCK.SEquipShop },
];

/** The answers of the panel requests, without their `head`, by `DownCmd` name. */
export type PanelData = Record<string, Record<string, unknown>>;

/** A response without its `head`: what the client's handlers read (`e.data`). */
export function bodyOf(response: GameResponse): Record<string, unknown> {
  return Object.fromEntries(Object.entries(response).filter(([key]) => key !== 'head'));
}

export interface PanelsOptions {
  log?: Logger;
  /** The pause between two panel requests; default the pacing of the pipeline, `false` for none. */
  pacing?: Pacing | false;
  /** Default: the packaged tables. */
  tables?: GameTables;
}

export class Panels {
  readonly #protocol: ProtocolClient;
  readonly #log: Logger;
  readonly #pacing: Pacing;
  readonly #tables: GameTables;

  constructor(protocol: ProtocolClient, options: PanelsOptions = {}) {
    this.#protocol = protocol;
    this.#log = (options.log ?? noopLogger).child('panels');
    this.#pacing = options.pacing === false ? new NoPacing() : options.pacing ?? new Pacing();
    this.#tables = options.tables ?? GAME_TABLES;
  }

  /**
   * Every panel request the player's stage progress allows, one after the other. A request the
   * server does not answer well is left out, as the client leaves that panel's data unset.
   */
  async fetch(counts: StageCounts): Promise<PanelData> {
    const panels: PanelData = {};
    for (const request of PANEL_REQUESTS) {
      if (request.unlock !== undefined && systemLock(this.#tables, request.unlock, counts).locked) continue;
      const body = await this.request(request.cmd);
      if (body !== undefined) panels[request.down] = body;
    }
    return panels;
  }

  /** One panel request; its answer without the `head`, or `undefined` when it did not succeed. */
  async request(cmd: string): Promise<Record<string, unknown> | undefined> {
    const request = PANEL_REQUESTS.find((entry) => entry.cmd === cmd);
    if (request === undefined) throw new Error(`${cmd} is not a panel request`);
    await this.#pacing.wait();
    let response: GameResponse;
    try {
      response = await this.#protocol.front.send(request.cmd, request.input, { allowFailure: true });
    } catch (err) {
      this.#log.warn(`${cmd} failed: ${String(err)}`, { event: 'panels.error', data: { cmd } });
      return undefined;
    }
    if (!isOk(response)) {
      this.#log.warn(`${cmd} answered state ${response.head.state}`, {
        event: 'panels.state', data: { cmd, state: response.head.state },
      });
      return undefined;
    }
    this.#log.debug(`${cmd} ok`, { event: 'panels.step', data: { cmd } });
    return bodyOf(response);
  }
}
