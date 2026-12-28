// Which daily free entries belong to the shop/purchase module instead of the rewards module.

import type { DailyGroup, DailyItem } from '@shared/schemas';

/** The daily groups whose claim is a shop/buy/activity-purchase action. */
export const SHOP_DAILY_GROUPS = [
  { group: 'store', title: '商城' },
  { group: 'fund', title: '商店基金' },
  { group: 'treasure', title: '寻宝' },
  { group: 'wheel', title: '转盘' },
] as const satisfies readonly { group: DailyGroup; title: string }[];

const SHOP_GROUPS = new Set<DailyGroup>(SHOP_DAILY_GROUPS.map((entry) => entry.group));

export function isShopDaily(item: Pick<DailyItem, 'group'>): boolean {
  return SHOP_GROUPS.has(item.group);
}
