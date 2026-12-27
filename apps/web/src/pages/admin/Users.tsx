// The admin-only user list: the example of a page whose API answers 401/403. It shows why the
// request was refused, and only admins ever get past the loading state.

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { cn } from 'cn';

export function Users() {
  const users = useQuery({ queryKey: ['admin', 'users'], queryFn: api.admin.users, retry: false });
  const status = users.error instanceof ApiError ? users.error.status : undefined;
  return (
    <Card>
      <CardHeader>
        <CardTitle>用户列表</CardTitle>
        <CardDescription>GET /api/admin/users，只有管理员角色能看</CardDescription>
      </CardHeader>
      <CardContent>
        {users.isPending ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }, (_, row) => (
              <Skeleton key={row} className="h-8 w-full" />
            ))}
          </div>
        ) : status === 401 ? (
          <Alert>
            <AlertTitle>需要先登录</AlertTitle>
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>这个页面只对管理员开放。</span>
              <Link to="/login" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
                去登录
              </Link>
            </AlertDescription>
          </Alert>
        ) : status === 403 ? (
          <Alert variant="destructive">
            <AlertTitle>没有权限</AlertTitle>
            <AlertDescription>当前账号是普通用户，需要管理员角色。第一个注册的账号（或配置的管理员邮箱）才是管理员。</AlertDescription>
          </Alert>
        ) : users.isError ? (
          <Alert variant="destructive">
            <AlertTitle>用户列表取不到</AlertTitle>
            <AlertDescription>{users.error instanceof Error ? users.error.message : '未知错误'}</AlertDescription>
          </Alert>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14">id</TableHead>
                <TableHead>邮箱</TableHead>
                <TableHead>昵称</TableHead>
                <TableHead className="w-24">角色</TableHead>
                <TableHead className="w-44">注册时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>{user.id}</TableCell>
                  <TableCell className="font-mono text-xs">{user.email}</TableCell>
                  <TableCell>{user.name}</TableCell>
                  <TableCell>
                    {user.role === 'admin' ? <Badge>admin</Badge> : <Badge variant="secondary">user</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{new Date(user.createdAt).toLocaleString()}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
