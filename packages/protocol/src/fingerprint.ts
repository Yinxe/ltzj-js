// Android 客户端在网络上的表现。
//
// 两个指纹都来自对 APK 的读取，而非对真机的抓包：
//
// - HTTP：`com.cocos.lib.CocosHttpURLConnection`（`classes2.dex`）加到请求上的
//   请求头，以及游戏 JS 通过 `XMLHttpRequest.setRequestHeader` 设置的内容。
// - TLS：Android 的 `HttpsURLConnection` 的行为——它的 `SSLContext` 是平台默认值，
//   在 Android 10+ 上即 Conscrypt，采用平台的密码套件/组/签名算法顺序。
//
// 两者都未与真机抓包核对过。请求头的*值*是来自代码的事实；
// 请求头的*顺序*是推断的（Android 的 `HttpURLConnectionImpl` 按插入顺序保留
// 用户请求头，然后添加 `Host`、`Connection`、`User-Agent`、`Content-Length`）。
//
// 服务器目前不加这些也能接受该库发送的请求，因此它是一个可选项，
// 而非默认项；见 docs/api.md 的「指纹」。

/** Android 设备的 `http.agent`：`Dalvik/2.1.0 (Linux; U; Android 13; 2201123C Build/TP1A…)`。 */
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

/** 几个可供伪装的设备；默认是 Android 13 上常见的小米机型。 */
export const ANDROID_DEVICES: Readonly<Record<string, AndroidDevice>> = {
  'xiaomi-13': { release: '13', model: '2201123C', build: 'TP1A.220624.014' },
  'pixel-6': { release: '14', model: 'Pixel 6', build: 'AP2A.240605.024' },
  'huawei-11': { release: '11', model: 'NOH-AN00', build: 'HUAWEINOH-AN00' },
};

export interface HeaderContext {
  url: URL;
  /** 加密后请求体的长度。 */
  bodyLength: number;
}

export interface HeaderSpec {
  name: string;
  /** 固定值，或根据请求生成的值。 */
  value: string | ((ctx: HeaderContext) => string);
}

export interface HttpFingerprint {
  name: string;
  /** 按它们在网络上发送的顺序排列。 */
  headers: readonly HeaderSpec[];
}

/**
 * 一个 `/p.f` 请求的请求头，按发送顺序排列。
 *
 * - `Accept-Encoding: identity` —— 在建立连接时由 `CocosHttpURLConnection.createHttpURLConnection`
 *   设置（`httpURLConnection.setRequestProperty("Accept-Encoding", "identity")`），这也是客户端在
 *   游戏通道上不接受 gzip 的原因。
 * - `content-type: application/octet-stream` —— 游戏 JS，`NetConnectionHttp.ts`
 *   （`t.setRequestHeader("content-type", "application/octet-stream")`），保持那里的全小写写法。
 * - `Host`、`Connection: Keep-Alive`、`User-Agent: Dalvik/…`、`Content-Length` —— 由 Android 的
 *   `HttpURLConnectionImpl` 添加。顺序为推断。
 *
 * 没有 `Accept`、`Accept-Language` 或 `Origin`：`HttpURLConnection` 不会添加这些请求头。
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
  /** OpenSSL 密码套件名称，按提供顺序排列。 */
  ciphers: readonly string[];
  /** 命名组，按顺序排列；即 OpenSSL 的 `ecdhCurve`。 */
  curves: string;
  /** 签名算法，按顺序排列；即 OpenSSL 的 `sigalgs`。 */
  sigalgs: string;
  /** 提供的 ALPN 协议；Android 的 `HttpURLConnection` 只使用 HTTP/1.1。 */
  alpn: readonly string[];
  /** 所模仿的对象。 */
  source: string;
  /** Node 无法复现的部分，直白说明。 */
  gap?: string;
}

/**
 * Android 13 / Conscrypt 默认值，按 Conscrypt 的顺序：先是 TLS 1.3 套件，再是
 * 以 ECDHE + AEAD 开头的 TLS 1.2 套件，最后是 CBC 备选。
 *
 * 密码套件列表、组、签名算法以及不使用 HTTP/2，都能通过 Node 的 `tls` 模块实现。
 * **ClientHello 扩展的顺序**则不能：它由 OpenSSL 决定，因此即使这里
 * 全部设置正确，该握手的 JA3 哈希也不会与 Conscrypt 相同。见
 * docs/api.md。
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
    'ECDSA+SHA256',
    'ECDSA+SHA384',
    'ECDSA+SHA512',
    'RSA-PSS+SHA256',
    'RSA-PSS+SHA384',
    'RSA-PSS+SHA512',
    'RSA+SHA256',
    'RSA+SHA384',
    'RSA+SHA512',
    'ECDSA+SHA1',
    'RSA+SHA1',
  ].join(':'),
  alpn: ['http/1.1'],
  source: 'Android 13 Conscrypt defaults through java.net.HttpsURLConnection',
  gap:
    "Node/OpenSSL fixes the ClientHello extension order, so the JA3 hash is not Conscrypt's; " +
    'cipher list, groups, signature algorithms, TLS versions and ALPN are.',
};

/** 用于日志的可读单行描述。 */
export function describeTlsFingerprint(profile: TlsFingerprint): string {
  return (
    `${profile.name}: ${profile.minVersion}..${profile.maxVersion}, ${profile.ciphers.length} ciphers, ` +
    `curves ${profile.curves}, alpn ${profile.alpn.join('/')}`
  );
}
