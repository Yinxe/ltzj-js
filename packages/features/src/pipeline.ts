// Android 客户端在 `UpCmdLogin` 之后发送的请求，顺序与 `UILogin.ts` 中一致。
//
// `UILogin.startOwnAccountLogin` 将加载流水线构建为步骤列表，每一步完成时调用
// `pipelineFlow()`：
//
//   loadConfig → loadRemoteConfig → clearSingletonData → checkReview → checkHotUpdate
//   → xSdkInitAndLogin (UpCmdXsdkConfig, [UG SDK], UpCmdAppLogin)
//   → doLogin (UpCmdLogin)
//   → fetchPlayerDatas → checkPvpMatch → lateLogin → doIndex → checkInvite
//   → loadClientData → loadClientDataNew → loadNoticeData
//
// `UpCmdLogin` 之前的两步由本库的 `Auth.appLogin()` 完成；CDN 和本地步骤
// （`loadRemoteConfig`、`checkReview`、`checkHotUpdate`、`checkInvite`、`loadNoticeData`）
// 不是游戏协议。握手之后剩下的步骤就是本文件的内容：
//
//   fetchPlayerDatas  UpCmdGetClientVars RECOVER_BATTLE、UpCmdGetClientVars REPORT_CHEAT、
//                     UpCmdFriendList、UpCmdSoloTowerInfo
//   checkPvpMatch     UpCmdPVPMatchCheck——除非 RECOVER_BATTLE 中返回了保存的战斗
//   lateLogin         UpCmdLateLogin（登录连接）
//   doIndex           UpCmdIndex（带 `head.data2`）
//   loadClientData    UpCmdGetClientVars CLIENT_DATA；为空时发送 UpCmdGetClientData
//   loadClientDataNew UpCmdGetClientVars CLIENT_DATA_KEY_NEW
//
// 每个请求都会等待应答后再发下一个，正如手机上的 `SerialQueue` 和流水线回调那样。
// 它们之间的停顿由 `Pacing` 控制。

import type { ChannelName, GameResponse, ProtocolClient, SendOptions } from '@ltzj/protocol';
import { NoPacing, Pacing } from './pacing.ts';
import type { Logger } from './log/types.ts';

/** 客户端发送的每个 `UpCmdGetClientVars` / `UpCmdSetClientVars` 的 `key`（`ClientData.ts`、`ClientDataNew.ts`、`RecoverBattleData.ts`、`ReportCheatData.ts`）。 */
export const CLIENT_VARS = {
  /** `RecoverBattleData.ts` 中的 `const b = "RECOVER_BATTLE"`。 */
  recoverBattle: 'RECOVER_BATTLE',
  /** `ReportCheatData.ts` 中的 `const p = "REPORT_CHEAT"`。 */
  reportCheat: 'REPORT_CHEAT',
  /** `ClientData.ts` 中的 `const P = "CLIENT_DATA"`。 */
  clientData: 'CLIENT_DATA',
  /** `ClientDataNew.ts` 中的 `h.clientVarKey = "CLIENT_DATA_KEY_NEW"`。 */
  clientDataNew: 'CLIENT_DATA_KEY_NEW',
} as const;

export type ClientVarKey = (typeof CLIENT_VARS)[keyof typeof CLIENT_VARS];

/** 请求所属的流水线步骤，名称与 `UILogin.ts` 中一致。 */
export type PipelineStepName =
  'fetchPlayerDatas' | 'checkPvpMatch' | 'lateLogin' | 'doIndex' | 'loadClientData' | 'loadClientDataNew';

export interface ClientPipelineOptions {
  /** 请求之间的停顿；默认使用 `Pacing` 及其默认范围，`false` 表示不等待。 */
  pacing?: Pacing | false;
  /** `CLIENT_DATA` 为空时发送 `UpCmdGetClientData`，与 `ClientData.sendGetClientVarsRequest` 一致。默认 true。 */
  getClientData?: boolean;
  /** 即使返回了保存的战斗也发送 `UpCmdPVPMatchCheck`。默认 false。 */
  forcePvpCheck?: boolean;
  /** `UpCmdIndex` 的 `head.data2`；默认 `''`，即没有 `D007` 时 `Comp007.getData2()` 的返回值。 */
  indexData2?: string;
  /** 即使 `CLIENT_DATA` 有值也发送 `UpCmdGetClientData`；默认 false。 */
  alwaysGetClientData?: boolean;
}

export interface PipelineStep {
  step: PipelineStepName;
  cmd: string;
  channel: ChannelName;
  /** 请求的 `head.cmdSequence`。 */
  seq: number;
  /** 本库在发送该请求前等待了多久。 */
  delayMs: number;
  ok: boolean;
  /** `UpCmdGetClientVars` 步骤的 `DownCmdGetClientVars.value`。 */
  value?: string;
}

export interface ClientPipelineReport {
  steps: PipelineStep[];
  /** 每个 `UpCmdGetClientVars` 返回的内容，按 key 索引。 */
  vars: Record<string, string>;
  /** 客户端会跳过的请求及原因。 */
  skipped: { cmd: string; reason: string }[];
  /** 返回时的 `DownCmdLateLogin.secret`。 */
  secret?: string;
  /** `UpCmdIndex` 的响应。 */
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
   * 执行一次登录后的序列。前置连接必须已经打开（`UpCmdLogin`），且 `UpCmdLateLogin` 与手机上一样
   * 使用登录连接。
   */
  async run(options: ClientPipelineOptions = {}): Promise<ClientPipelineReport> {
    const settings = { ...this.defaultOptions, ...options };
    const pacing = settings.pacing === false ? new NoPacing() : (settings.pacing ?? new Pacing());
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
      const response =
        channel === 'login'
          ? await this.protocol.login.send(cmd, input, sendOptions)
          : await this.protocol.front.send(cmd, input, sendOptions);
      const seq = Number((response as { head?: { cmdSequence?: number } }).head?.cmdSequence ?? -1);
      steps.push({ step, cmd, channel, seq, delayMs, ok: true });
      this.log.debug(`${cmd} ok (${step}, waited ${delayMs} ms)`, {
        event: 'pipeline.step',
        data: { step, cmd, channel, delayMs },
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

    // fetchPlayerDatas：四步子流水线，每一步都等待前一步
    const recoverBattle = await getVar('fetchPlayerDatas', CLIENT_VARS.recoverBattle);
    await getVar('fetchPlayerDatas', CLIENT_VARS.reportCheat);
    await send('fetchPlayerDatas', 'front', 'UpCmdFriendList');
    await send('fetchPlayerDatas', 'front', 'UpCmdSoloTowerInfo');

    // checkPvpMatch: `RecoverBattleData.instance.savedData ? reset + flow : sendCheckPvpMatchState()`
    const savedBattle = isSavedBattle(recoverBattle);
    if (savedBattle && !settings.forcePvpCheck) {
      skipped.push({ cmd: 'UpCmdPVPMatchCheck', reason: 'a saved battle came back in RECOVER_BATTLE' });
      this.log.debug('UpCmdPVPMatchCheck skipped: a saved battle came back in RECOVER_BATTLE', {
        event: 'pipeline.skip',
      });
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
      event: 'pipeline.done',
      data: { requests: steps.length, skipped: skipped.length, durationMs },
    });
    return report;
  }
}

/** `RecoverBattleData.loadFromServer`：值超过 2 个字符时 `savedData = JSON.parse(value)`。 */
export function isSavedBattle(value: string): boolean {
  if (value.length <= 2) return false;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object';
  } catch {
    return false;
  }
}
