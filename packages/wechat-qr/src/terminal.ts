// 供终端显示的文本形式二维码。`qrcode` 负责编码；以下只把它的模块转换成字符：
// 每列模块一个字符，每行两个模块行（上半块和下半块），深色模块无论终端自身配色
// 如何在白色背景上都是黑色。

import QRCode from 'qrcode';

export interface QrTerminalOptions {
  /** 四周的静区，单位为模块；二维码规范要求为 4。默认 4。 */
  margin?: number;
}

const LINE_SETUP = '\x1b[30;47m';
const RESET = '\x1b[0m';

/** 编码 `text` 的二维码，表示为终端可用的行。 */
export function qrTerminal(text: string, options: QrTerminalOptions = {}): string {
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
  const margin = options.margin ?? 4;
  const side = size + margin * 2;
  const dark = (x: number, y: number): boolean =>
    x >= margin &&
    y >= margin &&
    x < margin + size &&
    y < margin + size &&
    data[(y - margin) * size + (x - margin)] === 1;
  const lines: string[] = [];
  for (let y = 0; y < side; y += 2) {
    let line = '';
    for (let x = 0; x < side; x++) {
      const top = dark(x, y);
      const bottom = y + 1 < side && dark(x, y + 1);
      line += top ? (bottom ? '█' : '▀') : bottom ? '▄' : ' ';
    }
    lines.push(`${LINE_SETUP}${line}${RESET}`);
  }
  return lines.join('\n');
}

/** 同上，但不带颜色，用于已知为浅色背景的终端。 */
export function qrPlain(text: string, options: QrTerminalOptions = {}): string {
  return qrTerminal(text, options).replaceAll(LINE_SETUP, '').replaceAll(RESET, '');
}
