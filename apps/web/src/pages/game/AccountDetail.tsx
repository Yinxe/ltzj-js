// One game account in detail: account info, the last player snapshot (refreshed with the client's
// own UpCmdIndex while online) and the rewards in progress — the reward center, the action awards,
// the mail and the daily free items — each with the claim gate's verdict.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, LogIn, Power, PowerOff, RefreshCw } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import { useServerEvents } from '@/lib/sse';
import type {
  AccountDetail as Detail, AccountEventData, AccountRewards, ClaimInput, ClaimVerdict, PlayerSummary,
} from '@shared/schemas';
import { cn } from 'cn';

const fmt = (value: number): string => value.toLocaleString('zh-CN');
const time = (ms: number | undefined): string => (ms === undefined ? '—' : new Date(ms).toLocaleString());

/** What the claim gate says, in a word; the item's `reason` has the details. */
const VERDICT_LABEL: Record<ClaimVerdict, string> = {
  claimable: '可领取',
  locked: '功能未解锁',
  notStarted: '活动未开始',
  ended: '已结束',
  cooldown: '冷却中',
  incomplete: '进度未完成',
  claimed: '已领取',
  unsupported: '不在这里领取',
  unknown: '无法确认',
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function claimKey(input: ClaimInput): string {
  if (input.kind === 'reward') return `reward:${input.type}:${input.id}`;
  if (input.kind === 'actionAward') return `actionAward:${input.actionId}`;
  if (input.kind === 'daily') return `daily:${input.key}`;
  return `mail:${input.id}`;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** A span of time as the game's countdowns read: `HH:MM:SS`, days in front when there are any. */
function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(seconds / 86_400);
  const clock = `${pad(Math.floor((seconds % 86_400) / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
  return days > 0 ? `${days}天 ${clock}` : clock;
}

/**
 * The game server's time, ticking: the detail's `serverNow`, plus what passed on this machine
 * since it arrived. `undefined` without an anchor; `active` off stops the clock when nothing counts down.
 */
function useServerClock(serverNow: number | undefined, active: boolean): number | undefined {
  const anchor = useMemo(() => (serverNow === undefined ? undefined : { server: serverNow, local: Date.now() }), [serverNow]);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return anchor === undefined ? undefined : anchor.server + (Date.now() - anchor.local);
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{value}</dd>
    </div>
  );
}

function PlayerStats({ player }: { player: PlayerSummary }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
      <Stat label="昵称" value={player.nickname || '—'} />
      <Stat label="战力" value={fmt(player.power)} />
      <Stat label="金币" value={fmt(player.coin)} />
      <Stat label="钻石" value={fmt(player.diamond)} />
      <Stat label="体力" value={fmt(player.energy)} />
      <Stat label="竞技币" value={fmt(player.pvpCoin)} />
      <Stat label="点券" value={fmt(player.coupon)} />
      <Stat label="皮肤碎片" value={fmt(player.skinFragment)} />
      <Stat label="个人碎片" value={fmt(player.personalFragment)} />
      <Stat label="终身卡" value={fmt(player.privilegeAllLife)} />
      <Stat label="VIP" value={`VIP ${player.vipLevel}（充值 ${fmt(player.vipRecharge)}）`} />
      <Stat label="关卡进度" value={player.stage || '—'} />
      <Stat label="背包" value={`${player.packUsed}/${player.packCapacity}`} />
      <Stat label="引导步骤" value={String(player.guideStep)} />
      <Stat label="驾驶员" value={String(player.pilots)} />
      <Stat label="装备" value={String(player.equips)} />
      <Stat label="道具" value={String(player.items)} />
      <Stat label="好友" value={String(player.friends)} />
      <Stat label="无尽本周最高分" value={fmt(player.endlessWeekScore)} />
      <Stat label="助力金币今日" value={`${fmt(player.aidGold.gained)}/${fmt(player.aidGold.limit)}`} />
      <Stat label="无尽币今日" value={`${fmt(player.endlessCoin.gained)}/${fmt(player.endlessCoin.limit)}`} />
    </dl>
  );
}

function RewardRow({
  title,
  detail,
  verdict,
  reason,
  note,
  ad,
  pending,
  disabled,
  error,
  onClaim,
}: {
  title: string;
  detail?: string;
  verdict: ClaimVerdict;
  reason?: string;
  /** A line under the reason: a countdown to when the item is free again. */
  note?: ReactNode;
  /** The client's button is an ad button: mark it 「广告」. */
  ad?: boolean;
  pending: boolean;
  disabled: boolean;
  error?: string;
  onClaim: () => void;
}) {
  const claimable = verdict === 'claimable';
  return (
    <li className="flex items-start gap-2 rounded-md border px-3 py-2 odd:bg-muted/30">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5 text-sm break-words">
          <span>{title}</span>
          {ad && <Badge variant="outline">广告</Badge>}
          {!claimable && <Badge variant="secondary">{VERDICT_LABEL[verdict]}</Badge>}
        </div>
        {detail !== undefined && detail !== '' && (
          <div className="text-xs break-words text-muted-foreground">{detail}</div>
        )}
        {note}
        {!claimable && reason !== undefined && (
          <div className="text-xs break-words text-muted-foreground">{reason}，不发起领取</div>
        )}
        {error !== undefined && (
          <div className="text-xs text-destructive" role="alert">
            {error}
          </div>
        )}
      </div>
      {claimable && (
        <Button variant="outline" size="sm" className="shrink-0" disabled={disabled || pending} onClick={onClaim}>
          {pending ? '领取中…' : '领取'}
        </Button>
      )}
    </li>
  );
}

function RewardSection({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">
        {title}
        <span className="ml-1.5 text-xs font-normal text-muted-foreground">{count} 条</span>
      </h3>
      {count === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">{empty}</p>
      ) : children}
    </section>
  );
}

/**
 * `availableAt` against the ticking server clock: how long until the item is free again, in a
 * tabular line so that the digits do not jump.
 */
function Countdown({ availableAt, serverNow }: { availableAt: number; serverNow: number | undefined }) {
  const left = serverNow === undefined ? undefined : availableAt - serverNow;
  return (
    <div className="text-xs tabular-nums text-muted-foreground">
      {left === undefined ? '' : left > 0 ? `${duration(left)}后可领` : '冷却已结束'}
    </div>
  );
}

/** The four reward groups of one tab's lists (already filtered by verdict). */
function RewardGroups({
  rewards,
  online,
  serverNow,
  pendingKey,
  claimError,
  onClaim,
}: {
  rewards: AccountRewards;
  online: boolean;
  /** The game server's time, ticking; for the countdowns of the daily items. */
  serverNow: number | undefined;
  pendingKey: string | undefined;
  claimError: { key: string; message: string } | undefined;
  onClaim: (input: ClaimInput) => void;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
      <RewardSection title="奖励中心" count={rewards.rewards.length} empty="没有这一类的条目">
        <ul className="space-y-1.5">
          {rewards.rewards.map((item) => {
            const key = `reward:${item.type}:${item.id}`;
            const progress = item.progress === undefined
              ? ''
              : `进度 ${fmt(item.progress)}${item.max === undefined ? '' : `/${fmt(item.max)}`}`;
            const detail = [item.desc ?? '', progress].filter((part) => part !== '').join(' · ');
            return (
              <RewardRow
                key={key}
                title={item.name}
                detail={`${item.categoryName} #${item.id}${detail === '' ? '' : ` · ${detail}`}`}
                verdict={item.judgment.verdict}
                reason={item.judgment.reason}
                pending={pendingKey === key}
                disabled={!online}
                error={claimError?.key === key ? claimError.message : undefined}
                onClaim={() => onClaim({ kind: 'reward', type: item.type, id: item.id })}
              />
            );
          })}
        </ul>
      </RewardSection>
      <RewardSection title="行动奖励" count={rewards.actionAwards.length} empty="没有这一类的条目">
        <ul className="space-y-1.5">
          {rewards.actionAwards.map((item) => {
            const key = `actionAward:${item.actionId}`;
            return (
              <RewardRow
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
          })}
        </ul>
      </RewardSection>
      <RewardSection title="系统邮件" count={rewards.mails.length} empty="没有这一类的条目">
        <ul className="space-y-1.5">
          {rewards.mails.map((mail) => {
            const key = `mail:${mail.id}`;
            const detail = [
              `奖励 ${mail.reward}`,
              mail.msg !== '' ? `消息 ${mail.msg}` : '',
              mail.endTime !== undefined ? `截止 ${time(mail.endTime)}` : '',
            ]
              .filter((part) => part !== '')
              .join(' · ');
            return (
              <RewardRow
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
          })}
        </ul>
      </RewardSection>
      <RewardSection title="每日免费" count={rewards.daily.length} empty="没有这一类的条目">
        <ul className="space-y-1.5">
          {rewards.daily.map((item) => {
            const key = `daily:${item.key}`;
            const progress = item.progress === undefined
              ? ''
              : `${fmt(item.progress)}${item.max === undefined ? '' : `/${fmt(item.max)}`}`;
            const detail = [item.groupName, item.detail, progress].filter((part) => part !== '').join(' · ');
            return (
              <RewardRow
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
          })}
        </ul>
      </RewardSection>
    </div>
  );
}

type RewardsTab = 'claimable' | 'blocked';

const isClaimable = (item: { judgment: { verdict: ClaimVerdict } }): boolean => item.judgment.verdict === 'claimable';

/** One tab's share of the rewards: the entries whose verdict passes `keep`, per group. */
function pick(rewards: AccountRewards, keep: (item: { judgment: { verdict: ClaimVerdict } }) => boolean): AccountRewards {
  return {
    rewards: rewards.rewards.filter(keep),
    actionAwards: rewards.actionAwards.filter(keep),
    mails: rewards.mails.filter(keep),
    daily: rewards.daily.filter(keep),
  };
}

const countOf = (rewards: AccountRewards): number =>
  rewards.rewards.length + rewards.actionAwards.length + rewards.mails.length + rewards.daily.length;
const NO_REWARDS: AccountRewards = { rewards: [], actionAwards: [], mails: [], daily: [] };

export function AccountDetail() {
  const params = useParams();
  const id = Number(params.id);
  const validId = Number.isSafeInteger(id) && id > 0;
  const queryClient = useQueryClient();
  const [claimError, setClaimError] = useState<{ key: string; message: string } | undefined>(undefined);
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const [rewardsTab, setRewardsTab] = useState<RewardsTab | undefined>(undefined);

  const detail = useQuery({
    queryKey: ['game', 'account', id],
    queryFn: () => api.game.account(id),
    enabled: validId,
    retry: false,
  });
  const status = detail.error instanceof ApiError ? detail.error.status : undefined;
  // the ticking server clock for the daily items' countdowns, ticking only while something counts down;
  // a hook, so it has to run before the early returns below, whatever the query's state
  const clock = useServerClock(
    detail.data?.serverNow,
    detail.data?.rewards?.daily.some((item) => item.availableAt !== undefined) ?? false,
  );

  useServerEvents((event) => {
    if (event.kind !== 'account') return;
    const data = event.data as AccountEventData;
    if (data.accountId !== id) return;
    void queryClient.invalidateQueries({ queryKey: ['game', 'account', id] });
    void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
  });

  const applyDetail = (next: Detail): void => {
    queryClient.setQueryData(['game', 'account', id], next);
    void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
  };

  const refresh = useMutation({
    mutationFn: () => api.game.refreshAccount(id),
    onSuccess: (next) => {
      setActionError(undefined);
      applyDetail(next);
    },
    onError: (err) => setActionError(errorText(err)),
  });
  const power = useMutation({
    mutationFn: (kind: 'online' | 'offline') => (kind === 'online' ? api.game.online(id) : api.game.offline(id)),
    onSuccess: () => {
      setActionError(undefined);
      void queryClient.invalidateQueries({ queryKey: ['game', 'account', id] });
      void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
    },
    onError: (err) => setActionError(errorText(err)),
  });
  const claim = useMutation({
    mutationFn: (input: ClaimInput) => api.game.claim(id, input),
    onSuccess: (next) => {
      setClaimError(undefined);
      applyDetail(next);
    },
    onError: (err, input) => setClaimError({ key: claimKey(input), message: errorText(err) }),
  });

  const back = (
    <Link to="/game" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}>
      <ArrowLeft /> 游戏账号
    </Link>
  );

  if (!validId) {
    return (
      <div className="space-y-4">
        <div>{back}</div>
        <Alert variant="destructive">
          <AlertTitle>无效的账号 id</AlertTitle>
          <AlertDescription>地址里的账号 id 不是一个正整数。</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (status === 401) {
    return (
      <div className="space-y-4">
        <div>{back}</div>
        <Alert>
          <AlertTitle>需要先登录</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-4">
            <span>登录控制台后才能查看游戏账号的详情。</span>
            <Link to="/login" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
              <LogIn /> 去登录
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  if (detail.isPending) {
    return (
      <div className="space-y-4">
        <div>{back}</div>
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (detail.isError) {
    return (
      <div className="space-y-4">
        <div>{back}</div>
        <Alert variant="destructive">
          <AlertTitle>账号详情取不到</AlertTitle>
          <AlertDescription>{errorText(detail.error)}</AlertDescription>
        </Alert>
      </div>
    );
  }

  const { account, player, rewards, snapshotAt } = detail.data;
  const title = player?.nickname || account.nickname || account.name || `账号 #${account.id}`;
  const pendingClaimKey = claim.isPending && claim.variables !== undefined ? claimKey(claim.variables) : undefined;
  const claimable = rewards === null ? undefined : pick(rewards, isClaimable);
  const blocked = rewards === null ? undefined : pick(rewards, (item) => !isClaimable(item));
  // until the user picks a tab: the one that has something in it
  const tab: RewardsTab = rewardsTab ?? (claimable !== undefined && countOf(claimable) > 0 ? 'claimable' : 'blocked');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        {back}
        <h1 className="text-lg font-semibold">{title}</h1>
        {account.online ? <Badge>在线</Badge> : <Badge variant="secondary">离线</Badge>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!account.online || refresh.isPending}
            title={account.online ? undefined : '账号离线，先上线再刷新'}
            onClick={() => refresh.mutate()}
          >
            <RefreshCw className={refresh.isPending ? 'animate-spin' : undefined} />
            {refresh.isPending ? '刷新中…' : '刷新数据'}
          </Button>
          {account.online ? (
            <Button variant="outline" size="sm" disabled={power.isPending} onClick={() => power.mutate('offline')}>
              <PowerOff /> 下线
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={power.isPending} onClick={() => power.mutate('online')}>
              <Power /> 上线
            </Button>
          )}
        </div>
      </div>
      {actionError !== undefined && (
        <p className="text-xs text-destructive" role="alert">
          {actionError}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>账号信息</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              <dt className="text-muted-foreground">归属</dt>
              <dd>
                {account.ownerName || '—'}
                <span className="text-muted-foreground"> {account.ownerEmail}</span>
              </dd>
              <dt className="text-muted-foreground">SDK 账号</dt>
              <dd>
                {account.name || '—'}
                <span className="text-muted-foreground"> {account.loginName}</span>
              </dd>
              <dt className="text-muted-foreground">SDK uid</dt>
              <dd className="font-mono text-xs break-all">{account.xsdkUid || '—'}</dd>
              <dt className="text-muted-foreground">游戏 UID</dt>
              <dd className="font-mono text-xs break-all">{account.gameUid || '—'}</dd>
              <dt className="text-muted-foreground">serverId</dt>
              <dd>{account.serverId ?? '—'}</dd>
              <dt className="text-muted-foreground">设备 id</dt>
              <dd className="font-mono text-xs break-all">{account.deviceId || '—'}</dd>
              <dt className="text-muted-foreground">绑定时间</dt>
              <dd>{time(account.createdAt)}</dd>
              <dt className="text-muted-foreground">上次登录</dt>
              <dd>{time(account.lastLoginAt)}</dd>
              <dt className="text-muted-foreground">在线</dt>
              <dd>{account.online ? `自 ${time(account.onlineSince)}` : '离线'}</dd>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>玩家数据</CardTitle>
            {snapshotAt !== undefined && <CardDescription>快照于 {time(snapshotAt)}</CardDescription>}
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                disabled={!account.online || refresh.isPending}
                title={account.online ? undefined : '账号离线，先上线再刷新'}
                onClick={() => refresh.mutate()}
              >
                <RefreshCw className={refresh.isPending ? 'animate-spin' : undefined} /> 刷新
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {player === null ? (
              <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                还没有玩家数据：上线后会自动拉取，或点右上角「刷新数据」。
              </p>
            ) : (
              <PlayerStats player={player} />
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>奖励</CardTitle>
          <CardDescription>
            {account.online
              ? '只领取真机客户端也会领取的：进度已满、功能已解锁、活动进行中。不可领取的写明原因，不发起请求；标「广告」的条目，真机要先看完激励视频广告才发同一请求（有「免看广告」特权时跳过广告），控制台直接发请求，能否领取以服务端结果为准。'
              : '账号离线，上线后才能领取。'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rewards === null ? (
            <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
              还没有玩家数据：上线后会自动拉取，或点右上角「刷新数据」。
            </p>
          ) : countOf(claimable ?? NO_REWARDS) + countOf(blocked ?? NO_REWARDS) === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
              当前没有进行中的奖励。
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
                  <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                    当前没有可领取的奖励。
                  </p>
                ) : (
                  <RewardGroups
                    rewards={claimable}
                    online={account.online}
                    serverNow={clock}
                    pendingKey={pendingClaimKey}
                    claimError={claimError}
                    onClaim={(input) => claim.mutate(input)}
                  />
                )}
              </TabsContent>
              <TabsContent value="blocked">
                {blocked === undefined || countOf(blocked) === 0 ? (
                  <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                    没有不可领取的奖励。
                  </p>
                ) : (
                  <RewardGroups
                    rewards={blocked}
                    online={account.online}
                    serverNow={clock}
                    pendingKey={pendingClaimKey}
                    claimError={claimError}
                    onClaim={(input) => claim.mutate(input)}
                  />
                )}
              </TabsContent>
            </Tabs>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
