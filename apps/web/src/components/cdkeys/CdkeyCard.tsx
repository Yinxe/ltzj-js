// The 兑换码 card on the overview page: the community list on RunJS, fetched straight by the
// browser through @ltzj/cdkey. Every code this browser has seen is remembered in localStorage,
// deduplicated by code; copying one marks it used for good.

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCdkeys, isExpired } from '@ltzj/cdkey';
import { Check, Clock, Copy, RefreshCw, Sparkles, Ticket } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { copyText } from '@/lib/clipboard';
import {
  describeExpiry,
  describeRewards,
  emptyStore,
  isExpiringSoon,
  loadStore,
  markCdkeyUsed,
  mergeCdkeys,
  partitionCdkeys,
  saveStore,
  type CdkeyStore,
  type StoredCdkey,
} from '@/lib/cdkeys';

/** How long the button keeps saying 已复制 after a successful copy. */
const COPIED_MS = 1500;

function loadLocalStore(): CdkeyStore {
  try {
    return loadStore(window.localStorage);
  } catch {
    return emptyStore(); // storage disabled (some private modes): the list still works for this visit
  }
}

function saveLocalStore(store: CdkeyStore): void {
  try {
    saveStore(window.localStorage, store);
  } catch {
    // storage full or disabled: keep the in-memory state and move on
  }
}

function CdkeyRow({
  entry,
  kind,
  fresh,
  haveList,
  now,
  copied,
  onCopy,
}: {
  entry: StoredCdkey;
  kind: 'active' | 'history';
  fresh: boolean;
  haveList: boolean;
  now: number;
  copied: boolean;
  onCopy: (code: string) => void;
}) {
  const expired = kind === 'history' && isExpired(entry, now);
  const delisted = kind === 'history' && haveList && !fresh && !expired;
  const permanent = kind === 'history' && entry.expiry.permanent;
  const expiringSoon = kind === 'active' && isExpiringSoon(entry, now);
  const rewards = describeRewards(entry);
  return (
    <li className="flex items-start gap-2 rounded-lg border bg-background/55 px-3 py-2.5 transition-colors hover:border-amber-500/25 hover:bg-amber-500/[0.03]">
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
          {entry.usedAt !== undefined && (
            <Badge variant="secondary">
              <Check />
              已使用
            </Badge>
          )}
          {permanent && <Badge variant="violet">永久</Badge>}
          {expired && <Badge variant="destructive">已过期</Badge>}
          {delisted && <Badge variant="outline">已下架</Badge>}
        </div>
        <p className="text-xs text-muted-foreground">{rewards === '' ? '奖励以游戏内为准' : rewards}</p>
        <p className="text-xs text-muted-foreground">
          期限 {describeExpiry(entry.expiry)}
          {entry.usedAt !== undefined && ` · ${new Date(entry.usedAt).toLocaleString()} 复制过`}
        </p>
      </div>
      <Button
        variant={copied ? 'secondary' : 'outline'}
        size="sm"
        className={copied ? 'shrink-0 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'shrink-0'}
        aria-label={`复制兑换码 ${entry.code}`}
        onClick={() => onCopy(entry.code)}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? '已复制' : '复制'}
      </Button>
    </li>
  );
}

export function CdkeyCard() {
  const [store, setStore] = useState<CdkeyStore>(loadLocalStore);
  const [copiedCode, setCopiedCode] = useState<string | undefined>(undefined);
  const [copyError, setCopyError] = useState<string | undefined>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // straight from the browser to RunJS via the package: no API of this server is involved
  const cdkeys = useQuery({
    queryKey: ['cdkeys'],
    queryFn: ({ signal }) => fetchCdkeys({ signal }),
    staleTime: 5 * 60_000,
  });

  // fold every successful fetch into what this browser already remembers
  useEffect(() => {
    if (cdkeys.data === undefined) return;
    setStore((previous) => mergeCdkeys(previous, cdkeys.data, Date.now()));
  }, [cdkeys.data]);

  // one place that persists every change: a merge or a copy
  useEffect(() => {
    saveLocalStore(store);
  }, [store]);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const now = Date.now();
  const list = cdkeys.data;
  const { active, history } = partitionCdkeys(store, list, now);
  const freshCodes = new Set(list?.codes.map((cdkey) => cdkey.code) ?? []);
  const showSkeletons = cdkeys.isPending && store.codes.length === 0;

  async function copy(code: string): Promise<void> {
    setCopyError(undefined);
    const copied = await copyText(code);
    if (!copied) {
      setCopyError(`复制 ${code} 失败，请手动选中兑换码复制。`);
      return;
    }
    setStore((previous) => markCdkeyUsed(previous, code, Date.now()));
    setCopiedCode(code);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopiedCode((current) => (current === code ? undefined : current)), COPIED_MS);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={Ticket} tone="amber" />
          兑换码
        </CardTitle>
        <CardAction>
          <Button variant="outline" size="sm" disabled={cdkeys.isFetching} onClick={() => void cdkeys.refetch()}>
            <RefreshCw className={cdkeys.isFetching ? 'animate-spin' : undefined} />
            {cdkeys.isFetching ? '刷新中…' : '刷新'}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {cdkeys.isError && (
          <Alert variant="destructive">
            <AlertTitle>兑换码列表获取失败</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {cdkeys.error instanceof Error ? cdkeys.error.message : '未知错误'}
                {store.codes.length > 0 && '（下面是本机记录）'}
              </span>
              <Button variant="outline" size="sm" onClick={() => void cdkeys.refetch()}>
                <RefreshCw /> 重试
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {copyError !== undefined && (
          <p className="text-xs text-destructive" role="alert">
            {copyError}
          </p>
        )}
        <Tabs defaultValue="active" className="gap-3">
          <TabsList>
            <TabsTrigger value="active">
              可用
              <Badge variant="secondary">{active.length}</Badge>
            </TabsTrigger>
            <TabsTrigger value="history">
              历史
              <Badge variant="secondary">{history.length}</Badge>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="active">
            {showSkeletons ? (
              <div className="space-y-1.5">
                {Array.from({ length: 3 }, (_, row) => (
                  <Skeleton key={row} className="h-16 w-full" />
                ))}
              </div>
            ) : active.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                {list === undefined ? '还没有可用的兑换码；点右上角刷新再试。' : '当前列表里没有未过期的限时兑换码。'}
              </p>
            ) : (
              <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                {active.map((entry) => (
                  <CdkeyRow
                    key={entry.code}
                    entry={entry}
                    kind="active"
                    fresh={freshCodes.has(entry.code)}
                    haveList={list !== undefined}
                    now={now}
                    copied={copiedCode === entry.code}
                    onCopy={(code) => void copy(code)}
                  />
                ))}
              </ul>
            )}
          </TabsContent>
          <TabsContent value="history">
            {history.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                还没有历史记录；永久码、用过的、过期或下架的码会留在这里。
              </p>
            ) : (
              <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                {history.map((entry) => (
                  <CdkeyRow
                    key={entry.code}
                    entry={entry}
                    kind="history"
                    fresh={freshCodes.has(entry.code)}
                    haveList={list !== undefined}
                    now={now}
                    copied={copiedCode === entry.code}
                    onCopy={(code) => void copy(code)}
                  />
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
