// The live event stream: every event the server publishes, newest first, plus the form that posts
// `/api/echo`. The template of a page that talks while it is open — the QR login will look like
// this: a form up top, and the stream of what the server says below.

import { useState, type FormEvent } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api';
import { useServerEvents, type StreamStatus } from '@/lib/sse';
import type { ServerEvent } from '@shared/schemas';

/** How many events the page keeps, newest first. */
const MAX_EVENTS = 100;

const STATUS_LABEL: Record<StreamStatus, string> = { connecting: '连接中', open: '已连接', closed: '已断开' };
const STATUS_VARIANT: Record<StreamStatus, 'secondary' | 'default' | 'destructive'> = {
  connecting: 'secondary',
  open: 'default',
  closed: 'destructive',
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
  });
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
            <CardTitle>发一条 echo</CardTitle>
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
                {pending ? '发送中…' : '发送'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>这个页面怎么用</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            事件流走 <code className="text-foreground">GET /api/events</code>（server-sent events），服务器有话才说。
            之后扫码登录的进度、请求日志都走这条通道，页面照这里的写法订阅即可。
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            事件流
            <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>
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
                <li key={event.id} className="flex items-baseline gap-2 rounded px-1.5 py-1 odd:bg-muted/40">
                  <span className="shrink-0 text-muted-foreground">{new Date(event.at).toLocaleTimeString()}</span>
                  <span className="shrink-0 font-sans font-medium">{event.kind}</span>
                  <span className="break-all">{describe(event)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
