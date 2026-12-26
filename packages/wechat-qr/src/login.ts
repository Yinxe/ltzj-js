// The SDK's QR login as one `CredentialProvider`: `PhoneLoginFragment`'s QR button →
// `WXLoginPlugin.requireQRCode` → `LoginActivity.onWxQRCodeAuthFinish` → `WXLoginPlugin.onQRCodeLogin`
// → `UserApi.wxLogin`.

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
 * `wxAppID` of the UG config (`/user/device/init`), as read on 2026-12-26: the 移动应用 the Android
 * build of this game logs in with.
 *
 * 公开标识符，不是密钥：它就在每个微信 OAuth 链接的 `appid=` 里（包括扫码确认页），也在 APK 里。
 * GitHub 的 secret scanning 会把它当 “Tencent WeChat API App ID” 报出来，那是误报——它没有可泄露的
 * 权限，需要保密的是 AppSecret，那个不在本仓库里。
 */
export const DEFAULT_WECHAT_APP_ID = 'wx6673370e24cf0f9f';

/** How long to wait before a lost poll is tried again. */
export const POLL_RETRY_DELAY_MS = 1000;

export interface WeChatQrLoginOptions extends DeviceIdOptions {
  /** Default `DEFAULT_WECHAT_APP_ID`. */
  appId?: string;
  /** `UpCmdXsdkConfig`: `{ baseUrl: url, appId: id, appKey: key }`. */
  ug: UgCredentials;
  /** `XSDK_CHANNEL_ID` of the manifest; absent in this game, so 0. */
  channelId?: number;
  /** For both the UG and the WeChat requests; default the global `fetch`. */
  fetch?: Fetch;
  /** Quiet zone of `terminal`, in modules; `qrTerminal`'s default. */
  margin?: number;
  /** Default: logs nothing. */
  log?: Logger;
  /** Give up waiting for the scan after this many ms. Default: until WeChat expires the QR code. */
  timeoutMs?: number;
  /** Lost long-polls to try again before giving up. Default 2. */
  pollRetries?: number;
  /** For tests; default the global timers and `crypto.randomInt`. */
  now?: () => number;
  random?: (maxExclusive: number) => number;
  sleep?: (ms: number) => Promise<void>;
}

/** `onAuthGotQrcode`: what the SDK would show. */
export interface QrCodeEvent {
  uuid: string;
  /** `appname`: 雷霆战机集结 */
  appName: string;
  /** `qrcodebase64`, decoded. What `WXQRCodeFragment` shows; a JPEG today. */
  image: Uint8Array;
  /** The same image for an `<img src>`, for a browser. */
  dataUrl: string;
  /** What the QR code encodes, when the image could be read: `https://open.weixin.qq.com/connect/confirm?uuid=…`. */
  url?: string;
  /** The QR code as lines for a colour terminal, when the image could be read. */
  terminal?: string;
  /** Why `url` and `terminal` are missing, when they are. */
  error?: string;
}

export interface WeChatQrLoginEvents {
  /** The QR code is ready to be scanned. */
  qrcode: (qr: QrCodeEvent) => void;
  /** `onQrcodeScanned`: scanned, waiting for the confirmation on the phone. */
  scanned: () => void;
}

export class WeChatQrLogin implements CredentialProvider {
  readonly kind = 'wechat-qr' as const;
  readonly appId: string;
  /** The `deviceID` sent with `/user/wxLogin`. */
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

  /** `IDiffDevOAuth.stopAuth`: the running `obtainLoginResult()` rejects with `stopped`. */
  cancel(): void {
    this.running?.abort();
  }

  /**
   * The whole flow: ticket → QR code (`qrcode` event) → polls (`scanned` event) → the WeChat OAuth
   * `code` → `/user/wxLogin` → the `loginResult` the game's `UpCmdAppLogin` takes.
   */
  async obtainLoginResult(): Promise<XsdkLoginResult> {
    if (this.running) throw new Error('a QR login is already running');
    const controller = new AbortController();
    this.running = controller;
    let timedOut = false;
    const timer = this.timeoutMs === undefined ? undefined : setTimeout(() => {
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

  /** `UserApi.wxLoginTicket`. */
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

  /** `WXLoginPlugin.requireQRCode` → `onAuthGotQrcode` → `LoginActivity.onGetWxQRCode`. */
  private async qrcode(ticket: string, signal: AbortSignal): Promise<{ uuid: string }> {
    const startedAt = this.now();
    const answer = await this.wechat.fetchQrcode({
      appId: this.appId,
      nonce: randomNonce(this.random),
      timestamp: String(Math.floor(this.now() / 1000)),
      ticket,
    }, signal);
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

  /** `OpenSdkNoopingTask` until `onAuthFinish` with the `wx_code`. */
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
        // a long-poll that broke off says nothing about the QR code: ask again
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
        this.log.info('scanned, waiting for the confirmation on the phone', { event: 'scanned', data: { poll: pollCount } });
        this.listeners.emit('scanned');
      } else if (poll.status === WX_QR_STATUS.CONFIRMED && poll.code !== undefined) {
        this.log.info('confirmed', { event: 'confirmed', data: { poll: pollCount } });
        return poll.code;
      } else {
        this.log.debug(`poll ${pollCount}: waiting for the scan`, { event: 'poll', data: { poll: pollCount } });
      }
    }
  }

  /** `WXLoginPlugin.onQRCodeLogin` → `UserApi.wxLogin`. */
  private async exchange(code: string, signal: AbortSignal): Promise<XsdkLoginResult> {
    this.throwIfStopped(signal);
    const startedAt = this.now();
    try {
      const loginResult = await this.ug.wxLogin({ deviceId: this.deviceId, code, channelId: this.channelId });
      this.log.info(`UG login ok: uid ${loginResult.uid}`, { event: 'ug.login', durationMs: this.now() - startedAt });
      return loginResult;
    } catch (err) {
      throw new QrLoginError('ug-login', `the UG server did not accept the WeChat code: ${describeError(err)}`, {
        cause: err, status: err instanceof UgApiError ? err.code : undefined,
      });
    }
  }

  private throwIfStopped(signal: AbortSignal): void {
    if (signal.aborted) throw stoppedError();
  }
}
