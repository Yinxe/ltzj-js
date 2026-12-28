// 概览页上的「我的游戏账号」卡片：已登录用户自己的游戏账号，带有直接进入
// 各账号模块（玩家数据 / 奖励 / 商店 / CDKEY / 请求日志）的快捷链接，以及快捷
// 账号操作（扫码登录、上线 / 下线、移除）。这里的一切都需要已登录用户；匿名
// 访客只会看到登录提示，不会发起任何游戏账号请求。

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChartColumn,
  CircleAlert,
  Gamepad2,
  Gift,
  KeyRound,
  LoaderCircle,
  LogIn,
  Power,
  PowerOff,
  QrCode,
  RefreshCw,
  ScrollText,
  Shield,
  ShoppingCart,
  Trash2,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { QrPanel } from '@/components/game/QrPanel';
import { OnlineBadge } from '@/components/game/OnlineBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useServerEvents } from '@/lib/sse';
import type { AccountEventData, GameAccount, QrState } from '@shared/schemas';
import { cn } from 'cn';

const QR_PENDING: ReadonlySet<QrState['status']> = new Set(['starting', 'qrcode', 'scanned']);

/** 账号快捷方式可直接打开的模块（`/game/accounts/:id?module=…`）。 */
const QUICK_MODULES: ReadonlyArray<{ id: string; label: string; icon: LucideIcon; className: string }> = [
  {
    id: 'player',
    label: '玩家数据',
    icon: ChartColumn,
    className: 'text-emerald-600 hover:border-emerald-500/35 hover:bg-emerald-500/[0.06] dark:text-emerald-300',
  },
  {
    id: 'rewards',
    label: '奖励',
    icon: Gift,
    className: 'text-rose-600 hover:border-rose-500/35 hover:bg-rose-500/[0.06] dark:text-rose-300',
  },
  {
    id: 'shop',
    label: '商店',
    icon: ShoppingCart,
    className: 'text-amber-600 hover:border-amber-500/35 hover:bg-amber-500/[0.06] dark:text-amber-300',
  },
  {
    id: 'guild',
    label: '战队',
    icon: Shield,
    className: 'text-rose-600 hover:border-rose-500/35 hover:bg-rose-500/[0.06] dark:text-rose-300',
  },
  {
    id: 'cdkey',
    label: 'CDKEY',
    icon: KeyRound,
    className: 'text-violet-600 hover:border-violet-500/35 hover:bg-violet-500/[0.06] dark:text-violet-300',
  },
  {
    id: 'logs',
    label: '日志',
    icon: ScrollText,
    className: 'text-sky-600 hover:border-sky-500/35 hover:bg-sky-500/[0.06] dark:text-sky-300',
  },
];

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function LoginPrompt() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={Gamepad2} tone="sky" />
          我的游戏账号
        </CardTitle>
        <CardDescription>登录后查看自己的游戏账号，并从这里直接进入各功能模块</CardDescription>
      </CardHeader>
      <CardContent>
        <Alert className="border-primary/25 bg-gradient-to-r from-primary/[0.07] to-card">
          <LogIn />
          <AlertTitle>需要先登录</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-4">
            <span>扫码登录、查看账号模块与移除账号都需要先登录控制台。</span>
            <Link to="/login" className={cn(buttonVariants({ variant: 'default', size: 'sm' }))}>
              <LogIn /> 去登录
            </Link>
          </AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  );
}

function AccountQuickCard({
  account,
  pending,
  confirmRemove,
  error,
  onOnline,
  onOffline,
  onRemove,
  onAskRemove,
  onCancelRemove,
}: {
  account: GameAccount;
  pending: boolean;
  confirmRemove: boolean;
  error?: string;
  onOnline: () => void;
  onOffline: () => void;
  onRemove: () => void;
  onAskRemove: () => void;
  onCancelRemove: () => void;
}) {
  const initial = (account.nickname || account.name || '?').trim()[0]?.toUpperCase() ?? '?';
  const title = account.nickname || account.name || `账号 #${account.id}`;
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border bg-background/55 p-3 transition-colors hover:border-primary/25 hover:bg-primary/[0.02]">
      <div className="flex items-center gap-2.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-sm font-semibold text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10">
          {initial}
        </span>
        <div className="min-w-0 flex-1">
          <Link
            to={`/game/accounts/${account.id}`}
            className="block truncate text-sm font-medium underline-offset-4 hover:underline"
          >
            {title}
          </Link>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            游戏 UID <span className="font-mono text-foreground/75">{account.gameUid || '—'}</span>
          </div>
        </div>
        <OnlineBadge online={account.online} />
      </div>

      <nav className="flex flex-wrap gap-1.5" aria-label={`${title} 的快捷入口`}>
        <Link
          to={`/game/accounts/${account.id}`}
          className={cn(
            'inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs transition-colors',
            'text-foreground hover:border-primary/30 hover:bg-primary/[0.06]',
          )}
        >
          <UserRound className="size-3.5 text-primary" />
          详情
        </Link>
        {QUICK_MODULES.map((module) => {
          const Icon = module.icon;
          return (
            <Link
              key={module.id}
              to={`/game/accounts/${account.id}?module=${module.id}`}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs transition-colors',
                module.className,
              )}
            >
              <Icon className="size-3.5" />
              {module.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5">
        {account.online ? (
          <Button
            variant="outline"
            size="xs"
            className="border-amber-500/30 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
            disabled={pending}
            onClick={onOffline}
          >
            <PowerOff /> 下线
          </Button>
        ) : (
          <Button
            variant="outline"
            size="xs"
            className="border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
            disabled={pending}
            onClick={onOnline}
          >
            <Power /> 上线
          </Button>
        )}
        {confirmRemove ? (
          <span className="flex items-center gap-1.5">
            <Button variant="destructive" size="xs" disabled={pending} onClick={onRemove}>
              <Trash2 /> 确认移除
            </Button>
            <Button variant="ghost" size="xs" disabled={pending} onClick={onCancelRemove}>
              取消
            </Button>
          </span>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto text-muted-foreground hover:text-destructive"
            disabled={pending}
            onClick={onAskRemove}
          >
            <Trash2 /> 移除
          </Button>
        )}
      </div>

      {error !== undefined && (
        <p
          className="flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/[0.06] px-2 py-1.5 text-xs text-destructive"
          role="alert"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{error}</span>
        </p>
      )}
    </div>
  );
}

function MyAccountsList() {
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey: ['game', 'accounts'], queryFn: api.game.accounts, retry: false });
  const [qr, setQr] = useState<QrState | undefined>(undefined);
  const [qrError, setQrError] = useState<string | undefined>(undefined);
  const [rowError, setRowError] = useState<{ id: number; message: string } | undefined>(undefined);
  const [confirmRemove, setConfirmRemove] = useState<number | undefined>(undefined);

  useServerEvents((event) => {
    if (event.kind === 'qr') {
      const state = event.data as QrState;
      setQr((current) => (current !== undefined && current.id === state.id ? state : current));
    } else if (event.kind === 'account') {
      const data = event.data as AccountEventData;
      void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
      if (data.action === 'removed' && confirmRemove === data.accountId) setConfirmRemove(undefined);
    }
  });

  const startQr = useMutation({
    mutationFn: api.game.startQr,
    onSuccess: (state) => {
      setQr(state);
      setQrError(undefined);
    },
    onError: (err) => setQrError(errorText(err)),
  });

  const act = useMutation({
    mutationFn: async (input: { kind: 'online' | 'offline' | 'remove'; id: number }): Promise<void> => {
      if (input.kind === 'online') await api.game.online(input.id);
      else if (input.kind === 'offline') await api.game.offline(input.id);
      else await api.game.remove(input.id);
    },
    onSuccess: () => {
      setRowError(undefined);
      setConfirmRemove(undefined);
      void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
    },
    onError: (err, input) => setRowError({ id: input.id, message: errorText(err) }),
  });

  const qrBusy = startQr.isPending || (qr !== undefined && QR_PENDING.has(qr.status));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={Gamepad2} tone="sky" />
          我的游戏账号
          {accounts.data !== undefined && (
            <Badge variant="secondary" className="tabular-nums">
              {accounts.data.length}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>点模块标签直接进入对应功能；扫码登录、上下线与移除都在这里完成</CardDescription>
        <CardAction>
          <div className="flex items-center gap-1.5">
            <Link to="/game" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}>
              全部账号
            </Link>
            <Button
              size="sm"
              disabled={qrBusy}
              onClick={() => {
                setQrError(undefined);
                startQr.mutate();
              }}
            >
              {startQr.isPending ? <LoaderCircle className="animate-spin" /> : <QrCode />}
              {startQr.isPending ? '获取二维码中…' : '扫码登录'}
            </Button>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {qrError !== undefined && (
          <p
            className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
            role="alert"
          >
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span className="break-words">{qrError}</span>
          </p>
        )}
        {qr !== undefined && <QrPanel qr={qr} onClose={() => setQr(undefined)} onQrChange={setQr} />}
        {accounts.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 2 }, (_, row) => (
              <Skeleton key={row} className="h-36 w-full rounded-xl" />
            ))}
          </div>
        ) : accounts.isError ? (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>游戏账号列表取不到</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>{errorText(accounts.error)}</span>
              <Button variant="outline" size="sm" onClick={() => void accounts.refetch()}>
                <RefreshCw /> 重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : accounts.data.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/10 px-4 py-8 text-center">
            <span className="inline-flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/15">
              <QrCode className="size-5" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium">还没有游戏账号</p>
              <p className="text-xs text-muted-foreground">点右上角「扫码登录」，用微信扫码绑定一个。</p>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {accounts.data.map((account) => (
              <AccountQuickCard
                key={account.id}
                account={account}
                pending={act.isPending && act.variables?.id === account.id}
                confirmRemove={confirmRemove === account.id}
                error={rowError !== undefined && rowError.id === account.id ? rowError.message : undefined}
                onOnline={() => act.mutate({ kind: 'online', id: account.id })}
                onOffline={() => act.mutate({ kind: 'offline', id: account.id })}
                onRemove={() => act.mutate({ kind: 'remove', id: account.id })}
                onAskRemove={() => {
                  setRowError(undefined);
                  setConfirmRemove(account.id);
                }}
                onCancelRemove={() => setConfirmRemove(undefined)}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function MyGameAccountsCard() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.auth.me, retry: false });
  if (me.isPending) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <IconTile icon={Gamepad2} tone="sky" />
            我的游戏账号
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-24 w-full rounded-xl" />
        </CardContent>
      </Card>
    );
  }
  if (me.data === null) return <LoginPrompt />;
  return <MyAccountsList />;
}
