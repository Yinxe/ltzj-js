// The frame every page sits in: the header with the navigation, the API status, the account area
// and the theme toggle, and the content area below it.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Gamepad2, LayoutDashboard, LogIn, LogOut, Radio, ShieldCheck, Users, UserPlus } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from 'cn';
import { ThemeToggle } from './ThemeToggle.tsx';

const LINKS = [
  { to: '/', label: '概览', end: true, icon: LayoutDashboard },
  { to: '/game', label: '游戏', end: false, icon: Gamepad2 },
] as const;

const ADMIN_LINKS = [
  { to: '/events', label: '事件流', end: false, icon: Radio },
  { to: '/admin/users', label: '用户', end: false, icon: Users },
] as const;

const navClass = ({ isActive }: { isActive: boolean }): string =>
  cn(
    'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm whitespace-nowrap transition-colors sm:px-2.5',
    isActive
      ? 'bg-primary/10 text-primary shadow-xs ring-1 ring-primary/15'
      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
  );

export function AppShell() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 15_000, retry: 1 });
  const me = useQuery({ queryKey: ['me'], queryFn: api.auth.me, retry: false });
  const logout = useMutation({
    mutationFn: api.auth.logout,
    onSuccess: () => {
      // drop what was cached for the previous user (their game accounts and admin data)
      queryClient.setQueryData(['me'], null);
      queryClient.removeQueries({ queryKey: ['game'] });
      queryClient.removeQueries({ queryKey: ['admin'] });
      void navigate('/');
    },
  });
  const links = me.data === null || me.data === undefined
    ? LINKS.filter((link) => link.to === '/')
    : me.data.role === 'admin'
      ? [...LINKS, ...ADMIN_LINKS]
      : LINKS;
  const initial = (me.data?.name?.trim()[0] ?? me.data?.email?.[0] ?? '?').toUpperCase();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b bg-background/75 shadow-xs backdrop-blur-md supports-[backdrop-filter]:bg-background/65">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:h-16 sm:gap-3">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10">
              <Gamepad2 className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight sm:text-base">
              LTZJ
              <span className="hidden bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent dark:from-sky-400 dark:to-indigo-400 sm:inline">
                {' '}
                控制台
              </span>
            </span>
          </Link>
          <nav className="ml-1 flex min-w-0 items-center gap-0.5 overflow-x-auto sm:ml-3 sm:gap-1">
            {links.map((link) => {
              const Icon = link.icon;
              return (
                <NavLink key={link.to} to={link.to} end={link.end} className={navClass}>
                  <Icon className="size-3.5 shrink-0" />
                  {link.label}
                </NavLink>
              );
            })}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <span
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs lg:inline-flex',
                health.isError
                  ? 'border-destructive/30 bg-destructive/10 text-destructive'
                  : health.data
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-border bg-muted/50 text-muted-foreground',
              )}
            >
              {health.isError ? (
                <Activity className="size-3.5" />
              ) : (
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    health.data ? 'animate-pulse bg-emerald-500' : 'bg-muted-foreground/50',
                  )}
                />
              )}
              {health.isError ? 'API 不可用' : health.data ? `API 正常 · Node ${health.data.node}` : '连接中…'}
            </span>
            {me.data ? (
              <span className="flex items-center gap-1.5">
                <span
                  className="hidden size-7 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-500 text-xs font-semibold text-white ring-1 ring-black/5 sm:inline-flex dark:ring-white/10"
                  title={me.data.email}
                >
                  {initial}
                </span>
                <span className="hidden max-w-24 truncate text-sm font-medium text-foreground/85 sm:inline sm:max-w-40" title={me.data.email}>
                  {me.data.name}
                </span>
                {me.data.role === 'admin' && (
                  <Badge variant="violet" className="hidden sm:inline-flex">
                    <ShieldCheck />
                    admin
                  </Badge>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="退出登录"
                  title="退出登录"
                  disabled={logout.isPending}
                  onClick={() => logout.mutate()}
                >
                  <LogOut />
                </Button>
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <Link to="/login" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}>
                  <LogIn /> 登录
                </Link>
                <Link to="/register" className={cn(buttonVariants({ variant: 'default', size: 'sm' }), 'hidden sm:inline-flex')}>
                  <UserPlus /> 注册
                </Link>
              </span>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
