# ltzj-js

雷霆战机：集结 的协议工具集，一个 pnpm monorepo。从 APK 里解出游戏脚本、摸清热更新机制，再把网络协议分层封装成库，并用命令行收发请求。

## 结构

```
packages/
  ns/         @ltzj/ns         ns wasm 的加载器，包内自带 ns.wasm
  protocol/   @ltzj/protocol   纯协议层：目录、请求构造、加解密、序号、串行传输、会话、服务器时钟、错误码
  features/   @ltzj/features   功能层：登录链路、退出、心跳、公告，以及日志
  wechat-qr/  @ltzj/wechat-qr  扫码登录：微信二维码 → UG SDK 的 loginResult
  cdkey/      @ltzj/cdkey      最新兑换码：RunJS 上的公开数据源 → 取回、解析、按有效期筛选
apps/
  cli/        @ltzj/cli        命令行 ltzj
  web/        @ltzj/web        Web 控制台骨架：Hono API + React，一个进程（见「Web 服务」）
scripts/                       研究工具（不是库）
  decrypt/                     解密 .jsc、在主包里搜代码
  net/catalog.py               从主包生成接口目录
  hotupdate/                   应用线上热更（下载、校验、解包、解密）
docs/                          笔记：decrypt.md、api.md、hotupdate.md，以及生成的 api-catalog.md
```

依赖方向：`@ltzj/cli → @ltzj/features → @ltzj/protocol`，功能层直接调用 `@ltzj/ns`。协议层不依赖 ns 包，只要求传入结构相同的对象，所以能用桩测试。扫码登录 `@ltzj/wechat-qr` 实现功能层的 `CredentialProvider`，依赖三个纯 JS 的公开库（`jpeg-js`、`jsqr`、`qrcode`）；其余包运行时零依赖。`@ltzj/cdkey` 与游戏协议无关，也不依赖本仓库的其他包，可以单独拿去用。`apps/web` 的运行时依赖只有后端五个（hono、@hono/node-server、zod、@ltzj/protocol、nodemailer），前端与构建工具的依赖全在 devDependencies 里（打包后只是静态文件；概览页的 `@ltzj/cdkey` 也由前端打包进去），见「Web 服务」。

## 快速开始

需要 Node.js ≥ 22.18（实测 v24.21.0）和 pnpm。

```bash
pnpm install                 # 装所有包的依赖：库的运行时第三方依赖只有 wechat-qr 的 3 个纯 JS 库，web 另有 hono / @hono/node-server / zod / nodemailer
pnpm build                   # 构建所有包（含 apps/web 的前后端）
pnpm test                    # 169 个测试，不依赖网络和 wasm
pnpm typecheck

pnpm cli selftest                                 # 离线：ns 自检、请求布局、加密
pnpm cli send UpCmdXsdkConfig --verbose            # 线上：不需要账号的请求，stderr 上看 [上行]/[下行]
pnpm cli fingerprint                               # 离线：每条请求会发什么头、什么 TLS 参数
pnpm cli notices --text                            # 线上：CDN 上的游戏公告
pnpm cli qr-login                                  # 线上：终端里打印微信二维码，扫码确认后登录
pnpm cli cdkey --text                              # 线上：还能用的兑换码；--new 只看最新的，--all 连过期的
```

`pnpm exec ltzj …` 与 `pnpm cli …` 等价。

## Web 服务

`apps/web`（`@ltzj/web`）是一个单体 Web 骨架：后端 Hono 提供 `/api/*`，前端 React（Vite + Tailwind 4 + shadcn/ui）打包成静态文件，由同一个 Node 进程托管。业务页面还没做，骨架里留了两个示例当模板：区服表（TanStack Query + 表格）和事件流（SSE + 表单提交），接口目前有 health、zones（区服表，来自包内目录，不发任何游戏请求）、echo、events（SSE）。事件流里只有 `/api/*` 的请求（`/api/events` 自己除外），页面与静态资源不进事件流，但每个请求都会在 stderr 记一行。

**兑换码。** 概览页（`/`）有一张「兑换码」卡片：浏览器直接用 `@ltzj/cdkey` 的 `fetchCdkeys()` 请求 RunJS 公开列表（接口允许跨域，不经过本服务的 API）。本机 `localStorage['ltzj-cdkeys']` 按 `code` 去重保存所有见过的码（含已过期/下架的历史码，`version: 1`）；每次刷新把新列表合并进去，`firstSeenAt` 与 `usedAt` 保留不变。复制一次就记 `usedAt`（显示「已使用」，可再次复制）；卡片里用「可用」「历史」两个页签（shadcn Tabs）：「可用」是最新列表里的限时未过期码，源数据标新的（`n`）置顶，其余按到期时间从晚到早排（快到期的在下面），距到期 24 小时内的带「即将过期」徽章；「历史」是永久码、已过期和已下架的码（新的同样置顶）。「新」徽章来自源数据的 `n` 标记（`cdkey.isNew`）；某个码在本机第一次出现的时间记在 `firstSeenAt`（按 `code` 去重，同一个码只有一条）。来源是第三方手工维护的列表，不保证可用。

**账号与权限。** 有注册、登录、退出和两种角色（`admin` / `user`），账号存在 SQLite 里（Node 自带的 `node:sqlite`，默认 `apps/web/data/web.sqlite3`，不进 git）。规则：

- 注册只接受 `@qq.com`，两步：`POST /api/auth/request-code` 发 6 位验证码（10 分钟有效，同邮箱 60 秒内不能重发，最多试错 5 次），`POST /api/auth/register` 带邮箱、验证码、密码（≥ 8 位）、可选昵称。密码用 `crypto.scrypt` 加盐存哈希，会话 token 也只存 sha256。
- 登录会话**不过期**：服务端只有退出登录（`POST /api/auth/logout`）才删会话；浏览器 Cookie `ltzj_session` 是 HttpOnly、SameSite=Lax、保留 1 年。`GET /api/auth/me` 认 Cookie 返回当前用户，否则 401。
- 管理员：配置了 `LTZJ_WEB_ADMIN_EMAIL` 时只有那个邮箱注册为 `admin`；没配时**第一个注册的用户**自动是 `admin`，之后都是 `user`。示例权限接口 `GET /api/admin/users`（顶栏出现「用户」页）只有 `admin` 能看：匿名 401、普通用户 403。
- 验证码默认**控制台兜底**（开发用）：没配 SMTP 时验证码打到服务端 stderr，接口应答里也带 `devCode`，注册页会直接显示。配了 `LTZJ_WEB_SMTP_*` 就用 nodemailer 走真邮件，`devCode` 不再出现。

```bash
pnpm build                     # 构建之后就是一个进程
pnpm web                       # http://127.0.0.1:3000：API + 页面
pnpm --filter @ltzj/web dev    # 开发：API 在 127.0.0.1:3000，vite 在 127.0.0.1:5173，/api 走代理

# 单独拿走：只装运行时依赖 + dist，拷到哪里都能 node 起来
pnpm deploy --filter @ltzj/web --prod /tmp/ltzj-web
node /tmp/ltzj-web/dist/server/main.js
```

| 环境 | 值 |
|---|---|
| `LTZJ_WEB_PORT` / `LTZJ_WEB_HOST` | 端口与监听地址，默认 3000 / 127.0.0.1（非回环地址启动会提示） |
| `LTZJ_WEB_STATIC` | 前端产物目录，默认 `dist/client`；目录不存在时只提供 API |
| `LTZJ_WEB_API` | 开发时 vite 的 `/api` 代理目标 |
| `LTZJ_WEB_DB` | SQLite 文件路径，默认 `data/web.sqlite3`（相对 `apps/web`，部署目录下也在包内） |
| `LTZJ_WEB_ADMIN_EMAIL` | 设为管理员角色的邮箱（小写）；不设则首个注册用户是管理员 |
| `LTZJ_WEB_SMTP_HOST` / `_PORT` / `_USER` / `_PASS` / `_FROM` | 注册验证码的 SMTP（`HOST` 不设就不发信、改走控制台兜底；QQ 邮箱用 `smtp.qq.com` + 授权码，`FROM` 默认同 `USER`） |

加一个接口：`apps/web/server/routes/` 写路由，在 `server/index.ts` 装配，请求与响应的类型进 `apps/web/shared/schemas.ts`（前后端共用，前端只 `import type`）。加一个页面：`apps/web/src/pages/` 写组件，注册到 `src/App.tsx`，导航在 `src/components/layout/AppShell.tsx`。测试和 CLI 一样是 `node --test`（`createApp()` 不占端口，`app.request()` 直接应答）。

## 分层

| 层 | 做什么 | 不做什么 |
|---|---|---|
| `@ltzj/ns` | 加载 wasm，暴露 `d / e / ge / gs / ga / fp / n`，接口同游戏里的 `ns.ts`；`loadNs()` 无参可用 | — |
| `@ltzj/protocol` | 把一条请求构造对、加密、发出去、解密回来；两条连接各自的 `cmdSequence` 规则；串行队列；`uid/sid` 会话；服务器时间偏移；错误码名称；`request / response / error` 事件；默认就是 Android 的 HTTP/TLS 指纹传输 | 不知道任何命令的含义：哪条命令是握手、心跳由谁发，都在功能层；不假装 Node 能改 ClientHello 的扩展顺序（见 docs/api.md） |
| `@ltzj/features` | 登录链路（`appLogin → login → lateLogin → index → 心跳`）、登录后完整请求序列与节奏（`ClientPipeline` / `Pacing`，需要显式打开）、退出、心跳、公告；wasm 反作弊通道的封装（`telemetry`，库不自己调）；日志 | 不模拟原生反作弊，不伪造 `data1` / `data2`；不预置 22 个类的签名（那些类不在本仓库） |
| `@ltzj/wechat-qr` | 扫码登录：向 UG 取 ticket、向微信取二维码并轮询、拿微信的 code 换 `loginResult`；终端里打印二维码，Web 端直接用原始图片 | 不在终端以外的界面里做交互 |
| `@ltzj/cdkey` | 最新兑换码：`GET runjs.work/transformer/project?id=e73c35`，解出每一行兑换码、奖励、有效期和「最新」标记；`activeCdkeys` 等筛选函数 | 不兑换（那是 `UpCmdCdKey`，属于协议层）；不保证数据源可用 |
| `@ltzj/cli` | 命令行，见 [docs/api.md](docs/api.md) | — |

```ts
import { consoleSink, createLogger, Features } from '@ltzj/features';
import { loadNs } from '@ltzj/ns';
import { ProtocolClient } from '@ltzj/protocol';

const log = createLogger({ sinks: [{ sink: consoleSink(), level: 'info' }] });
const ns = await loadNs();                      // 包内自带的 ns.wasm
const protocol = new ProtocolClient({ ns, zone: 3 });
const game = new Features({ protocol, ns, log });

await game.auth.maintainInfo();                 // 登录连接，cmdSequence 0
const { openId } = await game.auth.appLogin(loginResult);   // loginResult 来自 UG SDK
const session = await game.login({ openId });   // UpCmdLogin → uid/sid，随后自动起心跳
const index = await game.player.index();
const notices = await game.fetchNotices();      // CDN 公告，不需要登录
game.logout();
```

兑换码与协议无关，单独一个包，拿去别的项目里也能用：

```ts
import { activeCdkeys, fetchCdkeys } from '@ltzj/cdkey';

const list = await fetchCdkeys();               // 第三方在 RunJS 上维护的公开列表
for (const code of activeCdkeys(list.codes)) {
  console.log(code.code, code.rewards, code.expiry);
}
```

## 日志

功能层自带一个零依赖的 logger，pino、winston 之类通过 `Sink` 接入即可。

| 级别 | 记录什么 |
|---|---|
| `error` | 请求失败（带错误码名）、心跳超时、传输错误 |
| `warn` | 服务器开启 `D007` 采集、心跳被拒或漏响应、登录达到上限 |
| `info` | 登录各步骤、心跳启停、公告条数 |
| `debug` | 每条请求与响应：`[上行] UpCmdLogin(3) front seq 0 …`、`[下行] DownCmdLogin(1003) ok 18 ms`，附脱敏后的明文 |
| `trace` | 在 `debug` 之上加密文头 |

- 脱敏：`sid`、`openId`、`token`、`secret`、`key`、`wxOpenID`、`password` 在进任何 sink 之前打码（保留首尾各 2 个字符），键名可配置。
- sink：`consoleSink`（文本或 JSON 行，默认 stderr）、`fileSink`（JSON 行，超限滚动到 `.1`）、`memorySink`（环形缓冲）。每个 sink 可以有自己的级别；某个 sink 抛错只提示一次，不影响主流程。
- 命令行：`--log-level trace…silent`、`--verbose`、`--log FILE`、`--no-redact`、`--quiet`。

## 研究工具

```bash
unzip -q "apks/雷霆战机：集结_1.30.5.apk" -d apk-extract/
python3 -I scripts/decrypt/jsc_all.py apk-extract --out apk-decrypt     # 解密 .jsc，产出 apk-decrypt/wasm/ns.wasm
node scripts/hotupdate/apply.mjs --check                                 # 本地版本对比线上
node scripts/hotupdate/apply.mjs                                         # 应用热更并重建接口目录
python3 -I scripts/net/catalog.py                                         # 只重建目录：packages/protocol/data/api.json 等
```

细节分别在 [docs/decrypt.md](docs/decrypt.md)、[docs/hotupdate.md](docs/hotupdate.md)、[docs/api.md](docs/api.md)。

## 约定

- Python 脚本一律用 `python3 -I` 运行，不要在 `apk-extract/`、`apk-decrypt/`、`hot-update/` 里执行解释器：那些目录装的是解包出来的不可信数据，路径当参数传。
- 测试直接跑 `.ts` 源码（靠 Node 的类型擦除，所以源码里不用 `enum`、参数属性这类不可擦除的语法）；包与包之间经 `exports` → `dist/` 互相引用，先 `pnpm build` 再 `pnpm test`。
- 不提交：`apks/`、`apk-extract/`、`apk-jadx/`（jadx 反编译出的 Java 源码）、`hot-update/`、`.ltzj-session.json`（会话凭据）、`.ltzj-device-id`、`*.log`、`dist/`、`node_modules/`。`packages/ns/ns.wasm` 是跟踪的。

## 已知边界

- 登录之后的链路（`appLogin → login → lateLogin → index`）和扫码登录已在 2026-12-26 用真实账号扫码走通过一次，只有那一次。`login --pipeline` / `qr-login --pipeline` 的完整序列（`UpCmdGetClientVars` ×4、`UpCmdFriendList`、`UpCmdSoloTowerInfo`、`UpCmdPVPMatchCheck`、`UpCmdGetClientData`）**没有**在线上跑过，只有桩测试。
- 默认的指纹传输只验证过一次：2026-12-26 发 `UpCmdXsdkConfig`，TLS 握手通过、服务器回 `success: true`。请求头的顺序是推断的，JA3 不一致（Node 改不了 ClientHello 的扩展顺序），详见 [docs/api.md](docs/api.md)「指纹与节奏」。
- 线上心跳没有验证过：`ltzj heartbeat --seconds 30` 可以在有会话时测。
- 没做：重连/重发、`UpCmdMultiRequest`、WebSocket 通道。
- 兑换码列表来自第三方（RunJS 项目「数据备份-ltzj」，手工维护），不是官方数据源：地址、格式都可能变，也可能停更；2026-12-26 实测可用，格式和推断见 [docs/api.md](docs/api.md)。
- 本库复刻的是客户端的协议行为：字段顺序、版本号、序号、串行发送、心跳节奏。网络层默认就按 Android 客户端的指纹发：请求头顺序、`Dalvik/…` 的 `User-Agent`、Conscrypt 形状的 TLS 参数（`--no-fingerprint` 才换回 `fetch`）。登录后那一串请求与随机间隔是可选的（`--pipeline`；客户端本身发固定 10 秒心跳，所以心跳不加抖动）。这些依据都来自读代码，**没有和真机抓包对比过**，抖动的默认范围也是猜的。不伪造原生反作弊数据（`data1`、`head.data2`）。wasm 里的 `ga` / `fp` / `gs` 是真 wasm，封在 `Features.telemetry` 里但库里不自己调；那 22 个类的签名算不出来，因为类的源码在游戏包里。
