// Shared claim-row primitives for the rewards and shop modules.

import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ClaimVerdict } from '@shared/schemas';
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
  unknown: '无法确认',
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
    <li className="flex items-start gap-2 rounded-md border bg-background/75 px-2.5 py-2">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5 text-sm break-words">
          <span>{title}</span>
          {ad && <Badge variant="outline">广告</Badge>}
          {!claimable && <Badge variant="secondary">{VERDICT_LABEL[verdict]}</Badge>}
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
        <Button variant="outline" size="sm" className="shrink-0" disabled={disabled || pending} onClick={onClaim}>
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
  return (
    <div className="text-xs tabular-nums text-muted-foreground">
      {left === undefined ? '' : left > 0 ? `${duration(left)}后可领` : '冷却已结束'}
    </div>
  );
}
