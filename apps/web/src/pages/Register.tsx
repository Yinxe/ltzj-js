// 注册分两步：先获取验证码（仅 @qq.com），然后提交验证码和密码。
// 未配置 SMTP 时服务器会把验证码作为 `devCode` 返回，界面将其作为提示显示，
// 因此本地运行无需邮箱。

import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  CircleAlert,
  CircleCheck,
  KeyRound,
  LoaderCircle,
  Mail,
  Send,
  ShieldCheck,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { IconTile } from '@/components/ui/icon-tile';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api';

const QQ_EMAIL = /^[^@\s]+@qq\.com$/i;

function errorText(err: unknown): string {
  if (err instanceof ApiError && err.issues !== undefined) return `${err.message}：${JSON.stringify(err.issues)}`;
  return err instanceof Error ? err.message : String(err);
}

export function Register() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [codeError, setCodeError] = useState<string | undefined>(undefined);
  const [sent, setSent] = useState<{ devCode?: string } | undefined>(undefined);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const emailOk = QQ_EMAIL.test(email.trim());

  async function requestCode(): Promise<void> {
    if (sending || secondsLeft > 0 || !emailOk) return;
    setSending(true);
    setCodeError(undefined);
    try {
      const result = await api.auth.requestCode(email.trim());
      setSent({ devCode: result.devCode });
      setSecondsLeft(result.resendAfter);
    } catch (err) {
      setCodeError(errorText(err));
    } finally {
      setSending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      const user = await api.auth.register({
        email: email.trim(),
        code: code.trim(),
        password,
        ...(name.trim() === '' ? {} : { name: name.trim() }),
      });
      queryClient.removeQueries({ queryKey: ['game'] });
      queryClient.removeQueries({ queryKey: ['admin'] });
      queryClient.setQueryData(['me'], user);
      void navigate('/');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm">
      <Card className="shadow-sm ring-border/70">
        <CardHeader className="gap-2">
          <IconTile icon={UserPlus} tone="violet" size="lg" />
          <CardTitle className="text-xl">注册</CardTitle>
          <CardDescription>只接受 QQ 邮箱（@qq.com）。先获取验证码，再填验证码和密码。</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-email">QQ 邮箱</Label>
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <Mail className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="register-email"
                    type="email"
                    className="pl-8"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="123456@qq.com"
                    autoComplete="username"
                    aria-invalid={codeError !== undefined || (email.trim() !== '' && !emailOk)}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  disabled={sending || secondsLeft > 0 || !emailOk}
                  onClick={() => void requestCode()}
                >
                  {sending ? <LoaderCircle className="animate-spin" /> : <Send />}
                  {secondsLeft > 0 ? `${secondsLeft} 秒后重发` : sending ? '发送中…' : '获取验证码'}
                </Button>
              </div>
              {email.trim() !== '' && !emailOk && (
                <p className="text-xs text-muted-foreground">邮箱需以 @qq.com 结尾</p>
              )}
              {codeError && (
                <p
                  className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
                  role="alert"
                >
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                  <span className="break-words">{codeError}</span>
                </p>
              )}
            </div>

            {sent && (
              <Alert className="border-emerald-500/25 bg-emerald-500/[0.06]">
                <CircleCheck />
                <AlertTitle>验证码已发送</AlertTitle>
                <AlertDescription>
                  {sent.devCode !== undefined ? (
                    <>
                      未配置 SMTP（开发模式），验证码直接告诉你：
                      <span className="ml-1 font-mono text-base text-foreground">{sent.devCode}</span>
                    </>
                  ) : (
                    '请查收 QQ 邮箱，10 分钟内有效。'
                  )}
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-code">验证码</Label>
              <div className="relative">
                <ShieldCheck className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="register-code"
                  className="pl-8"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="6 位数字"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-invalid={error !== undefined}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-password">密码</Label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="register-password"
                  type="password"
                  className="pl-8"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="至少 8 位"
                  autoComplete="new-password"
                  aria-invalid={error !== undefined}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-name">昵称（可选）</Label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="register-name"
                  className="pl-8"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="不填就用邮箱前缀"
                  autoComplete="nickname"
                  maxLength={30}
                />
              </div>
            </div>
            {error && (
              <p
                className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive"
                role="alert"
              >
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span className="break-words">{error}</span>
              </p>
            )}
            <Button
              type="submit"
              className="mt-1 shadow-sm"
              disabled={pending || !emailOk || code.trim() === '' || password === ''}
            >
              {pending ? <LoaderCircle className="animate-spin" /> : <UserPlus />}
              {pending ? '注册中…' : '注册并登录'}
            </Button>
            <p className="text-sm text-muted-foreground">
              已有账号？{' '}
              <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
                去登录
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
