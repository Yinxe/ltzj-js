// One 兑换码 on the page: the code, its badges, rewards and expiry, and the compact copy button
// on the right that is the main action on a phone.

import { CalendarDays, Check, Clock, Copy, Sparkles } from 'lucide-react';
import type { Cdkey } from '@ltzj/cdkey';
import { describeExpiry, describeRewards, isExpiringSoon } from '@/lib/cdkeys';
import { Badge } from './Badge';

export function CdkeyItem({
  entry,
  used,
  copied,
  now,
  onCopy,
}: {
  entry: Cdkey;
  used: boolean;
  /** True for the 1.5 s right after this code was copied here. */
  copied: boolean;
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
      className={`relative overflow-hidden rounded-2xl border p-4 transition-colors ${
        used
          ? 'border-emerald-500/25 bg-emerald-500/[0.035]'
          : 'border-border bg-card hover:border-primary/25'
      }`}
    >
      {entry.isNew && (
        <span
          aria-hidden
          className="absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-gradient-to-b from-amber-400 to-orange-500"
        />
      )}

      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <code className="font-mono text-[17px] leading-6 font-bold tracking-wider break-all">{entry.code}</code>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {entry.isNew && (
              <Badge tone="amber">
                <Sparkles />新
              </Badge>
            )}
            {expiringSoon && (
              <Badge tone="amber">
                <Clock />即将过期
              </Badge>
            )}
            {used && (
              <Badge tone="emerald">
                <Check />已复制
              </Badge>
            )}
            {entry.expiry.permanent && <Badge tone="violet">永久</Badge>}
          </div>

          <p className="mt-2.5 text-[13px] leading-relaxed text-foreground/80">
            {rewards === '' ? '奖励以游戏内为准' : rewards}
          </p>

          {!entry.expiry.permanent && (
            <p
              className={`mt-1.5 flex items-center gap-1.5 text-xs ${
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
          className={`flex h-11 w-[5.5rem] shrink-0 touch-manipulation items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95 ${buttonClass}`}
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
    </li>
  );
}
