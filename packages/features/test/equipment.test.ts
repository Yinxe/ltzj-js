import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAdvanceStep,
  applyConvertExpConsume,
  applySell,
  applyUpgradeStep,
  equipmentView,
  GAME_TABLES,
  planAdvanceStep,
  planAutoUpgradeNext,
  planBatchSplit,
  planConvertExchange,
  planConvertExp,
  planMix,
  planSell,
  planSplit,
  planUpgradeStep,
} from '../src/index.ts';

function extraRow(expMin = 2) {
  const row = GAME_TABLES.equipment.extras.find((entry) => entry.exp >= expMin);
  assert.ok(row);
  return row;
}

function makeExtra(id: number, expRow = extraRow()) {
  return { id, type: 6, sd_id: expRow.id, quality: expRow.star, level: expRow.min, count: 1 };
}

function makeEquip(overrides: Record<string, unknown>) {
  return {
    id: 1001,
    type: 0,
    sd_id: 0,
    quality: 200,
    level: 0,
    exp: 0,
    state: 0,
    ...overrides,
  };
}

test('equipmentView: 展示装备、强化材料与可操作状态', () => {
  const extra = extraRow();
  const index = {
    playerPo: { m1: 5000, m2: 100, pack_used: 2, pack_capability: 10 },
    equips: [makeEquip({ id: 1001, state: 1 })],
    items: [makeExtra(2001, extra)],
    itemConvertLimit: 40,
    itemConvertDelLimit: 150,
  };
  const view = equipmentView(GAME_TABLES, index, 1);
  assert.equal(view.equips.length, 1);
  const equip = view.equips[0]!;
  assert.equal(equip.name, '突击零式');
  assert.equal(equip.typeName, '战机');
  assert.equal(equip.equipped, true);
  assert.equal(equip.maxLevel, 24);
  assert.equal(equip.upgrade.available, true);
  assert.equal(equip.advance.available, false);
  assert.match(equip.advance.reason ?? '', /等级不足/);
  assert.equal(view.materials.length, 1);
  assert.equal(view.materials[0]?.worthExp, extra.exp);
  assert.equal(view.materials[0]?.count, 1);
  const sellableEquip = view.sellables.find((item) => item.kind === 'equip');
  assert.equal(sellableEquip?.sellable, false, '已装备的装备不能出售');
  assert.match(sellableEquip?.reason ?? '', /已装备/);
  assert.equal(view.pack.full, false);
});

test('equipmentView: 槽位、S 标识、等级排序与分解产物明细', () => {
  const splitRow = GAME_TABLES.equipment.splits.find(
    (row) => row.sortId === 0 && row.itemId === 0 && row.starId === 401,
  );
  assert.ok(splitRow);
  const index = {
    playerPo: { m1: 5000, m2: 100, pack_used: 4, pack_capability: 100 },
    equips: [
      makeEquip({ id: 1001, type: 0, sd_id: 0, quality: 200, level: 10, state: 1 }),
      makeEquip({ id: 1002, type: 0, sd_id: 0, quality: 300, level: 24, state: 0 }),
      // 战机 id4 是 S 装备（rarity === 1）
      makeEquip({ id: 1003, type: 0, sd_id: 4, quality: 200, level: 5, state: 0 }),
      makeEquip({ id: 1004, type: 0, sd_id: 0, quality: 401, level: splitRow.minLevel, state: 0 }),
    ],
    items: [],
  };
  const view = equipmentView(GAME_TABLES, index, 1);
  assert.equal(view.slots.length, 4);
  assert.equal(view.slots[0]?.equip?.id, 1001);
  assert.equal(view.slots[1]?.equip, null);
  assert.deepEqual(
    view.equips.map((equip) => equip.id),
    [1004, 1002, 1001, 1003],
    '按等级从高到低排序',
  );
  const sEquip = view.equips.find((equip) => equip.id === 1003);
  assert.equal(sEquip?.rarity, true);
  assert.ok((sEquip?.icon ?? '') !== '');
  const splitEquip = view.equips.find((equip) => equip.id === 1004);
  assert.equal(splitEquip?.qualityStep, 1);
  assert.equal(splitEquip?.split?.items.length, splitRow.items.length);
  assert.equal(splitEquip?.split?.items[0]?.quality, splitRow.items[0]?.[4]);
  assert.equal(splitEquip?.split?.items[0]?.level, splitRow.items[0]?.[3]);
  assert.ok((splitEquip?.split?.items[0]?.icon ?? '') !== '');
});

test('equipmentView: 最高品质显示 MAX 标识，战神装备带 mars 标识', () => {
  const index = {
    playerPo: { m1: 0, m2: 0, pack_used: 3, pack_capability: 10 },
    equips: [
      // 蓝色阶等级上限：还能继续进阶，不算最高品质
      makeEquip({ id: 1001, quality: 200, level: 24 }),
      // 最高品质 505（newQuality = -1）
      makeEquip({ id: 1002, quality: 505, level: 74 }),
      // 战神装备：item.marsId 命中 marsData.id
      makeEquip({ id: 1003, type: 0, sd_id: 1000, quality: 505, level: 70 }),
    ],
    items: [],
  };
  const view = equipmentView(GAME_TABLES, index, 1);
  const capped = view.equips.find((equip) => equip.id === 1001);
  assert.equal(capped?.levelMax, true);
  assert.equal(capped?.maxQuality, false);
  assert.equal(capped?.mars, false);
  const final = view.equips.find((equip) => equip.id === 1002);
  assert.equal(final?.maxQuality, true);
  assert.equal(final?.mars, false);
  const mars = view.equips.find((equip) => equip.id === 1003);
  assert.equal(mars?.mars, true);
  assert.match(mars?.name ?? '', /强袭斗士/);
});

test('planUpgradeStep: 溢出超过 60% 时拒绝强化，且不会把装备当材料', () => {
  const huge = GAME_TABLES.equipment.extras.find((entry) => entry.id === 15 && entry.star === 4 && entry.exp >= 100000);
  assert.ok(huge);
  const index = {
    playerPo: { m1: 50000, m2: 0, pack_used: 2, pack_capability: 10 },
    equips: [makeEquip({ id: 1001, quality: 200, level: 23, exp: 0 })],
    items: [
      { id: 2001, type: 6, sd_id: huge.id, quality: huge.star, level: huge.min, count: 1 },
      // 即使背包里混进装备行，也不能当成强化材料
      { id: 2002, type: 0, sd_id: 0, quality: 200, level: 23, exp: 0, state: 0, count: 1 },
    ],
  };
  const plan = planUpgradeStep(GAME_TABLES, index, 1001);
  assert.equal(plan.ok, false);
  assert.match(plan.reason ?? '', /溢出超过 60%/);
  const view = equipmentView(GAME_TABLES, index, 1);
  assert.equal(view.equips[0]?.upgrade.available, false);
  assert.match(view.equips[0]?.upgrade.reason ?? '', /溢出超过 60%/);
  // 去掉大经验包后，背包里那件“装备行”不应该被当成材料
  const noMaterial = planUpgradeStep(GAME_TABLES, { ...index, items: [index.items[1]!] }, 1001);
  assert.equal(noMaterial.ok, false);
  assert.match(noMaterial.reason ?? '', /没有可用的强化材料/);
});

test('planUpgradeStep: 大经验包会溢出时退回不溢出的小材料组合，并支持堆叠数量', () => {
  const small = extraRow();
  const huge = GAME_TABLES.equipment.extras.find((entry) => entry.id === 15 && entry.star === 4 && entry.exp >= 100000);
  assert.ok(huge);
  const stacked = {
    playerPo: { m1: 50000, m2: 0, pack_used: 2, pack_capability: 10 },
    equips: [makeEquip({ id: 1001, quality: 200, level: 23, exp: 0 })],
    items: [{ id: 2001, type: 6, sd_id: small.id, quality: small.star, level: small.min, count: 5 }],
  };
  const plan = planUpgradeStep(GAME_TABLES, stacked, 1001);
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  // 需要的经验很少，堆叠的同一材料按实际份数选 3 份（1234 × 3 = 3702，溢出 126）
  assert.equal(plan.plan.refs.length, 1);
  assert.equal(plan.plan.refs[0]?.num, 3);
  applyUpgradeStep(GAME_TABLES, stacked, 1001, plan.plan);
  assert.equal(stacked.items[0]?.count, 2);

  const mixed = {
    ...stacked,
    playerPo: { ...stacked.playerPo },
    equips: [makeEquip({ id: 1001, quality: 200, level: 23, exp: 0 })],
    items: [
      { id: 2001, type: 6, sd_id: small.id, quality: small.star, level: small.min, count: 2 },
      { id: 2002, type: 6, sd_id: huge.id, quality: huge.star, level: huge.min, count: 1 },
    ],
  };
  const safe = planUpgradeStep(GAME_TABLES, mixed, 1001);
  assert.equal(safe.ok, true);
  if (!safe.ok) return;
  // 大经验包会严重溢出，只选两个小材料（2468 < 3576，不溢出）
  assert.equal(safe.plan.exp, small.exp * 2);
  assert.equal(safe.plan.waste, 0);
});

test('planUpgradeStep: 按客户端降序自动选材，并模拟强到满级', () => {
  const extra = extraRow();
  const items = Array.from({ length: 40 }, (_, i) => makeExtra(2001 + i, extra));
  const originalCount = items.length;
  const index = {
    playerPo: { m1: 100000, m2: 0, pack_used: 41, pack_capability: 500 },
    equips: [makeEquip({ id: 1001, level: 0, exp: 0, quality: 200 })],
    items,
  };
  let steps = 0;
  let totalExp = 0;
  let totalWaste = 0;
  for (let guard = 0; guard < 100; guard++) {
    const plan = planUpgradeStep(GAME_TABLES, index, 1001);
    if (!plan.ok) {
      assert.equal(plan.reason, '等级已满');
      break;
    }
    assert.ok(plan.plan.refs.length >= 1 && plan.plan.refs.length <= 5, '每批最多 5 个材料');
    assert.ok(plan.plan.coin >= 0);
    totalExp += plan.plan.exp;
    totalWaste += plan.plan.waste;
    applyUpgradeStep(GAME_TABLES, index, 1001, plan.plan);
    steps += 1;
  }
  const equip = index.equips[0]!;
  assert.ok(steps >= 1);
  assert.equal(equip.level, 24);
  assert.equal(equip.exp, 0);
  const needed = GAME_TABLES.equipment.upgrade['1']!.filter((row) => row.level < 24).reduce(
    (sum, row) => sum + row.needsExp,
    0,
  );
  assert.ok(totalExp >= needed);
  assert.equal(totalWaste, totalExp - needed, '浪费只来自满级溢出');
  assert.ok(totalWaste / needed < 0.1, `溢出很小：${totalWaste}/${needed}`);
  assert.ok(index.items.length < originalCount, '消耗了材料');
  assert.ok(Number(index.playerPo.m1) < 100000, '扣除了金币');
});

test('planAdvanceStep: 满级后用特殊材料进阶，并保留品质/等级变化', () => {
  const advance = GAME_TABLES.equipment.advance.find((row) => row.evolution === 1 && row.quality === 200);
  assert.ok(advance);
  const index = {
    playerPo: { m1: 5000, m2: 0, pack_used: 5, pack_capability: 500 },
    equips: [makeEquip({ id: 1001, level: 24, exp: 0, quality: 200, state: 1 })],
    items: advance.specialConsume.map(([type, id, num, level, star], i) => ({
      id: 3001 + i,
      type,
      sd_id: id,
      quality: star,
      level,
      count: num,
    })),
  };
  const plan = planAdvanceStep(GAME_TABLES, index, 1001);
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.plan.coin, advance.needsM1);
  assert.equal(plan.plan.refs.length, advance.specialConsume.length);
  applyAdvanceStep(GAME_TABLES, index, 1001, plan.plan);
  const equip = index.equips[0]!;
  assert.equal(equip.quality, advance.newQuality);
  assert.equal(equip.level, advance.needsLevel);
  assert.equal(equip.exp, 0);
  assert.equal(index.items.length, 0);
  assert.equal(index.playerPo.m1, 5000 - advance.needsM1);
});

test('planAdvanceStep: 同名装备进阶与材料不足的原因', () => {
  const advance = GAME_TABLES.equipment.advance.find((row) => row.evolution === 1 && row.quality === 400);
  assert.ok(advance);
  assert.ok(advance.materialCnt > 0);
  const base = {
    playerPo: { m1: 5000, m2: 0, pack_used: 2, pack_capability: 500 },
    equips: [
      makeEquip({ id: 1001, quality: 400, level: advance.needsLevel, exp: 0 }),
      makeEquip({ id: 1002, quality: 400, level: 0, exp: 0 }),
    ],
    items: [],
  };
  const plan = planAdvanceStep(GAME_TABLES, base, 1001);
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.deepEqual(
    plan.plan.refs.map((ref) => ref.id),
    [1002],
  );
  assert.equal(plan.plan.nextQuality, advance.newQuality);
  const missing = planAdvanceStep(GAME_TABLES, { ...base, equips: [base.equips[0]] }, 1001);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.reason, /缺少同名装备/);
});

test('planSell: 出售消耗品并拒绝已装备装备', () => {
  const extra = extraRow();
  const index = {
    playerPo: { m1: 100, m2: 0 },
    equips: [makeEquip({ id: 1001, state: 1 }), makeEquip({ id: 1002, state: 0 })],
    items: [makeExtra(2001, extra)],
  };
  const sellExtra = planSell(GAME_TABLES, index, [2001]);
  assert.equal(sellExtra.ok, true);
  if (sellExtra.ok) {
    assert.equal(sellExtra.plan.coin, extra.sale);
    assert.deepEqual(sellExtra.plan.ids, [2001]);
    applySell(index, sellExtra.plan);
    assert.equal(index.items.length, 0);
    assert.equal(index.playerPo.m1, 100 + extra.sale);
  }
  const refused = planSell(GAME_TABLES, index, [1001]);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.reason, /已装备/);
  const equipSell = planSell(GAME_TABLES, index, [1002]);
  assert.equal(equipSell.ok, true);
  if (equipSell.ok) assert.ok(equipSell.plan.coin > 0);
});

test('planSplit / planBatchSplit: 单件与同品质批量分解', () => {
  const splitRow = GAME_TABLES.equipment.splits.find(
    (row) => row.sortId === 0 && row.itemId === 0 && row.starId === 401,
  );
  assert.ok(splitRow);
  const index = {
    playerPo: { m1: 10_000, m2: 0 },
    equips: [
      makeEquip({ id: 1001, quality: 401, level: splitRow.minLevel }),
      makeEquip({ id: 1002, quality: 401, level: splitRow.minLevel }),
      makeEquip({ id: 1003, quality: 402, level: 49 }),
    ],
    items: [],
  };
  const single = planSplit(GAME_TABLES, index, 1001);
  assert.equal(single.ok, true);
  if (single.ok) {
    assert.equal(single.plan.costMoney, splitRow.costMoney);
    assert.deepEqual(single.plan.items, splitRow.items);
  }
  const batch = planBatchSplit(GAME_TABLES, index, [1001, 1002]);
  assert.equal(batch.ok, true);
  if (batch.ok) {
    assert.equal(batch.plan.count, 2);
    assert.equal(batch.plan.costMoney, splitRow.costMoney * 2);
  }
  const mixed = planBatchSplit(GAME_TABLES, index, [1001, 1003]);
  assert.equal(mixed.ok, false);
  if (!mixed.ok) assert.match(mixed.reason, /同一品质/);
  const equipped = planSplit(
    GAME_TABLES,
    { ...index, equips: [makeEquip({ id: 1001, quality: 401, level: splitRow.minLevel, state: 1 })] },
    1001,
  );
  assert.equal(equipped.ok, false);
  if (!equipped.ok) assert.match(equipped.reason, /已装备/);
});

test('planMix: 自动选 5 件同品质且未装备的装备', () => {
  const recipe = GAME_TABLES.equipment.mix.consumes.find((row) => row.mixType === 1);
  assert.ok(recipe);
  const equips = Array.from({ length: 5 }, (_, i) => makeEquip({ id: 1001 + i, quality: 200, level: i, state: 0 }));
  const index = { playerPo: { m1: 5000, m2: 100 }, equips, items: [] };
  const plan = planMix(GAME_TABLES, index, 1);
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.equal(plan.plan.ids.length, recipe.costItemCount);
    assert.equal(plan.plan.costMoney, recipe.costMoney);
    assert.deepEqual(plan.plan.ids, [1001, 1002, 1003, 1004, 1005]);
  }
  const short = planMix(GAME_TABLES, { ...index, equips: equips.slice(0, 4) }, 1);
  assert.equal(short.ok, false);
  if (!short.ok) assert.match(short.reason, /材料不足/);
});

test('planConvertExp / planConvertExchange: 按库存与单次上限生成转换请求', () => {
  const recipe = GAME_TABLES.equipment.convertExp.find((row) => row.tabType === 0 && row.cost[0]?.[1] === 13);
  assert.ok(recipe);
  const cost = recipe.cost[0]!;
  const items = Array.from({ length: cost[2] * 3 }, (_, i) => ({
    id: 4001 + i,
    type: cost[0],
    sd_id: cost[1],
    quality: cost[4],
    level: cost[3],
    count: 1,
  }));
  const index = {
    playerPo: { m1: 100, m2: 0 },
    equips: [],
    items,
    itemConvertLimit: 1,
    itemConvertDelLimit: 150,
  };
  const plan = planConvertExp(GAME_TABLES, index, recipe.id);
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.equal(plan.plan.type, 0);
    assert.equal(plan.plan.count, 1, 'itemConvertLimit = 1');
    assert.equal(plan.plan.refs.length, cost[2]);
    assert.equal(plan.plan.items[0]?.id, recipe.id);
    applyConvertExpConsume(index, plan.plan);
    assert.equal(index.items.length, cost[2] * 2);
  }
  const exchange = GAME_TABLES.equipment.convert[0];
  assert.ok(exchange);
  const condition = exchange.condition[0]!;
  const exchangeIndex = {
    playerPo: { m1: 0, m2: 0 },
    equips: [],
    items: [
      {
        id: 5001,
        type: condition[0],
        sd_id: condition[1],
        quality: condition[4],
        level: condition[3],
        count: 3,
      },
    ],
  };
  const planExchange = planConvertExchange(GAME_TABLES, exchangeIndex, exchange.id);
  assert.equal(planExchange.ok, true);
  if (planExchange.ok) {
    assert.equal(planExchange.plan.type, 2);
    assert.equal(planExchange.plan.count, 3);
    assert.equal(planExchange.plan.refs[0]?.num, 3);
  }
});

test('planAutoUpgradeNext: 满级后返回进阶步骤', () => {
  const extra = extraRow();
  const advance = GAME_TABLES.equipment.advance.find((row) => row.evolution === 1 && row.quality === 200);
  assert.ok(advance);
  const index = {
    playerPo: { m1: 5000, m2: 0 },
    equips: [makeEquip({ id: 1001, level: 24, exp: 0, quality: 200 })],
    items: advance.specialConsume.map(([type, id, num, level, star], i) => ({
      id: 3001 + i,
      type,
      sd_id: id,
      quality: star,
      level,
      count: num,
    })),
  };
  const next = planAutoUpgradeNext(GAME_TABLES, index, 1001);
  assert.equal('kind' in next, true);
  if ('kind' in next) assert.equal(next.kind, 'advance');
  void extra;
});
