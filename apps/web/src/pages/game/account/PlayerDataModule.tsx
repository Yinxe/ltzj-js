// 玩家数据模块：最近一次 `DownCmdIndex` 快照，分组展示，便于在桌面端和
// 移动端快速浏览货币、进度和每日上限。

import type { ReactNode } from 'react';
import { Backpack, ChartColumn, Clock, Coins, Crown, Flag, Gem, Package, Zap, type LucideIcon } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile, type IconTone } from '@/components/ui/icon-tile';
import type { PlayerSummary } from '@shared/schemas';
import { cn } from 'cn';
import { fmt, time } from './format';

const TONE_SURFACE: Record<IconTone, string> = {
  primary: 'bg-gradient-to-br from-primary/10 to-transparent',
  sky: 'bg-gradient-to-br from-sky-500/10 to-transparent',
  emerald: 'bg-gradient-to-br from-emerald-500/10 to-transparent',
  amber: 'bg-gradient-to-br from-amber-500/12 to-transparent',
  rose: 'bg-gradient-to-br from-rose-500/10 to-transparent',
  violet: 'bg-gradient-to-br from-violet-500/10 to-transparent',
  slate: 'bg-muted/20',
};

const TONE_BAR: Record<IconTone, string> = {
  primary: 'bg-gradient-to-r from-primary to-sky-500',
  sky: 'bg-gradient-to-r from-sky-500 to-cyan-400',
  emerald: 'bg-gradient-to-r from-emerald-500 to-teal-400',
  amber: 'bg-gradient-to-r from-amber-500 to-orange-400',
  rose: 'bg-gradient-to-r from-rose-500 to-pink-400',
  violet: 'bg-gradient-to-r from-violet-500 to-fuchsia-400',
  slate: 'bg-muted-foreground/60',
};

function Highlight({
  label,
  value,
  hint,
  icon,
  tone = 'primary',
}: {
  label: string;
  value: string;
  hint?: string;
  icon: LucideIcon;
  tone?: IconTone;
}) {
  return (
    <div className={cn('min-w-0 rounded-xl border p-3', TONE_SURFACE[tone])}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 truncate text-lg font-semibold tabular-nums" title={value}>
            {value}
          </p>
          {hint !== undefined && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
        </div>
        <IconTile icon={icon} tone={tone} size="sm" />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm tabular-nums break-words">{value}</dd>
    </div>
  );
}

function Quota({
  label,
  gained,
  limit,
  icon,
  tone = 'primary',
}: {
  label: string;
  gained: number;
  limit: number;
  icon: LucideIcon;
  tone?: IconTone;
}) {
  const percent = limit > 0 ? Math.min(100, Math.max(0, (gained / limit) * 100)) : 0;
  return (
    <div className="min-w-0 rounded-xl border bg-muted/15 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-sm">
          <IconTile icon={icon} tone={tone} size="sm" />
          {label}
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {fmt(gained)} / {fmt(limit)}
        </span>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', TONE_BAR[tone])} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function Group({
  title,
  icon,
  tone = 'primary',
  children,
}: {
  title: string;
  icon: LucideIcon;
  tone?: IconTone;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <IconTile icon={icon} tone={tone} size="sm" />
        {title}
      </h3>
      {children}
    </section>
  );
}

export function PlayerDataModule({ player, snapshotAt }: { player: PlayerSummary | null; snapshotAt?: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={ChartColumn} tone="emerald" />
          玩家数据
        </CardTitle>
        {snapshotAt !== undefined && <CardDescription>快照于 {time(snapshotAt)}</CardDescription>}
      </CardHeader>
      <CardContent>
        {player === null ? (
          <p className="rounded-lg border border-dashed px-3 py-10 text-center text-xs text-muted-foreground">
            还没有玩家数据：上线后会自动拉取，或点右上角「刷新数据」。
          </p>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Highlight label="战力" value={fmt(player.power)} icon={Zap} tone="amber" />
              <Highlight label="关卡进度" value={player.stage || '—'} icon={Flag} tone="sky" />
              <Highlight
                label="VIP"
                value={`VIP ${player.vipLevel}`}
                hint={`累充 ${fmt(player.vipRecharge)}`}
                icon={Crown}
                tone="violet"
              />
              <Highlight
                label="背包"
                value={`${player.packUsed}/${player.packCapacity}`}
                hint="已用 / 容量"
                icon={Backpack}
                tone="rose"
              />
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <Group title="货币与资源" icon={Coins} tone="amber">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border bg-muted/15 p-3 sm:grid-cols-3 xl:grid-cols-4">
                  <Stat label="金币" value={fmt(player.coin)} />
                  <Stat label="钻石" value={fmt(player.diamond)} />
                  <Stat label="体力" value={fmt(player.energy)} />
                  <Stat label="竞技币" value={fmt(player.pvpCoin)} />
                  <Stat label="点券" value={fmt(player.coupon)} />
                  <Stat label="皮肤碎片" value={fmt(player.skinFragment)} />
                  <Stat label="个人碎片" value={fmt(player.personalFragment)} />
                  <Stat label="终身卡" value={fmt(player.privilegeAllLife)} />
                </dl>
              </Group>

              <Group title="收集与进度" icon={Package} tone="sky">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border bg-muted/15 p-3 sm:grid-cols-3 xl:grid-cols-4">
                  <Stat label="驾驶员" value={String(player.pilots)} />
                  <Stat label="装备" value={String(player.equips)} />
                  <Stat label="道具" value={String(player.items)} />
                  <Stat label="好友" value={String(player.friends)} />
                  <Stat label="引导步骤" value={String(player.guideStep)} />
                  <Stat label="无尽本周最高分" value={fmt(player.endlessWeekScore)} />
                </dl>
              </Group>
            </div>

            <Group title="今日额度" icon={Clock} tone="violet">
              <div className="grid gap-3 sm:grid-cols-2">
                <Quota
                  label="助力金币今日"
                  gained={player.aidGold.gained}
                  limit={player.aidGold.limit}
                  icon={Coins}
                  tone="amber"
                />
                <Quota
                  label="无尽币今日"
                  gained={player.endlessCoin.gained}
                  limit={player.endlessCoin.limit}
                  icon={Gem}
                  tone="emerald"
                />
              </div>
            </Group>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
