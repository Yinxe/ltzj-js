// 玩家背包装备管理：强化（UpCmdUpgrade）、进阶（UpCmdAdvance）、出售（UpCmdSell）、
// 单件 / 批量分解（UpCmdSplit / UpCmdBatchSplit）、合成（UpCmdMix）以及
// 道具转换 / 经验合并（UpCmdItemConvert）。
//
// 这里的规则全部来自客户端：`BagItem` / `NItemData` / `NAdvanceConsume` / `NUpgradeFormula` /
// `NItemSplit` / `NItemMix` / `NItemMixRequire` / `PopupExpMerge` / `PopupConstructExchange`。
// 控制台只发送真实客户端会发出的请求；一键强化用普通的强化与进阶规则逐批发送
// （每批最多 5 个强化材料），并按“溢出最小”挑选经验材料，不走游戏内会消耗大量
// 装备的快速进阶（UpCmdQuickAdvance）。

import { itemText } from './daily.ts';
import type { GameTables, ItemRef } from './game-tables.ts';

export interface EquipActionCheck {
  available: boolean;
  reason?: string;
}

export interface EquipItemInput {
  id: number;
  type: number;
  sd_id: number;
  quality: number;
  level: number;
  num: number;
}

export interface EquipUpgradeView {
  available: boolean;
  reason?: string;
  maxLevel: number;
  expNeed: number;
  /** 从当前等级 / 经验升到当前品质满级还需要的总经验。 */
  toMaxExp: number;
  /** 当前每消耗一个材料需要的金币（`getPerConsumeCostMoney`）。 */
  coinPerMaterial: number;
  materialCount: number;
  materialExpTotal: number;
}

export interface EquipAdvanceView {
  available: boolean;
  reason?: string;
  needsLevel: number;
  nextQuality?: number;
  nextName?: string;
  costMoney: number;
  costRmb: number;
  /** 消耗材料摘要（同名装备 / 特殊材料）。 */
  consumes: string[];
}

/** 分解产出的一件物品（同名的不同等级/品质分开显示）。 */
export interface EquipSplitItemView {
  type: number;
  itemId: number;
  quality: number;
  qualityStep: number;
  level: number;
  name: string;
  icon: string;
  count: number;
}

export interface EquipSplitView {
  available: boolean;
  reason?: string;
  costMoney: number;
  costRmb: number;
  itemsText: string;
  items: EquipSplitItemView[];
  /** 该品质是否支持批量分解。 */
  canBatch: boolean;
  batchMax?: number;
}

export interface EquipView {
  id: number;
  type: number;
  typeName: string;
  itemId: number;
  name: string;
  icon: string;
  /** 是否 S 装备（`NItem.isRarity`：配置里的 `rarity === 1`）。 */
  rarity: boolean;
  /** 是否战神装备（`NItem.isMars`：`item.marsId` 命中 `marsData.id`）。 */
  mars: boolean;
  quality: number;
  /** 品质基础色阶内的进阶等级：401 → 1、403 → 3、501 → 1。 */
  qualityStep: number;
  /** 强化公式的星级档位（`NAdvanceConsume.quality`，0..4）。 */
  qualityTier: number;
  level: number;
  maxLevel: number;
  exp: number;
  expNeed: number;
  equipped: boolean;
  /** 等级已到当前品质上限。 */
  levelMax: boolean;
  /** 品质已到最高（不能再进阶，客户端图标显示 MAX）。 */
  maxQuality: boolean;
  /** 左侧星级（`NItem.getDisplayStar`：`advance.star + 1`，最多 5）。 */
  stars: number;
  /** 主属性：战机/副武器/僚机为攻击，装甲为生命（按当前等级计算）。 */
  mainStat: { label: string; value: number };
  /** `getAddScoreBonus(level)`，显示为百分比。 */
  scoreBonus: number;
  /** 装备特技名（`skillName`）。 */
  skillName: string;
  upgrade: EquipUpgradeView;
  advance: EquipAdvanceView;
  split?: EquipSplitView;
  /** 出售可得金币（按当前等级计算）。 */
  sellPrice: number;
}

export interface EquipSlotView {
  type: number;
  typeName: string;
  equip: EquipView | null;
}

export interface EquipMaterialView {
  id: number;
  itemId: number;
  quality: number;
  qualityStep: number;
  level: number;
  name: string;
  icon: string;
  worthExp: number;
  worthMoney: number;
  count: number;
  quickSale: boolean;
}

export interface SellableItemView {
  id: number;
  kind: 'equip' | 'item';
  type: number;
  typeName: string;
  itemId: number;
  quality: number;
  qualityStep: number;
  level: number;
  name: string;
  icon: string;
  rarity: boolean;
  mars: boolean;
  count: number;
  /** `equip` 装备、`exp` 经验材料、`gold` 金币材料。 */
  category: 'equip' | 'exp' | 'gold';
  /** 每件提供经验（消耗品）；装备为 0。 */
  worthExp: number;
  /** 每件售价（金币）。 */
  worthMoney: number;
  equipped: boolean;
  sellable: boolean;
  reason?: string;
}

export interface MixRecipeView extends EquipActionCheck {
  mixType: number;
  costItemCount: number;
  costMoney: number;
  costRmb: number;
  resultText: string;
  resultIcon: string;
  resultName: string;
  resultQuality: number;
  eligible: number;
  /** 自动挑出的最低等级材料（足够时恰好 `costItemCount` 件）。 */
  autoIds: number[];
  autoText: string;
}

export interface ConvertExpRecipeView extends EquipActionCheck {
  id: number;
  sortId: number;
  tabType: number;
  costText: string;
  resultText: string;
  costIcon: string;
  costQuality: number;
  resultIcon: string;
  resultQuality: number;
  /** 当前持有可消耗材料的数量。 */
  stock: number;
  /** 总共可以转换的次数。 */
  conversions: number;
  /** 单次请求最多转换的次数。 */
  maxPerRequest: number;
}

export interface ConvertExchangeView extends EquipActionCheck {
  id: number;
  conditionText: string;
  rewardText: string;
  conditionIcon: string;
  conditionQuality: number;
  rewardIcon: string;
  rewardQuality: number;
  stock: number;
  maxCount: number;
}

export interface AccountEquipment {
  coins: number;
  diamonds: number;
  pack: { used: number; capacity: number; full: boolean };
  /** 当前穿戴的 4 个槽位（战机 / 装甲 / 副武器 / 僚机）。 */
  slots: EquipSlotView[];
  equips: EquipView[];
  materials: EquipMaterialView[];
  sellables: SellableItemView[];
  splitBatch: { quality: number; maxSelectCount: number }[];
  mix: MixRecipeView[];
  convertExp: { exp: ConvertExpRecipeView[]; wreckage: ConvertExpRecipeView[] };
  convertExchange: ConvertExchangeView[];
  itemConvertLimit: number;
  itemConvertDelLimit: number;
  serverNow: number;
  snapshotAt?: number;
}

export interface UpgradeStepPlan {
  targetId: number;
  materialIds: number[];
  refs: EquipItemInput[];
  exp: number;
  coin: number;
  levelAfter: number;
  expAfter: number;
  /** 达到满级时浪费掉的经验（不返还）。 */
  waste: number;
}

export interface AdvanceStepPlan {
  targetId: number;
  refs: EquipItemInput[];
  coin: number;
  diamond: number;
  nextQuality: number;
  nextLevel: number;
  consumeEquipIds: number[];
}

export interface SellPlan {
  refs: EquipItemInput[];
  ids: number[];
  coin: number;
  names: string[];
}

export interface SplitPlan {
  targetId: number;
  costMoney: number;
  costRmb: number;
  items: ItemRef[];
  itemsText: string;
}

export interface BatchSplitPlan {
  ids: number[];
  quality: number;
  count: number;
  costMoney: number;
  costRmb: number;
  items: ItemRef[];
}

export interface MixPlan {
  mixType: number;
  ids: number[];
  refs: EquipItemInput[];
  costMoney: number;
  costRmb: number;
  result: ItemRef | null;
}

export interface ConvertExpPlan {
  recipeId: number;
  type: number;
  count: number;
  items: Array<{ id: number; ids: EquipItemInput[] }>;
  refs: EquipItemInput[];
  result: ItemRef[];
}

export interface ConvertExchangePlan {
  convertId: number;
  type: number;
  count: number;
  items: Array<{ id: number; ids: EquipItemInput[] }>;
  refs: EquipItemInput[];
  reward: ItemRef[];
}

export type PlanResult<T> = { ok: true; plan: T } | { ok: false; reason: string };

const MAX_UPGRADE_MATERIALS = 5;
/** 单批强化的经验溢出超过本次所需经验的 60% 就不强化，避免近满级时被大经验包浪费掉。 */
const MAX_UPGRADE_WASTE_RATIO = 0.6;
/** `ItemConvertType.ConstructExchange`。 */
export const ITEM_CONVERT_CONSTRUCT = 2;
/** 装备类型：战机 / 装甲 / 副武器 / 僚机。 */
export const EQUIP_TYPES = [0, 1, 2, 3] as const;
/** 消耗品（强化材料的来源）。 */
const EXTRA_TYPE = 6;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function flag(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function rootOf(index: unknown): Record<string, unknown> {
  return recordOf(index);
}

function equipArray(index: unknown): unknown[] {
  const root = rootOf(index);
  return Array.isArray(root.equips) ? root.equips : [];
}

function itemArray(index: unknown): unknown[] {
  const root = rootOf(index);
  return Array.isArray(root.items) ? root.items : [];
}

function equipRecords(index: unknown): Record<string, unknown>[] {
  return equipArray(index).filter(isRecord);
}

function itemRecords(index: unknown): Record<string, unknown>[] {
  return itemArray(index).filter(isRecord);
}

function findEquip(index: unknown, id: number): Record<string, unknown> | undefined {
  return equipRecords(index).find((raw) => num(raw.id, -1) === id);
}

function findBagEntry(
  index: unknown,
  id: number,
): { raw: Record<string, unknown>; kind: 'equip' | 'item' } | undefined {
  const equip = findEquip(index, id);
  if (equip !== undefined) return { raw: equip, kind: 'equip' };
  const item = itemRecords(index).find((raw) => num(raw.id, -1) === id);
  if (item !== undefined) return { raw: item, kind: 'item' };
  return undefined;
}

function itemMeta(
  tables: GameTables,
  type: number,
  id: number,
  quality: number,
  level: number,
): { name: string; evolution: number; icon: string; rarity: number; mars: boolean } | undefined {
  const rows = tables.itemNames[String(type)] ?? [];
  let fallbackSameStar: { name: string; evolution: number; icon: string; rarity: number; mars: boolean } | undefined;
  let fallbackAny: { name: string; evolution: number; icon: string; rarity: number; mars: boolean } | undefined;
  for (const [rowId, rowStar, min, max, name, evolution, icon, rarity, mars] of rows) {
    if (rowId !== id) continue;
    if (rowStar === quality && min <= level && level <= max) return { name, evolution, icon, rarity, mars };
    if (rowStar === quality) fallbackSameStar ??= { name, evolution, icon, rarity, mars };
    fallbackAny ??= { name, evolution, icon, rarity, mars };
  }
  return fallbackSameStar ?? fallbackAny;
}

function itemIconOf(tables: GameTables, ref: ItemRef): string {
  const [type, id, , level, star] = ref;
  return itemMeta(tables, type, id, star, level)?.icon ?? '';
}

function equipStatOf(tables: GameTables, type: number, id: number, quality: number, level: number) {
  const rows = tables.equipStats[String(type)] ?? [];
  for (const row of rows) {
    const [rowId, rowQuality, min, max] = row;
    if (rowId === id && rowQuality === quality && min <= level && level <= max) return row;
  }
  return undefined;
}

function itemName(tables: GameTables, type: number, id: number, quality: number, level: number): string {
  const meta = itemMeta(tables, type, id, quality, level);
  if (meta !== undefined && meta.name !== '') return meta.name;
  const typeName = tables.itemTypes[String(type)] ?? '道具';
  return `${typeName}#${id}`;
}

function extraValue(tables: GameTables, id: number, quality: number, level: number) {
  for (const row of tables.equipment.extras) {
    if (row.id === id && row.star === quality && row.min <= level && level <= row.max) return row;
  }
  return undefined;
}

function upgradeFormula(tables: GameTables, tier: number, level: number) {
  return tables.equipment.upgrade[String(tier)]?.find((row) => row.level === level);
}

function advanceFormula(tables: GameTables, evolution: number, quality: number) {
  return tables.equipment.advance.find((row) => row.evolution === evolution && row.quality === quality);
}

function splitDataFor(tables: GameTables, raw: Record<string, unknown>) {
  const type = num(raw.type, -1);
  const itemId = num(raw.sd_id, -1);
  const quality = num(raw.quality, -1);
  const level = num(raw.level, 0);
  return tables.equipment.splits.find(
    (row) =>
      row.sortId === type &&
      row.itemId === itemId &&
      row.starId === quality &&
      row.minLevel <= level &&
      level <= row.maxLevel,
  );
}

function itemRefOf(raw: Record<string, unknown>, numOverride = 1): EquipItemInput {
  return {
    id: num(raw.id, 0),
    type: num(raw.type, 0),
    sd_id: num(raw.sd_id, 0),
    quality: num(raw.quality, 0),
    level: num(raw.level, 0),
    num: numOverride,
  };
}

function worthMoneyOf(tables: GameTables, raw: Record<string, unknown>): number {
  const type = num(raw.type, -1);
  const itemId = num(raw.sd_id, -1);
  const quality = num(raw.quality, 0);
  const level = num(raw.level, 0);
  if (type === EXTRA_TYPE) return extraValue(tables, itemId, quality, level)?.sale ?? 0;
  if ((EQUIP_TYPES as readonly number[]).includes(type)) {
    const meta = itemMeta(tables, type, itemId, quality, level);
    if (meta === undefined) return 0;
    const advance = advanceFormula(tables, meta.evolution, quality);
    if (advance === undefined) return 0;
    return upgradeFormula(tables, advance.star, level)?.offerM1 ?? 0;
  }
  return 0;
}

function worthExpOf(tables: GameTables, raw: Record<string, unknown>): number {
  const type = num(raw.type, -1);
  const itemId = num(raw.sd_id, -1);
  const quality = num(raw.quality, 0);
  const level = num(raw.level, 0);
  if (type === EXTRA_TYPE) return extraValue(tables, itemId, quality, level)?.exp ?? 0;
  if ((EQUIP_TYPES as readonly number[]).includes(type)) {
    const meta = itemMeta(tables, type, itemId, quality, level);
    if (meta === undefined) return 0;
    const advance = advanceFormula(tables, meta.evolution, quality);
    if (advance === undefined) return 0;
    return upgradeFormula(tables, advance.star, level)?.offerExp ?? 0;
  }
  return 0;
}

function equipTypeName(tables: GameTables, type: number): string {
  return tables.itemTypes[String(type)] ?? `类型${type}`;
}

function refLabel(tables: GameTables, ref: EquipItemInput): string {
  const name = itemName(tables, ref.type, ref.sd_id, ref.quality, ref.level);
  return `${name}×${ref.num}`;
}

function refsText(tables: GameTables, refs: readonly EquipItemInput[]): string {
  return refs.length === 0 ? '' : refs.map((ref) => refLabel(tables, ref)).join(' · ');
}

function itemsRefText(items: readonly ItemRef[]): string {
  return items.length === 0 ? '—' : items.map(itemText).join(' · ');
}

function parseEquip(
  tables: GameTables,
  raw: Record<string, unknown>,
):
  | {
      id: number;
      type: number;
      itemId: number;
      quality: number;
      level: number;
      exp: number;
      equipped: boolean;
      name: string;
      icon: string;
      rarity: boolean;
      mars: boolean;
      qualityStep: number;
      stars: number;
      mainStat: { label: string; value: number };
      scoreBonus: number;
      skillName: string;
      evolution: number;
      advance: ReturnType<typeof advanceFormula>;
      tier: number;
      maxLevel: number;
      expNeed: number;
    }
  | undefined {
  const type = num(raw.type, -1);
  const id = num(raw.id, -1);
  if (id < 0 || !(EQUIP_TYPES as readonly number[]).includes(type)) return undefined;
  const itemId = num(raw.sd_id, 0);
  const quality = num(raw.quality, 0);
  const level = num(raw.level, 0);
  const meta = itemMeta(tables, type, itemId, quality, level);
  const advance = meta === undefined ? undefined : advanceFormula(tables, meta.evolution, quality);
  const tier = advance?.star ?? 0;
  const maxLevel = advance?.needsLevel ?? level;
  const expNeed = upgradeFormula(tables, tier, level)?.needsExp ?? 0;
  const stat = equipStatOf(tables, type, itemId, quality, level);
  const delta = stat === undefined ? 0 : Math.max(0, level - stat[2]);
  const hp = stat === undefined ? 0 : stat[6] + delta * stat[7];
  const attack = stat === undefined ? 0 : stat[4] + delta * stat[5];
  const scoreBonus = stat === undefined ? 0 : Math.floor(stat[8] + delta * stat[9]);
  const mainStat = type === 1 ? { label: '生命', value: Math.floor(hp) } : { label: '攻击', value: Math.floor(attack) };
  const stars = Math.min(5, Math.max(1, (advance?.star ?? 0) + 1));
  return {
    id,
    type,
    itemId,
    quality,
    level,
    exp: num(raw.exp, 0),
    equipped: flag(raw.state) || num(raw.state, 0) === 1,
    name: meta?.name || itemName(tables, type, itemId, quality, level),
    icon: meta?.icon ?? '',
    rarity: (meta?.rarity ?? 0) === 1,
    mars: meta?.mars === true,
    qualityStep: quality % 100,
    stars,
    mainStat,
    scoreBonus,
    skillName: stat?.[10] ?? '',
    evolution: meta?.evolution ?? 0,
    advance,
    tier,
    maxLevel,
    expNeed,
  };
}

function expToMax(tables: GameTables, tier: number, level: number, exp: number, maxLevel: number): number {
  if (level >= maxLevel) return 0;
  let total = 0;
  for (let current = level; current < maxLevel; current++) {
    const formula = upgradeFormula(tables, tier, current);
    if (formula === undefined) return 0;
    total += formula.needsExp;
  }
  return Math.max(0, total - exp);
}

function advanceExp(
  tables: GameTables,
  tier: number,
  level: number,
  exp: number,
  gain: number,
  maxLevel: number,
): { level: number; exp: number } {
  let currentLevel = level;
  let currentExp = exp;
  let left = gain;
  while (currentLevel < maxLevel) {
    const formula = upgradeFormula(tables, tier, currentLevel);
    if (formula === undefined) break;
    const need = Math.max(0, formula.needsExp - currentExp);
    if (left < need) {
      currentExp += left;
      left = 0;
      break;
    }
    left -= need;
    currentLevel += 1;
    currentExp = 0;
  }
  if (currentLevel >= maxLevel) return { level: maxLevel, exp: 0 };
  return { level: currentLevel, exp: currentExp };
}

function materialCandidates(tables: GameTables, index: unknown): { id: number; exp: number; count: number }[] {
  const out: { id: number; exp: number; count: number }[] = [];
  for (const raw of itemRecords(index)) {
    const type = num(raw.type, -1);
    // 强化只消耗消耗品里的经验材料，绝不把玩家的装备（类型 0~3）当成升级材料。
    if (type !== EXTRA_TYPE || (EQUIP_TYPES as readonly number[]).includes(type)) continue;
    const id = num(raw.id, -1);
    if (id < 0) continue;
    const count = num(raw.count, num(raw.num, 1));
    if (count <= 0) continue;
    const exp = worthExpOf(tables, raw);
    if (exp <= 1) continue;
    out.push({ id, exp, count });
  }
  return out;
}

interface MaterialSelection {
  ids: number[];
  /** 只有会严重溢出的组合可选时，拒绝本次强化。 */
  blocked: boolean;
}

interface MaterialUnit {
  id: number;
  exp: number;
}

/**
 * 与客户端 `NBag.getAutoSelectUpgradeConsumeBagItems` 一致的材料自动选择逻辑。
 * 客户端 `autoSortSelect` 默认 0（`ExpAutoSortType.Descending`），即优先大经验材料；
 * 每批最多 `maxCount`（默认 5）份。
 */
function autoSelectUpgradeConsumables(
  candidates: readonly { id: number; exp: number; count: number }[],
  needExp: number,
  maxCount: number,
  ascending = false,
): number[] {
  if (needExp <= 0 || candidates.length === 0 || maxCount <= 0) return [];
  const units: MaterialUnit[] = [];
  for (const candidate of candidates) {
    const copies = Math.min(candidate.count, maxCount);
    for (let i = 0; i < copies; i++) units.push({ id: candidate.id, exp: candidate.exp });
  }
  units.sort((left, right) => (ascending ? left.exp - right.exp : right.exp - left.exp));
  const m = maxCount;
  let sum = 0;
  for (let i = 0; i < units.length && i < m; i++) sum += units[i]?.exp ?? 0;

  if (ascending) {
    if (sum <= needExp) return units.slice(0, m).map((unit) => unit.id);
    const picked: MaterialUnit[] = [];
    let total = 0;
    for (const unit of units) {
      total += unit.exp;
      picked.push(unit);
      if (picked.length >= m || unit.exp + total > needExp) break;
    }
    return picked.map((unit) => unit.id);
  }

  if (sum <= needExp) return units.slice(0, m).map((unit) => unit.id);

  const selected: MaterialUnit[] = [];
  const remaining = [...units];
  let total = 0;
  for (let i = 0; i < remaining.length; i++) {
    const unit = remaining[i];
    if (unit === undefined) continue;
    if (total + unit.exp > needExp) continue;
    total += unit.exp;
    selected.push(unit);
    remaining.splice(i, 1);
    i--;
    if (selected.length >= m) break;
  }
  let overflowFilled = false;
  while (total < needExp && selected.length < m && remaining.length > 0) {
    const unit = remaining.pop();
    if (unit === undefined) break;
    total += unit.exp;
    selected.push(unit);
    overflowFilled = true;
  }
  if (selected.length >= 2) selected.sort((left, right) => right.exp - left.exp);
  if (overflowFilled && total > needExp) {
    for (let i = 0; i < selected.length; i++) {
      const unit = selected[i];
      if (unit === undefined) continue;
      if (total - unit.exp >= needExp) {
        total -= unit.exp;
        selected.splice(i, 1);
        i--;
      }
    }
  }
  return selected.map((unit) => unit.id);
}

function selectionExp(ids: readonly number[], candidates: readonly { id: number; exp: number; count: number }[]) {
  const expById = new Map(candidates.map((candidate) => [candidate.id, candidate.exp]));
  return ids.reduce((sum, id) => sum + (expById.get(id) ?? 0), 0);
}

/**
 * 以客户端自动选择为主；如果客户端会选到溢出超过 60% 的经验包，
 * 则排除会单独超出所需经验的材料后按同一规则重选，仍溢出/无可选则拒绝本次强化。
 */
function selectMaterials(
  candidates: readonly { id: number; exp: number; count: number }[],
  needed: number,
  maxCount: number,
): MaterialSelection {
  if (needed <= 0 || candidates.length === 0 || maxCount <= 0) return { ids: [], blocked: false };
  const picked = autoSelectUpgradeConsumables(candidates, needed, maxCount);
  if (picked.length === 0) return { ids: [], blocked: false };
  const pickedExp = selectionExp(picked, candidates);
  const waste = pickedExp >= needed ? pickedExp - needed : 0;
  if (waste <= needed * MAX_UPGRADE_WASTE_RATIO) return { ids: picked, blocked: false };

  const safeCandidates = candidates.filter((candidate) => candidate.exp <= needed);
  const safePicked = autoSelectUpgradeConsumables(safeCandidates, needed, maxCount);
  if (safePicked.length === 0) return { ids: [], blocked: true };
  const safeExp = selectionExp(safePicked, safeCandidates);
  const safeWaste = safeExp >= needed ? safeExp - needed : 0;
  if (safeWaste > needed * MAX_UPGRADE_WASTE_RATIO) return { ids: [], blocked: true };
  return { ids: safePicked, blocked: false };
}

function coinsAndDiamonds(index: unknown): { coins: number; diamonds: number; po: Record<string, unknown> } {
  const po = recordOf(rootOf(index).playerPo);
  return { coins: num(po.m1, 0), diamonds: num(po.m2, 0), po };
}

function setCoins(index: unknown, coins: number): void {
  const po = recordOf(rootOf(index).playerPo);
  if (Object.keys(po).length > 0) po.m1 = Math.max(0, coins);
}

function setDiamonds(index: unknown, diamonds: number): void {
  const po = recordOf(rootOf(index).playerPo);
  if (Object.keys(po).length > 0) po.m2 = Math.max(0, diamonds);
}

function removeWholeEntry(index: unknown, id: number): boolean {
  const equips = equipArray(index);
  const equipAt = equips.findIndex((raw) => isRecord(raw) && num(raw.id, -1) === id);
  if (equipAt >= 0) {
    equips.splice(equipAt, 1);
    return true;
  }
  const items = itemArray(index);
  const itemAt = items.findIndex((raw) => isRecord(raw) && num(raw.id, -1) === id);
  if (itemAt >= 0) {
    items.splice(itemAt, 1);
    return true;
  }
  return false;
}

function removeUnits(index: unknown, id: number, units: number): boolean {
  const item = itemRecords(index).find((raw) => num(raw.id, -1) === id);
  if (item !== undefined) {
    const have = num(item.count, num(item.num, 1));
    const left = have - units;
    if (left <= 0) return removeWholeEntry(index, id);
    if ('count' in item) item.count = left;
    else item.num = left;
    return true;
  }
  return units > 0 && removeWholeEntry(index, id);
}

function candidateItemsFor(
  index: unknown,
  ref: ItemRef,
): { raw: Record<string, unknown>; id: number; count: number }[] {
  const [type, itemId, , level, star] = ref;
  const out: { raw: Record<string, unknown>; id: number; count: number }[] = [];
  for (const raw of itemRecords(index)) {
    if (
      num(raw.type, -1) === type &&
      num(raw.sd_id, -1) === itemId &&
      num(raw.quality, -1) === star &&
      num(raw.level, -1) === level
    ) {
      const id = num(raw.id, -1);
      const count = num(raw.count, num(raw.num, 1));
      if (id >= 0 && count > 0) out.push({ raw, id, count });
    }
  }
  out.sort((left, right) => left.id - right.id);
  return out;
}

function totalUnits(entries: readonly { count: number }[]): number {
  return entries.reduce((sum, entry) => sum + entry.count, 0);
}

/** 从匹配的背包条目中按单位数挑选；返回请求引用与总计单位。 */
function pickUnits(
  entries: readonly { raw: Record<string, unknown>; id: number; count: number }[],
  units: number,
): { refs: EquipItemInput[]; picked: number } {
  const refs: EquipItemInput[] = [];
  let left = units;
  for (const entry of entries) {
    if (left <= 0) break;
    const take = Math.min(entry.count, left);
    refs.push(itemRefOf(entry.raw, take));
    left -= take;
  }
  return { refs, picked: units - left };
}

// ── 视图 ──────────────────────────────────────────────────────────────────────

export function equipmentView(tables: GameTables, index: unknown, now: number): AccountEquipment {
  const { coins, diamonds } = coinsAndDiamonds(index);
  const po = recordOf(rootOf(index).playerPo);
  const used = num(po.pack_used, 0);
  const capacity = num(po.pack_capability, 0);
  const materials = materialCandidates(tables, index);
  const materialCount = materials.reduce((sum, entry) => sum + entry.count, 0);
  const materialExpTotal = materials.reduce((sum, entry) => sum + entry.exp * entry.count, 0);
  const splitBatchRows = tables.equipment.splitBatch;
  const equips: EquipView[] = [];

  for (const raw of equipRecords(index)) {
    const parsed = parseEquip(tables, raw);
    if (parsed === undefined) continue;
    const formula = upgradeFormula(tables, parsed.tier, parsed.level);
    const coinPerMaterial = formula?.needsM1 ?? 0;
    const maxLevel = parsed.maxLevel;
    let upgradeReason: string | undefined;
    if (parsed.level >= maxLevel) upgradeReason = '等级已满';
    else if (formula === undefined) upgradeReason = '配置表里缺少强化公式';
    else if (materialCount === 0) upgradeReason = '没有可用的强化材料';
    else if (coinPerMaterial > 0 && coins < coinPerMaterial)
      upgradeReason = `金币不足（每个材料需要 ${coinPerMaterial}）`;
    else {
      const check = planUpgradeStep(tables, index, parsed.id);
      if (!check.ok) upgradeReason = check.reason;
    }
    const toMaxExp = expToMax(tables, parsed.tier, parsed.level, parsed.exp, maxLevel);

    let advanceView: EquipAdvanceView;
    const advancePlan = planAdvanceStep(tables, index, parsed.id);
    if (advancePlan.ok) {
      const labels = advancePlan.plan.refs.map((ref) => refLabel(tables, ref));
      const grouped = new Map<string, number>();
      for (const ref of advancePlan.plan.refs) {
        const key = `${ref.type}:${ref.sd_id}:${ref.quality}:${ref.level}`;
        grouped.set(key, (grouped.get(key) ?? 0) + ref.num);
      }
      advanceView = {
        available: true,
        needsLevel: parsed.advance?.needsLevel ?? maxLevel,
        nextQuality: advancePlan.plan.nextQuality,
        costMoney: advancePlan.plan.coin,
        costRmb: advancePlan.plan.diamond,
        consumes: [...grouped.entries()].map(([key, amount]) => {
          const [type, sdId, quality, level] = key.split(':').map(Number);
          return `${itemName(tables, type ?? 0, sdId ?? 0, quality ?? 0, level ?? 0)}×${amount}`;
        }),
      };
      const nextMeta = itemMeta(tables, parsed.type, parsed.itemId, advanceView.nextQuality ?? 0, maxLevel);
      if (nextMeta !== undefined) advanceView.nextName = nextMeta.name;
      void labels;
    } else {
      advanceView = {
        available: false,
        reason: advancePlan.reason,
        needsLevel: parsed.advance?.needsLevel ?? maxLevel,
        costMoney: parsed.advance?.needsM1 ?? 0,
        costRmb: parsed.advance?.needsM2 ?? 0,
        consumes: [],
      };
    }

    let split: EquipSplitView | undefined;
    const splitData = splitDataFor(tables, raw);
    if (splitData !== undefined) {
      const batchRow = splitBatchRows.find((row) => row.quality === parsed.quality);
      split = {
        available: !parsed.equipped,
        ...(parsed.equipped ? { reason: '已装备的装备不能分解' } : {}),
        costMoney: splitData.costMoney,
        costRmb: splitData.costRmb,
        itemsText: itemsRefText(splitData.items),
        items: splitData.items.map((item) => {
          const [type, itemId, count, level, star] = item;
          const meta = itemMeta(tables, type, itemId, star, level);
          return {
            type,
            itemId,
            quality: star,
            qualityStep: star >= 200 ? star % 100 : 0,
            level,
            name: meta?.name ?? itemName(tables, type, itemId, star, level),
            icon: meta?.icon ?? '',
            count,
          };
        }),
        canBatch: batchRow !== undefined,
        ...(batchRow === undefined ? {} : { batchMax: batchRow.maxSelectCount }),
      };
    }

    equips.push({
      id: parsed.id,
      type: parsed.type,
      typeName: equipTypeName(tables, parsed.type),
      itemId: parsed.itemId,
      name: parsed.name,
      icon: parsed.icon,
      rarity: parsed.rarity,
      mars: parsed.mars,
      quality: parsed.quality,
      qualityStep: parsed.qualityStep,
      qualityTier: parsed.tier,
      level: parsed.level,
      maxLevel,
      exp: parsed.exp,
      expNeed: parsed.expNeed,
      equipped: parsed.equipped,
      levelMax: parsed.level >= maxLevel,
      maxQuality: parsed.advance === undefined || parsed.advance.newQuality < 0,
      stars: parsed.stars,
      mainStat: parsed.mainStat,
      scoreBonus: parsed.scoreBonus,
      skillName: parsed.skillName,
      upgrade: {
        available: upgradeReason === undefined,
        ...(upgradeReason === undefined ? {} : { reason: upgradeReason }),
        maxLevel,
        expNeed: parsed.expNeed,
        toMaxExp,
        coinPerMaterial,
        materialCount,
        materialExpTotal,
      },
      advance: advanceView,
      ...(split === undefined ? {} : { split }),
      sellPrice: worthMoneyOf(tables, raw),
    });
  }

  equips.sort((left, right) => right.level - left.level || right.quality - left.quality || left.id - right.id);
  const slots: EquipSlotView[] = EQUIP_TYPES.map((type) => ({
    type,
    typeName: equipTypeName(tables, type),
    equip: equips.find((equip) => equip.type === type && equip.equipped) ?? null,
  }));

  const materialViews: EquipMaterialView[] = [];
  const materialStacks = new Map<string, EquipMaterialView>();
  const sellables: SellableItemView[] = [];
  for (const raw of equipRecords(index)) {
    const parsed = parseEquip(tables, raw);
    if (parsed === undefined) continue;
    sellables.push({
      id: parsed.id,
      kind: 'equip',
      type: parsed.type,
      typeName: equipTypeName(tables, parsed.type),
      itemId: parsed.itemId,
      quality: parsed.quality,
      qualityStep: parsed.qualityStep,
      level: parsed.level,
      name: parsed.name,
      icon: parsed.icon,
      rarity: parsed.rarity,
      mars: parsed.mars,
      count: 1,
      category: 'equip',
      worthExp: 0,
      worthMoney: worthMoneyOf(tables, raw),
      equipped: parsed.equipped,
      sellable: !parsed.equipped,
      ...(parsed.equipped ? { reason: '已装备的装备不能出售' } : {}),
    });
  }
  for (const raw of itemRecords(index)) {
    const type = num(raw.type, -1);
    const id = num(raw.id, -1);
    if (type < 0 || id < 0) continue;
    const itemId = num(raw.sd_id, 0);
    const quality = num(raw.quality, 0);
    const level = num(raw.level, 0);
    const count = num(raw.count, num(raw.num, 1));
    const name = itemName(tables, type, itemId, quality, level);
    const meta = itemMeta(tables, type, itemId, quality, level);
    const icon = meta?.icon ?? '';
    const rarity = (meta?.rarity ?? 0) === 1;
    const qualityStep = quality >= 200 ? quality % 100 : 0;
    const extra = type === EXTRA_TYPE ? extraValue(tables, itemId, quality, level) : undefined;
    const worthExp = extra?.exp ?? 0;
    if (type === EXTRA_TYPE) {
      const worthMoney = extra?.sale ?? 0;
      const quickSale = extra?.quickSale ?? false;
      const stackKey = `${itemId}:${quality}:${level}:${name}:${worthExp}:${worthMoney}:${quickSale ? 1 : 0}`;
      const existing = materialStacks.get(stackKey);
      if (existing === undefined) {
        const stack: EquipMaterialView = {
          id,
          itemId,
          quality,
          qualityStep,
          level,
          name,
          icon,
          worthExp,
          worthMoney,
          count,
          quickSale,
        };
        materialStacks.set(stackKey, stack);
        materialViews.push(stack);
      } else {
        existing.count += count;
      }
    }
    const caps = tables.itemCaps[String(type)];
    if (caps?.sell === true) {
      const countValue = count > 0 ? count : 1;
      sellables.push({
        id,
        kind: 'item',
        type,
        typeName: equipTypeName(tables, type),
        itemId,
        quality,
        qualityStep,
        level,
        name,
        icon,
        rarity,
        mars: meta?.mars === true,
        count: countValue,
        category: type === EXTRA_TYPE && worthExp > 1 ? 'exp' : 'gold',
        worthExp,
        worthMoney: worthMoneyOf(tables, raw),
        equipped: false,
        sellable: countValue > 0,
      });
    }
  }

  const mix: MixRecipeView[] = tables.equipment.mix.consumes.map((recipe) => {
    const eligibleItems = mixEligibleItems(tables, index, recipe.mixType);
    const autoIds = eligibleItems.slice(0, recipe.costItemCount).map((entry) => entry.id);
    const autoRefs = eligibleItems.slice(0, recipe.costItemCount).map((entry) => itemRefOf(entry.raw, 1));
    let reason: string | undefined;
    if (eligibleItems.length < recipe.costItemCount)
      reason = `材料不足：需要 ${recipe.costItemCount} 件，当前 ${eligibleItems.length} 件`;
    else if (recipe.costMoney > coins) reason = `金币不足（需要 ${recipe.costMoney}）`;
    else if (recipe.costRmb > diamonds) reason = `钻石不足（需要 ${recipe.costRmb}）`;
    const resultMeta =
      recipe.result === null
        ? undefined
        : itemMeta(tables, recipe.result[0], recipe.result[1], recipe.result[4], recipe.result[3]);
    return {
      mixType: recipe.mixType,
      costItemCount: recipe.costItemCount,
      costMoney: recipe.costMoney,
      costRmb: recipe.costRmb,
      resultText: recipe.result === null ? '—' : itemText(recipe.result),
      resultIcon: resultMeta?.icon ?? '',
      resultName: resultMeta?.name ?? '',
      resultQuality: recipe.result?.[4] ?? 0,
      eligible: eligibleItems.length,
      autoIds,
      autoText: refsText(tables, autoRefs),
      available: reason === undefined,
      ...(reason === undefined ? {} : { reason }),
    };
  });

  const convertExpAll: ConvertExpRecipeView[] = [];
  for (const recipe of tables.equipment.convertExp) {
    const cost = recipe.cost[0];
    if (cost === undefined) continue;
    const costNum = Math.max(1, cost[2]);
    const entries = candidateItemsFor(index, cost);
    const stock = totalUnits(entries);
    const conversions = Math.floor(stock / costNum);
    const delLimit = num(rootOf(index).itemConvertDelLimit, 0);
    const limit = num(rootOf(index).itemConvertLimit, 0);
    const maxPerRequest = Math.max(
      0,
      Math.min(
        limit > 0 ? limit : Number.POSITIVE_INFINITY,
        delLimit > 0 ? Math.floor(delLimit / costNum) : Number.POSITIVE_INFINITY,
      ),
    );
    let reason: string | undefined;
    if (delimitedLimitBlocks(delLimit, costNum)) reason = `超过单次转换道具数上限（${delLimit}）`;
    else if (conversions <= 0) reason = '材料不足';
    else if (maxPerRequest <= 0) reason = '服务器限制单次转换数量为 0';
    convertExpAll.push({
      id: recipe.id,
      sortId: recipe.sortId,
      tabType: recipe.tabType,
      costText: itemText(cost),
      resultText: itemsRefText(recipe.result),
      costIcon: itemIconOf(tables, cost),
      costQuality: cost[4],
      resultIcon: recipe.result[0] === undefined ? '' : itemIconOf(tables, recipe.result[0]),
      resultQuality: recipe.result[0]?.[4] ?? 0,
      stock,
      conversions,
      maxPerRequest: Number.isFinite(maxPerRequest) ? maxPerRequest : Math.max(1, conversions),
      available: reason === undefined,
      ...(reason === undefined ? {} : { reason }),
    });
  }

  const convertExchange: ConvertExchangeView[] = tables.equipment.convert.map((row) => {
    const condition = row.condition[0];
    if (condition === undefined) {
      return {
        id: row.id,
        conditionText: '—',
        rewardText: itemsRefText(row.reward),
        conditionIcon: '',
        conditionQuality: 0,
        rewardIcon: row.reward[0] === undefined ? '' : itemIconOf(tables, row.reward[0]),
        rewardQuality: row.reward[0]?.[4] ?? 0,
        stock: 0,
        maxCount: 0,
        available: false,
        reason: '配置表里没有条件',
      };
    }
    const costNum = Math.max(1, condition[2]);
    const entries = candidateItemsFor(index, condition);
    const stock = totalUnits(entries);
    const maxCount = Math.floor(stock / costNum);
    return {
      id: row.id,
      conditionText: itemText(condition),
      rewardText: itemsRefText(row.reward),
      conditionIcon: itemIconOf(tables, condition),
      conditionQuality: condition[4],
      rewardIcon: row.reward[0] === undefined ? '' : itemIconOf(tables, row.reward[0]),
      rewardQuality: row.reward[0]?.[4] ?? 0,
      stock,
      maxCount,
      available: maxCount > 0,
      ...(maxCount > 0 ? {} : { reason: '材料不足' }),
    };
  });

  return {
    coins,
    diamonds,
    pack: { used, capacity, full: capacity > 0 && used >= capacity },
    slots,
    equips,
    materials: materialViews.sort((left, right) => right.worthExp - left.worthExp || left.id - right.id),
    sellables,
    splitBatch: splitBatchRows.map((row) => ({ quality: row.quality, maxSelectCount: row.maxSelectCount })),
    mix,
    convertExp: {
      exp: convertExpAll.filter((row) => row.tabType === 0),
      wreckage: convertExpAll.filter((row) => row.tabType !== 0),
    },
    convertExchange,
    itemConvertLimit: num(rootOf(index).itemConvertLimit, 0),
    itemConvertDelLimit: num(rootOf(index).itemConvertDelLimit, 0),
    serverNow: now,
  };
}

function delimitedLimitBlocks(delLimit: number, costNum: number): boolean {
  return delLimit > 0 && costNum > delLimit;
}

// ── 强化 ──────────────────────────────────────────────────────────────────────

export function planUpgradeStep(tables: GameTables, index: unknown, targetId: number): PlanResult<UpgradeStepPlan> {
  const raw = findEquip(index, targetId);
  if (raw === undefined) return { ok: false, reason: '找不到这件装备' };
  const parsed = parseEquip(tables, raw);
  if (parsed === undefined) return { ok: false, reason: '配置表里找不到这件装备' };
  if (parsed.advance === undefined) return { ok: false, reason: '配置表里没有这件装备的进阶数据' };
  if (parsed.level >= parsed.maxLevel) return { ok: false, reason: '等级已满' };
  const formula = upgradeFormula(tables, parsed.tier, parsed.level);
  if (formula === undefined) return { ok: false, reason: '配置表里缺少强化公式' };
  const needed = expToMax(tables, parsed.tier, parsed.level, parsed.exp, parsed.maxLevel);
  if (needed <= 0) return { ok: false, reason: '等级已满' };
  const candidates = materialCandidates(tables, index);
  if (candidates.length === 0) return { ok: false, reason: '没有可用的强化材料' };
  const { coins } = coinsAndDiamonds(index);
  const coinPer = formula.needsM1;
  const affordable = coinPer > 0 ? Math.floor(coins / coinPer) : MAX_UPGRADE_MATERIALS;
  const availableCount = candidates.reduce((sum, entry) => sum + entry.count, 0);
  const maxCount = Math.min(MAX_UPGRADE_MATERIALS, affordable, availableCount);
  if (affordable <= 0) return { ok: false, reason: `金币不足（每个材料需要 ${coinPer}）` };
  const selection = selectMaterials(candidates, needed, maxCount);
  if (selection.blocked) return { ok: false, reason: '本次强化会溢出超过 60% 经验，已停止' };
  if (selection.ids.length === 0) return { ok: false, reason: '没有可用的强化材料' };
  const byId = new Map(candidates.map((entry) => [entry.id, entry]));
  const rawById = new Map(itemRecords(index).map((entry) => [num(entry.id, -1), entry]));
  const counts = new Map<number, number>();
  for (const id of selection.ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  const refs: EquipItemInput[] = [];
  let totalExp = 0;
  for (const [id, take] of counts) {
    const rawItem = rawById.get(id);
    if (rawItem === undefined) continue;
    const exp = byId.get(id)?.exp ?? 0;
    totalExp += exp * take;
    refs.push(itemRefOf(rawItem, take));
  }
  if (refs.length === 0) return { ok: false, reason: '没有可用的强化材料' };
  const after = advanceExp(tables, parsed.tier, parsed.level, parsed.exp, totalExp, parsed.maxLevel);
  const waste = after.level >= parsed.maxLevel ? Math.max(0, totalExp - needed) : 0;
  return {
    ok: true,
    plan: {
      targetId,
      materialIds: refs.map((ref) => ref.id),
      refs,
      exp: totalExp,
      coin: refs.length * coinPer,
      levelAfter: after.level,
      expAfter: after.exp,
      waste,
    },
  };
}

export function applyUpgradeStep(tables: GameTables, index: unknown, targetId: number, step: UpgradeStepPlan): void {
  const raw = findEquip(index, targetId);
  if (raw !== undefined) {
    raw.level = step.levelAfter;
    raw.exp = step.expAfter;
  }
  for (const ref of step.refs) removeUnits(index, ref.id, ref.num);
  const { coins } = coinsAndDiamonds(index);
  setCoins(index, coins - step.coin);
  void tables;
}

// ── 进阶 ──────────────────────────────────────────────────────────────────────

export function planAdvanceStep(tables: GameTables, index: unknown, targetId: number): PlanResult<AdvanceStepPlan> {
  const raw = findEquip(index, targetId);
  if (raw === undefined) return { ok: false, reason: '找不到这件装备' };
  const parsed = parseEquip(tables, raw);
  if (parsed === undefined) return { ok: false, reason: '配置表里找不到这件装备' };
  if (parsed.advance === undefined) return { ok: false, reason: '配置表里没有这件装备的进阶数据' };
  const advance = parsed.advance;
  if (advance.newQuality < 0) return { ok: false, reason: '已是最高品质' };
  if (parsed.level < advance.needsLevel)
    return {
      ok: false,
      reason: `等级不足：需要 Lv.${advance.needsLevel + 1}（当前 Lv.${parsed.level + 1}）`,
    };
  const refs: EquipItemInput[] = [];
  const consumeEquipIds: number[] = [];
  if (advance.materialCnt > 0) {
    const copies = equipRecords(index)
      .filter((entry) => {
        if (num(entry.id, -1) === targetId) return false;
        return (
          num(entry.type, -1) === parsed.type &&
          num(entry.sd_id, -1) === parsed.itemId &&
          num(entry.quality, -1) === advance.materialQuality &&
          num(entry.level, 0) >= advance.materialLevel &&
          !(flag(entry.state) || num(entry.state, 0) === 1)
        );
      })
      .sort((left, right) => num(left.level, 0) - num(right.level, 0) || num(left.id, 0) - num(right.id, 0));
    if (copies.length < advance.materialCnt) {
      return {
        ok: false,
        reason: `缺少同名装备：需要 ${advance.materialCnt} 件 ${itemName(
          tables,
          parsed.type,
          parsed.itemId,
          advance.materialQuality,
          advance.materialLevel,
        )}，当前 ${copies.length} 件`,
      };
    }
    for (const copy of copies.slice(0, advance.materialCnt)) {
      refs.push(itemRefOf(copy, 1));
      consumeEquipIds.push(num(copy.id, 0));
    }
  }
  const usedIds = new Set<number>([targetId, ...consumeEquipIds]);
  for (const special of advance.specialConsume) {
    const [type, itemId, requiredNum, requiredLevel, star] = special;
    const candidates = [...itemRecords(index), ...equipRecords(index)].filter((entry) => {
      const id = num(entry.id, -1);
      if (id < 0 || usedIds.has(id)) return false;
      if (num(entry.type, -1) !== type || num(entry.sd_id, -1) !== itemId) return false;
      if (num(entry.quality, -1) !== star || num(entry.level, 0) < requiredLevel) return false;
      if (flag(entry.state) || num(entry.state, 0) === 1) return false;
      return num(entry.count, num(entry.num, 1)) >= requiredNum;
    });
    candidates.sort((left, right) => num(left.level, 0) - num(right.level, 0) || num(left.id, 0) - num(right.id, 0));
    const chosen = candidates[0];
    if (chosen === undefined) {
      const label = itemName(tables, type, itemId, star, requiredLevel);
      return { ok: false, reason: `缺少材料：${label}×${requiredNum}` };
    }
    const id = num(chosen.id, 0);
    usedIds.add(id);
    refs.push(itemRefOf(chosen, requiredNum));
  }
  const { coins, diamonds } = coinsAndDiamonds(index);
  if (advance.needsM1 > coins) return { ok: false, reason: `金币不足（需要 ${advance.needsM1}）` };
  if (advance.needsM2 > diamonds) return { ok: false, reason: `钻石不足（需要 ${advance.needsM2}）` };
  return {
    ok: true,
    plan: {
      targetId,
      refs,
      coin: advance.needsM1,
      diamond: advance.needsM2,
      nextQuality: advance.newQuality,
      nextLevel: advance.needsLevel,
      consumeEquipIds,
    },
  };
}

export function applyAdvanceStep(tables: GameTables, index: unknown, targetId: number, step: AdvanceStepPlan): void {
  const raw = findEquip(index, targetId);
  if (raw !== undefined) {
    raw.quality = step.nextQuality;
    raw.level = step.nextLevel;
    raw.exp = 0;
  }
  for (const ref of step.refs) removeUnits(index, ref.id, ref.num);
  const { coins, diamonds } = coinsAndDiamonds(index);
  setCoins(index, coins - step.coin);
  setDiamonds(index, diamonds - step.diamond);
  void tables;
}

// ── 出售 ──────────────────────────────────────────────────────────────────────

export function planSell(tables: GameTables, index: unknown, itemIds: readonly number[]): PlanResult<SellPlan> {
  const ids = [...new Set(itemIds)];
  if (ids.length === 0) return { ok: false, reason: '没有选择要出售的物品' };
  const refs: EquipItemInput[] = [];
  const names: string[] = [];
  let coin = 0;
  for (const id of ids) {
    const entry = findBagEntry(index, id);
    if (entry === undefined) return { ok: false, reason: `找不到物品 #${id}` };
    const raw = entry.raw;
    const type = num(raw.type, -1);
    const itemId = num(raw.sd_id, 0);
    const quality = num(raw.quality, 0);
    const level = num(raw.level, 0);
    const name = itemName(tables, type, itemId, quality, level);
    const caps = tables.itemCaps[String(type)];
    if (caps?.sell !== true) return { ok: false, reason: `不可出售：${name}` };
    if (entry.kind === 'equip' && (flag(raw.state) || num(raw.state, 0) === 1)) {
      return { ok: false, reason: `已装备的装备不能出售：${name}` };
    }
    const count = entry.kind === 'equip' ? 1 : Math.max(1, num(raw.count, num(raw.num, 1)));
    const unit = worthMoneyOf(tables, raw);
    coin += unit * count;
    refs.push(itemRefOf(raw, count));
    names.push(name);
  }
  return { ok: true, plan: { refs, ids, coin, names } };
}

export function applySell(index: unknown, plan: SellPlan): void {
  for (const id of plan.ids) removeWholeEntry(index, id);
  const { coins } = coinsAndDiamonds(index);
  setCoins(index, coins + plan.coin);
}

// ── 分解 ──────────────────────────────────────────────────────────────────────

export function planSplit(tables: GameTables, index: unknown, targetId: number): PlanResult<SplitPlan> {
  const raw = findEquip(index, targetId);
  if (raw === undefined) return { ok: false, reason: '找不到这件装备' };
  const parsed = parseEquip(tables, raw);
  if (parsed === undefined) return { ok: false, reason: '配置表里找不到这件装备' };
  if (parsed.equipped) return { ok: false, reason: '已装备的装备不能分解' };
  const splitData = splitDataFor(tables, raw);
  if (splitData === undefined) return { ok: false, reason: '这件装备不可分解' };
  const { coins, diamonds } = coinsAndDiamonds(index);
  if (splitData.costMoney > coins) return { ok: false, reason: `金币不足（需要 ${splitData.costMoney}）` };
  if (splitData.costRmb > diamonds) return { ok: false, reason: `钻石不足（需要 ${splitData.costRmb}）` };
  return {
    ok: true,
    plan: {
      targetId,
      costMoney: splitData.costMoney,
      costRmb: splitData.costRmb,
      items: splitData.items,
      itemsText: itemsRefText(splitData.items),
    },
  };
}

export function planBatchSplit(
  tables: GameTables,
  index: unknown,
  itemIds: readonly number[],
): PlanResult<BatchSplitPlan> {
  const ids = [...new Set(itemIds)];
  if (ids.length === 0) return { ok: false, reason: '没有选择要分解的装备' };
  const records: { raw: Record<string, unknown>; parsed: NonNullable<ReturnType<typeof parseEquip>> }[] = [];
  for (const id of ids) {
    const raw = findEquip(index, id);
    if (raw === undefined) return { ok: false, reason: `找不到装备 #${id}` };
    const parsed = parseEquip(tables, raw);
    if (parsed === undefined) return { ok: false, reason: `配置表里找不到装备 #${id}` };
    if (parsed.equipped) return { ok: false, reason: `已装备的装备不能分解：${parsed.name}` };
    records.push({ raw, parsed });
  }
  const quality = records[0]?.parsed.quality ?? -1;
  if (!records.every((entry) => entry.parsed.quality === quality))
    return { ok: false, reason: '批量分解只能选择同一品质的装备' };
  const batchRow = tables.equipment.splitBatch.find((row) => row.quality === quality);
  if (batchRow === undefined) return { ok: false, reason: '这个品质不支持批量分解' };
  if (ids.length > batchRow.maxSelectCount)
    return { ok: false, reason: `这个品质一次最多批量分解 ${batchRow.maxSelectCount} 件` };
  const items: ItemRef[] = [];
  let costMoney = 0;
  let costRmb = 0;
  for (const entry of records) {
    const splitData = splitDataFor(tables, entry.raw);
    if (splitData === undefined) return { ok: false, reason: `装备不可分解：${entry.parsed.name}` };
    costMoney += splitData.costMoney;
    costRmb += splitData.costRmb;
    for (const item of splitData.items) {
      const existing = items.find(
        (ref) => ref[0] === item[0] && ref[1] === item[1] && ref[3] === item[3] && ref[4] === item[4],
      );
      if (existing !== undefined) existing[2] += item[2];
      else items.push([...item]);
    }
  }
  const { coins, diamonds } = coinsAndDiamonds(index);
  if (costMoney > coins) return { ok: false, reason: `金币不足（需要 ${costMoney}）` };
  if (costRmb > diamonds) return { ok: false, reason: `钻石不足（需要 ${costRmb}）` };
  return {
    ok: true,
    plan: { ids, quality, count: ids.length, costMoney, costRmb, items },
  };
}

// ── 合成 ──────────────────────────────────────────────────────────────────────

function mixEligibleItems(
  tables: GameTables,
  index: unknown,
  mixType: number,
): { raw: Record<string, unknown>; id: number }[] {
  const consume = tables.equipment.mix.consumes.find((row) => row.mixType === mixType);
  if (consume === undefined) return [];
  const requires = tables.equipment.mix.requires.filter((row) => consume.requireIds.includes(row.requireId));
  const out: { raw: Record<string, unknown>; id: number }[] = [];
  for (const raw of equipRecords(index)) {
    const type = num(raw.type, -1);
    const id = num(raw.id, -1);
    if (id < 0 || !(EQUIP_TYPES as readonly number[]).includes(type)) continue;
    if (flag(raw.state) || num(raw.state, 0) === 1) continue;
    const itemId = num(raw.sd_id, 0);
    const quality = num(raw.quality, 0);
    const match = requires.some(
      (row) => row.starId === quality && row.sortIds.includes(type) && row.itemIds.includes(itemId),
    );
    if (match) out.push({ raw, id });
  }
  out.sort(
    (left, right) =>
      num(left.raw.level, 0) - num(right.raw.level, 0) ||
      num(left.raw.quality, 0) - num(right.raw.quality, 0) ||
      left.id - right.id,
  );
  return out;
}

export function planMix(tables: GameTables, index: unknown, mixType: number): PlanResult<MixPlan> {
  const consume = tables.equipment.mix.consumes.find((row) => row.mixType === mixType);
  if (consume === undefined) return { ok: false, reason: `没有合成配方 #${mixType}` };
  const eligible = mixEligibleItems(tables, index, mixType);
  if (eligible.length < consume.costItemCount)
    return {
      ok: false,
      reason: `材料不足：需要 ${consume.costItemCount} 件，当前 ${eligible.length} 件`,
    };
  const { coins, diamonds } = coinsAndDiamonds(index);
  if (consume.costMoney > coins) return { ok: false, reason: `金币不足（需要 ${consume.costMoney}）` };
  if (consume.costRmb > diamonds) return { ok: false, reason: `钻石不足（需要 ${consume.costRmb}）` };
  const chosen = eligible.slice(0, consume.costItemCount);
  return {
    ok: true,
    plan: {
      mixType,
      ids: chosen.map((entry) => entry.id),
      refs: chosen.map((entry) => itemRefOf(entry.raw, 1)),
      costMoney: consume.costMoney,
      costRmb: consume.costRmb,
      result: consume.result,
    },
  };
}

// ── 道具转换 / 经验合并 ────────────────────────────────────────────────────────

export function planConvertExp(
  tables: GameTables,
  index: unknown,
  recipeId: number,
  requestedCount?: number,
): PlanResult<ConvertExpPlan> {
  const recipe = tables.equipment.convertExp.find((row) => row.id === recipeId);
  if (recipe === undefined) return { ok: false, reason: `没有转换配方 #${recipeId}` };
  const cost = recipe.cost[0];
  if (cost === undefined) return { ok: false, reason: '配置表里没有转换消耗' };
  const costNum = Math.max(1, cost[2]);
  const entries = candidateItemsFor(index, cost);
  const stock = totalUnits(entries);
  const conversions = Math.floor(stock / costNum);
  if (conversions <= 0) return { ok: false, reason: '材料不足' };
  const delLimit = num(rootOf(index).itemConvertDelLimit, 0);
  if (delimitedLimitBlocks(delLimit, costNum)) return { ok: false, reason: `超过单次转换道具数上限（${delLimit}）` };
  const limit = num(rootOf(index).itemConvertLimit, 0);
  const maxPerRequest = Math.max(
    1,
    Math.min(limit > 0 ? limit : conversions, delLimit > 0 ? Math.floor(delLimit / costNum) : conversions, conversions),
  );
  const count = Math.max(1, Math.min(requestedCount ?? maxPerRequest, maxPerRequest, conversions));
  const neededUnits = costNum * count;
  const { refs, picked } = pickUnits(entries, neededUnits);
  if (picked < neededUnits) return { ok: false, reason: '可消耗的材料不足' };
  const actualCount = Math.floor(picked / costNum);
  return {
    ok: true,
    plan: {
      recipeId,
      type: recipe.tabType,
      count: actualCount,
      items: [{ id: recipe.id, ids: refs }],
      refs,
      result: recipe.result,
    },
  };
}

export function planConvertExchange(
  tables: GameTables,
  index: unknown,
  convertId: number,
  requestedCount?: number,
): PlanResult<ConvertExchangePlan> {
  const row = tables.equipment.convert.find((entry) => entry.id === convertId);
  if (row === undefined) return { ok: false, reason: `没有转换配方 #${convertId}` };
  const condition = row.condition[0];
  if (condition === undefined) return { ok: false, reason: '配置表里没有转换条件' };
  const costNum = Math.max(1, condition[2]);
  const entries = candidateItemsFor(index, condition);
  const stock = totalUnits(entries);
  const maxCount = Math.floor(stock / costNum);
  if (maxCount <= 0) return { ok: false, reason: '材料不足' };
  const count = Math.max(1, Math.min(requestedCount ?? maxCount, maxCount));
  const neededUnits = costNum * count;
  const { refs, picked } = pickUnits(entries, neededUnits);
  if (picked < neededUnits) return { ok: false, reason: '可消耗的材料不足' };
  return {
    ok: true,
    plan: {
      convertId,
      type: ITEM_CONVERT_CONSTRUCT,
      count,
      items: [{ id: row.id, ids: refs }],
      refs,
      reward: row.reward,
    },
  };
}

/** 本地扣除一次转换请求消耗的材料（用于连续转换时计算下一批的库存）。 */
export function applyConvertExpConsume(index: unknown, plan: ConvertExpPlan): void {
  for (const ref of plan.refs) removeUnits(index, ref.id, ref.num);
}

export function applyConvertExchangeConsume(index: unknown, plan: ConvertExchangePlan): void {
  for (const ref of plan.refs) removeUnits(index, ref.id, ref.num);
}

/** 当前可执行的一键强化动作：能强化就返回下一步强化，否则检查是否应进阶。 */
export function planAutoUpgradeNext(
  tables: GameTables,
  index: unknown,
  targetId: number,
): { kind: 'upgrade'; plan: UpgradeStepPlan } | { kind: 'advance'; plan: AdvanceStepPlan } | { reason: string } {
  const upgrade = planUpgradeStep(tables, index, targetId);
  if (upgrade.ok) return { kind: 'upgrade', plan: upgrade.plan };
  const advance = planAdvanceStep(tables, index, targetId);
  if (advance.ok) return { kind: 'advance', plan: advance.plan };
  const raw = findEquip(index, targetId);
  const parsed = raw === undefined ? undefined : parseEquip(tables, raw);
  if (parsed !== undefined && parsed.level >= parsed.maxLevel && parsed.advance?.newQuality === -1) {
    return { reason: '已是最高等级与品质' };
  }
  if (parsed !== undefined && parsed.level < parsed.maxLevel) return { reason: upgrade.reason };
  return { reason: advance.reason || upgrade.reason };
}

/** 动作是否真的发送了请求后快照可以本地推算（强化 / 进阶 / 出售）；其余动作等服务器刷新。 */
export function actionNeedsReloadOnly(
  kind:
    | 'upgrade'
    | 'autoUpgrade'
    | 'advance'
    | 'sell'
    | 'split'
    | 'batchSplit'
    | 'mix'
    | 'convertExp'
    | 'convertExchange',
): boolean {
  return (
    kind === 'split' || kind === 'batchSplit' || kind === 'mix' || kind === 'convertExp' || kind === 'convertExchange'
  );
}
