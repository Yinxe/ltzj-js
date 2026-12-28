import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { loadCatalogSync } from '../src/catalog.ts';
import { ProtocolClient } from '../src/client.ts';
import {
  ANDROID_CONSCRYPT_TLS,
  ANDROID_COCOS_HTTP,
  ANDROID_DEVICES,
  androidHttp,
  dalvikUserAgent,
  describeTlsFingerprint,
} from '../src/fingerprint.ts';
import { http1Transport, tlsAgentOptions, wireHeaders } from '../src/transport-http1.ts';
import { okResponse, responseBytes, stubNs } from './helpers.ts';

test('the Android HTTP profile is the Cocos headers in order', () => {
  assert.deepEqual(
    ANDROID_COCOS_HTTP.headers.map((h) => h.name),
    ['Accept-Encoding', 'content-type', 'Host', 'Connection', 'User-Agent', 'Content-Length'],
  );
  const ua = dalvikUserAgent(ANDROID_DEVICES['xiaomi-13']);
  assert.equal(ua, 'Dalvik/2.1.0 (Linux; U; Android 13; 2201123C Build/TP1A.220624.014)');
  assert.equal(dalvikUserAgent(), ua, 'the default device is the Xiaomi');
  assert.equal(androidHttp().name, 'android-cocos');
});

test('wireHeaders keeps the order and fills in host and length', () => {
  const flat = wireHeaders(androidHttp('Dalvik/2.1.0 (Linux; U; Android 13; X Build/Y)'), {
    url: new URL('https://wxmini.jj5agame.com/p.f'),
    bodyLength: 474,
  });
  assert.deepEqual(flat, [
    'Accept-Encoding',
    'identity',
    'content-type',
    'application/octet-stream',
    'Host',
    'wxmini.jj5agame.com',
    'Connection',
    'Keep-Alive',
    'User-Agent',
    'Dalvik/2.1.0 (Linux; U; Android 13; X Build/Y)',
    'Content-Length',
    '474',
  ]);
});

test('the TLS profile is Conscrypt-shaped and says what Node cannot do', () => {
  const options = tlsAgentOptions(ANDROID_CONSCRYPT_TLS);
  assert.equal(options.minVersion, 'TLSv1.2');
  assert.equal(options.maxVersion, 'TLSv1.3');
  assert.equal(options.ecdhCurve, 'X25519:P-256:P-384:P-521');
  assert.deepEqual(options.ALPNProtocols, ['http/1.1'], 'HttpURLConnection never negotiates HTTP/2');
  assert.equal(options.ciphers, ANDROID_CONSCRYPT_TLS.ciphers.join(':'));
  assert.equal(options.ciphers.split(':')[3], 'ECDHE-ECDSA-AES128-GCM-SHA256');
  assert.match(options.sigalgs ?? '', /^ECDSA\+SHA256:ECDSA\+SHA384:/);
  assert.match(ANDROID_CONSCRYPT_TLS.gap ?? '', /extension order/);
  assert.match(describeTlsFingerprint(ANDROID_CONSCRYPT_TLS), /^android-conscrypt: TLSv1\.2\.\.TLSv1\.3, 21 ciphers/);
});

test('http1Transport sends the profile headers in order and the body as it is', async () => {
  const seen: { raw: string[]; body: number[] } = { raw: [], body: [] };
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      seen.raw = request.rawHeaders;
      seen.body = [...Buffer.concat(chunks)];
      response.writeHead(200, { 'content-type': 'application/octet-stream' });
      response.end(Buffer.from([0x52, 0x7b, 0x7d]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const send = http1Transport();
    const body = new Uint8Array([1, 2, 3]);
    const result = await send(`http://127.0.0.1:${port}/p.f`, body, 2_000);
    assert.equal(result.status, 200);
    assert.deepEqual([...result.bytes], [0x52, 0x7b, 0x7d]);
    assert.deepEqual(seen.body, [1, 2, 3]);
    const names = seen.raw.filter((_, index) => index % 2 === 0).map((name) => name.toLowerCase());
    assert.deepEqual(names, ['accept-encoding', 'content-type', 'host', 'connection', 'user-agent', 'content-length']);
    assert.equal(seen.raw[seen.raw.indexOf('Accept-Encoding') + 1], 'identity');
    assert.equal(seen.raw[seen.raw.indexOf('content-type') + 1], 'application/octet-stream');
    assert.equal(seen.raw[seen.raw.indexOf('Content-Length') + 1], '3');
    assert.match(seen.raw[seen.raw.indexOf('User-Agent') + 1] ?? '', /^Dalvik\/2\.1\.0 \(Linux; U; Android /);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('http1Transport without a profile sends only the content type', async () => {
  const seen: string[] = [];
  const server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      seen.push(...request.rawHeaders);
      response.writeHead(200).end(Buffer.from([0x52]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    await http1Transport({ http: false })(`http://127.0.0.1:${port}/p.f`, new Uint8Array([9]), 2_000);
    const names = seen.filter((_, index) => index % 2 === 0).map((name) => name.toLowerCase());
    assert.deepEqual(names.slice(0, 3), ['content-type', 'host', 'content-length']);
    assert.equal(names.includes('user-agent'), false, 'no User-Agent, no Accept: the bare request');
    assert.equal(names.includes('accept-encoding'), false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('ProtocolClient sends through the fingerprint transport by default', async () => {
  let raw: string[] = [];
  const server = http.createServer((request, response) => {
    raw = request.rawHeaders;
    const answer = responseBytes(okResponse(1261, { url: 'https://ugsrv.example', id: '2', key: 'k' }));
    request.resume();
    request.on('end', () => response.writeHead(answer.status).end(Buffer.from(answer.bytes)));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const client = new ProtocolClient({
      ns: stubNs(),
      catalog: loadCatalogSync(),
      url: `http://127.0.0.1:${port}/p.f`,
    });
    const response = await client.login.send('UpCmdXsdkConfig');
    assert.equal(response.head.success, true, 'no fetch in the options: the default transport went out');
    const names = raw.filter((_, index) => index % 2 === 0).map((name) => name.toLowerCase());
    assert.deepEqual(names, ['accept-encoding', 'content-type', 'host', 'connection', 'user-agent', 'content-length']);
    assert.equal(raw[raw.indexOf('Accept-Encoding') + 1], 'identity');
    assert.match(raw[raw.indexOf('User-Agent') + 1] ?? '', /^Dalvik\/2\.1\.0 \(Linux; U; Android /);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('http1Transport gives up after the timeout', async () => {
  const server = http.createServer(() => {
    // 永不响应
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const send = http1Transport();
    await assert.rejects(send(`http://127.0.0.1:${port}/p.f`, new Uint8Array([1]), 60), /timed out after 60 ms/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
