// 请求日志模块：账号的协议流量，最新的在最前，带筛选和
// 可展开的已脱敏 JSON 正文。它从 API 读取初始缓冲，并追加此账号的
// 实时 `game-log` SSE 事件。

import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ScrollText, Search, Trash2, TriangleAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Input } from '@/components/ui/input';
import type { StreamStatus } from '@/lib/sse';
import type { GameLogEntry } from '@shared/schemas';
import { cn } from 'cn';

type LogFilter = 'all' | GameLogEntry['kind'];

const FILTERS: ReadonlyArray<{ id: LogFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'request', label: '上行' },
  { id: 'response', label: '下行' },
  { id: 'error', label: '异常' },
];

const STREAM_LABEL: Record<StreamStatus, string> = {
  connecting: '连接中',
  open: '实时连接',
  closed: '已断开',
};

const STREAM_VARIANT: Record<StreamStatus, 'success' | 'warning' | 'destructive'> = {
  connecting: 'warning',
  open: 'success',
  closed: 'destructive',
};

const pad = (value: number): string => String(value).padStart(2, '0');

function logTime(ms: number): string {
  const date = new Date(ms);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function prettyBody(body: string | undefined): string {
  if (body === undefined || body === '') return '';
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

function matches(entry: GameLogEntry, filter: LogFilter, query: string): boolean {
  if (filter !== 'all' && entry.kind !== filter) return false;
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return [entry.cmd, entry.down ?? '', entry.message ?? '', String(entry.state ?? ''), entry.channel].some((value) =>
    value.toLowerCase().includes(needle),
  );
}

function LogRow({ entry }: { entry: GameLogEntry }) {
  const [expanded, setExpanded] = useState(false);
  const failed = entry.kind === 'error' || (entry.kind === 'response' && entry.success === false);
  const kindLabel = entry.kind === 'request' ? '上行' : entry.kind === 'response' ? '下行' : '异常';
  const Icon = entry.kind === 'request' ? ArrowUp : entry.kind === 'response' ? ArrowDown : TriangleAlert;
  const body = prettyBody(entry.body);
  const canExpand = body !== '' || entry.message !== undefined || entry.kind === 'response';
  const responseTag =
    entry.kind === 'response'
      ? entry.success
        ? '成功'
        : entry.state !== undefined
          ? `state ${entry.state}`
          : '失败'
      : undefined;

  return (
    <li
      className={cn(
        'overflow-hidden rounded-lg border bg-muted/10 transition-colors hover:border-primary/20',
        failed && 'border-destructive/35 bg-destructive/[0.03]',
      )}
    >
      <button
        type="button"
        disabled={!canExpand}
        aria-expanded={canExpand ? expanded : undefined}
        onClick={() => setExpanded((value) => !value)}
        className={cn(
          'flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-left text-xs transition-colors sm:flex-nowrap',
          canExpand && 'hover:bg-muted/45',
        )}
      >
        <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{logTime(entry.at)}</span>
        <Badge
          variant={failed ? 'destructive' : entry.kind === 'request' ? 'info' : 'success'}
          className="shrink-0 gap-1"
        >
          <Icon />
          {kindLabel}
        </Badge>
        <span className="min-w-0 font-mono break-all text-foreground">{entry.cmd}</span>
        {entry.kind === 'response' && entry.down !== undefined && entry.down !== entry.cmd && (
          <span className="min-w-0 font-mono break-all text-muted-foreground">→ {entry.down}</span>
        )}
        <span className="shrink-0 font-mono text-muted-foreground">seq {entry.seq}</span>
        {responseTag !== undefined && (
          <Badge variant={failed ? 'destructive' : 'success'} className="shrink-0">
            {responseTag}
          </Badge>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {entry.durationMs !== undefined && (
            <span className="font-mono tabular-nums text-muted-foreground">{entry.durationMs} ms</span>
          )}
          {canExpand && (
            <ChevronDown
              className={cn('size-3.5 text-muted-foreground transition-transform', expanded && 'rotate-180')}
            />
          )}
        </span>
      </button>

      {entry.kind === 'error' && entry.message !== undefined && (
        <div className="border-t px-3 py-2 text-xs break-words text-destructive">{entry.message}</div>
      )}

      {expanded && (
        <div className="space-y-2 border-t bg-background/60 px-3 py-2 text-xs">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
            <span>
              channel <span className="font-mono text-foreground/80">{entry.channel}</span>
            </span>
            <span>
              cmdId <span className="font-mono text-foreground/80">{entry.cmdId}</span>
            </span>
            <span>
              seq <span className="font-mono text-foreground/80">{entry.seq}</span>
            </span>
            {entry.down !== undefined && (
              <span>
                down <span className="font-mono text-foreground/80">{entry.down}</span>
                {entry.downId === undefined ? '' : ` (${entry.downId})`}
              </span>
            )}
            {entry.httpStatus !== undefined && (
              <span>
                HTTP <span className="text-foreground/80">{entry.httpStatus}</span>
              </span>
            )}
          </div>
          {entry.kind === 'response' && entry.message !== undefined && entry.message !== 'ok' && (
            <div className={cn('break-words', failed ? 'text-destructive' : 'text-muted-foreground')}>
              {entry.message}
            </div>
          )}
          {body !== '' && (
            <pre className="max-h-72 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap">
              {body}
            </pre>
          )}
        </div>
      )}
    </li>
  );
}

export function LogsModule({
  logs,
  online,
  streamStatus,
  error,
  onClear,
}: {
  logs: readonly GameLogEntry[];
  online: boolean;
  streamStatus: StreamStatus;
  error?: string;
  onClear: () => void;
}) {
  const [filter, setFilter] = useState<LogFilter>('all');
  const [query, setQuery] = useState('');
  const filtered = logs
    .filter((entry) => matches(entry, filter, query))
    .slice()
    .reverse();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={ScrollText} tone="primary" />
          请求日志
        </CardTitle>
        <CardDescription>账号级游戏协议请求与应答实时流；敏感字段已脱敏，大报文会截断</CardDescription>
        <CardAction>
          <Badge variant={STREAM_VARIANT[streamStatus]}>
            <span
              className={cn(
                'size-1.5 rounded-full',
                streamStatus === 'open'
                  ? 'animate-pulse bg-emerald-500'
                  : streamStatus === 'connecting'
                    ? 'bg-amber-500'
                    : 'bg-destructive',
              )}
            />
            {STREAM_LABEL[streamStatus]}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={cn(
                  'inline-flex h-7 items-center rounded-md border px-2.5 text-xs transition-colors',
                  filter === item.id
                    ? 'border-primary/25 bg-primary/10 font-medium text-primary'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="relative sm:ml-auto sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="筛选命令 / 状态"
              aria-label="筛选请求日志"
              className="h-8 w-full pl-8 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            共 {logs.length} 条 · 显示 {filtered.length} 条 · 最新在前
          </span>
          <Button variant="ghost" size="sm" disabled={logs.length === 0} onClick={onClear}>
            <Trash2 /> 清空显示
          </Button>
        </div>

        {error !== undefined && (
          <p
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            role="alert"
          >
            日志历史读取失败：{error}
          </p>
        )}

        {logs.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-10 text-center text-xs text-muted-foreground">
            {online
              ? '还没有请求日志。上线、刷新或领取奖励后，协议请求会实时显示在这里。'
              : '账号离线。上线后的登录、主界面和操作请求会实时显示在这里。'}
          </p>
        ) : filtered.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
            没有匹配当前筛选条件的日志。
          </p>
        ) : (
          <ul className="max-h-[42rem] space-y-1.5 overflow-y-auto pr-1">
            {filtered.map((entry) => (
              <LogRow key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
