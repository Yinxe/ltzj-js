import type { ReactNode } from 'react';

export type BadgeTone = 'amber' | 'emerald' | 'violet' | 'sky' | 'neutral';

const tones: Record<BadgeTone, string> = {
  amber: 'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300',
  emerald: 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300',
  violet: 'border-violet-500/25 bg-violet-500/12 text-violet-700 dark:bg-violet-400/10 dark:text-violet-300',
  sky: 'border-sky-500/25 bg-sky-500/12 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300',
  neutral: 'border-border bg-muted text-muted-foreground',
};

export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] leading-none font-medium whitespace-nowrap [&>svg]:size-3 ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
