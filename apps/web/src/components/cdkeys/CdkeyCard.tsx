// 概览页上的兑换码卡片：来自 RunJS 的社区列表，由浏览器通过 @ltzj/cdkey 直接获取。
// 浏览器见过的每个兑换码都记在 localStorage 中，按兑换码去重；
// 复制一次即永久标记为已使用。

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

/** 成功复制后按钮保持显示 已复制 的时长。 */
const COPIED_MS = 1500;

function loadLocalStore(): CdkeyStore {
  try {
    return loadStore(window.localStorage);
  } catch {
    return emptyStore(); // 存储被禁用（某些隐私模式）：本次访问期间列表仍可使用
  }
}

function saveLocalStore(store: CdkeyStore): void {
  try {
    saveStore(window.localStorage, store);
  } catch {
    // 存储已满或被禁用：保留内存中的状态并继续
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
              <Sparkles />新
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
        className={
          copied
            ? 'shrink-0 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            : 'shrink-0'
        }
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

  // 由浏览器通过该包直接请求 RunJS：不涉及本服务器的任何 API
  const cdkeys = useQuery({
    queryKey: ['cdkeys'],
    queryFn: ({ signal }) => fetchCdkeys({ signal }),
    staleTime: 5 * 60_000,
  });

  // 将每次成功获取的结果合并进浏览器已记录的数据
  useEffect(() => {
    if (cdkeys.data === undefined) return;
    setStore((previous) => mergeCdkeys(previous, cdkeys.data, Date.now()));
  }, [cdkeys.data]);

  // 所有变更（合并或复制）都在此处统一持久化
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
    copyTimer.current = setTimeout(
      () => setCopiedCode((current) => (current === code ? undefined : current)),
      COPIED_MS,
    );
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
