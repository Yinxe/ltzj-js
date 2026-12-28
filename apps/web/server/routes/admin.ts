// 权限限制 API 的示例：用户列表仅管理员可见。需要自己的规则的页面或路由
// 照此模式——读取 `c.get('user')`，返回 401 或 403，否则提供服务。

import { Hono } from 'hono';
import type { ApiError, UsersResult } from '../../shared/schemas.ts';
import type { AppEnv } from '../middleware.ts';
import type { Store } from '../store.ts';

export function adminRoute(store: Store): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/users', (c) => {
    const user = c.get('user');
    if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
    if (user.role !== 'admin') return c.json<ApiError>({ error: '需要管理员角色' }, 403);
    return c.json<UsersResult>({ users: store.users() });
  });
}
