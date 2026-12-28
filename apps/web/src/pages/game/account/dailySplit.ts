// 哪些每日免费条目属于商店/购买模块而非奖励模块（含每日体力购买与广告领取）。

import type { DailyGroup, DailyItem } from '@shared/schemas';

/** 领取动作为商店/购买/活动购买类的每日分组。 */
export const SHOP_DAILY_GROUPS = [
  { group: 'store', title: '商城' },
  { group: 'fund', title: '商店基金' },
  { group: 'treasure', title: '寻宝' },
  { group: 'wheel', title: '转盘' },
  { group: 'energy', title: '体力' },
] as const satisfies readonly { group: DailyGroup; title: string }[];

const SHOP_GROUPS = new Set<DailyGroup>(SHOP_DAILY_GROUPS.map((entry) => entry.group));

export function isShopDaily(item: Pick<DailyItem, 'group'>): boolean {
  return SHOP_GROUPS.has(item.group);
}
