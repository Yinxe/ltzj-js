// A small tinted square behind an icon: the colored accent used on card headers, navigation
// entries and stat cards.

import type { LucideIcon } from 'lucide-react';
import { cn } from 'cn';

export type IconTone = 'primary' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'slate';

const TONES: Record<IconTone, string> = {
  primary: 'bg-primary/12 text-primary ring-primary/20 dark:bg-primary/18',
  sky: 'bg-sky-500/12 text-sky-600 ring-sky-500/25 dark:bg-sky-400/12 dark:text-sky-300',
  emerald: 'bg-emerald-500/12 text-emerald-600 ring-emerald-500/25 dark:bg-emerald-400/12 dark:text-emerald-300',
  amber: 'bg-amber-500/14 text-amber-600 ring-amber-500/25 dark:bg-amber-400/12 dark:text-amber-300',
  rose: 'bg-rose-500/12 text-rose-600 ring-rose-500/25 dark:bg-rose-400/12 dark:text-rose-300',
  violet: 'bg-violet-500/12 text-violet-600 ring-violet-500/25 dark:bg-violet-400/12 dark:text-violet-300',
  slate: 'bg-muted text-muted-foreground ring-border',
};

const SIZES = {
  sm: { box: 'size-7 rounded-md', icon: 'size-3.5' },
  md: { box: 'size-8 rounded-lg', icon: 'size-4' },
  lg: { box: 'size-10 rounded-xl', icon: 'size-5' },
} as const;

export function IconTile({
  icon: Icon,
  tone = 'primary',
  size = 'md',
  className,
}: {
  icon: LucideIcon;
  tone?: IconTone;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center ring-1 ring-inset',
        TONES[tone],
        SIZES[size].box,
        className,
      )}
    >
      <Icon className={SIZES[size].icon} />
    </span>
  );
}
