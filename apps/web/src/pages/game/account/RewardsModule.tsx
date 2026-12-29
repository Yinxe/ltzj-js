// 奖励模块：活跃度（每日任务阶段）、战令 / 基金通行证及其任务奖励、
// 分为 日常任务 / 任务 / 成就 / 活动 的奖励中心、行动奖励、系统邮件以及
// 非商店类的每日条目。每一行都带有领取校验的结果；只有 `claimable` 会发起请求。

import { useState, type ReactNode } from 'react';
import {
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Crown,
  Flame,
  Gift,
  ListChecks,
  LoaderCircle,
  Mail,
  PartyPopper,
  Sparkles,
  Swords,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile, type IconTone } from '@/components/ui/icon-tile';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type {
  AccountFriendEnergy,
  AccountRewards,
  AccountSoloTower,
  AccountSigns,
  ActivityRewardData,
  BattlePassView,
  ClaimInput,
  ClaimVerdict,
  PassCellView,
  PassLevelView,
  SignGroupView,
} from '@shared/schemas';
import { cn } from 'cn';
import { ClaimRow, Countdown, VERDICT_LABEL, VERDICT_VARIANT } from './ClaimRow';
import { fmt, time } from './format';

type RewardLists = Omit<AccountRewards, 'activity' | 'passes' | 'signs' | 'soloTower' | 'friendEnergy'>;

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

/** 活跃度：每日任务列表以及五个活跃度阶段奖励。 */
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
          <span className="font-medium tabular-nums">
            {fmt(activity.value)} / {fmt(activity.max)}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-500"
            style={{ width: `${percent}%` }}
          />
        </div>
        {activity.tasks.length > 0 && (
          <ul className="grid grid-cols-1 gap-1 pt-1 sm:grid-cols-2">
            {activity.tasks.map((task) => (
              <li
                key={task.type}
                className="flex min-w-0 items-baseline justify-between gap-2 rounded border bg-background/60 px-2 py-1 text-xs"
              >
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
        {error !== undefined && (
          <div className="break-words text-destructive" role="alert">
            {error}
          </div>
        )}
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
  const hasClaimable =
    pass.claims.some((entry) => entry.judgment.verdict === 'claimable') ||
    pass.levels.some((level) => level.cells.some((cell) => cell.judgment.verdict === 'claimable')) ||
    pass.tasks.some((task) => task.judgment.verdict === 'claimable');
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
              <h5 className="text-xs font-medium">
                任务奖励 <span className="font-normal text-muted-foreground">{pass.tasks.length} 条</span>
              </h5>
              <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {pass.tasks.map((task) => {
                  const key = task.key === undefined ? undefined : `pass:${task.key}`;
                  const progress =
                    task.progress === undefined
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

function SignDayList({ days }: { days: SignGroupView['days'] }) {
  if (days.length === 0) return null;
  return (
    <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
      {days.map((day) => (
        <li
          key={day.day}
          className="flex min-w-0 items-start gap-1.5 rounded border bg-background/60 px-2 py-1 text-[11px]"
        >
          <span className="shrink-0 font-medium">第 {day.day} 天</span>
          <span className="min-w-0 flex-1 break-words text-muted-foreground">{day.rewards}</span>
          <Badge variant={VERDICT_VARIANT[day.judgment.verdict]} className="h-5 shrink-0 px-1.5 text-[10px]">
            {VERDICT_LABEL[day.judgment.verdict]}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function SignGroupCard({
  title,
  icon,
  tone,
  group,
  claimKey,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  title: string;
  icon: LucideIcon;
  tone: IconTone;
  group: SignGroupView;
  claimKey: 'newbieSign' | 'dailySign';
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  return (
    <section className="min-w-0 space-y-2 rounded-xl border bg-background/60 p-3">
      <h4 className="flex items-center gap-2 text-sm font-medium">
        <IconTile icon={icon} tone={tone} size="sm" />
        {title}
        <Badge variant={VERDICT_VARIANT[group.judgment.verdict]} className="ml-auto h-5 px-1.5 text-[10px]">
          {VERDICT_LABEL[group.judgment.verdict]}
        </Badge>
      </h4>
      {group.detail !== '' && <p className="text-xs text-muted-foreground">{group.detail}</p>}
      <SignDayList days={group.days} />
      <ul>
        <ClaimRow
          title={`${title} 一键领取`}
          detail={group.claimDays.length > 0 ? `可领第 ${group.claimDays.join('、')} 天` : undefined}
          verdict={group.judgment.verdict}
          reason={group.judgment.reason}
          pending={pendingKey === claimKey}
          disabled={!online}
          error={claimError?.key === claimKey ? claimError.message : undefined}
          onClaim={() => onClaim({ kind: claimKey })}
        />
      </ul>
    </section>
  );
}

function SignsCard({
  signs,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  signs: AccountSigns;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  return (
    <section className="min-w-0 space-y-3 rounded-xl border bg-muted/15 p-3">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
        <IconTile icon={CalendarDays} tone="emerald" size="sm" />
        签到奖励
        <span className="ml-auto text-[11px] font-normal text-muted-foreground">
          每日首次登录后可领的签到会自动领取
        </span>
      </h3>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <SignGroupCard
          title="新手签到"
          icon={CalendarDays}
          tone="sky"
          group={signs.newbie}
          claimKey="newbieSign"
          online={online}
          pendingKey={pendingKey}
          claimError={claimError}
          onClaim={onClaim}
        />
        <SignGroupCard
          title="每日签到"
          icon={BadgeCheck}
          tone="emerald"
          group={signs.daily}
          claimKey="dailySign"
          online={online}
          pendingKey={pendingKey}
          claimError={claimError}
          onClaim={onClaim}
        />
      </div>
      <section className="min-w-0 space-y-2 rounded-xl border bg-background/60 p-3">
        <h4 className="flex items-center gap-2 text-sm font-medium">
          <IconTile icon={Trophy} tone="amber" size="sm" />
          累计签到宝箱
        </h4>
        {signs.total.detail !== '' && <p className="text-xs text-muted-foreground">{signs.total.detail}</p>}
        {signs.total.chests.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
            配置里没有累计签到宝箱。
          </p>
        ) : (
          <ul className="space-y-1.5">
            {signs.total.chests.map((chest) => {
              const key = `totalDailySign:${chest.day}`;
              return (
                <ClaimRow
                  key={chest.day}
                  title={`累计第 ${chest.day} 天宝箱`}
                  detail={chest.rewards}
                  verdict={chest.judgment.verdict}
                  reason={chest.judgment.reason}
                  pending={pendingKey === key}
                  disabled={!online}
                  error={claimError?.key === key ? claimError.message : undefined}
                  onClaim={() => onClaim({ kind: 'totalDailySign', day: chest.day })}
                />
              );
            })}
          </ul>
        )}
      </section>
    </section>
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

/** 某个标签页列表的奖励分组（已按结果筛选）。空分组会被省略。 */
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
  /** 走动的游戏服务器时间；用于每日条目的倒计时。 */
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
        const progress =
          item.progress === undefined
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
      count: rewards.actionAwards.filter((item) => item.actionId !== 7).length,
      rows: rewards.actionAwards
        .filter((item) => item.actionId !== 7)
        .map((item) => {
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
        const progress =
          item.progress === undefined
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
            note={
              item.availableAt === undefined ? undefined : (
                <Countdown availableAt={item.availableAt} serverNow={serverNow} />
              )
            }
            ad={item.ad}
            pending={pendingKey === key}
            disabled={!online}
            error={claimError?.key === key ? claimError.message : undefined}
            verb={item.cost === undefined ? '领取' : '购买'}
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

/** 好友体力：客户端好友界面的一键领取并回赠按钮。 */
function FriendEnergyCard({
  energy,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  energy: AccountFriendEnergy;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const key = 'friendEnergy';
  const pending = pendingKey === key;
  const error = claimError?.key === key ? claimError.message : undefined;
  return (
    <RewardSection title="好友体力" icon={Users} tone="emerald">
      <div className="space-y-1.5">
        <div className="text-xs text-muted-foreground">
          {!energy.loaded
            ? '还没有好友列表数据：上线后主界面批次会自动拉取'
            : `好友 ${energy.friendCount} 位 · 今日已收 ${energy.receiveCount}/${energy.receiveLimit} · 可领取 ${energy.canReceiveCount} 位 · 可回赠 ${energy.canSendCount} 位`}
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-background/55 px-2.5 py-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-sm font-medium">一键领取并回赠好友体力</div>
            <div className="text-xs break-words text-muted-foreground">
              领取今日可收的好友体力，并向可赠送的好友回赠（UpCmdGiveAndGainAllFriendsEnergy）。
            </div>
            {!energy.oneClick.available && energy.oneClick.reason !== undefined && (
              <div className="text-xs break-words text-muted-foreground">{energy.oneClick.reason}，不发起请求</div>
            )}
            {error !== undefined && (
              <div className="text-xs text-destructive" role="alert">
                {error}
              </div>
            )}
          </div>
          <Button
            size="sm"
            className="shrink-0 shadow-sm"
            disabled={!online || !energy.oneClick.available || pending}
            title={!online ? '账号离线，先上线再收赠' : undefined}
            onClick={() => onClaim({ kind: 'friendEnergy' })}
          >
            {pending ? <LoaderCircle className="animate-spin" /> : <Users />}
            {pending ? '收赠中…' : '一键收赠'}
          </Button>
        </div>
      </div>
    </RewardSection>
  );
}

/** 逐星长阶：每日逐星信标领取状态与消耗逐星信标的逐星补给兑换。 */
function SoloTowerCard({
  tower,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  tower: AccountSoloTower;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const beaconKey = 'actionAward:7';
  const supplyPending = pendingKey?.startsWith('soloSupply:') ?? false;
  const supplyError = claimError?.key.startsWith('soloSupply:') ? claimError.message : undefined;
  const level = tower.loaded && tower.levelCount > 0 ? Math.min(tower.levelCount, tower.currentLevel + 1) : undefined;
  const statusText = !tower.unlocked
    ? `未解锁：${tower.lockReason ?? '通过关卡112后开启'}`
    : !tower.loaded
      ? '还没有逐星长阶数据：上线后登录管线会自动拉取'
      : `当前第 ${level ?? 1} 阶 · 逐星信标 ${tower.ticketCount}/${tower.ticketLimit}`;
  const supplyReward = tower.sweepRewardText === '' ? '奖励以游戏内为准' : tower.sweepRewardText;
  return (
    <RewardSection title="逐星长阶" icon={Swords} tone="violet">
      <div className="space-y-1.5">
        <div className="text-xs text-muted-foreground">{statusText}</div>
        {tower.ticketFull && (
          <div className="rounded-md border border-amber-500/25 bg-amber-500/[0.06] px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
            {tower.ticketCount > tower.ticketLimit
              ? `逐星信标已达持有上限（${tower.ticketCount}/${tower.ticketLimit}），请先兑换逐星补给消耗信标；领取每日逐星信标前也会自动先兑换今日的 5 份逐星补给。`
              : `逐星信标已满（${tower.ticketCount}/${tower.ticketLimit}），可以手动兑换逐星补给消耗信标；领取每日逐星信标前也会自动先兑换今日的 5 份逐星补给。`}
          </div>
        )}
        <ul className="space-y-1.5">
          <ClaimRow
            title="逐星信标（每日）"
            detail={tower.dailyBeacon.status === 1 ? '今日已领取' : '每日可免费领取 5 个逐星信标'}
            verdict={tower.dailyBeacon.judgment.verdict}
            reason={tower.dailyBeacon.judgment.reason}
            pending={pendingKey === beaconKey}
            disabled={!online}
            error={claimError?.key === beaconKey ? claimError.message : undefined}
            onClaim={() => onClaim({ kind: 'actionAward', actionId: 7 })}
          />
          <li className="flex items-start gap-2 rounded-lg border border-border/80 bg-background/55 px-2.5 py-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-sm font-medium">逐星补给</div>
              <div className="text-xs break-words text-muted-foreground">
                {tower.loaded
                  ? `当前第 ${level ?? 1} 阶 · 消耗 1 个逐星信标领取：${supplyReward}`
                  : '消耗 1 个逐星信标领取当前阶的逐星补给'}
              </div>
              {!tower.supply.available && tower.supply.reason !== undefined && (
                <div className="text-xs break-words text-muted-foreground">{tower.supply.reason}，不发起兑换</div>
              )}
              {supplyError !== undefined && (
                <div className="text-xs text-destructive" role="alert">
                  {supplyError}
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-stretch gap-1">
              <Button
                size="sm"
                disabled={!online || !tower.supply.available || supplyPending}
                title={!online ? '账号离线，先上线再兑换' : undefined}
                onClick={() => onClaim({ kind: 'soloSupply', num: 1 })}
              >
                {pendingKey === 'soloSupply:1' ? <LoaderCircle className="animate-spin" /> : <Swords />}
                {pendingKey === 'soloSupply:1' ? '兑换中…' : '兑换 1 次'}
              </Button>
              {tower.supply.available && tower.supply.maxTimes > 1 && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!online || supplyPending}
                  onClick={() => onClaim({ kind: 'soloSupply', num: tower.supply.maxTimes })}
                >
                  {pendingKey === `soloSupply:${tower.supply.maxTimes}` && <LoaderCircle className="animate-spin" />}
                  兑换 {tower.supply.maxTimes} 次
                </Button>
              )}
            </div>
          </li>
        </ul>
      </div>
    </RewardSection>
  );
}

type RewardsTab = 'claimable' | 'blocked';

const isClaimable = (item: { judgment: { verdict: ClaimVerdict } }): boolean => item.judgment.verdict === 'claimable';

/** 某个标签页对应的列表：按分组保留通过 `keep` 判断结果的条目。 */
function pick(rewards: AccountRewards, keep: (item: { judgment: { verdict: ClaimVerdict } }) => boolean): RewardLists {
  return {
    rewards: rewards.rewards.filter(keep),
    actionAwards: rewards.actionAwards.filter((item) => item.actionId !== 7).filter(keep),
    mails: rewards.mails.filter(keep),
    daily: rewards.daily.filter(keep),
  };
}

const countOf = (rewards: RewardLists): number =>
  rewards.rewards.length + rewards.actionAwards.length + rewards.mails.length + rewards.daily.length;
const NO_REWARDS: RewardLists = { rewards: [], actionAwards: [], mails: [], daily: [] };

/** 结果为可领取的通行证领取 key（去重；共享的快捷领取 key 只算一次）。 */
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

/** 账号当前可领取的奖励条目数量；用于模块导航徽章。 */
export function claimableRewardCount(rewards: AccountRewards | null): number {
  if (rewards === null) return 0;
  const signs = rewards.signs;
  return (
    countOf(pick(rewards, isClaimable)) +
    rewards.activity.stages.filter(isClaimable).length +
    passClaimableKeys(rewards.passes).size +
    (isClaimable(signs.newbie) ? 1 : 0) +
    (isClaimable(signs.daily) ? 1 : 0) +
    signs.total.chests.filter(isClaimable).length +
    (isClaimable(rewards.soloTower.dailyBeacon) ? 1 : 0) +
    (rewards.friendEnergy.oneClick.available ? 1 : 0)
  );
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
  // 用户选择标签页之前：选择有内容的那个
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
            <SignsCard
              signs={rewards.signs}
              online={online}
              pendingKey={pendingKey}
              claimError={claimError}
              onClaim={onClaim}
            />
            <FriendEnergyCard
              energy={rewards.friendEnergy}
              online={online}
              pendingKey={pendingKey}
              claimError={claimError}
              onClaim={onClaim}
            />
            <SoloTowerCard
              tower={rewards.soloTower}
              online={online}
              pendingKey={pendingKey}
              claimError={claimError}
              onClaim={onClaim}
            />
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
