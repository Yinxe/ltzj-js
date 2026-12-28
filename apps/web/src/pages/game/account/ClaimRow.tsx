// Shared claim-row primitives for the rewards and shop modules.

import type { ReactNode } from 'react';
import { Clapperboard, Clock, Gift, LoaderCircle, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ClaimVerdict } from '@shared/schemas';
import { cn } from 'cn';
import { duration } from './format';

/** What the claim gate says, in a word; the item's `reason` has the details. */
export const VERDICT_LABEL: Record<ClaimVerdict, string> = {
  claimable: '可领取',
  locked: '功能未解锁',
  notStarted: '活动未开始',
  ended: '已结束',
  cooldown: '冷却中',
  incomplete: '进度未完成',
  notPurchased: '未购买',
  claimed: '已领取',
  unsupported: '不在这里领取',
  limit: '已达上限',
  unknown: '无法确认',
};

/** The badge tone of each verdict, shared by the row and the pass cells. */
export const VERDICT_VARIANT: Record<
  ClaimVerdict,
  'success' | 'secondary' | 'destructive' | 'warning' | 'info' | 'violet' | 'outline'
> = {
  claimable: 'success',
  locked: 'secondary',
  notStarted: 'info',
  ended: 'secondary',
  cooldown: 'warning',
  incomplete: 'warning',
  notPurchased: 'violet',
  claimed: 'secondary',
  unsupported: 'outline',
  limit: 'warning',
  unknown: 'outline',
};

export function ClaimRow({
  title,
  detail,
  verdict,
  reason,
  note,
  ad,
  pending,
  disabled,
  error,
  onClaim,
}: {
  title: string;
  detail?: string;
  verdict: ClaimVerdict;
  reason?: string;
  /** A line under the reason: a countdown to when the item is free again. */
  note?: ReactNode;
  /** The client's button is an ad button: mark it 「广告」. */
  ad?: boolean;
  pending: boolean;
  disabled: boolean;
  error?: string;
  onClaim: () => void;
}) {
  const claimable = verdict === 'claimable';
  return (
    <li
      className={cn(
        'flex items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors',
        claimable
          ? 'border-emerald-500/25 bg-emerald-500/[0.04] hover:border-emerald-500/40'
          : 'border-border/80 bg-background/55 hover:border-border',
      )}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5 text-sm break-words">
          <span className="font-medium">{title}</span>
          {ad && (
            <Badge variant="warning">
              <Clapperboard />
              广告
            </Badge>
          )}
          {claimable ? (
            <Badge variant="success">
              <Sparkles />
              {VERDICT_LABEL[verdict]}
            </Badge>
          ) : (
            <Badge variant={VERDICT_VARIANT[verdict]}>{VERDICT_LABEL[verdict]}</Badge>
          )}
        </div>
        {detail !== undefined && detail !== '' && (
          <div className="text-xs break-words text-muted-foreground">{detail}</div>
        )}
        {note}
        {!claimable && reason !== undefined && (
          <div className="text-xs break-words text-muted-foreground">{reason}，不发起领取</div>
        )}
        {error !== undefined && (
          <div className="text-xs text-destructive" role="alert">
            {error}
          </div>
        )}
      </div>
      {claimable && (
        <Button size="sm" className="shrink-0 shadow-sm" disabled={disabled || pending} onClick={onClaim}>
          {pending ? <LoaderCircle className="animate-spin" /> : <Gift />}
          {pending ? '领取中…' : '领取'}
        </Button>
      )}
    </li>
  );
}

/**
 * `availableAt` against the ticking server clock: how long until the item is free again, in a
 * tabular line so that the digits do not jump.
 */
export function Countdown({ availableAt, serverNow }: { availableAt: number; serverNow: number | undefined }) {
  const left = serverNow === undefined ? undefined : availableAt - serverNow;
  if (left === undefined) return null;
  return (
    <div className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
      <Clock className="size-3 text-amber-500" />
      {left > 0 ? `${duration(left)}后可领` : '冷却已结束'}
    </div>
  );
}
