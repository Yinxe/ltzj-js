import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyGameTables, GAME_TABLES } from '@ltzj/features';
import { loadCatalogSync, type Catalog } from '@ltzj/protocol';
import { EventBus } from '../server/events.ts';
import {
  HotUpdateService,
  loadRuntimeArtifacts,
  readCurrentRuntime,
  type RuntimeArtifacts,
} from '../server/hotupdate.ts';
import { createApp } from '../server/index.ts';
import { Store } from '../server/store.ts';
import type { ApiError, AuthResult, GameVersionCheck, HotUpdateStatus, RequestCodeResult } from '../shared/schemas.ts';

function makeCheck(overrides: Partial<GameVersionCheck> = {}): GameVersionCheck {
  return {
    currentHash: 'oldhash1',
    currentVersion: '1.0.0',
    currentBuild: 10000,
    latestHash: 'newhash2',
    latestTimestamp: 1_790_000_000,
    updateAvailable: true,
    forceHotUpdateHash: 'newhash2',
    forceHotUpdateTimestamp: 1_790_000_000,
    forceUpgradeHash: '69b3e070',
    forceUpgradeTimestamp: 1_793_684_429,
    packageUrl: '',
    url: 'https://cdn.test/top-version.json',
    checkedAt: 1_790_000_000_000,
    ...overrides,
  };
}

function writeRuntimeArtifacts(
  versionDir: string,
  hash: string,
  clientVersion = '9.9.9',
  buildVersion = 99999,
): RuntimeArtifacts {
  const catalog = loadCatalogSync();
  const next: Catalog = {
    ...catalog,
    source: { ...catalog.source, bundle: `hot-update/${hash}.decrypted/assets/main/index.abcde.js` },
    constants: { ...catalog.constants, clientVersion, buildVersion },
  };
  const tables = { ...GAME_TABLES, source: { ...GAME_TABLES.source, clientVersion } };
  mkdirSync(versionDir, { recursive: true });
  writeFileSync(path.join(versionDir, 'catalog.json'), JSON.stringify(next));
  writeFileSync(path.join(versionDir, 'game-tables.json'), JSON.stringify(tables));
  writeFileSync(
    path.join(versionDir, 'meta.json'),
    JSON.stringify({ hash, buildVersion, clientVersion, appliedAt: new Date(0).toISOString(), hasWasm: false }),
  );
  return { meta: { hash, buildVersion, clientVersion }, catalog: next, tables };
}

function tempRuntime(): { runtimeDir: string; cleanup: () => void } {
  const runtimeDir = mkdtempSync(path.join(tmpdir(), 'ltzj-hotupdate-'));
  return { runtimeDir, cleanup: () => rmSync(runtimeDir, { recursive: true, force: true }) };
}

test('runtime artifacts are read from the current pointer and ignore incomplete versions', () => {
  const { runtimeDir, cleanup } = tempRuntime();
  try {
    assert.equal(readCurrentRuntime(runtimeDir), undefined);
    writeRuntimeArtifacts(path.join(runtimeDir, 'newhash2'), 'newhash2', '9.9.9', 99999);
    writeFileSync(path.join(runtimeDir, 'current.json'), JSON.stringify({ hash: 'newhash2' }));
    const artifacts = readCurrentRuntime(runtimeDir);
    assert.ok(artifacts !== undefined);
    assert.equal(artifacts.meta.hash, 'newhash2');
    assert.equal(artifacts.meta.clientVersion, '9.9.9');
    assert.equal(artifacts.catalog.constants.clientVersion, '9.9.9');
    assert.equal(artifacts.wasmPath, undefined);
    assert.equal(loadRuntimeArtifacts(path.join(runtimeDir, 'newhash2'))?.meta.buildVersion, 99999);
  } finally {
    cleanup();
  }
});

test('hot update service applies a new version and updates the current pointer', async () => {
  const { runtimeDir, cleanup } = tempRuntime();
  try {
    const applied: RuntimeArtifacts[] = [];
    let now = 1_790_000_000_000;
    const service = new HotUpdateService({
      runtimeDir,
      auto: false,
      now: () => now,
      checkVersion: async () => makeCheck(),
      applyArtifacts: (artifacts) => {
        applied.push(artifacts);
      },
      runApply: async ({ targetHash, runtimeDir: versionDir }) => {
        writeRuntimeArtifacts(versionDir, targetHash);
      },
    });
    assert.equal(service.status().phase, 'disabled');
    await service.checkNow();
    assert.equal(applied.length, 0, 'checkNow does nothing while automatic hot update is disabled');

    now += 1000;
    const status = await service.trigger();
    assert.equal(status.phase, 'updated');
    assert.equal(status.appliedHash, 'newhash2');
    assert.equal(status.appliedVersion, '9.9.9');
    assert.equal(status.appliedBuild, 99999);
    assert.equal(status.appliedAt, now);
    assert.equal(status.updateAvailable, false);
    assert.equal(status.message, '已热更到 9.9.9（newhash2）');
    assert.equal(applied.length, 1);
    assert.equal(applied[0]?.meta.hash, 'newhash2');
    assert.equal(readCurrentRuntime(runtimeDir)?.meta.hash, 'newhash2');
  } finally {
    cleanup();
  }
});

test('hot update service reports no update, failures, and keeps an old pointer', async () => {
  const { runtimeDir, cleanup } = tempRuntime();
  try {
    writeRuntimeArtifacts(path.join(runtimeDir, 'oldhash1'), 'oldhash1', '1.0.0', 10000);
    writeFileSync(path.join(runtimeDir, 'current.json'), JSON.stringify({ hash: 'oldhash1' }));
    let check = makeCheck({ updateAvailable: false, latestHash: 'oldhash1' });
    let fail = false;
    const service = new HotUpdateService({
      runtimeDir,
      auto: true,
      checkVersion: async () => check,
      applyArtifacts: () => undefined,
      runApply: async ({ targetHash, runtimeDir: versionDir }) => {
        if (fail) throw new Error('cdns down');
        writeRuntimeArtifacts(versionDir, targetHash);
      },
    });
    const upToDate = await service.checkNow();
    assert.equal(upToDate.phase, 'updated');
    assert.equal(upToDate.message, '当前已是最新版本');

    check = makeCheck();
    fail = true;
    const failed = await service.checkNow();
    assert.equal(failed.phase, 'failed');
    assert.match(failed.error ?? '', /cdns down/);
    assert.equal(readCurrentRuntime(runtimeDir)?.meta.hash, 'oldhash1', 'the previous runtime stays active');
  } finally {
    cleanup();
  }
});

test('applyGameTables replaces the exported tables in place', () => {
  const original = GAME_TABLES.source.clientVersion;
  try {
    const reference = GAME_TABLES;
    applyGameTables({ ...GAME_TABLES, source: { ...GAME_TABLES.source, clientVersion: 'test-version' } });
    assert.equal(GAME_TABLES, reference, 'the object identity is kept');
    assert.equal(GAME_TABLES.source.clientVersion, 'test-version');
  } finally {
    applyGameTables({ ...GAME_TABLES, source: { ...GAME_TABLES.source, clientVersion: original } });
  }
});

test('hot-update routes: public status, admin-only apply, and disabled fallback', async () => {
  const bus = new EventBus();
  const store = new Store({ path: ':memory:' });
  const base: HotUpdateStatus = { auto: true, phase: 'idle', currentHash: 'oldhash1', currentVersion: '1.0.0' };
  let triggers = 0;
  const app = createApp({
    bus,
    store,
    log: () => undefined,
    hotUpdate: {
      status: () => ({ ...base }),
      trigger: async () => {
        triggers += 1;
        return { ...base, phase: 'updated', appliedHash: 'newhash2', appliedVersion: '9.9.9', appliedBuild: 99999 };
      },
    },
  });
  const json = async <T>(response: Response): Promise<T> => (await response.json()) as T;
  const status = await app.request('/api/game/hot-update');
  assert.equal(status.status, 200);
  assert.deepEqual(await json<HotUpdateStatus>(status), base);

  const anonymous = await app.request('/api/game/hot-update/apply', { method: 'POST' });
  assert.equal(anonymous.status, 401);

  const register = async (email: string): Promise<string> => {
    const codeResponse = await app.request('/api/auth/request-code', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const code = await json<RequestCodeResult>(codeResponse);
    const response = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, code: code.devCode, password: 'password-123' }),
    });
    assert.equal(response.status, 200);
    const body = await json<AuthResult>(response);
    assert.ok(body.user.id > 0);
    return response.headers.get('set-cookie')?.split(';')[0] ?? '';
  };
  const adminCookie = await register('admin@qq.com');
  const plainCookie = await register('plain@qq.com');
  const plain = await app.request('/api/game/hot-update/apply', { method: 'POST', headers: { cookie: plainCookie } });
  assert.equal(plain.status, 403);
  assert.match((await json<ApiError>(plain)).error, /管理员/);
  const admin = await app.request('/api/game/hot-update/apply', { method: 'POST', headers: { cookie: adminCookie } });
  assert.equal(admin.status, 200);
  assert.equal(triggers, 1);
  assert.equal((await json<HotUpdateStatus>(admin)).phase, 'updated');

  const disabledApp = createApp({ store: new Store({ path: ':memory:' }), log: () => undefined });
  const disabled = await disabledApp.request('/api/game/hot-update');
  assert.equal(disabled.status, 200);
  assert.deepEqual(await json<HotUpdateStatus>(disabled), {
    auto: false,
    phase: 'disabled',
    currentHash: '',
    currentVersion: '',
  });
});
