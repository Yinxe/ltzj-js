# 热更新机制（雷霆战机：集结）

游戏怎么发现新版本、增量包是什么、怎么落地，以及怎样在游戏外把同一套热更应用到本地（解密后的主包和接口目录随之升级）。事实来自 APK 1.30.5 的主包代码和 2026-12-26 对线上 CDN 的实测，推断处单独标注。

## 结论速览

| 项 | 值 |
|---|---|
| CDN 根地址 | `cloverEnv.js` 的 `${cdnBaseUrl}/${channel}/${env}`，本包为 `https://wxmini-cdn.jj5agame.com/clover-app/android-official/prod` |
| 版本文件 | `top-version.json` → `{ version: {hash, timestamp}, forceHotUpdate: {…}, forceUpgrade: {…}, packageUrl }` |
| 增量包描述 | `diff-ver/<旧hash>-<新hash>.json` → `{ zipMd5, zipSize }` |
| 增量包 | `diff-pkg/<旧hash>-<新hash>.diff`：**LZ4 frame 里套一个 tar**，整包 MD5 必须等于 `zipMd5` |
| 包的内容 | 两个版本 `manifest.json` 之间 MD5 有变化或新增的**全部文件**，不是二进制差分 |
| 当前线上 | `0af104ac`（2026-12-25 01:13 UTC），`buildVersion 13301` / `clientVersion 1.33.1` |
| 这个 APK | `69b3e070`（2026-11-03），`buildVersion 13005` / `clientVersion 1.30.5`，`forceUpgrade` 正是它 → 不用换包，热更即可 |
| 版本门槛 | 请求头 `head.cmdVersion` 就是 `Common.buildVersion`；服务器嫌低时回 `state 29 ClientVersionTooLow` |

## 启动时发生了什么（`assets/main.js`）

原生引擎启动后执行 APK 里的 `main.js`：

1. `GAME_VERSION = "69b3e070"` 写进 `<可写目录>/innerVer`。下次启动如果 `innerVer` 与它不同，说明 APK 升级了：删掉两个热更目录 `hot-assets-a/`、`hot-assets-b/`，重写 `innerVer`。
2. 否则看 `hot-assets-a/realMain.js`、`hot-assets-b/realMain.js` 哪个存在，把那个目录插到搜索路径最前面。
3. `require(realMainJsPath)`：有热更目录就加载热更目录里的 `realMain.js`，否则加载 APK 自带的。`realMain.js` 再按名字加载 `src/system.bundle.*.js`、`src/import-map.*.json`、`application.*.js`——找不到的就沿搜索路径回落到 APK。

增量包里的 `main.js` 只把 `GAME_VERSION` 改成了 `"0af104ac"`，`realMain.js` 只把 `application.3a3d3.js` 改成了 `application.466cb.js`，`application.js` 只把 `settingsPath` 改成了 `src/settings.b7755.json`。

## 游戏内流程（`HotUpdateMgr.ts`）

`UILogin.checkHotUpdate` 在评审状态或非 App 平台直接跳过；否则跑一条任务流水线，任一任务失败就弹「更新失败，请重启游戏后重试」。

| # | 任务 | 做什么 |
|---|---|---|
| 1 | 获取最新版本信息 | `GET top-version.json?t=<ms>`（`isOpt` 时是 `top-version-opt.json`） |
| 2 | 加载本地版本信息 | 读当前生效的 `manifest.json`（`{ files: {路径: md5}, gitHash, gitTimestamp }`） |
| 3 | 对比版本差异 | hash 相同 → 不更新；本地 `gitTimestamp` 更大 → 不更新；`forceUpgrade.hash` 非空且本地时间早于它 → 弹「旧版本不能进入游戏」，跳 `packageUrl` 装 APK；否则继续 |
| 4 | 获取增量包信息 | `GET diff-ver/<旧>-<新>.json` |
| 5 | 等待用户确认 | 非 WiFi 时弹框，显示 `zipSize`；`forceHotUpdate.hash` 非空且本地早于它时是强制更新，拒绝就 `game.end()`。WiFi 下不询问直接下 |
| 6 | 准备更新 | 当前 `manifest.json` 在 `hot-assets-a` 里就把新版本写到 B，否则写到 A（首次热更没有热更目录，落到 A）；先删掉目标目录再新建 |
| 7 | 下载更新包 | 下到 `<可写目录>/<旧>-<新>.diff` |
| 8–9 | 读取并校验 | JS 路径才算 MD5，不等于 `zipMd5` 就报「更新包校验失败」 |
| 10 | 解压 | 有 `NativeDecompress`（`libcocos.so` 注册的原生解压，Android 上都有）走原生；否则用 `lz4.js` 解 LZ4，再用 `TarExtractor` 解 tar，逐个写文件 |
| 11 | 复制必要文件 | 新 `manifest.json` 里列出、旧目录里有、新目录里还没有的文件，从旧目录拷过来（首次热更没有旧目录，跳过） |
| 12 | 准备新版本 | 把旧目录的 `realMain.js` 改名为 `realMain.js.unused`，下次启动就不会再选中旧目录 |
| 13 | 清理文件 | 删掉 `.diff` |
| 14 | 更新完成 | 弹「更新完成，请重启游戏」，重启后 `main.js` 选中新目录 |

所以热更目录里的文件是「增量包里的 + 从上一版热更目录拷来的」，APK 自带的资源不需要复制，运行时靠搜索路径回落。

## 增量包格式

- **LZ4 frame**：魔数 `04 22 4D 18`；FLG `0x64` = 版本 01、块之间独立、带 xxh32 内容校验、没有块校验/字典/内容长度；BD `0x70` = 每块最大 4 MB。这次是 171 个块。
- **内容是 tar**（ustar 头，512 字节块），第一个条目是 `manifest.json`，其后是文件本身，目录结构与 APK 的 `assets/` 根一致（`assets/<bundle>/…`、`main.js`、`realMain.js`、`application.*.js`）。
- **校验**：游戏只校验整包 MD5（`diff-ver` 里的 `zipMd5`，也是 CDN 对象的 ETag）。LZ4 自带的内容校验和由解压库顺带检查。
- **文件名是内容寻址的**：`index.<md5 前 5 位>.jsc`、`application.466cb.js`。一个文件改了就是一个新名字的文件加一个旧名字作废，所以 manifest 对比里「新增 + 移除」成对出现。
- **增量 = 变化文件的并集**：这次 6720 个条目 = 新 manifest 里 6717 个新增 + 2 个变更 + `manifest.json` 本身，没有一个未变化的文件被重发，解出来的 6719 个文件 MD5 全部与新 manifest 吻合。

## 这次热更（69b3e070 → 0af104ac）改了什么

| 项 | 数值 |
|---|---|
| 包大小 | 372,423,835 字节（355.2 MB），解压后 683.0 MB |
| 文件 | 6720 个：json 3039、bin 1313、astc 1088、png 904、jpg 186、**jsc 169**、atlas 11、mp3 7、js 3 |
| manifest | 39,653 → 42,745 个文件：2 变更、6717 新增、3625 移除、36026 不变 |
| 按逻辑路径（去掉文件名里的 hash） | 1196 变更、5401 新增、2309 移除；变更的 999 个在 `assets/resources/`（配置表和公共资源） |
| 脚本 | bundle 脚本 155 → 202 个：122 个内容变了（文件名跟着换 hash）、33 个没变、47 个新 bundle，没有下线；`main.js`、`realMain.js`、`application.js` 各改一行 |
| 配置 | `config/auto` 在包里，配置表 447 → 455 张；`cfg_zone_data` 只有两台开发机的内网 IP 变了 |
| wasm | `ns` 的 wasm **不在包里**，没变；`packages/ns/ns.wasm` 继续可用 |
| `.jsc` 加密 | 169 个全部用 1.30.5 的 XXTEA key 解开（key 在 `libcocos.so` 里，原生库不随热更改） |
| 协议 | 上行命令 482 → 500，新增 18 条、删除 0 条、8 条既有命令字段有变、错误码 35 → 68 个，详见 [api-catalog.md](api-catalog.md) |

## 和「客户端版本过低」的关系

`head.cmdVersion` 取的是 `Common.buildVersion`，这是 JS 里的常量：APK 里的脚本是 13005，热更到 `0af104ac` 后是 13301。服务器认为版本过低时回 `state 29`，客户端 `MaintainMgr.handleNetError` 把它映射成「客户端版本过低，请升级版本后体验游戏~」，断线并倒计时重启，重启后重新走热更检查。

所以线上的接口报版本过低，不是 APK 需要重装，而是本地脚本落后了。对这个仓库来说，热更只需要重建接口目录：`packages/protocol/data/api.json`（连同 `command-names.ts` 和 `docs/api-catalog.md`）里的 `buildVersion`、命令表、字段和配置表都从新主包重新生成，`pnpm build` 之后命令行发请求时自动带上 13301。

实测补充：不需要登录的请求（`UpCmdXsdkConfig`、`UpCmdMaintainInfo`、无会话的 `UpCmdIndex`）服务器**不**做版本校验，13005 和 13301 的响应一样（前两者成功，后者「会话参数错误」）。错误 29 只在带会话的请求上出现，我没有账号，没有亲手复现。

## 工具

`scripts/hotupdate/`，只读 CDN，不碰游戏服务器。纯 Node（≥ 22.18）与仓库已有脚本，无第三方依赖（LZ4 frame 解码和 xxh32 在 `lz4.mjs` 里自己实现，本机没有 lz4 库）。包里若带着新的 ns wasm，会被写进 `packages/ns/ns.wasm`（`@ltzj/ns` 包内自带的那一份，跟踪在 git 里），并打印新旧 sha256。

```bash
node scripts/hotupdate/apply.mjs --check    # 只看本地/线上版本和包大小，不下载
node scripts/hotupdate/apply.mjs            # 下载 → 校验 → 解包 → 校验每个文件 → 解密 jsc → 重建接口目录
node scripts/hotupdate/apply.mjs --only '\.(jsc|js)$|^manifest\.json$'   # 只落盘脚本（整包仍要解压一遍）
node scripts/hotupdate/apply.mjs --manifest apk-extract/assets/manifest.json   # 强制从 APK 版本出发
node scripts/hotupdate/apply.mjs --from <hash> --to <hash> --base <url>       # 指定任意一对
node scripts/hotupdate/apply.mjs --runtime DIR                              # 只产出运行时目录，不改仓库里的生成文件
```

`--runtime DIR` 用于 Web 控制台的自动热更：目录里只写 `catalog.json`、`game-tables.json`、可选的 `ns.wasm`、`meta.json`（最后写入作为提交标记），不修改 `packages/` 下的已跟踪文件。控制台启动时读取 `<数据目录>/hot-update/current.json` 指向的运行时版本；检测到线上新版本后自动运行该命令并热切换（无需重新构建），旧版本在线会话会下线，重新上线即可发送新 `buildVersion`。

全新 clone 没有 `apk-extract/` 和 `hot-update/` 时，`apply.mjs` 会用 `packages/protocol/data/api.json` 里的 `source.bundle` hash 作为本地起点、用其中记录的 `cloverEnv` 拼 CDN 地址；`scripts/config/base-resources/` 保存了当前版本压缩后的最小配置基线（`config/auto`、`config/stage_infos`、`config/cfg_reward_activity`、`config/cfg_util_remote`），热更新包只带变化文件时由它补齐未变化的表，所以不需要 APK 解包目录也能执行热更。

默认的本地版本取 `hot-update/current.json`（上次应用到的 hash），没有就取 APK 的 `manifest.json`，所以线上再发版时重跑同一条命令就会接着往上更。

产物都在 `hot-update/`（已加入 `.gitignore`）：

| 路径 | 内容 |
|---|---|
| `top-version.json`、`diff-ver/` | 拉到的版本信息 |
| `diff-pkg/<旧>-<新>.diff` | 增量包，已存在且 MD5 相符时复用 |
| `<新hash>/` | 解包结果，等价于游戏写进 `hot-assets-x/` 的内容 |
| `<新hash>.decrypted/` | `scripts/decrypt/jsc_all.mjs` 解出的 `.js`，主包在 `assets/main/index.*.js` |
| `current.json` | 当前应用的 hash、主包路径、`buildVersion`、`clientVersion` |

`scripts/net/catalog.mjs` 不带参数时会顺着 `current.json` 用热更后的主包和 `config/auto`；要 APK 版本的目录就显式传 `--bundle`/`--auto`。产物是 `packages/protocol/data/api.json`、`packages/protocol/src/generated/command-names.ts` 和 `docs/api-catalog.md`，改完要 `pnpm build`。

## 版本再升级后的 checklist

| 步骤 | 做什么 | 判定 |
|---|---|---|
| 0 | `node scripts/hotupdate/apply.mjs --check` | 显示 `up to date` 就结束 |
| 1 | 若提示 `forceUpgrade`：APK 版本早于它 | 游戏会要求装新 APK，热更不可用，需要重新解包新 APK |
| 2 | `node scripts/hotupdate/apply.mjs` | `extracted files match the manifest` 且没有 `MISMATCH`；`done: ok=N failed=0` |
| 3 | 看 `wasm … is in the package` / `replaced` | 说明 `ns` 换了，脚本已把它写进 `packages/ns/ns.wasm`（跟踪文件，记得提交）；`pnpm test` 里 ns 的测试全部 ok |
| 4 | `pnpm build && pnpm test`，再发一条 `UpCmdXsdkConfig` | 全部 ok，响应可解密 |
| 5 | `diff-ver/<旧>-<新>.json` 返回 404 | CDN 只有它构建过的 起→止 对；用 `--manifest apk-extract/assets/manifest.json` 从 APK 版本出发再试 |

## 踩过的坑

- **LZ4 帧头校验是 `xxh32(描述符) >> 8 & 0xFF`**：只移位不掩码会把它和 3 个字节比，必然失败。
- **帧结束后状态机要能退出**：结束标记后面还有 4 字节内容校验和，消费完才算完。
- **`Buffer.copy` 重叠拷贝**：Node 里是 memmove 语义，LZ4 的 `offset < matchLength` 仍要按字节循环。
- **本机没有 lz4**：没有命令、Python 模块和 `liblz4.so`，只能自己实现 frame 解码。
- **未验证的部分**：原生解压（`NativeDecompress`）的内部实现没有逆向，只确认了它在 `libcocos.so` 里；增量包里的 `main.js` 推断不会被启动执行（搜索路径是 `main.js` 运行时才加的），没有在真机上确认。
