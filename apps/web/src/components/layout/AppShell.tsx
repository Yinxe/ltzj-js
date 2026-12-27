// The frame every page sits in: the header with the navigation, the API status, the account area
// and the theme toggle, and the content area below it.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, LogOut, UserPlus } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from 'cn';
import { ThemeToggle } from './ThemeToggle.tsx';

const LINKS = [
  { to: '/', label: '概览', end: true },
  { to: '/game', label: '游戏', end: false },
  { to: '/zones', label: '区服', end: false },
  { to: '/events', label: '事件流', end: false },
] as const;

const ADMIN_LINKS = [{ to: '/admin/users', label: '用户', end: false }] as const;

const navClass = ({ isActive }: { isActive: boolean }): string =>
  `whitespace-nowrap rounded-md px-1.5 py-1.5 text-sm transition-colors sm:px-3 ${
    isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
  }`;

export function AppShell() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 15_000, retry: 1 });
  const me = useQuery({ queryKey: ['me'], queryFn: api.auth.me, retry: false });
  const logout = useMutation({
    mutationFn: api.auth.logout,
    onSuccess: () => {
      queryClient.setQueryData(['me'], null);
      queryClient.removeQueries({ queryKey: ['admin'] });
      void navigate('/');
    },
  });
  const links = me.data?.role === 'admin' ? [...LINKS, ...ADMIN_LINKS] : LINKS;
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:gap-4">
          <Link to="/" className="text-sm font-semibold tracking-tight sm:text-base">
            LTZJ<span className="hidden sm:inline"> 控制台</span>
          </Link>
          <nav className="ml-2 flex items-center gap-1 sm:ml-4">
            {links.map((link) => (
              <NavLink key={link.to} to={link.to} end={link.end} className={navClass}>
                {link.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
            <span className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex">
              <span
                className={`size-2 rounded-full ${
                  health.isError ? 'bg-destructive' : health.data ? 'bg-emerald-500' : 'animate-pulse bg-muted-foreground/40'
                }`}
              />
              {health.isError ? 'API 不可用' : health.data ? `API 正常 · Node ${health.data.node}` : '连接中…'}
            </span>
            {me.data ? (
              <span className="flex items-center gap-1.5">
                <span className="hidden max-w-24 truncate text-sm text-muted-foreground sm:inline sm:max-w-40" title={me.data.email}>
                  {me.data.name}
                </span>
                {me.data.role === 'admin' && <Badge className="hidden sm:inline-flex">admin</Badge>}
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
                <Link to="/register" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'hidden sm:inline-flex')}>
                  <UserPlus /> 注册
                </Link>
              </span>
            )}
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
