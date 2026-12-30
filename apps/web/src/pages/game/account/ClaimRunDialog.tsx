// 领取运行中的实时任务列表与领取结果汇总弹窗：
// 普通领取显示单个任务与获得物品；快速领取通过 SSE 实时更新服务端批处理进度，
// 完成后按汇总展示获得的物品和数量（有可用图标时显示图标，否则显示文字）。

import { useState } from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { CircleAlert, CircleCheck, Clock, Gift, LoaderCircle, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { IconTile } from '@/components/ui/icon-tile';
import type { ClaimSummary, QuickClaimTaskState, QuickClaimTaskStatus } from '@shared/schemas';
import { cn } from 'cn';
import { fmt } from './format';

const missingIcons = new Set<string>();

function RewardThumb({ name, icon }: { name: string; icon?: string }) {
  const [failed, setFailed] = useState(false);
  const src =
    icon !== undefined && icon !== '' && !failed && !missingIcons.has(icon)
      ? `/equipment-icons/${encodeURIComponent(icon)}.webp`
      : undefined;
  if (src === undefined) {
    return (
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-[10px] font-semibold text-muted-foreground"
      >
        {name.trim().slice(0, 2) || '?'}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className="size-8 shrink-0 object-contain"
      onError={() => {
        if (icon !== undefined) missingIcons.add(icon);
        setFailed(true);
      }}
    />
  );
}

function TaskStatusIcon({ status }: { status: QuickClaimTaskStatus }) {
  if (status === 'ok') return <CircleCheck className="size-4 shrink-0 text-emerald-500" />;
  if (status === 'failed') return <CircleAlert className="size-4 shrink-0 text-destructive" />;
  if (status === 'running') return <LoaderCircle className="size-4 shrink-0 animate-spin text-primary" />;
  return <Clock className="size-4 shrink-0 text-muted-foreground/60" />;
}

function TaskRewardsLine({ rewards }: { rewards: ClaimSummary }) {
  const text =
    rewards.items.length > 0
      ? rewards.items.map((item) => `${item.name}×${fmt(item.count)}`).join(' · ')
      : (rewards.note ?? '');
  if (text === '') return null;
  return <p className="mt-0.5 line-clamp-2 text-[11px] break-words text-muted-foreground">{text}</p>;
}

export function ClaimRunDialog({
  open,
  onOpenChange,
  title,
  running,
  stage,
  tasks,
  summary,
  error,
  debounced,
  skipped,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  running: boolean;
  stage?: string;
  tasks: QuickClaimTaskState[];
  summary?: ClaimSummary;
  error?: string;
  debounced?: boolean;
  skipped?: string[];
}) {
  const failed = tasks.filter((task) => task.status === 'failed').length;
  const done = tasks.filter((task) => task.status === 'ok').length;
  const items = summary?.items ?? [];
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && running) return;
        onOpenChange(next);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
        <DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
          <DialogPrimitive.Popup className="pointer-events-auto flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl outline-none transition-all duration-150 ease-out data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            <div className="flex items-start gap-2.5 border-b bg-gradient-to-r from-primary/10 to-transparent p-3.5">
              <IconTile icon={Gift} tone="rose" size="sm" />
              <div className="min-w-0 flex-1">
                <DialogPrimitive.Title className="flex flex-wrap items-center gap-2 text-base font-semibold">
                  {title}
                  {running ? (
                    <Badge variant="info">
                      <LoaderCircle className="animate-spin" />
                      进行中
                    </Badge>
                  ) : debounced ? (
                    <Badge variant="secondary">已防抖</Badge>
                  ) : failed > 0 || error !== undefined ? (
                    <Badge variant="warning">
                      <CircleAlert />
                      有失败
                    </Badge>
                  ) : (
                    <Badge variant="success">
                      <CircleCheck />
                      完成
                    </Badge>
                  )}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-0.5 text-xs text-muted-foreground">
                  {running
                    ? (stage ?? '服务端正在批处理，请稍候…')
                    : tasks.length > 0
                      ? `成功 ${done} 项${failed > 0 ? ` · 失败 ${failed} 项` : ''}`
                      : '领取结果'}
                </DialogPrimitive.Description>
              </div>
              {!running && (
                <DialogPrimitive.Close
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="关闭领取结果"
                >
                  <X className="size-4" />
                </DialogPrimitive.Close>
              )}
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5">
              {error !== undefined && (
                <p
                  className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
                  role="alert"
                >
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                  <span className="break-words">{error}</span>
                </p>
              )}

              {tasks.length > 0 && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-medium text-muted-foreground">任务列表</h3>
                  <ul className="space-y-1.5">
                    {tasks.map((task) => (
                      <li
                        key={task.key}
                        className={cn(
                          'flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors',
                          task.status === 'failed'
                            ? 'border-destructive/30 bg-destructive/[0.04]'
                            : task.status === 'ok'
                              ? 'border-emerald-500/25 bg-emerald-500/[0.04]'
                              : 'border-border/80 bg-background/55',
                        )}
                      >
                        <span className="mt-0.5">
                          <TaskStatusIcon status={task.status} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium break-words">{task.label}</span>
                            {task.status === 'running' && <Badge variant="info">进行中</Badge>}
                            {task.status === 'ok' && <Badge variant="success">完成</Badge>}
                            {task.status === 'failed' && <Badge variant="destructive">失败</Badge>}
                            {task.status === 'pending' && <Badge variant="secondary">等待</Badge>}
                            {task.times !== undefined && task.times > 1 && (
                              <Badge variant="secondary" className="tabular-nums">
                                ×{task.times} 次
                              </Badge>
                            )}
                          </div>
                          {task.message !== undefined && task.message !== '' && (
                            <p className="mt-0.5 text-[11px] break-words text-destructive">{task.message}</p>
                          )}
                          {task.rewards !== undefined && <TaskRewardsLine rewards={task.rewards} />}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {!running && (items.length > 0 || summary?.note !== undefined) && (
                <section className="space-y-2">
                  <h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    获得物品
                    {items.length > 0 && (
                      <Badge variant="secondary" className="tabular-nums">
                        {items.length} 种
                      </Badge>
                    )}
                  </h3>
                  {items.length > 0 && (
                    <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {items.map((item, index) => (
                        <li
                          key={`${item.name}:${item.icon ?? ''}:${index}`}
                          className="flex min-w-0 items-center gap-2 rounded-lg border bg-muted/15 px-2 py-1.5"
                        >
                          <RewardThumb name={item.name} icon={item.icon} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium">{item.name}</div>
                            <div className="text-[11px] tabular-nums text-muted-foreground">×{fmt(item.count)}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {summary?.note !== undefined && summary.note !== '' && (
                    <p className="text-[11px] break-words text-muted-foreground">{summary.note}</p>
                  )}
                </section>
              )}

              {!running && error === undefined && items.length === 0 && summary?.note === undefined && (
                <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
                  本次没有获得可展示的物品。
                </p>
              )}

              {!running && skipped !== undefined && skipped.length > 0 && (
                <p className="rounded-lg border border-dashed bg-muted/10 px-2.5 py-2 text-[11px] break-words text-muted-foreground">
                  偏好未开启的消耗资源项目已跳过：{skipped.join('、')}。可在「偏好」中调整。
                </p>
              )}
            </div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
