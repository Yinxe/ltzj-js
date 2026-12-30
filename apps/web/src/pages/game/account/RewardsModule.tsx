// 奖励模块：按玩家节奏分为「每日奖励」「战令」「奖励中心」三个页签。
// 每日奖励 = 活跃度、每日免费（非商店）、签到奖励、好友体力、逐星长阶；
// 战令 = 各战令的等级档位与任务奖励；奖励中心 = 任务、成就、活动、行动奖励与系统邮件。
// 每一行都带有领取校验的结果；只有 `claimable` 会发起请求。
//
// 条目很多的地方使用 CardDeck 堆叠收起（活跃度每日任务 / 阶段奖励、未完成的分组、
// 战令的等级档位与任务奖励，以及每日免费里不可领取的条目），点开再看完整详情。

import { useEffect, useState, type ReactNode } from 'react';
import {
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Clapperboard,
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
import { CardDeck } from './CardDeck';
import { ClaimRow, Countdown, VERDICT_LABEL, VERDICT_VARIANT, verdictLabel } from './ClaimRow';
import { fmt, time } from './format';

/** 奖励中心的条目集合：任务 / 成就 / 活动奖励、行动奖励和系统邮件。 */
type CenterLists = Pick<AccountRewards, 'rewards' | 'actionAwards' | 'mails'>;

const isClaimable = (item: { judgment: { verdict: ClaimVerdict } }): boolean => item.judgment.verdict === 'claimable';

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

// ── 活跃度 ────────────────────────────────────────────────────────────────────

type ActivityTask = ActivityRewardData['tasks'][number];

function ActivityTaskPreview({ task }: { task: ActivityTask }) {
  const done = task.progress >= task.max;
  return (
    <span className="block min-w-0 space-y-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium break-words">{task.name}</span>
        <Badge variant={done ? 'success' : 'warning'} className="h-5 px-1.5 text-[10px]">
          {done ? '已完成' : '未完成'}
        </Badge>
      </span>
      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
        <span>
          {task.progress}/{task.max}
        </span>
        <span>·</span>
        <span>+{task.value} 活跃度</span>
      </span>
    </span>
  );
}

function ActivityTaskRow({ task }: { task: ActivityTask }) {
  const done = task.progress >= task.max;
  const percent = task.max > 0 ? Math.min(100, Math.max(0, (task.progress / task.max) * 100)) : 0;
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-lg border border-border/80 bg-background/60 px-2.5 py-1.5 text-xs">
      <span className={cn('min-w-0 flex-1 truncate', done && 'text-muted-foreground')}>{task.name}</span>
      <span className="hidden h-1 w-16 shrink-0 overflow-hidden rounded-full bg-muted sm:block">
        <span
          className={cn(
            'block h-full rounded-full',
            done ? 'bg-emerald-500' : 'bg-gradient-to-r from-amber-500 to-orange-500',
          )}
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="shrink-0 tabular-nums text-muted-foreground">
        {task.progress}/{task.max}
      </span>
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">+{task.value}</span>
      {done && <BadgeCheck className="size-3.5 shrink-0 text-emerald-500" />}
    </li>
  );
}

/** 活跃度：每日任务与阶段奖励都堆叠收起，点击再展开完整条目。 */
type ActivityStage = ActivityRewardData['stages'][number];

function ActivityStagePreview({ stage }: { stage: ActivityStage }) {
  const line = stage.judgment.reason === undefined ? stage.rewards : `${stage.rewards} · ${stage.judgment.reason}`;
  return (
    <span className="block min-w-0 space-y-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">活跃度阶段 {stage.threshold}</span>
        <Badge variant={VERDICT_VARIANT[stage.judgment.verdict]} className="h-5 px-1.5 text-[10px]">
          {VERDICT_LABEL[stage.judgment.verdict]}
        </Badge>
      </span>
      <span className="block line-clamp-1 text-[11px] text-muted-foreground">{line}</span>
    </span>
  );
}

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
  const unfinishedTasks = activity.tasks.filter((task) => task.progress < task.max);
  const sortedTasks = [...unfinishedTasks, ...activity.tasks.filter((task) => task.progress >= task.max)];
  const previewTask = unfinishedTasks[0] ?? activity.tasks[0];
  const claimableStages = activity.stages.filter(isClaimable);
  const claimedStages = activity.stages.filter((stage) => stage.judgment.verdict === 'claimed');
  const previewStage =
    claimableStages[0] ??
    activity.stages.find((stage) => stage.judgment.verdict !== 'claimed' && stage.judgment.verdict !== 'claimable') ??
    activity.stages[activity.stages.length - 1];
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
      </div>
      {activity.tasks.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium">每日任务</span>
            <span className="text-muted-foreground">
              {unfinishedTasks.length > 0
                ? `未完成 ${unfinishedTasks.length}/${activity.tasks.length}`
                : `全部完成 ${activity.tasks.length} 项`}
            </span>
          </div>
          <CardDeck
            count={activity.tasks.length}
            openLabel={`每日任务 ${activity.tasks.length} 条`}
            preview={previewTask === undefined ? null : <ActivityTaskPreview task={previewTask} />}
          >
            <ul className="space-y-1">
              {sortedTasks.map((task) => (
                <ActivityTaskRow key={task.type} task={task} />
              ))}
            </ul>
          </CardDeck>
        </div>
      )}
      {activity.stages.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium">阶段奖励</span>
            <span className="text-muted-foreground">
              {claimableStages.length > 0
                ? `可领取 ${claimableStages.length}/${activity.stages.length}`
                : `已领取 ${claimedStages.length}/${activity.stages.length}`}
            </span>
          </div>
          <CardDeck
            count={activity.stages.length}
            defaultOpen={claimableStages.length > 0}
            openLabel={`阶段奖励 ${activity.stages.length} 条`}
            preview={previewStage === undefined ? null : <ActivityStagePreview stage={previewStage} />}
          >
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
          </CardDeck>
        </div>
      )}
    </RewardSection>
  );
}

// ── 战令 ──────────────────────────────────────────────────────────────────────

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

/** 战令等级档位的一行：收起时只显示标题和可领/已领数量，点击展开各档位详情与领取按钮。 */
function PassLevelRow({
  pass,
  level,
  open,
  onToggle,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  pass: BattlePassView;
  level: PassLevelView;
  open: boolean;
  onToggle: () => void;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  const claimableCount = level.cells.filter(isClaimable).length;
  const claimedCount = level.cells.filter((cell) => cell.judgment.verdict === 'claimed').length;
  return (
    <li
      className={cn(
        'min-w-0 rounded-lg border transition-colors',
        open ? 'border-primary/30 bg-background/70 shadow-xs' : 'border-border/80 bg-muted/10 hover:border-border',
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1 truncate font-medium">{levelTitle(pass, level)}</span>
        <span className="flex shrink-0 items-center gap-1">
          {claimableCount > 0 && (
            <Badge variant="success" className="h-5 px-1.5 text-[10px]">
              可领 {claimableCount}
            </Badge>
          )}
          {claimableCount === 0 && claimedCount > 0 && (
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
              已领 {claimedCount}
            </Badge>
          )}
          <ChevronDown className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <div
          className={cn(
            'grid gap-1.5 border-t border-border/70 p-2 animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none',
            level.cells.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
          )}
        >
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
      )}
    </li>
  );
}

/** 战令的等级档位：整组档位堆叠收起，展开后每一档再点击看详情。 */
function PassLevelsDeck({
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
  const hasClaimable = pass.levels.some((level) => level.cells.some(isClaimable));
  const firstClaimable = pass.levels.find((level) => level.cells.some(isClaimable));
  const previewLevel = firstClaimable ?? [...pass.levels].reverse().find((level) => level.unlocked) ?? pass.levels[0];
  const [openLevelId, setOpenLevelId] = useState<number | undefined>(firstClaimable?.id);
  const claimableCells = pass.levels.reduce((sum, level) => sum + level.cells.filter(isClaimable).length, 0);
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">等级档位</span>
        <span className="text-muted-foreground">{pass.levels.length} 档</span>
        {claimableCells > 0 && (
          <Badge variant="success" className="h-5 px-1.5 text-[10px]">
            可领 {claimableCells} 项
          </Badge>
        )}
      </div>
      <CardDeck
        count={pass.levels.length}
        unit="档"
        defaultOpen={hasClaimable}
        openLabel={`等级档位 ${pass.levels.length} 档`}
        preview={
          previewLevel === undefined ? (
            <span className="text-muted-foreground">没有等级档位</span>
          ) : (
            <span className="block min-w-0 space-y-0.5">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium break-words">{levelTitle(pass, previewLevel)}</span>
                {firstClaimable !== undefined && (
                  <Badge variant="success" className="h-5 px-1.5 text-[10px]">
                    可领
                  </Badge>
                )}
              </span>
              <span className="block line-clamp-1 text-[11px] text-muted-foreground">
                {previewLevel.cells.map((cell) => `${cell.tierName}：${cell.rewards}`).join(' · ')}
              </span>
            </span>
          )
        }
      >
        <ul className="max-h-[26rem] space-y-1 overflow-y-auto pr-1">
          {pass.levels.map((level) => (
            <PassLevelRow
              key={level.id}
              pass={pass}
              level={level}
              open={openLevelId === level.id}
              onToggle={() => setOpenLevelId((current) => (current === level.id ? undefined : level.id))}
              online={online}
              pendingKey={pendingKey}
              claimError={claimError}
              onClaim={onClaim}
            />
          ))}
        </ul>
      </CardDeck>
    </div>
  );
}

type PassTask = BattlePassView['tasks'][number];

function PassTaskPreview({ task }: { task: PassTask }) {
  const progress =
    task.progress === undefined ? '' : `进度 ${fmt(task.progress)}${task.max === undefined ? '' : `/${fmt(task.max)}`}`;
  const detail = [task.desc, progress, task.rewards].filter((part) => part !== '').join(' · ');
  return (
    <span className="block min-w-0 space-y-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium break-words">{task.name}</span>
        <Badge variant={VERDICT_VARIANT[task.judgment.verdict]} className="h-5 px-1.5 text-[10px]">
          {VERDICT_LABEL[task.judgment.verdict]}
        </Badge>
      </span>
      {detail !== '' && <span className="block line-clamp-1 text-[11px] text-muted-foreground">{detail}</span>}
    </span>
  );
}

/** 战令任务奖励：默认收成一叠，点击展开所有任务行。 */
function PassTasksDeck({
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
  const tasks = pass.tasks;
  const claimableCount = tasks.filter(isClaimable).length;
  const unfinishedCount = tasks.filter((task) => task.judgment.verdict === 'incomplete').length;
  const previewTask =
    tasks.find(isClaimable) ?? tasks.find((task) => task.judgment.verdict === 'incomplete') ?? tasks[0];
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">任务奖励</span>
        <span className="text-muted-foreground">{tasks.length} 条</span>
        {claimableCount > 0 && (
          <Badge variant="success" className="h-5 px-1.5 text-[10px]">
            可领 {claimableCount}
          </Badge>
        )}
        {unfinishedCount > 0 && <span className="text-muted-foreground">未完成 {unfinishedCount}</span>}
      </div>
      <CardDeck
        count={tasks.length}
        defaultOpen={claimableCount > 0}
        openLabel={`任务奖励 ${tasks.length} 条`}
        preview={previewTask === undefined ? null : <PassTaskPreview task={previewTask} />}
      >
        <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {tasks.map((task) => {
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
      </CardDeck>
    </div>
  );
}

function passHasClaimable(pass: BattlePassView): boolean {
  return (
    pass.claims.some(isClaimable) ||
    pass.levels.some((level) => level.cells.some(isClaimable)) ||
    pass.tasks.some(isClaimable)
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
  const hasClaimable = passHasClaimable(pass);
  const claimActions = passClaimableKeys([pass]).size;
  const [open, setOpen] = useState(hasClaimable);
  return (
    <section
      className={cn(
        'min-w-0 overflow-hidden rounded-xl border shadow-xs transition-colors',
        open ? 'border-primary/30 bg-background/75' : 'border-border/80 bg-background/60 hover:border-primary/30',
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-start gap-2.5 p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <IconTile icon={Crown} tone={pass.active ? 'amber' : 'slate'} size="sm" />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
            {pass.name}
            <Badge variant={pass.active ? 'success' : 'secondary'} className="h-5 px-1.5 text-[10px]">
              {pass.active ? '进行中' : '未开启'}
            </Badge>
            {hasClaimable && (
              <Badge variant="success" className="h-5 px-1.5 text-[10px]">
                可领{claimActions > 0 ? ` ${claimActions}` : ''}
              </Badge>
            )}
          </span>
          <span className={cn('block text-xs break-words text-muted-foreground', !open && 'line-clamp-1')}>
            {pass.detail}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 pt-0.5 text-xs text-muted-foreground">
          {open ? '收起' : '详情'}
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t p-2.5 animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none">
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
            <PassLevelsDeck
              pass={pass}
              online={online}
              pendingKey={pendingKey}
              claimError={claimError}
              onClaim={onClaim}
            />
          )}
          {pass.tasks.length > 0 && (
            <PassTasksDeck
              pass={pass}
              online={online}
              pendingKey={pendingKey}
              claimError={claimError}
              onClaim={onClaim}
            />
          )}
        </div>
      )}
    </section>
  );
}

type PassTab = 'active' | 'inactive';

/** 战令页签：进行中 / 未开启；每个战令默认收起，点击展开等级档位与任务奖励。 */
function PassesPanel({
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
  const [passTab, setPassTab] = useState<PassTab | undefined>(undefined);
  if (passes.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
        没有战令数据。
      </p>
    );
  }
  const active = passes.filter((pass) => pass.active);
  const inactive = passes.filter((pass) => !pass.active);
  const resolved: PassTab = passTab ?? (active.length > 0 ? 'active' : 'inactive');
  const list = (entries: readonly BattlePassView[]): ReactNode =>
    entries.length === 0 ? (
      <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
        没有这一类的战令。
      </p>
    ) : (
      <div className="space-y-2">
        {entries.map((pass) => (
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
    );
  return (
    <Tabs
      value={resolved}
      onValueChange={(value) => setPassTab(value === 'inactive' ? 'inactive' : 'active')}
      className="gap-3"
    >
      <TabsList>
        <TabsTrigger value="active">
          进行中
          <Badge variant="secondary">{active.length}</Badge>
        </TabsTrigger>
        <TabsTrigger value="inactive">
          未开启
          <Badge variant="secondary">{inactive.length}</Badge>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="active">{list(active)}</TabsContent>
      <TabsContent value="inactive">{list(inactive)}</TabsContent>
    </Tabs>
  );
}

// ── 签到 ──────────────────────────────────────────────────────────────────────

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

// ── 奖励中心 ──────────────────────────────────────────────────────────────────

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

/** 奖励中心的一个条目（由各类数据归一化后，同时用于行与堆叠摘要）。 */
interface RewardEntry {
  key: string;
  title: string;
  detail: string;
  verdict: ClaimVerdict;
  reason?: string;
  note?: ReactNode;
  ad?: boolean;
  verb?: '领取' | '购买';
  onClaim: () => void;
}

function EntryPreview({ entry }: { entry: RewardEntry }) {
  const line = entry.reason ?? entry.detail;
  return (
    <span className="block min-w-0 space-y-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium break-words">{entry.title}</span>
        {entry.ad && (
          <Badge variant="warning" className="h-5 px-1.5 text-[10px]">
            <Clapperboard className="size-3" />
            广告
          </Badge>
        )}
        <Badge variant={VERDICT_VARIANT[entry.verdict]} className="h-5 px-1.5 text-[10px]">
          {verdictLabel(entry.verdict, entry.verb)}
        </Badge>
      </span>
      {line !== '' && <span className="block line-clamp-1 text-[11px] text-muted-foreground">{line}</span>}
    </span>
  );
}

function RewardEntryRow({
  entry,
  online,
  pendingKey,
  claimError,
}: {
  entry: RewardEntry;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
}) {
  return (
    <ClaimRow
      title={entry.title}
      detail={entry.detail}
      verdict={entry.verdict}
      reason={entry.reason}
      note={entry.note}
      ad={entry.ad}
      pending={pendingKey === entry.key}
      disabled={!online}
      error={claimError?.key === entry.key ? claimError.message : undefined}
      verb={entry.verb}
      onClaim={entry.onClaim}
    />
  );
}

/** 奖励中心页签的分组（已按结果筛选）。空分组会被省略；`stacked` 时把多条条目堆叠收起。 */
function RewardGroups({
  rewards,
  stacked,
  online,
  pendingKey,
  claimError,
  onClaim,
}: {
  rewards: CenterLists;
  /** 不可领取的分组：多条时堆叠成扑克牌样式，点开再看完整原因。 */
  stacked?: boolean;
  online: boolean;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  type RewardGroup = {
    key: string;
    title: string;
    icon: LucideIcon;
    tone: IconTone;
    entries: RewardEntry[];
  };

  const allGroups: RewardGroup[] = [
    ...REWARD_TABS.map(
      ({ category, title, icon, tone }): RewardGroup => ({
        key: `rewards-${category}`,
        title,
        icon,
        tone,
        entries: rewards.rewards
          .filter((item) => item.category === category)
          .map((item): RewardEntry => {
            const progress =
              item.progress === undefined
                ? ''
                : `进度 ${fmt(item.progress)}${item.max === undefined ? '' : `/${fmt(item.max)}`}`;
            return {
              key: `reward:${item.type}:${item.id}`,
              title: item.name,
              detail: [`#${item.id}`, item.desc ?? '', progress].filter((part) => part !== '').join(' · '),
              verdict: item.judgment.verdict,
              reason: item.judgment.reason,
              onClaim: () => onClaim({ kind: 'reward', type: item.type, id: item.id }),
            };
          }),
      }),
    ),
    {
      key: 'actionAwards',
      title: '行动奖励',
      icon: BadgeCheck,
      tone: 'emerald',
      entries: rewards.actionAwards
        .filter((item) => item.actionId !== 7)
        .map(
          (item): RewardEntry => ({
            key: `actionAward:${item.actionId}`,
            title: item.name,
            detail: `actionId ${item.actionId}`,
            verdict: item.judgment.verdict,
            reason: item.judgment.reason,
            onClaim: () => onClaim({ kind: 'actionAward', actionId: item.actionId }),
          }),
        ),
    },
    {
      key: 'mails',
      title: '系统邮件',
      icon: Mail,
      tone: 'sky',
      entries: rewards.mails.map((mail): RewardEntry => {
        const detail = [
          `奖励 ${mail.reward}`,
          mail.msg !== '' ? `消息 ${mail.msg}` : '',
          mail.endTime !== undefined ? `截止 ${time(mail.endTime)}` : '',
        ]
          .filter((part) => part !== '')
          .join(' · ');
        return {
          key: `mail:${mail.id}`,
          title: mail.title,
          detail,
          verdict: mail.judgment.verdict,
          reason: mail.judgment.reason,
          onClaim: () => onClaim({ kind: 'mail', id: mail.id }),
        };
      }),
    },
  ];
  const groups = allGroups.filter((group) => group.entries.length > 0);

  if (groups.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
        没有这一类的条目。
      </p>
    );
  }

  return (
    <div className={cn('grid grid-cols-1 gap-4', groups.length > 1 && 'md:grid-cols-2')}>
      {groups.map((group) => {
        const rows = (
          <ul className="space-y-1.5">
            {group.entries.map((entry) => (
              <RewardEntryRow
                key={entry.key}
                entry={entry}
                online={online}
                pendingKey={pendingKey}
                claimError={claimError}
              />
            ))}
          </ul>
        );
        return (
          <RewardSection
            key={group.key}
            title={group.title}
            count={group.entries.length}
            icon={group.icon}
            tone={group.tone}
          >
            {stacked === true && group.entries.length > 1 ? (
              <CardDeck
                count={group.entries.length}
                openLabel={`${group.title} ${group.entries.length} 条`}
                preview={<EntryPreview entry={group.entries[0]!} />}
              >
                {rows}
              </CardDeck>
            ) : (
              rows
            )}
          </RewardSection>
        );
      })}
    </div>
  );
}

/** 非商店类的每日免费条目：可领取的直接显示，不可领取的堆叠收起。 */
function dailyRewardEntry(
  item: AccountRewards['daily'][number],
  serverNow: number | undefined,
  onClaim: (input: ClaimInput) => void,
): RewardEntry {
  const progress =
    item.progress === undefined ? '' : `${fmt(item.progress)}${item.max === undefined ? '' : `/${fmt(item.max)}`}`;
  return {
    key: `daily:${item.key}`,
    title: item.name,
    detail: [item.groupName, item.detail, progress].filter((part) => part !== '').join(' · '),
    verdict: item.judgment.verdict,
    reason: item.judgment.reason,
    note:
      item.availableAt === undefined ? undefined : <Countdown availableAt={item.availableAt} serverNow={serverNow} />,
    ad: item.ad,
    verb: item.cost === undefined ? '领取' : '购买',
    onClaim: () => onClaim({ kind: 'daily', key: item.key }),
  };
}

function DailyFreeCard({
  items,
  online,
  serverNow,
  pendingKey,
  claimError,
  onClaim,
}: {
  items: readonly AccountRewards['daily'][number][];
  online: boolean;
  serverNow: number | undefined;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  if (items.length === 0) return null;
  const entries = items.map((item) => dailyRewardEntry(item, serverNow, onClaim));
  const claimableEntries = entries.filter((entry) => entry.verdict === 'claimable');
  const blockedEntries = entries.filter((entry) => entry.verdict !== 'claimable');
  const rows = (list: readonly RewardEntry[]): ReactNode => (
    <ul className="space-y-1.5">
      {list.map((entry) => (
        <RewardEntryRow key={entry.key} entry={entry} online={online} pendingKey={pendingKey} claimError={claimError} />
      ))}
    </ul>
  );
  return (
    <RewardSection title="每日免费" count={entries.length} icon={Sparkles} tone="amber">
      <div className="space-y-1.5">
        {claimableEntries.length > 0 && rows(claimableEntries)}
        {blockedEntries.length > 0 &&
          (blockedEntries.length > 1 ? (
            <CardDeck
              count={blockedEntries.length}
              openLabel={`不可领取的每日免费 ${blockedEntries.length} 条`}
              preview={<EntryPreview entry={blockedEntries[0]!} />}
            >
              {rows(blockedEntries)}
            </CardDeck>
          ) : (
            rows(blockedEntries)
          ))}
      </div>
    </RewardSection>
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

// ── 工具与页面 ────────────────────────────────────────────────────────────────

type RewardsTab = 'claimable' | 'blocked';
type RewardModuleTab = 'daily' | 'passes' | 'center';

/** 奖励中心某个标签页对应的列表：按分组保留通过 `keep` 判断结果的条目。 */
function pickCenter(
  rewards: AccountRewards,
  keep: (item: { judgment: { verdict: ClaimVerdict } }) => boolean,
): CenterLists {
  return {
    rewards: rewards.rewards.filter(keep),
    actionAwards: rewards.actionAwards.filter((item) => item.actionId !== 7).filter(keep),
    mails: rewards.mails.filter(keep),
  };
}

const countOfCenter = (rewards: CenterLists): number =>
  rewards.rewards.length + rewards.actionAwards.length + rewards.mails.length;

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

/** 三个页签各自的可领取数量；奖励模块导航徽章与页签徽章共用。 */
function claimableCounts(rewards: AccountRewards): { daily: number; passes: number; center: number } {
  const signs = rewards.signs;
  return {
    daily:
      rewards.daily.filter(isClaimable).length +
      rewards.activity.stages.filter(isClaimable).length +
      (isClaimable(signs.newbie) ? 1 : 0) +
      (isClaimable(signs.daily) ? 1 : 0) +
      signs.total.chests.filter(isClaimable).length +
      (isClaimable(rewards.soloTower.dailyBeacon) ? 1 : 0) +
      (rewards.friendEnergy.oneClick.available ? 1 : 0),
    passes: passClaimableKeys(rewards.passes).size,
    center: countOfCenter(pickCenter(rewards, isClaimable)),
  };
}

/** 账号当前可领取的奖励条目数量；用于模块导航徽章。 */
export function claimableRewardCount(rewards: AccountRewards | null): number {
  if (rewards === null) return 0;
  const counts = claimableCounts(rewards);
  return counts.daily + counts.passes + counts.center;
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
  const [moduleTab, setModuleTab] = useState<RewardModuleTab | undefined>(undefined);
  const [rewardsTab, setRewardsTab] = useState<RewardsTab | undefined>(undefined);
  const claimable = rewards === null ? undefined : pickCenter(rewards, isClaimable);
  const blocked = rewards === null ? undefined : pickCenter(rewards, (item) => !isClaimable(item));
  const claimableCount = claimable === undefined ? 0 : countOfCenter(claimable);
  const blockedCount = blocked === undefined ? 0 : countOfCenter(blocked);
  const counts = rewards === null ? { daily: 0, passes: 0, center: 0 } : claimableCounts(rewards);

  // 首次拿到数据时选定默认页签；之后领取导致数量变化也不跳页
  useEffect(() => {
    if (rewards === null) return;
    if (moduleTab === undefined) {
      const initial = claimableCounts(rewards);
      setModuleTab(
        initial.daily > 0 ? 'daily' : initial.passes > 0 ? 'passes' : initial.center > 0 ? 'center' : 'daily',
      );
    }
    if (rewardsTab === undefined) {
      setRewardsTab(countOfCenter(pickCenter(rewards, isClaimable)) > 0 ? 'claimable' : 'blocked');
    }
  }, [rewards, moduleTab, rewardsTab]);

  const activeTab: RewardModuleTab =
    moduleTab ?? (counts.daily > 0 ? 'daily' : counts.passes > 0 ? 'passes' : counts.center > 0 ? 'center' : 'daily');
  const activeRewardsTab: RewardsTab = rewardsTab ?? (claimableCount > 0 ? 'claimable' : 'blocked');

  const claimBadge = (count: number): ReactNode =>
    count > 0 ? (
      <Badge variant="success" className="h-5 px-1.5 text-[10px]" title={`可领取 ${count} 项`}>
        {count}
      </Badge>
    ) : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={Gift} tone="rose" />
          奖励信息
        </CardTitle>
        <CardDescription>
          {online
            ? '分每日奖励、战令、奖励中心三页。只领取真机客户端也会领取的条目；不可领取的写明原因，控制台不发起请求。标「广告」的条目需看完激励视频（有免广告特权时跳过），控制台直接发同一请求，结果以服务端为准。'
            : '账号离线，上线后才能领取。'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rewards === null ? (
          <p className="rounded-lg border border-dashed px-3 py-10 text-center text-xs text-muted-foreground">
            还没有玩家数据：上线后会自动拉取，或点右上角「刷新数据」。
          </p>
        ) : (
          <Tabs
            value={activeTab}
            onValueChange={(value) =>
              setModuleTab(value === 'passes' ? 'passes' : value === 'center' ? 'center' : 'daily')
            }
            className="gap-4"
          >
            <TabsList className="w-full sm:w-fit">
              <TabsTrigger value="daily">
                每日奖励
                {claimBadge(counts.daily)}
              </TabsTrigger>
              <TabsTrigger value="passes">
                战令
                {claimBadge(counts.passes)}
              </TabsTrigger>
              <TabsTrigger value="center">
                奖励中心
                {claimBadge(counts.center)}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="daily" className="space-y-4">
              <div className={cn('grid grid-cols-1 items-start gap-4', rewards.daily.length > 0 && 'xl:grid-cols-2')}>
                <ActivityCard
                  activity={rewards.activity}
                  online={online}
                  pendingKey={pendingKey}
                  claimError={claimError}
                  onClaim={onClaim}
                />
                <DailyFreeCard
                  items={rewards.daily}
                  online={online}
                  serverNow={serverNow}
                  pendingKey={pendingKey}
                  claimError={claimError}
                  onClaim={onClaim}
                />
              </div>
              <SignsCard
                signs={rewards.signs}
                online={online}
                pendingKey={pendingKey}
                claimError={claimError}
                onClaim={onClaim}
              />
              <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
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
              </div>
            </TabsContent>
            <TabsContent value="passes">
              <PassesPanel
                passes={rewards.passes}
                online={online}
                pendingKey={pendingKey}
                claimError={claimError}
                onClaim={onClaim}
              />
            </TabsContent>
            <TabsContent value="center" className="space-y-4">
              {claimableCount + blockedCount === 0 ? (
                <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                  当前没有进行中的通用奖励。
                </p>
              ) : (
                <Tabs
                  value={activeRewardsTab}
                  onValueChange={(value) => setRewardsTab(value === 'blocked' ? 'blocked' : 'claimable')}
                  className="gap-4"
                >
                  <TabsList>
                    <TabsTrigger value="claimable">
                      可领取
                      <Badge variant="secondary">{claimableCount}</Badge>
                    </TabsTrigger>
                    <TabsTrigger value="blocked">
                      不可领取
                      <Badge variant="secondary">{blockedCount}</Badge>
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="claimable">
                    {claimable === undefined || claimableCount === 0 ? (
                      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                        当前没有可领取的奖励。
                      </p>
                    ) : (
                      <RewardGroups
                        rewards={claimable}
                        online={online}
                        pendingKey={pendingKey}
                        claimError={claimError}
                        onClaim={onClaim}
                      />
                    )}
                  </TabsContent>
                  <TabsContent value="blocked">
                    {blocked === undefined || blockedCount === 0 ? (
                      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                        没有不可领取的奖励。
                      </p>
                    ) : (
                      <RewardGroups
                        rewards={blocked}
                        stacked
                        online={online}
                        pendingKey={pendingKey}
                        claimError={claimError}
                        onClaim={onClaim}
                      />
                    )}
                  </TabsContent>
                </Tabs>
              )}
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}
