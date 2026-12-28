// The start page: what this process is, the game's announcements and versions (with the release
// server address), and the 兑换码 of the day straight from the browser.

import { useQuery } from '@tanstack/react-query';
import { Activity, LayoutDashboard } from 'lucide-react';
import { CdkeyCard } from '@/components/cdkeys/CdkeyCard';
import { GameNoticesCard } from '@/components/game/GameNoticesCard';
import { MyGameAccountsCard } from '@/components/game/MyGameAccountsCard';
import { GameVersionCard } from '@/components/game/GameVersionCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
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

export function Overview() {
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 15_000 });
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
              <CardDescription>GET /api/health，每 15 秒刷新一次</CardDescription>
            </CardHeader>
            <CardContent className="text-sm">
              {health.isPending ? (
                <div className="space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-4 w-56" />
                  <Skeleton className="h-4 w-48" />
                </div>
              ) : health.isError ? (
                <p className="text-destructive">{health.error instanceof Error ? health.error.message : '服务不可用'}</p>
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                  <dt className="text-muted-foreground">已运行</dt>
                  <dd className="tabular-nums">{uptime(health.data.uptimeSeconds)}</dd>
                  <dt className="text-muted-foreground">Node</dt>
                  <dd className="font-mono text-xs">{health.data.node}</dd>
                  <dt className="text-muted-foreground">进程</dt>
                  <dd>
                    pid {health.data.pid}
                    <span className="text-muted-foreground">，启动于 {new Date(health.data.startedAt).toLocaleTimeString()}</span>
                  </dd>
                </dl>
              )}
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
