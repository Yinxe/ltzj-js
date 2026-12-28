// 默认深色，与控制台主题一致；所选主题保存在 localStorage 中，
// index.html 会在首次绘制前读取它，因此不会闪烁。

import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

const STORAGE_KEY = 'ltzj-theme';

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? '切换到浅色主题' : '切换到深色主题'}
      onClick={() => {
        const next = !dark;
        setDark(next);
        document.documentElement.classList.toggle('dark', next);
        try {
          localStorage.setItem(STORAGE_KEY, next ? 'dark' : 'light');
        } catch {
          // 没有 localStorage 时主题仍可切换，只是不会被记住
        }
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}
