// The requests the Android client sends after `UpCmdLogin`, in the order `UILogin.ts` sends them.
//
// `UILogin.startOwnAccountLogin` builds the loading pipeline as a list of steps, each one calling
// `pipelineFlow()` when it is done:
//
//   loadConfig → loadRemoteConfig → clearSingletonData → checkReview → checkHotUpdate
//   → xSdkInitAndLogin (UpCmdXsdkConfig, [UG SDK], UpCmdAppLogin)
//   → doLogin (UpCmdLogin)
//   → fetchPlayerDatas → checkPvpMatch → lateLogin → doIndex → checkInvite
//   → loadClientData → loadClientDataNew → loadNoticeData
//
// The two steps before `UpCmdLogin` are this library's `Auth.appLogin()`; the CDN and local ones
// (`loadRemoteConfig`, `checkReview`, `checkHotUpdate`, `checkInvite`, `loadNoticeData`) are not
// game protocol. What is left after the handshake is this file:
//
//   fetchPlayerDatas  UpCmdGetClientVars RECOVER_BATTLE, UpCmdGetClientVars REPORT_CHEAT,
//                     UpCmdFriendList, UpCmdSoloTowerInfo
//   checkPvpMatch     UpCmdPVPMatchCheck — unless a saved battle came back in RECOVER_BATTLE
//   lateLogin         UpCmdLateLogin (login connection)
//   doIndex           UpCmdIndex (with `head.data2`)
//   loadClientData    UpCmdGetClientVars CLIENT_DATA; UpCmdGetClientData when that is empty
//   loadClientDataNew UpCmdGetClientVars CLIENT_DATA_KEY_NEW
//
// Each request waits for the answer before the next one leaves, as `SerialQueue` and the pipeline's
// callbacks do on the phone. The pauses between them are `Pacing`.

import type { ChannelName, GameResponse, ProtocolClient, SendOptions } from '@ltzj/protocol';
import { NoPacing, Pacing } from './pacing.ts';
import type { Logger } from './log/types.ts';

/** The `key` of each `UpCmdGetClientVars` / `UpCmdSetClientVars` the client sends (`ClientData.ts`, `ClientDataNew.ts`, `RecoverBattleData.ts`, `ReportCheatData.ts`). */
export const CLIENT_VARS = {
  /** `RecoverBattleData.ts`: `const b = "RECOVER_BATTLE"` */
  recoverBattle: 'RECOVER_BATTLE',
  /** `ReportCheatData.ts`: `const p = "REPORT_CHEAT"` */
  reportCheat: 'REPORT_CHEAT',
  /** `ClientData.ts`: `const P = "CLIENT_DATA"` */
  clientData: 'CLIENT_DATA',
  /** `ClientDataNew.ts`: `h.clientVarKey = "CLIENT_DATA_KEY_NEW"` */
  clientDataNew: 'CLIENT_DATA_KEY_NEW',
} as const;

export type ClientVarKey = (typeof CLIENT_VARS)[keyof typeof CLIENT_VARS];

/** The pipeline step a request belongs to, named as in `UILogin.ts`. */
export type PipelineStepName =
  | 'fetchPlayerDatas' | 'checkPvpMatch' | 'lateLogin' | 'doIndex' | 'loadClientData' | 'loadClientDataNew';

export interface ClientPipelineOptions {
  /** Pause between requests; default `Pacing` with its own default range, `false` for none. */
  pacing?: Pacing | false;
  /** `UpCmdGetClientData` when `CLIENT_DATA` is empty, as `ClientData.sendGetClientVarsRequest` does. Default true. */
  getClientData?: boolean;
  /** Send `UpCmdPVPMatchCheck` even when a saved battle came back. Default false. */
  forcePvpCheck?: boolean;
  /** `head.data2` of `UpCmdIndex`; default `''`, which is what `Comp007.getData2()` returns without `D007`. */
  indexData2?: string;
  /** Also send `UpCmdGetClientData` when `CLIENT_DATA` has a value; default false. */
  alwaysGetClientData?: boolean;
}

export interface PipelineStep {
  step: PipelineStepName;
  cmd: string;
  channel: ChannelName;
  /** `head.cmdSequence` of the request. */
  seq: number;
  /** How long this library waited before sending it. */
  delayMs: number;
  ok: boolean;
  /** `DownCmdGetClientVars.value`, for the `UpCmdGetClientVars` steps. */
  value?: string;
}

export interface ClientPipelineReport {
  steps: PipelineStep[];
  /** What each `UpCmdGetClientVars` returned, by key. */
  vars: Record<string, string>;
  /** Requests the client would have skipped, and why. */
  skipped: { cmd: string; reason: string }[];
  /** `DownCmdLateLogin.secret`, when it came back. */
  secret?: string;
  /** The `UpCmdIndex` response. */
  index?: GameResponse;
  durationMs: number;
}

export class ClientPipeline {
  readonly protocol: ProtocolClient;
  readonly log: Logger;
  readonly defaultOptions: ClientPipelineOptions;

  constructor(protocol: ProtocolClient, logger: Logger, options: ClientPipelineOptions = {}) {
    this.protocol = protocol;
    this.log = logger.child('pipeline');
    this.defaultOptions = options;
  }

  /**
   * Run the post-login sequence once. The front connection must already be open (`UpCmdLogin`), and
   * the login connection is used for `UpCmdLateLogin` as on the phone.
   */
  async run(options: ClientPipelineOptions = {}): Promise<ClientPipelineReport> {
    const settings = { ...this.defaultOptions, ...options };
    const pacing = settings.pacing === false ? new NoPacing() : settings.pacing ?? new Pacing();
    const startedAt = this.protocol.clock.localNow();
    const steps: PipelineStep[] = [];
    const vars: Record<string, string> = {};
    const skipped: { cmd: string; reason: string }[] = [];

    const send = async (
      step: PipelineStepName,
      channel: ChannelName,
      cmd: string,
      input?: Record<string, unknown>,
      sendOptions?: SendOptions,
    ): Promise<GameResponse> => {
      const delayMs = await pacing.wait();
      const response = channel === 'login'
        ? await this.protocol.login.send(cmd, input, sendOptions)
        : await this.protocol.front.send(cmd, input, sendOptions);
      const seq = Number((response as { head?: { cmdSequence?: number } }).head?.cmdSequence ?? -1);
      steps.push({ step, cmd, channel, seq, delayMs, ok: true });
      this.log.debug(`${cmd} ok (${step}, waited ${delayMs} ms)`, {
        event: 'pipeline.step', data: { step, cmd, channel, delayMs },
      });
      return response;
    };

    const getVar = async (step: PipelineStepName, key: ClientVarKey): Promise<string> => {
      const response = await send(step, 'front', 'UpCmdGetClientVars', { key });
      const value = typeof response.value === 'string' ? response.value : '';
      vars[key] = value;
      const last = steps[steps.length - 1];
      if (last) last.value = value;
      return value;
    };

    // fetchPlayerDatas: a four-step sub-pipeline, each step waiting for the one before
    const recoverBattle = await getVar('fetchPlayerDatas', CLIENT_VARS.recoverBattle);
    await getVar('fetchPlayerDatas', CLIENT_VARS.reportCheat);
    await send('fetchPlayerDatas', 'front', 'UpCmdFriendList');
    await send('fetchPlayerDatas', 'front', 'UpCmdSoloTowerInfo');

    // checkPvpMatch: `RecoverBattleData.instance.savedData ? reset + flow : sendCheckPvpMatchState()`
    const savedBattle = isSavedBattle(recoverBattle);
    if (savedBattle && !settings.forcePvpCheck) {
      skipped.push({ cmd: 'UpCmdPVPMatchCheck', reason: 'a saved battle came back in RECOVER_BATTLE' });
      this.log.debug('UpCmdPVPMatchCheck skipped: a saved battle came back in RECOVER_BATTLE', { event: 'pipeline.skip' });
    } else {
      await send('checkPvpMatch', 'front', 'UpCmdPVPMatchCheck');
    }

    // lateLogin → doIndex
    const late = await send('lateLogin', 'login', 'UpCmdLateLogin');
    const index = await send('doIndex', 'front', 'UpCmdIndex', {}, { data2: settings.indexData2 ?? '' });

    // loadClientData → loadClientDataNew
    const clientData = await getVar('loadClientData', CLIENT_VARS.clientData);
    const empty = clientData.trim().length <= 2;
    if (settings.alwaysGetClientData || (empty && settings.getClientData !== false)) {
      await send('loadClientData', 'front', 'UpCmdGetClientData');
    } else if (empty) {
      skipped.push({ cmd: 'UpCmdGetClientData', reason: 'getClientData is off' });
    }
    await getVar('loadClientDataNew', CLIENT_VARS.clientDataNew);

    const durationMs = this.protocol.clock.localNow() - startedAt;
    const report: ClientPipelineReport = {
      steps,
      vars,
      skipped,
      secret: typeof late.secret === 'string' ? late.secret : undefined,
      index,
      durationMs,
    };
    this.log.info(`pipeline done: ${steps.length} request(s) in ${durationMs} ms`, {
      event: 'pipeline.done', data: { requests: steps.length, skipped: skipped.length, durationMs },
    });
    return report;
  }
}

/** `RecoverBattleData.loadFromServer`: `savedData = JSON.parse(value)` when the value is longer than 2 characters. */
export function isSavedBattle(value: string): boolean {
  if (value.length <= 2) return false;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object';
  } catch {
    return false;
  }
}
