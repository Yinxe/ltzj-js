// The account CDKEY module: the server-maintained list of public codes, showing the ones this
// account can still redeem and the ones it already did. Each redemption is the client's own
// `UpCmdCdKey`; 「一键使用全部」 sends them as our own concurrent jittered pool on the server.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, Clock, KeyRound, LoaderCircle, RefreshCw, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { describeExpiry, describeRewards, isExpiringSoon } from '@/lib/cdkeys';
import type { AccountCdkey, CdkeyRedeemResult, RedeemCdkeysInput } from '@shared/schemas';
import { time } from './format';

/** Shared query key so the account shell can show a badge and the module can reuse the same cache. */
export const accountCdkeysKey = (accountId: number) => ['game', 'account', accountId, 'cdkeys'] as const;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function CdkeyRewardsLine({ entry }: { entry: AccountCdkey }) {
  const rewards = describeRewards(entry);
  return <p className="text-xs text-muted-foreground">{rewards === '' ? '奖励以游戏内为准' : rewards}</p>;
}

function ValidCdkeyRow({
  entry,
  now,
  online,
  pending,
  anyPending,
  result,
  onRedeem,
}: {
  entry: AccountCdkey;
  now: number;
  online: boolean;
  pending: boolean;
  anyPending: boolean;
  result: CdkeyRedeemResult | undefined;
  onRedeem: () => void;
}) {
  const expiringSoon = isExpiringSoon(entry, now);
  return (
    <li className="flex items-start gap-2 rounded-lg border bg-background/55 px-3 py-2.5 transition-colors hover:border-violet-500/25 hover:bg-violet-500/[0.03]">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <code className="font-mono text-sm font-semibold break-all">{entry.code}</code>
          {entry.isNew && (
            <Badge>
              <Sparkles />
              新
            </Badge>
          )}
          {expiringSoon && (
            <Badge variant="warning">
              <Clock />
              即将过期
            </Badge>
          )}
        </div>
        <CdkeyRewardsLine entry={entry} />
        <p className="text-xs text-muted-foreground">期限 {describeExpiry(entry.expiry)}</p>
        {result !== undefined && !result.ok && (
          <p className="text-xs break-words text-destructive" role="alert">
            {result.message ?? '兑换失败'}
          </p>
        )}
      </div>
      <Button
        size="sm"
        className="shrink-0 shadow-sm"
        disabled={!online || anyPending}
        title={!online ? '账号离线，先上线再兑换' : undefined}
        onClick={onRedeem}
      >
        {pending ? <LoaderCircle className="animate-spin" /> : <KeyRound />}
        {pending ? '兑换中…' : '兑换'}
      </Button>
    </li>
  );
}

function UsedCdkeyRow({ entry }: { entry: AccountCdkey }) {
  return (
    <li className="flex items-start gap-2 rounded-lg border bg-background/55 px-3 py-2.5">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <code className="font-mono text-sm font-semibold break-all">{entry.code}</code>
          <Badge variant="success">
            <Check />
            已使用
          </Badge>
        </div>
        <CdkeyRewardsLine entry={entry} />
        <p className="text-xs text-muted-foreground">期限 {describeExpiry(entry.expiry)}</p>
        <p className="text-xs text-muted-foreground">
          {entry.usedAt === undefined ? '' : `${time(entry.usedAt)} 兑换`}
          {entry.usedMessage !== undefined && entry.usedMessage !== '' ? ` · ${entry.usedMessage}` : ''}
        </p>
      </div>
    </li>
  );
}

export function CdkeyModule({ accountId, online }: { accountId: number; online: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<'valid' | 'used' | undefined>(undefined);
  const [results, setResults] = useState<Record<string, CdkeyRedeemResult>>({});
  const [actionError, setActionError] = useState<string | undefined>(undefined);

  const query = useQuery({
    queryKey: accountCdkeysKey(accountId),
    queryFn: () => api.game.accountCdkeys(accountId),
    retry: false,
    refetchInterval: 60_000,
  });

  const redeem = useMutation({
    mutationFn: (input: RedeemCdkeysInput) => api.game.redeemCdkeys(accountId, input),
    onMutate: () => {
      setActionError(undefined);
    },
    onSuccess: (response, input) => {
      queryClient.setQueryData(accountCdkeysKey(accountId), response.cdkeys);
      setResults((previous) => {
        const next = { ...previous };
        for (const result of response.results) next[result.code] = result;
        return next;
      });
      const ok = response.results.filter((result) => result.ok);
      const failed = response.results.filter((result) => !result.ok);
      if ('code' in input) {
        const result = response.results[0];
        if (result?.ok) {
          toast.add({ title: '兑换成功', description: `${input.code} 已记为本账号已使用`, type: 'success' });
        } else if (result?.recorded) {
          toast.add({
            title: '兑换码不可用',
            description: `${input.code}：${result.message ?? '服务端拒绝'}（已记为本账号已使用）`,
          });
        } else {
          toast.add({
            title: '兑换失败',
            description: `${input.code}：${result?.message ?? '未知错误'}`,
            type: 'error',
          });
        }
      } else if (response.results.length === 0) {
        toast.add({ title: '没有可兑换的兑换码', description: '当前没有有效且未使用的兑换码' });
      } else if (failed.length === 0) {
        toast.add({ title: '批量兑换完成', description: `成功兑换 ${ok.length} 个兑换码`, type: 'success' });
      } else {
        const recordedFailures = failed.filter((result) => result.recorded === true).length;
        const note = recordedFailures > 0 ? `，其中 ${recordedFailures} 个已记为本账号已使用` : '';
        if (ok.length === 0) {
          toast.add({
            title: '批量兑换失败',
            description: `${failed.length} 个兑换码都没有成功，原因见列表${note}`,
            type: 'error',
          });
        } else {
          toast.add({
            title: '批量兑换部分成功',
            description: `成功 ${ok.length} 个，失败 ${failed.length} 个${note}`,
            type: 'error',
          });
        }
      }
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '兑换失败', description: message, type: 'error' });
    },
  });

  const data = query.data;
  const valid = data?.valid ?? [];
  const used = data?.used ?? [];
  const now = data?.serverNow ?? Date.now();
  const activeTab = tab ?? (valid.length > 0 ? 'valid' : 'used');
  const pendingInput = redeem.isPending ? redeem.variables : undefined;
  const pendingCode = pendingInput !== undefined && 'code' in pendingInput ? pendingInput.code : undefined;
  const pendingAll = pendingInput !== undefined && 'all' in pendingInput;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={KeyRound} tone="violet" />
          CDKEY
        </CardTitle>
        <CardDescription>
          服务端每 10 分钟拉取一次公开兑换码列表并维护所有码；这里显示当前有效且本账号未使用的兑换码。
          单个兑换与一键使用全部都会逐个发送游戏客户端的兑换请求，只有服务端确认成功才记为本账号已使用。
        </CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw className={query.isFetching ? 'animate-spin' : undefined} />
            {query.isFetching ? '刷新中…' : '刷新'}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isPending ? (
          <div className="space-y-1.5">
            {Array.from({ length: 3 }, (_, row) => (
              <Skeleton key={row} className="h-16 w-full" />
            ))}
          </div>
        ) : (
          <>
            {query.isError && (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertTitle>兑换码列表加载失败</AlertTitle>
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span>{errorText(query.error)}</span>
                  <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                    <RefreshCw /> 重试
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {data?.error !== undefined && (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertTitle>服务端最近一次拉取兑换码失败</AlertTitle>
                <AlertDescription>
                  {data.error}
                  {data.fetchedAt === undefined ? '' : `（下面是 ${time(data.fetchedAt)} 拉取的数据）`}
                </AlertDescription>
              </Alert>
            )}
            {actionError !== undefined && (
              <p className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive" role="alert">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span className="break-words">{actionError}</span>
              </p>
            )}
            {data !== undefined && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5 text-xs text-muted-foreground">
                    <div>
                      列表抓取于 {time(data.fetchedAt)} · 源更新 {data.updatedAtText || '未知'}
                    </div>
                    <div>
                      可兑换 <span className="font-medium text-foreground">{valid.length}</span> 个 · 本账号已使用{' '}
                      <span className="font-medium text-foreground">{used.length}</span> 个
                    </div>
                  </div>
                  <Button
                    size="sm"
                    disabled={!online || valid.length === 0 || redeem.isPending}
                    title={!online ? '账号离线，先上线再兑换' : undefined}
                    onClick={() => redeem.mutate({ all: true })}
                  >
                    <KeyRound />
                    {pendingAll ? '批量兑换中…' : `一键使用全部有效码（${valid.length}）`}
                  </Button>
                </div>
                {!online && (
                  <p className="text-xs text-muted-foreground">账号离线，上线后才能兑换兑换码。</p>
                )}
                <Tabs
                  value={activeTab}
                  onValueChange={(value) => setTab(value === 'used' ? 'used' : 'valid')}
                  className="gap-3"
                >
                  <TabsList>
                    <TabsTrigger value="valid">
                      可用
                      <Badge variant="secondary">{valid.length}</Badge>
                    </TabsTrigger>
                    <TabsTrigger value="used">
                      已使用
                      <Badge variant="secondary">{used.length}</Badge>
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="valid">
                    {valid.length === 0 ? (
                      <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                        {data.fetchedAt === undefined
                          ? '服务端还没有拉取到兑换码列表，请稍后刷新。'
                          : '当前没有有效且未使用的兑换码。'}
                      </p>
                    ) : (
                      <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                        {valid.map((entry) => (
                          <ValidCdkeyRow
                            key={entry.code}
                            entry={entry}
                            now={now}
                            online={online}
                            pending={pendingCode === entry.code}
                            anyPending={redeem.isPending}
                            result={results[entry.code]}
                            onRedeem={() => redeem.mutate({ code: entry.code })}
                          />
                        ))}
                      </ul>
                    )}
                  </TabsContent>
                  <TabsContent value="used">
                    {used.length === 0 ? (
                      <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                        这个账号还没有使用过兑换码。
                      </p>
                    ) : (
                      <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                        {used.map((entry) => (
                          <UsedCdkeyRow key={entry.code} entry={entry} />
                        ))}
                      </ul>
                    )}
                  </TabsContent>
                </Tabs>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
