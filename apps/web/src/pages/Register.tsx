// Registration in two steps: ask for a code (only @qq.com) and then present it with a password.
// Without SMTP configured the server echoes the code back as `devCode`, shown as a hint so a
// local run needs no mailbox.

import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
      <Card>
        <CardHeader>
          <CardTitle>注册</CardTitle>
          <CardDescription>只接受 QQ 邮箱（@qq.com）。先获取验证码，再填验证码和密码。</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-email">QQ 邮箱</Label>
              <div className="flex gap-2">
                <Input
                  id="register-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="123456@qq.com"
                  autoComplete="username"
                  aria-invalid={codeError !== undefined || (email.trim() !== '' && !emailOk)}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  disabled={sending || secondsLeft > 0 || !emailOk}
                  onClick={() => void requestCode()}
                >
                  {secondsLeft > 0 ? `${secondsLeft} 秒后重发` : sending ? '发送中…' : '获取验证码'}
                </Button>
              </div>
              {email.trim() !== '' && !emailOk && <p className="text-xs text-muted-foreground">邮箱需以 @qq.com 结尾</p>}
              {codeError && (
                <p className="text-xs text-destructive" role="alert">
                  {codeError}
                </p>
              )}
            </div>

            {sent && (
              <Alert>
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
              <Input
                id="register-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="6 位数字"
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-invalid={error !== undefined}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-password">密码</Label>
              <Input
                id="register-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="至少 8 位"
                autoComplete="new-password"
                aria-invalid={error !== undefined}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-name">昵称（可选）</Label>
              <Input
                id="register-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="不填就用邮箱前缀"
                autoComplete="nickname"
                maxLength={30}
              />
            </div>
            {error && (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" disabled={pending || !emailOk || code.trim() === '' || password === ''}>
              {pending ? '注册中…' : '注册并登录'}
            </Button>
            <p className="text-sm text-muted-foreground">
              已有账号？{' '}
              <Link to="/login" className="text-foreground underline underline-offset-4">
                去登录
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
