// The game announcements from the CDN: no console login needed, so every visitor sees them.

import { useQuery } from '@tanstack/react-query';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import type { GameNotice } from '@shared/schemas';

const isUrl = (text: string): boolean => /^https?:\/\//i.test(text);

/** The CDN content is the game's own markup (`<color=FFFFFF>…</color>`): drop the tags, keep the text. */
const plainText = (content: string): string => content.replace(/<\/?(?:color|size|b|i|u)[^>]*>/gi, '').trim();

function NoticeRow({ notice }: { notice: GameNotice }) {
  const body = plainText(notice.content ?? '');
  const dates = notice.startDate !== undefined || notice.endDate !== undefined
    ? `${notice.startDate ?? '—'} → ${notice.endDate ?? '—'}`
    : undefined;
  return (
    <li className="space-y-1 rounded-md border px-3 py-2 odd:bg-muted/30">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-sm font-medium break-words">{notice.title || '（无标题）'}</span>
        {dates !== undefined && <span className="text-xs text-muted-foreground">{dates}</span>}
      </div>
      {body !== '' &&
        (isUrl(body) ? (
          <a
            href={body}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs break-all text-primary underline underline-offset-4"
          >
            {body} <ExternalLink className="size-3 shrink-0" />
          </a>
        ) : (
          <p className="text-xs break-words whitespace-pre-wrap text-muted-foreground">{body}</p>
        ))}
    </li>
  );
}

export function GameNoticesCard() {
  const notices = useQuery({ queryKey: ['game', 'notices'], queryFn: api.game.notices, staleTime: 60_000 });
  return (
    <Card>
      <CardHeader>
        <CardTitle>游戏公告</CardTitle>
        <CardAction>
          <Button variant="outline" size="sm" disabled={notices.isFetching} onClick={() => void notices.refetch()}>
            <RefreshCw className={notices.isFetching ? 'animate-spin' : undefined} />
            {notices.isFetching ? '刷新中…' : '刷新'}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {notices.isPending ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }, (_, row) => (
              <Skeleton key={row} className="h-14 w-full" />
            ))}
          </div>
        ) : notices.isError ? (
          <Alert variant="destructive">
            <AlertTitle>公告获取失败</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>{notices.error instanceof Error ? notices.error.message : '未知错误'}</span>
              <Button variant="outline" size="sm" onClick={() => void notices.refetch()}>
                <RefreshCw /> 重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : notices.data.notices.length === 0 ? (
          <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
            当前没有生效中的公告。
          </p>
        ) : (
          <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {notices.data.notices.map((notice, index) => (
              <NoticeRow key={`${notice.title}-${notice.startDate ?? ''}-${index}`} notice={notice} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
