// 快速领取偏好设置弹窗：消耗资源的行为按账号单独开关。
// 开关打开表示快速领取时耗尽该项今日可用次数；关闭则跳过，免费奖励不受影响。

import { useEffect, useState } from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { CircleAlert, LoaderCircle, RotateCcw, Settings2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconTile } from '@/components/ui/icon-tile';
import { Switch } from '@/components/ui/switch';
import type { QuickClaimPreferences } from '@shared/schemas';

const FIELDS: ReadonlyArray<{
  key: keyof QuickClaimPreferences;
  title: string;
  hint: keyof PreferencesHints;
}> = [
  { key: 'energyBuy', title: '购买体力（消耗钻石）', hint: 'energyBuy' },
  { key: 'guildSweep', title: '战队 BOSS 扫荡（消耗扫荡卡）', hint: 'guildSweep' },
  { key: 'guildCoinContribute', title: '战队金币捐献', hint: 'guildCoin' },
  { key: 'guildDiamondContribute', title: '战队钻石捐献', hint: 'guildDiamond' },
];

const ALL_OFF: QuickClaimPreferences = {
  energyBuy: false,
  guildSweep: false,
  guildCoinContribute: false,
  guildDiamondContribute: false,
};

export interface PreferencesHints {
  energyBuy: string;
  guildSweep: string;
  guildCoin: string;
  guildDiamond: string;
}

export function QuickClaimPrefsDialog({
  open,
  onOpenChange,
  value,
  hints,
  saving,
  error,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: QuickClaimPreferences;
  hints: PreferencesHints;
  saving: boolean;
  error?: string;
  onSave: (prefs: QuickClaimPreferences) => void;
}) {
  const [draft, setDraft] = useState<QuickClaimPreferences>(value);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const update = (key: keyof QuickClaimPreferences, checked: boolean): void => {
    setDraft((current) => ({ ...current, [key]: checked }));
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
        <DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
          <DialogPrimitive.Popup className="pointer-events-auto flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl outline-none transition-all duration-150 ease-out data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            <div className="flex items-start gap-2.5 border-b bg-gradient-to-r from-primary/10 to-transparent p-3.5">
              <IconTile icon={Settings2} tone="primary" size="sm" />
              <div className="min-w-0 flex-1">
                <DialogPrimitive.Title className="text-base font-semibold">快速领取偏好</DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-0.5 text-xs text-muted-foreground">
                  按账号保存。打开开关表示快速领取时会耗尽该项今日可用次数；关闭则跳过，其余免费奖励照常领取。
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="关闭快速领取偏好"
              >
                <X className="size-4" />
              </DialogPrimitive.Close>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
              {FIELDS.map((field) => (
                <div key={field.key} className="flex items-center gap-3 rounded-lg border bg-muted/15 px-2.5 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{field.title}</span>
                    <span className="mt-0.5 block text-[11px] break-words text-muted-foreground">
                      {hints[field.hint]}
                    </span>
                  </span>
                  <Switch
                    checked={draft[field.key]}
                    onCheckedChange={(checked) => update(field.key, checked)}
                    disabled={saving}
                    aria-label={field.title}
                  />
                </div>
              ))}
              {error !== undefined && (
                <p
                  className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
                  role="alert"
                >
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                  <span className="break-words">{error}</span>
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t p-3.5">
              <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(ALL_OFF)}>
                <RotateCcw /> 全部关闭
              </Button>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => onOpenChange(false)}>
                  取消
                </Button>
                <Button type="button" size="sm" disabled={saving} onClick={() => onSave(draft)}>
                  {saving && <LoaderCircle className="animate-spin" />}
                  {saving ? '保存中…' : '保存'}
                </Button>
              </div>
            </div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
