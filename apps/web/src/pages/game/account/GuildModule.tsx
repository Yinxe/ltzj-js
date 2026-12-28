// The account 战队 (guild) module: guild overview, the guild boss (status, sweep and damage/stage
// rewards) and the daily contributions. Every action is the real client's own request and is gated
// by the same conditions the client checks before sending it.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CircleAlert, Coins, Flame, Gift, HandCoins, LoaderCircle, RefreshCw, Shield, Swords, Target, Users,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type {
  AccountGuild, AccountGuildBoss, AccountGuildContributeOption, GuildActionInput, PlayerSummary,
} from '@shared/schemas';
import { ClaimRow } from './ClaimRow';
import { fmt, time } from './format';

/** Shared query key so the account shell can show a badge and the module can reuse the same cache. */
export const accountGuildKey = (accountId: number) => ['game', 'account', accountId, 'guild'] as const;

/** How many boss rewards can be claimed right now; used by the module nav badge. */
export function claimableGuildCount(guild: AccountGuild | undefined): number {
  const boss = guild?.boss;
  if (boss === undefined || boss === null) return 0;
  return boss.dailyRewards.filter((row) => row.judgment.verdict === 'claimable').length
    + boss.stageRewards.filter((row) => row.judgment.verdict === 'claimable').length;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function pendingKeyOf(input: GuildActionInput | undefined): string | undefined {
  if (input === undefined) return undefined;
  if (input.kind === 'sweep') return 'sweep';
  if (input.kind === 'reward') return `reward:${input.type}`;
  return `contribute:${input.type}:${input.num}`;
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg border bg-muted/15 px-2.5 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium tabular-nums break-words">{value}</dd>
      {hint !== undefined && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function SectionTitle({ icon, tone, title, hint }: { icon: typeof Swords; tone: 'amber' | 'emerald' | 'violet' | 'rose' | 'sky'; title: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <IconTile icon={icon} tone={tone} size="sm" />
      <h3 className="text-sm font-medium">{title}</h3>
      {hint !== undefined && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function BossSweepPanel({
  boss,
  online,
  pendingKey,
  onSweep,
}: {
  boss: AccountGuildBoss;
  online: boolean;
  pendingKey: string | undefined;
  onSweep: () => void;
}) {
  const { sweep } = boss;
  const pending = pendingKey === 'sweep';
  return (
    <div className="rounded-xl border border-amber-500/25 bg-gradient-to-br from-amber-500/[0.07] to-transparent p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
            <Flame className="size-3.5 text-amber-500" />
            扫荡战队 BOSS
          </div>
          <p className="text-xs text-muted-foreground">
            消耗扫荡卡 ×{sweep.cardNeed}（背包现有 {fmt(sweep.cardCount)}），
            预计造成伤害 {fmt(sweep.estimate)}（本周 {fmt(sweep.weekEstimate)} / 今日 {fmt(sweep.todayEstimate)}，
            {sweep.isWeekHigher ? `按本周最高伤害 × ${sweep.percent}%` : '按今日最高伤害'}）。
          </p>
          {!sweep.available && sweep.reason !== undefined && (
            <p className="text-xs text-amber-700 dark:text-amber-300">{sweep.reason}</p>
          )}
        </div>
        <Button
          size="sm"
          className="shrink-0 shadow-sm"
          disabled={!online || pendingKey !== undefined || !sweep.available}
          title={!online ? '账号离线，先上线再扫荡' : sweep.reason}
          onClick={onSweep}
        >
          {pending ? <LoaderCircle className="animate-spin" /> : <Swords />}
          {pending ? '扫荡中…' : '扫荡战队 BOSS'}
        </Button>
      </div>
    </div>
  );
}

function BossSection({
  boss,
  online,
  pendingKey,
  onSweep,
  onReward,
}: {
  boss: AccountGuildBoss | null;
  online: boolean;
  pendingKey: string | undefined;
  onSweep: () => void;
  onReward: (type: 1 | 2) => void;
}) {
  if (boss === null) return null;
  if (!boss.unlocked) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
        {boss.lockReason ?? '战队 BOSS 尚未解锁。'}
      </p>
    );
  }
  const pendingDaily = pendingKey === 'reward:1';
  const pendingStage = pendingKey === 'reward:2';
  const busy = pendingKey !== undefined;
  return (
    <div className="space-y-4">
      {!boss.loaded && (
        <Alert>
          <CircleAlert />
          <AlertTitle>还没有拉取战队 BOSS 信息</AlertTitle>
          <AlertDescription>点右上角「刷新」拉取当前 BOSS 的场次、时间和奖励状态。</AlertDescription>
        </Alert>
      )}
      <div className="rounded-xl border bg-muted/15 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={boss.canBattle ? 'success' : 'secondary'}>
            {boss.canBattle ? '挑战中' : '公示中'}
          </Badge>
          {boss.bossId > 0 && <Badge variant="outline">BOSS #{boss.bossId}</Badge>}
          {boss.stageMax && <Badge variant="violet">已达最高阶段</Badge>}
          {boss.canChallengeTime > 0 && !boss.canChallenge && (
            <Badge variant="info">可挑战时间 {time(boss.canChallengeTime)}</Badge>
          )}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          <Stat label="今日伤害" value={fmt(boss.bossDamage)} hint={`今日最高 ${fmt(boss.dailyDmgMax)}`} />
          <Stat label="本周最高伤害" value={fmt(boss.weekDmgMax)} hint={`扫荡按 ${boss.sweep.percent}% 估算`} />
          <Stat
            label="当前阶段"
            value={`第 ${boss.bossCurStage} 阶段`}
            hint={`血量 ${boss.bossCurHpPercent}%`}
          />
          <Stat
            label="剩余挑战次数"
            value={`${boss.challengeRemainTimes} / ${boss.challengeRemainTimes + boss.bossChallengeTimes}`}
            hint={`已挑战 ${boss.bossChallengeTimes} 次`}
          />
          <Stat
            label="时间"
            value={boss.bossBattleOverTime > 0 ? time(boss.bossBattleOverTime) : '—'}
            hint="本场结束时间"
          />
        </dl>
      </div>
      <BossSweepPanel boss={boss} online={online} pendingKey={pendingKey} onSweep={onSweep} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="min-w-0 space-y-2 rounded-xl border bg-background/60 p-3">
          <SectionTitle icon={Target} tone="amber" title="每日伤害奖励" hint={`已造成 ${fmt(boss.bossDamage)} 伤害`} />
          {boss.dailyRewards.length === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
              没有每日伤害奖励配置。
            </p>
          ) : (
            <ul className="space-y-1.5">
              {boss.dailyRewards.map((row) => (
                <ClaimRow
                  key={row.id}
                  title={`累计伤害 ${fmt(row.damage)}`}
                  detail={`${row.rewardsText} · 进度 ${Math.round(row.progress * 100)}%`}
                  verdict={row.judgment.verdict}
                  reason={row.judgment.reason}
                  pending={pendingDaily}
                  disabled={!online || busy || !boss.dailyRewardAction.available}
                  onClaim={() => onReward(1)}
                />
              ))}
            </ul>
          )}
        </section>
        <section className="min-w-0 space-y-2 rounded-xl border bg-background/60 p-3">
          <SectionTitle
            icon={Gift}
            tone="violet"
            title="阶段奖励"
            hint={`第 ${boss.bossCurStage} 阶段 · ${boss.bossCurHpPercent}%`}
          />
          {boss.stageRewards.length === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
              没有阶段奖励配置。
            </p>
          ) : (
            <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
              {boss.stageRewards.map((row) => (
                <ClaimRow
                  key={row.stage}
                  title={`${row.stageName}（累计 ${fmt(row.damage)} 伤害）`}
                  detail={row.rewardsText}
                  verdict={row.judgment.verdict}
                  reason={row.judgment.reason}
                  pending={pendingStage}
                  disabled={!online || busy || !boss.stageRewardAction.available}
                  onClaim={() => onReward(2)}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function ContributeCard({
  option,
  online,
  player,
  pendingKey,
  onContribute,
}: {
  option: AccountGuildContributeOption;
  online: boolean;
  player: PlayerSummary | null;
  pendingKey: string | undefined;
  onContribute: (num: number) => void;
}) {
  const costName = option.type === 2 ? '钻石' : '金币';
  const current = option.type === 2 ? player?.diamond : player?.coin;
  const singleKey = `contribute:${option.type}:1`;
  const allKey = `contribute:${option.type}:${option.remainTimes}`;
  const pendingSingle = pendingKey === singleKey;
  const pendingAll = option.remainTimes > 1 && pendingKey === allKey;
  const busy = pendingKey !== undefined;
  return (
    <div className="min-w-0 space-y-2.5 rounded-xl border bg-background/60 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
            {option.name}
            <Badge variant={option.remainTimes > 0 ? 'info' : 'secondary'}>
              剩余 {option.remainTimes} / {option.limitNum} 次
            </Badge>
          </h4>
          <p className="mt-1 text-xs break-words text-muted-foreground">{option.rewardsText}</p>
        </div>
        <Badge variant="outline">
          {fmt(option.costNum)} {costName} / 次
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        已捐献 {option.used} 次
        {current === undefined ? '' : ` · 当前持有 ${fmt(current)} ${costName}`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="shadow-sm"
          disabled={!online || busy || !option.single.available}
          title={!online ? '账号离线，先上线再捐献' : option.single.reason}
          onClick={() => onContribute(1)}
        >
          {pendingSingle ? <LoaderCircle className="animate-spin" /> : <HandCoins />}
          {pendingSingle ? '捐献中…' : `捐献 1 次（${fmt(option.costNum)} ${costName}）`}
        </Button>
        {option.remainTimes > 1 && (
          <Button
            variant="outline"
            size="sm"
            disabled={!online || busy || !option.all.available}
            title={option.all.reason}
            onClick={() => onContribute(option.remainTimes)}
          >
            {pendingAll ? <LoaderCircle className="animate-spin" /> : <Coins />}
            {pendingAll ? '捐献中…' : `全部捐献（${option.remainTimes} 次，${fmt(option.costNum * option.remainTimes)} ${costName}）`}
          </Button>
        )}
      </div>
      {!option.single.available && option.single.reason !== undefined && (
        <p className="text-xs text-muted-foreground">{option.single.reason}</p>
      )}
      {option.remainTimes > 1 && !option.all.available && option.all.reason !== undefined && (
        <p className="text-xs text-muted-foreground">{option.all.reason}</p>
      )}
    </div>
  );
}

export function GuildModule({ accountId, online, player }: { accountId: number; online: boolean; player: PlayerSummary | null }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const autoRefreshed = useRef(false);

  const query = useQuery({
    queryKey: accountGuildKey(accountId),
    queryFn: () => api.game.accountGuild(accountId),
    retry: false,
    refetchInterval: 60_000,
  });

  const refresh = useMutation({
    mutationFn: () => api.game.refreshGuild(accountId),
    onSuccess: (next) => {
      setActionError(undefined);
      queryClient.setQueryData(accountGuildKey(accountId), next);
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '战队刷新失败', description: message, type: 'error' });
    },
  });
  const refreshGuild = refresh.mutate;

  // Opening the guild screens on the real client sends GuildInfo/Detail/BossInfo; do it once when
  // the stored snapshot does not have them yet.
  useEffect(() => {
    if (!online || query.data === undefined || autoRefreshed.current) return;
    const data = query.data;
    const needs = data.unlocked && data.inGuild
      && (!data.guild?.name || (data.boss?.unlocked === true && !data.boss.loaded));
    if (!needs) return;
    autoRefreshed.current = true;
    refreshGuild();
  }, [online, query.data, refreshGuild]);

  const action = useMutation({
    mutationFn: (input: GuildActionInput) => api.game.guildAction(accountId, input),
    onMutate: () => {
      setActionError(undefined);
    },
    onSuccess: (outcome, input) => {
      queryClient.setQueryData(accountGuildKey(accountId), outcome.guild);
      if (outcome.ok) {
        // the action changed the player snapshot too (coins, sweep cards, snapshot time)
        void queryClient.invalidateQueries({ queryKey: ['game', 'account', accountId], exact: true });
      }
      if (!outcome.ok) {
        const message = outcome.message ?? '战队操作被服务端拒绝';
        setActionError(message);
        toast.add({ title: '操作失败', description: message, type: 'error' });
        return;
      }
      if (input.kind === 'sweep') {
        toast.add({ title: '扫荡成功', description: '已消耗扫荡卡并结算战队 BOSS 伤害', type: 'success' });
      } else if (input.kind === 'reward') {
        toast.add({
          title: '领取成功',
          description: input.type === 1 ? '已领取每日伤害奖励' : '已领取阶段奖励',
          type: 'success',
        });
      } else {
        toast.add({
          title: '捐献成功',
          description: `已捐献 ${input.num} 次`,
          type: 'success',
        });
      }
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '战队操作失败', description: message, type: 'error' });
    },
  });

  const data = query.data;
  const pendingKey = pendingKeyOf(action.isPending ? action.variables : undefined);
  const refreshing = query.isFetching || refresh.isPending;

  return (
    <div className="space-y-4">
      {query.isPending ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconTile icon={Shield} tone="amber" />
              战队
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
              <IconTile icon={Shield} tone="amber" />
              战队
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>战队数据加载失败</AlertTitle>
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
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <IconTile icon={Shield} tone="amber" />
                战队
              </CardTitle>
              <CardDescription>
                {data.snapshotAt === undefined ? '按当前快照展示' : `快照于 ${time(data.snapshotAt)}`}
              </CardDescription>
              <CardAction>
                <Button variant="outline" size="sm" disabled={!online || refreshing} onClick={() => refresh.mutate()}>
                  <RefreshCw className={refreshing ? 'animate-spin' : undefined} />
                  {refreshing ? '刷新中…' : '刷新战队'}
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
              {!data.unlocked ? (
                <div className="rounded-xl border border-dashed bg-muted/10 px-4 py-10 text-center text-sm text-muted-foreground">
                  {data.lockReason || '战队功能尚未解锁。'}
                </div>
              ) : !data.inGuild || data.guild === null ? (
                <div className="rounded-xl border border-dashed bg-muted/10 px-4 py-10 text-center text-sm text-muted-foreground">
                  当前账号未加入战队。
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-gradient-to-br from-amber-500/[0.07] via-transparent to-transparent p-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="flex flex-wrap items-center gap-1.5 text-base font-semibold">
                        {data.guild.shortName !== '' && <span className="text-muted-foreground">[{data.guild.shortName}]</span>}
                        {data.guild.name || `战队 #${data.guild.id}`}
                        <Badge variant="violet">Lv.{data.guild.level}</Badge>
                        {data.guild.levelMax && <Badge variant="success">满级</Badge>}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        ID <span className="font-mono text-foreground/80">{data.guild.id}</span>
                        {' · '}
                        成员 {data.guild.memberNum}
                        {data.guild.memberMaxNum > 0 ? ` / ${data.guild.memberMaxNum}` : ''}
                        {' · '}
                        战队币 <span className="tabular-nums text-foreground/80">{fmt(data.guild.coin)}</span>
                      </p>
                      {data.guild.declaration !== '' && (
                        <p className="text-xs break-words text-muted-foreground">宣言：{data.guild.declaration}</p>
                      )}
                      {data.guild.notice !== '' && (
                        <p className="text-xs break-words text-muted-foreground">公告：{data.guild.notice}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <Users className="size-3.5" />
                      经验 <span className="tabular-nums text-foreground/80">{fmt(data.guild.exp)}</span>
                      {data.guild.maxExp > 0 ? <span className="tabular-nums">/ {fmt(data.guild.maxExp)}</span> : null}
                    </div>
                  </div>
                  {data.guild.maxExp > 0 && !data.guild.levelMax && (
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400"
                        style={{ width: `${Math.min(100, Math.max(0, (data.guild.exp / data.guild.maxExp) * 100))}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
              {!online && data.unlocked && data.inGuild && (
                <p className="text-xs text-muted-foreground">账号离线，上线后才能刷新、扫荡、领取或捐献。</p>
              )}
            </CardContent>
          </Card>

          {data.unlocked && data.inGuild && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <IconTile icon={Swords} tone="rose" />
                  战队 BOSS 征讨
                </CardTitle>
                <CardDescription>
                  扫荡与奖励都按客户端自己的规则校验；扫荡消耗扫荡卡，每日伤害奖励与阶段奖励由服务端结算。
                </CardDescription>
              </CardHeader>
              <CardContent>
                <BossSection
                  boss={data.boss}
                  online={online}
                  pendingKey={pendingKey}
                  onSweep={() => action.mutate({ kind: 'sweep' })}
                  onReward={(type) => action.mutate({ kind: 'reward', type })}
                />
              </CardContent>
            </Card>
          )}

          {data.unlocked && data.inGuild && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <IconTile icon={HandCoins} tone="emerald" />
                  战队捐献
                </CardTitle>
                <CardDescription>金币捐献和钻石捐献每日各有次数上限，一次可捐献 1 次或一次捐完剩余次数。</CardDescription>
              </CardHeader>
              <CardContent>
                {data.contributes.length === 0 ? (
                  <p className="rounded-lg border border-dashed px-3 py-10 text-center text-xs text-muted-foreground">
                    没有战队捐献配置。
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {data.contributes.map((option) => (
                      <ContributeCard
                        key={option.type}
                        option={option}
                        online={online}
                        player={player}
                        pendingKey={pendingKey}
                        onContribute={(num) => action.mutate({ kind: 'contribute', type: option.type as 1 | 2, num })}
                      />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      ) : null}
    </div>
  );
}
