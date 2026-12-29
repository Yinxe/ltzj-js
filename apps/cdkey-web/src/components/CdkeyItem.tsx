// 页面上的单个兑换码：兑换码本身、徽章、奖励和期限，以及右侧在手机上
// 作为主要操作的紧凑复制按钮。

import { CalendarDays, Check, Clock, Copy, Sparkles } from 'lucide-react';
import type { Cdkey } from '@ltzj/cdkey';
import { describeExpiry, describeRewards, isExpiringSoon } from '@/lib/cdkeys';
import { Badge } from './Badge';

export function CdkeyItem({
  entry,
  used,
  copied,
  index,
  now,
  onCopy,
}: {
  entry: Cdkey;
  used: boolean;
  /** 该兑换码刚在此处被复制后的 1.5 秒内为 true。 */
  copied: boolean;
  /** 列表中的序号，用于错峰入场动画。 */
  index: number;
  now: number;
  onCopy: (code: string) => void;
}) {
  const rewards = describeRewards(entry);
  const expiringSoon = isExpiringSoon(entry, now);

  const buttonClass = copied
    ? 'border-emerald-500 bg-emerald-500 text-white shadow-sm shadow-emerald-500/25'
    : used
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
      : 'border-transparent bg-primary text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary/90';

  return (
    <li
      className={`card-in relative overflow-hidden rounded-2xl border p-4 transition-[border-color,background-color,box-shadow,transform] duration-200 ${
        used ? 'border-emerald-500/25 bg-emerald-500/[0.035]' : 'border-border bg-card hover:border-primary/30'
      }`}
      style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}
    >
      {entry.isNew && (
        <span
          aria-hidden
          className="absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-gradient-to-b from-amber-400 to-orange-500"
        />
      )}

      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <code className="font-mono text-[16px] leading-5 font-bold tracking-wider break-all">{entry.code}</code>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {entry.isNew && (
              <Badge tone="amber">
                <Sparkles />新
              </Badge>
            )}
            {expiringSoon && (
              <Badge tone="amber">
                <Clock />
                即将过期
              </Badge>
            )}
            {used && (
              <Badge tone="emerald">
                <Check />
                已复制
              </Badge>
            )}
            {entry.expiry.permanent && <Badge tone="violet">永久</Badge>}
          </div>

          <p className="mt-2 text-[12.5px] leading-relaxed text-foreground/80">
            {rewards === '' ? '奖励以游戏内为准' : rewards}
          </p>

          {!entry.expiry.permanent && (
            <p
              className={`mt-1 flex items-center gap-1.5 text-[11.5px] ${
                expiringSoon ? 'font-medium text-amber-600 dark:text-amber-300' : 'text-muted-foreground'
              }`}
            >
              <CalendarDays className="size-3.5 shrink-0" />
              <span>期限 {describeExpiry(entry.expiry)}</span>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onCopy(entry.code)}
          aria-label={`复制兑换码 ${entry.code}`}
          className={`flex h-11 w-[5.25rem] shrink-0 touch-manipulation items-center justify-center gap-1.5 rounded-xl border text-[13px] font-semibold transition focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95 ${buttonClass} ${
            copied ? 'copy-pop' : ''
          }`}
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
    </li>
  );
}
