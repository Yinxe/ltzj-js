// The frame every page sits in: the header with the navigation, the API status and the theme
// toggle, and the content area below it.

import { useQuery } from '@tanstack/react-query';
import { Moon, Sun } from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router';
import { api } from '@/lib/api';
import { ThemeToggle } from './ThemeToggle.tsx';

const LINKS = [
  { to: '/', label: '概览', end: true },
  { to: '/zones', label: '区服', end: false },
  { to: '/events', label: '事件流', end: false },
] as const;

export function AppShell() {
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 15_000, retry: 1 });
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:gap-4">
          <Link to="/" className="text-sm font-semibold tracking-tight sm:text-base">
            LTZJ 控制台
          </Link>
          <nav className="ml-2 flex items-center gap-1 sm:ml-4">
            {LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  `rounded-md px-2 py-1.5 text-sm transition-colors sm:px-3 ${
                    isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
              <span
                className={`size-2 rounded-full ${
                  health.isError ? 'bg-destructive' : health.data ? 'bg-emerald-500' : 'animate-pulse bg-muted-foreground/40'
                }`}
              />
              {health.isError ? 'API 不可用' : health.data ? `API 正常 · Node ${health.data.node}` : '连接中…'}
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
