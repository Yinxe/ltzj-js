// 为后端/UI 尚未接入的模块提供的占位槽位。它让账号详情外壳
// 为规划中的模块提供真实的目的地，同时不假装该功能已可用。

import type { LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';

export function PlaceholderModule({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={Icon} tone="slate" />
          {title}
        </CardTitle>
        <CardDescription>账号详情的一个可扩展模块</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/10 px-4 py-14 text-center">
          <IconTile icon={Icon} tone="slate" size="lg" />
          <div className="max-w-md space-y-1">
            <p className="text-sm font-medium">{title}模块尚未接入</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
          </div>
          <Badge variant="outline">待接入</Badge>
        </div>
      </CardContent>
    </Card>
  );
}
