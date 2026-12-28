// SDK 的扫码登录作为一个 `CredentialProvider`：`PhoneLoginFragment` 的二维码按钮 →
// `WXLoginPlugin.requireQRCode` → `LoginActivity.onWxQRCodeAuthFinish` → `WXLoginPlugin.onQRCodeLogin`
// → `UserApi.wxLogin`。

import { randomInt } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { noopLogger, type CredentialProvider, type Logger, type XsdkLoginResult } from '@ltzj/features';
import { resolveDeviceId, type DeviceIdOptions } from './device.ts';
import { QrLoginError, UgApiError, describeError } from './errors.ts';
import { imageMime, readQrImage } from './image.ts';
import { qrTerminal } from './terminal.ts';
import type { Fetch } from './types.ts';
import { UgClient, type UgCredentials } from './ug.ts';
import { WeChatQrClient, WX_QR_STATUS, randomNonce, stoppedError, type QrPoll } from './wechat.ts';

/**
 * UG 配置（`/user/device/init`）中的 `wxAppID`，读取于 2026-12-26：本游戏 Android
 * 版本登录时使用的移动应用。
 *
 * 公开标识符，不是密钥：它就在每个微信 OAuth 链接的 `appid=` 里（包括扫码确认页），也在 APK 里。
 * GitHub 的 secret scanning 会把它当 “Tencent WeChat API App ID” 报出来，那是误报——它没有可泄露的
 * 权限，需要保密的是 AppSecret，那个不在本仓库里。
 */
export const DEFAULT_WECHAT_APP_ID = 'wx6673370e24cf0f9f';

/** 丢失的轮询重试前等待多久。 */
export const POLL_RETRY_DELAY_MS = 1000;

export interface WeChatQrLoginOptions extends DeviceIdOptions {
  /** 默认 `DEFAULT_WECHAT_APP_ID`。 */
  appId?: string;
  /** `UpCmdXsdkConfig`：`{ baseUrl: url, appId: id, appKey: key }`。 */
  ug: UgCredentials;
  /** manifest 的 `XSDK_CHANNEL_ID`；本游戏里没有，因此为 0。 */
  channelId?: number;
  /** UG 和微信请求都使用它；默认为全局 `fetch`。 */
  fetch?: Fetch;
  /** `terminal` 的静区，单位为模块；默认取 `qrTerminal` 的默认值。 */
  margin?: number;
  /** 默认：不记录任何日志。 */
  log?: Logger;
  /** 等待扫码超过这么多毫秒后放弃。默认：等到微信使二维码过期。 */
  timeoutMs?: number;
  /** 放弃前对丢失的长轮询的重试次数。默认 2。 */
  pollRetries?: number;
  /** 用于测试；默认使用全局定时器和 `crypto.randomInt`。 */
  now?: () => number;
  random?: (maxExclusive: number) => number;
  sleep?: (ms: number) => Promise<void>;
}

/** `onAuthGotQrcode`：SDK 会展示的内容。 */
export interface QrCodeEvent {
  uuid: string;
  /** `appname`: 雷霆战机集结 */
  appName: string;
  /** `qrcodebase64`，已解码。`WXQRCodeFragment` 展示的内容；如今是 JPEG。 */
  image: Uint8Array;
  /** 同一张图片用于 `<img src>`，供浏览器使用。 */
  dataUrl: string;
  /** 二维码编码的内容（当图片可读取时）：`https://open.weixin.qq.com/connect/confirm?uuid=…`。 */
  url?: string;
  /** 二维码以适合彩色终端的行形式表示（当图片可读取时）。 */
  terminal?: string;
  /** 为什么缺少 `url` 和 `terminal`（当它们确实缺失时）。 */
  error?: string;
}

export interface WeChatQrLoginEvents {
  /** 二维码已准备好可供扫描。 */
  qrcode: (qr: QrCodeEvent) => void;
  /** `onQrcodeScanned`：已扫描，正在等待手机上的确认。 */
  scanned: () => void;
}

export class WeChatQrLogin implements CredentialProvider {
  readonly kind = 'wechat-qr' as const;
  readonly appId: string;
  /** 随 `/user/wxLogin` 发送的 `deviceID`。 */
  readonly deviceId: string;

  private readonly log: Logger;
  private readonly ug: UgClient;
  private readonly wechat: WeChatQrClient;
  private readonly listeners = new EventEmitter();
  private readonly channelId: number;
  private readonly margin: number | undefined;
  private readonly timeoutMs: number | undefined;
  private readonly pollRetries: number;
  private readonly now: () => number;
  private readonly random: (maxExclusive: number) => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private running: AbortController | undefined;

  constructor(options: WeChatQrLoginOptions) {
    this.appId = options.appId ?? DEFAULT_WECHAT_APP_ID;
    this.deviceId = resolveDeviceId(options);
    this.channelId = options.channelId ?? 0;
    this.margin = options.margin;
    this.log = (options.log ?? noopLogger).child('wechat-qr');
    this.ug = new UgClient(options.ug, { fetch: options.fetch, now: options.now });
    this.wechat = new WeChatQrClient({ fetch: options.fetch });
    this.timeoutMs = options.timeoutMs;
    this.pollRetries = options.pollRetries ?? 2;
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? ((maxExclusive) => randomInt(maxExclusive));
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  on<K extends keyof WeChatQrLoginEvents>(event: K, listener: WeChatQrLoginEvents[K]): () => void {
    this.listeners.on(event, listener);
    return () => {
      this.listeners.off(event, listener);
    };
  }

  /** `IDiffDevOAuth.stopAuth`：运行中的 `obtainLoginResult()` 会以 `stopped` 拒绝。 */
  cancel(): void {
    this.running?.abort();
  }

  /**
   * 整个流程：ticket → 二维码（`qrcode` 事件）→ 轮询（`scanned` 事件）→ 微信 OAuth
   * `code` → `/user/wxLogin` → 游戏的 `UpCmdAppLogin` 所接收的 `loginResult`。
   */
  async obtainLoginResult(): Promise<XsdkLoginResult> {
    if (this.running) throw new Error('a QR login is already running');
    const controller = new AbortController();
    this.running = controller;
    let timedOut = false;
    const timer =
      this.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, this.timeoutMs);
    timer?.unref();
    try {
      const ticket = await this.ticket(controller.signal);
      const { uuid } = await this.qrcode(ticket, controller.signal);
      const code = await this.confirmation(uuid, controller.signal);
      return await this.exchange(code, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) {
        throw stoppedError(err, timedOut ? `no confirmation within ${this.timeoutMs} ms` : undefined);
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (this.running === controller) this.running = undefined;
    }
  }

  /** `UserApi.wxLoginTicket`。 */
  private async ticket(signal: AbortSignal): Promise<string> {
    this.throwIfStopped(signal);
    const startedAt = this.now();
    let ticket: string;
    try {
      ticket = await this.ug.wxLoginTicket();
    } catch (err) {
      throw new QrLoginError('ticket', `the UG server gave no ticket: ${describeError(err)}`, { cause: err });
    }
    if (ticket === '') throw new QrLoginError('ticket', 'the UG server gave no ticket');
    this.log.info('ticket ok', { event: 'ticket', durationMs: this.now() - startedAt });
    return ticket;
  }

  /** `WXLoginPlugin.requireQRCode` → `onAuthGotQrcode` → `LoginActivity.onGetWxQRCode`。 */
  private async qrcode(ticket: string, signal: AbortSignal): Promise<{ uuid: string }> {
    const startedAt = this.now();
    const answer = await this.wechat.fetchQrcode(
      {
        appId: this.appId,
        nonce: randomNonce(this.random),
        timestamp: String(Math.floor(this.now() / 1000)),
        ticket,
      },
      signal,
    );
    const read = readQrImage(answer.image);
    const qr: QrCodeEvent = {
      uuid: answer.uuid,
      appName: answer.appName,
      image: answer.image,
      dataUrl: `data:${imageMime(answer.image) ?? 'application/octet-stream'};base64,${Buffer.from(answer.image).toString('base64')}`,
      url: read.text,
      terminal: read.text === undefined ? undefined : qrTerminal(read.text, { margin: this.margin }),
      error: read.error,
    };
    this.log.info(`QR code ready: ${answer.appName}${read.text ? `, version ${read.version}` : ''}`, {
      event: 'qrcode',
      durationMs: this.now() - startedAt,
      data: { imageBytes: answer.image.length, ...(read.error ? { imageError: read.error } : {}) },
    });
    this.listeners.emit('qrcode', qr);
    return answer;
  }

  /** `OpenSdkNoopingTask` 直到带 `wx_code` 的 `onAuthFinish`。 */
  private async confirmation(uuid: string, signal: AbortSignal): Promise<string> {
    let last: number | undefined;
    let retries = this.pollRetries;
    for (let pollCount = 1; ; pollCount++) {
      this.throwIfStopped(signal);
      let poll: QrPoll;
      try {
        poll = await this.wechat.poll(uuid, last, signal);
      } catch (err) {
        if (signal.aborted) throw stoppedError(err);
        // 中断的长轮询并不能说明二维码的状态：再次请求
        if (err instanceof QrLoginError && err.code === 'poll-network' && retries > 0) {
          retries -= 1;
          this.log.warn(`poll lost, asking again (${retries} left): ${describeError(err)}`, { event: 'poll.retry' });
          await this.sleep(POLL_RETRY_DELAY_MS);
          continue;
        }
        throw err;
      }
      last = poll.status;
      if (poll.status === WX_QR_STATUS.SCANNED) {
        this.log.info('scanned, waiting for the confirmation on the phone', {
          event: 'scanned',
          data: { poll: pollCount },
        });
        this.listeners.emit('scanned');
      } else if (poll.status === WX_QR_STATUS.CONFIRMED && poll.code !== undefined) {
        this.log.info('confirmed', { event: 'confirmed', data: { poll: pollCount } });
        return poll.code;
      } else {
        this.log.debug(`poll ${pollCount}: waiting for the scan`, { event: 'poll', data: { poll: pollCount } });
      }
    }
  }

  /** `WXLoginPlugin.onQRCodeLogin` → `UserApi.wxLogin`。 */
  private async exchange(code: string, signal: AbortSignal): Promise<XsdkLoginResult> {
    this.throwIfStopped(signal);
    const startedAt = this.now();
    try {
      const loginResult = await this.ug.wxLogin({ deviceId: this.deviceId, code, channelId: this.channelId });
      this.log.info(`UG login ok: uid ${loginResult.uid}`, { event: 'ug.login', durationMs: this.now() - startedAt });
      return loginResult;
    } catch (err) {
      throw new QrLoginError('ug-login', `the UG server did not accept the WeChat code: ${describeError(err)}`, {
        cause: err,
        status: err instanceof UgApiError ? err.code : undefined,
      });
    }
  }

  private throwIfStopped(signal: AbortSignal): void {
    if (signal.aborted) throw stoppedError();
  }
}
