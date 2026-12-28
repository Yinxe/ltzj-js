// A slot for a module whose backend/UI has not been wired yet. It gives the account detail shell
// a real destination for planned modules without pretending the feature works.

import type { LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function PlaceholderModule({ icon: Icon, title, description }: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>账号详情的一个可扩展模块</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/10 px-4 py-14 text-center">
          <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Icon className="size-5" />
          </div>
          <div className="max-w-md space-y-1">
            <p className="text-sm font-medium">{title}模块尚未接入</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
          </div>
          <Badge variant="secondary">已预留布局</Badge>
        </div>
      </CardContent>
    </Card>
  );
}
