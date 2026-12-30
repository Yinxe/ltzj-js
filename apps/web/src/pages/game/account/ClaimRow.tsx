// 奖励和商店模块共用的领取 / 购买行基础组件。

import type { ReactNode } from 'react';
import { Clapperboard, Clock, Gift, LoaderCircle, ShoppingCart, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ClaimVerdict } from '@shared/schemas';
import { cn } from 'cn';
import { duration } from './format';

/** 领取校验结果的简述；详情见条目的 `reason`。 */
export const VERDICT_LABEL: Record<ClaimVerdict, string> = {
  claimable: '可领取',
  locked: '功能未解锁',
  notStarted: '活动未开始',
  ended: '已结束',
  cooldown: '冷却中',
  incomplete: '进度未完成',
  insufficient: '资源不足',
  notPurchased: '未购买',
  claimed: '已领取',
  unsupported: '不在这里领取',
  limit: '已达上限',
  unknown: '无法确认',
};

/** 每种结果对应的徽章色调，行和通行证单元格共用。 */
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
  insufficient: 'warning',
  notPurchased: 'violet',
  claimed: 'secondary',
  unsupported: 'outline',
  limit: 'warning',
  unknown: 'outline',
};

/** 免费 / 广告条目叫「领取」，需要花费货币的商店条目叫「购买」。 */
export function verdictLabel(verdict: ClaimVerdict, verb: '领取' | '购买' = '领取'): string {
  if (verb === '购买') {
    if (verdict === 'claimable') return '可购买';
    if (verdict === 'claimed') return '已购买';
  }
  return VERDICT_LABEL[verdict];
}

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
  verb = '领取',
  onClaim,
}: {
  title: string;
  detail?: string;
  verdict: ClaimVerdict;
  reason?: string;
  /** 原因下方的一行：距离物品再次可领取的倒计时。 */
  note?: ReactNode;
  /** 客户端按钮是广告按钮：标记为「广告」。 */
  ad?: boolean;
  pending: boolean;
  disabled: boolean;
  error?: string;
  /** 免费 / 广告条目叫「领取」，需要花费货币的商店条目叫「购买」。 */
  verb?: '领取' | '购买';
  onClaim: () => void;
}) {
  const claimable = verdict === 'claimable';
  const label = (value: ClaimVerdict): string => verdictLabel(value, verb);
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
              {label(verdict)}
            </Badge>
          ) : (
            <Badge variant={VERDICT_VARIANT[verdict]}>{label(verdict)}</Badge>
          )}
        </div>
        {detail !== undefined && detail !== '' && (
          <div className="text-xs break-words text-muted-foreground">{detail}</div>
        )}
        {note}
        {!claimable && reason !== undefined && (
          <div className="text-xs break-words text-muted-foreground">
            {reason}，不发起{verb}
          </div>
        )}
        {error !== undefined && (
          <div className="text-xs text-destructive" role="alert">
            {error}
          </div>
        )}
      </div>
      {claimable && (
        <Button size="sm" className="shrink-0 shadow-sm" disabled={disabled || pending} onClick={onClaim}>
          {pending ? <LoaderCircle className="animate-spin" /> : verb === '购买' ? <ShoppingCart /> : <Gift />}
          {pending ? `${verb}中…` : verb}
        </Button>
      )}
    </li>
  );
}

/**
 * 将 `availableAt` 与走动的服务器时钟比较：距离物品再次可领取还有多久，
 * 使用等宽数字排版，避免数字跳动。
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
