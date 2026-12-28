// The live event stream: every event the server publishes, newest first, plus the form that posts
// `/api/echo`. The template of a page that talks while it is open — the QR login will look like
// this: a form up top, and the stream of what the server says below.

import { useState, type FormEvent } from 'react';
import { LoaderCircle, Radio, Send, Sparkles } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IconTile } from '@/components/ui/icon-tile';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api';
import { useServerEvents, type StreamStatus } from '@/lib/sse';
import type { ServerEvent } from '@shared/schemas';

/** How many events the page keeps, newest first. */
const MAX_EVENTS = 100;

const STATUS_LABEL: Record<StreamStatus, string> = { connecting: '连接中', open: '已连接', closed: '已断开' };
const STATUS_VARIANT: Record<StreamStatus, 'warning' | 'success' | 'destructive'> = {
  connecting: 'warning',
  open: 'success',
  closed: 'destructive',
};

const EVENT_VARIANT: Record<string, 'info' | 'violet' | 'warning' | 'success' | 'secondary' | 'default'> = {
  request: 'info',
  echo: 'violet',
  qr: 'warning',
  account: 'success',
  'game-log': 'secondary',
  'relogin-added': 'default',
};

const STATUS_DOT: Record<StreamStatus, string> = {
  connecting: 'bg-amber-500',
  open: 'animate-pulse bg-emerald-500',
  closed: 'bg-destructive',
};

function describe(event: ServerEvent): string {
  if (event.kind === 'echo') {
    const { message } = event.data as { message: string };
    return `“${message}”`;
  }
  if (event.kind === 'request') {
    const { method, path, status, durationMs } = event.data as { method: string; path: string; status: number; durationMs: number };
    return `${method} ${path} → ${status}，${durationMs} ms`;
  }
  return JSON.stringify(event.data);
}

export function Events() {
  const [events, setEvents] = useState<ServerEvent[]>([]);
  const status = useServerEvents((event) => {
    setEvents((previous) => [event, ...previous].slice(0, MAX_EVENTS));
  }, 'admin');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  async function send(formEvent: FormEvent<HTMLFormElement>): Promise<void> {
    formEvent.preventDefault();
    const text = message.trim();
    if (!text || pending) return;
    setPending(true);
    setError(undefined);
    try {
      await api.echo({ message: text });
      setMessage('');
    } catch (err) {
      setError(
        err instanceof ApiError && err.issues !== undefined
          ? `${err.message}：${JSON.stringify(err.issues)}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Send} tone="sky" />
              发一条 echo
            </CardTitle>
            <CardDescription>POST /api/echo，服务器的应答会出现在右边的事件流里</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-3" onSubmit={(formEvent) => void send(formEvent)}>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="echo-message">内容（1–200 字）</Label>
                <Input
                  id="echo-message"
                  value={message}
                  onChange={(changeEvent) => setMessage(changeEvent.target.value)}
                  placeholder="随便写点什么"
                  autoComplete="off"
                  aria-invalid={error !== undefined}
                />
              </div>
              {error && <p className="text-xs text-destructive">{error}</p>}
              <Button type="submit" disabled={pending || message.trim() === ''} className="self-start">
                {pending ? <LoaderCircle className="animate-spin" /> : <Send />}
                {pending ? '发送中…' : '发送'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Sparkles} tone="violet" />
              这个页面怎么用
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>
              事件流走 <code className="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-xs text-foreground">GET /api/events</code>
              （server-sent events），服务器有话才说；这个完整事件流只有管理员能看到。
            </p>
            <p>扫码登录进度、账号变化和请求日志走已登录用户自己的 <code className="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-xs text-foreground">GET /api/game/events</code>。</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <IconTile icon={Radio} tone="primary" />
            事件流
            <Badge variant={STATUS_VARIANT[status]}>
              <span className={`size-1.5 rounded-full ${STATUS_DOT[status]}`} />
              {STATUS_LABEL[status]}
            </Badge>
          </CardTitle>
          <CardDescription>最多保留 {MAX_EVENTS} 条，新的在最上面</CardDescription>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {status === 'open' ? '还没有事件；左边发一条 echo，或刷新别的页面。' : '正在连接服务器的 /api/events…'}
            </p>
          ) : (
            <ul className="max-h-[28rem] space-y-1 overflow-y-auto font-mono text-xs">
              {events.map((event) => (
                <li
                  key={event.id}
                  className="flex items-start gap-2 rounded-lg border border-transparent px-2 py-1.5 transition-colors odd:bg-muted/25 hover:border-border/70 hover:bg-muted/35"
                >
                  <span className="shrink-0 pt-0.5 tabular-nums text-muted-foreground">
                    {new Date(event.at).toLocaleTimeString()}
                  </span>
                  <Badge variant={EVENT_VARIANT[event.kind] ?? 'outline'} className="shrink-0">
                    {event.kind}
                  </Badge>
                  <span className="min-w-0 break-all pt-0.5">{describe(event)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
