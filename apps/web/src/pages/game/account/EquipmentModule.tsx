// 账号背包装备模块：装备强化 / 进阶 / 出售 / 单件与批量分解 / 合成，
// 以及道具转换（经验合并、残骸转换、构造交换）。
// 装备与道具使用游戏包中提取的图标（/equipment-icons/<icon>.webp），
// 列表按品质、进阶等级、等级、类别与 S 标识展示。

import { useMemo, useState, type ReactNode } from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Backpack,
  CircleAlert,
  Coins,
  Crosshair,
  Filter,
  Gem,
  Hammer,
  Layers,
  LoaderCircle,
  Plane,
  RefreshCw,
  Repeat,
  Rocket,
  Scissors,
  Shield,
  Sparkles,
  Star,
  Swords,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type {
  AccountEquipment,
  ConvertExchangeView,
  ConvertExpRecipeView,
  EquipmentActionInput,
  EquipSlotView,
  EquipSplitItemView,
  EquipView,
  MixRecipeView,
  SellableItemView,
} from '@shared/schemas';
import { cn } from 'cn';
import { fmt, time } from './format';

/** 共享查询 key：账号模块可以复用同一份缓存。 */
export const accountEquipmentKey = (accountId: number) => ['game', 'account', accountId, 'equipment'] as const;

type EquipTab = 'equips' | 'sell' | 'split' | 'mix' | 'convert';
type SellFilter = 'all' | 'equip' | 'exp' | 'gold';
type SplitQualityFilter = 'all' | 'purple' | 'blue1' | 'blue2' | 'blue3';
type SplitRarityFilter = 'all' | 's' | 'nonS';

type QualityStyle = {
  label: string;
  variant: 'secondary' | 'success' | 'info' | 'violet' | 'outline';
  frame?: 'white' | 'green' | 'blue' | 'purple';
};

const QUALITY_STYLE: Record<'white' | 'green' | 'blue' | 'purple' | 'unknown', QualityStyle> = {
  white: { label: '白', variant: 'secondary', frame: 'white' },
  green: { label: '绿', variant: 'success', frame: 'green' },
  blue: { label: '蓝', variant: 'info', frame: 'blue' },
  purple: { label: '紫', variant: 'violet', frame: 'purple' },
  unknown: { label: '未知', variant: 'outline' },
};

/**
 * 解析品质色阶：装备品质是 200 白 / 300 绿 / 400 蓝 / 500+ 紫，
 * 消耗品与宝箱的品质字段是 1 白 / 2 绿 / 3 蓝 / 4 紫。
 */
function qualityStyle(quality: number): QualityStyle {
  if (quality >= 500) return QUALITY_STYLE.purple;
  if (quality >= 400) return QUALITY_STYLE.blue;
  if (quality >= 300) return QUALITY_STYLE.green;
  if (quality >= 200) return QUALITY_STYLE.white;
  if (quality >= 4) return QUALITY_STYLE.purple;
  if (quality >= 3) return QUALITY_STYLE.blue;
  if (quality >= 2) return QUALITY_STYLE.green;
  if (quality >= 1) return QUALITY_STYLE.white;
  return QUALITY_STYLE.unknown;
}

function qualityLabel(quality: number): string {
  return qualityStyle(quality).label;
}

function qualityVariant(quality: number) {
  return qualityStyle(quality).variant;
}

/** 品阶的基础色阶 + 进阶等级（例如 `蓝 +2`）。 */
function qualityText(quality: number, step = quality >= 200 ? quality % 100 : 0): string {
  const base = qualityLabel(quality);
  return step > 0 ? `${base} +${step}` : base;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function actionKey(input: EquipmentActionInput | undefined): string | undefined {
  if (input === undefined) return undefined;
  if (input.kind === 'sell' || input.kind === 'batchSplit') return `${input.kind}:${input.itemIds.join(',')}`;
  if (input.kind === 'mix') return `mix:${input.mixType}`;
  if (input.kind === 'convertExp') return `convertExp:${input.recipeId}`;
  if (input.kind === 'convertExchange') return `convertExchange:${input.convertId}`;
  return `${input.kind}:${input.targetId}`;
}

function sellTotal(item: SellableItemView): number {
  return item.worthMoney * item.count;
}

function iconUrl(icon: string): string {
  return `/equipment-icons/${encodeURIComponent(icon)}.webp`;
}

function frameUrl(frame: NonNullable<QualityStyle['frame']>): string {
  return `/equipment-icons/frame-${frame}.webp`;
}

const SIZE_CLASS = {
  sm: 'size-10',
  md: 'size-12',
  lg: 'size-16',
  xl: 'size-20',
} as const;

/** 游戏包内品质边框 + 道具图标叠加，S 装备在左上角显示金色 S 角标。 */
function ItemIcon({
  icon,
  quality,
  rarity = false,
  mars = false,
  max = false,
  size = 'md',
  className,
}: {
  icon: string;
  quality: number;
  rarity?: boolean;
  mars?: boolean;
  max?: boolean;
  size?: keyof typeof SIZE_CLASS;
  className?: string;
}) {
  const style = qualityStyle(quality);
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn('relative shrink-0', SIZE_CLASS[size], className)}>
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-[18%] bg-muted/25">
        {icon !== '' && !failed ? (
          <img
            src={iconUrl(icon)}
            alt=""
            loading="lazy"
            className="size-full object-contain drop-shadow-[0_1px_1px_rgba(0,0,0,0.2)]"
            onError={() => setFailed(true)}
          />
        ) : (
          <Backpack className="size-1/2 text-muted-foreground/60" />
        )}
      </div>
      {style.frame !== undefined && (
        <img
          src={frameUrl(style.frame)}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full select-none object-contain"
        />
      )}
      {(mars || rarity) && (
        <span className="pointer-events-none absolute left-0 top-0 z-10 flex items-start gap-0.5">
          {mars && (
            <span className="flex h-4 items-center rounded-tl-[35%] rounded-br-md bg-gradient-to-br from-orange-500 to-red-600 px-1 text-[9px] font-black leading-none text-white shadow-sm ring-1 ring-red-900/50">
              战神
            </span>
          )}
          {rarity && (
            <span className="flex size-4 items-center justify-center rounded-tl-[35%] rounded-br-md bg-gradient-to-br from-amber-200 to-amber-500 text-[10px] font-black leading-none text-amber-950 shadow-sm ring-1 ring-amber-600/40">
              S
            </span>
          )}
        </span>
      )}
      {max && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center">
          <span className="rounded-[3px] bg-gradient-to-b from-amber-200 to-amber-400 px-1 text-[9px] font-black leading-[13px] tracking-wide text-amber-950 shadow-sm ring-1 ring-amber-600/50">
            MAX
          </span>
        </span>
      )}
    </div>
  );
}

function QualityBadge({ quality, step }: { quality: number; step?: number }) {
  const label = step === undefined ? qualityLabel(quality) : qualityText(quality, step);
  return (
    <Badge variant={qualityVariant(quality)}>
      <Star />
      {label}
    </Badge>
  );
}

function StarColumn({ stars }: { stars: number }) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-0.5 pt-0.5" role="img" aria-label={`${stars} 星`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          className={cn(
            'size-3 shrink-0',
            index < stars ? 'fill-amber-400 text-amber-500' : 'fill-muted text-muted-foreground/25',
          )}
        />
      ))}
    </div>
  );
}

function ItemChip({
  icon,
  quality = 0,
  rarity = false,
  mars = false,
  name,
  meta,
  count,
}: {
  icon: string;
  quality?: number;
  rarity?: boolean;
  mars?: boolean;
  name: string;
  meta?: string;
  count?: number;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border bg-background/75 py-1 pl-1 pr-2 text-xs shadow-xs">
      <ItemIcon icon={icon} quality={quality} rarity={rarity} mars={mars} size="sm" className="size-7" />
      <span className="min-w-0 break-words">
        <span className="font-medium">{name}</span>
        {meta !== undefined && meta !== '' && <span className="ml-1 text-[10px] text-muted-foreground">{meta}</span>}
        {count !== undefined && count > 1 && (
          <span className="ml-1 font-semibold tabular-nums text-foreground/80">×{fmt(count)}</span>
        )}
      </span>
    </span>
  );
}

const SLOT_ICON: Record<number, LucideIcon> = { 0: Plane, 1: Shield, 2: Crosshair, 3: Rocket };

function EquippedSlots({ slots }: { slots: EquipSlotView[] }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">当前穿戴</h3>
        <span className="text-xs text-muted-foreground">4 个装备槽位</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {slots.map((slot) => {
          const Icon = SLOT_ICON[slot.type] ?? Backpack;
          const equip = slot.equip;
          return (
            <div
              key={slot.type}
              className={cn(
                'relative flex min-w-0 items-center gap-2.5 rounded-xl border p-2.5 transition-colors',
                equip === null ? 'border-dashed bg-muted/10' : 'bg-card shadow-xs hover:border-primary/35',
              )}
            >
              {equip === null ? (
                <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-dashed bg-background/40 text-muted-foreground/50">
                  <Icon className="size-6" />
                </div>
              ) : (
                <ItemIcon
                  icon={equip.icon}
                  quality={equip.quality}
                  rarity={equip.rarity}
                  mars={equip.mars}
                  max={equip.maxQuality}
                  size="md"
                />
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  <Icon className="size-3" />
                  {slot.typeName}
                </div>
                {equip === null ? (
                  <div className="text-xs text-muted-foreground">未装备</div>
                ) : (
                  <>
                    <div className="truncate text-sm font-semibold">{equip.name}</div>
                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      <QualityBadge quality={equip.quality} step={equip.qualityStep} />
                      <Badge variant="outline" className="h-4 px-1 text-[10px]">
                        Lv.{equip.level + 1}/{equip.maxLevel + 1}
                      </Badge>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ResourceChip({
  icon,
  label,
  value,
  tone = 'text-muted-foreground',
}: {
  icon: typeof Coins;
  label: string;
  value: string;
  tone?: string;
}) {
  const Icon = icon;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/25 px-2.5 py-1 text-xs">
      <Icon className={cn('size-3.5', tone)} />
      {label} <span className="font-medium tabular-nums text-foreground/85">{value}</span>
    </span>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors',
        active
          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
          : 'border-border bg-background/60 text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

interface ConfirmRequest {
  title: string;
  description?: string;
  details?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}

function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | undefined; onClose: () => void }) {
  return (
    <DialogPrimitive.Root
      open={request !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
          <DialogPrimitive.Popup className="pointer-events-auto w-full max-w-md rounded-2xl border bg-background p-4 shadow-2xl outline-none transition-all duration-150 ease-out data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            {request !== undefined && (
              <>
                <div className="flex items-start gap-2.5">
                  <IconTile
                    icon={request.destructive === true ? Scissors : CircleAlert}
                    tone={request.destructive === true ? 'rose' : 'amber'}
                  />
                  <div className="min-w-0 flex-1">
                    <DialogPrimitive.Title className="text-base font-semibold">{request.title}</DialogPrimitive.Title>
                    {request.description !== undefined && (
                      <DialogPrimitive.Description className="mt-1 text-xs text-muted-foreground">
                        {request.description}
                      </DialogPrimitive.Description>
                    )}
                  </div>
                </div>
                {request.details}
                <div className="mt-4 flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={onClose}>
                    取消
                  </Button>
                  <Button
                    variant={request.destructive === true ? 'destructive' : 'default'}
                    size="sm"
                    onClick={() => {
                      const run = request.onConfirm;
                      onClose();
                      run();
                    }}
                  >
                    {request.confirmLabel}
                  </Button>
                </div>
              </>
            )}
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function SplitConfirmDetail({ equip, costMoney, costRmb }: { equip: EquipView; costMoney: number; costRmb: number }) {
  const split = equip.split;
  return (
    <div className="mt-3 space-y-2 rounded-xl border bg-muted/20 p-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <ItemIcon
          icon={equip.icon}
          quality={equip.quality}
          rarity={equip.rarity}
          mars={equip.mars}
          max={equip.maxQuality}
          size="sm"
        />
        <span className="font-medium">{equip.name}</span>
        <QualityBadge quality={equip.quality} step={equip.qualityStep} />
        <span className="tabular-nums text-muted-foreground">
          Lv.{equip.level + 1}/{equip.maxLevel + 1}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <span>分解消耗：</span>
        {costMoney > 0 && (
          <span className="inline-flex items-center gap-1 text-foreground/80">
            <Coins className="size-3 text-amber-500" /> {fmt(costMoney)} 金币
          </span>
        )}
        {costRmb > 0 && (
          <span className="inline-flex items-center gap-1 text-foreground/80">
            <Gem className="size-3 text-sky-500" /> {fmt(costRmb)} 钻石
          </span>
        )}
        {costMoney <= 0 && costRmb <= 0 && <span>无</span>}
      </div>
      {split !== undefined && split.items.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] text-muted-foreground">分解获得</div>
          <SplitItems items={split.items} />
        </div>
      )}
    </div>
  );
}

function BatchSplitConfirmDetail({
  equips,
  costMoney,
  costRmb,
}: {
  equips: EquipView[];
  costMoney: number;
  costRmb: number;
}) {
  return (
    <div className="mt-3 space-y-2 rounded-xl border bg-muted/20 p-2.5 text-xs">
      <div className="text-muted-foreground">将批量分解以下 {equips.length} 件装备，分解后无法恢复：</div>
      <ul className="max-h-44 space-y-1 overflow-y-auto pr-1">
        {equips.map((equip) => (
          <li key={equip.id} className="flex items-center gap-2">
            <ItemIcon
              icon={equip.icon}
              quality={equip.quality}
              rarity={equip.rarity}
              mars={equip.mars}
              max={equip.maxQuality}
              size="sm"
              className="size-8"
            />
            <span className="min-w-0 flex-1 break-words font-medium">{equip.name}</span>
            <QualityBadge quality={equip.quality} step={equip.qualityStep} />
            <span className="shrink-0 tabular-nums text-muted-foreground">
              Lv.{equip.level + 1}/{equip.maxLevel + 1}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <span>预计消耗：</span>
        {costMoney > 0 && (
          <span className="inline-flex items-center gap-1 text-foreground/80">
            <Coins className="size-3 text-amber-500" /> {fmt(costMoney)} 金币
          </span>
        )}
        {costRmb > 0 && (
          <span className="inline-flex items-center gap-1 text-foreground/80">
            <Gem className="size-3 text-sky-500" /> {fmt(costRmb)} 钻石
          </span>
        )}
        {costMoney <= 0 && costRmb <= 0 && <span>无</span>}
      </div>
    </div>
  );
}

function SplitItems({ items }: { items: EquipSplitItemView[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((item, index) => (
        <ItemChip
          key={`${item.type}:${item.itemId}:${item.quality}:${item.level}:${index}`}
          icon={item.icon}
          quality={item.quality}
          name={item.name}
          meta={`${qualityText(item.quality, item.qualityStep)} · Lv.${item.level + 1}`}
          count={item.count}
        />
      ))}
    </div>
  );
}

function EquipRow({
  equip,
  online,
  pendingKey,
  onAction,
  requestConfirm,
}: {
  equip: EquipView;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
  requestConfirm: (request: ConfirmRequest) => void;
}) {
  const autoKey = actionKey({ kind: 'autoUpgrade', targetId: equip.id });
  const upgradeKey = actionKey({ kind: 'upgrade', targetId: equip.id });
  const advanceKey = actionKey({ kind: 'advance', targetId: equip.id });
  const splitKey = actionKey({ kind: 'split', targetId: equip.id });
  const canAuto = equip.advance.available || equip.upgrade.available;
  const busy = pendingKey !== undefined;
  return (
    <li
      className={cn(
        'rounded-xl border bg-card p-3 text-xs shadow-xs transition-colors',
        equip.equipped ? 'border-primary/40' : 'border-border/80 hover:border-primary/30',
      )}
    >
      <div className="flex items-start gap-2.5">
        <StarColumn stars={equip.stars} />
        <ItemIcon
          icon={equip.icon}
          quality={equip.quality}
          rarity={equip.rarity}
          mars={equip.mars}
          max={equip.maxQuality}
          size="lg"
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-words text-sm font-semibold">{equip.name}</span>
            <QualityBadge quality={equip.quality} step={equip.qualityStep} />
            <Badge variant="outline">{equip.typeName}</Badge>
            {equip.equipped && <Badge variant="success">已装备</Badge>}
            {equip.levelMax && <Badge variant="info">等级已满</Badge>}
            {equip.maxQuality && <Badge variant="violet">满进阶</Badge>}
            <span className="ml-auto shrink-0 tabular-nums text-xs font-semibold text-foreground/85">
              Lv.{equip.level + 1}/{equip.maxLevel + 1}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span>
              {equip.mainStat.label}{' '}
              <span className="font-semibold tabular-nums text-foreground/90">{fmt(equip.mainStat.value)}</span>
            </span>
            <span>
              分数加成 <span className="font-semibold tabular-nums text-foreground/90">{equip.scoreBonus}%</span>
            </span>
            <span>
              特技 <span className="font-medium text-foreground/90">{equip.skillName || '—'}</span>
            </span>
            <span>
              进阶等级{' '}
              <span className="font-medium text-foreground/90">
                {equip.qualityStep > 0 ? `+${equip.qualityStep}` : '未进阶'}
              </span>
            </span>
            <span className="ml-auto text-[10px] text-muted-foreground/70">#{equip.id}</span>
          </div>

          <div className="space-y-0.5 text-[11px]">
            {equip.advance.available ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="success">可进阶</Badge>
                <span className="text-muted-foreground">→ {equip.advance.nextName ?? '下一品质'}</span>
                <span className="text-muted-foreground">消耗 {equip.advance.consumes.join(' · ')}</span>
                {equip.advance.costMoney > 0 && (
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <Coins className="size-3 text-amber-500" />
                    {fmt(equip.advance.costMoney)}
                  </span>
                )}
                {equip.advance.costRmb > 0 && (
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <Gem className="size-3 text-sky-500" />
                    {fmt(equip.advance.costRmb)}
                  </span>
                )}
              </div>
            ) : (
              equip.advance.reason !== undefined &&
              equip.advance.reason !== '已是最高品质' && (
                <div className="text-muted-foreground">进阶：{equip.advance.reason}</div>
              )
            )}
            {!equip.upgrade.available && equip.upgrade.reason !== undefined && equip.upgrade.reason !== '等级已满' && (
              <div className="text-amber-700 dark:text-amber-300">强化：{equip.upgrade.reason}</div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
            <Button
              size="sm"
              disabled={!online || busy || !canAuto}
              title={
                !online
                  ? '账号离线，先上线再操作'
                  : canAuto
                    ? '自动选择经验材料强化到满级，满级后自动进阶（不使用消耗大量装备的快速进阶）'
                    : (equip.advance.reason ?? equip.upgrade.reason ?? '当前不能强化')
              }
              onClick={() => onAction({ kind: 'autoUpgrade', targetId: equip.id })}
            >
              {pendingKey === autoKey ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
              {pendingKey === autoKey ? '强化中…' : '一键强化'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!online || busy || !equip.upgrade.available}
              title={equip.upgrade.available ? '只强化到当前品质满级' : equip.upgrade.reason}
              onClick={() => onAction({ kind: 'upgrade', targetId: equip.id })}
            >
              {pendingKey === upgradeKey ? <LoaderCircle className="animate-spin" /> : <Hammer />}
              仅强化
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!online || busy || !equip.advance.available}
              title={equip.advance.available ? '进阶一次' : equip.advance.reason}
              onClick={() => onAction({ kind: 'advance', targetId: equip.id })}
            >
              {pendingKey === advanceKey ? <LoaderCircle className="animate-spin" /> : <Layers />}
              进阶
            </Button>
            {equip.split !== undefined && (
              <Button
                variant="outline"
                size="sm"
                disabled={!online || busy || !equip.split.available}
                title={equip.split.available ? '分解这件装备' : equip.split.reason}
                onClick={() =>
                  requestConfirm({
                    title: '确认分解这件装备？',
                    description: '分解会消耗这件装备，操作后无法恢复。',
                    details: (
                      <SplitConfirmDetail
                        equip={equip}
                        costMoney={equip.split?.costMoney ?? 0}
                        costRmb={equip.split?.costRmb ?? 0}
                      />
                    ),
                    confirmLabel: '确认分解',
                    destructive: true,
                    onConfirm: () => onAction({ kind: 'split', targetId: equip.id }),
                  })
                }
              >
                {pendingKey === splitKey ? <LoaderCircle className="animate-spin" /> : <Scissors />}
                分解
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

function EquipPanel({
  data,
  online,
  pendingKey,
  onAction,
  requestConfirm,
}: {
  data: AccountEquipment;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
  requestConfirm: (request: ConfirmRequest) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<'all' | 0 | 1 | 2 | 3>('all');
  const visible = data.equips.filter((equip) => typeFilter === 'all' || equip.type === typeFilter);
  const materialTotal = data.materials.reduce((sum, item) => sum + item.count, 0);
  return (
    <div className="space-y-4">
      <EquippedSlots slots={data.slots} />
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="size-3.5 text-muted-foreground" />
        <FilterPill active={typeFilter === 'all'} onClick={() => setTypeFilter('all')}>
          全部装备 <span className="tabular-nums opacity-70">{data.equips.length}</span>
        </FilterPill>
        {[0, 1, 2, 3].map((type) => {
          const slot = data.slots.find((entry) => entry.type === type);
          const count = data.equips.filter((equip) => equip.type === type).length;
          return (
            <FilterPill key={type} active={typeFilter === type} onClick={() => setTypeFilter(type as 0 | 1 | 2 | 3)}>
              {slot?.typeName ?? `类型${type}`} <span className="tabular-nums opacity-70">{count}</span>
            </FilterPill>
          );
        })}
        <span className="ml-auto text-[11px] text-muted-foreground">按等级从高到低排序</span>
      </div>
      <p className="text-xs text-muted-foreground">
        可用强化材料 {fmt(materialTotal)} 件（{data.materials.length} 种）。 一键强化逐批发送普通强化请求（每批最多 5
        个材料），经验溢出最小自动选材；满级且进阶条件满足时继续自动进阶。
      </p>
      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
          这个类别下没有装备。
        </p>
      ) : (
        <ul className="max-h-[42rem] space-y-2.5 overflow-y-auto pr-1">
          {visible.map((equip) => (
            <EquipRow
              key={equip.id}
              equip={equip}
              online={online}
              pendingKey={pendingKey}
              onAction={onAction}
              requestConfirm={requestConfirm}
            />
          ))}
        </ul>
      )}
      <section className="space-y-2 rounded-xl border bg-muted/15 p-3">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <IconTile icon={Backpack} tone="emerald" size="sm" />
          强化材料（消耗品）
          <Badge variant="secondary" className="ml-auto tabular-nums">
            {data.materials.length} 种 · {fmt(materialTotal)} 件
          </Badge>
        </h3>
        {data.materials.length === 0 ? (
          <p className="text-xs text-muted-foreground">背包里没有可用于强化的消耗品。</p>
        ) : (
          <ul className="grid max-h-80 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {data.materials.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-2 rounded-xl border bg-background/65 px-2 py-1.5 text-xs shadow-xs"
              >
                <ItemIcon icon={item.icon} quality={item.quality} size="sm" className="size-10" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="break-words font-medium">{item.name}</span>
                    {item.quality > 0 && <QualityBadge quality={item.quality} step={item.qualityStep} />}
                    {item.quickSale && <Badge variant="secondary">快捷出售</Badge>}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    经验 +{fmt(item.worthExp)} · 售价 {fmt(item.worthMoney)}
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-sm font-semibold tabular-nums text-primary">
                  ×{fmt(item.count)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const SELL_FILTERS: Array<{ id: SellFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'equip', label: '装备' },
  { id: 'exp', label: '经验材料' },
  { id: 'gold', label: '金币材料' },
];

function sellCategoryLabel(category: SellableItemView['category']): string {
  if (category === 'equip') return '装备';
  if (category === 'exp') return '经验材料';
  return '金币材料';
}

function SellPanel({
  data,
  online,
  pendingKey,
  onAction,
  requestConfirm,
}: {
  data: AccountEquipment;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
  requestConfirm: (request: ConfirmRequest) => void;
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [filter, setFilter] = useState<SellFilter>('all');
  const visible = data.sellables.filter((item) => filter === 'all' || item.category === filter);
  const selectedItems = data.sellables.filter((item) => selected.has(item.id) && item.sellable);
  const total = selectedItems.reduce((sum, item) => sum + sellTotal(item), 0);
  const toggle = (id: number) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const selectVisible = () => {
    setSelected((current) => {
      const next = new Set(current);
      for (const item of visible) if (item.sellable) next.add(item.id);
      return next;
    });
  };
  const pending = pendingKey?.startsWith('sell:') === true;
  const ids = selectedItems.map((item) => item.id);
  const counts: Record<SellFilter, number> = {
    all: data.sellables.filter((item) => item.sellable).length,
    equip: data.sellables.filter((item) => item.sellable && item.category === 'equip').length,
    exp: data.sellables.filter((item) => item.sellable && item.category === 'exp').length,
    gold: data.sellables.filter((item) => item.sellable && item.category === 'gold').length,
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="size-3.5 text-muted-foreground" />
        {SELL_FILTERS.map((entry) => (
          <FilterPill key={entry.id} active={filter === entry.id} onClick={() => setFilter(entry.id)}>
            {entry.label} <span className="tabular-nums opacity-70">{counts[entry.id]}</span>
          </FilterPill>
        ))}
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant="ghost" size="xs" disabled={!online || pendingKey !== undefined} onClick={selectVisible}>
            全选当前
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={!online || pendingKey !== undefined || selected.size === 0}
            onClick={() => setSelected(new Set())}
          >
            清空
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2 text-xs">
        <span className="text-muted-foreground">
          已选 {selectedItems.length} 件，预计获得 <span className="font-semibold text-foreground">{fmt(total)}</span>{' '}
          金币。已装备的装备不能出售。
        </span>
        <Button
          size="sm"
          disabled={!online || pendingKey !== undefined || ids.length === 0}
          title={!online ? '账号离线，先上线再出售' : ids.length === 0 ? '先选择要出售的物品' : undefined}
          onClick={() =>
            requestConfirm({
              title: `确认出售选中的 ${selectedItems.length} 件物品？`,
              description: `出售后无法恢复，预计获得 ${fmt(total)} 金币。`,
              details: (
                <div className="mt-3 space-y-1.5 rounded-xl border bg-muted/20 p-2.5 text-xs">
                  {selectedItems.slice(0, 8).map((item) => (
                    <div key={`${item.kind}:${item.id}`} className="flex items-center gap-2">
                      <ItemIcon
                        icon={item.icon}
                        quality={item.quality}
                        rarity={item.rarity}
                        mars={item.mars}
                        size="sm"
                        className="size-8"
                      />
                      <span className="min-w-0 flex-1 break-words font-medium">
                        {item.name}
                        {item.count > 1 ? ` ×${fmt(item.count)}` : ''}
                      </span>
                      <span className="shrink-0 tabular-nums text-amber-600 dark:text-amber-400">
                        +{fmt(sellTotal(item))}
                      </span>
                    </div>
                  ))}
                  {selectedItems.length > 8 && (
                    <div className="text-muted-foreground">…以及另外 {selectedItems.length - 8} 件物品</div>
                  )}
                </div>
              ),
              confirmLabel: '确认出售',
              destructive: true,
              onConfirm: () => onAction({ kind: 'sell', itemIds: ids }),
            })
          }
        >
          {pending ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
          {pending ? '出售中…' : `出售选中（${selectedItems.length}）`}
        </Button>
      </div>
      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
          没有符合筛选条件的物品。
        </p>
      ) : (
        <ul className="max-h-[36rem] space-y-1.5 overflow-y-auto pr-1">
          {visible.map((item) => {
            const isSelected = selected.has(item.id);
            return (
              <li
                key={`${item.kind}:${item.id}`}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-xs transition-colors',
                  item.sellable
                    ? isSelected
                      ? 'border-primary/60 bg-primary/[0.06]'
                      : 'bg-background/65 hover:border-primary/35'
                    : 'bg-muted/20 opacity-70',
                )}
              >
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={isSelected}
                  disabled={!item.sellable || !online || pendingKey !== undefined}
                  onChange={() => toggle(item.id)}
                  aria-label={`选择 ${item.name}`}
                />
                <ItemIcon
                  icon={item.icon}
                  quality={item.quality}
                  rarity={item.rarity}
                  mars={item.mars}
                  size="md"
                  className="size-11"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="break-words font-medium">{item.name}</span>
                    <Badge variant="outline">{sellCategoryLabel(item.category)}</Badge>
                    {item.quality > 0 && <QualityBadge quality={item.quality} step={item.qualityStep} />}
                    {item.kind !== 'equip' && <Badge variant="secondary">{item.typeName}</Badge>}
                    {item.equipped && <Badge variant="success">已装备</Badge>}
                  </div>
                  <div className="text-muted-foreground">
                    {item.kind === 'equip' ? (
                      <>
                        Lv.{item.level + 1} · 售价 {fmt(item.worthMoney)}
                      </>
                    ) : (
                      <>
                        ×{fmt(item.count)}
                        {item.worthExp > 1 ? ` · 经验 +${fmt(item.worthExp)}` : ''} · 每件售价 {fmt(item.worthMoney)}
                        {item.count > 1 ? ` · 合计 ${fmt(sellTotal(item))}` : ''}
                      </>
                    )}
                    {!item.sellable && item.reason !== undefined ? ` · ${item.reason}` : ''}
                  </div>
                </div>
                <span className="shrink-0 text-right text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  +{fmt(sellTotal(item))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const SPLIT_QUALITY_FILTERS: Array<{ id: SplitQualityFilter; label: string }> = [
  { id: 'all', label: '全部品阶' },
  { id: 'purple', label: '紫装' },
  { id: 'blue1', label: '蓝 +1' },
  { id: 'blue2', label: '蓝 +2' },
  { id: 'blue3', label: '蓝 +3' },
];

function matchSplitQuality(filter: SplitQualityFilter, quality: number): boolean {
  if (filter === 'all') return true;
  if (filter === 'purple') return quality >= 500;
  if (filter === 'blue1') return quality === 401;
  if (filter === 'blue2') return quality === 402;
  if (filter === 'blue3') return quality === 403;
  return true;
}

function SplitPanel({
  data,
  online,
  pendingKey,
  onAction,
  requestConfirm,
}: {
  data: AccountEquipment;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
  requestConfirm: (request: ConfirmRequest) => void;
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [qualityFilter, setQualityFilter] = useState<SplitQualityFilter>('all');
  const [rarityFilter, setRarityFilter] = useState<SplitRarityFilter>('all');
  const equips = data.equips.filter((equip) => equip.split !== undefined);
  const visible = equips.filter(
    (equip) =>
      matchSplitQuality(qualityFilter, equip.quality) &&
      (rarityFilter === 'all' || (rarityFilter === 's' ? equip.rarity : !equip.rarity)),
  );
  const selectedEquips = equips.filter((equip) => selected.has(equip.id));
  const quality = selectedEquips[0]?.quality;
  const batchMax = data.splitBatch.find((row) => row.quality === quality)?.maxSelectCount ?? 0;
  const toggle = (equip: EquipView) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(equip.id)) next.delete(equip.id);
      else next.add(equip.id);
      return next;
    });
  };
  const clearBatch = () => setSelected(new Set());
  const ids = selectedEquips.map((equip) => equip.id);
  const pendingBatch = pendingKey?.startsWith('batchSplit:') === true;
  const selectedCost = selectedEquips.reduce((sum, equip) => sum + (equip.split?.costMoney ?? 0), 0);
  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-xl border bg-muted/15 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="size-3.5 text-muted-foreground" />
          {SPLIT_QUALITY_FILTERS.map((entry) => (
            <FilterPill key={entry.id} active={qualityFilter === entry.id} onClick={() => setQualityFilter(entry.id)}>
              {entry.label}
            </FilterPill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-muted-foreground">稀有度：</span>
          <FilterPill active={rarityFilter === 'all'} onClick={() => setRarityFilter('all')}>
            全部
          </FilterPill>
          <FilterPill active={rarityFilter === 's'} onClick={() => setRarityFilter('s')}>
            S 装备
          </FilterPill>
          <FilterPill active={rarityFilter === 'nonS'} onClick={() => setRarityFilter('nonS')}>
            非 S 装备
          </FilterPill>
          <span className="ml-auto text-[11px] text-muted-foreground">
            批量分解上限：
            {data.splitBatch
              .map(
                (row) =>
                  `${qualityText(row.quality, 0)}${row.quality % 100 > 0 ? `+${row.quality % 100}` : ''} ${row.maxSelectCount} 件`,
              )
              .join('、') || '无'}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2 text-xs">
        <span className="text-muted-foreground">
          可分解 {visible.length}/{equips.length} 件；批量分解只能选择同一品质。
          {selectedEquips.length > 0 && (
            <>
              {' '}
              已选 {selectedEquips.length} 件，预计消耗{' '}
              <span className="font-semibold text-foreground">{fmt(selectedCost)}</span> 金币。
            </>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="xs"
            disabled={!online || pendingKey !== undefined || selected.size === 0}
            onClick={clearBatch}
          >
            清空
          </Button>
          <Button
            size="sm"
            disabled={!online || pendingKey !== undefined || ids.length === 0}
            title={ids.length === 0 ? '先选择要批量分解的装备' : undefined}
            onClick={() => {
              const costRmb = selectedEquips.reduce((sum, equip) => sum + (equip.split?.costRmb ?? 0), 0);
              requestConfirm({
                title: `确认批量分解选中的 ${selectedEquips.length} 件装备？`,
                description: '批量分解会消耗这些装备，操作后无法恢复。',
                details: <BatchSplitConfirmDetail equips={selectedEquips} costMoney={selectedCost} costRmb={costRmb} />,
                confirmLabel: `确认批量分解（${selectedEquips.length}）`,
                destructive: true,
                onConfirm: () => onAction({ kind: 'batchSplit', itemIds: ids }),
              });
            }}
          >
            {pendingBatch ? <LoaderCircle className="animate-spin" /> : <Scissors />}
            {pendingBatch ? '分解中…' : `批量分解（${ids.length}）`}
          </Button>
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
          没有符合筛选条件的可分解装备。
        </p>
      ) : (
        <ul className="max-h-[38rem] space-y-1.5 overflow-y-auto pr-1">
          {visible.map((equip) => {
            const split = equip.split;
            if (split === undefined) return null;
            const selectable =
              split.available &&
              split.canBatch &&
              (selected.size === 0 || selected.has(equip.id) || quality === equip.quality) &&
              (selected.has(equip.id) || selected.size < batchMax);
            const pending = pendingKey === actionKey({ kind: 'split', targetId: equip.id });
            return (
              <li
                key={equip.id}
                className={cn(
                  'rounded-xl border bg-card p-2.5 text-xs shadow-xs transition-colors',
                  selected.has(equip.id)
                    ? 'border-primary/50 bg-primary/[0.04]'
                    : 'border-border/80 hover:border-primary/30',
                )}
              >
                <div className="flex flex-wrap items-start gap-2.5">
                  <input
                    type="checkbox"
                    className="mt-4 size-4 shrink-0 accent-primary"
                    checked={selected.has(equip.id)}
                    disabled={!selectable || !online || pendingKey !== undefined}
                    onChange={() => toggle(equip)}
                    aria-label={`选择 ${equip.name}`}
                  />
                  <ItemIcon
                    icon={equip.icon}
                    quality={equip.quality}
                    rarity={equip.rarity}
                    mars={equip.mars}
                    max={equip.maxQuality}
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-words text-sm font-medium">{equip.name}</span>
                      <QualityBadge quality={equip.quality} step={equip.qualityStep} />
                      <Badge variant="outline">{equip.typeName}</Badge>
                      {equip.equipped && <Badge variant="success">已装备</Badge>}
                      {equip.levelMax && <Badge variant="info">等级已满</Badge>}
                      {equip.maxQuality && <Badge variant="violet">满进阶</Badge>}
                      {split.canBatch && <Badge variant="secondary">可批量</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="tabular-nums">
                        Lv.{equip.level + 1}/{equip.maxLevel + 1}
                      </span>
                      {split.costMoney > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Coins className="size-3 text-amber-500" /> {fmt(split.costMoney)}
                        </span>
                      )}
                      {split.costRmb > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Gem className="size-3 text-sky-500" /> {fmt(split.costRmb)}
                        </span>
                      )}
                      {!split.available && split.reason !== undefined && (
                        <span className="text-amber-700 dark:text-amber-300">{split.reason}</span>
                      )}
                    </div>
                    <SplitItems items={split.items} />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!online || pendingKey !== undefined || !split.available}
                    title={split.available ? '分解这件装备' : split.reason}
                    onClick={() =>
                      requestConfirm({
                        title: '确认分解这件装备？',
                        description: '分解会消耗这件装备，操作后无法恢复。',
                        details: (
                          <SplitConfirmDetail equip={equip} costMoney={split.costMoney} costRmb={split.costRmb} />
                        ),
                        confirmLabel: '确认分解',
                        destructive: true,
                        onConfirm: () => onAction({ kind: 'split', targetId: equip.id }),
                      })
                    }
                  >
                    {pending ? <LoaderCircle className="animate-spin" /> : <Scissors />}
                    分解
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function MixPanel({
  data,
  online,
  pendingKey,
  onAction,
}: {
  data: AccountEquipment;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        装备合成（UpCmdMix）：每次消耗 5 件同一品质的装备（不含已装备装备），自动选择等级最低的 5 件。
        合成结果由服务端结算。
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        {data.mix.map((recipe) => (
          <MixCard
            key={recipe.mixType}
            recipe={recipe}
            equips={data.equips}
            online={online}
            pendingKey={pendingKey}
            onAction={onAction}
          />
        ))}
      </div>
    </div>
  );
}

function MixCard({
  recipe,
  equips,
  online,
  pendingKey,
  onAction,
}: {
  recipe: MixRecipeView;
  equips: EquipView[];
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
}) {
  const key = actionKey({ kind: 'mix', mixType: recipe.mixType });
  const pending = pendingKey === key;
  const autoEquips = recipe.autoIds
    .map((id) => equips.find((equip) => equip.id === id))
    .filter((equip): equip is EquipView => equip !== undefined);
  return (
    <section className="flex min-w-0 flex-col gap-2.5 rounded-xl border bg-card p-3 shadow-xs">
      <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
        <IconTile icon={Sparkles} tone="violet" size="sm" />
        合成配方 #{recipe.mixType}
        <Badge variant={recipe.available ? 'success' : 'secondary'} className="ml-auto">
          可用 {recipe.eligible} 件
        </Badge>
      </h3>
      <div className="flex items-center gap-2.5 rounded-xl border bg-background/60 p-2">
        <ItemIcon icon={recipe.resultIcon} quality={recipe.resultQuality} size="md" />
        <div className="min-w-0">
          <div className="text-[10px] text-muted-foreground">合成结果</div>
          <div className="break-words text-sm font-medium">{recipe.resultName || recipe.resultText}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        消耗 {recipe.costItemCount} 件装备
        {recipe.costMoney > 0 && (
          <span className="inline-flex items-center gap-1">
            · <Coins className="size-3 text-amber-500" /> {fmt(recipe.costMoney)}
          </span>
        )}
        {recipe.costRmb > 0 && (
          <span className="inline-flex items-center gap-1">
            · <Gem className="size-3 text-sky-500" /> {fmt(recipe.costRmb)}
          </span>
        )}
      </div>
      <div className="space-y-1">
        <div className="text-[11px] text-muted-foreground">自动选择</div>
        {autoEquips.length === 0 ? (
          <span className="text-xs text-muted-foreground">{recipe.autoText || '—'}</span>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            {autoEquips.map((equip) => (
              <ItemChip
                key={equip.id}
                icon={equip.icon}
                quality={equip.quality}
                rarity={equip.rarity}
                mars={equip.mars}
                name={equip.name}
                meta={`Lv.${equip.level + 1}`}
              />
            ))}
          </div>
        )}
      </div>
      {!recipe.available && recipe.reason !== undefined && (
        <p className="text-xs text-amber-700 dark:text-amber-300">{recipe.reason}</p>
      )}
      <Button
        size="sm"
        className="mt-auto"
        disabled={!online || pendingKey !== undefined || !recipe.available}
        title={!online ? '账号离线，先上线再操作' : recipe.reason}
        onClick={() => onAction({ kind: 'mix', mixType: recipe.mixType })}
      >
        {pending ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
        {pending ? '合成中…' : '自动合成一次'}
      </Button>
    </section>
  );
}

function ConvertExpRow({
  recipe,
  online,
  pendingKey,
  onAction,
}: {
  recipe: ConvertExpRecipeView;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
}) {
  const key = actionKey({ kind: 'convertExp', recipeId: recipe.id });
  const pending = pendingKey === key;
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border bg-background/65 px-2.5 py-2 text-xs shadow-xs">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <ItemChip icon={recipe.costIcon} quality={recipe.costQuality} name={recipe.costText} />
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
        <ItemChip icon={recipe.resultIcon} quality={recipe.resultQuality} name={recipe.resultText} />
        <Badge variant="outline">库存 {fmt(recipe.stock)}</Badge>
        <Badge variant={recipe.conversions > 0 ? 'info' : 'secondary'}>可转 {fmt(recipe.conversions)} 次</Badge>
        <span className="text-[11px] text-muted-foreground">
          单次最多 {fmt(recipe.maxPerRequest)} 次
          {!recipe.available && recipe.reason !== undefined ? ` · ${recipe.reason}` : ''}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={!online || pendingKey !== undefined || !recipe.available}
        title={!online ? '账号离线，先上线再操作' : recipe.reason}
        onClick={() => onAction({ kind: 'convertExp', recipeId: recipe.id })}
      >
        {pending ? <LoaderCircle className="animate-spin" /> : <Repeat />}
        {pending ? '转换中…' : '全部转换'}
      </Button>
    </li>
  );
}

function ConvertExchangeRow({
  row,
  online,
  pendingKey,
  onAction,
}: {
  row: ConvertExchangeView;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
}) {
  const key = actionKey({ kind: 'convertExchange', convertId: row.id });
  const pending = pendingKey === key;
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border bg-background/65 px-2.5 py-2 text-xs shadow-xs">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <ItemChip icon={row.conditionIcon} quality={row.conditionQuality} name={row.conditionText} />
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
        <ItemChip icon={row.rewardIcon} quality={row.rewardQuality} name={row.rewardText} />
        <Badge variant="outline">库存 {fmt(row.stock)}</Badge>
        <Badge variant={row.maxCount > 0 ? 'info' : 'secondary'}>可换 {fmt(row.maxCount)} 次</Badge>
        {!row.available && row.reason !== undefined && (
          <span className="text-[11px] text-muted-foreground">{row.reason}</span>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={!online || pendingKey !== undefined || !row.available}
        title={!online ? '账号离线，先上线再操作' : row.reason}
        onClick={() => onAction({ kind: 'convertExchange', convertId: row.id })}
      >
        {pending ? <LoaderCircle className="animate-spin" /> : <Repeat />}
        {pending ? '兑换中…' : '全部兑换'}
      </Button>
    </li>
  );
}

function ConvertPanel({
  data,
  online,
  pendingKey,
  onAction,
}: {
  data: AccountEquipment;
  online: boolean;
  pendingKey: string | undefined;
  onAction: (input: EquipmentActionInput) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        道具转换 / 经验合并（UpCmdItemConvert）：消耗指定消耗品或材料，由服务端按配方发放结果；每次请求受
        itemConvertLimit / itemConvertDelLimit 限制，全部转换会自动分批发送。
      </p>
      <section className="space-y-2 rounded-xl border bg-muted/15 p-3">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <IconTile icon={Repeat} tone="sky" size="sm" />
          经验合并
        </h3>
        {data.convertExp.exp.length === 0 ? (
          <p className="text-xs text-muted-foreground">没有配置经验合并配方。</p>
        ) : (
          <ul className="space-y-1.5">
            {data.convertExp.exp.map((recipe) => (
              <ConvertExpRow
                key={recipe.id}
                recipe={recipe}
                online={online}
                pendingKey={pendingKey}
                onAction={onAction}
              />
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2 rounded-xl border bg-muted/15 p-3">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <IconTile icon={Hammer} tone="amber" size="sm" />
          残骸转换
        </h3>
        {data.convertExp.wreckage.length === 0 ? (
          <p className="text-xs text-muted-foreground">没有配置残骸转换配方。</p>
        ) : (
          <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            {data.convertExp.wreckage.map((recipe) => (
              <ConvertExpRow
                key={recipe.id}
                recipe={recipe}
                online={online}
                pendingKey={pendingKey}
                onAction={onAction}
              />
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2 rounded-xl border bg-muted/15 p-3">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <IconTile icon={Sparkles} tone="violet" size="sm" />
          构造交换
        </h3>
        {data.convertExchange.length === 0 ? (
          <p className="text-xs text-muted-foreground">没有配置构造交换配方。</p>
        ) : (
          <ul className="space-y-1.5">
            {data.convertExchange.map((row) => (
              <ConvertExchangeRow key={row.id} row={row} online={online} pendingKey={pendingKey} onAction={onAction} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function EquipmentModule({ accountId, online }: { accountId: number; online: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<EquipTab>('equips');
  const [confirm, setConfirm] = useState<ConfirmRequest | undefined>(undefined);
  const requestConfirm = (request: ConfirmRequest) => setConfirm(request);

  const query = useQuery({
    queryKey: accountEquipmentKey(accountId),
    queryFn: () => api.game.accountEquipment(accountId),
    retry: false,
    refetchInterval: 60_000,
  });

  const refresh = useMutation({
    mutationFn: () => api.game.refreshAccount(accountId),
    onSuccess: () => {
      setActionError(undefined);
      void queryClient.invalidateQueries({ queryKey: ['game', 'account', accountId], exact: true });
      void queryClient.invalidateQueries({ queryKey: accountEquipmentKey(accountId) });
      toast.add({ title: '数据已刷新', description: '已重新拉取玩家索引与主界面批量数据', type: 'success' });
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '刷新失败', description: message, type: 'error' });
    },
  });

  const action = useMutation({
    mutationFn: (input: EquipmentActionInput) => api.game.equipmentAction(accountId, input),
    onMutate: () => setActionError(undefined),
    onSuccess: (outcome, input) => {
      queryClient.setQueryData(accountEquipmentKey(accountId), outcome.equipment);
      if (outcome.ok || (outcome.steps ?? 0) > 0) {
        void queryClient.invalidateQueries({ queryKey: ['game', 'account', accountId], exact: true });
      }
      if (!outcome.ok) {
        const message = outcome.message ?? '操作被服务端拒绝';
        setActionError(message);
        toast.add({ title: '操作失败', description: message, type: 'error' });
        return;
      }
      toast.add({
        title: '操作成功',
        description: outcome.message,
        type: 'success',
      });
      void input;
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '操作失败', description: message, type: 'error' });
    },
  });

  const data = query.data;
  const pendingKey = action.isPending ? actionKey(action.variables) : undefined;
  const refreshing = query.isFetching || refresh.isPending;
  const onAction = (input: EquipmentActionInput) => action.mutate(input);

  const materialExp = useMemo(
    () => (data === undefined ? 0 : data.materials.reduce((sum, item) => sum + item.worthExp * item.count, 0)),
    [data],
  );
  const splitCount = data === undefined ? 0 : data.equips.filter((equip) => equip.split !== undefined).length;
  const materialCount = data === undefined ? 0 : data.materials.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="space-y-4">
      {query.isPending ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <IconTile icon={Backpack} tone="emerald" />
              背包装备
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {Array.from({ length: 3 }, (_, row) => (
              <Skeleton key={row} className="h-24 w-full" />
            ))}
          </CardContent>
        </Card>
      ) : query.isError ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Backpack} tone="emerald" />
              背包装备
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>装备数据加载失败</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>{errorText(query.error)}</span>
                <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                  <RefreshCw /> 重试
                </Button>
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : data !== undefined ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Backpack} tone="emerald" />
              背包装备
            </CardTitle>
            <CardDescription>
              {data.snapshotAt === undefined ? '按当前快照展示' : `快照于 ${time(data.snapshotAt)}`}
              ；强化、进阶、出售、分解、合成与道具转换都按客户端规则校验后发送对应请求。
            </CardDescription>
            <CardAction>
              <Button variant="outline" size="sm" disabled={!online || refreshing} onClick={() => refresh.mutate()}>
                <RefreshCw className={refreshing ? 'animate-spin' : undefined} />
                {refreshing ? '刷新中…' : '刷新数据'}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4">
            {actionError !== undefined && (
              <p
                className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
                role="alert"
              >
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span className="break-words">{actionError}</span>
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <ResourceChip icon={Coins} label="金币" value={fmt(data.coins)} tone="text-amber-500" />
              <ResourceChip icon={Gem} label="钻石" value={fmt(data.diamonds)} tone="text-sky-500" />
              <ResourceChip
                icon={Backpack}
                label="背包"
                value={`${fmt(data.pack.used)}/${fmt(data.pack.capacity)}`}
                tone={data.pack.full ? 'text-destructive' : 'text-emerald-500'}
              />
              <Badge variant={data.materials.length > 0 ? 'success' : 'secondary'}>
                <Hammer />
                强化材料 {fmt(materialCount)} 件 · {fmt(materialExp)} 经验
              </Badge>
              {data.pack.full && (
                <Badge variant="warning">
                  <CircleAlert />
                  背包已满
                </Badge>
              )}
              {!online && <span className="text-xs text-muted-foreground">账号离线：可以查看，上线后才能操作。</span>}
            </div>
            <Tabs
              value={tab}
              onValueChange={(value) =>
                setTab(
                  value === 'sell' || value === 'split' || value === 'mix' || value === 'convert' ? value : 'equips',
                )
              }
              className="gap-4"
            >
              <TabsList>
                <TabsTrigger value="equips">
                  装备
                  <Badge variant="secondary">{data.equips.length}</Badge>
                </TabsTrigger>
                <TabsTrigger value="sell">
                  出售
                  <Badge variant="secondary">{data.sellables.filter((item) => item.sellable).length}</Badge>
                </TabsTrigger>
                <TabsTrigger value="split">
                  分解
                  <Badge variant="secondary">{splitCount}</Badge>
                </TabsTrigger>
                <TabsTrigger value="mix">
                  合成
                  <Badge variant="secondary">{data.mix.filter((recipe) => recipe.available).length}</Badge>
                </TabsTrigger>
                <TabsTrigger value="convert">
                  道具转换
                  <Badge variant="secondary">
                    {data.convertExp.exp.filter((r) => r.available).length +
                      data.convertExp.wreckage.filter((r) => r.available).length +
                      data.convertExchange.filter((r) => r.available).length}
                  </Badge>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="equips">
                <EquipPanel
                  data={data}
                  online={online}
                  pendingKey={pendingKey}
                  onAction={onAction}
                  requestConfirm={requestConfirm}
                />
              </TabsContent>
              <TabsContent value="sell">
                <SellPanel
                  data={data}
                  online={online}
                  pendingKey={pendingKey}
                  onAction={onAction}
                  requestConfirm={requestConfirm}
                />
              </TabsContent>
              <TabsContent value="split">
                <SplitPanel
                  data={data}
                  online={online}
                  pendingKey={pendingKey}
                  onAction={onAction}
                  requestConfirm={requestConfirm}
                />
              </TabsContent>
              <TabsContent value="mix">
                <MixPanel data={data} online={online} pendingKey={pendingKey} onAction={onAction} />
              </TabsContent>
              <TabsContent value="convert">
                <ConvertPanel data={data} online={online} pendingKey={pendingKey} onAction={onAction} />
              </TabsContent>
            </Tabs>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Swords className="size-3.5" />
              操作结果由服务端确认；每次操作成功后会重新拉取 UpCmdIndex 同步背包与资源。
            </p>
          </CardContent>
        </Card>
      ) : null}
      <ConfirmDialog request={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}
