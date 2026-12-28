// The game accounts page: WeChat QR login binds a new game account, and the accounts bound to this
// console user (admins see every account). 上线 / 下线 / 移除 drive the server-side game sessions; QR
// progress and account changes arrive over the SSE stream.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, Gamepad2, LogIn, Power, PowerOff, QrCode, RefreshCw, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { OnlineBadge } from '@/components/game/OnlineBadge';
import { QrPanel } from '@/components/game/QrPanel';
import { api, ApiError } from '@/lib/api';
import { useServerEvents } from '@/lib/sse';
import type { AccountEventData, GameAccount, QrState } from '@shared/schemas';
import { cn } from 'cn';

const QR_PENDING: ReadonlySet<QrState['status']> = new Set(['starting', 'qrcode', 'scanned']);

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function Accounts() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const accounts = useQuery({ queryKey: ['game', 'accounts'], queryFn: api.game.accounts, retry: false });
  const status = accounts.error instanceof ApiError ? accounts.error.status : undefined;
  const anonymous = status === 401;

  const [qr, setQr] = useState<QrState | undefined>(undefined);
  const [qrError, setQrError] = useState<string | undefined>(undefined);
  const [rowError, setRowError] = useState<{ id: number; message: string } | undefined>(undefined);
  const [confirmRemove, setConfirmRemove] = useState<number | undefined>(undefined);

  // QR progress and account changes from the server's event stream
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

  function renderAccounts() {
    if (anonymous) {
      return (
        <Alert className="border-primary/25 bg-gradient-to-r from-primary/[0.07] to-card">
          <LogIn />
          <AlertTitle>需要先登录</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-4">
            <span>登录控制台后才能扫码绑定和管理游戏账号。</span>
            <Link to="/login" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
              <LogIn /> 去登录
            </Link>
          </AlertDescription>
        </Alert>
      );
    }
    if (accounts.isPending) {
      return (
        <div className="space-y-2">
          {Array.from({ length: 3 }, (_, row) => (
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      );
    }
    if (accounts.isError) {
      return (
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
      );
    }
    if (accounts.data.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/10 px-4 py-12 text-center">
          <span className="inline-flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/15">
            <QrCode className="size-5" />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-medium">还没有游戏账号</p>
            <p className="text-xs text-muted-foreground">点右上角「扫码登录」，用微信扫码绑定一个。</p>
          </div>
        </div>
      );
    }
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12">id</TableHead>
            <TableHead>游戏昵称</TableHead>
            <TableHead>游戏 UID</TableHead>
            <TableHead>归属</TableHead>
            <TableHead className="w-20">状态</TableHead>
            <TableHead className="w-56 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.data.map((account: GameAccount) => {
            const pending = act.isPending && act.variables?.id === account.id;
            const initial = (account.nickname || account.name || '?').trim()[0]?.toUpperCase() ?? '?';
            return (
              <TableRow
                key={account.id}
                className="cursor-pointer transition-colors hover:bg-primary/[0.035]"
                onClick={() => void navigate(`/game/accounts/${account.id}`)}
              >
                <TableCell className="text-muted-foreground">{account.id}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500/15 to-indigo-500/15 text-sm font-semibold text-sky-700 ring-1 ring-primary/15 dark:text-sky-300">
                      {initial}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium">
                        {account.nickname || <span className="font-normal text-muted-foreground">暂无昵称</span>}
                      </div>
                      {(account.xsdkUid !== '' || account.deviceId !== '') && (
                        <div
                          className="text-xs text-muted-foreground"
                          title={`SDK uid ${account.xsdkUid} · 设备 id ${account.deviceId}`}
                        >
                          {account.xsdkUid !== '' && `SDK ${account.xsdkUid}`}
                          {account.xsdkUid !== '' && account.deviceId !== '' && ' · '}
                          {account.deviceId !== '' && `设备 ${account.deviceId.slice(0, 8)}…`}
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <code className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-xs text-foreground/85">
                    {account.gameUid || '—'}
                  </code>
                </TableCell>
                <TableCell>
                  <div className="text-sm">{account.ownerName || '—'}</div>
                  <div className="text-xs break-all text-muted-foreground">{account.ownerEmail}</div>
                </TableCell>
                <TableCell>
                  <OnlineBadge online={account.online} />
                </TableCell>
                <TableCell onClick={(event) => event.stopPropagation()}>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <Link
                      to={`/game/accounts/${account.id}`}
                      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
                    >
                      详情
                    </Link>
                    {account.online ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-amber-500/30 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
                        disabled={pending}
                        onClick={() => act.mutate({ kind: 'offline', id: account.id })}
                      >
                        <PowerOff /> 下线
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                        disabled={pending}
                        onClick={() => act.mutate({ kind: 'online', id: account.id })}
                      >
                        <Power /> 上线
                      </Button>
                    )}
                    {confirmRemove === account.id ? (
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={pending}
                        onClick={() => act.mutate({ kind: 'remove', id: account.id })}
                      >
                        确认移除
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        onClick={() => {
                          setRowError(undefined);
                          setConfirmRemove(account.id);
                        }}
                      >
                        <Trash2 /> 移除
                      </Button>
                    )}
                  </div>
                  {rowError !== undefined && rowError.id === account.id && (
                    <p className="mt-1 text-right text-xs text-destructive" role="alert">
                      {rowError.message}
                    </p>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={Gamepad2} tone="sky" />
          游戏账号
        </CardTitle>
        <CardDescription>扫码绑定的游戏账号；点击任意一行进入账号详情</CardDescription>
        <CardAction>
          <Button
            size="sm"
            disabled={anonymous || startQr.isPending || (qr !== undefined && QR_PENDING.has(qr.status))}
            onClick={() => {
              setQrError(undefined);
              startQr.mutate();
            }}
          >
            <QrCode /> {startQr.isPending ? '获取二维码中…' : '扫码登录'}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {qrError !== undefined && (
          <p className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive" role="alert">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span className="break-words">{qrError}</span>
          </p>
        )}
        {qr !== undefined && <QrPanel qr={qr} onClose={() => setQr(undefined)} onQrChange={setQr} />}
        {renderAccounts()}
      </CardContent>
    </Card>
  );
}
