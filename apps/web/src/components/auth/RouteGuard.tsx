// Route guards: the game pages need a signed-in user, and the event stream and user management
// pages are for admins only. The API enforces the same rules; these keep the page from starting
// requests a visitor has no permission to make and say why.

import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Lock, LogIn, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { cn } from 'cn';

function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: api.auth.me, retry: false });
}

function LoginRequired() {
  return (
    <Alert className="border-primary/25 bg-gradient-to-r from-primary/[0.07] to-card">
      <LogIn />
      <AlertTitle>需要先登录</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-4">
        <span>登录控制台后才能使用这个页面。</span>
        <Link to="/login" className={cn(buttonVariants({ variant: 'default', size: 'sm' }))}>
          <LogIn /> 去登录
        </Link>
      </AlertDescription>
    </Alert>
  );
}

function Forbidden() {
  return (
    <Alert variant="destructive" className="border-destructive/30 bg-destructive/[0.06]">
      <Lock />
      <AlertTitle>没有权限</AlertTitle>
      <AlertDescription>这个页面只有管理员可以访问。</AlertDescription>
    </Alert>
  );
}

function MeState({ children, admin }: { children: ReactNode; admin: boolean }) {
  const me = useMe();
  if (me.isPending) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (me.isError) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>登录状态取不到</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          <span>{me.error instanceof Error ? me.error.message : '未知错误'}</span>
          <Button variant="outline" size="sm" onClick={() => void me.refetch()}>
            <RefreshCw /> 重试
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (me.data === null) return <LoginRequired />;
  if (admin && me.data.role !== 'admin') return <Forbidden />;
  return <>{children}</>;
}

/** Signed-in users only (the game module). */
export function RequireLogin({ children }: { children: ReactNode }) {
  return <MeState admin={false}>{children}</MeState>;
}

/** Admins only (the event stream and user management). */
export function RequireAdmin({ children }: { children: ReactNode }) {
  return <MeState admin>{children}</MeState>;
}
