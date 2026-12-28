// For an address the router does not know.

import { ArrowLeft, Compass } from 'lucide-react';
import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import { cn } from 'cn';

export function NotFound() {
  return (
    <div className="flex flex-col items-center gap-4 py-24 text-center">
      <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500/15 to-violet-500/15 text-primary ring-1 ring-primary/15">
        <Compass className="size-7" />
      </span>
      <p className="bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-6xl font-semibold text-transparent dark:from-sky-400 dark:to-indigo-400">
        404
      </p>
      <p className="text-sm text-muted-foreground">这个页面不存在。</p>
      <Link to="/" className={cn(buttonVariants({ variant: 'outline' }))}>
        <ArrowLeft /> 回到概览
      </Link>
    </div>
  );
}
