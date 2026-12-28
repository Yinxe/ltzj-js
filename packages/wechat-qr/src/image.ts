// 微信二维码图片中编码的内容：`jpeg-js` 读取像素，`jsQR` 读取二维码。只有终端需要它——
// 终端必须把二维码画成字符。浏览器则直接显示图片本身。

import jpeg from 'jpeg-js';
import jsQRModule from 'jsqr';

// 该包是 CommonJS，其函数就是 `module.exports` 本身；它的 `.d.ts` 写的是 `export default`
const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

export type QrImage =
  | { readonly text: string; readonly version: number; readonly error?: undefined }
  | { readonly text?: undefined; readonly version?: undefined; readonly error: string };

/** 根据魔数判断：`image/jpeg` 或 `image/png`；其他情况为 undefined。 */
export function imageMime(image: Uint8Array): 'image/jpeg' | 'image/png' | undefined {
  if (image[0] === 0xff && image[1] === 0xd8) return 'image/jpeg';
  if (image[0] === 0x89 && image[1] === 0x50 && image[2] === 0x4e && image[3] === 0x47) return 'image/png';
  return undefined;
}

/**
 * `image` 中二维码编码的文本（`https://open.weixin.qq.com/connect/confirm?uuid=…`）
 * 及其版本。`error` 说明图片为何无法读取：格式、文件，或图中没有二维码。
 */
export function readQrImage(image: Uint8Array): QrImage {
  if (imageMime(image) !== 'image/jpeg') {
    return { error: `not a JPEG (${imageMime(image) ?? 'unknown format'}): only JPEG is read` };
  }
  let decoded: { width: number; height: number; data: Uint8Array };
  try {
    decoded = jpeg.decode(image, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
  } catch (err) {
    return { error: `the JPEG could not be decoded: ${err instanceof Error ? err.message : String(err)}` };
  }
  const pixels = new Uint8ClampedArray(decoded.data.buffer, decoded.data.byteOffset, decoded.data.length);
  const code = jsQR(pixels, decoded.width, decoded.height);
  return code ? { text: code.data, version: code.version } : { error: 'no QR code found in the image' };
}
