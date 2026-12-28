#!/usr/bin/env node
/**
 * Pick the config tables the claim gate needs out of the game's binary config, as TypeScript.
 *
 *   node scripts/config/extract.mjs [--bundle INDEX.JS] [--resources DIR]... [--out FILE]
 *
 * Reads the decrypted main bundle (class layouts of `Config.ts`, enums) and the `resources`
 * bundle(s): the combined `config/auto` and `config/stage_infos`, plus `cfg_reward_activity` and
 * `cfg_util_remote`. A hot update only ships the files it changed, so the directories are searched
 * in order — `hot-update/current.json`'s first when no `--resources` is given — and the APK's
 * bundle (`apk-extract/assets/assets/resources`) is always the last one. Writes
 * `packages/features/src/generated/game-tables.ts`:
 *
 *   stages        sub-stages per stage of the story and hero modes (`StageData.subStageNum`)
 *   systemUnlock  `cfg_system-unlock_data`: the stage progress every function unlocks at
 *   actionAwards  `cfg_action-award_data`: type and params of every action award
 *   rewards       the reward center tables: task, achievement, activity
 *   util          `cfg_util_remote`: `MarsFunctionAvaliable`
 *   store         the 商城: the daily free goods (`cfg_store_free`, behind an ad), the gift tab's
 *                 limited packs (`cfg_store_period`) and the goods they point at (`cfg_store_data`)
 *   funds         `cfg_fund_data`: the store funds' phases, by `FundType`
 *   treasureAd    `cfg_shop_explore`, the 寻宝 boxes' single draw and its free (ad) cooldown
 *   starShop      `cfg_s-equip-shop_product`: the 星辉兑换 items that cost nothing
 *   idle          `cfg_idle-bonus_value`, by `IdleBonusValueType`
 *   privilege     `cfg_privilege-card_data` + `cfg_privilege-card_privilege`: what a card grants
 *   decade        十年集结: the preset danmaku and the invite counts (`decadeUniteInviteData`)
 *   activities    the main-page request time windows: `moonBonusActivity`, `festivalSignBonusData`,
 *                 `fundMonthlyValue` (fund phases), `multiTowerFundActivity`
 *   guild         战队 boss / contribution tables (`cfg_guild_constant`, `cfg_guild_contribute`,
 *                 `cfg_guild_boss*`, `cfg_guild_level`) and the sweep card from `cfg_client_init_data`
 *   soloTower     `cfg_solo-tower_constant`: the daily ticket item and its hold limit
 *
 * Nothing here talks to any server. After a hot update run it again (see `scripts/hotupdate/apply.mjs`).
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findAsset, indexBundle, iterateCombined, readConfigDecls, readEnums, readModuleLine, TableReader } from './decode.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const flags = { resources: [] };
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const eq = key.indexOf('=');
    if (eq >= 0) flags[key.slice(0, eq)] = key.slice(eq + 1);
    else if (i + 1 < argv.length) {
      // --resources may name several bundles, searched in order
      if (key === 'resources') flags.resources.push(argv[++i]);
      else flags[key] = argv[++i];
    } else flags[key] = true;
  }
  return flags;
}

/** `hot-update/current.json` names the decrypted bundle and the directory of the applied update. */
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
  if (name === undefined) throw new Error('no decrypted main bundle: run scripts/decrypt/jsc_all.py or scripts/hotupdate/apply.mjs first');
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

/** `rewardStr` ("type,id,star,level,num;…") as `[type, id, num, level, star]`, the order `itemRef` uses. */
const rewardStrItems = (text) => String(text ?? '').split(';').filter((part) => part.trim() !== '').map((part) => {
  const parts = part.split(',').map((piece) => Number.parseInt(piece.trim(), 10));
  return parts.length >= 5 && parts.every(Number.isFinite) ? [parts[0], parts[1], parts[4], parts[3], parts[2]] : undefined;
}).filter((ref) => ref !== undefined);

/** The first optionId of an option list, or 0 when the tier has fixed rewards only. */
const optionIdOf = (items) => {
  for (const item of Array.isArray(items) ? items : []) if (item && Number(item.optionId) > 0) return Number(item.optionId);
  return 0;
};

/** One pass level row as the console shows it: thresholds and the three tiers' rewards. */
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

/** JSON with one line per member; arrays of primitives stay on one line. */
function format(value, indent = '') {
  const pad = `${indent} `;
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item !== 'object')) return `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
    return `[\n${value.map((item) => pad + format(item, pad)).join(',\n')}\n${indent}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    return `{\n${entries.map(([key, item]) => `${pad}${JSON.stringify(key)}: ${format(item, pad)}`).join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}

const stripTags = (text) => String(text ?? '').replace(/<[^>]*>/g, '').trim();

/** A reward of a config row as `[type, id, num, level, star]`, the order `BagItem.create` takes them. */
const itemRef = (item) => {
  if (item === null || typeof item !== 'object') return undefined;
  return [item.type, item.id, item.num, item.level ?? 0, item.star ?? 0];
};
const itemRefs = (items) => (Array.isArray(items) ? items.map(itemRef).filter((ref) => ref !== undefined) : []);

/**
 * `[name, blob, asset]` triples of a config asset. A combined file (`config/auto`, `config/stage_infos`)
 * packs many tables; any other asset is one table.
 */
function* tablesOf(bundles, assetPath, reader, combined = false) {
  const asset = findAsset(bundles, assetPath);
  if (asset === undefined) throw new Error(`${assetPath} is in none of the resources bundles`);
  const buffer = readFileSync(asset.file);
  if (combined) {
    for (const [name, blob] of iterateCombined(buffer)) yield [name, blob, asset];
    return;
  }
  const match = /^cfg_(.+?)(?:-string)?$/.exec(path.basename(assetPath));
  yield [match?.[1] ?? path.basename(assetPath), buffer, asset];
}

function stageStructure(bundles, reader, mode) {
  const stages = { ids: [], subStages: {} };
  let infoAsset;
  for (const [name, blob, asset] of tablesOf(bundles, 'config/stage_infos', reader, true)) {
    const prefix = `stage_${mode}_`;
    if (!name.startsWith(prefix)) continue;
    if (name === `${prefix}info_data`) {
      infoAsset = asset;
      stages.ids = reader.read(blob).map((row) => row.stageID);
    } else if (name.endsWith('_stage-info_data')) {
      const id = Number(name.slice(prefix.length).split('_')[0]);
      const table = reader.read(blob);
      stages.subStages[id] = Array.isArray(table) ? table.length : Object.keys(table).length;
    }
  }
  if (stages.ids.length === 0) throw new Error(`stage_${mode}_info_data is not in config/stage_infos`);
  return { stages, asset: infoAsset };
}

/** `cfg_store_data` rows by id, only the stores the free goods and the gift packs point at. */
function storeGoods(table, referencing) {
  const storeIds = new Set(referencing.map((row) => row.storeId));
  return Object.fromEntries(rows(table).filter((row) => storeIds.has(row.id)).map((row) => [row.id, {
    name: row.name ?? '',
    priceType: row.priceType,
    priceParam: String(row.priceParam ?? ''),
    goods: itemRefs(row.goods),
  }]));
}

/** `StoreMgr.getStoreFundPayDatas`: the phases of every `FundType`; what a player may claim comes from the server. */
function fundPhases(tables) {
  return Object.fromEntries(Object.keys(tables.fundData).map((type) => [type, (tables.fundData[type] ?? []).map((phase) => ({
    phaseId: phase.phaseId,
    name: phase.name ?? '',
  }))]));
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
      ...(row.beginTimeStr === undefined ? {} : { begin: row.beginTimeStr, end: row.endTimeStr }),
    };
  }
  return rows;
}

const main = () => {
  const flags = parseArgs(process.argv.slice(2));
  const bundlePath = flags.bundle ?? defaultBundle();
  // a hot update only ships what it changed: whatever is not there is read from the APK's bundle
  const apkResources = path.join(ROOT, 'apk-extract/assets/assets/resources');
  const given = flags.resources.length > 0 ? flags.resources : defaultResources();
  const resourceDirs = [...new Set([...given, apkResources])];
  const out = flags.out ?? path.join(ROOT, 'packages/features/src/generated/game-tables.ts');
  const bundles = resourceDirs.map((dir) => indexBundle(path.resolve(ROOT, dir)));
  const decls = readConfigDecls(bundlePath);
  const reader = new TableReader(decls);
  /** `{ id: name }` of a `name → id` enum. */
  const byId = (entries) => Object.fromEntries(Object.entries(entries).map(([name, id]) => [id, name]));
  const systemUnlockNames = byId(readEnums(bundlePath, 'CloverEnums.ts').SystemUnlock ?? {});
  const actionAwardNames = byId(readEnums(bundlePath, 'ActionAward.ts').ActionAwardIdType ?? {});
  const actionAwardTypeNames = byId(readEnums(bundlePath, 'ActionAward.ts').ActionAwardType ?? {});
// type 6 has no name in this build's enum; its only row (actionId 11) is `StarDomainDailyFuel`
actionAwardTypeNames[6] ??= 'StarDomainDailyFuel';

  const tableNames = [
    'actionAwardData', 'systemUnlockData', 'taskRewardData', 'achievementRewardData',
    'storeFree', 'storeData', 'storePeriod', 'fundData',
    'shopTreasureHuntData', 'sEquipShopProduct', 'idleBonusValue', 'privilegeCardData', 'privilegeCardPrivilege',
    'decadeUniteDanmakuData', 'decadeUniteInviteData',
    'moonBonusActivity', 'festivalSignBonusData', 'fundMonthlyValue', 'multiTowerFundActivity',
    'dailyTaskData', 'dailyTaskStageData', 'fundMonthlyData', 'fundDailyValue', 'fundDailyReward',
    'threeBodyFuelFundConfig', 'threeBodyFuelFundLevel',
    'catchUpFundValue', 'catchUpFundData', 'catchUpFundRewardData',
    'multiTowerFundLevelData', 'multiTowerFundRewardData',
    'guildConstantConfig', 'guildContributeConfigData', 'guildBossDailyRewardConfigData',
    'guildBossStageRewardConfigData', 'guildBossConfigData', 'guildLevelConfig', 'rawClientInitData',
    'soloTowerConstant',
  ];
  const wanted = new Set(tableNames);
  const tables = Object.fromEntries(tableNames.map((name) => [name, undefined]));
  let autoAsset;
  for (const [name, blob, asset] of tablesOf(bundles, 'config/auto', reader, true)) {
    autoAsset ??= asset;
    const property = decls.paths.get(name);
    if (!wanted.has(property) || tables[property] !== undefined) continue;
    tables[property] = reader.read(blob);
  }
  const activity = [...tablesOf(bundles, 'config/cfg_reward_activity', reader)].map(([, blob]) => reader.read(blob))[0];
  const remoteUtil = [...tablesOf(bundles, 'config/cfg_util_remote', reader)].map(([, blob]) => reader.read(blob))[0];
  const normal = stageStructure(bundles, reader, 'normal');
  const hero = stageStructure(bundles, reader, 'hero');
  const missing = Object.entries(tables).filter(([, table]) => table === undefined).map(([name]) => name);
  if (missing.length > 0) throw new Error(`config/auto has no ${missing.join(', ')}`);
  if (activity === undefined || remoteUtil === undefined) throw new Error('cfg_reward_activity or cfg_util_remote not found');

  const marsUtil = rows(remoteUtil).find((row) => row.id === 34);
  const version = JSON.parse(readFileSync(path.join(ROOT, 'packages/protocol/data/api.json'), 'utf8')).constants;

  const data = {
    source: {
      clientVersion: version.clientVersion,
      buildVersion: version.buildVersion,
      bundle: path.relative(ROOT, bundlePath),
      configAuto: autoAsset?.hash ?? null,
      stageInfos: normal.asset?.hash ?? null,
    },
    stages: { normal: normal.stages, hero: hero.stages },
    systemUnlock: Object.fromEntries(rows(tables.systemUnlockData).map((row) => [row.id, {
      name: systemUnlockNames[row.id] ?? String(row.id),
      type: row.unlockType,
      min: row.unlockMinSubStageNum,
      max: row.unlockMaxSubStageNum,
      show: row.clientShowStage,
      tip: stripTags(row.tipContent),
    }])),
    actionAwards: Object.fromEntries(rows(tables.actionAwardData).map((row) => [row.actionId, {
      name: actionAwardNames[row.actionId] ?? String(row.actionId),
      type: row.type,
      typeName: actionAwardTypeNames[row.type] ?? String(row.type),
      params: row.params ?? '',
    }])),
    rewards: {
      task: rewardRows(tables.taskRewardData),
      achievement: rewardRows(tables.achievementRewardData),
      activity: rewardRows(activity),
    },
    util: { MarsFunctionAvaliable: marsUtil?.value ?? 0 },
    store: {
      free: Object.fromEntries(rows(tables.storeFree).map((row) => [row.id, {
        storeId: row.storeId,
        dailyLimit: row.dailyLimit,
        canShow: row.canShow,
        name: row.name ?? '',
      }])),
      period: Object.fromEntries(rows(tables.storePeriod).map((row) => [row.id, {
        storeId: row.storeId,
        limit: row.limit,
        type: row.type,
        canShow: row.canShow,
        name: row.name ?? '',
      }])),
      goods: storeGoods(tables.storeData, [...rows(tables.storeFree), ...rows(tables.storePeriod)]),
    },
    funds: fundPhases(tables),
    treasureAd: Object.fromEntries(rows(tables.shopTreasureHuntData)
      .filter((row) => row.num === 1 && row.boxtype !== 72)
      .map((row) => [row.boxtype, {
        adstime: row.adstime,
        shopItem: { sortId: row.shopItem.sortId, itemId: row.shopItem.itemId, star: row.shopItem.star, level: row.shopItem.level ?? 0 },
      }])),
    starShop: Object.fromEntries(rows(tables.sEquipShopProduct).filter((row) => row.costNum === 0).map((row) => [row.id, {
      buyLimit: row.buyLimit,
      periodType: row.periodType,
      item: itemRef(row.item),
    }])),
    idle: Object.fromEntries(rows(tables.idleBonusValue).map((row) => [row.id, parseInt(row.value, 10) || 0])),
    privilege: {
      cards: Object.fromEntries(rows(tables.privilegeCardData).map((row) => [row.cardId, row.privileges ?? []])),
      privileges: Object.fromEntries(rows(tables.privilegeCardPrivilege).map((row) => [row.id, { type: row.type, param: row.param ?? '' }])),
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
        .split(',').map((part) => Number.parseInt(part, 10));
      const sweepCard = wipe.length >= 4 && wipe.every(Number.isFinite)
        ? { sortId: wipe[0], itemId: wipe[1], star: wipe[2], level: wipe[3] }
        : null;
      return {
        constants: {
          dailyChallengeTotalTimes: constants.dailyChallengeTotalTimes ?? 0,
          sweepConsumptionNum: constants.sweepConsumptionNum || 1,
          guildBossSweepPercent: constants.guildBossSweepPercent ?? 0,
          bossBattleEquipNum: constants.bossBattleEquipNum ?? 0,
        },
        contributes: Object.fromEntries(rows(tables.guildContributeConfigData).map((row) => [String(row.type ?? row.id), {
          type: row.type ?? row.id,
          name: stripTags(row.name),
          costNum: row.costNum ?? 0,
          limitNum: row.limitNum ?? 0,
          addGuildExp: row.addGuildExp ?? 0,
          rewards: itemRefs(row.rewards),
        }])),
        dailyRewards: rows(tables.guildBossDailyRewardConfigData).map((row) => ({
          id: row.id,
          damage: Number(row.damage) || 0,
          rewards: itemRefs(row.rewards),
        })).sort((left, right) => left.id - right.id),
        stageRewards: rows(tables.guildBossStageRewardConfigData).map((row) => ({
          stage: row.stage,
          damage: Number(row.damage) || 0,
          stageName: stripTags(row.stageName),
          rewards: itemRefs(row.rewards),
        })).sort((left, right) => left.stage - right.stage),
        bosses: Object.fromEntries(rows(tables.guildBossConfigData).map((row) => [String(row.id), {
          id: row.id,
          stageId: row.stageId,
          subStageId: row.subStageId,
        }])),
        levels: Object.fromEntries(rows(tables.guildLevelConfig).map((row) => [String(row.level), {
          level: row.level,
          exp: row.exp ?? 0,
          dailyMaxExp: row.dailyMaxExp ?? 0,
          memberMaxNum: row.memberMaxNum ?? 0,
        }])),
        sweepCard,
      };
    })(),
    soloTower: (() => {
      const constants = rows(tables.soloTowerConstant)[0] ?? {};
      const ticketRow = rows(constants.ticket)[0];
      return {
        ticketLimit: constants.ticketLimit ?? 0,
        sweepUnlockLevel: constants.sweepUnLockLevel ?? 0,
        ticket: ticketRow === undefined ? null : {
          type: ticketRow.type,
          id: ticketRow.id,
          star: ticketRow.star ?? 0,
          level: ticketRow.level ?? 0,
        },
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
      monthly: Object.fromEntries(Object.entries(tables.fundMonthlyData).map(([phaseId, list]) => [
        phaseId, rows(list).map(passLevelRow),
      ])),
      daily: {
        phases: Object.fromEntries(rows(tables.fundDailyValue).map((row) => [row.phaseId, {
          phaseId: row.phaseId,
          dtStart: row.dtStart ?? '',
          dtEnd: row.dtEnd ?? '',
        }])),
        levels: Object.fromEntries(Object.entries(tables.fundDailyReward).map(([phaseId, list]) => [
          phaseId, rows(list).map((row) => ({
            id: row.id,
            progress: row.id ?? 0,
            free: itemRefs(row.freeReward),
            ordinary: itemRefs(row.ordinaryReward),
            advanced: itemRefs(row.advancedReward),
            ...(optionIdOf(row.freeOptionReward) > 0 ? { freeOption: optionIdOf(row.freeOptionReward) } : {}),
            ...(optionIdOf(row.ordinaryOptionReward) > 0 ? { ordinaryOption: optionIdOf(row.ordinaryOptionReward) } : {}),
            ...(optionIdOf(row.advancedOptionReward) > 0 ? { advancedOption: optionIdOf(row.advancedOptionReward) } : {}),
          })),
        ])),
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
        levels: Object.fromEntries(Object.entries(tables.threeBodyFuelFundLevel).map(([activityId, list]) => [
          activityId, rows(list).map(passLevelRow),
        ])),
      },
      catchUp: {
        funds: rows(tables.catchUpFundValue).map((row) => ({
          type: row.type,
          phaseId: row.phaseId,
          unlockId: row.unlockId ?? 0,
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
        tasks: Object.fromEntries(Object.entries(tables.catchUpFundRewardData ?? {}).map(([id, row]) => [id, {
          id: Number(id),
          name: stripTags(row.name),
          desc: stripTags(row.desc),
          max: row.maxNum ?? 0,
          rewards: rewardStrItems(row.rewardStr),
          ...(optionIdOf(row.optionReward) > 0 ? { option: optionIdOf(row.optionReward) } : {}),
        }])),
      },
      multiTower: {
        levels: Object.fromEntries(Object.entries(tables.multiTowerFundLevelData).map(([levelsId, list]) => [
          levelsId, rows(list).map((row) => ({
            level: row.level,
            exp: row.exp ?? 0,
            free: itemRefs(row.freeReward),
            paid: itemRefs(row.paidReward),
          })),
        ])),
        tasks: Object.fromEntries(Object.entries(tables.multiTowerFundRewardData ?? {}).map(([id, row]) => [id, {
          id: Number(id),
          name: stripTags(row.name),
          desc: stripTags(row.desc ?? row.subDesc),
          max: row.maxNum ?? 0,
          rewards: rewardStrItems(row.rewardStr),
          daily: Number(row.isDaily) > 0,
        }])),
      },
    },
  };

  const body = format(data);
  const header = `// Generated by \`node scripts/config/extract.mjs\`; do not edit.\n` +
    `// Source bundle: ${data.source.bundle} (config/auto ${data.source.configAuto}, config/stage_infos ${data.source.stageInfos})\n\n` +
    "import type { GameTables } from '../game-tables.ts';\n\n" +
    '/** The config tables behind the claim gate; the shapes are declared in `../game-tables.ts`. */\n';
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${header}export const GENERATED_GAME_TABLES: GameTables = ${body};\n`);
  const count = (table) => Object.keys(table).length;
  console.log(`wrote ${path.relative(ROOT, out)} from ${data.source.bundle}`);
  console.log(`  systemUnlock ${count(data.systemUnlock)}, actionAwards ${count(data.actionAwards)}, ` +
    `task ${count(data.rewards.task)}, achievement ${count(data.rewards.achievement)}, activity ${count(data.rewards.activity)}, ` +
    `stages normal ${normal.stages.ids.length}/${Object.keys(normal.stages.subStages).length}, hero ${hero.stages.ids.length}/${Object.keys(hero.stages.subStages).length}, ` +
    `store free ${count(data.store.free)} period ${count(data.store.period)}, funds ${Object.values(data.funds).reduce((n, phases) => n + phases.length, 0)}, ` +
    `treasureAd ${count(data.treasureAd)}, starShop ${count(data.starShop)}, decade danmaku ${data.decade.danmaku.length}, ` +
    `activities moon ${data.moonBonusActivity.length} sign ${data.festivalSignBonusData.length} ` +
    `fundMonthly ${data.fundMonthlyValue.length} multiTowerFund ${data.multiTowerFundActivity.length} ` +
    `dailyTasks ${data.dailyTasks.tasks.length}/${data.dailyTasks.stages.length} fuel ${data.passes.fuel.activities.length} ` +
    `catchUp ${data.passes.catchUp.funds.length}/${data.passes.catchUp.nodes.length}/${Object.keys(data.passes.catchUp.tasks).length} ` +
    `guild contributes ${Object.keys(data.guild.contributes).length} daily ${data.guild.dailyRewards.length} stage ${data.guild.stageRewards.length} sweepCard ${data.guild.sweepCard ? 'yes' : 'no'} ` +
    `soloTower ticketLimit ${data.soloTower.ticketLimit} ticket ${data.soloTower.ticket ? 'yes' : 'no'}`);
};

main();
