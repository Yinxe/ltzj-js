import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQRModule from 'jsqr';
import { qrPlain, qrTerminal } from '../src/terminal.ts';

// the package is CommonJS; see src/image.ts
const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

const TEXT = 'https://open.weixin.qq.com/connect/confirm?uuid=081jabcdefghjll2z';

/** Terminal lines without colours as a picture, the way a screen shows them: a module is four pixels wide and four high. */
function raster(plain: string): { width: number; height: number; data: Uint8ClampedArray } {
  const lines = plain.split('\n');
  const width = (lines[0]?.length ?? 0) * 4;
  const height = lines.length * 8;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  lines.forEach((line, row) => {
    [...line].forEach((char, col) => {
      const halves: [boolean, number][] = [[char === '█' || char === '▀', 0], [char === '█' || char === '▄', 4]];
      for (const [dark, top] of halves) {
        if (!dark) continue;
        for (let y = 0; y < 4; y++) {
          for (let x = 0; x < 4; x++) {
            const at = ((row * 8 + top + y) * width + (col * 4 + x)) * 4;
            data[at] = 0;
            data[at + 1] = 0;
            data[at + 2] = 0;
          }
        }
      }
    });
  });
  return { width, height, data };
}

test('the terminal QR code scans back to its text', () => {
  for (const margin of [undefined, 0, 2, 4]) {
    const image = raster(qrPlain(TEXT, { margin }));
    const code = jsQR(image.data, image.width, image.height);
    assert.equal(code?.data, TEXT, `margin ${String(margin)}`);
  }
});

test('the layout: one character per module column, two module rows per line, colours explicit', () => {
  // 65 bytes at level M make a version 5 code: 37 modules
  const lines = qrTerminal(TEXT).split('\n');
  assert.equal(lines.length, Math.ceil((37 + 2 * 4) / 2));
  for (const line of lines) {
    assert.match(line, /^\x1b\[30;47m[█▀▄ ]{45}\x1b\[0m$/);
  }
  // the quiet zone is light, and so is the line under an odd number of module rows
  assert.equal(qrPlain(TEXT).split('\n')[0], ' '.repeat(45));
  assert.equal(qrPlain(TEXT).split('\n').at(-1), ' '.repeat(45));
  assert.equal(qrPlain(TEXT, { margin: 1 }).split('\n')[0]?.length, 39);
});
