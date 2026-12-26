// For an address the router does not know.

import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import { cn } from 'cn';

export function NotFound() {
  return (
    <div className="flex flex-col items-center gap-4 py-24 text-center">
      <p className="text-6xl font-semibold text-muted-foreground">404</p>
      <p className="text-sm text-muted-foreground">这个页面不存在。</p>
      <Link to="/" className={cn(buttonVariants({ variant: 'outline' }))}>
        <ArrowLeft /> 回到概览
      </Link>
    </div>
  );
}
