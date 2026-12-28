// 微信扫码登录面板，账号列表（绑定新账号）和账号详情页
// （在其现有设备 ID 上重新登录）共用。进度通过 SSE 的 `qr` 流传递。

import { useMutation } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { QrState } from '@shared/schemas';

const QR_PENDING: ReadonlySet<QrState['status']> = new Set(['starting', 'qrcode', 'scanned']);

const QR_STATUS_TEXT: Record<QrState['status'], string> = {
  starting: '正在获取二维码…',
  qrcode: '请用微信扫一扫，并在手机上确认登录',
  scanned: '已扫码，请在手机上确认',
  success: '登录成功，账号已上线',
  error: '登录失败',
  cancelled: '已取消',
};

const QR_STATUS_VARIANT: Record<
  QrState['status'],
  'secondary' | 'default' | 'destructive' | 'outline' | 'success' | 'warning' | 'info' | 'violet'
> = {
  starting: 'warning',
  qrcode: 'info',
  scanned: 'violet',
  success: 'success',
  error: 'destructive',
  cancelled: 'outline',
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 一次扫码登录尝试，包含取消/关闭控件以及来自 SSE 的二维码状态。 */
export function QrPanel({
  qr,
  onClose,
  onQrChange,
}: {
  qr: QrState;
  onClose: () => void;
  /** 本地取消待处理的二维码时调用；其他情况下以 SSE 为准。 */
  onQrChange?: (qr: QrState) => void;
}) {
  const toast = useToast();
  const cancelQr = useMutation({
    mutationFn: (id: string) => api.game.cancelQr(id),
    onSuccess: () => onQrChange?.({ ...qr, status: 'cancelled' }),
    onError: (err) => toast.add({ title: '取消扫码失败', description: errorText(err), type: 'error' }),
  });
  const pending = QR_PENDING.has(qr.status);
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-primary/20 bg-gradient-to-br from-primary/[0.05] via-background to-sky-500/[0.04] p-4 shadow-xs sm:flex-row sm:items-center">
      {qr.dataUrl !== undefined && pending ? (
        <img src={qr.dataUrl} alt="微信登录二维码" className="size-44 shrink-0 rounded-md border bg-white p-1.5" />
      ) : qr.status === 'starting' ? (
        <Skeleton className="size-44 shrink-0" />
      ) : null}
      <div className="min-w-0 space-y-1.5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{qr.mode === 'relogin' ? '重新扫码登录' : '微信扫码登录'}</span>
          <Badge variant={QR_STATUS_VARIANT[qr.status]}>{qr.status}</Badge>
        </div>
        <p className="text-muted-foreground">
          {QR_STATUS_TEXT[qr.status]}
          {qr.appName !== undefined && ` · ${qr.appName}`}
        </p>
        {qr.error !== undefined && <p className="text-xs text-destructive">{qr.error}</p>}
        {qr.url !== undefined && pending && <p className="text-xs break-all text-muted-foreground">{qr.url}</p>}
        <div className="flex gap-2 pt-1">
          {pending ? (
            <Button variant="outline" size="sm" disabled={cancelQr.isPending} onClick={() => cancelQr.mutate(qr.id)}>
              {cancelQr.isPending ? '取消中…' : '取消'}
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={onClose}>
              关闭
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
