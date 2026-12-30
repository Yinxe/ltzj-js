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

## 结构

```
packages/
  ns/         @ltzj/ns         ns wasm 的加载器，包内自带 ns.wasm
  protocol/   @ltzj/protocol   纯协议层：目录、请求构造、加解密、序号、串行传输、会话、服务器时钟、错误码
  features/   @ltzj/features   功能层：登录链路、退出、心跳、公告，以及日志
  wechat-qr/  @ltzj/wechat-qr  扫码登录：微信二维码 → UG SDK 的 loginResult
  cdkey/      @ltzj/cdkey      最新兑换码：RunJS 上的公开数据源 → 取回、解析、按有效期筛选
apps/
  web/        @ltzj/web        Web 控制台：Hono API + React，一个进程（见「Web 服务」）
scripts/                       研究工具（不是库）
  decrypt/                     解密 .jsc、在主包里搜代码
  net/catalog.mjs              从主包生成接口目录
  config/                      解码游戏的二进制配置表，提取领取判定和每日免费要用的几张（`base-resources/` 是随仓库跟踪的最小配置基线，供没有 APK 的全新 clone 做热更回退）
  hotupdate/                   应用线上热更（下载、校验、解包、解密）
docs/                          笔记：decrypt.md、api.md、hotupdate.md、claims.md，以及生成的 api-catalog.md
```

依赖方向：`@ltzj/wechat-qr → @ltzj/features → @ltzj/protocol`，功能层直接调用 `@ltzj/ns`；`apps/web` 在这几层之上。协议层不依赖 ns 包，只要求传入结构相同的对象，所以能用桩测试。扫码登录 `@ltzj/wechat-qr` 实现功能层的 `CredentialProvider`，依赖三个纯 JS 的公开库（`jpeg-js`、`jsqr`、`qrcode`）；其余包运行时零依赖。`@ltzj/cdkey` 与游戏协议无关，也不依赖本仓库的其他包，可以单独拿去用。`apps/web` 的运行时依赖：hono、@hono/node-server、zod、nodemailer，以及 workspace 包 @ltzj/protocol、@ltzj/features、@ltzj/ns、@ltzj/wechat-qr；前端与构建工具的依赖全在 devDependencies 里（打包后只是静态文件；概览页的 `@ltzj/cdkey` 也由前端打包进去），见「Web 服务」。

## 快速开始

需要 Node.js ≥ 22.18（实测 v24.21.0）和 pnpm；运行时自动热更也只用 Node（不需要 `python3`、不需要预先解包 APK 或 `hot-update/` 目录）。

```bash
pnpm install                 # 装所有包的依赖：库的运行时第三方依赖只有 wechat-qr 的 3 个纯 JS 库，web 另有 hono / @hono/node-server / zod / nodemailer
pnpm build                   # 构建所有包（含 apps/web 的前后端）
pnpm test                    # 256 个测试，不依赖网络和 wasm
pnpm typecheck
pnpm lint                    # Biome：格式化检查 + lint（生成文件、抓取产物与文档不在范围内）
pnpm format                  # Biome：按仓库配置格式化代码

pnpm web                     # http://127.0.0.1:3000：Web 控制台（API + 页面）
```

## Web 服务

`apps/web`（`@ltzj/web`）是一个单体 Web 控制台：后端 Hono 提供 `/api/*`，前端 React（Vite + Tailwind 4 + shadcn/ui）打包成静态文件，由同一个 Node 进程托管。页面有概览（游戏公告、版本与正式服地址、服务状态、兑换码，公开）、游戏账号列表与 `/game/accounts/:id` 账号详情（仅登录用户）、事件流与用户管理（仅 admin）、登录/注册。事件流里只有 `/api/*` 的请求和游戏事件（`/api/events`、`/api/game/events` 自己除外），页面与静态资源不进事件流，但每个请求都会在 stderr 记一行。区服表页面已移除，正式服地址显示在概览的版本卡片里。

**游戏接入。** 游戏相关的状态都在 SQLite 里（不再写 `.ltzj-device-id` / `.ltzj-session.json` 这类文件）：`game_accounts` 表存每个绑定的游戏账号（SDK 的 `loginResult` 身份——`xsdk_uid` 是账号的唯一标识，`open_id` 每次登录都会换、不能用来认账号——、`uid/sid`、`server_id`、`xsdk_token`、所属控制台用户、以及**该账号自己的 `device_id`**）；`player_snapshots` 表存最近一次玩家数据（`DownCmdIndex` 原文、自己在 `DownCmdFriendList` 里的条目、心跳下发的 `sysMsgs` 邮件，以及主界面批量 `UpCmdMultiRequest` 各面板的应答 `panels_json`，控制台目前只展示其中每日免费用到的面板）。`device_id` 是 UG SDK 的 `ug_device_id`：「扫码登录」每次生成一个新的并存到新账号上，不同账号互不共用；账号详情里的「重新扫码登录」沿用该账号原有的 `device_id`，不会改变设备身份（扫到另一个 SDK 用户时会新建一行并沿用同一个 `device_id`，SSE `kind: "relogin-added"` 通知详情页跳转过去）。服务端模块在 `apps/web/server/game/`：`manager.ts` 的 `GameManager` 用 `@ltzj/features`、`@ltzj/ns`、`@ltzj/wechat-qr` 驱动真实的登录链，`snapshot.ts` 按客户端的读法从索引/邮件里解析玩家数据和奖励并附上领取判定，`service.ts` 定义 `GameService` 接口（测试可注入假的）；兑换码目录在 `apps/web/server/cdkeys.ts`（`CdkeyService`：启动时立即拉取一次，之后每 10 分钟拉取一次，把见过的所有码和抓取元数据存进 SQLite；失败保留旧数据并记录原因），由 `main.ts` 启动。

- **扫码登录**：`POST /api/game/qr`（需登录，`mode: "add"`）→ 服务端 `UpCmdXsdkConfig` 拿 UG 配置 → `WeChatQrLogin` 取微信二维码 → 返回 `{ qr: { id, status, mode, dataUrl, url } }`；进度经 SSE `kind: "qr"` 推送（`qrcode → scanned → success / error / cancelled`），`GET /api/game/qr/:id` 可补查，`DELETE /api/game/qr/:id` 取消；扫码登录同样只有发起人能查询和取消（admin 也不行，非发起人 403）。扫码确认后按真机完整序列登录并上线，新建一行入库（生成新的 `device_id`，同一个 SDK 用户也可绑定多次；`open_id` 每次登录都会换，不拿来认账号）。
- **重新扫码登录**：`POST /api/game/accounts/:id/relogin`（需该账号的归属权限，`mode: "relogin"`）沿用该账号的 `device_id` 发起扫码；扫到同一个 SDK 用户时只刷新这行的 `openId`/`uid/sid`/`xsdk_token` 和快照，设备 id 保持不变；扫到另一个 SDK 用户时新建一行并沿用同样的 `device_id`，同时广播 SSE `kind: "relogin-added"`，账号详情页据此直接跳转到新账号。上线失败（`/user/autoLogin` 报 token 失效，返回 502 并提示「请重新扫码登录」）时页面提示对本账号点「重新扫码登录」，而不是去「扫码登录」添加新账号。
- **账号管理**：`GET /api/game/accounts`、`POST /api/game/accounts/:id/online`、`POST /api/game/accounts/:id/offline`、`DELETE /api/game/accounts/:id`。列表按**游戏昵称 + 游戏 UID**区分账号（昵称取最近快照里 `DownCmdFriendList` 自己的条目，没有则 `DownCmdIndex.playerPo.nick`；SDK 的 `name` 形如微信 openid，同一微信账号下固定，但只是标识，不拿来显示）。账号归扫码绑定的控制台用户所有：`GET /api/game/accounts` 只返回自己的账号，每个账号的所有功能（详情、日志、CDKEY、上线/下线、刷新、领取、重新扫码登录、移除）都只有主人能操作，admin 也不例外（非主人一律 403「这不是你的游戏账号」）。**扫码登录与上线**都按真机重启后的完整后登录序列（`ClientPipeline`）：新建 `ProtocolClient` + `Features`（`Session` 只有区服 `url`，没有 `uid/sid`）。上线时先按真机 `AutoLoginDialog` 用保存的 `uid`/`xsdk_token`/`device_id` 调 UG 的 `/user/autoLogin` 换一份**新的 `loginResult`**（直接重放旧 token 发 `UpCmdAppLogin` 会被服务器以 `DecryptError(2) 登录失败，请重试` 拒绝），再用新 token 发 `UpCmdAppLogin`（`UpCmdLogin` 握手头 `sid/uid` 为空——带上旧 `sid` 会被服务器以 `state 22 登录校验失败` 拒绝），再跑 `UpCmdGetClientVars` ×4 → `UpCmdFriendList`（取自己的昵称/头像）→ `UpCmdSoloTowerInfo` → `UpCmdPVPMatchCheck` → `UpCmdLateLogin` → `UpCmdIndex`（首个带 `head.data2`）→ `UpCmdGetClientData` → 起心跳（80–260 ms 节奏，10 秒心跳，30 秒无应答自动掉线并广播）→ 主界面的 `UpCmdMultiRequest` 批次（`MainPage.fetch`，按真机 `NetHandleCloverImpl.fetchPlayerData` 的顺序和条件复刻全部 82 个调用点：每个子请求是带自己 `head` 和序号的完整请求，只有外层加密；子应答按 `DownCmd*` 存进快照，见 [docs/claims.md](docs/claims.md)）。成功后把新的 `openId`、`uid/sid`、刷新后的 `xsdk_token` 等写回库里并存下玩家快照（含面板应答）；`/user/autoLogin` 失败（token 失效）时上线返回 502 并提示对该账号「重新扫码登录」。**空闲自动下线**：在线账号超过 5 分钟没有任何控制台操作（详情、日志、刷新、领取、上线等）时自动下线并广播 SSE `kind: "account"` `action: "offline"`、`reason: "idle"`；游戏心跳本身不算活动。某个控制台用户的最后一个事件流连接（游戏页的 `/api/game/events` 或管理员的 `/api/events`）断开超过 10 秒宽限期时（关标签页、断网、客户端崩溃），只把**该用户名下**的在线账号下线并广播 `reason: "disconnected"`；宽限期内的重连（如单页应用切页时旧流关闭、新流紧接着打开）会取消下线，其他用户是否在线互不影响。**下线**停心跳、释放会话（保留行与 `loginResult` 和快照，可再上线）；**移除**先下线再删行（快照级联删除）。状态变化经 SSE `kind: "account"` 广播（`online / offline / removed / updated`），页面实时刷新。
- **账号详情与奖励**：`/game/accounts/:id`（`GET /api/game/accounts/:id`）展示账号信息、玩家数据（战力、金币/钻石/体力等货币、VIP、关卡、背包、无尽本周分等），以及：**活跃度**（每日任务进度与活跃度阶段奖励，`UpCmdGainDailyTaskReward` 领取）、**战令与基金**（三体战令免费/普通/高级三档、月度基金、每日基金、追赶基金节点与任务、裂隙远征令的等级档位与任务奖励，按客户端规则判定后领取）、**签到奖励**（新手 7 日签到、每日累计登录签到与累计天数宝箱；按 `SignMgr` 规则判定，每日首次上线/登录后可领的签到自动领取，也可在奖励信息里手动领取）、**逐星长阶 / 逐星补给**（每日逐星信标行动奖励 7 与消耗 1 个逐星信标兑换的 `UpCmdSoloTowerSweep { num }`；信标已满时提示并自动先兑换 5 份补给再领每日逐星信标）、**好友体力**（按好友列表 `canRecvEnergy` / `canSendEnergy` 与今日已收次数判定，一键发送 `UpCmdGiveAndGainAllFriendsEnergy` 领取并回赠，应答更新好友体力标记和今日已收次数）、奖励中心（`rewardStatePo.doing` + `rewardList` 进度，按 `isClean/isCycle` 拆成日常任务/任务/成就/活动）、行动奖励（`actionAwards` 中 `status=0`）、系统邮件（心跳 `sysMsgs` 中 `state=1` 且带奖励，按 `id` 合并保存）、**每日免费**（商城商店的每日免费资源、商城礼包的每日免费限购、商店基金一键领取、寻宝免费抽奖含倒计时、每日免费转盘、每日体力钻石购买与广告领取、星辉兑换每日免费星辉、星际探索每日领取与快速探索、十年集结每日弹幕与召集宝箱；判定用 `DownCmdIndex` 和主界面批次存下的面板应答）。奖励卡片分「可领取」「不可领取」两个 tab（标签上带数量，默认停在有条目的那个），每个 tab 里再按这四类分栏（`lg` 两栏、`xl` 四栏）；冷却中的条目按服务器时钟显示「HH:MM:SS后可领」。**刷新数据**（`POST .../refresh`，需在线）发真机的 `UpCmdIndex` 且不带 `head.data2`（每进程首包才带），再重发同样的主界面 `UpCmdMultiRequest` 批次；**领取**（`POST .../claim`）按真机字段发 `UpCmdGainReward { type, ids, rewardIndex: 0 }`、`UpCmdGainActionAward { actionId, isNotShowReward: false }`、`UpCmdSysmsgItem { ids: [String(id)], type: 3 }`（`MessageType.System`）、签到请求（`UpCmdGainNewbieBonus { days }`、`UpCmdGainDailyBonus { days }`、`UpCmdGainTotalDailyBonus { day }`）、逐星补给（`UpCmdSoloTowerSweep { num }`，每日逐星信标前可能自动补一次）、好友体力（`UpCmdGiveAndGainAllFriendsEnergy`，不带字段），或每日条目各自面板的请求（`UpCmdBuyStoreFree`、`UpCmdBuyStorePeriod`、`UpCmdGainFund`、`UpCmdBuy`（寻宝与体力）、`UpCmdTurnTableLastRefreshTime → [Show] → Buy`、`UpCmdSEquipShopBuy`、`UpCmdGainIdleBonus → UpCmdIdleBonusInfo`、`UpCmdGainQuickIdleBonus`、`UpCmdDecadeUniteSendBullet`、`UpCmdGainDecadeUniteInviteReward`；领取后像客户端一样把应答应用到本地状态，只重拉索引），更新快照；离线时刷新/领取返回 409。**领取前先判定**：`@ltzj/features` 的 `judgeReward` / `judgeActionAward` / `judgeMail` 与 `dailyEntries` 用客户端自己的配置表（`node scripts/config/extract.mjs` 从游戏二进制配置里提取的功能解锁、奖励、行动奖励、商店/基金/寻宝/体力/星辉/星际探索/特权卡/十年集结表）和服务器已下发的数据，按真机 `RewardMgr` / `SystemUnlockMgr` 与各面板组件的规则算出每个条目是可领取、功能未解锁、活动未开始/已结束、冷却中、进度未完成还是控制台判不了；只有「可领取」的才发请求，其余回 409 并带上原因。**广告标识**：商店免费资源、寻宝免费抽、每日体力广告领取、星际探索广告快速探索在真机上要先看完激励视频才发请求（有特权卡的「免看广告得奖励」时跳过广告）；控制台放不了广告，这些条目照样列出并标「广告」，领取时直接发真机看完广告后发的同一请求，是否成功由服务端决定（被拒就是「领取失败」，状态不变）；有该特权时 `UpCmdBuyStoreFree` 一次领完当天剩余（否则一次 1 个），快速探索的免费次数 +1。详见 [docs/claims.md](docs/claims.md)。
- **公告**：`GET /api/game/notices`（公开，无需登录）从 CDN 拉 `cfg_news_news.json`，按客户端规则过滤渠道与时间，服务端缓存 60 秒；概览页「游戏公告」卡片展示。
- **版本**：`GET /api/game/version`（公开）读包内接口目录常量：游戏版本 `clientVersion` / `buildVersion`、正式服地址 `zoneUrl`（及备用 `zoneUrl2`，取自 `cfg_zone_data` 的 `ZONE_RELEASE`）、协议版本 `requestHeadVersion`（`head.headVersion`）、目录 hash、HTTP/WS 命令数；概览页「版本」卡片展示。**新版本监测**：`GET /api/game/version/check`（公开）从 `cloverEnv` 拼出 `${cdnBaseUrl}/${channel}/${env}/top-version.json`（`isOpt` 时为 `top-version-opt.json`），与本地目录 hash 对比，返回 `latestHash` / `latestTimestamp` / `updateAvailable` 以及 `forceHotUpdate` / `forceUpgrade` / `packageUrl`，服务端缓存 5 分钟；概览页「服务状态」卡片每 5 分钟检测并展示本地与线上版本、发布时间与是否有新版本。**全新 clone 可以直接运行**：`packages/protocol/data/api.json`、`packages/features/src/generated/game-tables.ts` 和 `packages/ns/ns.wasm` 都已跟踪在仓库里，`pnpm install && pnpm build && pnpm web` 即可；没有 `apk-extract/` 与 `hot-update/` 也不影响启动。自动热更在没有解包 APK 时会从已跟踪目录的 `source.bundle` 推出当前 hash 作为起点，并从 `cloverEnv` 取 CDN 地址；未变化的配置表由 `scripts/config/base-resources/` 里压缩的最小基线补齐；解密脚本的 key 也自带在 `scripts/decrypt/jsc_all.mjs` 里。因此别人 clone 后只要有 Node 和 pnpm，就能运行并接收后续线上热更。**运行时热更**（`apps/web/server/hotupdate.ts`）：服务启动后每 5 分钟（`LTZJ_WEB_AUTO_HOT_UPDATE=0` 可关闭）对照线上版本，发现新版本时自动在后台执行 `scripts/hotupdate/apply.mjs --runtime <数据目录>/hot-update/<hash>`，把新版本下载/校验/解包/解密并生成运行时 `catalog.json`（协议目录与 `buildVersion`）、`game-tables.json`（领取校验配置表）和可选的 `ns.wasm`，成功后以 `current.json` 提交并原地替换 `GAME_TABLES`、`GameManager` 的协议目录与 ns wasm，同时把旧版本在线会话与未完成扫码下线/取消（需重新上线）；**无需修改代码或重新构建**，旧产物在失败时保持生效。`GET /api/game/hot-update`（公开）返回热更状态，`POST /api/game/hot-update/apply`（仅管理员）可立即检查并应用；概览页「服务状态」卡片显示热更阶段并给管理员提供「立即热更」按钮。
- **事件流**：`GET /api/events` 是完整服务器事件流（API 请求、echo、二维码、账号变化、游戏协议日志），仅管理员可用（匿名 401、普通用户 403）；`GET /api/game/events` 给已登录用户的游戏页使用，只推送属于该用户账号的事件（`kind: "qr" / "account" / "game-log" / "relogin-added"`），连接同时作为该用户的在线 presence。

**兑换码。** 概览页（`/`）有一张「兑换码」卡片：浏览器直接用 `@ltzj/cdkey` 的 `fetchCdkeys()` 请求 RunJS 公开列表（接口允许跨域，不经过本服务的 API）。本机 `localStorage['ltzj-cdkeys']` 按 `code` 去重保存所有见过的码（含已过期/下架的历史码，`version: 1`）；每次刷新把新列表合并进去，`firstSeenAt` 与 `usedAt` 保留不变。复制一次就记 `usedAt`（显示「已使用」，可再次复制）；卡片里用「可用」「历史」两个页签（shadcn Tabs）：「可用」是最新列表里的限时未过期码，源数据标新的（`n`）置顶，其余按到期时间从晚到早排（快到期的在下面），距到期 24 小时内的带「即将过期」徽章；「历史」是永久码、已过期和已下架的码（新的同样置顶）。「新」徽章来自源数据的 `n` 标记（`cdkey.isNew`）；某个码在本机第一次出现的时间记在 `firstSeenAt`（按 `code` 去重，同一个码只有一条）。来源是第三方手工维护的列表，不保证可用。

**账号 CDKEY。** 账号详情里的 CDKEY 模块使用服务端维护的兑换码目录：`CdkeyService`（`apps/web/server/cdkeys.ts`）在服务启动后立即从 RunJS 拉取一次，之后每 10 分钟拉取一次；`cdkeys` 表按 `code` 保存所有见过的码（`listed` 标明是否仍在最新列表，`first_seen_at`/`last_seen_at` 记录出现时间，下架的码留作历史），`cdkey_catalog` 表存最近一次成功抓取时间、源更新日期和最近一次失败原因；抓取失败不清空旧数据。`GET /api/game/accounts/:id/cdkeys` 返回该账号的 `valid`（最新列表里、未过期、且该账号还没用过的码；新的置顶，其余按到期时间从晚到早，永久码在最后）和 `used`（该账号成功兑换过的码，含元数据，按使用时间倒序）。`POST /api/game/accounts/:id/cdkeys/redeem` 接受 `{ code }` 或 `{ all: true }`，需账号在线：先用服务端列表和账号已使用记录校验，已使用/已过期/已下架/不在列表的码直接 409 且不发请求；每个码单独发客户端自己的 `UpCmdCdKey { cdkeyCode }`，**不走**游戏只在主界面使用的 `UpCmdMultiRequest`；一键全部由 `apps/web/server/game/cdkey-batch.ts` 的并发抖动池发出（默认 3 路并发、每码 80–260 ms 随机延迟，底层仍按协议层的串行前台连接逐条发送）；同一账号同一时间只允许一个兑换操作。响应逐个 `{ code, ok, message, state, recorded?, usedAt? }`；服务端应答成功（`head.success` 且 `state: 0`）会写入 `game_account_cdkeys` 记为该账号已使用；如果服务端明确拒绝表示这个码已经被使用、无法重复使用、失效、无效、过期或不存在（终态 `DataExpired` 15 / `DataAlreadyHandled` 18 / `ParamError` 1000 / `ParamInvalid` 1001，或消息里含「已使用 / 重复使用 / 失效 / 无效 / 过期 / 不存在」等），也如实记为该账号已使用并保留服务端原文消息，之后不再发送；网络错误、会话失效、服务器繁忙这类临时失败不记录，仍留在可兑换列表里可重试。已使用记录随账号删除级联删除。账号详情的 CDKEY 模块分「可用」「已使用」两页签，显示奖励、期限、新/即将过期徽章、服务端拉取时间和错误；离线时禁用兑换；支持单个兑换与「一键使用全部有效码」，逐个结果和失败原因留在列表里。

**账号战队。** 账号详情的「战队」模块展示当前战队的 `DownCmdGuildInfo` / `DownCmdGuildDetail` 与 `DownCmdGuildBossInfo`：`GET /api/game/accounts/:id/guild` 只读快照，`POST /api/game/accounts/:id/guild/refresh`（需在线）按真机打开战队界面的顺序发 `UpCmdGuildInfo { isWaitJumpGuildHome: false }`，在战队中再发 `UpCmdGuildDetail { guildId }`，战队 BOSS 解锁（`SystemUnlock.GuildBoss`，通过关卡 64）再发 `UpCmdGuildBossInfo {}`，应答存进快照的 `panels_json`（主界面刷新保留 BOSS 面板，并把新的玩家 BOSS 数据合并进去）。`POST /api/game/accounts/:id/guild/action` 接受 `{ kind: "sweep" }`、`{ kind: "reward", type: 1 | 2 }`（1 每日伤害奖励、2 阶段奖励）、`{ kind: "contribute", type: 1 | 2, num }`，所有动作都要在线并先按客户端规则判定，判不了的直接 409 不发请求：
- **扫荡战队 BOSS**：解锁战队 BOSS、在挑战时间内（`now < bossBattleOverTime`）、已过可挑战时间、本周最高伤害 `weekDmgMax > 0`、今日剩余挑战次数 > 0、背包里扫荡卡数量不少于 `guildConstantConfig.sweepConsumptionNum`（5，`stageWipOutStr` 从 `cfg_client_init_data` 读出为 `14,1,100,0`，即 sortID 14 / itemID 1 / 星级 100 / 等级 0）；发 `UpCmdGuildBossSweep { sweepCardId: 背包物品 id }`，成功后像客户端一样扣掉背包里的扫荡卡并应用应答里的 `bossDamage` / `bossChallengeTimes` / `bossCurStage` / `bossCurHpPercent`，扫荡伤害按 `max(floor(weekDmgMax × guildBossSweepPercent / 100), dailyDmgMax)` 展示（配置百分比 80）。
- **领取战队 BOSS 奖励**：`UpCmdGainGuildBossReward { activityId, type }`。每日伤害奖励（`type = 1`）按累计伤害档位（`cfg_guild_bossDailyReward`）判定，`!gain && bossDamage >= damage` 可领；阶段奖励（`type = 2`，`cfg_guild_bossStageReward`）在 `!gain && (bossCurStage > stage || stageMax)` 时可领（与客户端列表按钮条件一致）；成功后把应答的 `gainRewardIds` 写回每日/阶段已领取列表。
- **战队捐献**：`UpCmdGuildContribute { type, num }`（type 1 金币捐献每次 2000 金币、type 2 钻石捐献每次 50 钻石，每日各 3 次，来自 `cfg_guild_contribute`）。客户端只有「捐献 1 次」和「全部捐献（剩余次数）」两个按钮，控制台只接受 `num = 1` 或 `num = 剩余次数`；先校验在战队、次数未满、金币/钻石足够，成功后按 `DownCmdGuildContribute` 的 `state === 0` 更新捐献次数、战队币、战队经验/等级和玩家金币/钻石，非 0 的 `GuildNetResultState` 以 `ok: false` 返回并带上状态说明。战队模块会在首次打开且快照缺少详情/BOSS 信息时自动刷新一次，离线时禁用刷新和所有动作。

**账号扫荡（快速扫荡）。** 账号详情的「扫荡」模块布局参考游戏的「快速扫荡」弹窗：顶部是扫荡卡数量与体力/金币/钻石，下面是模式页签与关卡列表；`GET /api/game/accounts/:id/sweep` 只读快照，`POST /api/game/accounts/:id/sweep/action` 接受 `{ kind: "stage", mode: "normal" | "hero", stageId, subStageId }` 或 `{ kind: "boss", stageId, subId, count }`，需账号在线，按客户端规则先校验，不满足的直接 409 不发请求：
- **普通/英雄模式关卡扫荡**（`UpCmdSweep { type, id, subId, sweepCardId }`，`type` 0 普通 / 3 英雄）：`SystemUnlock.StageSweep`（通过关卡 24）开启，快速扫荡入口分别由 `QuickSweepNormal`（通过关卡 64）与 `QuickSweepHero`（通过英雄难度关卡 8）开启；要求该小关三星通关、今日剩余次数 > 0（`limitNum < 0` 视为不限，再加上 VIP 的 `StoryType1TimesAdd` / `StoryType2TimesAdd` / `HeroModeCostTimesAdd`）、体力 >= 关卡 `energyCost`、背包里有扫荡卡（`stageWipOutStr` = `14,1,100,0`，与战队 BOSS 扫荡同一张卡）且未满；每次消耗 1 张扫荡卡和该关体力，成功后像客户端一样把 `todayTimes` + 1、扣掉体力与 1 张扫荡卡并重拉索引。
- **活动模式（Period）扫荡**（`UpCmdPeriodSweep { id, subId, count }`）：同样需要激活的特权卡带「可以扫荡活动模式」（`PrivilegeType.ActivitySweep`）；`SystemUnlock.StagePeriod`（通过关卡 16）开启，各难度按 `periodUnlocks` 的大关进度（通过关卡 16/40/64/88）解锁，要求该活动关今日开放（`DownCmdPeriodPkData.nums[].isOpen`）、已通关该难度、剩余次数 > 0、体力 >= `energyCost × count`、背包未满（导弹猎场跳过背包检查）；每次消耗体力并减少 `nums[].remains`。无特权卡时的「闪击」是另一条多倍挑战入口（`StageMultiActivity`，通过关卡 72 开启，真实战斗结算，不是扫荡）。
- **BOSS 模式扫荡**（`UpCmdBossSweep { id, subId, count }`）：仅激活的特权卡带「可以扫荡 BOSS 模式」（`PrivilegeType.BossSweep`）时可发；`SystemUnlock.StageBoss`（通过关卡 32）开启，各难度按 `bossModeUnlocks` 的大关进度（通过关卡 32/48/64/88/92）解锁，要求已击败该 BOSS（`DownCmdBossPkData.finished`）、极难/噩梦的自选奖励已选完（`battleOptionPrizeData` 槽位）、`dailyNum + dailyBuyNum > 0`、剩余次数 > 0、金币 >= 每次消耗（`boss-info-data.prize`，500/1000/1500/3000/10000）且未满；一次最多 `min(剩余次数, 免费券 + 可买次数)` 次（周刷新的噩梦固定 1 次），每次消耗金币和 1 张 BOSS 挑战券，免费券用完按 `bossPkCost1` 用钻石购买；成功后扣剩余次数、挑战券/购买次数、金币与钻石。BOSS 模式扫荡不消耗扫荡卡与体力。

**账号与权限。** 有注册、登录、退出和两种角色（`admin` / `user`），账号存在 SQLite 里（Node 自带的 `node:sqlite`，默认 `apps/web/data/web.sqlite3`，不进 git）。规则：

- 注册只接受 `@qq.com`，两步：`POST /api/auth/request-code` 发 6 位验证码（10 分钟有效，同邮箱 60 秒内不能重发，最多试错 5 次），`POST /api/auth/register` 带邮箱、验证码、密码（≥ 8 位）、可选昵称。密码用 `crypto.scrypt` 加盐存哈希，会话 token 也只存 sha256。
- 登录会话**不过期**：服务端只有退出登录（`POST /api/auth/logout`）才删会话；浏览器 Cookie `ltzj_session` 是 HttpOnly、SameSite=Lax、保留 1 年。`GET /api/auth/me` 认 Cookie 返回当前用户，否则 401。
- 管理员：配置了 `LTZJ_WEB_ADMIN_EMAIL` 时只有那个邮箱注册为 `admin`；没配时**第一个注册的用户**自动是 `admin`，之后都是 `user`。只有 `admin` 可见可用顶栏的「事件流」页（`GET /api/events`、`POST /api/echo`）和「用户」页（`GET /api/admin/users`）：匿名 401、普通用户 403。游戏模块（顶栏「游戏」与 `/game` 页面）只有登录用户可用，顶栏链接对未登录访客隐藏，直接访问会提示登录。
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
| `LTZJ_WEB_DB` | SQLite 文件路径，默认 `data/web.sqlite3`（相对 `apps/web`，部署目录下也在包内）；控制台账号、游戏账号、设备 id 都在这里 |
| `LTZJ_WEB_LOG` | 游戏请求/响应日志（JSON 行，带脱敏、超 8 MiB 滚动到 `.1`），默认 `LTZJ_WEB_DB` 同目录的 `game.log`；同时仍打到 stderr |
| `LTZJ_WEB_ADMIN_EMAIL` | 设为管理员角色的邮箱（小写）；不设则首个注册用户是管理员 |
| `LTZJ_WEB_SMTP_HOST` / `_PORT` / `_USER` / `_PASS` / `_FROM` | 注册验证码的 SMTP（`HOST` 不设就不发信、改走控制台兜底；QQ 邮箱用 `smtp.qq.com` + 授权码，`FROM` 默认同 `USER`） |

加一个接口：`apps/web/server/routes/` 写路由，在 `server/index.ts` 装配，请求与响应的类型进 `apps/web/shared/schemas.ts`（前后端共用，前端只 `import type`）。加一个页面：`apps/web/src/pages/` 写组件，注册到 `src/App.tsx`，导航在 `src/components/layout/AppShell.tsx`。测试用 `node --test`（`createApp()` 不占端口，`app.request()` 直接应答；`test/game.test.ts` 用假 ns、假 fetch、假二维码 provider 跑完整的扫码/上线/下线/移除链）。

## 分层

| 层 | 做什么 | 不做什么 |
|---|---|---|
| `@ltzj/ns` | 加载 wasm，暴露 `d / e / ge / gs / ga / fp / n`，接口同游戏里的 `ns.ts`；`loadNs()` 无参可用 | — |
| `@ltzj/protocol` | 把一条请求构造对、加密、发出去、解密回来；两条连接各自的 `cmdSequence` 规则；串行队列；`uid/sid` 会话；服务器时间偏移；错误码名称；`request / response / error` 事件；默认就是 Android 的 HTTP/TLS 指纹传输 | 不知道任何命令的含义：哪条命令是握手、心跳由谁发，都在功能层；不假装 Node 能改 ClientHello 的扩展顺序（见 docs/api.md） |
| `@ltzj/features` | 登录链路（`appLogin → login → lateLogin → index → 心跳`）、登录后完整请求序列与节奏（`ClientPipeline` / `Pacing`，需要显式打开）、退出、心跳、公告；wasm 反作弊通道的封装（`telemetry`，库不自己调）；日志 | 不模拟原生反作弊，不伪造 `data1` / `data2`；不预置 22 个类的签名（那些类不在本仓库） |
| `@ltzj/wechat-qr` | 扫码登录：向 UG 取 ticket、向微信取二维码并轮询、拿微信的 code 换 `loginResult`；终端里打印二维码，Web 端直接用原始图片（`dataUrl`） | 不发起扫码或确认，那是用户手机上的事 |
| `@ltzj/cdkey` | 最新兑换码：`GET runjs.work/transformer/project?id=e73c35`，解出每一行兑换码、奖励、有效期和「最新」标记；`activeCdkeys` 等筛选函数 | 不兑换（那是 `UpCmdCdKey`，属于协议层）；不保证数据源可用 |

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
- Web 控制台的游戏模块同时用 `consoleSink`（stderr）和 `fileSink`（`game.log`，默认与 SQLite 同目录，可用 `LTZJ_WEB_LOG` 改）落盘，级别 `info`。

## 研究工具

```bash
unzip -q "apks/雷霆战机：集结_1.30.5.apk" -d apk-extract/
node scripts/decrypt/jsc_all.mjs apk-extract --out apk-decrypt     # 解密 .jsc，产出 apk-decrypt/wasm/ns.wasm
node scripts/hotupdate/apply.mjs --check                                 # 本地版本对比线上
node scripts/hotupdate/apply.mjs                                         # 应用热更并重建接口目录
node scripts/net/catalog.mjs                                              # 只重建目录：packages/protocol/data/api.json 等
```

细节分别在 [docs/decrypt.md](docs/decrypt.md)、[docs/hotupdate.md](docs/hotupdate.md)、[docs/api.md](docs/api.md)。

## 约定

- 研究/工具脚本一律是 Node `.mjs`（不再依赖 Python）；不要在 `apk-extract/`、`apk-decrypt/`、`hot-update/` 里执行解释器：那些目录装的是解包出来的不可信数据，路径当参数传。
- 测试直接跑 `.ts` 源码（靠 Node 的类型擦除，所以源码里不用 `enum`、参数属性这类不可擦除的语法）；包与包之间经 `exports` → `dist/` 互相引用，先 `pnpm build` 再 `pnpm test`。
- 格式化和基础 lint 用 Biome（`biome.json`），类型检查仍由 `pnpm typecheck`（`tsc`）负责；`packages/*/src/generated/`、`packages/protocol/data/`、解包与热更产物不在检查范围内。编辑器里的 TS 工程：`apps/web/tsconfig.json` 是引用 `tsconfig.app.json` 与 `tsconfig.server.json` 的 solution 配置，`scripts/` 用 `scripts/jsconfig.json`，根目录已装 `@types/node` 和 `typescript`。

## 本地目录与忽略项（说明书）

仓库不锁定 pnpm 版本（根 `package.json` 没有 `packageManager` / `devEngines`），用任意可用的 pnpm 即可；`pnpm-lock.yaml` 只锁定依赖版本。下列目录与运行数据不提交到仓库，clone 后按需在本地生成或直接忽略：

| 路径 | 用途 | 如何生成 / 说明 |
|---|---|---|
| `apks/` | 原始 APK（约 1.2GB） | 自行放入 `apks/雷霆战机：集结_1.30.5.apk` 等；仅完整研究流程需要，运行控制台不需要 |
| `apk-extract/` | `unzip` 解包的 APK 目录（约 2.5GB） | `unzip -q "apks/…apk" -d apk-extract/`；热更已不需要它（由 `scripts/config/base-resources/` 和已跟踪目录的回退逻辑替代），只有 `docs/decrypt.md` 的完整研究流程（重新解包新 APK、jadx 等）需要 |
| `apk-jadx/` | jadx 反编译的 Java 源码（约 62MB） | 研究 dex 时用 jadx 生成，见 [docs/decrypt.md](docs/decrypt.md) |
| `apk-decrypt/` | `jsc_all.mjs` 解密出的脚本（约 14MB） | `node scripts/decrypt/jsc_all.mjs apk-extract --out apk-decrypt`；只跟踪了核心主包 `assets/assets/main/index.*.js`，其余忽略；运行与热更不需要 |
| `hot-update/` | `apply.mjs` 的下载、解包、解密缓存（当前约 1.2GB，含大 diff 包） | `node scripts/hotupdate/apply.mjs` 自动生成；Web 自动热更也会写 `<数据目录>/hot-update`，可随时删除重建 |
| `apps/web/data/` | Web 控制台 SQLite（账号、游戏账号、设备 id、SDK token、日志）及运行时热更产物 | `pnpm web` 启动时自动生成；**含真实账号与会话凭据，不要提交或分享** |
| `analysis/` | 分析临时脚本、数据库副本与日志（可能含 cookie / 凭据副本） | 研究时按需生成，**不要提交或分享** |
| `node_modules/`、`dist/`、`*.log`、`*.tsbuildinfo` | 依赖、构建产物、日志 | `pnpm install` / `pnpm build` 生成 |

需要随仓库跟踪的生成物只有 `packages/protocol/data/api.json`、`packages/features/src/generated/game-tables.ts`、`packages/ns/ns.wasm` 和 `scripts/config/base-resources/`，它们让全新 clone 无需 APK 或热更缓存即可启动并接收后续线上热更。`.ltzj-session.json` / `.ltzj-device-id` 已不再读写，仍留在 `.gitignore` 里避免旧文件被误提交。

## 已知边界

- 登录之后的链路（`appLogin → login → lateLogin → index`）和扫码登录已在 2026-12-26 用真实账号扫码走通过一次，只有那一次。登录后完整请求序列（`ClientPipeline`：`UpCmdGetClientVars` ×4、`UpCmdFriendList`、`UpCmdSoloTowerInfo`、`UpCmdPVPMatchCheck`、`UpCmdGetClientData`）、主界面 `UpCmdMultiRequest` 批次（按真机 82 个调用点和条件）以及领取命令（`UpCmdGainReward` / `UpCmdGainActionAward` / `UpCmdSysmsgItem`、`UpCmdSoloTowerSweep` 与每日免费的 10 条）、账号 CDKEY 兑换（`UpCmdCdKey`）和战队相关命令（`UpCmdGuildInfo` / `UpCmdGuildDetail` / `UpCmdGuildBossInfo` / `UpCmdGuildBossSweep` / `UpCmdGainGuildBossReward` / `UpCmdGuildContribute`）按真机代码实现、只有桩测试，**没有**在线上逐一验证；Web 控制台的扫码登录与上线默认走这条完整序列。
- 默认的指纹传输只验证过一次：2026-12-26 发 `UpCmdXsdkConfig`，TLS 握手通过、服务器回 `success: true`。请求头的顺序是推断的，JA3 不一致（Node 改不了 ClientHello 的扩展顺序），详见 [docs/api.md](docs/api.md)「指纹与节奏」。
- 线上心跳没有长时间验证过：Web 控制台账号上线后每 10 秒发一次心跳，超时（30 秒无应答）自动掉线。
- 没做：重连/重发、WebSocket 通道，以及不在登录管线与主界面批次里的客户端请求（如聊天心跳的定时器、`UpCmdBestHistory`、每周优势装备刷新、抖音端专属请求）。主界面批次里除每日免费外的面板应答已存进快照但没有在详情页展示。
- 兑换码列表来自第三方（RunJS 项目「数据备份-ltzj」，手工维护），不是官方数据源：地址、格式都可能变，也可能停更；2026-12-26 实测可用，格式和推断见 [docs/api.md](docs/api.md)。
- 本库复刻的是客户端的协议行为：字段顺序、版本号、序号、串行发送、心跳节奏。网络层默认就按 Android 客户端的指纹发：请求头顺序、`Dalvik/…` 的 `User-Agent`、Conscrypt 形状的 TLS 参数（传 `fetch` 才换回平台 fetch）。登录后那一串请求与随机间隔是可选的（`ClientPipeline`；客户端本身发固定 10 秒心跳，所以心跳不加抖动）。这些依据都来自读代码，**没有和真机抓包对比过**，抖动的默认范围也是猜的。不伪造原生反作弊数据（`data1`、`head.data2`）。wasm 里的 `ga` / `fp` / `gs` 是真 wasm，封在 `Features.telemetry` 里但库里不自己调；那 22 个类的签名算不出来，因为类的源码在游戏包里。
