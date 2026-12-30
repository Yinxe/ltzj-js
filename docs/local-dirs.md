# 本地目录与忽略项

仓库不锁定 pnpm 版本（根 `package.json` 没有 `packageManager` / `devEngines`），用任意可用的 pnpm 即可；`pnpm-lock.yaml` 只锁定依赖版本。下列目录与运行数据不提交到仓库，clone 后按需在本地生成或直接忽略：

| 路径 | 用途 | 如何生成 / 说明 |
|---|---|---|
| `apks/` | 原始 APK（约 1.2GB） | 自行放入 `apks/雷霆战机：集结_1.30.5.apk` 等；仅完整研究流程需要，运行控制台不需要 |
| `apk-extract/` | `unzip` 解包的 APK 目录（约 2.5GB） | `unzip -q "apks/…apk" -d apk-extract/`；热更已不需要它（由 `scripts/config/base-resources/` 和已跟踪目录的回退逻辑替代），只有 `decrypt.md` 的完整研究流程（重新解包新 APK、jadx 等）需要 |
| `apk-jadx/` | jadx 反编译的 Java 源码（约 62MB） | 研究 dex 时用 jadx 生成，见 [decrypt.md](decrypt.md) |
| `apk-decrypt/` | `jsc_all.mjs` 解密出的脚本（约 14MB） | `node scripts/decrypt/jsc_all.mjs apk-extract --out apk-decrypt`；只跟踪了核心主包 `assets/assets/main/index.*.js`，其余忽略；运行与热更不需要 |
| `hot-update/` | `apply.mjs` 的下载、解包、解密缓存（当前约 1.2GB，含大 diff 包） | `node scripts/hotupdate/apply.mjs` 自动生成；Web 自动热更也会写 `<数据目录>/hot-update`，可随时删除重建 |
| `apps/web/data/` | Web 控制台 SQLite（账号、游戏账号、设备 id、SDK token、日志）及运行时热更产物 | `pnpm web` 启动时自动生成；**含真实账号与会话凭据，不要提交或分享** |
| `analysis/` | 分析临时脚本、数据库副本与日志（可能含 cookie / 凭据副本） | 研究时按需生成，**不要提交或分享** |
| `node_modules/`、`dist/`、`*.log`、`*.tsbuildinfo` | 依赖、构建产物、日志 | `pnpm install` / `pnpm build` 生成 |

需要随仓库跟踪的生成物只有 `packages/protocol/data/api.json`、`packages/features/src/generated/game-tables.ts`、`packages/ns/ns.wasm` 和 `scripts/config/base-resources/`，它们让全新 clone 无需 APK 或热更缓存即可启动并接收后续线上热更。`.ltzj-session.json` / `.ltzj-device-id` 已不再读写，仍留在 `.gitignore` 里避免旧文件被误提交。
