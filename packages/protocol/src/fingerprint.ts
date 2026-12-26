// What the Android client looks like on the wire.
//
// Two fingerprints, both read out of the APK rather than captured from a phone:
//
// - HTTP: the request headers `com.cocos.lib.CocosHttpURLConnection` (`classes2.dex`) puts on the
//   request, plus what the game's JS sets through `XMLHttpRequest.setRequestHeader`.
// - TLS: what Android's `HttpsURLConnection` does — its `SSLContext` is the platform default, which
//   on Android 10+ is Conscrypt with the platform cipher/group/signature-algorithm order.
//
// Neither has been checked against a packet capture of a real phone. The header *values* are facts
// from the code; the header *order* is inferred (Android's `HttpURLConnectionImpl` keeps user headers
// in insertion order, then adds `Host`, `Connection`, `User-Agent`, `Content-Length`).
//
// The server accepts what the library sends now without any of this, so it is an option, not a
// default; see docs/api.md, 「指纹」.

/** `http.agent` of an Android device: `Dalvik/2.1.0 (Linux; U; Android 13; 2201123C Build/TP1A…)`. */
export function dalvikUserAgent(device: AndroidDevice = {}): string {
  const { release = '13', model = '2201123C', build = 'TP1A.220624.014' } = device;
  return `Dalvik/2.1.0 (Linux; U; Android ${release}; ${model} Build/${build})`;
}

export interface AndroidDevice {
  /** `ro.build.version.release` */
  release?: string;
  /** `ro.product.model` */
  model?: string;
  /** `ro.build.id` + `ro.build.version.incremental` */
  build?: string;
}

/** A few devices to pass off as; the default is a common Xiaomi on Android 13. */
export const ANDROID_DEVICES: Readonly<Record<string, AndroidDevice>> = {
  'xiaomi-13': { release: '13', model: '2201123C', build: 'TP1A.220624.014' },
  'pixel-6': { release: '14', model: 'Pixel 6', build: 'AP2A.240605.024' },
  'huawei-11': { release: '11', model: 'NOH-AN00', build: 'HUAWEINOH-AN00' },
};

export interface HeaderContext {
  url: URL;
  /** Length of the encrypted request body. */
  bodyLength: number;
}

export interface HeaderSpec {
  name: string;
  /** A fixed value, or one made from the request. */
  value: string | ((ctx: HeaderContext) => string);
}

export interface HttpFingerprint {
  name: string;
  /** In the order they go out on the wire. */
  headers: readonly HeaderSpec[];
}

/**
 * The headers of one `/p.f` request, in the order they go out.
 *
 * - `Accept-Encoding: identity` — `CocosHttpURLConnection.createHttpURLConnection`, set when the
 *   connection is made (`httpURLConnection.setRequestProperty("Accept-Encoding", "identity")`), which
 *   is why the client does not take gzip on the game channel.
 * - `content-type: application/octet-stream` — the game's JS, `NetConnectionHttp.ts`
 *   (`t.setRequestHeader("content-type", "application/octet-stream")`), lowercase as written there.
 * - `Host`, `Connection: Keep-Alive`, `User-Agent: Dalvik/…`, `Content-Length` — added by Android's
 *   `HttpURLConnectionImpl`. Order inferred.
 *
 * No `Accept`, `Accept-Language` or `Origin`: `HttpURLConnection` adds none of them.
 */
export function androidHttp(userAgent: string = dalvikUserAgent()): HttpFingerprint {
  return {
    name: 'android-cocos',
    headers: [
      { name: 'Accept-Encoding', value: 'identity' },
      { name: 'content-type', value: 'application/octet-stream' },
      { name: 'Host', value: ({ url }) => url.host },
      { name: 'Connection', value: 'Keep-Alive' },
      { name: 'User-Agent', value: userAgent },
      { name: 'Content-Length', value: ({ bodyLength }) => String(bodyLength) },
    ],
  };
}

export const ANDROID_COCOS_HTTP: HttpFingerprint = androidHttp();

export interface TlsFingerprint {
  name: string;
  minVersion: 'TLSv1.2' | 'TLSv1.3';
  maxVersion: 'TLSv1.2' | 'TLSv1.3';
  /** OpenSSL cipher names, in the order they are offered. */
  ciphers: readonly string[];
  /** Named groups, in order; OpenSSL's `ecdhCurve`. */
  curves: string;
  /** Signature algorithms, in order; OpenSSL's `sigalgs`. */
  sigalgs: string;
  /** ALPN protocols offered; Android's `HttpURLConnection` speaks HTTP/1.1 only. */
  alpn: readonly string[];
  /** What this is imitating. */
  source: string;
  /** What Node cannot reproduce, said plainly. */
  gap?: string;
}

/**
 * Android 13 / Conscrypt defaults, in Conscrypt's order: TLS 1.3 suites, then the TLS 1.2 ones
 * starting with ECDHE + AEAD, then the CBC fallbacks.
 *
 * The cipher list, the groups, the signature algorithms and the absence of HTTP/2 are all reachable
 * from Node's `tls` module. The **order of the ClientHello extensions** is not: OpenSSL decides it,
 * so the JA3 hash of this handshake will not be Conscrypt's even with everything here set. See
 * docs/api.md.
 */
export const ANDROID_CONSCRYPT_TLS: TlsFingerprint = {
  name: 'android-conscrypt',
  minVersion: 'TLSv1.2',
  maxVersion: 'TLSv1.3',
  ciphers: [
    'TLS_AES_128_GCM_SHA256',
    'TLS_AES_256_GCM_SHA384',
    'TLS_CHACHA20_POLY1305_SHA256',
    'ECDHE-ECDSA-AES128-GCM-SHA256',
    'ECDHE-ECDSA-AES256-GCM-SHA384',
    'ECDHE-RSA-AES128-GCM-SHA256',
    'ECDHE-RSA-AES256-GCM-SHA384',
    'ECDHE-ECDSA-CHACHA20-POLY1305',
    'ECDHE-RSA-CHACHA20-POLY1305',
    'DHE-RSA-AES128-GCM-SHA256',
    'DHE-RSA-AES256-GCM-SHA384',
    'ECDHE-ECDSA-AES128-SHA',
    'ECDHE-RSA-AES128-SHA',
    'ECDHE-ECDSA-AES256-SHA',
    'ECDHE-RSA-AES256-SHA',
    'DHE-RSA-AES128-SHA',
    'DHE-RSA-AES256-SHA',
    'AES128-GCM-SHA256',
    'AES256-GCM-SHA384',
    'AES128-SHA',
    'AES256-SHA',
  ],
  curves: 'X25519:P-256:P-384:P-521',
  sigalgs: [
    'ECDSA+SHA256', 'ECDSA+SHA384', 'ECDSA+SHA512',
    'RSA-PSS+SHA256', 'RSA-PSS+SHA384', 'RSA-PSS+SHA512',
    'RSA+SHA256', 'RSA+SHA384', 'RSA+SHA512',
    'ECDSA+SHA1', 'RSA+SHA1',
  ].join(':'),
  alpn: ['http/1.1'],
  source: 'Android 13 Conscrypt defaults through java.net.HttpsURLConnection',
  gap: 'Node/OpenSSL fixes the ClientHello extension order, so the JA3 hash is not Conscrypt\'s; '
    + 'cipher list, groups, signature algorithms, TLS versions and ALPN are.',
};

/** A readable one-liner for the log. */
export function describeTlsFingerprint(profile: TlsFingerprint): string {
  return `${profile.name}: ${profile.minVersion}..${profile.maxVersion}, ${profile.ciphers.length} ciphers, `
    + `curves ${profile.curves}, alpn ${profile.alpn.join('/')}`;
}
