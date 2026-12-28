// Login: email + password → `POST /api/auth/login`, then the header's account area picks the
// session up from the `me` query. A link to registration for the visiting-without-an-account case.

import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlert, KeyRound, LoaderCircle, LogIn, Mail } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { IconTile } from '@/components/ui/icon-tile';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api';

function errorText(err: unknown): string {
  if (err instanceof ApiError && err.issues !== undefined) return `${err.message}：${JSON.stringify(err.issues)}`;
  return err instanceof Error ? err.message : String(err);
}

export function Login() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      const user = await api.auth.login({ email: email.trim(), password });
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
          <IconTile icon={LogIn} tone="primary" size="lg" />
          <CardTitle className="text-xl">登录</CardTitle>
          <CardDescription>用注册时的 QQ 邮箱和密码；登录一次后会话一直有效，直到点退出。</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-3.5" onSubmit={(event) => void submit(event)}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-email">邮箱</Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-email"
                  type="email"
                  className="pl-8"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="123456@qq.com"
                  autoComplete="username"
                  aria-invalid={error !== undefined}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-password">密码</Label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-password"
                  type="password"
                  className="pl-8"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  aria-invalid={error !== undefined}
                />
              </div>
            </div>
            {error && (
              <p className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] px-2.5 py-2 text-xs text-destructive" role="alert">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span className="break-words">{error}</span>
              </p>
            )}
            <Button type="submit" className="mt-1 shadow-sm" disabled={pending || email.trim() === '' || password === ''}>
              {pending ? <LoaderCircle className="animate-spin" /> : <LogIn />}
              {pending ? '登录中…' : '登录'}
            </Button>
            <p className="text-sm text-muted-foreground">
              还没有账号？{' '}
              <Link to="/register" className="font-medium text-primary underline-offset-4 hover:underline">
                去注册
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
