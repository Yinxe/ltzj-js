#!/usr/bin/env node
/**
 * 从游戏的二进制配置中挑出领取校验所需的配置表，输出为 TypeScript。
 *
 *   node scripts/config/extract.mjs [--bundle INDEX.JS] [--resources DIR]... [--out FILE] [--json FILE] [--catalog FILE]
 *
 * 读取解密后的主 bundle（`Config.ts` 的类布局、枚举）和 `resources`
 * bundle：组合的 `config/auto` 和 `config/stage_infos`，以及 `cfg_reward_activity` 和
 * `cfg_util_remote`。热更新只包含它改过的文件，因此按顺序搜索这些目录——
 * 未给出 `--resources` 时先搜索 `hot-update/current.json` 中的目录，再回落到
 * `scripts/config/base-resources`（压缩的最小基线）和 APK 的
 * bundle（`apk-extract/assets/assets/resources`）。写入
 * `packages/features/src/generated/game-tables.ts`：
 *
 *   stages        剧情和英雄模式下每个关卡的子关卡（`StageData.subStageNum`）
 *   systemUnlock  `cfg_system-unlock_data`：每个功能解锁所需的关卡进度
 *   actionAwards  `cfg_action-award_data`：每个动作奖励的类型和参数
 *   rewards       奖励中心表：任务、成就、活动
 *   util          `cfg_util_remote`：`MarsFunctionAvaliable`
 *   store         商城：每日免费商品（`cfg_store_free`，观看广告后领取）、礼包页的
 *                 限时礼包（`cfg_store_period`）以及它们指向的商品（`cfg_store_data`）
 *   funds         `cfg_fund_data`：按 `FundType` 分类的商店基金阶段
 *   treasureAd    `cfg_shop_explore`：寻宝箱子的单次抽取及其免费（广告）冷却
 *   starShop      `cfg_s-equip-shop_product`：不消耗任何资源的星辉兑换项
 *   idle          `cfg_idle-bonus_value`，按 `IdleBonusValueType` 分类
 *   privilege     `cfg_privilege-card_data` + `cfg_privilege-card_privilege`：卡片提供的权益
 *   decade        十年集结：预置弹幕和邀请次数（`decadeUniteInviteData`）
 *   activities    首页请求的时间窗口：`moonBonusActivity`、`festivalSignBonusData`、
 *                 `fundMonthlyValue`（基金阶段）、`multiTowerFundActivity`
 *   guild         战队 boss / 贡献表（`cfg_guild_constant`、`cfg_guild_contribute`、
 *                 `cfg_guild_boss*`、`cfg_guild_level`）以及来自 `cfg_client_init_data` 的扫荡券
 *   soloTower     `cfg_solo-tower_constant`：每日门票物品及其持有上限；
 *                 `stage_solo_tower_0_stage-info_solo-tower`：各阶逐星补给的奖励
 *   energy        每日体力购买与广告领取：`cfg_shop_effect` 的体力行、`cfg_item_drug`
 *                 的体力数值、`cfg_vip_data` 的每日购买次数加成以及 `cfg_util_data` 的体力上限
 *   friendEnergy  好友体力：`cfg_util_data` / `cfg_util_remote` 中的每日领取/赠送次数与体力数值
 *   signs         签到奖励：`cfg_newbie-bonus_data`（新手 7 日签到）、`cfg_daily-bonus_data`
 *                 （每日累计签到）与 `cfg_daily-bonus_total`（累计天数宝箱）
 *   itemNames     道具名称：`cfg_item-cfg_attr` 的类型名，以及各 `item<Type>Data` 表的名称行
 *   equipment     装备强化 / 进阶 / 分解 / 合成 / 道具转换规则表
 *
 * 这里不访问任何服务器。热更新后再次运行（见 `scripts/hotupdate/apply.mjs`）。
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { findAsset, indexBundle, iterateCombined, readConfigDecls, readEnums, TableReader } from './decode.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const flags = { resources: [] };
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const eq = key.indexOf('=');
    if (eq >= 0) flags[key.slice(0, eq)] = key.slice(eq + 1);
    else if (i + 1 < argv.length) {
      // --resources 可以指定多个 bundle，按顺序搜索
      if (key === 'resources') flags.resources.push(argv[++i]);
      else flags[key] = argv[++i];
    } else flags[key] = true;
  }
  return flags;
}

/** `hot-update/current.json` 指定解密后的 bundle 以及已应用更新的目录。 */
function currentUpdate() {
  const file = path.join(ROOT, 'hot-update/current.json');
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, 'utf8'));
}

function defaultBundle() {
  const update = currentUpdate();
  if (update?.bundle && existsSync(path.join(ROOT, update.bundle))) return path.join(ROOT, update.bundle);
  const apk = path.join(ROOT, 'apk-decrypt/assets/assets/main');
  const name = existsSync(apk) ? readdirSafe(apk).find((f) => /^index\.[0-9a-f]+\.js$/.test(f)) : undefined;
  if (name === undefined)
    throw new Error('no decrypted main bundle: run scripts/decrypt/jsc_all.mjs or scripts/hotupdate/apply.mjs first');
  return path.join(apk, name);
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function defaultResources() {
  const update = currentUpdate();
  return update?.dir ? [path.join(ROOT, update.dir, 'assets/resources')] : [];
}

/** `rewardStr`（"type,id,star,level,num;…"）转换为 `[type, id, num, level, star]`，与 `itemRef` 使用的顺序一致。 */
const rewardStrItems = (text) =>
  String(text ?? '')
    .split(';')
    .filter((part) => part.trim() !== '')
    .map((part) => {
      const parts = part.split(',').map((piece) => Number.parseInt(piece.trim(), 10));
      return parts.length >= 5 && parts.every(Number.isFinite)
        ? [parts[0], parts[1], parts[4], parts[3], parts[2]]
        : undefined;
    })
    .filter((ref) => ref !== undefined);

/** 选项列表中的第一个 optionId，若档位只有固定奖励则为 0。 */
const optionIdOf = (items) => {
  for (const item of Array.isArray(items) ? items : [])
    if (item && Number(item.optionId) > 0) return Number(item.optionId);
  return 0;
};

/** 战令等级行，与控制器展示的一致：阈值以及三档奖励。 */
function passLevelRow(row) {
  const level = {
    id: row.id,
    progress: row.progress ?? row.cond ?? 0,
    free: itemRefs(row.freeReward ?? row.freeBonus),
    ordinary: itemRefs(row.ordinaryReward ?? row.bonus ?? []),
    advanced: itemRefs(row.advancedReward),
  };
  const freeOption = optionIdOf(row.freeOptionReward);
  const ordinaryOption = optionIdOf(row.ordinaryOptionReward ?? row.optionReward);
  const advancedOption = optionIdOf(row.advancedOptionReward);
  if (freeOption > 0) level.freeOption = freeOption;
  if (ordinaryOption > 0) level.ordinaryOption = ordinaryOption;
  if (advancedOption > 0) level.advancedOption = advancedOption;
  return level;
}

/** 每个成员一行的 JSON；基本类型数组保持在一行。 */
function format(value, indent = '') {
  const pad = `${indent} `;
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item !== 'object'))
      return `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
    return `[\n${value.map((item) => pad + format(item, pad)).join(',\n')}\n${indent}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    return `{\n${entries.map(([key, item]) => `${pad}${JSON.stringify(key)}: ${format(item, pad)}`).join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}

const stripTags = (text) =>
  String(text ?? '')
    .replace(/<[^>]*>/g, '')
    .trim();

/** 配置行的奖励，表示为 `[type, id, num, level, star]`，`BagItem.create` 使用的顺序。 */
const itemRef = (item) => {
  if (item === null || typeof item !== 'object') return undefined;
  return [item.type, item.id, item.num, item.level ?? 0, item.star ?? 0];
};
const itemRefs = (items) => (Array.isArray(items) ? items.map(itemRef).filter((ref) => ref !== undefined) : []);
/** `specialConsume` / `splitBagItems` / `resultStr` 的 `"sort,id,star,level,num;..."` 格式 → `ItemRef` 列表。 */
const itemRefsFromString = (text, aggregate = true) => {
  const out = [];
  for (const part of String(text ?? '').split(';')) {
    const fields = part.split(',').map((piece) => Number.parseInt(piece.trim(), 10));
    if (fields.length < 5 || !fields.every(Number.isFinite)) continue;
    const [sortId, itemId, star, level, num] = fields;
    if (aggregate) out.push([sortId, itemId, num, level, star]);
    else for (let count = 0; count < num; count++) out.push([sortId, itemId, 1, level, star]);
  }
  return out;
};
const numberList = (text) =>
  String(text ?? '')
    .split(',')
    .map((piece) => piece.trim())
    .filter((piece) => piece !== '')
    .map((piece) => Number.parseInt(piece, 10))
    .filter((value) => Number.isFinite(value));

/** 关卡 `prizeParams`（`{ typeID, itemID, star, level }`）→ 展示用的 `ItemRef`（数量 1）。 */
const prizeRefs = (items) =>
  (Array.isArray(items) ? items : []).map((item) => [
    Number(item.typeID ?? 0),
    Number(item.itemID ?? 0),
    1,
    Number(item.level ?? 0),
    Number(item.star ?? 0),
  ]);

/** 一个关卡的子关卡行：名字、类型、每日次数、体力消耗与掉落。 */
function stageSubRow(row, index) {
  return {
    subId: row?.subID ?? index,
    name: stripTags(row?.stageName),
    type: row?.stageType ?? 0,
    limit: row?.limitNum ?? 0,
    energy: row?.energyCost ?? 0,
    drops: prizeRefs(row?.prizeParams),
  };
}

/**
 * 一个配置资源的 `[name, blob, asset]` 三元组。组合文件（`config/auto`、`config/stage_infos`）
 * 打包多张表；其他资源都是单张表。
 */
function* tablesOf(bundles, assetPath, combined = false) {
  const asset = findAsset(bundles, assetPath);
  if (asset === undefined) throw new Error(`${assetPath} is in none of the resources bundles`);
  const raw = readFileSync(asset.file);
  const buffer = asset.file.endsWith('.gz') ? gunzipSync(raw) : raw;
  if (combined) {
    for (const [name, blob] of iterateCombined(buffer)) yield [name, blob, asset];
    return;
  }
  const match = /^cfg_(.+?)(?:-string)?$/.exec(path.basename(assetPath));
  yield [match?.[1] ?? path.basename(assetPath), buffer, asset];
}

function stageStructure(bundles, reader, mode) {
  const stages = { ids: [], subStages: {}, info: {} };
  let infoAsset;
  for (const [name, blob, asset] of tablesOf(bundles, 'config/stage_infos', true)) {
    const prefix = `stage_${mode}_`;
    if (!name.startsWith(prefix)) continue;
    if (name === `${prefix}info_data`) {
      infoAsset = asset;
      stages.ids = reader.read(blob).map((row) => row.stageID);
    } else if (name.endsWith('_stage-info_data')) {
      const id = Number(name.slice(prefix.length).split('_')[0]);
      const table = reader.read(blob);
      const list = rows(table);
      stages.subStages[id] = list.length;
      stages.info[id] = list.map(stageSubRow);
    }
  }
  if (stages.ids.length === 0) throw new Error(`stage_${mode}_info_data is not in config/stage_infos`);
  return { stages, asset: infoAsset };
}

/** 活动关卡（Period）：3 个活动关（陨石陷阱/激光迷宫/导弹猎场）× 4 个难度。 */
function periodTables(bundles, reader) {
  const names = new Map();
  let infoAsset;
  for (const [name, blob, asset] of tablesOf(bundles, 'config/stage_infos', true)) {
    if (name === 'stage_period_info_data') {
      infoAsset = asset;
      for (const row of rows(reader.read(blob))) names.set(Number(row.stageID), stripTags(row.stageName));
    }
  }
  const subs = new Map();
  for (const [name, blob] of tablesOf(bundles, 'config/stage_infos', true)) {
    const match = /^stage_period_(\d+)_stage-info_data$/.exec(name);
    if (match) subs.set(Number(match[1]), rows(reader.read(blob)).map(stageSubRow));
  }
  const ids = [...new Set([...names.keys(), ...subs.keys()])].sort((left, right) => left - right);
  return {
    stages: ids.map((id) => ({
      id,
      name: names.get(id) ?? `活动关卡 ${id + 1}`,
      subs: subs.get(id) ?? [],
    })),
    asset: infoAsset,
  };
}

/** BOSS 模式：4 个大关（战机/装甲/副武器/僚机）× 5 个难度，含每次消耗的金币与掉落。 */
function bossTables(bundles, reader) {
  const names = new Map();
  let infoAsset;
  for (const [name, blob, asset] of tablesOf(bundles, 'config/stage_infos', true)) {
    if (name === 'stage_boss_info_data') {
      infoAsset = asset;
      for (const row of rows(reader.read(blob))) names.set(Number(row.stageID), stripTags(row.stageName));
    }
  }
  const subs = new Map();
  const bosses = new Map();
  for (const [name, blob] of tablesOf(bundles, 'config/stage_infos', true)) {
    let match = /^stage_boss_(\d+)_stage-info_data$/.exec(name);
    if (match) {
      subs.set(Number(match[1]), rows(reader.read(blob)).map(stageSubRow));
      continue;
    }
    match = /^stage_boss_(\d+)_boss-info_data$/.exec(name);
    if (match) {
      const map = new Map();
      for (const [index, row] of rows(reader.read(blob)).entries()) {
        const subId = Number(row?.subID ?? index);
        map.set(subId, { bossId: Number(row?.bossID ?? subId), prize: Number(row?.prize ?? 0) });
      }
      bosses.set(Number(match[1]), map);
    }
  }
  const ids = [...new Set([...names.keys(), ...subs.keys()])].sort((left, right) => left - right);
  return {
    stages: ids.map((id) => {
      const bossMap = bosses.get(id) ?? new Map();
      return {
        id,
        name: names.get(id) ?? `BOSS ${id + 1}`,
        subs: (subs.get(id) ?? []).map((sub) => {
          const boss = bossMap.get(sub.subId);
          return { ...sub, bossId: boss?.bossId ?? sub.subId, prize: boss?.prize ?? 0 };
        }),
      };
    }),
    asset: infoAsset,
  };
}

/** `cfg_store_data` 按 id 索引的行，仅包含免费商品和礼包指向的商店。 */
function storeGoods(table, referencing) {
  const storeIds = new Set(referencing.map((row) => row.storeId));
  return Object.fromEntries(
    rows(table)
      .filter((row) => storeIds.has(row.id))
      .map((row) => [
        row.id,
        {
          name: row.name ?? '',
          priceType: row.priceType,
          priceParam: String(row.priceParam ?? ''),
          goods: itemRefs(row.goods),
        },
      ]),
  );
}

/** `cfg_client_init_data` 中某个 `type` 行的 `value`。 */
const initValue = (table, type) => String(rows(table).find((row) => row.type === type)?.value ?? '');

/** 客户端初始数据里 `"sortId,itemId,star,level"` 形式的道具。 */
function shopItemFromInit(text) {
  const parts = String(text ?? '')
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10));
  return parts.length >= 4 && parts.every(Number.isFinite)
    ? { sortId: parts[0], itemId: parts[1], star: parts[2], level: parts[3] }
    : undefined;
}

/** 与 `ShopMgrImpl.getEffectDetail` 一样，按 sortId / itemId / star / level 找 `cfg_shop_effect` 行。 */
function shopEffectFor(table, item) {
  if (item === undefined) return null;
  const row = rows(table).find((entry) => {
    const target = entry.shopItem;
    return (
      target !== undefined &&
      target.sortId === item.sortId &&
      target.itemId === item.itemId &&
      target.star === item.star &&
      (target.level ?? 0) === item.level
    );
  });
  if (row === undefined) return null;
  return {
    prize: row.prize ?? 0,
    prizeType: row.type ?? 0,
    time: row.time ?? 0,
    num: row.num ?? 0,
    shopItem: {
      sortId: row.shopItem.sortId,
      itemId: row.shopItem.itemId,
      star: row.shopItem.star,
      level: row.shopItem.level ?? 0,
    },
  };
}

/** `VipMgr.getValueInVipDataWithLevelAndType`：每个等级直接读该行 `BuyEnergyTimesAdd`。 */
function vipBuyTimes(table) {
  return Object.fromEntries(
    rows(table).map((row) => [row.level, rows(row.vipRightData).find((right) => right.type === 5)?.value ?? 0]),
  );
}

/** 签到奖励配置表：`dayId` 与奖励；`daily-bonus_total` 只保留带奖励的宝箱行。 */
function signRewards(table, nonEmpty = false) {
  const rowsOut = rows(table)
    .map((row) => ({ day: row.dayId, rewards: itemRefs(row.bonus) }))
    .filter((row) => Number.isFinite(row.day))
    .sort((left, right) => left.day - right.day);
  return nonEmpty ? rowsOut.filter((row) => row.rewards.length > 0) : rowsOut;
}

/** `StoreMgr.getStoreFundPayDatas`：每个 `FundType` 的阶段；玩家能领取什么由服务器决定。 */
function fundPhases(tables) {
  return Object.fromEntries(
    Object.keys(tables.fundData).map((type) => [
      type,
      (tables.fundData[type] ?? []).map((phase) => ({
        phaseId: phase.phaseId,
        name: phase.name ?? '',
      })),
    ]),
  );
}

function rows(table) {
  return Array.isArray(table) ? table : Object.values(table ?? {});
}

function rewardRows(table) {
  const rows = {};
  for (const row of Array.isArray(table) ? table : Object.values(table)) {
    rows[row.id] = {
      name: stripTags(row.name),
      desc: stripTags(row.desc),
      max: row.maxNum,
      front: row.frontIdList ?? [],
      clean: row.isClean ?? 0,
      cycle: row.isCycle ?? 0,
      sort: row.sortLevel,
      type: row.type,
      vip: row.vipLevel ?? 0,
      rewards: rewardStrItems(row.rewardStr),
      ...(row.beginTimeStr === undefined ? {} : { begin: row.beginTimeStr, end: row.endTimeStr }),
    };
  }
  return rows;
}

const main = () => {
  const flags = parseArgs(process.argv.slice(2));
  const bundlePath = flags.bundle ?? defaultBundle();
  // 热更新只包含它改过的内容：不存在的部分依次回落到仓库自带的最小配置基线、APK 的 bundle
  const baseResources = path.join(ROOT, 'scripts/config/base-resources');
  const apkResources = path.join(ROOT, 'apk-extract/assets/assets/resources');
  const given = flags.resources.length > 0 ? flags.resources : defaultResources();
  const resourceDirs = [...new Set([...given, baseResources, apkResources])];
  const out = flags.out ?? path.join(ROOT, 'packages/features/src/generated/game-tables.ts');
  const bundles = resourceDirs.map((dir) => indexBundle(path.resolve(ROOT, dir)));
  const decls = readConfigDecls(bundlePath);
  const reader = new TableReader(decls);
  /** `name → id` 枚举的 `{ id: name }`。 */
  const byId = (entries) => Object.fromEntries(Object.entries(entries).map(([name, id]) => [id, name]));
  const systemUnlockNames = byId(readEnums(bundlePath, 'CloverEnums.ts').SystemUnlock ?? {});
  const actionAwardNames = byId(readEnums(bundlePath, 'ActionAward.ts').ActionAwardIdType ?? {});
  const actionAwardTypeNames = byId(readEnums(bundlePath, 'ActionAward.ts').ActionAwardType ?? {});
  // 该构建的枚举中 type 6 没有名字；它唯一的一行（actionId 11）是 `StarDomainDailyFuel`
  actionAwardTypeNames[6] ??= 'StarDomainDailyFuel';

  const tableNames = [
    'actionAwardData',
    'systemUnlockData',
    'taskRewardData',
    'achievementRewardData',
    'storeFree',
    'storeData',
    'storePeriod',
    'fundData',
    'shopTreasureHuntData',
    'sEquipShopProduct',
    'idleBonusValue',
    'privilegeCardData',
    'privilegeCardPrivilege',
    'decadeUniteDanmakuData',
    'decadeUniteInviteData',
    'moonBonusActivity',
    'festivalSignBonusData',
    'fundMonthlyValue',
    'multiTowerFundActivity',
    'dailyTaskData',
    'dailyTaskStageData',
    'fundMonthlyData',
    'fundDailyValue',
    'fundDailyReward',
    'threeBodyFuelFundConfig',
    'threeBodyFuelFundLevel',
    'catchUpFundValue',
    'catchUpFundData',
    'catchUpFundRewardData',
    'multiTowerFundLevelData',
    'multiTowerFundRewardData',
    'guildConstantConfig',
    'guildContributeConfigData',
    'guildBossDailyRewardConfigData',
    'guildBossStageRewardConfigData',
    'guildBossConfigData',
    'guildLevelConfig',
    'rawClientInitData',
    'soloTowerConstant',
    'soloTowerData',
    'shopEffectData',
    'itemDrugData',
    'vipData',
    'utilData',
    'newbieBonusData',
    'dailyBonusData',
    'dailyBonusTotal',
    'battleOptionPrizeData',
    'itemCfgAttrData',
    'itemArmorData',
    'itemBoxData',
    'itemDrugData',
    'itemEngineData',
    'itemEngineSkinData',
    'itemExpandData',
    'itemExtraData',
    'itemGiftData',
    'itemKeyData',
    'itemLootData',
    'itemMaterialData',
    'itemModuleBoxData',
    'itemMoneyData',
    'itemPilotData',
    'itemPropData',
    'itemProtosparData',
    'itemReadyData',
    'itemUltimateWeaponData',
    'itemUltimateWeaponModuleData',
    'itemWeaponData',
    'itemWeaponSkinData',
    'itemWheelData',
    'itemWingmanData',
    'itemWingmanSkinData',
    'itemCfgUpgradeData',
    'itemCfgAdvanceData',
    'itemSplitData',
    'itemSplitBatchSelect',
    'itemMixConsumeData',
    'itemMixRequireData',
    'itemConvertExpData',
    'itemConvertData',
    'marsData',
  ];
  const wanted = new Set(tableNames);
  const tables = Object.fromEntries(tableNames.map((name) => [name, undefined]));
  let autoAsset;
  for (const [name, blob, asset] of tablesOf(bundles, 'config/auto', true)) {
    autoAsset ??= asset;
    const property = decls.paths.get(name);
    if (!wanted.has(property) || tables[property] !== undefined) continue;
    tables[property] = reader.read(blob);
  }
  const activity = [...tablesOf(bundles, 'config/cfg_reward_activity')].map(([, blob]) => reader.read(blob))[0];
  const remoteUtil = [...tablesOf(bundles, 'config/cfg_util_remote')].map(([, blob]) => reader.read(blob))[0];
  /** `UtilMgr.getUtilValue`：`cfg_util_remote` 覆盖 `cfg_util_data`。 */
  const utilValue = (id) => {
    const remote = rows(remoteUtil).find((row) => row.id === id)?.value;
    if (remote !== undefined) return Number(remote) || 0;
    return Number(rows(tables.utilData).find((row) => row.id === id)?.value) || 0;
  };
  const normal = stageStructure(bundles, reader, 'normal');
  const hero = stageStructure(bundles, reader, 'hero');
  const boss = bossTables(bundles, reader);
  const period = periodTables(bundles, reader);
  const initOf = (type) => String(rows(tables.rawClientInitData).find((row) => Number(row.type) === type)?.value ?? '');
  const normalSubCounts = normal.stages.ids.map((id) => normal.stages.subStages[id] ?? 0);
  /** `bossModeUnlocks`（`"<stage>-<sub>,..."`）→ 解锁所需的“关卡 N”。 */
  const unlockLevelOf = (pair) => {
    const [stageText, subText] = String(pair).split('-');
    const stageId = Number.parseInt(stageText ?? '', 10);
    const subId = Number.parseInt(subText ?? '', 10);
    if (!Number.isFinite(stageId) || !Number.isFinite(subId)) return 999;
    let total = 0;
    for (let index = 0; index < stageId && index < normalSubCounts.length; index++) total += normalSubCounts[index];
    return total + subId + 1;
  };
  const bossUnlocks = initOf(52)
    .split(';')
    .filter((part) => part.trim() !== '')
    .map((entry) =>
      entry
        .split(',')
        .filter((pair) => pair.trim() !== '')
        .map((pair) => unlockLevelOf(pair.trim())),
    );
  const bossWeekly = initOf(118)
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isFinite(value));
  const periodUnlocks = initOf(62)
    .split(';')
    .filter((part) => part.trim() !== '')
    .map((entry) =>
      entry
        .split(',')
        .filter((pair) => pair.trim() !== '')
        .map((pair) => unlockLevelOf(pair.trim())),
    );
  const missing = Object.entries(tables)
    .filter(([, table]) => table === undefined)
    .map(([name]) => name);
  if (missing.length > 0) throw new Error(`config/auto has no ${missing.join(', ')}`);
  if (activity === undefined || remoteUtil === undefined)
    throw new Error('cfg_reward_activity or cfg_util_remote not found');

  const marsUtil = rows(remoteUtil).find((row) => row.id === 34);
  const catalogFile =
    typeof flags.catalog === 'string'
      ? path.resolve(ROOT, flags.catalog)
      : path.join(ROOT, 'packages/protocol/data/api.json');
  const version = JSON.parse(readFileSync(catalogFile, 'utf8')).constants;

  // 道具名称表：itemCfgAttrData 决定 ItemType → 表名，行顺序与客户端 NItemData.getItemData 的查找一致。
  const itemTypes = Object.fromEntries(
    rows(tables.itemCfgAttrData).map((row) => [String(row.id), String(row.cName ?? row.name ?? '')]),
  );
  const itemCaps = Object.fromEntries(
    rows(tables.itemCfgAttrData).map((row) => [
      String(row.id),
      {
        sell: row.canSell === true,
        use: row.canUse === true,
        upgrade: row.canUpgrade === true,
        advance: row.canAdvance === true,
        stack: row.canStack === true,
      },
    ]),
  );
  const capitalize = (text) => String(text ?? '').replace(/^./, (ch) => ch.toUpperCase());
  // 战神装备：客户端 NItemData.setMarsID 用 item.marsId 对照 marsData.id，命中即为战神装备。
  const marsIds = new Set(rows(tables.marsData).map((row) => Number(row.id ?? -1)));
  const itemNames = Object.fromEntries(
    rows(tables.itemCfgAttrData)
      .map((row) => {
        const table = tables[`item${capitalize(row.name)}Data`];
        const entries = rows(table)
          .map((item) => [
            item.id,
            item.quality ?? 0,
            item.startLevel ?? 0,
            item.level ?? 0,
            stripTags(item.name),
            item.evolution ?? 0,
            String(item.icon ?? ''),
            Number(item.rarity ?? 0),
            marsIds.has(Number(item.marsId ?? -1)),
          ])
          .filter((entry) => entry[4] !== '');
        return [String(row.id), entries];
      })
      .filter(([, entries]) => entries.length > 0),
  );
  const equipStats = Object.fromEntries(
    [
      [0, tables.itemEngineData],
      [1, tables.itemArmorData],
      [2, tables.itemWeaponData],
      [3, tables.itemWingmanData],
    ].map(([type, table]) => [
      String(type),
      rows(table).map((row) => [
        row.id ?? 0,
        row.quality ?? 0,
        row.startLevel ?? 0,
        row.level ?? 0,
        row.attack ?? 0,
        row.attackUp ?? 0,
        row.hp ?? 0,
        row.hpUp ?? 0,
        row.scoreAdd ?? 0,
        row.scoreAddRate ?? 0,
        String(row.skillName ?? ''),
      ]),
    ]),
  );
  const equipment = {
    upgrade: Object.fromEntries(
      [0, 1, 2, 3, 4]
        .map((quality) => [
          String(quality),
          rows(tables.itemCfgUpgradeData)
            .filter((row) => Number(row.quality) === quality)
            .sort((left, right) => Number(left.level) - Number(right.level))
            .map((row) => ({
              level: row.level ?? 0,
              needsExp: row.needsExp ?? 0,
              needsM1: row.needsM1 ?? 0,
              offerExp: row.offerExp ?? 0,
              offerM1: row.offerM1 ?? 0,
            })),
        ])
        .filter(([, list]) => list.length > 0),
    ),
    advance: rows(tables.itemCfgAdvanceData).map((row) => ({
      evolution: row.evolution ?? 0,
      quality: row.quality ?? 0,
      star: row.star ?? 0,
      breakThrough: row.breakThrough ?? 0,
      needsLevel: row.needsLevel ?? 0,
      newQuality: row.newQuality ?? -1,
      newLevel: row.newLevel ?? -1,
      materialCnt: row.materialCnt ?? 0,
      materialQuality: row.materialQuality ?? 0,
      materialLevel: row.materialLevel ?? 0,
      specialConsume: itemRefsFromString(row.specailMaterial),
      needsM1: row.needsM1 ?? 0,
      needsM2: row.needsM2 ?? 0,
    })),
    splits: rows(tables.itemSplitData).map((row) => {
      const [sortId, itemId, starId] = numberList(row.splitEquip);
      return {
        sortId: sortId ?? 0,
        itemId: itemId ?? 0,
        starId: starId ?? 0,
        minLevel: row.minLevel ?? 0,
        maxLevel: row.maxLevel ?? 0,
        costMoney: row.costMoney ?? 0,
        costRmb: row.costRmb ?? 0,
        items: itemRefsFromString(row.splitBagItems),
      };
    }),
    splitBatch: rows(tables.itemSplitBatchSelect).map((row) => ({
      quality: row.quality ?? 0,
      maxSelectCount: row.maxSelectCount ?? 0,
    })),
    mix: {
      requires: rows(tables.itemMixRequireData).map((row) => ({
        requireId: row.requireID ?? 0,
        starId: row.starID ?? 0,
        sortIds: numberList(row.sortIDs),
        itemIds: numberList(row.itemIDs),
      })),
      consumes: rows(tables.itemMixConsumeData).map((row) => ({
        mixType: row.mixType ?? 0,
        costItemCount: row.costItemCount ?? 0,
        costMoney: row.costMoney ?? 0,
        costRmb: row.costRmb ?? 0,
        requireIds: numberList(row.requireStr),
        upId: row.upId ?? 0,
        result: itemRefsFromString(row.resultStr)[0] ?? null,
      })),
    },
    convertExp: rows(tables.itemConvertExpData).map((row) => ({
      id: row.id ?? 0,
      sortId: row.sortId ?? 0,
      tabType: row.tabType ?? 0,
      cost: itemRefs(row.costItem),
      result: itemRefs(row.newItem),
    })),
    convert: rows(tables.itemConvertData).map((row) => ({
      id: row.id ?? 0,
      type: row.type ?? 0,
      condition: itemRefs(row.condition),
      reward: itemRefs(row.reward),
    })),
    extras: rows(tables.itemExtraData).map((row) => ({
      id: row.id ?? 0,
      star: row.quality ?? 0,
      min: row.startLevel ?? 0,
      max: row.level ?? 0,
      exp: row.exp ?? 0,
      sale: row.sale ?? 0,
      quickSale: Number(row.quickSale) === 1,
    })),
  };

  const storeRow = (id) => rows(tables.storeData).find((entry) => Number(entry.id) === Number(id));
  const storeName = (id) => String(storeRow(id)?.compensationName ?? '').trim();
  /** 7 日战令的名称取自对应商店名，去掉价格与「高级/豪华补给」后缀（如「桂月共此时高级补给（68元）」→「桂月共此时」）。 */
  const storeTitle = (id) => {
    const row = storeRow(id);
    const fromName = String(row?.name ?? '')
      .replace(/[（(]\d+元[）)]\s*$/, '')
      .replace(/(?:高级|豪华)?补给$/, '')
      .trim();
    return fromName || String(row?.compensationName ?? '').trim();
  };
  const unlockTipName = (unlockId) => {
    const row = rows(tables.systemUnlockData).find((entry) => Number(entry.id) === Number(unlockId));
    const tip = stripTags(row?.tipContent ?? '').replace(/^(?:通关|通过)关卡\s*\d+(?:后)?开启/, '');
    return tip;
  };
  const catchUpTypeNames = { 0: '装备战令', 1: '光辉战令', 2: '原晶战令' };

  const data = {
    source: {
      clientVersion: version.clientVersion,
      buildVersion: version.buildVersion,
      bundle: path.relative(ROOT, bundlePath),
      configAuto: autoAsset?.hash ?? null,
      stageInfos: normal.asset?.hash ?? null,
    },
    stages: { normal: normal.stages, hero: hero.stages },
    boss: {
      stages: boss.stages.map((stage, index) => ({ ...stage, unlocks: bossUnlocks[index] ?? [] })),
      weeklySubStages: bossWeekly,
    },
    period: {
      stages: period.stages.map((stage, index) => ({ ...stage, unlocks: periodUnlocks[index] ?? [] })),
    },
    vip: {
      timesAdd: Object.fromEntries(
        rows(tables.vipData).map((row) => {
          const rights = Array.isArray(row.vipRightData) ? row.vipRightData : [];
          const rightValue = (type) => Number(rights.find((right) => Number(right.type) === type)?.value ?? 0) || 0;
          return [
            String(row.level),
            {
              storyHard: rightValue(7),
              storyBoss: rightValue(10),
              heroBoss: rightValue(24),
              heroEnergyReduce: rightValue(23),
            },
          ];
        }),
      ),
    },
    optionPrize: rows(tables.battleOptionPrizeData).flatMap((row) => {
      const slots = (Array.isArray(row.rewards) ? row.rewards : [])
        .map((reward, index) => (Number(reward?.typeID) === -1 ? index : -1))
        .filter((index) => index >= 0);
      if (slots.length === 0) return [];
      return [
        {
          mode: row.mode,
          stageId: row.stageId,
          subStageId: row.subStageId,
          slots,
          optionCount: Array.isArray(row.optionRewards) ? row.optionRewards.length : 0,
        },
      ];
    }),
    systemUnlock: Object.fromEntries(
      rows(tables.systemUnlockData).map((row) => [
        row.id,
        {
          name: systemUnlockNames[row.id] ?? String(row.id),
          type: row.unlockType,
          min: row.unlockMinSubStageNum,
          max: row.unlockMaxSubStageNum,
          show: row.clientShowStage,
          tip: stripTags(row.tipContent),
        },
      ]),
    ),
    actionAwards: Object.fromEntries(
      rows(tables.actionAwardData).map((row) => [
        row.actionId,
        {
          name: actionAwardNames[row.actionId] ?? String(row.actionId),
          type: row.type,
          typeName: actionAwardTypeNames[row.type] ?? String(row.type),
          params: row.params ?? '',
          rewards: itemRefs(row.bonus),
          dailyRewards: itemRefs(row.dailyBonus),
        },
      ]),
    ),
    rewards: {
      task: rewardRows(tables.taskRewardData),
      achievement: rewardRows(tables.achievementRewardData),
      activity: rewardRows(activity),
    },
    util: { MarsFunctionAvaliable: marsUtil?.value ?? 0 },
    signs: {
      newbie: signRewards(tables.newbieBonusData),
      daily: signRewards(tables.dailyBonusData),
      dailyTotal: signRewards(tables.dailyBonusTotal, true),
    },
    energy: (() => {
      const buyItem = shopItemFromInit(initValue(tables.rawClientInitData, 1));
      const adItem = shopItemFromInit(initValue(tables.rawClientInitData, 69));
      const drugParam = (item) =>
        item === undefined ? 0 : (rows(tables.itemDrugData).find((row) => row.id === item.itemId)?.param ?? 0);
      return {
        buy: shopEffectFor(tables.shopEffectData, buyItem),
        ad: shopEffectFor(tables.shopEffectData, adItem),
        buyAmount: drugParam(buyItem),
        adAmount: drugParam(adItem),
        vipBuyTimes: vipBuyTimes(tables.vipData),
        playerEnergyLimit: utilValue(47),
      };
    })(),
    friendEnergy: {
      receiveLimit: utilValue(55),
      receiveEnergy: utilValue(54),
      sendLimit: utilValue(10),
      sendEnergy: utilValue(11),
    },
    store: {
      free: Object.fromEntries(
        rows(tables.storeFree).map((row) => [
          row.id,
          {
            storeId: row.storeId,
            dailyLimit: row.dailyLimit,
            canShow: row.canShow,
            name: row.name ?? '',
          },
        ]),
      ),
      period: Object.fromEntries(
        rows(tables.storePeriod).map((row) => [
          row.id,
          {
            storeId: row.storeId,
            limit: row.limit,
            type: row.type,
            canShow: row.canShow,
            name: row.name ?? '',
          },
        ]),
      ),
      goods: storeGoods(tables.storeData, [...rows(tables.storeFree), ...rows(tables.storePeriod)]),
    },
    funds: fundPhases(tables),
    treasureAd: Object.fromEntries(
      rows(tables.shopTreasureHuntData)
        .filter((row) => row.num === 1 && row.boxtype !== 72)
        .map((row) => [
          row.boxtype,
          {
            adstime: row.adstime,
            shopItem: {
              sortId: row.shopItem.sortId,
              itemId: row.shopItem.itemId,
              star: row.shopItem.star,
              level: row.shopItem.level ?? 0,
            },
          },
        ]),
    ),
    starShop: Object.fromEntries(
      rows(tables.sEquipShopProduct)
        .filter((row) => row.costNum === 0)
        .map((row) => [
          row.id,
          {
            buyLimit: row.buyLimit,
            periodType: row.periodType,
            item: itemRef(row.item),
          },
        ]),
    ),
    itemTypes,
    itemCaps,
    itemNames,
    equipStats,
    equipment,
    idle: Object.fromEntries(rows(tables.idleBonusValue).map((row) => [row.id, parseInt(row.value, 10) || 0])),
    privilege: {
      cards: Object.fromEntries(rows(tables.privilegeCardData).map((row) => [row.cardId, row.privileges ?? []])),
      privileges: Object.fromEntries(
        rows(tables.privilegeCardPrivilege).map((row) => [row.id, { type: row.type, param: row.param ?? '' }]),
      ),
    },
    decade: {
      danmaku: rows(tables.decadeUniteDanmakuData).map((row) => row.content ?? ''),
      minInviteNum: Math.min(...rows(tables.decadeUniteInviteData).map((row) => row.num)),
    },
    moonBonusActivity: rows(tables.moonBonusActivity).map((row) => ({
      type: row.type,
      startTime: row.startTime ?? '',
      endTime: row.endTime ?? '',
    })),
    festivalSignBonusData: rows(tables.festivalSignBonusData).map((row) => ({
      id: row.id,
      startTime: row.startTime ?? '',
      endTime: row.endTime ?? '',
    })),
    fundMonthlyValue: rows(tables.fundMonthlyValue).map((row) => ({
      phaseId: row.phaseId,
      name: storeName(row.storeId) || '活跃战令',
      dtStart: row.dtStart ?? '',
      dtEnd: row.dtEnd ?? '',
    })),
    multiTowerFundActivity: rows(tables.multiTowerFundActivity).map((row) => ({
      id: row.id,
      startTime: row.startTime ?? '',
      endTime: row.endTime ?? '',
      levelsId: row.levelsId ?? 0,
      taskIds: row.taskIds ?? [],
    })),
    guild: (() => {
      const constants = rows(tables.guildConstantConfig)[0] ?? {};
      const wipe = String(rows(tables.rawClientInitData).find((row) => row.type === 64)?.value ?? '')
        .split(',')
        .map((part) => Number.parseInt(part, 10));
      const sweepCard =
        wipe.length >= 4 && wipe.every(Number.isFinite)
          ? { sortId: wipe[0], itemId: wipe[1], star: wipe[2], level: wipe[3] }
          : null;
      return {
        constants: {
          dailyChallengeTotalTimes: constants.dailyChallengeTotalTimes ?? 0,
          sweepConsumptionNum: constants.sweepConsumptionNum || 1,
          guildBossSweepPercent: constants.guildBossSweepPercent ?? 0,
          bossBattleEquipNum: constants.bossBattleEquipNum ?? 0,
        },
        contributes: Object.fromEntries(
          rows(tables.guildContributeConfigData).map((row) => [
            String(row.type ?? row.id),
            {
              type: row.type ?? row.id,
              name: stripTags(row.name),
              costNum: row.costNum ?? 0,
              limitNum: row.limitNum ?? 0,
              addGuildExp: row.addGuildExp ?? 0,
              rewards: itemRefs(row.rewards),
            },
          ]),
        ),
        dailyRewards: rows(tables.guildBossDailyRewardConfigData)
          .map((row) => ({
            id: row.id,
            damage: Number(row.damage) || 0,
            rewards: itemRefs(row.rewards),
          }))
          .sort((left, right) => left.id - right.id),
        stageRewards: rows(tables.guildBossStageRewardConfigData)
          .map((row) => ({
            stage: row.stage,
            damage: Number(row.damage) || 0,
            stageName: stripTags(row.stageName),
            rewards: itemRefs(row.rewards),
          }))
          .sort((left, right) => left.stage - right.stage),
        bosses: Object.fromEntries(
          rows(tables.guildBossConfigData).map((row) => [
            String(row.id),
            {
              id: row.id,
              stageId: row.stageId,
              subStageId: row.subStageId,
            },
          ]),
        ),
        levels: Object.fromEntries(
          rows(tables.guildLevelConfig).map((row) => [
            String(row.level),
            {
              level: row.level,
              exp: row.exp ?? 0,
              dailyMaxExp: row.dailyMaxExp ?? 0,
              memberMaxNum: row.memberMaxNum ?? 0,
            },
          ]),
        ),
        sweepCard,
      };
    })(),
    soloTower: (() => {
      const constants = rows(tables.soloTowerConstant)[0] ?? {};
      const ticketRow = rows(constants.ticket)[0];
      return {
        ticketLimit: constants.ticketLimit ?? 0,
        sweepUnlockLevel: constants.sweepUnLockLevel ?? 0,
        ticket:
          ticketRow === undefined
            ? null
            : {
                type: ticketRow.type,
                id: ticketRow.id,
                star: ticketRow.star ?? 0,
                level: ticketRow.level ?? 0,
              },
        sweepRewards: rows(tables.soloTowerData).map((row) => itemRefs(row.sweepReward)),
      };
    })(),
    dailyTasks: {
      tasks: rows(tables.dailyTaskData).map((row) => ({
        type: row.type,
        name: stripTags(row.name),
        desc: stripTags(row.desc),
        max: row.maxNum ?? 0,
        value: row.valuePerTime ?? 0,
      })),
      stages: rows(tables.dailyTaskStageData).map((row) => ({
        threshold: row.type,
        coin: row.coin ?? 0,
        diamond: row.diamond ?? 0,
        rewards: itemRefs(row.rewardItem),
      })),
    },
    passes: {
      monthly: Object.fromEntries(
        Object.entries(tables.fundMonthlyData).map(([phaseId, list]) => [phaseId, rows(list).map(passLevelRow)]),
      ),
      daily: {
        phases: Object.fromEntries(
          rows(tables.fundDailyValue).map((row) => [
            row.phaseId,
            {
              phaseId: row.phaseId,
              name: storeTitle(row.ordinaryStoreId) || storeTitle(row.advancedStoreId) || '7日战令',
              dtStart: row.dtStart ?? '',
              dtEnd: row.dtEnd ?? '',
            },
          ]),
        ),
        levels: Object.fromEntries(
          Object.entries(tables.fundDailyReward).map(([phaseId, list]) => [
            phaseId,
            rows(list).map((row) => ({
              id: row.id,
              progress: row.id ?? 0,
              free: itemRefs(row.freeReward),
              ordinary: itemRefs(row.ordinaryReward),
              advanced: itemRefs(row.advancedReward),
              ...(optionIdOf(row.freeOptionReward) > 0 ? { freeOption: optionIdOf(row.freeOptionReward) } : {}),
              ...(optionIdOf(row.ordinaryOptionReward) > 0
                ? { ordinaryOption: optionIdOf(row.ordinaryOptionReward) }
                : {}),
              ...(optionIdOf(row.advancedOptionReward) > 0
                ? { advancedOption: optionIdOf(row.advancedOptionReward) }
                : {}),
            })),
          ]),
        ),
      },
      fuel: {
        activities: rows(tables.threeBodyFuelFundConfig).map((row) => ({
          id: row.id,
          name: String(row.emailTitle ?? `战令 #${row.id}`).replace(/补发$/, ''),
          startTime: row.startTime ?? '',
          endTime: row.endTime ?? '',
          unlockId: row.unlockId ?? 0,
          ordinaryStoreId: row.ordinaryStoreId ?? 0,
          advancedStoreId: row.advancedStoreId ?? 0,
        })),
        levels: Object.fromEntries(
          Object.entries(tables.threeBodyFuelFundLevel).map(([activityId, list]) => [
            activityId,
            rows(list).map(passLevelRow),
          ]),
        ),
      },
      catchUp: {
        funds: rows(tables.catchUpFundValue).map((row) => ({
          type: row.type,
          phaseId: row.phaseId,
          unlockId: row.unlockId ?? 0,
          name: unlockTipName(row.unlockId) || catchUpTypeNames[row.type] || `类型${row.type}战令`,
          taskIds: row.taskIds ?? [],
        })),
        nodes: rows(tables.catchUpFundData).map((row) => ({
          id: row.id,
          type: row.type,
          phaseId: row.phaseId,
          cond: row.cond ?? 0,
          free: itemRefs(row.freeBonus),
          bonus: itemRefs(row.bonus),
          ...(optionIdOf(row.optionReward) > 0 ? { option: optionIdOf(row.optionReward) } : {}),
        })),
        tasks: Object.fromEntries(
          Object.entries(tables.catchUpFundRewardData ?? {}).map(([id, row]) => [
            id,
            {
              id: Number(id),
              name: stripTags(row.name),
              desc: stripTags(row.desc),
              max: row.maxNum ?? 0,
              rewards: rewardStrItems(row.rewardStr),
              ...(optionIdOf(row.optionReward) > 0 ? { option: optionIdOf(row.optionReward) } : {}),
            },
          ]),
        ),
      },
      multiTower: {
        levels: Object.fromEntries(
          Object.entries(tables.multiTowerFundLevelData).map(([levelsId, list]) => [
            levelsId,
            rows(list).map((row) => ({
              level: row.level,
              exp: row.exp ?? 0,
              free: itemRefs(row.freeReward),
              paid: itemRefs(row.paidReward),
            })),
          ]),
        ),
        tasks: Object.fromEntries(
          Object.entries(tables.multiTowerFundRewardData ?? {}).map(([id, row]) => [
            id,
            {
              id: Number(id),
              name: stripTags(row.name),
              desc: stripTags(row.desc ?? row.subDesc),
              max: row.maxNum ?? 0,
              rewards: rewardStrItems(row.rewardStr),
              daily: Number(row.isDaily) > 0,
            },
          ]),
        ),
      },
    },
  };

  const body = format(data);
  const header =
    `// 由 \`node scripts/config/extract.mjs\` 生成；请勿手动编辑。\n` +
    `// 来源主包：${data.source.bundle} (config/auto ${data.source.configAuto}, config/stage_infos ${data.source.stageInfos})\n\n` +
    "import type { GameTables } from '../game-tables.ts';\n\n" +
    '/** 领取校验背后的配置表；类型定义声明在 `../game-tables.ts` 中。 */\n';
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${header}export const GENERATED_GAME_TABLES: GameTables = ${body};\n`);
  if (typeof flags.json === 'string') {
    const jsonOut = path.resolve(ROOT, flags.json);
    mkdirSync(path.dirname(jsonOut), { recursive: true });
    writeFileSync(jsonOut, `${JSON.stringify(data, null, 1)}\n`);
    console.log(`wrote ${path.relative(ROOT, jsonOut)} from ${data.source.bundle}`);
  }
  const count = (table) => Object.keys(table).length;
  console.log(`wrote ${path.relative(ROOT, out)} from ${data.source.bundle}`);
  console.log(
    `  systemUnlock ${count(data.systemUnlock)}, actionAwards ${count(data.actionAwards)}, ` +
      `task ${count(data.rewards.task)}, achievement ${count(data.rewards.achievement)}, activity ${count(data.rewards.activity)}, ` +
      `stages normal ${normal.stages.ids.length}/${Object.keys(normal.stages.subStages).length}, hero ${hero.stages.ids.length}/${Object.keys(hero.stages.subStages).length}, boss ${boss.stages.length} weekly ${bossWeekly.join('|') || '-'} period ${period.stages.length} optionPrize ${data.optionPrize.length}, ` +
      `store free ${count(data.store.free)} period ${count(data.store.period)}, funds ${Object.values(data.funds).reduce((n, phases) => n + phases.length, 0)}, ` +
      `treasureAd ${count(data.treasureAd)}, starShop ${count(data.starShop)}, decade danmaku ${data.decade.danmaku.length}, ` +
      `activities moon ${data.moonBonusActivity.length} sign ${data.festivalSignBonusData.length} ` +
      `fundMonthly ${data.fundMonthlyValue.length} multiTowerFund ${data.multiTowerFundActivity.length} ` +
      `dailyTasks ${data.dailyTasks.tasks.length}/${data.dailyTasks.stages.length} fuel ${data.passes.fuel.activities.length} ` +
      `catchUp ${data.passes.catchUp.funds.length}/${data.passes.catchUp.nodes.length}/${Object.keys(data.passes.catchUp.tasks).length} ` +
      `guild contributes ${Object.keys(data.guild.contributes).length} daily ${data.guild.dailyRewards.length} stage ${data.guild.stageRewards.length} sweepCard ${data.guild.sweepCard ? 'yes' : 'no'} ` +
      `soloTower ticketLimit ${data.soloTower.ticketLimit} ticket ${data.soloTower.ticket ? 'yes' : 'no'} sweepRewards ${data.soloTower.sweepRewards.length} ` +
      `energy buy ${data.energy.buy ? `×${data.energy.buy.time}` : 'no'} ad ${data.energy.ad ? `×${data.energy.ad.time}` : 'no'} ` +
      `limit ${data.energy.playerEnergyLimit} friendEnergy receive ${data.friendEnergy.receiveLimit} send ${data.friendEnergy.sendLimit} ` +
      `signs newbie ${data.signs.newbie.length} daily ${data.signs.daily.length} chests ${data.signs.dailyTotal.length}`,
  );
};

main();
