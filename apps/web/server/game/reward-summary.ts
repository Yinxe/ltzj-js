// 领取回显的物品解析：优先解析游戏应答 head.gain，其次从当前视图的奖励文本
// 或配置表读取固定奖励。只用于向用户展示获得的物品，不改变领取校验。

import { GAME_TABLES, type ItemRef } from '@ltzj/features';
import type { AccountRewards, ClaimInput, ClaimSummary, RewardSummaryItem } from '../../shared/schemas.ts';

const isClaimable = (item: { judgment: { verdict: string } }): boolean => item.judgment.verdict === 'claimable';

/** 当前 itemNames 表的名称 → 图标映射；热更替换表后缓存随之失效。 */
const iconCache = new WeakMap<object, Map<string, string>>();

function iconMap(): Map<string, string> {
  const table = GAME_TABLES.itemNames;
  const cached = iconCache.get(table);
  if (cached !== undefined) return cached;
  const map = new Map<string, string>();
  for (const rows of Object.values(table)) {
    for (const row of rows) {
      const name = row[4];
      const icon = row[6];
      if (typeof name === 'string' && name !== '' && typeof icon === 'string' && icon !== '' && !map.has(name)) {
        map.set(name, icon);
      }
    }
  }
  iconCache.set(table, map);
  return map;
}

function iconForName(name: string): string | undefined {
  return iconMap().get(name);
}

function itemMeta(type: number, id: number, star: number, level: number): { name: string; icon?: string } | undefined {
  const rows = GAME_TABLES.itemNames[String(type)] ?? [];
  let sameStar: { name: string; icon?: string } | undefined;
  let anyStar: { name: string; icon?: string } | undefined;
  for (const row of rows) {
    if (row[0] !== id) continue;
    const meta = { name: row[4], ...(row[6] !== '' ? { icon: row[6] } : {}) };
    if (row[1] === star && row[2] <= level && level <= row[3]) return meta;
    if (row[1] === star) sameStar ??= meta;
    anyStar ??= meta;
  }
  const found = sameStar ?? anyStar;
  if (found !== undefined) return found;
  const typeName = GAME_TABLES.itemTypes[String(type)] ?? '道具';
  return { name: `${typeName}#${id}` };
}

/** 合并同名同图标的物品，保留首次出现的顺序。 */
export function mergeRewardItems(items: readonly RewardSummaryItem[]): RewardSummaryItem[] {
  const out: RewardSummaryItem[] = [];
  const byKey = new Map<string, RewardSummaryItem>();
  for (const item of items) {
    if (item.count <= 0 || item.name === '') continue;
    const key = `${item.name}|${item.icon ?? ''}`;
    const existing = byKey.get(key);
    if (existing !== undefined) {
      existing.count += item.count;
      continue;
    }
    const copy = { ...item };
    byKey.set(key, copy);
    out.push(copy);
  }
  return out;
}

/** 合并多个条目的领取回显（物品相加，文字说明去重）。 */
export function mergeClaimSummaries(summaries: readonly (ClaimSummary | undefined)[]): ClaimSummary | undefined {
  const items = mergeRewardItems(summaries.flatMap((summary) => summary?.items ?? []));
  const notes = [...new Set(summaries.flatMap((summary) => (summary?.note ? [summary.note] : [])))];
  if (items.length === 0 && notes.length === 0) return undefined;
  return { items, ...(notes.length > 0 ? { note: notes.slice(0, 3).join('；') } : {}) };
}

/** 配置中的 ItemRef 列表 → 展示物品。 */
export function summaryFromRefs(refs: readonly ItemRef[], multiplier = 1): ClaimSummary {
  const items: RewardSummaryItem[] = [];
  for (const [type, id, num, level, star] of refs) {
    const meta = itemMeta(type, id, star, level);
    if (meta === undefined) continue;
    const count = num * multiplier;
    if (count <= 0) continue;
    items.push({ name: meta.name, count, ...(meta.icon === undefined ? {} : { icon: meta.icon }) });
  }
  return { items: mergeRewardItems(items) };
}

/** 从奖励文本（`钻石×30 · 强化魔方×2`）解析物品。 */
export function parseRewardText(text: string): RewardSummaryItem[] {
  const items: RewardSummaryItem[] = [];
  for (const raw of text.split(/[·、,，;；\n]+/)) {
    const token = raw.trim();
    const match = /^(.+?)\s*×\s*([\d,]+)$/.exec(token);
    if (match === null) continue;
    const name = match[1]!.trim();
    const count = Number.parseInt(match[2]!.replace(/,/g, ''), 10);
    if (name === '' || !Number.isFinite(count) || count <= 0) continue;
    const icon = iconForName(name);
    items.push({ name, count, ...(icon === undefined ? {} : { icon }) });
  }
  return mergeRewardItems(items);
}

export function summaryFromTexts(texts: readonly string[], note?: string): ClaimSummary {
  const items = mergeRewardItems(texts.flatMap((text) => parseRewardText(text)));
  const extra = note !== undefined && note !== '' && items.length === 0 ? note : undefined;
  return { items, ...(extra === undefined ? {} : { note: extra }) };
}

/** 已具名奖励（例如兑换码目录里的 `{ name, amount }`）→ 展示物品。 */
export function summaryFromNamedItems(items: readonly { name: string; amount: number }[]): ClaimSummary {
  const out: RewardSummaryItem[] = [];
  for (const item of items) {
    if (item.name === '' || item.amount <= 0) continue;
    const icon = iconForName(item.name);
    out.push({ name: item.name, count: item.amount, ...(icon === undefined ? {} : { icon }) });
  }
  return { items: mergeRewardItems(out) };
}

/** `head.gain` 与系统邮件奖励字符串开头的资源简写（`GOODS_STR_TYPE_MAP`）。 */
const GAIN_RESOURCES: Readonly<Record<string, string>> = {
  M1: '金币',
  M2: '钻石',
  ENERGY: '体力',
  FP: '好友体力',
  PVP: '挑战币',
  SKINCOIN: '皮肤点券',
  COUPON: '优惠券',
  EQUIPFRAGMENT: '皮肤碎片',
  PERSONALFRAGMENT: '个人碎片',
  STARCOIN: '星币',
  GUILDCOIN: '战队币',
  SGENERGY: '星门充能',
  GUILDEXP: '战队经验值',
  PACK: '背包容量',
  PRIVILEGE4: '一年畅玩卡',
  PRIVILEGE5: '永久畅玩卡',
  PRIVILEGE6: '月卡',
  PRIVILEGE8: '周卡',
  MULTITOWERBOXNORMAL: '裂隙普通宝箱',
  MULTITOWERBOXGOLD: '裂隙黄金宝箱',
};

function parseGainToken(token: string): RewardSummaryItem | undefined {
  const parts = token.trim().split('x');
  if (parts.length < 2) return undefined;
  const key = (parts[0] ?? '').trim();
  const resourceName = GAIN_RESOURCES[key];
  if (resourceName !== undefined) {
    const count = Number.parseInt(parts[1] ?? '', 10);
    if (!Number.isFinite(count) || count <= 0) return undefined;
    const icon = iconForName(resourceName);
    return { name: resourceName, count, ...(icon === undefined ? {} : { icon }) };
  }
  // 非资源物品：`index x sortID x itemID x star x level x num ...`
  if (parts.length < 6) return undefined;
  const numbers = parts.slice(1).map((part) => Number.parseInt(part, 10));
  if (numbers.slice(0, 5).some((value) => !Number.isFinite(value))) return undefined;
  const [type, id, star, level] = numbers as [number, number, number, number];
  const num = type <= 3 ? 1 : (numbers[5] ?? 1);
  const meta = itemMeta(type, id, star, level);
  if (meta === undefined || num <= 0) return undefined;
  return { name: meta.name, count: num, ...(meta.icon === undefined ? {} : { icon: meta.icon }) };
}

/** 解析 `head.gain`（`M1x100,M2x20#...`）中的普通获得物品。 */
export function parseGainText(gain: string): RewardSummaryItem[] {
  const normal = gain.split('#')[0] ?? '';
  const items: RewardSummaryItem[] = [];
  for (const token of normal.split(',')) {
    if (token.trim() === '') continue;
    const item = parseGainToken(token);
    if (item !== undefined) items.push(item);
  }
  return mergeRewardItems(items);
}

function passRewardTexts(rewards: AccountRewards, key: string): string[] {
  const texts: string[] = [];
  for (const pass of rewards.passes) {
    const claim = pass.claims.find((entry) => entry.key === key);
    if (claim !== undefined) {
      const onlyTasks = key.startsWith('catchUp:') && key.endsWith(':tasks');
      if (onlyTasks) {
        for (const task of pass.tasks) if (isClaimable(task)) texts.push(task.rewards);
      } else {
        for (const level of pass.levels) {
          for (const cell of level.cells) if (isClaimable(cell)) texts.push(cell.rewards);
        }
      }
      continue;
    }
    for (const level of pass.levels) {
      for (const cell of level.cells) if (cell.key === key && isClaimable(cell)) texts.push(cell.rewards);
    }
    for (const task of pass.tasks) if (task.key === key && isClaimable(task)) texts.push(task.rewards);
  }
  return texts;
}

function dailyFallbackSummary(rewards: AccountRewards, key: string): ClaimSummary {
  const item = rewards.daily.find((entry) => entry.key === key);
  if (item === undefined) return { items: [] };
  const [group, idText] = key.split(':');
  const id = Number(idText);
  if (group === 'storeFree') {
    const row = GAME_TABLES.store.free[String(id)];
    const goods = row === undefined ? undefined : GAME_TABLES.store.goods[String(row.storeId)];
    if (goods !== undefined) return summaryFromRefs(goods.goods);
  }
  if (group === 'storePeriod') {
    const row = GAME_TABLES.store.period[String(id)];
    const goods = row === undefined ? undefined : GAME_TABLES.store.goods[String(row.storeId)];
    if (goods !== undefined) return summaryFromRefs(goods.goods);
  }
  if (group === 'energyBuy' || group === 'energyAd') {
    const amount = group === 'energyBuy' ? GAME_TABLES.energy.buyAmount : GAME_TABLES.energy.adAmount;
    if (amount > 0) return summaryFromRefs([[13, 2, amount, 0, 100]]);
  }
  if (group === 'decadeDanmaku') {
    return summaryFromRefs([[13, 1, 10, 0, 100]]);
  }
  if (group === 'starShop') {
    const parsed = parseRewardText(item.detail);
    if (parsed.length > 0) return { items: parsed };
  }
  return { items: [], note: item.detail !== '' ? item.detail : item.name };
}

/** 从当前奖励视图与配置表推断某个领取请求获得的物品（head.gain 缺失时使用）。 */
export function summaryForClaimInput(rewards: AccountRewards, input: ClaimInput): ClaimSummary {
  if (input.kind === 'reward') {
    const table =
      input.type === 1
        ? GAME_TABLES.rewards.task
        : input.type === 2
          ? GAME_TABLES.rewards.achievement
          : input.type === 3
            ? GAME_TABLES.rewards.activity
            : undefined;
    const row = table?.[String(input.id)];
    if (row !== undefined && row.rewards.length > 0) return summaryFromRefs(row.rewards);
    return { items: [] };
  }
  if (input.kind === 'actionAward') {
    const row = GAME_TABLES.actionAwards[String(input.actionId)];
    const refs = row === undefined ? [] : row.dailyRewards.length > 0 ? row.dailyRewards : row.rewards;
    if (refs.length > 0) return summaryFromRefs(refs);
    return { items: [] };
  }
  if (input.kind === 'mail') {
    const mail = rewards.mails.find((entry) => entry.id === input.id);
    if (mail === undefined) return { items: [] };
    const gained = parseGainText(mail.reward);
    if (gained.length > 0) return { items: gained };
    const parsed = parseRewardText(mail.reward);
    if (parsed.length > 0) return { items: parsed };
    return { items: [], note: mail.reward };
  }
  if (input.kind === 'activityStage') {
    const stage = GAME_TABLES.dailyTasks.stages[input.index];
    if (stage !== undefined) {
      const refs: ItemRef[] = [...stage.rewards];
      if (stage.coin > 0) refs.push([13, 0, stage.coin, 0, 100]);
      if (stage.diamond > 0) refs.push([13, 1, stage.diamond, 0, 100]);
      return summaryFromRefs(refs);
    }
    const view = rewards.activity.stages.find((entry) => entry.index === input.index);
    return view === undefined ? { items: [] } : summaryFromTexts([view.rewards]);
  }
  if (input.kind === 'pass') {
    return summaryFromTexts(passRewardTexts(rewards, input.key));
  }
  if (input.kind === 'newbieSign' || input.kind === 'dailySign') {
    const group = input.kind === 'newbieSign' ? rewards.signs.newbie : rewards.signs.daily;
    const days = new Set(group.claimDays);
    return summaryFromTexts(group.days.filter((day) => days.has(day.day)).map((day) => day.rewards));
  }
  if (input.kind === 'totalDailySign') {
    const chest = rewards.signs.total.chests.find((entry) => entry.day === input.day);
    return chest === undefined ? { items: [] } : summaryFromTexts([chest.rewards]);
  }
  if (input.kind === 'friendEnergy') {
    const energy = rewards.friendEnergy;
    const count = energy.canReceiveCount * energy.receiveEnergy;
    const items: RewardSummaryItem[] = [];
    if (count > 0) {
      const icon = iconForName('体力');
      items.push({ name: '体力', count, ...(icon === undefined ? {} : { icon }) });
    }
    const note =
      energy.canReceiveCount > 0 || energy.canSendCount > 0
        ? `收取 ${energy.canReceiveCount} 位好友体力并回赠 ${energy.canSendCount} 位好友`
        : undefined;
    return { items, ...(note === undefined ? {} : { note }) };
  }
  if (input.kind === 'soloSupply') {
    return summaryFromRefs(rewards.soloTower.sweepRewardItems, input.num);
  }
  return dailyFallbackSummary(rewards, input.key);
}

/** 优先使用响应里的 head.gain，没有时退回视图 / 配置推断。 */
export function summaryForClaim(rewards: AccountRewards, input: ClaimInput, gains: readonly string[]): ClaimSummary {
  const gained = mergeRewardItems(gains.flatMap((gain) => parseGainText(gain)));
  if (gained.length > 0) return { items: gained };
  return summaryForClaimInput(rewards, input);
}
