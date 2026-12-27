// The start page: what this process is, the game's announcements and versions, the 兑换码 of the
// day straight from the browser, and where the example pages are.

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Globe, Radio } from 'lucide-react';
import { Link } from 'react-router';
import { CdkeyCard } from '@/components/cdkeys/CdkeyCard';
import { GameNoticesCard } from '@/components/game/GameNoticesCard';
import { GameVersionCard } from '@/components/game/GameVersionCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>服务状态</CardTitle>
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
              <dd>{uptime(health.data.uptimeSeconds)}</dd>
              <dt className="text-muted-foreground">Node</dt>
              <dd>{health.data.node}</dd>
              <dt className="text-muted-foreground">进程</dt>
              <dd>
                pid {health.data.pid}
                <span className="text-muted-foreground">，启动于 {new Date(health.data.startedAt).toLocaleTimeString()}</span>
              </dd>
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>示例页面</CardTitle>
          <CardDescription>骨架里两个模板：一个拉数据展示，一个实时事件流</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <Link to="/zones" className="group flex items-center gap-2 rounded-md p-2 transition-colors hover:bg-muted">
            <Globe className="size-4 text-muted-foreground" />
            <span>区服表</span>
            <span className="text-muted-foreground">TanStack Query + 表格</span>
            <ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link to="/events" className="group flex items-center gap-2 rounded-md p-2 transition-colors hover:bg-muted">
            <Radio className="size-4 text-muted-foreground" />
            <span>事件流</span>
            <span className="text-muted-foreground">SSE + 表单提交</span>
            <ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        </CardContent>
      </Card>

      <GameNoticesCard />

      <GameVersionCard />

      <CdkeyCard />

      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle>从这里开始</CardTitle>
          <CardDescription>骨架的接入点：游戏功能页面往这三处加就行</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-3">
          <p>
            <code className="text-foreground">server/routes/</code>
            <br />
            后端路由，调 @ltzj/features、@ltzj/wechat-qr、@ltzj/cdkey
          </p>
          <p>
            <code className="text-foreground">shared/schemas.ts</code>
            <br />
            前后端共用的请求与响应类型
          </p>
          <p>
            <code className="text-foreground">src/pages/</code>
            <br />
            页面组件，注册到 src/App.tsx 的路由里
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
