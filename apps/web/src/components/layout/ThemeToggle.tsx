// Dark by default, like the console theme; the choice is kept in localStorage, and index.html
// reads it before the first paint so that there is no flash.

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
          // without localStorage the theme still switches, it just does not stick
        }
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}
