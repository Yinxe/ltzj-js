// The rewards module: 活跃度 (daily task stages), 战令 / 基金 passes and their task rewards, the
// reward center split into 日常任务 / 任务 / 成就 / 活动, action awards, system mail and the
// non-shop daily items. Each row carries the claim gate's verdict; only `claimable` sends a request.

import { useState, type ReactNode } from 'react';
import {
  BadgeCheck, CalendarDays, ChevronDown, Crown, Flame, Gift, ListChecks, Mail, PartyPopper, Sparkles, Trophy,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile, type IconTone } from '@/components/ui/icon-tile';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type {
  AccountRewards, ActivityRewardData, BattlePassView, ClaimInput, ClaimVerdict, PassCellView, PassLevelView,
} from '@shared/schemas';
import { cn } from 'cn';
import { ClaimRow, Countdown, VERDICT_LABEL, VERDICT_VARIANT } from './ClaimRow';
import { fmt, time } from './format';

type RewardLists = Omit<AccountRewards, 'activity' | 'passes'>;

function RewardSection({
  title,
  count,
  icon,
  tone = 'primary',
  children,
}: {
  title: string;
  count?: number;
  icon?: LucideIcon;
  tone?: IconTone;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-2 rounded-xl border bg-muted/15 p-3">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        {icon !== undefined && <IconTile icon={icon} tone={tone} size="sm" />}
        {title}
        {count !== undefined && (
          <Badge variant="secondary" className="ml-auto tabular-nums">
            {count} 条
          </Badge>
        )}
      </h3>
      {children}
    </section>
  );
}

/** 活跃度: the daily task list and the five activity-value stage rewards. */
function ActivityCard({
  activity,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  activity: ActivityRewardData;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const percent = activity.max > 0 ? Math.min(100, Math.max(0, (activity.value / activity.max) * 100)) : 0;
  return (
    <RewardSection title="活跃度" icon={Flame} tone="amber">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <span className="text-muted-foreground">今日活跃度</span>
          <span className="font-medium tabular-nums">{fmt(activity.value)} / {fmt(activity.max)}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-500" style={{ width: `${percent}%` }} />
        </div>
        {activity.tasks.length > 0 && (
          <ul className="grid grid-cols-1 gap-1 pt-1 sm:grid-cols-2">
            {activity.tasks.map((task) => (
              <li key={task.type} className="flex min-w-0 items-baseline justify-between gap-2 rounded border bg-background/60 px-2 py-1 text-xs">
                <span className="min-w-0 break-words">{task.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {task.progress}/{task.max} · +{task.value}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ul className="space-y-1.5">
        {activity.stages.map((stage) => {
          const key = `activityStage:${stage.index}`;
          return (
            <ClaimRow
              key={stage.index}
              title={`活跃度阶段 ${stage.threshold}`}
              detail={stage.rewards}
              verdict={stage.judgment.verdict}
              reason={stage.judgment.reason}
              pending={pendingKey === key}
              disabled={!online}
              error={claimError?.key === key ? claimError.message : undefined}
              onClaim={() => onClaim({ kind: 'activityStage', index: stage.index })}
            />
          );
        })}
      </ul>
    </RewardSection>
  );
}

function levelTitle(pass: BattlePassView, level: PassLevelView): string {
  if (pass.kind === 'catchUp') return `节点 ${level.id} · 养成进度 ${level.threshold}`;
  if (pass.kind === 'daily') return `第 ${level.id} 天`;
  if (pass.kind === 'multiTower') return `Lv.${level.id} · 经验 ${level.threshold}`;
  if (pass.kind === 'monthly') return `第 ${level.id} 档 · 进度 ${level.threshold}`;
  return `Lv.${level.id} · 消耗 ${level.threshold}`;
}

function PassCell({
  cell,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  cell: PassCellView;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const key = cell.key === undefined ? undefined : `pass:${cell.key}`;
  const claimable = cell.judgment.verdict === 'claimable';
  const error = key !== undefined && claimError?.key === key ? claimError.message : undefined;
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-md border bg-background/60 px-2 py-1.5 text-xs">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted-foreground">{cell.tierName}</span>
          <Badge variant={VERDICT_VARIANT[cell.judgment.verdict]} className="h-5 px-1.5 text-[10px]">
            {VERDICT_LABEL[cell.judgment.verdict]}
          </Badge>
        </div>
        <div className="break-words">{cell.rewards}</div>
        {!claimable && cell.judgment.reason !== undefined && (
          <div className="break-words text-muted-foreground">{cell.judgment.reason}</div>
        )}
        {error !== undefined && <div className="break-words text-destructive" role="alert">{error}</div>}
      </div>
      {claimable && cell.key !== undefined && (
        <Button
          size="xs"
          className="shrink-0"
          disabled={!online || pendingKey === key}
          onClick={() => cell.key !== undefined && onClaim({ kind: 'pass', key: cell.key })}
        >
          {pendingKey === key ? '领取中…' : '领取'}
        </Button>
      )}
    </div>
  );
}

function PassCard({
  pass,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  pass: BattlePassView;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const hasClaimable = pass.claims.some((entry) => entry.judgment.verdict === 'claimable')
    || pass.levels.some((level) => level.cells.some((cell) => cell.judgment.verdict === 'claimable'))
    || pass.tasks.some((task) => task.judgment.verdict === 'claimable');
  const [open, setOpen] = useState(hasClaimable);
  return (
    <section className="min-w-0 rounded-xl border bg-background/60 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2 p-3">
        <div className="min-w-0 space-y-0.5">
          <h4 className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
            <IconTile icon={Crown} tone={pass.active ? 'amber' : 'slate'} size="sm" />
            {pass.name}
            <Badge variant={pass.active ? 'success' : 'secondary'} className="h-5 px-1.5 text-[10px]">
              {pass.active ? '进行中' : '未开启'}
            </Badge>
          </h4>
          <p className="text-xs break-words text-muted-foreground">{pass.detail}</p>
        </div>
        <Button variant="ghost" size="xs" onClick={() => setOpen((value) => !value)}>
          {open ? '收起' : '展开奖励'}
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </Button>
      </div>
      {open && (
        <div className="space-y-3 border-t p-3">
          {pass.claims.length > 0 && (
            <ul className="space-y-1.5">
              {pass.claims.map((claim) => {
                const key = `pass:${claim.key}`;
                return (
                  <ClaimRow
                    key={claim.key}
                    title={`${pass.name} · ${claim.label}`}
                    detail={pass.detail}
                    verdict={claim.judgment.verdict}
                    reason={claim.judgment.reason}
                    pending={pendingKey === key}
                    disabled={!online}
                    error={claimError?.key === key ? claimError.message : undefined}
                    onClaim={() => onClaim({ kind: 'pass', key: claim.key })}
                  />
                );
              })}
            </ul>
          )}
          {pass.levels.length > 0 && (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {pass.levels.map((level) => (
                <li key={level.id} className="min-w-0 space-y-1 rounded-md border bg-muted/10 px-2.5 py-2">
                  <div className="text-xs font-medium">{levelTitle(pass, level)}</div>
                  <div className={cn('grid gap-1.5', level.cells.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
                    {level.cells.map((cell) => (
                      <PassCell
                        key={cell.tier}
                        cell={cell}
                        online={online}
                        pendingKey={pendingKey}
                        claimError={claimError}
                        onClaim={onClaim}
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {pass.tasks.length > 0 && (
            <div className="space-y-1.5">
              <h5 className="text-xs font-medium">任务奖励 <span className="font-normal text-muted-foreground">{pass.tasks.length} 条</span></h5>
              <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {pass.tasks.map((task) => {
                  const key = task.key === undefined ? undefined : `pass:${task.key}`;
                  const progress = task.progress === undefined
                    ? ''
                    : `进度 ${fmt(task.progress)}${task.max === undefined ? '' : `/${fmt(task.max)}`}`;
                  const detail = [task.desc, progress, task.rewards].filter((part) => part !== '').join(' · ');
                  return (
                    <ClaimRow
                      key={task.id}
                      title={`${task.name} #${task.id}`}
                      detail={detail}
                      verdict={task.judgment.verdict}
                      reason={task.judgment.reason}
                      pending={key !== undefined && pendingKey === key}
                      disabled={!online}
                      error={key !== undefined && claimError?.key === key ? claimError.message : undefined}
                      onClaim={() => task.key !== undefined && onClaim({ kind: 'pass', key: task.key })}
                    />
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PassesCard({
  passes,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  passes: readonly BattlePassView[];
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  if (passes.length === 0) return null;
  return (
    <RewardSection title="战令与基金" icon={Crown} tone="violet">
      <div className="space-y-3">
        {passes.map((pass) => (
          <PassCard
            key={pass.key}
            pass={pass}
            online={online}
            pendingKey={pendingKey}
            claimError={claimError}
            onClaim={onClaim}
          />
        ))}
      </div>
    </RewardSection>
  );
}

const REWARD_TABS: ReadonlyArray<{
  category: 'daily' | 'task' | 'achievement' | 'activity';
  title: string;
  icon: LucideIcon;
  tone: IconTone;
}> = [
  { category: 'daily', title: '日常任务', icon: CalendarDays, tone: 'sky' },
  { category: 'task', title: '任务', icon: ListChecks, tone: 'violet' },
  { category: 'achievement', title: '成就', icon: Trophy, tone: 'amber' },
  { category: 'activity', title: '活动', icon: PartyPopper, tone: 'rose' },
];

/** The reward groups of one tab's lists (already filtered by verdict). Empty groups are omitted. */
function RewardGroups({
  rewards,
  online,
  serverNow,
  pendingKey,
  claimError,
  onClaim,
}: {
  rewards: RewardLists;
  online: boolean;
  /** The game server's time, ticking; for the countdowns of the daily items. */
  serverNow: number | undefined;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const rewardGroups: Array<{
    key: string;
    title: string;
    icon: LucideIcon;
    tone: IconTone;
    count: number;
    rows: ReactNode[];
  }> = REWARD_TABS.map(({ category, title, icon, tone }) => {
    const entries = rewards.rewards.filter((item) => item.category === category);
    return {
      key: `rewards-${category}`,
      title,
      icon,
      tone,
      count: entries.length,
      rows: entries.map((item) => {
        const key = `reward:${item.type}:${item.id}`;
        const progress = item.progress === undefined
          ? ''
          : `进度 ${fmt(item.progress)}${item.max === undefined ? '' : `/${fmt(item.max)}`}`;
        const detail = [`#${item.id}`, item.desc ?? '', progress].filter((part) => part !== '').join(' · ');
        return (
          <ClaimRow
            key={key}
            title={item.name}
            detail={detail}
            verdict={item.judgment.verdict}
            reason={item.judgment.reason}
            pending={pendingKey === key}
            disabled={!online}
            error={claimError?.key === key ? claimError.message : undefined}
            onClaim={() => onClaim({ kind: 'reward', type: item.type, id: item.id })}
          />
        );
      }),
    };
  });

  const groups: Array<{
    key: string;
    title: string;
    icon: LucideIcon;
    tone: IconTone;
    count: number;
    rows: ReactNode[];
  }> = [
    ...rewardGroups,
    {
      key: 'actionAwards',
      title: '行动奖励',
      icon: BadgeCheck,
      tone: 'emerald' as IconTone,
      count: rewards.actionAwards.length,
      rows: rewards.actionAwards.map((item) => {
        const key = `actionAward:${item.actionId}`;
        return (
          <ClaimRow
            key={key}
            title={item.name}
            detail={`actionId ${item.actionId}`}
            verdict={item.judgment.verdict}
            reason={item.judgment.reason}
            pending={pendingKey === key}
            disabled={!online}
            error={claimError?.key === key ? claimError.message : undefined}
            onClaim={() => onClaim({ kind: 'actionAward', actionId: item.actionId })}
          />
        );
      }),
    },
    {
      key: 'mails',
      title: '系统邮件',
      icon: Mail,
      tone: 'sky' as IconTone,
      count: rewards.mails.length,
      rows: rewards.mails.map((mail) => {
        const key = `mail:${mail.id}`;
        const detail = [
          `奖励 ${mail.reward}`,
          mail.msg !== '' ? `消息 ${mail.msg}` : '',
          mail.endTime !== undefined ? `截止 ${time(mail.endTime)}` : '',
        ]
          .filter((part) => part !== '')
          .join(' · ');
        return (
          <ClaimRow
            key={key}
            title={mail.title}
            detail={detail}
            verdict={mail.judgment.verdict}
            reason={mail.judgment.reason}
            pending={pendingKey === key}
            disabled={!online}
            error={claimError?.key === key ? claimError.message : undefined}
            onClaim={() => onClaim({ kind: 'mail', id: mail.id })}
          />
        );
      }),
    },
    {
      key: 'daily',
      title: '每日免费',
      icon: Sparkles,
      tone: 'amber' as IconTone,
      count: rewards.daily.length,
      rows: rewards.daily.map((item) => {
        const key = `daily:${item.key}`;
        const progress = item.progress === undefined
          ? ''
          : `${fmt(item.progress)}${item.max === undefined ? '' : `/${fmt(item.max)}`}`;
        const detail = [item.groupName, item.detail, progress].filter((part) => part !== '').join(' · ');
        return (
          <ClaimRow
            key={key}
            title={item.name}
            detail={detail}
            verdict={item.judgment.verdict}
            reason={item.judgment.reason}
            note={item.availableAt === undefined ? undefined : <Countdown availableAt={item.availableAt} serverNow={serverNow} />}
            ad={item.ad}
            pending={pendingKey === key}
            disabled={!online}
            error={claimError?.key === key ? claimError.message : undefined}
            onClaim={() => onClaim({ kind: 'daily', key: item.key })}
          />
        );
      }),
    },
  ].filter((group) => group.count > 0);

  if (groups.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
        没有这一类的条目。
      </p>
    );
  }

  return (
    <div className={cn('grid grid-cols-1 gap-4', groups.length > 1 && 'md:grid-cols-2')}>
      {groups.map((group) => (
        <RewardSection key={group.key} title={group.title} count={group.count} icon={group.icon} tone={group.tone}>
          <ul className="space-y-1.5">{group.rows}</ul>
        </RewardSection>
      ))}
    </div>
  );
}

type RewardsTab = 'claimable' | 'blocked';

const isClaimable = (item: { judgment: { verdict: ClaimVerdict } }): boolean => item.judgment.verdict === 'claimable';

/** One tab's share of the lists: the entries whose verdict passes `keep`, per group. */
function pick(rewards: AccountRewards, keep: (item: { judgment: { verdict: ClaimVerdict } }) => boolean): RewardLists {
  return {
    rewards: rewards.rewards.filter(keep),
    actionAwards: rewards.actionAwards.filter(keep),
    mails: rewards.mails.filter(keep),
    daily: rewards.daily.filter(keep),
  };
}

const countOf = (rewards: RewardLists): number =>
  rewards.rewards.length + rewards.actionAwards.length + rewards.mails.length + rewards.daily.length;
const NO_REWARDS: RewardLists = { rewards: [], actionAwards: [], mails: [], daily: [] };

/** Distinct pass claim keys whose verdict is claimable (shared quick-claim keys count once). */
function passClaimableKeys(passes: readonly BattlePassView[]): Set<string> {
  const keys = new Set<string>();
  for (const pass of passes) {
    for (const claim of pass.claims) if (claim.judgment.verdict === 'claimable') keys.add(claim.key);
    for (const level of pass.levels) {
      for (const cell of level.cells) {
        if (cell.key !== undefined && cell.judgment.verdict === 'claimable') keys.add(cell.key);
      }
    }
    for (const task of pass.tasks) {
      if (task.key !== undefined && task.judgment.verdict === 'claimable') keys.add(task.key);
    }
  }
  return keys;
}

/** How many reward entries the account can claim right now; used by the module nav badge. */
export function claimableRewardCount(rewards: AccountRewards | null): number {
  if (rewards === null) return 0;
  return countOf(pick(rewards, isClaimable))
    + rewards.activity.stages.filter(isClaimable).length
    + passClaimableKeys(rewards.passes).size;
}

export function RewardsModule({
  rewards,
  online,
  serverNow,
  pendingKey,
  claimError,
  onClaim,
}: {
  rewards: AccountRewards | null;
  online: boolean;
  serverNow: number | undefined;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const [rewardsTab, setRewardsTab] = useState<RewardsTab | undefined>(undefined);
  const claimable = rewards === null ? undefined : pick(rewards, isClaimable);
  const blocked = rewards === null ? undefined : pick(rewards, (item) => !isClaimable(item));
  // until the user picks a tab: the one that has something in it
  const tab: RewardsTab = rewardsTab ?? (claimable !== undefined && countOf(claimable) > 0 ? 'claimable' : 'blocked');

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={Gift} tone="rose" />
          奖励信息
        </CardTitle>
        <CardDescription>
          {online
            ? '只领取真机客户端也会领取的条目；不可领取的写明原因，控制台不发起请求。标「广告」的条目需看完激励视频（有免广告特权时跳过），控制台直接发同一请求，结果以服务端为准。'
            : '账号离线，上线后才能领取。'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rewards === null ? (
          <p className="rounded-lg border border-dashed px-3 py-10 text-center text-xs text-muted-foreground">
            还没有玩家数据：上线后会自动拉取，或点右上角「刷新数据」。
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <ActivityCard
                activity={rewards.activity}
                online={online}
                pendingKey={pendingKey}
                claimError={claimError}
                onClaim={onClaim}
              />
              <div className="min-w-0">
                <PassesCard
                  passes={rewards.passes}
                  online={online}
                  pendingKey={pendingKey}
                  claimError={claimError}
                  onClaim={onClaim}
                />
              </div>
            </div>
            {countOf(claimable ?? NO_REWARDS) + countOf(blocked ?? NO_REWARDS) === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                当前没有进行中的通用奖励。
              </p>
            ) : (
              <Tabs
                value={tab}
                onValueChange={(value) => setRewardsTab(value === 'blocked' ? 'blocked' : 'claimable')}
                className="gap-4"
              >
                <TabsList>
                  <TabsTrigger value="claimable">
                    可领取
                    <Badge variant="secondary">{countOf(claimable ?? NO_REWARDS)}</Badge>
                  </TabsTrigger>
                  <TabsTrigger value="blocked">
                    不可领取
                    <Badge variant="secondary">{countOf(blocked ?? NO_REWARDS)}</Badge>
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="claimable">
                  {claimable === undefined || countOf(claimable) === 0 ? (
                    <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                      当前没有可领取的奖励。
                    </p>
                  ) : (
                    <RewardGroups
                      rewards={claimable}
                      online={online}
                      serverNow={serverNow}
                      pendingKey={pendingKey}
                      claimError={claimError}
                      onClaim={onClaim}
                    />
                  )}
                </TabsContent>
                <TabsContent value="blocked">
                  {blocked === undefined || countOf(blocked) === 0 ? (
                    <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                      没有不可领取的奖励。
                    </p>
                  ) : (
                    <RewardGroups
                      rewards={blocked}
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
          </>
        )}
      </CardContent>
    </Card>
  );
}
