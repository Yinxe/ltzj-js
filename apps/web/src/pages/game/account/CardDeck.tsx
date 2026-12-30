// 扑克牌式堆叠卡片：收起时展示顶部摘要卡片以及下面露出的两层卡片边缘，
// 点击展开完整列表。用于把大量未完成 / 不可领取的条目收成一叠。

import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from 'cn';

export function CardDeck({
  count,
  preview,
  children,
  defaultOpen = false,
  unit = '条',
  openLabel,
  className,
}: {
  /** 堆叠的卡片数量；1 张时只显示顶部卡片，不画下方边缘。 */
  count: number;
  /** 收起时顶部卡片的内容（位于按钮内，请使用 span 等行内元素）。 */
  preview: ReactNode;
  /** 展开后的完整列表。 */
  children: ReactNode;
  defaultOpen?: boolean;
  /** 数量单位，例如「条」「档」。 */
  unit?: string;
  /** 展开后收起按钮上的文字，默认「N 条 / N 档」。 */
  openLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const label = openLabel ?? `${count} ${unit}`;

  if (open) {
    return (
      <div className={cn('min-w-0', className)}>
        <button
          type="button"
          aria-expanded
          aria-controls={panelId}
          onClick={() => setOpen(false)}
          className="flex w-full items-center gap-2 rounded-lg border border-border/80 bg-background/55 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1 truncate text-left">{label}</span>
          <span className="shrink-0">收起</span>
          <ChevronUp className="size-3.5 shrink-0" />
        </button>
        <div
          id={panelId}
          className="mt-1.5 animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none"
        >
          {children}
        </div>
      </div>
    );
  }

  return (
    <div className={cn('relative min-w-0 pb-3', className)}>
      {count > 3 && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-6 top-1 bottom-0 -rotate-[0.9deg] rounded-lg border border-border bg-muted/55 select-none"
        />
      )}
      {count > 2 && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-4 top-0.5 bottom-1 -rotate-[0.5deg] rounded-lg border border-border/90 bg-muted/75 shadow-xs select-none"
        />
      )}
      {count > 1 && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-2 top-0 bottom-2 rotate-[0.4deg] rounded-lg border border-border bg-muted shadow-xs select-none"
        />
      )}
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setOpen(true)}
        className="group relative flex w-full items-center gap-2 rounded-lg border border-border bg-background/85 px-2.5 py-2 text-left text-xs shadow-xs transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/35 hover:bg-background hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      >
        <span className="min-w-0 flex-1">{preview}</span>
        <Badge variant="secondary" className="shrink-0 tabular-nums">
          {count} {unit}
        </Badge>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-y-0.5" />
      </button>
    </div>
  );
}
