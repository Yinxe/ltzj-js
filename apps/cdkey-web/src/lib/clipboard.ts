// Copying text to the clipboard: the async Clipboard API where the page is a secure context
// (localhost counts, https counts), and the old selection trick where it is not — a plain-http
// LAN address on a phone. Same approach as apps/web/src/lib/clipboard.ts.

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard !== undefined) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // permission or focus refused: try the selection fallback below
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '0';
  area.style.opacity = '0';
  document.body.appendChild(area);
  try {
    area.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
