// What WeChat's QR image encodes: `jpeg-js` reads the pixels, `jsQR` reads the code. Only a terminal
// needs this — it has to draw the code as characters. A browser shows the image as it is.

import jpeg from 'jpeg-js';
import jsQRModule from 'jsqr';

// the package is CommonJS and its function is `module.exports` itself; its `.d.ts` says `export default`
const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

export type QrImage =
  | { readonly text: string; readonly version: number; readonly error?: undefined }
  | { readonly text?: undefined; readonly version?: undefined; readonly error: string };

/** From the magic bytes: `image/jpeg` or `image/png`; undefined for anything else. */
export function imageMime(image: Uint8Array): 'image/jpeg' | 'image/png' | undefined {
  if (image[0] === 0xFF && image[1] === 0xD8) return 'image/jpeg';
  if (image[0] === 0x89 && image[1] === 0x50 && image[2] === 0x4E && image[3] === 0x47) return 'image/png';
  return undefined;
}

/**
 * The text the QR code in `image` encodes (`https://open.weixin.qq.com/connect/confirm?uuid=…`)
 * and its version. `error` says why the image could not be read: the format, the file, or no code
 * in it.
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
