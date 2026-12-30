// 起始页：本进程是什么、游戏的公告和版本（含正式服地址），
// 以及由浏览器直接获取的当日兑换码。

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, LayoutDashboard, RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import { CdkeyCard } from '@/components/cdkeys/CdkeyCard';
import { GameNoticesCard } from '@/components/game/GameNoticesCard';
import { MyGameAccountsCard } from '@/components/game/MyGameAccountsCard';
import { GameVersionCard } from '@/components/game/GameVersionCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';

function uptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const rest = seconds % 60;
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分 ${rest} 秒`;
  return `${rest} 秒`;
}

function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  return new Date(seconds * 1000).toLocaleString('zh-CN', { hour12: false });
}

export function Overview() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 15_000 });
  const versionCheck = useQuery({
    queryKey: ['game', 'version-check'],
    queryFn: api.game.versionCheck,
    refetchInterval: 5 * 60_000,
    retry: 1,
  });
  const me = useQuery({ queryKey: ['me'], queryFn: api.auth.me, retry: false });
  const hotUpdate = useQuery({
    queryKey: ['game', 'hot-update'],
    queryFn: api.game.hotUpdate,
    refetchInterval: (query) =>
      query.state.data?.phase === 'updating' || query.state.data?.phase === 'checking' ? 2_000 : 30_000,
  });
  const applyHotUpdate = useMutation({
    mutationFn: api.game.applyHotUpdate,
    onSuccess: (status) => {
      queryClient.setQueryData(['game', 'hot-update'], status);
      void queryClient.invalidateQueries({ queryKey: ['game', 'version-check'] });
      void queryClient.invalidateQueries({ queryKey: ['game', 'version'] });
      void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
      if (status.phase === 'failed') {
        toast.add({ title: '热更失败', description: status.error ?? status.message ?? '未知错误', type: 'error' });
      } else if (status.phase === 'updated') {
        toast.add({ title: '热更完成', description: status.message ?? '已应用最新版本', type: 'success' });
      } else {
        toast.add({ title: '无需热更', description: status.message ?? '当前已是最新版本', type: 'info' });
      }
    },
    onError: (err) => {
      toast.add({
        title: '热更失败',
        description: err instanceof Error ? err.message : String(err),
        type: 'error',
      });
    },
  });
  // 自动热更完成后刷新本地版本与版本检测卡片
  const appliedHash = hotUpdate.data?.appliedHash;
  useEffect(() => {
    if (appliedHash === undefined) return;
    void queryClient.invalidateQueries({ queryKey: ['game', 'version'] });
    void queryClient.invalidateQueries({ queryKey: ['game', 'version-check'] });
  }, [appliedHash, queryClient]);
  const hotUpdatePhase = hotUpdate.data?.phase;
  const hotUpdateBusy = applyHotUpdate.isPending || hotUpdatePhase === 'checking' || hotUpdatePhase === 'updating';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconTile icon={LayoutDashboard} tone="primary" size="lg" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">概览</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">我的游戏账号、游戏公告、版本信息、服务状态与兑换码</p>
          </div>
        </div>
      </div>

      <div className="min-w-0">
        <MyGameAccountsCard />
      </div>

      <div className="grid gap-4 lg:grid-cols-3 lg:gap-5">
        <div className="min-w-0 lg:col-span-2">
          <GameNoticesCard />
        </div>

        <div className="grid min-w-0 content-start gap-4 lg:gap-5">
          <GameVersionCard />

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <IconTile icon={Activity} tone="emerald" />
                服务状态
              </CardTitle>
              <CardAction>
                <Badge variant={health.isError ? 'destructive' : health.data ? 'success' : 'secondary'}>
                  <span
                    className={
                      health.isError
                        ? 'size-1.5 rounded-full bg-destructive'
                        : health.data
                          ? 'size-1.5 animate-pulse rounded-full bg-emerald-500'
                          : 'size-1.5 rounded-full bg-muted-foreground/50'
                    }
                  />
                  {health.isError ? '异常' : health.data ? '运行中' : '连接中'}
                </Badge>
              </CardAction>
              <CardDescription>GET /api/health 每 15 秒刷新；游戏版本每 5 分钟检测</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {health.isPending ? (
                <div className="space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-4 w-56" />
                  <Skeleton className="h-4 w-48" />
                </div>
              ) : health.isError ? (
                <p className="text-destructive">
                  {health.error instanceof Error ? health.error.message : '服务不可用'}
                </p>
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                  <dt className="text-muted-foreground">已运行</dt>
                  <dd className="tabular-nums">{uptime(health.data.uptimeSeconds)}</dd>
                  <dt className="text-muted-foreground">Node</dt>
                  <dd className="font-mono text-xs">{health.data.node}</dd>
                  <dt className="text-muted-foreground">进程</dt>
                  <dd>
                    pid {health.data.pid}
                    <span className="text-muted-foreground">
                      ，启动于 {new Date(health.data.startedAt).toLocaleTimeString()}
                    </span>
                  </dd>
                </dl>
              )}

              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">游戏新版本监测</span>
                  {versionCheck.isPending ? (
                    <Badge variant="secondary">检测中…</Badge>
                  ) : versionCheck.isError ? (
                    <Badge variant="destructive">检测失败</Badge>
                  ) : versionCheck.data.updateAvailable ? (
                    <Badge variant="warning">
                      <span className="size-1.5 rounded-full bg-amber-500" />
                      有新版本
                    </Badge>
                  ) : (
                    <Badge variant="success">
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      已是最新
                    </Badge>
                  )}
                </div>
                {versionCheck.isPending ? (
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-4 w-44" />
                  </div>
                ) : versionCheck.isError ? (
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-xs break-words text-destructive">
                      {versionCheck.error instanceof Error ? versionCheck.error.message : '版本检测失败'}
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={versionCheck.isFetching}
                      onClick={() => void versionCheck.refetch()}
                    >
                      <RefreshCw className={versionCheck.isFetching ? 'animate-spin' : undefined} />
                      重试
                    </Button>
                  </div>
                ) : (
                  <>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                      <dt className="text-muted-foreground">本地版本</dt>
                      <dd>
                        {versionCheck.data.currentVersion}
                        <span className="font-mono text-xs text-muted-foreground">
                          {' '}
                          ({versionCheck.data.currentHash || '—'})
                        </span>
                      </dd>
                      <dt className="text-muted-foreground">线上最新</dt>
                      <dd
                        className={
                          versionCheck.data.updateAvailable
                            ? 'font-mono text-xs text-amber-700 dark:text-amber-300'
                            : 'font-mono text-xs'
                        }
                      >
                        {versionCheck.data.latestHash}
                      </dd>
                      <dt className="text-muted-foreground">发布时间</dt>
                      <dd className="text-xs tabular-nums">{formatTimestamp(versionCheck.data.latestTimestamp)}</dd>
                    </dl>
                    {versionCheck.data.updateAvailable && (
                      <p className="rounded-lg border border-amber-500/25 bg-amber-500/[0.08] px-2.5 py-2 text-xs text-amber-800 dark:text-amber-200">
                        线上已发布新版本，本地目录仍停留在 {versionCheck.data.currentHash || '—'}。
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      上次检测 {new Date(versionCheck.data.checkedAt).toLocaleTimeString()}
                    </p>
                  </>
                )}
              </div>

              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">线上热更</span>
                  {hotUpdate.isPending ? (
                    <Badge variant="secondary">读取中…</Badge>
                  ) : hotUpdate.isError ? (
                    <Badge variant="destructive">状态未知</Badge>
                  ) : hotUpdate.data.phase === 'failed' ? (
                    <Badge variant="destructive">更新失败</Badge>
                  ) : hotUpdate.data.phase === 'updating' ? (
                    <Badge variant="warning">
                      <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                      更新中…
                    </Badge>
                  ) : hotUpdate.data.phase === 'checking' ? (
                    <Badge variant="info">
                      <span className="size-1.5 animate-pulse rounded-full bg-sky-500" />
                      检测中…
                    </Badge>
                  ) : hotUpdate.data.phase === 'updated' ? (
                    <Badge variant="success">
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      已更新
                    </Badge>
                  ) : hotUpdate.data.phase === 'disabled' ? (
                    <Badge variant="secondary">自动已关闭</Badge>
                  ) : (
                    <Badge variant="secondary">待命</Badge>
                  )}
                </div>
                {hotUpdate.isError ? (
                  <p className="text-xs text-destructive">
                    {hotUpdate.error instanceof Error ? hotUpdate.error.message : '热更状态获取失败'}
                  </p>
                ) : hotUpdate.isPending ? null : (
                  <>
                    <p className="text-[11px] text-muted-foreground">
                      {hotUpdate.data.auto ? '自动热更已开启' : '自动热更已关闭'}
                      {hotUpdate.data.appliedHash !== undefined &&
                        ` · 运行 ${hotUpdate.data.appliedVersion ?? ''}（${hotUpdate.data.appliedHash}）`}
                      {hotUpdate.data.appliedHash === undefined && ' · 尚未应用运行时热更'}
                    </p>
                    {hotUpdate.data.phase === 'updating' && (
                      <p className="text-[11px] text-muted-foreground">
                        更新期间在线账号会下线，完成后重新上线即可使用新版本。
                      </p>
                    )}
                    {hotUpdate.data.error !== undefined && (
                      <p className="text-xs break-words text-destructive">{hotUpdate.data.error}</p>
                    )}
                    {hotUpdate.data.message !== undefined && hotUpdate.data.phase !== 'failed' && (
                      <p className="text-xs break-words text-muted-foreground">{hotUpdate.data.message}</p>
                    )}
                  </>
                )}
                {me.data?.role === 'admin' && (
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={hotUpdateBusy}
                      onClick={() => applyHotUpdate.mutate()}
                    >
                      <RefreshCw className={hotUpdateBusy ? 'animate-spin' : undefined} />
                      {hotUpdateBusy ? '热更中…' : '立即热更'}
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 lg:col-span-3">
          <CdkeyCard />
        </div>
      </div>
    </div>
  );
}
