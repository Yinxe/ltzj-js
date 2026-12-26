// The zone table (cfg_zone_data) of the packaged catalog: the template of a page that pulls JSON
// with TanStack Query and shows it as a table, with loading, error and empty states.

import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';

export function Zones() {
  const zones = useQuery({ queryKey: ['zones'], queryFn: api.zones });
  return (
    <Card>
      <CardHeader>
        <CardTitle>区服表</CardTitle>
        <CardDescription>
          {zones.data
            ? `cfg_zone_data，客户端 ${zones.data.clientVersion}（build ${zones.data.buildVersion}），默认区服 ${zones.data.releaseZone}`
            : 'cfg_zone_data，来自 @ltzj/protocol 的接口目录，不发任何网络请求'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {zones.isPending ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }, (_, row) => (
              <Skeleton key={row} className="h-8 w-full" />
            ))}
          </div>
        ) : zones.isError ? (
          <Alert variant="destructive">
            <AlertTitle>区服表取不到</AlertTitle>
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>{zones.error instanceof Error ? zones.error.message : '未知错误'}</span>
              <Button variant="outline" size="sm" onClick={() => void zones.refetch()}>
                <RefreshCw /> 重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14">id</TableHead>
                <TableHead>区服</TableHead>
                <TableHead className="w-36">常量</TableHead>
                <TableHead>地址</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {zones.data.zones.map((zone) => (
                <TableRow key={zone.id}>
                  <TableCell>{zone.id}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      {zone.desc}
                      {zone.id === zones.data.releaseZone && <Badge>默认</Badge>}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{zone.const ?? '—'}</TableCell>
                  <TableCell className="font-mono text-xs break-all">
                    {zone.url}
                    {zone.url2 && <span className="block text-muted-foreground">备用 {zone.url2}</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
