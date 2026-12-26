// The QR code as text for a terminal. `qrcode` does the encoding; what follows only turns its
// modules into characters: one per module column, two module rows per line (upper and lower half
// block), dark modules black on white whatever the terminal's own colours are.

import QRCode from 'qrcode';

export interface QrTerminalOptions {
  /** Quiet zone in modules on every side; the QR specification asks for 4. Default 4. */
  margin?: number;
}

const LINE_SETUP = '\x1b[30;47m';
const RESET = '\x1b[0m';

/** The QR code that encodes `text`, as lines for a terminal. */
export function qrTerminal(text: string, options: QrTerminalOptions = {}): string {
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
  const margin = options.margin ?? 4;
  const side = size + margin * 2;
  const dark = (x: number, y: number): boolean =>
    x >= margin && y >= margin && x < margin + size && y < margin + size && data[(y - margin) * size + (x - margin)] === 1;
  const lines: string[] = [];
  for (let y = 0; y < side; y += 2) {
    let line = '';
    for (let x = 0; x < side; x++) {
      const top = dark(x, y);
      const bottom = y + 1 < side && dark(x, y + 1);
      line += top ? (bottom ? '█' : '▀') : (bottom ? '▄' : ' ');
    }
    lines.push(`${LINE_SETUP}${line}${RESET}`);
  }
  return lines.join('\n');
}

/** The same without colours, for a terminal that is known to be light. */
export function qrPlain(text: string, options: QrTerminalOptions = {}): string {
  return qrTerminal(text, options).replaceAll(LINE_SETUP, '').replaceAll(RESET, '');
}
