// 单个游戏账号详情。页面是一个模块外壳：桌面端在左侧显示吸顶的模块导航，
// 移动端则将导航放在滑入式抽屉中。每个模块拥有一个面板，可以直接
// 加入 MODULES，无需修改页头、操作区或导航布局。

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Backpack,
  Boxes,
  ChartColumn,
  ChevronDown,
  CircleAlert,
  Clock,
  Gem,
  Gift,
  Hash,
  KeyRound,
  LoaderCircle,
  LogIn,
  Power,
  PowerOff,
  QrCode,
  RefreshCw,
  ScrollText,
  Server,
  Settings2,
  Shield,
  ShoppingCart,
  Swords,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { IconTile, type IconTone } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { OnlineBadge } from '@/components/game/OnlineBadge';
import { QrPanel } from '@/components/game/QrPanel';
import { api, ApiError } from '@/lib/api';
import { useServerEvents } from '@/lib/sse';
import { DEFAULT_QUICK_CLAIM_PREFERENCES } from '@shared/schemas';
import type {
  AccountDetail as Detail,
  AccountEventData,
  AccountRewards,
  ClaimInput,
  ClaimSummary,
  GameLogEntry,
  QrState,
  QuickClaimEventData,
  QuickClaimGroup,
  QuickClaimPreferences,
  QuickClaimTaskState,
  ReloginAddedData,
} from '@shared/schemas';
import { cn } from 'cn';
import { AccountInfoModule } from './account/AccountInfoModule';
import { accountCdkeysKey, CdkeyModule } from './account/CdkeyModule';
import { isShopDaily } from './account/dailySplit';
import { accountGuildKey, claimableGuildCount, GuildModule } from './account/GuildModule';
import { EquipmentModule } from './account/EquipmentModule';
import { fmt, time } from './account/format';
import { LogsModule } from './account/LogsModule';
import { PlaceholderModule } from './account/PlaceholderModule';
import { PlayerDataModule } from './account/PlayerDataModule';
import { claimableRewardCount, RewardsModule } from './account/RewardsModule';
import { ClaimRunDialog } from './account/ClaimRunDialog';
import { QuickClaimPrefsDialog } from './account/QuickClaimPrefsDialog';
import { claimableShopCount, ShopModule } from './account/ShopModule';
import { accountSweepKey, SweepModule, sweepableSweepCount } from './account/SweepModule';

type ModuleId = 'account' | 'player' | 'equipment' | 'rewards' | 'shop' | 'guild' | 'cdkey' | 'sweep' | 'logs' | 'more';

const MODULE_IDS: readonly ModuleId[] = [
  'account',
  'player',
  'equipment',
  'rewards',
  'shop',
  'guild',
  'cdkey',
  'sweep',
  'logs',
  'more',
];
const MODULE_DEFAULT: ModuleId = 'account';

/** 路由的 `?module=`：链接（概览快捷方式）指向要打开的模块；未知值回退到默认。 */
function moduleOf(value: string | null): ModuleId {
  return value !== null && (MODULE_IDS as readonly string[]).includes(value) ? (value as ModuleId) : MODULE_DEFAULT;
}

interface ModuleDef {
  id: ModuleId;
  label: string;
  icon: LucideIcon;
  tone: IconTone;
  /** 用于尚无可用模块支撑的占位项。 */
  placeholder?: string;
}

/** 账号详情的模块列表。在此新增条目（并在下方渲染）即可扩展。 */
const MODULES: readonly ModuleDef[] = [
  { id: 'account', label: '账号信息', icon: UserRound, tone: 'sky' },
  { id: 'player', label: '玩家数据', icon: ChartColumn, tone: 'emerald' },
  { id: 'equipment', label: '装备', icon: Backpack, tone: 'emerald' },
  { id: 'rewards', label: '奖励信息', icon: Gift, tone: 'rose' },
  { id: 'shop', label: '商店', icon: ShoppingCart, tone: 'amber' },
  { id: 'guild', label: '战队', icon: Shield, tone: 'rose' },
  { id: 'cdkey', label: 'CDKEY', icon: KeyRound, tone: 'violet' },
  { id: 'sweep', label: '扫荡', icon: Swords, tone: 'sky' },
  { id: 'logs', label: '请求日志', icon: ScrollText, tone: 'primary' },
  {
    id: 'more',
    label: '其他模块',
    icon: Boxes,
    tone: 'slate',
    placeholder: '后续新增的账号模块可以直接加入左侧导航；这里用来放低频或实验性能力。',
  },
];

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function claimKey(input: ClaimInput): string {
  if (input.kind === 'reward') return `reward:${input.type}:${input.id}`;
  if (input.kind === 'actionAward') return `actionAward:${input.actionId}`;
  if (input.kind === 'daily') return `daily:${input.key}`;
  if (input.kind === 'activityStage') return `activityStage:${input.index}`;
  if (input.kind === 'pass') return `pass:${input.key}`;
  if (input.kind === 'newbieSign') return 'newbieSign';
  if (input.kind === 'dailySign') return 'dailySign';
  if (input.kind === 'totalDailySign') return `totalDailySign:${input.day}`;
  if (input.kind === 'soloSupply') return `soloSupply:${input.num}`;
  if (input.kind === 'friendEnergy') return 'friendEnergy';
  return `mail:${input.id}`;
}

/** 领取操作对应的名称，用于 Toast 通知。 */
function claimLabel(input: ClaimInput, rewards: AccountRewards | null): string {
  if (rewards === null) return '奖励';
  if (input.kind === 'reward') {
    return (
      rewards.rewards.find((item) => item.type === input.type && item.id === input.id)?.name ?? `奖励 #${input.id}`
    );
  }
  if (input.kind === 'actionAward') {
    return rewards.actionAwards.find((item) => item.actionId === input.actionId)?.name ?? `行动奖励 #${input.actionId}`;
  }
  if (input.kind === 'mail') {
    return rewards.mails.find((item) => item.id === input.id)?.title ?? `邮件 #${input.id}`;
  }
  if (input.kind === 'activityStage') {
    const stage = rewards.activity.stages.find((item) => item.index === input.index);
    return stage === undefined ? `活跃度阶段 #${input.index}` : `活跃度阶段 ${stage.threshold}`;
  }
  if (input.kind === 'pass') {
    for (const pass of rewards.passes) {
      const claim = pass.claims.find((item) => item.key === input.key);
      if (claim !== undefined) return `${pass.name} · ${claim.label}`;
      for (const level of pass.levels) {
        const cell = level.cells.find((item) => item.key === input.key);
        if (cell !== undefined) return `${pass.name} · ${cell.tierName} #${level.id}`;
      }
      const task = pass.tasks.find((item) => item.key === input.key);
      if (task !== undefined) return `${pass.name} · ${task.name}`;
    }
    return input.key;
  }
  if (input.kind === 'newbieSign') return '新手签到';
  if (input.kind === 'dailySign') return '每日签到';
  if (input.kind === 'totalDailySign') return `累计签到宝箱 · 第 ${input.day} 天`;
  if (input.kind === 'soloSupply') return `逐星补给 ×${input.num}`;
  if (input.kind === 'friendEnergy') return '一键领取并回赠好友体力';
  return rewards.daily.find((item) => item.key === input.key)?.name ?? input.key;
}

/** 每日条目的操作动词：需要花费货币的商店条目叫「购买」，其余叫「领取」。 */
function claimVerb(input: ClaimInput, rewards: AccountRewards | null): '领取' | '购买' | '兑换' | '收赠' {
  if (input.kind === 'friendEnergy') return '收赠';
  if (input.kind === 'soloSupply') return '兑换';
  if (input.kind === 'daily' && rewards !== null) {
    const item = rewards.daily.find((entry) => entry.key === input.key);
    if (item?.cost !== undefined) return '购买';
  }
  return '领取';
}

function claimGroupOf(input: ClaimInput): QuickClaimGroup {
  if (input.kind === 'reward') return 'reward';
  if (input.kind === 'actionAward') return input.actionId === 7 ? 'tower' : 'reward';
  if (input.kind === 'mail') return 'mail';
  if (input.kind === 'daily') return 'daily';
  if (input.kind === 'activityStage') return 'activity';
  if (input.kind === 'pass') return 'pass';
  if (input.kind === 'newbieSign' || input.kind === 'dailySign' || input.kind === 'totalDailySign') return 'sign';
  if (input.kind === 'soloSupply') return 'tower';
  return 'friend';
}

interface ClaimRunState {
  title: string;
  running: boolean;
  stage?: string;
  tasks: QuickClaimTaskState[];
  summary?: ClaimSummary;
  error?: string;
  debounced?: boolean;
  skipped?: string[];
}

const MAX_CLIENT_LOGS = 500;

function mergeLogs(a: readonly GameLogEntry[], b: readonly GameLogEntry[]): GameLogEntry[] {
  const byId = new Map<number, GameLogEntry>();
  for (const entry of a) byId.set(entry.id, entry);
  for (const entry of b) byId.set(entry.id, entry);
  return [...byId.values()].sort((left, right) => left.id - right.id).slice(-MAX_CLIENT_LOGS);
}

/**
 * 走动的游戏服务器时间：详情中的 `serverNow`，加上其到达后本机流逝的时间。
 * 没有基准值时为 `undefined`；`active` 关闭时停止计时（没有倒计时时）。
 */
function useServerClock(serverNow: number | undefined, active: boolean): number | undefined {
  const anchor = useMemo(
    () => (serverNow === undefined ? undefined : { server: serverNow, local: Date.now() }),
    [serverNow],
  );
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return anchor === undefined ? undefined : anchor.server + (Date.now() - anchor.local);
}

function ModuleList({
  active,
  onSelect,
  badges,
}: {
  active: ModuleId;
  onSelect: (id: ModuleId) => void;
  badges: Partial<Record<ModuleId, number>>;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {MODULES.map((module) => {
        const Icon = module.icon;
        const current = active === module.id;
        const badge = badges[module.id] ?? 0;
        return (
          <button
            key={module.id}
            type="button"
            aria-current={current ? 'page' : undefined}
            title={module.placeholder}
            onClick={() => onSelect(module.id)}
            className={cn(
              'inline-flex h-10 w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors lg:h-9',
              current
                ? 'bg-primary/10 font-medium text-primary shadow-xs ring-1 ring-primary/15'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <IconTile icon={Icon} tone={module.tone} size="sm" />
            <span className="truncate">{module.label}</span>
            {badge > 0 && (
              <Badge
                variant={current ? 'default' : 'secondary'}
                className="ml-auto h-5 min-w-5 shrink-0 justify-center px-1 text-[10px] tabular-nums"
              >
                {badge}
              </Badge>
            )}
            {module.placeholder !== undefined && (
              <span className="ml-auto shrink-0 text-[10px] text-muted-foreground/60">待接入</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function MobileModuleDrawer({
  open,
  onOpenChange,
  active,
  onSelect,
  badges,
  title,
  online,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  active: ModuleId;
  onSelect: (id: ModuleId) => void;
  badges: Partial<Record<ModuleId, number>>;
  title: string;
  online: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
        <DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-50 flex justify-start">
          <DialogPrimitive.Popup className="pointer-events-auto relative flex h-dvh max-h-dvh w-[min(18rem,86vw)] flex-col border-r bg-background shadow-2xl outline-none transition-transform duration-200 ease-out data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full motion-reduce:transition-none">
            <div className="flex items-start justify-between gap-3 border-b bg-gradient-to-r from-primary/10 to-transparent px-4 py-4">
              <div className="min-w-0">
                <DialogPrimitive.Title className="text-base font-semibold">账号模块</DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-0.5 truncate text-xs text-muted-foreground">
                  {title} · {online ? '在线' : '离线'}
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close
                className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-8 shrink-0')}
                aria-label="关闭模块菜单"
              >
                <X />
              </DialogPrimitive.Close>
            </div>
            <nav aria-label="账号模块" className="min-h-0 flex-1 overflow-y-auto p-2">
              <ModuleList active={active} onSelect={onSelect} badges={badges} />
            </nav>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function DetailSkeleton({ back }: { back: ReactNode }) {
  return (
    <div className="space-y-4">
      <div>{back}</div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
        <Skeleton className="hidden h-80 w-full lg:block" />
        <div className="space-y-4">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    </div>
  );
}

export function AccountDetail() {
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const id = Number(params.id);
  const validId = Number.isSafeInteger(id) && id > 0;
  const activeModule = moduleOf(searchParams.get('module'));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [claimError, setClaimError] = useState<{ key: string; message: string } | undefined>(undefined);
  const [claimRun, setClaimRun] = useState<ClaimRunState | undefined>(undefined);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const [needsRelogin, setNeedsRelogin] = useState(false);
  const [reloginQr, setReloginQr] = useState<QrState | undefined>(undefined);
  const [reloginOpen, setReloginOpen] = useState(false);
  const [reloginError, setReloginError] = useState<string | undefined>(undefined);
  const [modulesOpen, setModulesOpen] = useState(false);
  const [logs, setLogs] = useState<GameLogEntry[]>([]);
  const [logsError, setLogsError] = useState<string | undefined>(undefined);

  const detail = useQuery({
    queryKey: ['game', 'account', id],
    queryFn: () => api.game.account(id),
    enabled: validId,
    retry: false,
  });
  const cdkeys = useQuery({
    queryKey: accountCdkeysKey(id),
    queryFn: () => api.game.accountCdkeys(id),
    enabled: validId && detail.isSuccess,
    retry: false,
    refetchInterval: 60_000,
  });
  const guild = useQuery({
    queryKey: accountGuildKey(id),
    queryFn: () => api.game.accountGuild(id),
    enabled: validId && detail.isSuccess,
    retry: false,
    refetchInterval: 60_000,
  });
  const sweep = useQuery({
    queryKey: accountSweepKey(id),
    queryFn: () => api.game.accountSweep(id),
    enabled: validId && detail.isSuccess,
    retry: false,
    refetchInterval: 60_000,
  });
  const status = detail.error instanceof ApiError ? detail.error.status : undefined;
  // 用于每日条目倒计时的走动服务器时钟，仅在有倒计时时走动；
  // 这是一个 hook，因此无论查询处于什么状态，都必须在下方提前返回之前运行
  const clock = useServerClock(
    detail.data?.serverNow,
    detail.data?.rewards?.daily.some((item) => item.availableAt !== undefined) ?? false,
  );

  // 新的账号路由会重新从第一个模块开始
  // biome-ignore lint/correctness/useExhaustiveDependencies: 账号路由变化（id）时需要重置模块与日志状态
  useEffect(() => {
    setModulesOpen(false);
    setLogs([]);
    setLogsError(undefined);
    setNeedsRelogin(false);
    setReloginQr(undefined);
    setReloginOpen(false);
    setReloginError(undefined);
  }, [id]);

  // 先由已存储的日志缓冲填充页面，再等待 SSE 连接收到下一帧
  useEffect(() => {
    if (!validId) return;
    let cancelled = false;
    api.game
      .logs(id)
      .then((entries) => {
        if (cancelled) return;
        setLogs((current) => mergeLogs(entries, current));
        setLogsError(undefined);
      })
      .catch((err) => {
        if (!cancelled) setLogsError(errorText(err));
      });
    return () => {
      cancelled = true;
    };
  }, [id, validId]);

  // 抽屉仅用于移动端导航；若布局变为桌面端则将其关闭
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = (): void => {
      if (desktop.matches) setModulesOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  const streamStatus = useServerEvents((event) => {
    if (event.kind === 'relogin-added') {
      const data = event.data as ReloginAddedData;
      if (data.accountId !== id) return;
      // 二维码扫到了另一个 SDK 用户：新增了一行共享此账号设备 id 的记录，
      // 因此直接跳转到该账号的详情页
      setReloginOpen(false);
      setReloginQr(undefined);
      setNeedsRelogin(false);
      void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
      toast.add({
        title: '已添加新账号',
        description: '扫码的是另一个游戏账号，已沿用本账号的设备 id 并打开新账号',
        type: 'success',
      });
      void navigate(`/game/accounts/${data.newAccountId}`);
      return;
    }
    if (event.kind === 'game-log') {
      const entry = event.data as GameLogEntry;
      if (entry.accountId === id) setLogs((current) => mergeLogs(current, [entry]));
      return;
    }
    if (event.kind === 'qr') {
      const state = event.data as QrState;
      if (state.mode !== 'relogin' || state.accountId !== id) return;
      setReloginQr((current) => (current !== undefined && current.id === state.id ? state : current));
      if (state.status === 'success') {
        setNeedsRelogin(false);
        void queryClient.invalidateQueries({ queryKey: ['game', 'account', id] });
        void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
        toast.add({ title: '重新扫码登录成功', description: '账号已按原设备 id 上线', type: 'success' });
      }
      return;
    }
    if (event.kind === 'quick-claim') {
      const data = event.data as QuickClaimEventData;
      if (data.accountId !== id) return;
      setClaimRun((previous) => {
        if (previous === undefined || previous.title !== '快速领取') return previous;
        return {
          ...previous,
          running: data.running,
          ...(data.stage === undefined ? { stage: undefined } : { stage: data.stage }),
          tasks: data.tasks,
        };
      });
      return;
    }
    if (event.kind !== 'account') return;
    const data = event.data as AccountEventData;
    if (data.accountId !== id) return;
    if (data.action === 'online') setNeedsRelogin(false);
    if (data.action === 'offline' && data.reason === 'hot-update') {
      toast.add({
        title: '游戏已热更到新版本',
        description: '当前账号已下线，重新点击上线即可使用新版本',
        type: 'info',
      });
    }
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
      toast.add({
        title: '数据已刷新',
        description: '已重新拉取玩家索引与主界面批量数据',
        type: 'success',
      });
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      toast.add({ title: '刷新失败', description: message, type: 'error' });
    },
  });
  const power = useMutation({
    mutationFn: (kind: 'online' | 'offline') => (kind === 'online' ? api.game.online(id) : api.game.offline(id)),
    onSuccess: (_data, kind) => {
      setActionError(undefined);
      if (kind === 'online') setNeedsRelogin(false);
      void queryClient.invalidateQueries({ queryKey: ['game', 'account', id] });
      void queryClient.invalidateQueries({ queryKey: ['game', 'accounts'] });
      toast.add({
        title: kind === 'online' ? '账号已上线' : '账号已下线',
        description: kind === 'online' ? '登录链与主界面请求已完成' : '心跳已停止，会话已释放',
        type: 'success',
      });
    },
    onError: (err, kind) => {
      const message = errorText(err);
      setActionError(message);
      // autoLogin 失败意味着已存储的 SDK token 已失效：提示对此账号进行
      // 重新扫码登录（保留其设备 id），而不是会新增账号的「扫码登录」
      if (kind === 'online') setNeedsRelogin(true);
      toast.add({
        title: kind === 'online' ? '上线失败' : '下线失败',
        description: message,
        type: 'error',
      });
    },
  });
  const startRelogin = useMutation({
    mutationFn: () => api.game.startRelogin(id),
    onSuccess: (state) => {
      setReloginQr(state);
      setReloginError(undefined);
      setReloginOpen(true);
    },
    onError: (err) => setReloginError(errorText(err)),
  });
  const claim = useMutation({
    mutationFn: (input: ClaimInput) => api.game.claim(id, input),
    onMutate: (input) => {
      setClaimError(undefined);
      setClaimRun({
        title: '领取结果',
        running: true,
        tasks: [
          {
            key: claimKey(input),
            label: claimLabel(input, detail.data?.rewards ?? null),
            group: claimGroupOf(input),
            status: 'running',
          },
        ],
      });
    },
    onSuccess: (next, input) => {
      setClaimError(undefined);
      const label = claimLabel(input, detail.data?.rewards ?? null);
      const summary = next.claimSummary;
      setClaimRun({
        title: '领取结果',
        running: false,
        tasks: [
          {
            key: claimKey(input),
            label,
            group: claimGroupOf(input),
            status: 'ok',
            ...(summary === undefined ? {} : { rewards: summary }),
          },
        ],
        ...(summary === undefined ? {} : { summary }),
      });
      toast.add({
        title: `${claimVerb(input, detail.data?.rewards ?? null)}成功`,
        description: label,
        type: 'success',
      });
      applyDetail(next);
    },
    onError: (err, input) => {
      const message = errorText(err);
      const label = claimLabel(input, detail.data?.rewards ?? null);
      setClaimError({ key: claimKey(input), message });
      setClaimRun({
        title: '领取结果',
        running: false,
        tasks: [{ key: claimKey(input), label, group: claimGroupOf(input), status: 'failed', message }],
        error: message,
      });
      toast.add({
        title: `${claimVerb(input, detail.data?.rewards ?? null)}失败`,
        description: `${label}：${message}`,
        type: 'error',
      });
    },
  });

  const quickClaim = useMutation({
    mutationFn: () => api.game.quickClaim(id),
    onMutate: () => {
      setActionError(undefined);
      setClaimRun({ title: '快速领取', running: true, stage: '正在准备快速领取…', tasks: [] });
    },
    onSuccess: (result) => {
      setActionError(undefined);
      applyDetail(result.detail);
      queryClient.setQueryData(accountGuildKey(id), result.guild);
      // 快速领取可能消耗扫荡卡（战队 BOSS 扫荡）并改变金币 / 钻石 / 可用兑换码
      void queryClient.invalidateQueries({ queryKey: accountSweepKey(id) });
      void queryClient.invalidateQueries({ queryKey: accountCdkeysKey(id) });
      const tasks: QuickClaimTaskState[] = result.items.map((item) => ({
        key: item.key,
        label: item.label,
        group: item.group,
        status: item.ok ? 'ok' : 'failed',
        ...(item.message === undefined ? {} : { message: item.message }),
        ...(item.times === undefined ? {} : { times: item.times }),
        ...(item.rewards === undefined ? {} : { rewards: item.rewards }),
      }));
      setClaimRun({
        title: '快速领取',
        running: false,
        tasks,
        ...(result.summary === undefined ? {} : { summary: result.summary }),
        ...(result.debounced ? { debounced: true } : {}),
        ...(result.skipped === undefined ? {} : { skipped: result.skipped }),
      });
      if (result.debounced) {
        toast.add({
          title: '已防抖',
          description: '服务端刚刚执行过快速领取，未重复发送游戏请求',
          type: 'info',
        });
        return;
      }
      if (result.items.length === 0) {
        toast.add({
          title: '没有可快速执行的内容',
          description: '当前没有可领取的奖励，也没有可执行的商店或战队操作',
          type: 'info',
        });
        return;
      }
      const failedItems = result.items.filter((item) => !item.ok);
      if (failedItems.length === 0) {
        const labels = result.items.map((item) => item.label);
        toast.add({
          title: `快速领取完成 · ${result.succeeded} 项`,
          description: `${labels.slice(0, 3).join('、')}${labels.length > 3 ? ` 等 ${labels.length} 项` : ''}`,
          type: 'success',
        });
        return;
      }
      toast.add({
        title:
          failedItems.length === result.items.length
            ? '快速领取失败'
            : `快速领取部分完成 · 成功 ${result.succeeded} 项，失败 ${result.failed} 项`,
        description: `${failedItems
          .slice(0, 3)
          .map((item) => `${item.label}（${item.message ?? '失败'}）`)
          .join('；')}${failedItems.length > 3 ? ' 等' : ''}`,
        type: 'error',
      });
    },
    onError: (err) => {
      const message = errorText(err);
      setActionError(message);
      setClaimRun((previous) => ({
        title: '快速领取',
        running: false,
        tasks: (previous?.tasks ?? []).map((task) =>
          task.status === 'pending' || task.status === 'running'
            ? { ...task, status: 'failed' as const, message }
            : task,
        ),
        error: message,
      }));
      toast.add({ title: '快速领取失败', description: message, type: 'error' });
    },
  });

  const savePrefs = useMutation({
    mutationFn: (next: QuickClaimPreferences) => api.game.updateQuickClaimPrefs(id, next),
    onSuccess: (next) => {
      queryClient.setQueryData<Detail>(['game', 'account', id], (previous) =>
        previous === undefined ? previous : { ...previous, quickClaimPrefs: next },
      );
      setPrefsOpen(false);
      toast.add({
        title: '快速领取偏好已保存',
        description: '偏好只作用于当前账号，0 表示快速领取时跳过该行为',
        type: 'success',
      });
    },
    onError: (err) => {
      toast.add({ title: '偏好保存失败', description: errorText(err), type: 'error' });
    },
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
          <CircleAlert />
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
          <LogIn />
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
  if (detail.isPending) return <DetailSkeleton back={back} />;
  if (detail.isError) {
    return (
      <div className="space-y-4">
        <div>{back}</div>
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>账号详情取不到</AlertTitle>
          <AlertDescription>{errorText(detail.error)}</AlertDescription>
        </Alert>
      </div>
    );
  }

  const { account, player, rewards, snapshotAt } = detail.data;
  const title = player?.nickname || account.nickname || account.name || `账号 #${account.id}`;
  const pendingClaimKey = claim.isPending && claim.variables !== undefined ? claimKey(claim.variables) : undefined;
  const shopDaily = rewards?.daily.filter(isShopDaily) ?? [];
  const rewardOnly =
    rewards === null ? null : { ...rewards, daily: rewards.daily.filter((item) => !isShopDaily(item)) };
  const badges: Partial<Record<ModuleId, number>> = {
    rewards: claimableRewardCount(rewardOnly),
    shop: claimableShopCount(shopDaily),
    cdkey: cdkeys.data?.valid.length ?? 0,
    guild: claimableGuildCount(guild.data),
    sweep: sweepableSweepCount(sweep.data),
  };
  const claimable = (badges.rewards ?? 0) + (badges.shop ?? 0);
  const activeDef = MODULES.find((module) => module.id === activeModule) ?? MODULES[0]!;
  const activeBadge = badges[activeModule] ?? 0;

  const quickPrefs = detail.data.quickClaimPrefs ?? DEFAULT_QUICK_CLAIM_PREFERENCES;
  const energyBuyItem = rewards?.daily.find((item) => item.key === 'energyBuy');
  const energyBuyRemaining =
    energyBuyItem?.progress !== undefined && energyBuyItem.max !== undefined
      ? Math.max(0, energyBuyItem.max - energyBuyItem.progress)
      : undefined;
  const energyBuyHint =
    energyBuyItem === undefined
      ? '今日没有可购买的体力或还未拉取数据'
      : `${energyBuyItem.detail}${energyBuyRemaining === undefined ? '' : ` · 今日剩余 ${energyBuyRemaining} 次`}`;
  const guildData = guild.data;
  const bossInfo = guildData?.boss ?? null;
  const sweepMax =
    bossInfo !== null && bossInfo.sweep.cardNeed > 0
      ? Math.min(bossInfo.challengeRemainTimes, Math.floor(bossInfo.sweep.cardCount / bossInfo.sweep.cardNeed))
      : 0;
  const guildSweepHint =
    bossInfo === null
      ? '加载战队信息后显示可扫荡次数'
      : !bossInfo.unlocked
        ? (bossInfo.lockReason ?? '战队 BOSS 尚未解锁')
        : bossInfo.sweep.available
          ? `当前最多可扫荡 ${sweepMax} 次（扫荡卡 ${bossInfo.sweep.cardCount}，每次消耗 ${bossInfo.sweep.cardNeed}，剩余挑战 ${bossInfo.challengeRemainTimes} 次）`
          : (bossInfo.sweep.reason ?? '当前不能扫荡');
  const guildContributeHint = (type: 1 | 2): string => {
    const option = guildData?.contributes.find((entry) => entry.type === type);
    if (option === undefined) return '加载战队信息后显示剩余次数';
    return `今日剩余 ${option.remainTimes}/${option.limitNum} 次 · 每次 ${fmt(option.costNum)} ${type === 2 ? '钻石' : '金币'}`;
  };
  const prefsHints = {
    energyBuy: energyBuyHint,
    guildSweep: guildSweepHint,
    guildCoin: guildContributeHint(1),
    guildDiamond: guildContributeHint(2),
  };

  const selectModule = (next: ModuleId): void => {
    setModulesOpen(false);
    setSearchParams(
      (previous) => {
        const result = new URLSearchParams(previous);
        if (next === MODULE_DEFAULT) result.delete('module');
        else result.set('module', next);
        return result;
      },
      { replace: true },
    );
  };

  const renderModule = (): ReactNode => {
    if (activeModule === 'account') return <AccountInfoModule account={account} nickname={title} />;
    if (activeModule === 'player') return <PlayerDataModule player={player} snapshotAt={snapshotAt} />;
    if (activeModule === 'equipment') {
      return <EquipmentModule key={account.id} accountId={account.id} online={account.online} />;
    }
    if (activeModule === 'rewards') {
      return (
        <RewardsModule
          key={account.id}
          rewards={rewardOnly}
          online={account.online}
          serverNow={clock}
          pendingKey={pendingClaimKey}
          claimError={claimError}
          onClaim={(input) => claim.mutate(input)}
        />
      );
    }
    if (activeModule === 'shop') {
      return (
        <ShopModule
          key={account.id}
          items={shopDaily}
          online={account.online}
          serverNow={clock}
          pendingKey={pendingClaimKey}
          claimError={claimError}
          onClaim={(input) => claim.mutate(input)}
        />
      );
    }
    if (activeModule === 'guild') {
      return <GuildModule key={account.id} accountId={account.id} online={account.online} player={player} />;
    }
    if (activeModule === 'cdkey') {
      return <CdkeyModule key={account.id} accountId={account.id} online={account.online} />;
    }
    if (activeModule === 'sweep') {
      return <SweepModule key={account.id} accountId={account.id} online={account.online} />;
    }
    if (activeModule === 'logs') {
      return (
        <LogsModule
          logs={logs}
          online={account.online}
          streamStatus={streamStatus}
          error={logsError}
          onClear={() => setLogs([])}
        />
      );
    }
    return (
      <PlaceholderModule
        icon={activeDef.icon}
        title={activeDef.label}
        description={activeDef.placeholder ?? '这个模块还在接入中。'}
      />
    );
  };

  const initial = title.trim()[0]?.toUpperCase() ?? '?';
  return (
    <div className="min-w-0 max-w-full space-y-4">
      <header className="min-w-0 max-w-full space-y-3">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:gap-3">
          {back}
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-base font-semibold text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10">
              {initial}
            </span>
            <h1 className="truncate text-lg font-semibold">{title}</h1>
            <OnlineBadge online={account.online} />
          </div>
          <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <Button
              size="sm"
              className="shadow-sm"
              disabled={!account.online || quickClaim.isPending || refresh.isPending || claim.isPending}
              title={
                !account.online
                  ? '账号离线，先上线再快速领取'
                  : '一键执行所有可领取的奖励、每日与商店条目、可用兑换码，以及战队 BOSS 扫荡、领奖与捐献（服务端批处理，带防抖）'
              }
              onClick={() => quickClaim.mutate()}
            >
              {quickClaim.isPending ? <LoaderCircle className="animate-spin" /> : <Gift />}
              {quickClaim.isPending ? '快速执行中…' : '快速领取'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              title="配置快速领取时是否购买体力、扫荡战队 BOSS 与捐献次数（按账号保存）"
              onClick={() => {
                savePrefs.reset();
                setPrefsOpen(true);
              }}
            >
              <Settings2 /> 偏好
            </Button>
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
            <Button
              variant="outline"
              size="sm"
              className="border-violet-500/30 text-violet-700 hover:bg-violet-500/10 dark:text-violet-300"
              disabled={
                startRelogin.isPending ||
                (reloginQr !== undefined && ['starting', 'qrcode', 'scanned'].includes(reloginQr.status))
              }
              title="用当前账号的设备 id 重新扫码登录，保持设备 id 不变"
              onClick={() => {
                setReloginError(undefined);
                startRelogin.mutate();
              }}
            >
              <QrCode /> {startRelogin.isPending ? '获取二维码中…' : '重新扫码登录'}
            </Button>
            {account.online ? (
              <Button
                variant="outline"
                size="sm"
                className="border-amber-500/30 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
                disabled={power.isPending}
                onClick={() => power.mutate('offline')}
              >
                <PowerOff /> 下线
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                disabled={power.isPending}
                onClick={() => power.mutate('online')}
              >
                <Power /> 上线
              </Button>
            )}
          </div>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border bg-muted/25 px-2.5 py-1">
            <Hash className="size-3 shrink-0 text-sky-500" />
            游戏 UID <span className="font-mono break-all text-foreground/80">{account.gameUid || '—'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/25 px-2.5 py-1">
            <Server className="size-3 shrink-0 text-violet-500" />
            区服 <span className="text-foreground/80">{account.serverId ?? '—'}</span>
          </span>
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border bg-muted/25 px-2.5 py-1">
            <UserRound className="size-3 shrink-0 text-emerald-500" />
            归属 <span className="break-words text-foreground/80">{account.ownerName || '—'}</span>
          </span>
          {snapshotAt !== undefined && (
            <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/25 px-2.5 py-1">
              <Clock className="size-3 shrink-0 text-amber-500" />
              快照 <span className="text-foreground/80">{time(snapshotAt)}</span>
            </span>
          )}
        </div>
      </header>

      {actionError !== undefined && (
        <p
          className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
          role="alert"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{actionError}</span>
        </p>
      )}
      {needsRelogin && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>需要重新扫码登录</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              自动登录已失效，请点「重新扫码登录」用本账号的设备 id 重新绑定微信，不要去「扫码登录」添加新账号。
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={
                startRelogin.isPending ||
                (reloginQr !== undefined && ['starting', 'qrcode', 'scanned'].includes(reloginQr.status))
              }
              onClick={() => {
                setReloginError(undefined);
                startRelogin.mutate();
              }}
            >
              <QrCode /> 重新扫码登录
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {reloginError !== undefined && (
        <p
          className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
          role="alert"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{reloginError}</span>
        </p>
      )}
      <DialogPrimitive.Root open={reloginOpen} onOpenChange={setReloginOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
          <DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
            <DialogPrimitive.Popup className="pointer-events-auto w-[min(36rem,100%)] rounded-xl border bg-background p-4 shadow-2xl outline-none">
              <DialogPrimitive.Title className="mb-3 flex items-center gap-2 text-base font-semibold">
                <IconTile icon={QrCode} tone="violet" size="sm" />
                重新扫码登录
              </DialogPrimitive.Title>
              {reloginQr !== undefined && (
                <QrPanel
                  qr={reloginQr}
                  onClose={() => {
                    setReloginOpen(false);
                    setReloginQr(undefined);
                  }}
                  onQrChange={setReloginQr}
                />
              )}
            </DialogPrimitive.Popup>
          </DialogPrimitive.Viewport>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {claimRun !== undefined && (
        <ClaimRunDialog
          open
          onOpenChange={(open) => {
            if (!open && !claimRun.running) setClaimRun(undefined);
          }}
          title={claimRun.title}
          running={claimRun.running}
          {...(claimRun.stage === undefined ? {} : { stage: claimRun.stage })}
          tasks={claimRun.tasks}
          {...(claimRun.summary === undefined ? {} : { summary: claimRun.summary })}
          {...(claimRun.error === undefined ? {} : { error: claimRun.error })}
          {...(claimRun.debounced ? { debounced: true } : {})}
          {...(claimRun.skipped === undefined ? {} : { skipped: claimRun.skipped })}
        />
      )}

      <QuickClaimPrefsDialog
        open={prefsOpen}
        onOpenChange={(open) => {
          setPrefsOpen(open);
          if (!open) savePrefs.reset();
        }}
        value={quickPrefs}
        hints={prefsHints}
        saving={savePrefs.isPending}
        {...(savePrefs.error === null || savePrefs.error === undefined ? {} : { error: errorText(savePrefs.error) })}
        onSave={(next) => savePrefs.mutate(next)}
      />

      <div className="grid min-w-0 max-w-full grid-cols-1 gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
        <aside className="hidden min-w-0 max-w-full space-y-3 lg:sticky lg:top-20 lg:block lg:self-start">
          <nav aria-label="账号模块" className="rounded-2xl border bg-card/85 p-1.5 shadow-xs">
            <ModuleList active={activeModule} onSelect={selectModule} badges={badges} />
          </nav>
          <div className="rounded-2xl border bg-card/85 p-3 text-xs shadow-xs">
            <dl className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <Gift className="size-3.5 text-rose-500" /> 可领取/可购买
                </dt>
                <dd className="font-medium tabular-nums">{claimable} 项</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <Clock className="size-3.5 text-sky-500" /> 快照
                </dt>
                <dd className="text-right">{time(snapshotAt)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <Gem className="size-3.5 text-amber-500" /> 货币
                </dt>
                <dd className="tabular-nums">{player === null ? '—' : `${fmt(player.diamond)} 钻`}</dd>
              </div>
            </dl>
          </div>
        </aside>

        <div className="min-w-0 max-w-full">
          <Button
            variant="outline"
            className="mb-4 h-10 w-full justify-between px-3 lg:hidden"
            aria-haspopup="dialog"
            aria-expanded={modulesOpen}
            onClick={() => setModulesOpen(true)}
          >
            <span className="flex min-w-0 items-center gap-2">
              <IconTile icon={activeDef.icon} tone={activeDef.tone} size="sm" />
              <span className="text-muted-foreground">模块</span>
              <span className="truncate font-medium text-foreground">{activeDef.label}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {activeBadge > 0 && <Badge variant="secondary">{activeBadge}</Badge>}
              <ChevronDown className="size-4 text-muted-foreground" />
            </span>
          </Button>
          {renderModule()}
        </div>
      </div>

      <MobileModuleDrawer
        open={modulesOpen}
        onOpenChange={setModulesOpen}
        active={activeModule}
        onSelect={selectModule}
        badges={badges}
        title={title}
        online={account.online}
      />
    </div>
  );
}
