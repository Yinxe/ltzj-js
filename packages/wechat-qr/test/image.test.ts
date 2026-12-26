import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { imageMime, readQrImage } from '../src/image.ts';

// A QR code the way WeChat hands it out — 470×470, gray, baseline JPEG — made with:
//   QRCode.toFile(confirm.png, TEXT, { errorCorrectionLevel: 'Q', width: 470, margin: 3 })
//   convert confirm.png -colorspace Gray -quality 90 confirm.jpg
const FIXTURE = new Uint8Array(readFileSync(new URL('./fixtures/confirm.jpg', import.meta.url)));
const TEXT = 'https://open.weixin.qq.com/connect/confirm?uuid=081jabcdefghjll2z';

test('readQrImage reads the code out of the JPEG', () => {
  assert.equal(imageMime(FIXTURE), 'image/jpeg');
  assert.deepEqual(readQrImage(FIXTURE), { text: TEXT, version: 6 });
});

test('readQrImage says why it could not read an image', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.match(readQrImage(png).error ?? '', /not a JPEG \(image\/png\)/);
  assert.match(readQrImage(new Uint8Array([1, 2, 3])).error ?? '', /not a JPEG \(unknown format\)/);
  // a JPEG that ends before it begins
  assert.ok(readQrImage(new Uint8Array([0xff, 0xd8, 0x00, 0x00])).error);
  // a JPEG without a code in it
  const plain = jpeg.encode({ data: Buffer.alloc(64 * 64 * 4, 200), width: 64, height: 64 }, 80);
  assert.deepEqual(readQrImage(new Uint8Array(plain.data)), { error: 'no QR code found in the image' });
});
