// The shop module: purchase-related daily entries (store free goods/packs, store fund, treasure
// free draw and turn table free spin). Claiming still goes through the same daily gate and sends
// only the requests the real client would send.

import { useState } from 'react';
import { Dices, Gem, PiggyBank, ShoppingCart, Store, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile, type IconTone } from '@/components/ui/icon-tile';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ClaimInput, DailyItem } from '@shared/schemas';
import { cn } from 'cn';
import { ClaimRow, Countdown } from './ClaimRow';
import { SHOP_DAILY_GROUPS, isShopDaily } from './dailySplit';
import { fmt } from './format';

type ShopTab = 'claimable' | 'blocked';

const isClaimable = (item: Pick<DailyItem, 'judgment'>): boolean => item.judgment.verdict === 'claimable';

const GROUP_VISUAL: Record<string, { icon: LucideIcon; tone: IconTone }> = {
  store: { icon: Store, tone: 'amber' },
  fund: { icon: PiggyBank, tone: 'emerald' },
  treasure: { icon: Gem, tone: 'sky' },
  wheel: { icon: Dices, tone: 'violet' },
};

/** How many shop daily entries can be claimed right now; used by the module nav badge. */
export function claimableShopCount(items: readonly DailyItem[]): number {
  return items.filter(isClaimable).length;
}

function ShopGroups({
  items,
  online,
  serverNow,
  pendingKey,
  claimError,
  onClaim,
}: {
  items: readonly DailyItem[];
  online: boolean;
  serverNow: number | undefined;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const groups = SHOP_DAILY_GROUPS
    .map(({ group, title }) => {
      const entries = items.filter((item) => item.group === group);
      return { group, title, count: entries.length, entries };
    })
    .filter((entry) => entry.count > 0);

  if (groups.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
        没有这一类的条目。
      </p>
    );
  }

  return (
    <div className={cn('grid grid-cols-1 gap-4', groups.length > 1 && 'md:grid-cols-2')}>
      {groups.map(({ group, title, count, entries }) => {
        const visual = GROUP_VISUAL[group] ?? { icon: Store, tone: 'primary' as const };
        return (
        <section key={group} className="min-w-0 space-y-2 rounded-xl border bg-muted/15 p-3">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <IconTile icon={visual.icon} tone={visual.tone} size="sm" />
            {title}
            <Badge variant="secondary" className="ml-auto tabular-nums">
              {count} 条
            </Badge>
          </h3>
          <ul className="space-y-1.5">
            {entries.map((item) => {
              const key = `daily:${item.key}`;
              const progress = item.progress === undefined
                ? ''
                : `${fmt(item.progress)}${item.max === undefined ? '' : `/${fmt(item.max)}`}`;
              const detail = [item.detail, progress].filter((part) => part !== '').join(' · ');
              const note = item.availableAt === undefined
                ? undefined
                : <Countdown availableAt={item.availableAt} serverNow={serverNow} />;
              return (
                <ClaimRow
                  key={key}
                  title={item.name}
                  detail={detail}
                  verdict={item.judgment.verdict}
                  reason={item.judgment.reason}
                  note={note}
                  ad={item.ad}
                  pending={pendingKey === key}
                  disabled={!online}
                  error={claimError?.key === key ? claimError.message : undefined}
                  onClaim={() => onClaim({ kind: 'daily', key: item.key })}
                />
              );
            })}
          </ul>
        </section>
        );
      })}
    </div>
  );
}

export function ShopModule({
  items,
  online,
  serverNow,
  pendingKey,
  claimError,
  onClaim,
}: {
  items: readonly DailyItem[];
  online: boolean;
  serverNow: number | undefined;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const [tab, setTab] = useState<ShopTab | undefined>(undefined);
  const shopItems = items.filter(isShopDaily);
  const claimable = shopItems.filter(isClaimable);
  const blocked = shopItems.filter((item) => !isClaimable(item));
  const activeTab: ShopTab = tab ?? (claimable.length > 0 ? 'claimable' : 'blocked');

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={ShoppingCart} tone="amber" />
          商店
        </CardTitle>
        <CardDescription>
          商城、商店基金、寻宝与转盘中的每日免费 / 广告购买条目。只领取真机客户端也会领取的，
          不可领取的写明原因；标「广告」的条目控制台直接发真机看完广告后的同一请求，结果以服务端为准。
        </CardDescription>
      </CardHeader>
      <CardContent>
        {shopItems.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-10 text-center text-xs text-muted-foreground">
            当前没有商店相关的条目。
          </p>
        ) : (
          <Tabs
            value={activeTab}
            onValueChange={(value) => setTab(value === 'blocked' ? 'blocked' : 'claimable')}
            className="gap-4"
          >
            <TabsList>
              <TabsTrigger value="claimable">
                可领取
                <Badge variant="secondary">{claimable.length}</Badge>
              </TabsTrigger>
              <TabsTrigger value="blocked">
                不可领取
                <Badge variant="secondary">{blocked.length}</Badge>
              </TabsTrigger>
            </TabsList>
            <TabsContent value="claimable">
              {claimable.length === 0 ? (
                <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                  当前没有可领取的商店条目。
                </p>
              ) : (
                <ShopGroups
                  items={claimable}
                  online={online}
                  serverNow={serverNow}
                  pendingKey={pendingKey}
                  claimError={claimError}
                  onClaim={onClaim}
                />
              )}
            </TabsContent>
            <TabsContent value="blocked">
              {blocked.length === 0 ? (
                <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                  没有不可领取的商店条目。
                </p>
              ) : (
                <ShopGroups
                  items={blocked}
                  online={online}
                  serverNow={serverNow}
                  pendingKey={pendingKey}
                  claimError={claimError}
                  onClaim={onClaim}
                />
              )}
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}
