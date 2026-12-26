// A `Transport` that sends the request over `node:https` with the Android client's headers and TLS
// settings (see `fingerprint.ts`), instead of the platform `fetch`.
//
// Why not `fetch`: undici chooses the header order, adds `accept`/`accept-encoding`/`user-agent` of
// its own, negotiates HTTP/2 over ALPN and offers its own cipher list. None of that can be pushed
// aside from the outside, and all of it shows up in an HTTP or TLS fingerprint.

import http from 'node:http';
import https from 'node:https';
import {
  ANDROID_COCOS_HTTP, ANDROID_CONSCRYPT_TLS,
  type HeaderContext, type HttpFingerprint, type TlsFingerprint,
} from './fingerprint.ts';
import type { PostResult, Transport } from './transport.ts';

export interface Http1TransportOptions {
  /** Headers and their order; default `ANDROID_COCOS_HTTP`. `false` sends only `content-type`. */
  http?: HttpFingerprint | false;
  /** TLS settings; default `ANDROID_CONSCRYPT_TLS`. */
  tls?: TlsFingerprint;
  /**
   * Reuse one socket, as the client's single `HttpURLConnection` does. Default true; with it the
   * requests of one connection go down one TCP/TLS session in order, as on the phone.
   */
  keepAlive?: boolean;
  /** For tests: the `https.Agent` to use instead of one built from `tls`. */
  agent?: https.Agent;
}

/** The flat `[name, value, name, value, …]` list `node:http` takes to keep the header order. */
export function wireHeaders(profile: HttpFingerprint, ctx: HeaderContext): string[] {
  const out: string[] = [];
  for (const header of profile.headers) {
    const value = typeof header.value === 'function' ? header.value(ctx) : header.value;
    out.push(header.name, value);
  }
  return out;
}

/** What `tls.connect` / `https.Agent` are given for a profile. */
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
  const httpProfile = options.http === false ? undefined : options.http ?? ANDROID_COCOS_HTTP;
  const tls = options.tls ?? ANDROID_CONSCRYPT_TLS;
  const keepAlive = options.keepAlive ?? true;
  const httpsAgent = options.agent ?? new https.Agent({ keepAlive, maxSockets: 1, ...tlsAgentOptions(tls) });
  const httpAgent = new http.Agent({ keepAlive, maxSockets: 1 });

  return (url, body, timeoutMs) => new Promise<PostResult>((resolve, reject) => {
    const target = new URL(url);
    const secure = target.protocol === 'https:';
    const headers = httpProfile === undefined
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
