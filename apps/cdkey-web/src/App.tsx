// 整个页面：通过 @ltzj/cdkey 直接从 RunJS 获取社区兑换码列表，只保留
// 仍可使用的兑换码，将其分为 限时 / 永久 标签页，并在本地记住
// 当前浏览器复制过哪些。

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCdkeys } from '@ltzj/cdkey';
import type { CdkeyList } from '@ltzj/cdkey';
import { AlertTriangle, CalendarDays, Check, Clock, Infinity as InfinityIcon, RefreshCw, Ticket } from 'lucide-react';
import { CdkeyItem } from '@/components/CdkeyItem';
import { GitHubMark, LogoMark } from '@/components/Icons';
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

/** 成功复制后按钮保持显示 已复制 的时长。 */
const COPIED_MS = 1500;
/** 刷新结果提示保持显示的时长。 */
const NOTICE_MS = 2000;
const TICK_MS = 30_000;

type RefreshNotice = 'ok' | 'error';

function readUsed(): UsedMap {
  try {
    return loadUsed(window.localStorage);
  } catch {
    return {}; // 存储被禁用（某些隐私模式）：本次访问仍可使用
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

/** 本地更新时间，格式为 `YYYY/MM/DD HH:mm:ss`。 */
function formatTimestamp(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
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
      ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/35'
      : 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-400/35'
    : 'bg-foreground/8 text-muted-foreground';
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls="panel-codes"
      onClick={onSelect}
      className={`relative z-10 flex h-10 touch-manipulation items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold transition-[color,transform] duration-200 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none ${
        selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      <span
        className={`transition-colors duration-200 ${
          selected ? (tone === 'amber' ? 'text-amber-300' : 'text-violet-300') : undefined
        }`}
      >
        {icon}
      </span>
      {label}
      <span
        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums transition-colors duration-200 ${countClass}`}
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
  const [refreshNotice, setRefreshNotice] = useState<RefreshNotice | undefined>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tabTouched = useRef(false);

  const query = useQuery({
    queryKey: ['cdkeys'],
    // 由浏览器通过该包直接请求 RunJS：不涉及 API 服务器
    queryFn: ({ signal }) => fetchCdkeys({ signal }),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const list = query.data ?? cachedList;

  // 为没有信号的手机保留最近一次成功获取的列表
  useEffect(() => {
    if (query.data === undefined) return;
    const storage = storeLocal(() => window.localStorage);
    if (storage !== undefined) saveCachedList(storage, query.data);
  }, [query.data]);

  // 页面保持打开时，让 即将过期 / 已过期 的划分跟随时钟变化
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(copyTimer.current);
      clearTimeout(refreshTimer.current);
    },
    [],
  );

  const { limited, permanent } = useMemo(() => partitionValid(list?.codes ?? [], now), [list, now]);

  // 没有限时兑换码可展示时，自动打开 永久 标签页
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
    copyTimer.current = setTimeout(
      () => setCopiedCode((current) => (current === code ? undefined : current)),
      COPIED_MS,
    );
  }

  async function refresh(): Promise<void> {
    setNow(Date.now());
    clearTimeout(refreshTimer.current);
    setRefreshNotice(undefined);
    try {
      const result = await query.refetch();
      setRefreshNotice(result.isError ? 'error' : 'ok');
    } catch {
      setRefreshNotice('error');
    }
    refreshTimer.current = setTimeout(() => setRefreshNotice(undefined), NOTICE_MS);
  }

  const entries = tab === 'limited' ? limited : permanent;
  const showSkeletons = list === undefined && query.isPending;
  const showFullError = list === undefined && query.isError;
  const totalValid = limited.length + permanent.length;

  return (
    <div className="min-h-dvh">
      <div className="mx-auto w-full max-w-md px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        <header className="page-in flex items-center gap-3 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-white ring-1 ring-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_8px_20px_-6px_rgba(245,158,11,0.6)]">
            <LogoMark className="size-6 drop-shadow-[0_1px_2px_rgba(154,52,18,0.45)]" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] leading-tight font-bold tracking-wide sm:text-base">雷霆战机：集结 兑换码</h1>
            <p className="mt-0.5 text-[11px] text-muted-foreground">仅显示有效兑换码 · 一键复制</p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={query.isFetching}
            aria-label="刷新兑换码列表"
            aria-busy={query.isFetching}
            className="flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-full border border-border bg-card/80 text-foreground shadow-sm backdrop-blur transition hover:border-primary/40 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95 disabled:opacity-60"
          >
            <RefreshCw className={`size-[18px] ${query.isFetching ? 'animate-spin' : ''}`} />
          </button>
        </header>

        <div
          className="page-in mb-3 flex items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground"
          style={{ animationDelay: '60ms' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            列表更新{' '}
            <span className="tabular-nums">
              {list === undefined
                ? '—'
                : list.fetchedAt > 0
                  ? formatTimestamp(list.fetchedAt)
                  : list.updatedAt !== ''
                    ? list.updatedAt
                    : '—'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="dot-pulse size-1.5 rounded-full bg-emerald-500" />
            有效 <span className="tabular-nums">{totalValid}</span> 个
          </span>
        </div>

        <div
          className="page-in-soft sticky top-0 z-20 -mx-4 mb-3 border-b border-border/60 bg-background/80 px-4 py-2 backdrop-blur-md"
          style={{ animationDelay: '100ms' }}
        >
          <div
            role="tablist"
            aria-label="兑换码类型"
            className="relative grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/70 p-1"
          >
            <span
              aria-hidden
              className="tab-indicator"
              data-tone={tab === 'limited' ? 'amber' : 'violet'}
              data-index={tab === 'limited' ? '0' : '1'}
            />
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
                  onClick={() => void refresh()}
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

        <section role="tabpanel" id="panel-codes" aria-labelledby={tab === 'limited' ? 'tab-limited' : 'tab-permanent'}>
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
            <ul className="space-y-2.5" key={tab}>
              {entries.map((entry, index) => (
                <CdkeyItem
                  key={entry.code}
                  entry={entry}
                  used={used[entry.code] !== undefined}
                  copied={copiedCode === entry.code}
                  index={index}
                  now={now}
                  onCopy={(code) => void copy(code)}
                />
              ))}
            </ul>
          )}
        </section>

        <footer className="mt-6 space-y-1.5 border-t border-border/60 pt-4 text-center text-[11px] leading-relaxed text-muted-foreground">
          <p>兑换码来自社区维护列表，实际以游戏内兑换结果为准。</p>
          <p>已复制的标记只保存在本机浏览器，换设备不会同步。</p>
          <a
            href="https://github.com/Yinxe/ltzj-js"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub 项目地址"
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card/50 px-3 py-1.5 text-xs text-muted-foreground transition hover:border-primary/40 hover:text-foreground active:scale-[0.98]"
          >
            <GitHubMark className="size-4" />
            GitHub 项目
          </a>
        </footer>
      </div>

      {refreshNotice !== undefined && (
        <div
          role="status"
          aria-live="polite"
          className={`toast-in pointer-events-none fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex items-center gap-1.5 rounded-full border bg-card/95 px-3.5 py-1.5 text-xs font-medium shadow-lg backdrop-blur-md ${
            refreshNotice === 'ok' ? 'border-emerald-500/40 text-emerald-300' : 'border-destructive/40 text-destructive'
          }`}
        >
          {refreshNotice === 'ok' ? (
            <Check className="size-3.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3.5" aria-hidden="true" />
          )}
          {refreshNotice === 'ok' ? '兑换码列表已刷新' : '刷新失败，请稍后重试'}
        </div>
      )}
    </div>
  );
}
