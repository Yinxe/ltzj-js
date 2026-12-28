// Toast notifications for account operations: success / error feedback that does not push the
// page layout around. Built on Base UI's toast primitive.

import { Toast as ToastPrimitive } from '@base-ui/react/toast';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from 'cn';

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager();
  return (
    <>
      {toasts.map((toast) => {
        const Icon = toast.type === 'success' ? CircleCheck : toast.type === 'error' ? CircleAlert : Info;
        return (
          <ToastPrimitive.Root
            key={toast.id}
            toast={toast}
            className={cn(
              'pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border bg-gradient-to-r to-popover p-3 text-popover-foreground shadow-lg transition-all duration-200 ease-out data-[ending-style]:translate-y-2 data-[ending-style]:opacity-0 data-[limited]:opacity-0 data-[starting-style]:translate-y-2 data-[starting-style]:opacity-0 motion-reduce:transition-none',
              toast.type === 'success'
                ? 'border-emerald-500/30 from-emerald-500/[0.08]'
                : toast.type === 'error'
                  ? 'border-destructive/35 from-destructive/[0.08]'
                  : 'border-sky-500/25 from-sky-500/[0.07]',
            )}
          >
            <span
              className={cn(
                'mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full',
                toast.type === 'success'
                  ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                  : toast.type === 'error'
                    ? 'bg-destructive/12 text-destructive'
                    : 'bg-sky-500/12 text-sky-600 dark:text-sky-300',
              )}
            >
              <Icon className="size-4" />
            </span>
            <ToastPrimitive.Content className="min-w-0 flex-1">
              <ToastPrimitive.Title className="text-sm font-medium" />
              <ToastPrimitive.Description className="mt-0.5 text-xs break-words text-muted-foreground" />
            </ToastPrimitive.Content>
            <ToastPrimitive.Close
              className="-mr-1 -mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="关闭提示"
            >
              <X className="size-4" />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        );
      })}
    </>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <ToastPrimitive.Provider timeout={4500} limit={4}>
      {children}
      <ToastPrimitive.Portal>
        <ToastPrimitive.Viewport className="pointer-events-none fixed inset-x-4 bottom-4 z-[80] flex flex-col gap-2 outline-none sm:inset-x-auto sm:right-4 sm:w-96">
          <ToastList />
        </ToastPrimitive.Viewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  );
}

export const useToast = ToastPrimitive.useToastManager;
