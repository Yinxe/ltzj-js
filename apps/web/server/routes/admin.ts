// The example of a permission-gated API: the user list is for admins only. A page or route that
// wants its own rule follows this shape — read `c.get('user')`, answer 401 or 403, else serve.

import { Hono } from 'hono';
import type { ApiError, UsersResult } from '../../shared/schemas.ts';
import type { AppEnv } from '../middleware.ts';
import type { UserStore } from '../store.ts';

export function adminRoute(store: UserStore): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/users', (c) => {
    const user = c.get('user');
    if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
    if (user.role !== 'admin') return c.json<ApiError>({ error: '需要管理员角色' }, 403);
    return c.json<UsersResult>({ users: store.users() });
  });
}
