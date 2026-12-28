// 账号信息模块：扫码登录时保存的 UG SDK 身份以及当前游戏会话。

import type { ReactNode } from 'react';
import { UserRound } from 'lucide-react';
import { OnlineBadge } from '@/components/game/OnlineBadge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import type { GameAccount } from '@shared/schemas';
import { cn } from 'cn';
import { time } from './format';

function Field({ label, mono, children }: { label: string; mono?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border bg-muted/15 px-3 py-2.5 transition-colors hover:border-primary/20 hover:bg-primary/[0.035]">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('mt-0.5 text-sm', mono ? 'font-mono text-xs leading-5 break-all' : 'break-words')}>
        {children}
      </dd>
    </div>
  );
}

export function AccountInfoModule({ account, nickname }: { account: GameAccount; nickname: string }) {
  const initial = (nickname.trim()[0] ?? '?').toUpperCase();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconTile icon={UserRound} tone="sky" />
          账号信息
        </CardTitle>
        <CardDescription>扫码绑定时保存的 SDK 身份与当前游戏会话</CardDescription>
        <CardAction>
          <OnlineBadge online={account.online} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl border border-sky-500/20 bg-gradient-to-r from-sky-500/10 via-primary/[0.04] to-transparent p-3 sm:p-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-base font-semibold text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10">
            {initial}
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="truncate font-medium">{nickname}</p>
            <p className="truncate text-xs text-muted-foreground">
              游戏 UID <span className="font-mono text-foreground/80">{account.gameUid || '—'}</span>
              {account.serverId !== undefined && <> · serverId {account.serverId}</>}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="归属">
            {account.ownerName || '—'}
            {account.ownerEmail !== '' && (
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">{account.ownerEmail}</span>
            )}
          </Field>
          <Field label="SDK 账号">
            {account.name || '—'}
            {account.loginName !== '' && (
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">{account.loginName}</span>
            )}
          </Field>
          <Field label="SDK uid" mono>
            {account.xsdkUid || '—'}
          </Field>
          <Field label="游戏 UID" mono>
            {account.gameUid || '—'}
          </Field>
          <Field label="serverId">{account.serverId ?? '—'}</Field>
          <Field label="设备 id" mono>
            {account.deviceId || '—'}
          </Field>
          <Field label="绑定时间">{time(account.createdAt)}</Field>
          <Field label="上次登录">{time(account.lastLoginAt)}</Field>
          <Field label="在线">{account.online ? `自 ${time(account.onlineSince)}` : '离线'}</Field>
        </dl>
      </CardContent>
    </Card>
  );
}
