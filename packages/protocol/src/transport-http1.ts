// 通过 `node:https` 发送请求的 `Transport`，使用 Android 客户端的请求头和 TLS 设置
// （见 `fingerprint.ts`），而非平台 `fetch`。
//
// 为什么不用 `fetch`：undici 决定请求头顺序，自行添加 `accept`/`accept-encoding`/`user-agent`，
// 通过 ALPN 协商 HTTP/2，并提供自己的密码套件列表。这些都无法从外部绕开，
// 且都会体现在 HTTP 或 TLS 指纹中。

import http from 'node:http';
import https from 'node:https';
import {
  ANDROID_COCOS_HTTP,
  ANDROID_CONSCRYPT_TLS,
  type HeaderContext,
  type HttpFingerprint,
  type TlsFingerprint,
} from './fingerprint.ts';
import type { PostResult, Transport } from './transport.ts';

export interface Http1TransportOptions {
  /** 请求头及其顺序；默认为 `ANDROID_COCOS_HTTP`。设为 `false` 时只发送 `content-type`。 */
  http?: HttpFingerprint | false;
  /** TLS 设置；默认为 `ANDROID_CONSCRYPT_TLS`。 */
  tls?: TlsFingerprint;
  /**
   * 复用一个 socket，与客户端的单个 `HttpURLConnection` 行为一致。默认为 true；启用后，
   * 一条连接的请求会按顺序经由同一个 TCP/TLS 会话发出，与手机上相同。
   */
  keepAlive?: boolean;
  /** 用于测试：替代根据 `tls` 构建的 `https.Agent`。 */
  agent?: https.Agent;
}

/** `node:http` 用来保持请求头顺序的扁平 `[name, value, name, value, …]` 列表。 */
export function wireHeaders(profile: HttpFingerprint, ctx: HeaderContext): string[] {
  const out: string[] = [];
  for (const header of profile.headers) {
    const value = typeof header.value === 'function' ? header.value(ctx) : header.value;
    out.push(header.name, value);
  }
  return out;
}

/** 根据 `profile` 提供给 `tls.connect` / `https.Agent` 的参数。 */
export function tlsAgentOptions(profile: TlsFingerprint): https.AgentOptions {
  return {
    minVersion: profile.minVersion,
    maxVersion: profile.maxVersion,
    ciphers: profile.ciphers.join(':'),
    ecdhCurve: profile.curves,
    sigalgs: profile.sigalgs,
    ALPNProtocols: [...profile.alpn],
  };
}

export function http1Transport(options: Http1TransportOptions = {}): Transport {
  const httpProfile = options.http === false ? undefined : (options.http ?? ANDROID_COCOS_HTTP);
  const tls = options.tls ?? ANDROID_CONSCRYPT_TLS;
  const keepAlive = options.keepAlive ?? true;
  const httpsAgent = options.agent ?? new https.Agent({ keepAlive, maxSockets: 1, ...tlsAgentOptions(tls) });
  const httpAgent = new http.Agent({ keepAlive, maxSockets: 1 });

  return (url, body, timeoutMs) =>
    new Promise<PostResult>((resolve, reject) => {
      const target = new URL(url);
      const secure = target.protocol === 'https:';
      const headers =
        httpProfile === undefined
          ? ['content-type', 'application/octet-stream', 'Host', target.host, 'Content-Length', String(body.length)]
          : wireHeaders(httpProfile, { url: target, bodyLength: body.length });

      const request = (secure ? https : http).request(target, {
        method: 'POST',
        agent: secure ? httpsAgent : httpAgent,
        headers,
      });

      const timer = setTimeout(() => {
        request.destroy(new Error(`request timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      timer.unref?.();

      request.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      request.on('response', (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
        response.on('end', () => {
          clearTimeout(timer);
          resolve({ status: response.statusCode ?? 0, bytes: new Uint8Array(Buffer.concat(chunks)) });
        });
      });

      request.end(Buffer.from(body));
    });
}
