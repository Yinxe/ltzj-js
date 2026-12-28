// The game accounts page: WeChat QR login binds a new game account, and the accounts bound to this
// console user (admins see every account). 上线 / 下线 / 移除 drive the server-side game sessions; QR
// progress and account changes arrive over the SSE stream.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, Power, PowerOff, QrCode, RefreshCw, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
        <Alert>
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
        <p className="rounded-md border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
          还没有游戏账号。点右上角「扫码登录」，用微信扫码绑定一个。
        </p>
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
            <TableHead className="w-44 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.data.map((account: GameAccount) => {
            const pending = act.isPending && act.variables?.id === account.id;
            return (
              <TableRow
                key={account.id}
                className="cursor-pointer hover:bg-muted/50"
                onClick={() => void navigate(`/game/accounts/${account.id}`)}
              >
                <TableCell>{account.id}</TableCell>
                <TableCell>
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
                </TableCell>
                <TableCell className="font-mono text-xs">{account.gameUid || '—'}</TableCell>
                <TableCell>
                  <div className="text-sm">{account.ownerName || '—'}</div>
                  <div className="text-xs break-all text-muted-foreground">{account.ownerEmail}</div>
                </TableCell>
                <TableCell>
                  {account.online ? <Badge>在线</Badge> : <Badge variant="secondary">离线</Badge>}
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
                        disabled={pending}
                        onClick={() => act.mutate({ kind: 'offline', id: account.id })}
                      >
                        <PowerOff /> 下线
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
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
        <CardTitle>游戏账号</CardTitle>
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
          <p className="text-xs text-destructive" role="alert">
            {qrError}
          </p>
        )}
        {qr !== undefined && <QrPanel qr={qr} onClose={() => setQr(undefined)} onQrChange={setQr} />}
        {renderAccounts()}
      </CardContent>
    </Card>
  );
}
