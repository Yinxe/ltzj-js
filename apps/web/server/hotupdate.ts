// 运行时热更：检测线上游戏新版本，调用仓库里的热更脚本生成运行时目录/配置表，
// 再把新版本应用到当前进程（无需改代码、无需重新构建）。
//
// 产物放在数据目录下的 `hot-update/<hash>/`：
// - catalog.json       新的协议目录（buildVersion、命令表、错误码等）
// - game-tables.json   新的领取校验配置表
// - ns.wasm            如果热更包替换了 ns wasm
// - meta.json          提交标记，最后写入
// `current.json` 指向当前生效的版本目录。

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GameTables, Logger } from '@ltzj/features';
import { loadCatalogSync, type Catalog } from '@ltzj/protocol';
import type { GameVersionCheck, HotUpdateStatus } from '../shared/schemas.ts';

/** 运行时产物里的 `meta.json`。 */
export interface RuntimeMeta {
  hash: string;
  from?: string;
  buildVersion: number;
  clientVersion: string;
  bundle?: string;
  appliedAt?: string;
  hasWasm?: boolean;
}

/** 一次热更的运行时产物。 */
export interface RuntimeArtifacts {
  meta: RuntimeMeta;
  catalog: Catalog;
  tables: GameTables;
  /** 热更包替换了 ns wasm 时指向运行时副本。 */
  wasmPath?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取一个版本目录里的运行时产物；不完整或损坏时返回 undefined。 */
export function loadRuntimeArtifacts(versionDir: string): RuntimeArtifacts | undefined {
  try {
    const metaPath = path.join(versionDir, 'meta.json');
    const catalogPath = path.join(versionDir, 'catalog.json');
    const tablesPath = path.join(versionDir, 'game-tables.json');
    if (!existsSync(metaPath) || !existsSync(catalogPath) || !existsSync(tablesPath)) return undefined;
    const rawMeta: unknown = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (!isRecord(rawMeta) || typeof rawMeta.hash !== 'string' || rawMeta.hash === '') return undefined;
    if (typeof rawMeta.buildVersion !== 'number' || !Number.isFinite(rawMeta.buildVersion)) return undefined;
    if (typeof rawMeta.clientVersion !== 'string') return undefined;
    const meta: RuntimeMeta = {
      hash: rawMeta.hash,
      buildVersion: rawMeta.buildVersion,
      clientVersion: rawMeta.clientVersion,
      ...(typeof rawMeta.from === 'string' ? { from: rawMeta.from } : {}),
      ...(typeof rawMeta.bundle === 'string' ? { bundle: rawMeta.bundle } : {}),
      ...(typeof rawMeta.appliedAt === 'string' ? { appliedAt: rawMeta.appliedAt } : {}),
      ...(rawMeta.hasWasm === true ? { hasWasm: true } : {}),
    };
    const catalog = loadCatalogSync(catalogPath);
    const rawTables: unknown = JSON.parse(readFileSync(tablesPath, 'utf8'));
    if (!isRecord(rawTables)) return undefined;
    const wasmPath = path.join(versionDir, 'ns.wasm');
    return {
      meta,
      catalog,
      tables: rawTables as unknown as GameTables,
      ...(existsSync(wasmPath) ? { wasmPath } : {}),
    };
  } catch {
    return undefined;
  }
}

/** 读取 `runtimeDir/current.json` 指向的当前运行时产物。 */
export function readCurrentRuntime(runtimeDir: string): RuntimeArtifacts | undefined {
  try {
    const pointer = path.join(runtimeDir, 'current.json');
    if (!existsSync(pointer)) return undefined;
    const parsed: unknown = JSON.parse(readFileSync(pointer, 'utf8'));
    if (!isRecord(parsed) || typeof parsed.hash !== 'string' || parsed.hash === '') return undefined;
    return loadRuntimeArtifacts(path.join(runtimeDir, parsed.hash));
  } catch {
    return undefined;
  }
}

/** 从当前文件位置向上找仓库根（含 `scripts/hotupdate/apply.mjs`）；找不到返回 undefined。 */
export function findRepoRoot(startDir = path.dirname(fileURLToPath(import.meta.url))): string | undefined {
  let dir = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth++) {
    if (existsSync(path.join(dir, 'scripts/hotupdate/apply.mjs'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** 路由使用的热更控制接口。 */
export interface HotUpdateHandle {
  status(): HotUpdateStatus;
  trigger(): Promise<HotUpdateStatus>;
}

export interface HotUpdateServiceOptions {
  runtimeDir: string;
  /** 检查线上版本，通常是 `GameManager.versionCheck()`。 */
  checkVersion: () => Promise<GameVersionCheck>;
  /** 把新产物应用到正在运行的服务（配置表、协议目录、ns wasm 及在线会话）。 */
  applyArtifacts: (artifacts: RuntimeArtifacts) => Promise<void> | void;
  /** 仓库根目录；默认自动查找。 */
  repoRoot?: string;
  logger?: Logger;
  now?: () => number;
  /** 是否定时检测并自动应用，默认 true。 */
  auto?: boolean;
  /** 自动检测间隔，默认 5 分钟。 */
  intervalMs?: number;
  /** 单次热更脚本超时，默认 10 分钟。 */
  applyTimeoutMs?: number;
  /** 测试用：替换实际运行 `scripts/hotupdate/apply.mjs`。 */
  runApply?: (input: { fromHash: string; targetHash: string; runtimeDir: string }) => Promise<void>;
}

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_APPLY_TIMEOUT_MS = 10 * 60 * 1000;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class HotUpdateService implements HotUpdateHandle {
  readonly #runtimeDir: string;
  readonly #checkVersion: () => Promise<GameVersionCheck>;
  readonly #applyArtifacts: (artifacts: RuntimeArtifacts) => Promise<void> | void;
  readonly #repoRoot: string | undefined;
  readonly #logger: Logger | undefined;
  readonly #now: () => number;
  readonly #auto: boolean;
  readonly #intervalMs: number;
  readonly #applyTimeoutMs: number;
  readonly #runApply:
    | ((input: { fromHash: string; targetHash: string; runtimeDir: string }) => Promise<void>)
    | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #busy = false;
  #status: HotUpdateStatus;

  constructor(options: HotUpdateServiceOptions) {
    this.#runtimeDir = options.runtimeDir;
    this.#checkVersion = options.checkVersion;
    this.#applyArtifacts = options.applyArtifacts;
    this.#repoRoot = options.repoRoot ?? findRepoRoot();
    this.#logger = options.logger?.child('hot-update');
    this.#now = options.now ?? (() => Date.now());
    this.#auto = options.auto ?? true;
    this.#intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.#applyTimeoutMs = options.applyTimeoutMs ?? DEFAULT_APPLY_TIMEOUT_MS;
    this.#runApply = options.runApply;
    const current = readCurrentRuntime(this.#runtimeDir);
    const appliedAt = current?.meta.appliedAt === undefined ? undefined : Date.parse(current.meta.appliedAt);
    this.#status = {
      auto: this.#auto,
      phase: this.#auto ? 'idle' : 'disabled',
      currentHash: current?.meta.hash ?? '',
      currentVersion: current?.meta.clientVersion ?? '',
      ...(current === undefined
        ? {}
        : {
            appliedHash: current.meta.hash,
            appliedVersion: current.meta.clientVersion,
            appliedBuild: current.meta.buildVersion,
            ...(Number.isFinite(appliedAt) ? { appliedAt } : {}),
          }),
    };
  }

  status(): HotUpdateStatus {
    return { ...this.#status };
  }

  start(): void {
    if (!this.#auto || this.#timer !== undefined) return;
    this.#timer = setInterval(() => void this.checkNow(), this.#intervalMs);
    this.#timer.unref();
    void this.checkNow();
  }

  stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
  }

  /** 定时检查：有新版本且开启自动热更时自动应用。 */
  async checkNow(): Promise<HotUpdateStatus> {
    if (!this.#auto) return this.status();
    return this.#checkAndMaybeApply();
  }

  /** 管理员手动触发：立即检查，有新版本就应用（即使自动热更关闭）。 */
  async trigger(): Promise<HotUpdateStatus> {
    return this.#checkAndMaybeApply();
  }

  async #checkAndMaybeApply(): Promise<HotUpdateStatus> {
    if (this.#busy) return this.status();
    this.#busy = true;
    this.#patch({ phase: 'checking', error: undefined });
    try {
      const check = await this.#checkVersion();
      const checkedAt = this.#now();
      if (!check.updateAvailable) {
        this.#patch({
          phase: this.#status.appliedHash === undefined ? 'idle' : 'updated',
          currentHash: check.currentHash,
          currentVersion: check.currentVersion,
          latestHash: check.latestHash,
          updateAvailable: false,
          checkedAt,
          message: '当前已是最新版本',
        });
        return this.status();
      }
      this.#patch({
        phase: 'updating',
        currentHash: check.currentHash,
        currentVersion: check.currentVersion,
        latestHash: check.latestHash,
        updateAvailable: true,
        checkedAt,
        message: `正在热更到 ${check.latestHash}`,
      });
      await this.#apply(check);
      return this.status();
    } catch (err) {
      const message = errorText(err);
      this.#logger?.warn(`hot update failed: ${message}`, { event: 'hot-update', data: { error: message } });
      this.#patch({ phase: 'failed', error: message });
      return this.status();
    } finally {
      this.#busy = false;
    }
  }

  async #apply(check: GameVersionCheck): Promise<void> {
    const targetHash = check.latestHash;
    if (targetHash === '' || targetHash === check.currentHash) throw new Error('没有可应用的新版本');
    const versionDir = path.join(this.#runtimeDir, targetHash);
    if (this.#runApply !== undefined) {
      await this.#runApply({ fromHash: check.currentHash, targetHash, runtimeDir: versionDir });
    } else {
      const root = this.#repoRoot;
      if (root === undefined) throw new Error('找不到仓库里的 scripts/hotupdate/apply.mjs，无法执行热更');
      await this.#spawnApply(root, versionDir, check.currentHash, targetHash);
    }
    const artifacts = loadRuntimeArtifacts(versionDir);
    if (artifacts === undefined) throw new Error('热更脚本没有产出完整的运行时文件');
    if (artifacts.meta.hash !== targetHash) {
      throw new Error(`热更产物版本不匹配：期望 ${targetHash}，得到 ${artifacts.meta.hash}`);
    }
    mkdirSync(this.#runtimeDir, { recursive: true });
    const pointer = path.join(this.#runtimeDir, 'current.json');
    const temp = `${pointer}.tmp`;
    writeFileSync(temp, `${JSON.stringify({ hash: artifacts.meta.hash }, null, 1)}\n`);
    renameSync(temp, pointer);
    await this.#applyArtifacts(artifacts);
    this.#patch({
      phase: 'updated',
      currentHash: artifacts.meta.hash,
      currentVersion: artifacts.meta.clientVersion,
      latestHash: artifacts.meta.hash,
      updateAvailable: false,
      appliedHash: artifacts.meta.hash,
      appliedVersion: artifacts.meta.clientVersion,
      appliedBuild: artifacts.meta.buildVersion,
      appliedAt: this.#now(),
      error: undefined,
      message: `已热更到 ${artifacts.meta.clientVersion}（${artifacts.meta.hash}）`,
    });
    this.#logger?.info(
      `hot update applied: ${artifacts.meta.clientVersion} (${artifacts.meta.hash}) build ${artifacts.meta.buildVersion}`,
      {
        event: 'hot-update',
        data: {
          from: check.currentHash,
          to: artifacts.meta.hash,
          clientVersion: artifacts.meta.clientVersion,
          buildVersion: artifacts.meta.buildVersion,
        },
      },
    );
  }

  #spawnApply(root: string, versionDir: string, fromHash: string, toHash: string): Promise<void> {
    const script = path.join(root, 'scripts/hotupdate/apply.mjs');
    return new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [script, '--runtime', versionDir, '--from', fromHash, '--to', toHash], {
        cwd: root,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let tail = '';
      const collect = (chunk: Buffer): void => {
        tail = `${tail}${chunk.toString()}`.slice(-4000);
      };
      child.stdout.on('data', collect);
      child.stderr.on('data', collect);
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('热更脚本执行超时'));
      }, this.#applyTimeoutMs);
      timer.unref();
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve();
          return;
        }
        const lines = tail
          .trim()
          .split('\n')
          .filter((line) => line !== '')
          .slice(-6);
        reject(new Error(`热更脚本失败（exit ${String(code)}）：${lines.join(' | ')}`));
      });
    });
  }

  #patch(patch: Partial<HotUpdateStatus>): void {
    this.#status = { ...this.#status, ...patch };
  }
}
