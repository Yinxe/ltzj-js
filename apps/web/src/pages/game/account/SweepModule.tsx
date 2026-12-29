// 账号扫荡模块：普通/英雄模式关卡扫荡、BOSS 模式扫荡与活动关卡（Period）扫荡。
// 布局参考游戏的「快速扫荡」弹窗：顶部是模式切换、扫荡卡数量与资源，
// 下面是关卡列表（星级、今日剩余次数、体力消耗、掉落）与扫荡按钮；BOSS 模式
// 按大关列出各难度，显示通关/解锁/自选奖励/挑战券与金币消耗条件；活动模式
// 按活动关列出各难度，显示开放/通关/次数/体力与解锁条件。

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CircleAlert,
  Coins,
  Crown,
  Gem,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
  Skull,
  Star,
  Swords,
  Ticket,
  Zap,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type {
  AccountSweep,
  BossSweepStageView,
  BossSweepView,
  PeriodSweepStageView,
  PeriodSweepView,
  SweepActionInput,
  SweepModeView,
  SweepStageView,
} from '@shared/schemas';
import { cn } from 'cn';
import { fmt, time } from './format';

/** 共享的查询 key：账号外壳的徽章与模块共用同一份缓存。 */
export const accountSweepKey = (accountId: number) => ['game', 'account', accountId, 'sweep'] as const;

/** 当前满足全部客户端条件的扫荡项数量（关卡 + BOSS + 活动难度）；用于模块导航徽章。 */
export function sweepableSweepCount(sweep: AccountSweep | undefined): number {
  if (sweep === undefined) return 0;
  return (
    sweep.normal.sweepable +
    sweep.hero.sweepable +
    sweep.boss.stages.filter((stage) => stage.sweep.available).length +
    sweep.period.stages.filter((stage) => stage.sweep.available).length
  );
}

const STAGE_TYPE_LABEL: Record<number, string> = { 0: '普通', 1: '精英', 2: 'BOSS' };
const STAGE_TYPE_VARIANT: Record<number, 'secondary' | 'warning' | 'destructive'> = {
  0: 'secondary',
  1: 'warning',
  2: 'destructive',
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function actionKey(input: SweepActionInput | undefined): string | undefined {
  if (input === undefined) return undefined;
  if (input.kind === 'stage') return `stage:${input.mode}:${input.stageId}:${input.subStageId}`;
  if (input.kind === 'period') return `period:${input.stageId}:${input.subId}`;
  return `boss:${input.stageId}:${input.subId}`;
}

function stageKey(mode: string, stageId: number, subStageId: number): string {
  return `stage:${mode}:${stageId}:${subStageId}`;
}

function bossKey(stageId: number, subId: number): string {
  return `${stageId}:${subId}`;
}

function actionLabel(input: SweepActionInput, sweep: AccountSweep): string {
  if (input.kind === 'stage') {
    const mode = input.mode === 'normal' ? sweep.normal : sweep.hero;
    const stage = mode.stages.find((entry) => entry.stageId === input.stageId && entry.subStageId === input.subStageId);
    return stage?.name ?? `关卡 ${input.stageId}-${input.subStageId}`;
  }
  if (input.kind === 'period') {
    const stage = sweep.period.stages.find((entry) => entry.stageId === input.stageId && entry.subId === input.subId);
    return `${stage?.name ?? `活动关卡 ${input.stageId}-${input.subId}`} ×${input.count}`;
  }
  const stage = sweep.boss.stages.find((entry) => entry.stageId === input.stageId && entry.subId === input.subId);
  return `${stage?.name ?? `BOSS ${input.stageId}-${input.subId}`} ×${input.count}`;
}

/** BOSS 一次扫荡的消耗预览，与客户端 `PlayerData.getBossTicketPrizes` 一致。 */
function bossCostPreview(boss: BossSweepView, stage: BossSweepStageView, count: number) {
  const free = Math.min(count, boss.ticketCount);
  const buy = Math.max(0, count - free);
  const prices = boss.ticketBuyPrices;
  const usable = boss.ticketBuyCount > 0 && boss.ticketBuyCount <= prices.length;
  const start = prices.length - boss.ticketBuyCount;
  let diamond = 0;
  if (buy > 0 && usable) {
    const size = Math.min(buy, prices.length);
    for (let offset = 0; offset < size; offset++) diamond += prices[start + offset] ?? 0;
  }
  return { coin: stage.prize * count, free, buy, diamond };
}

function Stars({ stars }: { stars: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" title={`${stars} 星`}>
      {[0, 1, 2].map((index) => (
        <Star
          key={index}
          className={cn('size-3.5', index < stars ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/35')}
        />
      ))}
    </span>
  );
}

function ResourceChip({
  icon,
  label,
  value,
  tone = 'text-muted-foreground',
}: {
  icon: typeof Ticket;
  label: string;
  value: string;
  tone?: string;
}) {
  const Icon = icon;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/25 px-2.5 py-1 text-xs">
      <Icon className={cn('size-3.5', tone)} />
      {label} <span className="font-medium tabular-nums text-foreground/85">{value}</span>
    </span>
  );
}

function StageRow({
  stage,
  online,
  pendingKey,
  onSweep,
}: {
  stage: SweepStageView;
  online: boolean;
  pendingKey: string | undefined;
  onSweep: (input: SweepActionInput) => void;
}) {
  const key = stageKey(stage.mode, stage.stageId, stage.subStageId);
  const pending = pendingKey === key;
  const available = stage.sweep.available;
  const disabled = !online || pendingKey !== undefined || !available;
  return (
    <li
      className={cn(
        'rounded-xl border px-3 py-2.5 transition-colors',
        available
          ? 'border-emerald-500/25 bg-emerald-500/[0.04] hover:border-emerald-500/40'
          : 'border-border/80 bg-background/55 hover:border-border',
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="font-medium break-words">{stage.name}</span>
            <Badge variant={STAGE_TYPE_VARIANT[stage.stageType] ?? 'secondary'}>
              {STAGE_TYPE_LABEL[stage.stageType] ?? `类型 ${stage.stageType}`}
            </Badge>
            <Stars stars={stage.stars} />
            {stage.remainTimes > 0 ? (
              <Badge variant="info">
                今日剩余 {stage.remainTimes}
                {stage.limit >= 0 ? `/${stage.limit}` : ''}
              </Badge>
            ) : (
              <Badge variant="secondary">今日次数已用完</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Zap className="size-3.5 text-emerald-500" />
              体力 -{fmt(stage.energyCost)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Swords className="size-3.5 text-sky-500" />
              扫荡卡 -1
            </span>
            <span>需三星通关</span>
            {stage.dropsText !== '' && <span className="break-words">掉落：{stage.dropsText}</span>}
          </div>
          {!available && stage.sweep.reason !== undefined && (
            <p className="text-xs text-amber-700 dark:text-amber-300">{stage.sweep.reason}（客户端不会发这个请求）</p>
          )}
        </div>
        <Button
          size="sm"
          className="shrink-0 shadow-sm"
          disabled={disabled}
          title={!online ? '账号离线，先上线再扫荡' : stage.sweep.reason}
          onClick={() =>
            onSweep({
              kind: 'stage',
              mode: stage.mode,
              stageId: stage.stageId,
              subStageId: stage.subStageId,
            })
          }
        >
          {pending ? <LoaderCircle className="animate-spin" /> : <Swords />}
          {pending ? '扫荡中…' : '扫荡'}
        </Button>
      </div>
    </li>
  );
}

function ModePanel({
  mode,
  title,
  online,
  pendingKey,
  onSweep,
}: {
  mode: SweepModeView;
  title: string;
  online: boolean;
  pendingKey: string | undefined;
  onSweep: (input: SweepActionInput) => void;
}) {
  const [onlySweepable, setOnlySweepable] = useState(true);
  const stages = onlySweepable ? mode.stages.filter((stage) => stage.sweep.available) : mode.stages;
  return (
    <div className="space-y-3">
      {!mode.sweepUnlocked && (
        <Alert>
          <CircleAlert />
          <AlertTitle>关卡扫荡尚未开启</AlertTitle>
          <AlertDescription>{mode.sweepLockReason ?? '通过关卡 24 后开启扫荡功能。'}</AlertDescription>
        </Alert>
      )}
      {!mode.unlocked && (
        <Alert>
          <CircleAlert />
          <AlertTitle>{title}快速扫荡尚未开启</AlertTitle>
          <AlertDescription>{mode.lockReason ?? '继续推进关卡以开启快速扫荡。'}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {title}：共 {mode.stages.length} 关，其中{' '}
          <span className="font-medium text-emerald-600 dark:text-emerald-300">{mode.sweepable}</span> 关满足扫荡条件。
        </p>
        <Button variant="outline" size="sm" onClick={() => setOnlySweepable((value) => !value)}>
          {onlySweepable ? '显示全部关卡' : '只看可扫荡'}
        </Button>
      </div>
      {stages.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
          {onlySweepable
            ? '当前没有满足扫荡条件的关卡（需要三星通关、有扫荡卡且次数/体力足够）。'
            : '没有已解锁的关卡。'}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {stages.map((stage) => (
            <StageRow
              key={stageKey(stage.mode, stage.stageId, stage.subStageId)}
              stage={stage}
              online={online}
              pendingKey={pendingKey}
              onSweep={onSweep}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function BossStageRow({
  boss,
  stage,
  count,
  force,
  online,
  pendingKey,
  onCount,
  onSweep,
}: {
  boss: BossSweepView;
  stage: BossSweepStageView;
  count: number;
  force: boolean;
  online: boolean;
  pendingKey: string | undefined;
  onCount: (next: number) => void;
  onSweep: (input: SweepActionInput) => void;
}) {
  const key = `boss:${stage.stageId}:${stage.subId}`;
  const pending = pendingKey === key;
  const available = stage.sweep.available;
  const maxCount = Math.max(1, stage.maxCount);
  const effective = Math.min(Math.max(1, count), maxCount);
  const cost = bossCostPreview(boss, stage, effective);
  const disabled = !online || pendingKey !== undefined || (!available && !force);
  const title = !online
    ? '账号离线，先上线再扫荡'
    : force && !available
      ? `强制尝试（忽略客户端条件）：${stage.sweep.reason ?? '当前条件不满足'}`
      : stage.sweep.reason;
  return (
    <li
      className={cn(
        'rounded-xl border px-3 py-2.5 transition-colors',
        available
          ? 'border-amber-500/25 bg-amber-500/[0.05] hover:border-amber-500/40'
          : 'border-border/80 bg-background/55 hover:border-border',
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="font-medium">{stage.name}</span>
            {stage.passed ? (
              <Badge variant="success">已击败</Badge>
            ) : (
              <Badge variant="secondary">
                <Skull />
                未通关
              </Badge>
            )}
            <Badge variant={stage.weekly ? 'violet' : 'info'}>{stage.weekly ? '本周次数' : '今日次数'}</Badge>
            <Badge variant="outline">剩余 {stage.leftTimes}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Coins className="size-3.5 text-amber-500" />
              每次消耗金币 {fmt(stage.prize)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Ticket className="size-3.5 text-violet-500" />
              挑战券
            </span>
            {stage.dropsText !== '' && <span className="break-words">掉落：{stage.dropsText}</span>}
          </div>
          {!available && stage.sweep.reason !== undefined && (
            <p className="text-xs text-amber-700 dark:text-amber-300">{stage.sweep.reason}（客户端不会发这个请求）</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {stage.maxCount > 1 && (
            <div className="inline-flex items-center gap-1 rounded-lg border bg-background/70 p-0.5">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="减少次数"
                disabled={effective <= 1}
                onClick={() => onCount(effective - 1)}
              >
                <Minus />
              </Button>
              <span className="min-w-8 text-center text-sm font-medium tabular-nums">{effective}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="增加次数"
                disabled={effective >= maxCount}
                onClick={() => onCount(effective + 1)}
              >
                <Plus />
              </Button>
            </div>
          )}
          {(stage.maxCount > 0 || force) && (
            <div className="text-right text-[11px] leading-tight text-muted-foreground">
              <div className="tabular-nums">
                金币 {fmt(cost.coin)} · 券 {cost.free}
                {cost.buy > 0 ? ` + 买 ${cost.buy}(${fmt(cost.diamond)} 钻)` : ''}
              </div>
              {stage.weekly && <div>每周刷新难度一次只能扫荡 1 次</div>}
            </div>
          )}
          <Button
            size="sm"
            className="shadow-sm"
            disabled={disabled}
            title={title}
            onClick={() =>
              onSweep({
                kind: 'boss',
                stageId: stage.stageId,
                subId: stage.subId,
                count: effective,
                ...(force ? { force: true } : {}),
              })
            }
          >
            {pending ? <LoaderCircle className="animate-spin" /> : <Swords />}
            {pending ? '扫荡中…' : '扫荡'}
          </Button>
        </div>
      </div>
    </li>
  );
}

function BossPanel({
  boss,
  counts,
  force,
  online,
  pendingKey,
  onCount,
  onForce,
  onSweep,
}: {
  boss: BossSweepView;
  counts: Record<string, number>;
  force: boolean;
  online: boolean;
  pendingKey: string | undefined;
  onCount: (key: string, next: number) => void;
  onForce: (next: boolean) => void;
  onSweep: (input: SweepActionInput) => void;
}) {
  const groups: Array<{ stageId: number; name: string; entries: BossSweepStageView[] }> = [];
  for (const stage of boss.stages) {
    let group = groups.find((entry) => entry.stageId === stage.stageId);
    if (group === undefined) {
      group = { stageId: stage.stageId, name: stage.stageName, entries: [] };
      groups.push(group);
    }
    group.entries.push(stage);
  }
  return (
    <div className="space-y-3">
      {!boss.unlocked && (
        <Alert>
          <CircleAlert />
          <AlertTitle>BOSS 模式尚未开启</AlertTitle>
          <AlertDescription>{boss.lockReason ?? '通过关卡 32 后开启 BOSS 模式。'}</AlertDescription>
        </Alert>
      )}
      {!boss.privilege && (
        <Alert>
          <CircleAlert />
          <AlertTitle>需要特权卡</AlertTitle>
          <AlertDescription>{boss.privilegeReason ?? '激活特权卡后才可以扫荡 BOSS 模式。'}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={force ? 'destructive' : 'outline'} size="sm" onClick={() => onForce(!force)}>
          {force ? '关闭强制尝试' : '强制尝试（忽略客户端条件）'}
        </Button>
        <Badge variant={boss.privilege ? 'success' : 'secondary'}>
          <Crown />
          {boss.privilege ? '特权卡已激活' : '特权卡未激活'}
        </Badge>
        <Badge variant={boss.ticketCount + boss.ticketBuyCount > 0 ? 'violet' : 'destructive'}>
          <Ticket />
          BOSS 挑战券 {boss.ticketCount}
        </Badge>
        <Badge variant="outline">可购买次数 {boss.ticketBuyCount}</Badge>
        <Badge variant="outline">下一张 {fmt(boss.ticketNextPrice)} 钻</Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        BOSS 模式扫荡不消耗扫荡卡与体力：每次消耗金币（各难度不同）和 1 张 BOSS 挑战券，免费用完后按 `bossPkCost1`
        用钻石购买；需要已通关该难度，极难/噩梦还需先选完自选奖励。
      </p>
      {force && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive">
          强制尝试已开启：会绕过特权卡 / 通关 / 次数 / 金币等客户端校验直接发送
          UpCmdBossSweep（明确偏离真实客户端行为），仅用于确认服务端是否强制校验；成功后仍按规则扣除本地快照。
        </p>
      )}
      {groups.map((group) => {
        const passedCount = group.entries.filter((entry) => entry.passed).length;
        return (
          <section key={group.stageId} className="min-w-0 space-y-2 rounded-xl border bg-muted/15 p-3">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <IconTile icon={Crown} tone="amber" size="sm" />
              {group.name}
              <Badge variant="secondary" className="ml-auto tabular-nums">
                已击败 {passedCount}/{group.entries.length}
              </Badge>
            </h3>
            <ul className="space-y-1.5">
              {group.entries.map((stage) => {
                const key = bossKey(stage.stageId, stage.subId);
                return (
                  <BossStageRow
                    key={key}
                    boss={boss}
                    stage={stage}
                    count={counts[key] ?? 1}
                    force={force}
                    online={online}
                    pendingKey={pendingKey}
                    onCount={(next) => onCount(key, next)}
                    onSweep={onSweep}
                  />
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function PeriodStageRow({
  stage,
  count,
  force,
  online,
  pendingKey,
  onCount,
  onSweep,
}: {
  stage: PeriodSweepStageView;
  count: number;
  force: boolean;
  online: boolean;
  pendingKey: string | undefined;
  onCount: (next: number) => void;
  onSweep: (input: SweepActionInput) => void;
}) {
  const key = `period:${stage.stageId}:${stage.subId}`;
  const pending = pendingKey === key;
  const available = stage.sweep.available;
  const maxCount = Math.max(1, stage.maxCount);
  const effective = Math.min(Math.max(1, count), maxCount);
  const energyCost = stage.energyCost * effective;
  const disabled = !online || pendingKey !== undefined || (!available && !force);
  const title = !online
    ? '账号离线，先上线再扫荡'
    : force && !available
      ? `强制尝试（忽略客户端条件）：${stage.sweep.reason ?? '当前条件不满足'}`
      : stage.sweep.reason;
  return (
    <li
      className={cn(
        'rounded-xl border px-3 py-2.5 transition-colors',
        available
          ? 'border-emerald-500/25 bg-emerald-500/[0.04] hover:border-emerald-500/40'
          : 'border-border/80 bg-background/55 hover:border-border',
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="font-medium">{stage.name}</span>
            {stage.passed ? <Badge variant="success">已通关</Badge> : <Badge variant="secondary">未通关</Badge>}
            <Badge variant={stage.open ? 'info' : 'secondary'}>{stage.open ? '今日开放' : '已关闭'}</Badge>
            <Badge variant="outline">剩余 {stage.leftTimes}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Zap className="size-3.5 text-emerald-500" />
              每次消耗体力 {fmt(stage.energyCost)}
            </span>
            {stage.dropsText !== '' && <span className="break-words">掉落：{stage.dropsText}</span>}
          </div>
          {!available && stage.sweep.reason !== undefined && (
            <p className="text-xs text-amber-700 dark:text-amber-300">{stage.sweep.reason}（客户端不会发这个请求）</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {stage.maxCount > 1 && (
            <div className="inline-flex items-center gap-1 rounded-lg border bg-background/70 p-0.5">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="减少次数"
                disabled={effective <= 1}
                onClick={() => onCount(effective - 1)}
              >
                <Minus />
              </Button>
              <span className="min-w-8 text-center text-sm font-medium tabular-nums">{effective}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="增加次数"
                disabled={effective >= maxCount}
                onClick={() => onCount(effective + 1)}
              >
                <Plus />
              </Button>
            </div>
          )}
          {(stage.maxCount > 0 || force) && (
            <div className="text-right text-[11px] leading-tight text-muted-foreground">
              <div className="tabular-nums">体力 {fmt(energyCost)}</div>
            </div>
          )}
          <Button
            size="sm"
            className="shadow-sm"
            disabled={disabled}
            title={title}
            onClick={() =>
              onSweep({
                kind: 'period',
                stageId: stage.stageId,
                subId: stage.subId,
                count: effective,
                ...(force ? { force: true } : {}),
              })
            }
          >
            {pending ? <LoaderCircle className="animate-spin" /> : <Swords />}
            {pending ? '扫荡中…' : '扫荡'}
          </Button>
        </div>
      </div>
    </li>
  );
}

function PeriodPanel({
  period,
  counts,
  force,
  online,
  pendingKey,
  onCount,
  onForce,
  onSweep,
}: {
  period: PeriodSweepView;
  counts: Record<string, number>;
  force: boolean;
  online: boolean;
  pendingKey: string | undefined;
  onCount: (key: string, next: number) => void;
  onForce: (next: boolean) => void;
  onSweep: (input: SweepActionInput) => void;
}) {
  const groups: Array<{ stageId: number; name: string; entries: PeriodSweepStageView[] }> = [];
  for (const stage of period.stages) {
    let group = groups.find((entry) => entry.stageId === stage.stageId);
    if (group === undefined) {
      group = { stageId: stage.stageId, name: stage.stageName, entries: [] };
      groups.push(group);
    }
    group.entries.push(stage);
  }
  return (
    <div className="space-y-3">
      {!period.unlocked && (
        <Alert>
          <CircleAlert />
          <AlertTitle>活动关卡尚未开启</AlertTitle>
          <AlertDescription>{period.lockReason ?? '通过关卡 16 后开启活动关卡。'}</AlertDescription>
        </Alert>
      )}
      {!period.privilege && (
        <Alert>
          <CircleAlert />
          <AlertTitle>需要特权卡</AlertTitle>
          <AlertDescription>{period.privilegeReason ?? '激活特权卡后才可以扫荡活动模式。'}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={force ? 'destructive' : 'outline'} size="sm" onClick={() => onForce(!force)}>
          {force ? '关闭强制尝试' : '强制尝试（忽略客户端条件）'}
        </Button>
        <Badge variant={period.privilege ? 'success' : 'secondary'}>
          <Crown />
          {period.privilege ? '特权卡已激活' : '特权卡未激活'}
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        活动关卡扫荡（UpCmdPeriodSweep）需要特权卡「可以扫荡活动模式」；消耗体力（energyCost ×
        次数），要求该活动关今日开放、该难度已通关、剩余次数 &gt;
        0。无特权卡时的「闪击」是另一条多倍挑战入口（StageMultiActivity，通过关卡 72 开启，真实战斗结算，不是扫荡）。
      </p>
      {force && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive">
          强制尝试已开启：会绕过特权卡 / 开放 / 通关 / 次数 / 体力等客户端校验直接发送
          UpCmdPeriodSweep（明确偏离真实客户端行为），仅用于确认服务端是否强制校验。
        </p>
      )}
      {groups.map((group) => {
        const passedCount = group.entries.filter((entry) => entry.passed).length;
        return (
          <section key={group.stageId} className="min-w-0 space-y-2 rounded-xl border bg-muted/15 p-3">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <IconTile icon={Zap} tone="emerald" size="sm" />
              {group.name}
              <Badge variant="secondary" className="ml-auto tabular-nums">
                已通关 {passedCount}/{group.entries.length}
              </Badge>
            </h3>
            <ul className="space-y-1.5">
              {group.entries.map((stage) => {
                const key = bossKey(stage.stageId, stage.subId);
                return (
                  <PeriodStageRow
                    key={key}
                    stage={stage}
                    count={counts[key] ?? 1}
                    force={force}
                    online={online}
                    pendingKey={pendingKey}
                    onCount={(next) => onCount(key, next)}
                    onSweep={onSweep}
                  />
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function SweepModule({ accountId, online }: { accountId: number; online: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<'normal' | 'hero' | 'boss' | 'period'>('normal');
  const [bossCounts, setBossCounts] = useState<Record<string, number>>({});
  const [forceBoss, setForceBoss] = useState(false);
  const [forcePeriod, setForcePeriod] = useState(false);

  const query = useQuery({
    queryKey: accountSweepKey(accountId),
    queryFn: () => api.game.accountSweep(accountId),
    retry: false,
    refetchInterval: 60_000,
  });

  const refresh = useMutation({
    mutationFn: () => api.game.refreshAccount(accountId),
    onSuccess: () => {
      setActionError(undefined);
      void queryClient.invalidateQueries({ queryKey: ['game', 'account', accountId], exact: true });
      void queryClient.invalidateQueries({ queryKey: accountSweepKey(accountId) });
      toast.add({ title: '数据已刷新', description: '已重新拉取玩家索引与主界面批量数据', type: 'success' });
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '刷新失败', description: message, type: 'error' });
    },
  });

  const action = useMutation({
    mutationFn: (input: SweepActionInput) => api.game.sweepAction(accountId, input),
    onMutate: () => setActionError(undefined),
    onSuccess: (outcome, input) => {
      queryClient.setQueryData(accountSweepKey(accountId), outcome.sweep);
      if (outcome.ok) {
        void queryClient.invalidateQueries({ queryKey: ['game', 'account', accountId], exact: true });
      }
      if (!outcome.ok) {
        const message = outcome.message ?? '扫荡被服务端拒绝';
        setActionError(message);
        toast.add({ title: '扫荡失败', description: message, type: 'error' });
        return;
      }
      toast.add({
        title: '扫荡成功',
        description: actionLabel(input, outcome.sweep),
        type: 'success',
      });
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '扫荡失败', description: message, type: 'error' });
    },
  });

  const data = query.data;
  const pendingKey = action.isPending ? actionKey(action.variables) : undefined;
  const refreshing = query.isFetching || refresh.isPending;
  const onSweep = (input: SweepActionInput) => action.mutate(input);
  const setBossCount = (key: string, next: number) => setBossCounts((current) => ({ ...current, [key]: next }));

  return (
    <div className="space-y-4">
      {query.isPending ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Swords} tone="sky" />
              快速扫荡
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {Array.from({ length: 3 }, (_, row) => (
              <Skeleton key={row} className="h-20 w-full" />
            ))}
          </CardContent>
        </Card>
      ) : query.isError ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Swords} tone="sky" />
              快速扫荡
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>扫荡数据加载失败</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>{errorText(query.error)}</span>
                <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                  <RefreshCw /> 重试
                </Button>
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : data !== undefined ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Swords} tone="sky" />
              快速扫荡
            </CardTitle>
            <CardDescription>
              {data.snapshotAt === undefined ? '按当前快照展示' : `快照于 ${time(data.snapshotAt)}`}
              ；关卡扫荡消耗 1 张扫荡卡与该关体力，需要三星通关。
            </CardDescription>
            <CardAction>
              <Button variant="outline" size="sm" disabled={!online || refreshing} onClick={() => refresh.mutate()}>
                <RefreshCw className={refreshing ? 'animate-spin' : undefined} />
                {refreshing ? '刷新中…' : '刷新数据'}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4">
            {actionError !== undefined && (
              <p
                className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
                role="alert"
              >
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span className="break-words">{actionError}</span>
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={data.card.count >= data.card.need ? 'success' : 'destructive'}>
                <Swords />
                扫荡卡 ×{fmt(data.card.count)}
              </Badge>
              <ResourceChip icon={Zap} label="体力" value={fmt(data.energy)} tone="text-emerald-500" />
              <ResourceChip icon={Coins} label="金币" value={fmt(data.coin)} tone="text-amber-500" />
              <ResourceChip icon={Gem} label="钻石" value={fmt(data.diamond)} tone="text-sky-500" />
              {data.bagFull && (
                <Badge variant="warning">
                  <CircleAlert />
                  背包已满
                </Badge>
              )}
              {!online && <span className="text-xs text-muted-foreground">账号离线：可以查看，上线后才能扫荡。</span>}
            </div>
            <Tabs
              value={tab}
              onValueChange={(value) =>
                setTab(value === 'hero' ? 'hero' : value === 'boss' ? 'boss' : value === 'period' ? 'period' : 'normal')
              }
              className="gap-4"
            >
              <TabsList>
                <TabsTrigger value="normal">
                  普通模式
                  <Badge variant="secondary">{data.normal.sweepable}</Badge>
                </TabsTrigger>
                <TabsTrigger value="hero">
                  英雄模式
                  <Badge variant="secondary">{data.hero.sweepable}</Badge>
                </TabsTrigger>
                <TabsTrigger value="boss">
                  BOSS 模式
                  <Badge variant="secondary">{data.boss.stages.filter((stage) => stage.sweep.available).length}</Badge>
                </TabsTrigger>
                <TabsTrigger value="period">
                  活动模式
                  <Badge variant="secondary">
                    {data.period.stages.filter((stage) => stage.sweep.available).length}
                  </Badge>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="normal">
                <ModePanel
                  mode={data.normal}
                  title="普通模式"
                  online={online}
                  pendingKey={pendingKey}
                  onSweep={onSweep}
                />
              </TabsContent>
              <TabsContent value="hero">
                <ModePanel
                  mode={data.hero}
                  title="英雄模式"
                  online={online}
                  pendingKey={pendingKey}
                  onSweep={onSweep}
                />
              </TabsContent>
              <TabsContent value="boss">
                <BossPanel
                  boss={data.boss}
                  counts={bossCounts}
                  force={forceBoss}
                  online={online}
                  pendingKey={pendingKey}
                  onCount={setBossCount}
                  onForce={setForceBoss}
                  onSweep={onSweep}
                />
              </TabsContent>
              <TabsContent value="period">
                <PeriodPanel
                  period={data.period}
                  counts={bossCounts}
                  force={forcePeriod}
                  online={online}
                  pendingKey={pendingKey}
                  onCount={setBossCount}
                  onForce={setForcePeriod}
                  onSweep={onSweep}
                />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
