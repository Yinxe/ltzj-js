// 快速领取的计划生成：只把判定为 `claimable` 的条目加入批处理队列。
// 每一步都会在服务端重新读取当前快照判定，不发送真实客户端不会发送的请求。

import type {
  AccountGuild,
  AccountRewards,
  ClaimInput,
  DailyGroup,
  GuildActionInput,
  QuickClaimGroup,
} from '../../shared/schemas.ts';

/** 商店/购买模块的每日分组（与前端 `dailySplit.ts` 的 SHOP_DAILY_GROUPS 一致）。 */
const SHOP_DAILY_GROUPS: ReadonlySet<DailyGroup> = new Set(['store', 'fund', 'treasure', 'wheel', 'energy']);

export interface QuickClaimAction {
  /** 与单个领取 key 一致的标识。 */
  key: string;
  /** 中文名称，用于结果提示。 */
  label: string;
  group: QuickClaimGroup;
  input: ClaimInput;
}

const isClaimable = (item: { judgment: { verdict: string } }): boolean => item.judgment.verdict === 'claimable';

/**
 * 当前奖励快照里所有可领取的奖励 / 每日 / 商店条目，按服务端批处理的执行顺序生成。
 * 战令、签到、活跃度、好友体力、逐星信标、奖励中心、邮件以及全部每日免费与商店每日项
 * 都包含在内；逐星补给是消耗信标的兑换，不自动执行。
 */
export function claimableRewardActions(rewards: AccountRewards): QuickClaimAction[] {
  const out: QuickClaimAction[] = [];
  const seen = new Set<string>();
  const push = (action: QuickClaimAction): void => {
    if (seen.has(action.key)) return;
    seen.add(action.key);
    out.push(action);
  };

  if (rewards.friendEnergy.oneClick.available) {
    push({
      key: 'friendEnergy',
      label: '一键领取并回赠好友体力',
      group: 'friend',
      input: { kind: 'friendEnergy' },
    });
  }

  const signs = rewards.signs;
  if (isClaimable(signs.newbie)) {
    push({ key: 'newbieSign', label: '新手签到', group: 'sign', input: { kind: 'newbieSign' } });
  }
  if (isClaimable(signs.daily)) {
    push({ key: 'dailySign', label: '每日签到', group: 'sign', input: { kind: 'dailySign' } });
  }
  for (const chest of signs.total.chests) {
    if (!isClaimable(chest)) continue;
    push({
      key: `totalDailySign:${chest.day}`,
      label: `累计签到宝箱 · 第 ${chest.day} 天`,
      group: 'sign',
      input: { kind: 'totalDailySign', day: chest.day },
    });
  }

  for (const stage of rewards.activity.stages) {
    if (!isClaimable(stage)) continue;
    push({
      key: `activityStage:${stage.index}`,
      label: `活跃度阶段 ${stage.threshold}`,
      group: 'activity',
      input: { kind: 'activityStage', index: stage.index },
    });
  }

  for (const pass of rewards.passes) {
    for (const claim of pass.claims) {
      if (!isClaimable(claim)) continue;
      push({
        key: `pass:${claim.key}`,
        label: `${pass.name} · ${claim.label}`,
        group: 'pass',
        input: { kind: 'pass', key: claim.key },
      });
    }
    for (const level of pass.levels) {
      for (const cell of level.cells) {
        if (cell.key === undefined || !isClaimable(cell)) continue;
        push({
          key: `pass:${cell.key}`,
          label: `${pass.name} · ${cell.tierName} #${level.id}`,
          group: 'pass',
          input: { kind: 'pass', key: cell.key },
        });
      }
    }
    for (const task of pass.tasks) {
      if (task.key === undefined || !isClaimable(task)) continue;
      push({
        key: `pass:${task.key}`,
        label: `${pass.name} · ${task.name}`,
        group: 'pass',
        input: { kind: 'pass', key: task.key },
      });
    }
  }

  for (const item of rewards.rewards) {
    if (!isClaimable(item)) continue;
    push({
      key: `reward:${item.type}:${item.id}`,
      label: item.name,
      group: 'reward',
      input: { kind: 'reward', type: item.type, id: item.id },
    });
  }
  for (const item of rewards.actionAwards) {
    if (!isClaimable(item)) continue;
    push({
      key: `actionAward:${item.actionId}`,
      label: item.name,
      group: item.actionId === 7 ? 'tower' : 'reward',
      input: { kind: 'actionAward', actionId: item.actionId },
    });
  }
  for (const mail of rewards.mails) {
    if (!isClaimable(mail)) continue;
    push({
      key: `mail:${mail.id}`,
      label: mail.title,
      group: 'mail',
      input: { kind: 'mail', id: mail.id },
    });
  }

  for (const item of rewards.daily) {
    if (!isClaimable(item)) continue;
    push({
      key: `daily:${item.key}`,
      label: item.name,
      group: SHOP_DAILY_GROUPS.has(item.group) ? 'shop' : 'daily',
      input: { kind: 'daily', key: item.key },
    });
  }

  return out;
}

/** 快速领取中单个战队功能的名称，用于结果提示。 */
export function quickClaimGuildLabel(input: GuildActionInput, guild: AccountGuild): string {
  if (input.kind === 'sweep') return '扫荡战队 BOSS';
  if (input.kind === 'reward') {
    return input.type === 1 ? '领取战队 BOSS 每日伤害奖励' : '领取战队 BOSS 阶段奖励';
  }
  const option = guild.contributes.find((entry) => entry.type === input.type);
  return option?.name ?? '战队捐献';
}
