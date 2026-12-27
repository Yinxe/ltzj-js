// The game version and the protocol head version, straight from the packaged catalog (no network).

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';

export function GameVersionCard() {
  const version = useQuery({ queryKey: ['game', 'version'], queryFn: api.game.version, staleTime: Infinity });
  return (
    <Card>
      <CardHeader>
        <CardTitle>版本</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {version.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-4 w-36" />
          </div>
        ) : version.isError ? (
          <p className="text-destructive">{version.error instanceof Error ? version.error.message : '版本信息取不到'}</p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-muted-foreground">游戏版本</dt>
            <dd>
              {version.data.clientVersion}
              <span className="text-muted-foreground">（build {version.data.buildVersion}）</span>
            </dd>
            <dt className="text-muted-foreground">协议版本</dt>
            <dd>
              headVersion {version.data.protocolVersion}
              <span className="text-muted-foreground">（请求头协议版本）</span>
            </dd>
            <dt className="text-muted-foreground">接口目录</dt>
            <dd className="font-mono text-xs">{version.data.bundleHash || '—'}</dd>
            <dt className="text-muted-foreground">命令数</dt>
            <dd>
              HTTP {version.data.httpCommands} · WS {version.data.wsCommands}
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
