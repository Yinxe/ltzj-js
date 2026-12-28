// 将文本复制到剪贴板：页面处于安全上下文（localhost 和 https 都算）时使用
// 异步 Clipboard API，否则（手机上的普通 HTTP 局域网地址）使用旧式的
// 选区技巧。做法与 apps/web/src/lib/clipboard.ts 相同。

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard !== undefined) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 权限或焦点被拒绝：尝试下方的选区回退方案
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
