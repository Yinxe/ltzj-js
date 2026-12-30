# ltzj-js

雷霆战机：集结 的协议工具集，一个 pnpm monorepo。从 APK 里解出游戏脚本、摸清热更新机制，再把网络协议分层封装成库，并用一个单体 Web 控制台接入游戏（扫码登录、账号管理、公告、兑换码）。

## 风险提示与免责声明

本项目是个人对《雷霆战机：集结》客户端协议的研究与复刻，**与游戏官方没有任何关系**，仅供学习、协议分析和自用研究，请勿用于商业用途或破坏游戏公平性的行为。

在决定使用前请务必了解以下隐患：

- **符合游戏规范与否不确定。** 扫码登录、完整登录管线、主界面 `UpCmdMultiRequest`、领取奖励（`UpCmdGainReward` / `UpCmdGainActionAward` / 每日免费 / 战队 / 逐星补给等）、自动领取签到和 CDKEY 批量兑换，都是把真实客户端的请求在浏览器/服务端重新发送。游戏用户协议通常禁止第三方工具、自动化操作或非官方客户端，这些行为是否被官方视为违规**没有官方说明，也没有定论**。
- **封号风险自负。** 即使控制台只在客户端也会发的前提下发请求、不伪造战斗结算、不乱发未解锁请求，自动化领取的频率、登录设备指纹（`Dalvik` 签名、TLS 指纹是推断的，没有真机抓包对比）、同一 IP 多账号等仍可能与正常玩家不同；官方也有权按自己的规则处理异常账号。是否封号、封多久、是否追回奖励都无法保证。
- **缺少真实线上测试数据。** 除 2026-12-26 一次真实扫码登录/上线外，完整请求序列、主界面批次、各类领取、战队、逐星长阶、签到等基本只有桩测试和静态分析结果，没有在线上逐一长期验证；配置表、活动状态和服务器校验也可能随热更新变化。
- **第三方数据源可用性。** 兑换码目录来自 RunJS 上的公开手工项目，不是官方数据源，可能过期、缺失或随时失效；兑换本身仍受游戏服务端规则约束。
- **建议只使用小号测试。** 请不要在主力账号或高价值账号上使用本项目，先用不重要的**小号**验证登录、领取、战队、逐星等行为是否正常，并自行评估风险后再决定是否继续。
- **数据与凭据安全。** 控制台会在本地 SQLite 保存游戏会话、SDK token 和 `device_id`，请自行保管 `apps/web/data/` 与日志文件，不要提交或分享给他人；仓库根目录的 `.ltzj-session.json` / `.ltzj-device-id` 是旧的本地会话文件，已被忽略。

**使用本项目即表示你理解并自行承担上述风险；作者不对账号封禁、奖励异常、数据丢失或任何其他后果负责。**

## 文档导航

| 文档 | 内容 |
|---|---|
| [docs/web.md](docs/web.md) | Web 控制台：游戏接入、扫码登录、账号/奖励/商店/战队/扫荡/CDKEY、公告、版本监测与运行时热更、事件流、环境变量 |
| [docs/layers.md](docs/layers.md) | 分层架构、依赖方向、各包职责、使用示例与日志 |
| [docs/api.md](docs/api.md) | 网络协议、命令格式、扫码登录、指纹传输与版本升级流程 |
| [docs/decrypt.md](docs/decrypt.md) | APK 解包、jsc 解密、主包搜索工具 |
| [docs/hotupdate.md](docs/hotupdate.md) | 游戏热更新机制、差异包、本地 apply 与运行时热更 |
| [docs/claims.md](docs/claims.md) | 奖励领取规则、客户端判定依据与配置表提取 |
| [docs/local-dirs.md](docs/local-dirs.md) | 被 `.gitignore` 忽略的本地目录说明与生成方式 |
| [docs/boundaries.md](docs/boundaries.md) | 已知边界与未验证项 |
| [docs/api-catalog.md](docs/api-catalog.md) | 自动生成的接口目录表格 |

## 项目结构

```
packages/
  ns/         @ltzj/ns         ns wasm 加载器，包内自带 ns.wasm
  protocol/   @ltzj/protocol   纯协议层：目录、请求构造、加解密、序号、串行传输、会话、服务器时钟、错误码
  features/   @ltzj/features   功能层：登录链路、退出、心跳、公告，以及日志
  wechat-qr/  @ltzj/wechat-qr  扫码登录：微信二维码 → UG SDK 的 loginResult
  cdkey/      @ltzj/cdkey      最新兑换码：RunJS 上的公开数据源 → 取回、解析、按有效期筛选
apps/
  web/        @ltzj/web        Web 控制台：Hono API + React，一个进程（详见 docs/web.md）
scripts/                       研究工具（Node .mjs，不是库）
  decrypt/                     解密 .jsc、在主包里搜代码
  net/catalog.mjs              从主包生成接口目录
  config/                      解码游戏二进制配置表，提取领取判定与每日免费用到的表（base-resources/ 是最小配置基线）
  hotupdate/                   应用线上热更（下载、校验、解包、解密）
docs/                          文档，见上方「文档导航」
```

## 快速开始

需要 Node.js ≥ 22.18（实测 v24.21.0）和 pnpm；运行时自动热更也只用 Node（不需要 `python3`、不需要预先解包 APK 或 `hot-update/` 目录）。

```bash
pnpm install                 # 装所有包的依赖：库的运行时第三方依赖只有 wechat-qr 的 3 个纯 JS 库，web 另有 hono / @hono/node-server / zod / nodemailer
pnpm build                   # 构建所有包（含 apps/web 的前后端）
pnpm test                    # 所有包的测试，不依赖网络和 wasm
pnpm typecheck
pnpm lint                    # Biome：格式化检查 + lint（生成文件、抓取产物与文档不在范围内）
pnpm format                  # Biome：按仓库配置格式化代码

pnpm web                     # http://127.0.0.1:3000：Web 控制台（API + 页面）
```

研究/热更工具：

```bash
node scripts/hotupdate/apply.mjs --check   # 本地版本对比线上
node scripts/hotupdate/apply.mjs           # 应用热更并重建接口目录/配置表
node scripts/net/catalog.mjs               # 只重建协议目录
node scripts/decrypt/jsc_all.mjs apk-extract --out apk-decrypt   # 解密 APK 中的 .jsc
```

更详细的工具说明见 [docs/decrypt.md](docs/decrypt.md)、[docs/hotupdate.md](docs/hotupdate.md)、[docs/api.md](docs/api.md)。

## 约定

- 研究/工具脚本一律是 Node `.mjs`（不再依赖 Python）；不要在 `apk-extract/`、`apk-decrypt/`、`hot-update/` 里执行解释器：那些目录装的是解包出来的不可信数据，路径当参数传。
- 测试直接跑 `.ts` 源码（靠 Node 的类型擦除，所以源码里不用 `enum`、参数属性这类不可擦除的语法）；包与包之间经 `exports` → `dist/` 互相引用，先 `pnpm build` 再 `pnpm test`。
- 格式化和基础 lint 用 Biome（`biome.json`），类型检查仍由 `pnpm typecheck`（`tsc`）负责；`packages/*/src/generated/`、`packages/protocol/data/`、解包与热更产物不在检查范围内。编辑器里的 TS 工程：`apps/web/tsconfig.json` 是引用 `tsconfig.app.json` 与 `tsconfig.server.json` 的 solution 配置，`scripts/` 用 `scripts/jsconfig.json`，根目录已装 `@types/node` 和 `typescript`。

## 本地目录

仓库不锁定 pnpm 版本，使用任意可用的 pnpm 即可；`pnpm-lock.yaml` 只锁定依赖版本。被 `.gitignore` 忽略的本地目录（`apks/`、`apk-extract/`、`apk-jadx/`、`apk-decrypt/`、`hot-update/` 等）不提交，用途与生成方式见 [docs/local-dirs.md](docs/local-dirs.md)。其中 `apps/web/data/` 与 `analysis/` 可能包含真实账号、会话或凭据副本，**不要提交或分享**。

## 已知边界

完整列表见 [docs/boundaries.md](docs/boundaries.md)。核心提醒：除 2026-12-26 一次真实扫码登录/上线外，完整请求序列、主界面批次与各类领取等主要靠桩测试和静态分析，尚未长期线上验证；请求指纹与部分节奏也未与真机抓包逐一对比；不伪造原生反作弊数据（`data1`、`head.data2`）或战斗结算。
