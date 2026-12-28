// The whole page: fetch the community 兑换码 list straight from RunJS through @ltzj/cdkey, keep
// only the codes that can still be used, split them into 限时 / 永久 tabs, and remember locally
// which ones this browser has copied.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCdkeys } from '@ltzj/cdkey';
import type { CdkeyList } from '@ltzj/cdkey';
import { AlertTriangle, CalendarDays, Clock, Infinity as InfinityIcon, RefreshCw, Ticket } from 'lucide-react';
import { CdkeyItem } from '@/components/CdkeyItem';
import { copyText } from '@/lib/clipboard';
import {
  loadCachedList,
  loadUsed,
  markUsed,
  partitionValid,
  saveCachedList,
  saveUsed,
  type UsedMap,
} from '@/lib/cdkeys';

type TabKey = 'limited' | 'permanent';

/** How long the copy button keeps saying 已复制 after a successful copy. */
const COPIED_MS = 1500;
const TICK_MS = 30_000;

function readUsed(): UsedMap {
  try {
    return loadUsed(window.localStorage);
  } catch {
    return {}; // storage disabled (some private modes): still works for this visit
  }
}

function readCachedList(): CdkeyList | undefined {
  try {
    return loadCachedList(window.localStorage);
  } catch {
    return undefined;
  }
}

function storeLocal(storage: () => Storage) {
  try {
    return storage();
  } catch {
    return undefined;
  }
}

function SkeletonCard() {
  return (
    <li className="animate-pulse rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <div className="h-6 w-28 rounded bg-muted" />
          <div className="mt-3 h-4 w-3/4 rounded bg-muted" />
          <div className="mt-2 h-3 w-24 rounded bg-muted" />
        </div>
        <div className="h-11 w-[5.5rem] shrink-0 rounded-xl bg-muted" />
      </div>
    </li>
  );
}

function TabButton({
  selected,
  icon,
  label,
  count,
  tone,
  onSelect,
  id,
}: {
  selected: boolean;
  icon: ReactNode;
  label: string;
  count: number;
  tone: 'amber' | 'violet';
  onSelect: () => void;
  id: string;
}) {
  const countClass = selected
    ? tone === 'amber'
      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
      : 'bg-violet-500/12 text-violet-700 dark:text-violet-300'
    : 'bg-foreground/8 text-muted-foreground';
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls="panel-codes"
      onClick={onSelect}
      className={`flex h-10 touch-manipulation items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none ${
        selected ? 'bg-card text-foreground shadow-sm ring-1 ring-border/60' : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      <span className={selected ? (tone === 'amber' ? 'text-amber-500' : 'text-violet-500') : undefined}>{icon}</span>
      {label}
      <span
        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${countClass}`}
      >
        {count}
      </span>
    </button>
  );
}

export function App() {
  const [cachedList] = useState<CdkeyList | undefined>(readCachedList);
  const [used, setUsed] = useState<UsedMap>(readUsed);
  const [tab, setTab] = useState<TabKey>('limited');
  const [copiedCode, setCopiedCode] = useState<string | undefined>(undefined);
  const [copyError, setCopyError] = useState<string | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tabTouched = useRef(false);

  const query = useQuery({
    queryKey: ['cdkeys'],
    // straight from the browser to RunJS via the package: no API server involved
    queryFn: ({ signal }) => fetchCdkeys({ signal }),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const list = query.data ?? cachedList;

  // keep the last successful list for a phone with no signal
  useEffect(() => {
    if (query.data === undefined) return;
    const storage = storeLocal(() => window.localStorage);
    if (storage !== undefined) saveCachedList(storage, query.data);
  }, [query.data]);

  // let the 即将过期 / 已过期 split follow the clock while the page stays open
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const { limited, permanent } = useMemo(() => partitionValid(list?.codes ?? [], now), [list, now]);

  // open the 永久 tab on its own when there is nothing limited-time to show
  useEffect(() => {
    if (tabTouched.current) return;
    if (list === undefined) return;
    if (limited.length === 0 && permanent.length > 0) setTab('permanent');
  }, [list, limited.length, permanent.length]);

  function selectTab(next: TabKey): void {
    tabTouched.current = true;
    setTab(next);
  }

  async function copy(code: string): Promise<void> {
    setCopyError(undefined);
    const copied = await copyText(code);
    if (!copied) {
      setCopyError(`复制 ${code} 失败，请长按兑换码手动复制。`);
      return;
    }
    const next = markUsed(used, code, Date.now());
    if (next !== used) {
      setUsed(next);
      const storage = storeLocal(() => window.localStorage);
      if (storage !== undefined) saveUsed(storage, next);
    }
    setNow(Date.now());
    setCopiedCode(code);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopiedCode((current) => (current === code ? undefined : current)), COPIED_MS);
  }

  function refresh(): void {
    setNow(Date.now());
    void query.refetch();
  }

  const entries = tab === 'limited' ? limited : permanent;
  const showSkeletons = list === undefined && query.isPending;
  const showFullError = list === undefined && query.isError;
  const totalValid = limited.length + permanent.length;

  return (
    <div className="min-h-dvh">
      <div className="mx-auto w-full max-w-md px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        <header className="flex items-center gap-3 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-lg shadow-amber-500/25">
            <Ticket className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-base leading-tight font-semibold tracking-tight sm:text-lg">雷霆战机：集结 兑换码</h1>
            <p className="mt-0.5 text-[11px] text-muted-foreground sm:text-xs">仅显示有效兑换码 · 一键复制</p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={query.isFetching}
            aria-label="刷新兑换码列表"
            className="flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-full border border-border bg-card/80 text-foreground shadow-sm backdrop-blur transition focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95 disabled:opacity-60"
          >
            <RefreshCw className={`size-[18px] ${query.isFetching ? 'animate-spin' : ''}`} />
          </button>
        </header>

        <div className="mb-3 flex items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            列表更新 {list?.updatedAt !== undefined && list.updatedAt !== '' ? list.updatedAt : '—'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            有效 {totalValid} 个
          </span>
        </div>

        <div className="sticky top-0 z-20 -mx-4 mb-3 border-b border-border/60 bg-background/80 px-4 py-2 backdrop-blur-md">
          <div
            role="tablist"
            aria-label="兑换码类型"
            className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/70 p-1"
          >
            <TabButton
              id="tab-limited"
              selected={tab === 'limited'}
              icon={<Clock className="size-4" />}
              label="限时兑换码"
              count={limited.length}
              tone="amber"
              onSelect={() => selectTab('limited')}
            />
            <TabButton
              id="tab-permanent"
              selected={tab === 'permanent'}
              icon={<InfinityIcon className="size-4" />}
              label="永久兑换码"
              count={permanent.length}
              tone="violet"
              onSelect={() => selectTab('permanent')}
            />
          </div>
        </div>

        {query.isError && (
          <div
            role="alert"
            className="mb-3 flex items-start gap-2 rounded-2xl border border-destructive/25 bg-destructive/8 px-3.5 py-3 text-xs text-destructive"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{list === undefined ? '兑换码列表获取失败' : '刷新失败，当前显示本机缓存'}</p>
              <p className="mt-1 break-words opacity-85">
                {query.error instanceof Error ? query.error.message : '未知错误'}
              </p>
              {list === undefined && (
                <button
                  type="button"
                  onClick={refresh}
                  className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-destructive/30 px-2.5 font-medium"
                >
                  <RefreshCw className="size-3.5" /> 重试
                </button>
              )}
            </div>
          </div>
        )}

        {copyError !== undefined && (
          <p
            role="alert"
            className="mb-3 rounded-xl border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-xs text-destructive"
          >
            {copyError}
          </p>
        )}

        <section
          role="tabpanel"
          id="panel-codes"
          aria-labelledby={tab === 'limited' ? 'tab-limited' : 'tab-permanent'}
        >
          {showSkeletons ? (
            <ul className="space-y-2.5" aria-label="正在获取兑换码">
              {Array.from({ length: 4 }, (_, row) => (
                <SkeletonCard key={row} />
              ))}
            </ul>
          ) : showFullError ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-card/40 px-4 py-12 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertTriangle className="size-5" />
              </div>
              <p className="mt-3 text-sm font-medium">暂时拿不到兑换码列表</p>
              <p className="mt-1 text-xs text-muted-foreground">检查网络后点右上角刷新重试。</p>
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-card/40 px-4 py-12 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Ticket className="size-5" />
              </div>
              <p className="mt-3 text-sm font-medium">
                {tab === 'limited' ? '当前没有未过期的限时兑换码' : '当前没有可用的永久兑换码'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">新兑换码发布后会出现在这里，点右上角刷新即可。</p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {entries.map((entry) => (
                <CdkeyItem
                  key={entry.code}
                  entry={entry}
                  used={used[entry.code] !== undefined}
                  copied={copiedCode === entry.code}
                  now={now}
                  onCopy={(code) => void copy(code)}
                />
              ))}
            </ul>
          )}
        </section>

        <footer className="mt-6 space-y-1 border-t border-border/60 pt-4 text-center text-[11px] leading-relaxed text-muted-foreground">
          <p>兑换码来自社区维护列表，实际以游戏内兑换结果为准。</p>
          <p>已复制的标记只保存在本机浏览器，换设备不会同步。</p>
        </footer>
      </div>
    </div>
  );
}
