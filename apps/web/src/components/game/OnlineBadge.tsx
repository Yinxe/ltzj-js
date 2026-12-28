// 账号列表、账号详情页头和账号信息卡片共用的 在线 / 离线 标签。

import { Badge } from '@/components/ui/badge';
import { cn } from 'cn';

export function OnlineBadge({ online, pulse = true }: { online: boolean; pulse?: boolean }) {
  return online ? (
    <Badge variant="success">
      <span className={cn('size-1.5 rounded-full bg-emerald-500', pulse && 'animate-pulse')} />
      在线
    </Badge>
  ) : (
    <Badge variant="secondary">
      <span className="size-1.5 rounded-full bg-muted-foreground/50" />
      离线
    </Badge>
  );
}
