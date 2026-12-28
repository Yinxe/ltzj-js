// The 在线 / 离线 pill shared by the account list, account detail header and account info card.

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
