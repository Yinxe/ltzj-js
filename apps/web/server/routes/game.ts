// 游戏路由：扫码登录、游戏账号（上线 / 下线 / 移除），以及概览页读取的两个
// 公开接口——CDN 公告和目录数据的版本号。

import { Hono, type Context } from 'hono';
import {
  claimInput,
  equipmentActionInput,
  guildActionInput,
  quickClaimPreferences,
  redeemCdkeysInput,
  sweepActionInput,
  type AccountCdkeyRedeemResult,
  type AccountCdkeys,
  type AccountDetail,
  type AccountEquipment,
  type AccountGuild,
  type AccountSweep,
  type ApiError,
  type ClaimResult,
  type GameAccount,
  type GameAccountsResult,
  type GameLogsResult,
  type GameNotices,
  type EquipmentActionOutcome,
  type GameVersion,
  type GameVersionCheck,
  type HotUpdateStatus,
  type GuildActionOutcome,
  type QrResult,
  type QuickClaimPreferences,
  type QuickClaimResult,
  type SweepActionOutcome,
} from '../../shared/schemas.ts';
import { GameError, type GameActor, type GameService } from '../game/service.ts';
import type { HotUpdateHandle } from '../hotupdate.ts';
import type { AppEnv } from '../middleware.ts';

function actorOf(c: Context<AppEnv>): GameActor | undefined {
  const user = c.get('user');
  return user === undefined ? undefined : { id: user.id };
}

function handleError(c: Context<AppEnv>, err: unknown): Response {
  if (err instanceof GameError) return c.json<ApiError>({ error: err.message }, err.status as 400);
  throw err;
}

function accountIdOf(c: Context<AppEnv>): number | undefined {
  const id = Number(c.req.param('id'));
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function gameRoute(game: GameService, hotUpdate?: HotUpdateHandle): Hono<AppEnv> {
  return (
    new Hono<AppEnv>()
      // 公开：公告无需账号
      .get('/notices', async (c) => {
        try {
          return c.json<GameNotices>(await game.notices());
        } catch (err) {
          return handleError(c, err);
        }
      })
      // 公开：从打包的目录数据读取
      .get('/version', (c) => c.json<GameVersion>(game.version()))
      // 公开：对照线上热更版本，检测游戏是否发布了新版本
      .get('/version/check', async (c) => {
        try {
          return c.json<GameVersionCheck>(await game.versionCheck());
        } catch (err) {
          return handleError(c, err);
        }
      })
      // 公开：运行时热更状态
      .get('/hot-update', (c) =>
        c.json<HotUpdateStatus>(
          hotUpdate?.status() ?? { auto: false, phase: 'disabled', currentHash: '', currentVersion: '' },
        ),
      )
      // 仅管理员：立即检查并应用热更
      .post('/hot-update/apply', async (c) => {
        const user = c.get('user');
        if (user === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        if (user.role !== 'admin') return c.json<ApiError>({ error: '需要管理员权限' }, 403);
        if (hotUpdate === undefined) return c.json<ApiError>({ error: '热更不可用' }, 503);
        try {
          return c.json<HotUpdateStatus>(await hotUpdate.trigger());
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/accounts', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        return c.json<GameAccountsResult>({ accounts: game.accounts(actor) });
      })
      .post('/qr', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        try {
          return c.json<QrResult>({ qr: await game.startQr(actor) });
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/qr/:id', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        try {
          const qr = game.qr(c.req.param('id'), actor);
          if (qr === undefined) return c.json<ApiError>({ error: '扫码登录不存在' }, 404);
          return c.json<QrResult>({ qr });
        } catch (err) {
          return handleError(c, err);
        }
      })
      .delete('/qr/:id', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        try {
          if (!game.cancelQr(c.req.param('id'), actor)) return c.json<ApiError>({ error: '扫码登录不存在' }, 404);
          return c.json<{ ok: true }>({ ok: true });
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/accounts/:id', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<AccountDetail>(game.detail(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/accounts/:id/logs', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<GameLogsResult>({ entries: game.logs(id, actor) });
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/accounts/:id/cdkeys', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<AccountCdkeys>(game.accountCdkeys(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/cdkeys/redeem', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        let raw: unknown;
        try {
          raw = await c.req.json();
        } catch {
          return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
        }
        const parsed = redeemCdkeysInput.safeParse(raw);
        if (!parsed.success) {
          return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
        }
        try {
          return c.json<AccountCdkeyRedeemResult>(await game.redeemCdkeys(id, actor, parsed.data));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/accounts/:id/guild', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<AccountGuild>(game.accountGuild(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/guild/refresh', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<AccountGuild>(await game.refreshGuild(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/guild/action', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        let raw: unknown;
        try {
          raw = await c.req.json();
        } catch {
          return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
        }
        const parsed = guildActionInput.safeParse(raw);
        if (!parsed.success) {
          return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
        }
        try {
          return c.json<GuildActionOutcome>(await game.guildAction(id, actor, parsed.data));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/accounts/:id/sweep', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<AccountSweep>(game.accountSweep(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/sweep/action', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        let raw: unknown;
        try {
          raw = await c.req.json();
        } catch {
          return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
        }
        const parsed = sweepActionInput.safeParse(raw);
        if (!parsed.success) {
          return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
        }
        try {
          return c.json<SweepActionOutcome>(await game.sweepAction(id, actor, parsed.data));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .get('/accounts/:id/equipment', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<AccountEquipment>(game.accountEquipment(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/equipment/action', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        let raw: unknown;
        try {
          raw = await c.req.json();
        } catch {
          return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
        }
        const parsed = equipmentActionInput.safeParse(raw);
        if (!parsed.success) {
          return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
        }
        try {
          return c.json<EquipmentActionOutcome>(await game.equipmentAction(id, actor, parsed.data));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/relogin', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<QrResult>({ qr: await game.startRelogin(id, actor) });
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/refresh', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<AccountDetail>(await game.refresh(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/claim', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        let raw: unknown;
        try {
          raw = await c.req.json();
        } catch {
          return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
        }
        const parsed = claimInput.safeParse(raw);
        if (!parsed.success) {
          return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
        }
        try {
          return c.json<ClaimResult>(await game.claim(id, actor, parsed.data));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/quick-claim/preferences', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        let raw: unknown;
        try {
          raw = await c.req.json();
        } catch {
          return c.json<ApiError>({ error: 'invalid JSON body' }, 400);
        }
        const parsed = quickClaimPreferences.safeParse(raw);
        if (!parsed.success) {
          return c.json<ApiError>({ error: 'invalid request body', issues: parsed.error.issues }, 400);
        }
        try {
          return c.json<QuickClaimPreferences>(game.updateQuickClaimPrefs(id, actor, parsed.data));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/quick-claim', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<QuickClaimResult>(await game.quickClaim(id, actor));
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/online', async (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<{ account: GameAccount }>({ account: await game.online(id, actor) });
        } catch (err) {
          return handleError(c, err);
        }
      })
      .post('/accounts/:id/offline', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          return c.json<{ account: GameAccount }>({ account: game.offline(id, actor) });
        } catch (err) {
          return handleError(c, err);
        }
      })
      .delete('/accounts/:id', (c) => {
        const actor = actorOf(c);
        if (actor === undefined) return c.json<ApiError>({ error: '先登录' }, 401);
        const id = accountIdOf(c);
        if (id === undefined) return c.json<ApiError>({ error: 'invalid account id' }, 400);
        try {
          game.remove(id, actor);
          return c.json<{ ok: true }>({ ok: true });
        } catch (err) {
          return handleError(c, err);
        }
      })
  );
}
