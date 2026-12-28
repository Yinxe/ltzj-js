// The player data module: the last `DownCmdIndex` snapshot, grouped so that currencies, progress
// and daily caps can be scanned quickly on both desktop and mobile.

import type { ReactNode } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { PlayerSummary } from '@shared/schemas';
import { cn } from 'cn';
import { fmt, time } from './format';

function Highlight({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className={cn('min-w-0 rounded-xl border p-3', accent ? 'bg-primary/5' : 'bg-muted/20')}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold tabular-nums" title={value}>{value}</p>
      {hint !== undefined && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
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

function Quota({ label, gained, limit }: { label: string; gained: number; limit: number }) {
  const percent = limit > 0 ? Math.min(100, Math.max(0, (gained / limit) * 100)) : 0;
  return (
    <div className="min-w-0 rounded-xl border bg-muted/15 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm">{label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {fmt(gained)} / {fmt(limit)}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary/70" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}

export function PlayerDataModule({ player, snapshotAt }: { player: PlayerSummary | null; snapshotAt?: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>玩家数据</CardTitle>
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
              <Highlight label="战力" value={fmt(player.power)} accent />
              <Highlight label="关卡进度" value={player.stage || '—'} />
              <Highlight label="VIP" value={`VIP ${player.vipLevel}`} hint={`累充 ${fmt(player.vipRecharge)}`} />
              <Highlight label="背包" value={`${player.packUsed}/${player.packCapacity}`} hint="已用 / 容量" />
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <Group title="货币与资源">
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

              <Group title="收集与进度">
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

            <Group title="今日额度">
              <div className="grid gap-3 sm:grid-cols-2">
                <Quota label="助力金币今日" gained={player.aidGold.gained} limit={player.aidGold.limit} />
                <Quota label="无尽币今日" gained={player.endlessCoin.gained} limit={player.endlessCoin.limit} />
              </div>
            </Group>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
