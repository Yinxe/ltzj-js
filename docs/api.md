# 网络接口与协议（雷霆战机：集结）

游戏与服务器之间的全部接口、加解密方式，以及分层的实现：`packages/` 里的 `@ltzj/ns`（wasm）、`@ltzj/protocol`（纯协议）、`@ltzj/features`（功能层与日志）、`@ltzj/wechat-qr`（扫码登录）、`@ltzj/cdkey`（兑换码），以及把它们接起来的 Web 控制台 `apps/web`（Hono API + React：账号、扫码登录、游戏账号管理、公告、版本、兑换码）。奖励为什么不能贸然领、客户端怎么判定、配置表怎么读，见 [claims.md](claims.md)。接口目录 `packages/protocol/data/api.json` / [api-catalog.md](api-catalog.md) 当前由**热更后的线上版本 1.33.1（`0af104ac`，buildVersion 13301）**生成；APK 自带的 1.30.5（`69b3e070`，buildVersion 13005）比它少 18 条命令、8 条命令字段不同，版本升级见 [hotupdate.md](hotupdate.md)。事实均为实测或从主包静态分析得出，推断处单独标注。

## 结论速览

| 项 | 值 |
|---|---|
| HTTP 主通道 | `POST <zone.url>`，正式服 `https://wxmini.jj5agame.com/p.f`，`content-type: application/octet-stream` |
| 传输 | 默认 `http1Transport`：`node:https`，HTTP/1.1、一个 keep-alive 连接、Android 客户端的请求头与 TLS 参数（见「指纹与节奏」）；传 `fetch`/`transport` 才换回平台 `fetch` |
| 命令数 | `NetCmdEnum`：500 个上行命令，498 个有对应的下行（`UpCmdRemovePlayer`=1000、`UpCmdRegCnt`=10000 没有），498 个对应到了请求类。APK 版 1.30.5 是 482 / 480 |
| WebSocket 通道 | Pomelo 客户端，`wss://wxmini-unit.jj5agame.com/p.u`，`NetCmdEnumWS` 12 个上行（多人塔、诅咒之战同步等） |
| 请求加密 | `JSON → ns.e()`；请求类继承 `PveGameRequestDataBase` 时用 `ns.ge()`（只有 `UpCmdPveGameEnd`、`UpCmdPveGameCheck`） |
| 响应解密 | `ns.d(responseBytes) → UTF-8 → JSON.parse` |
| 区服表 | `cfg_zone_data`，在 `config/auto` 合并配置里；共 31 个区服，`ZONE_RELEASE = 3` |
| 线上验证 | 2026-12-26 用 `UpCmdXsdkConfig`、`UpCmdMaintainInfo` 走通完整往返：HTTP 200，`ns.d` 解出 `success: true`。这两条不带账号的请求服务器不做版本校验，13005 和 13301 结果相同。无会话发 `UpCmdIndex` 回 `state 50 会话参数错误`。扫码登录整条链路也已走通（见「扫码登录」） |

## 请求

一条请求就是一个 `RequestDataBase` 子类实例的 `JSON.stringify`：`head` 在最前，键顺序是 `HeadData` 构造函数的声明顺序；后面只跟请求类自己的字段。

```json
{
  "head": {
    "cmdDataSplitLength": 0, "cmdId": 261, "cmdLength": 0, "cmdSequence": 0,
    "cmdVersion": 13301, "headVersion": 0, "timestamp": 1798229144323,
    "crcVerify": 0, "platform": 0, "reconnect": false, "sid": "", "uid": "", "os": "Android"
  },
  "…请求类自己的字段，undefined 的不出现…"
}
```

`RequestDataBase` 在 `head` 之外还声明了 `sid, uid, reconnect, platform, crcVerify`，但它们始终是 `void 0`（APK 版与热更版都如此），`JSON.stringify` 会丢掉，**不上线路**；会话凭据只在 `head` 里。早先的 `scripts/net/client.mjs` 多发过这 5 个字段，服务器不拒绝，但与客户端不一致，现已更正。

| 字段 | 来源（`RequestDataBase.doCreate`） | 说明 |
|---|---|---|
| `head.cmdId` | 请求类的 `protocolId` | 命令 ID，见目录 |
| `head.cmdVersion` | `Common.buildVersion` | APK 版 13005，热更后 13301；服务器嫌低回 `ClientVersionTooLow`(29)，客户端 `MaintainMgr` 弹「客户端版本过低」并重启 |
| `head.headVersion` | `NetConstant.CLIENT_REQUEST_HEAD_VERSION` | 0 |
| `head.timestamp` | `TimeTool.currentTime` | 首个响应之前是 `Date.now()`；之后加服务器时间偏移，偏移取自每个响应的 `head.timestamp`（首次、变化超过 30 秒、或新 RTT 更小时更新），登录流程开始时重置 |
| `head.cmdSequence` | `NetRequestClover.init` | 两条连接两种规则：登录连接（`NetClient.sendLogin`）上的请求恒为 0；前台连接的首包 `UpCmdLogin` 为 0，之后数据请求与心跳共用递增计数。错误码表里有 `ErrorSequence`(3)，同一连接的请求要串行发送 |
| `head.sid` / `head.uid` | `RequestDataBase.sid/uid` 静态值 | 登录前空串，登录后填 `DownCmdLogin` 返回值 |
| `head.platform` | `PlatformType.Android` | 0 |
| `head.os` | `sys.os` | `"Android"` |
| `head.crcVerify` / `cmdLength` / `cmdDataSplitLength` | 常量 | 全 0，客户端从不计算 |
| `head.data2` | `Comp007.getData2()` | 只在 `UpCmdIndex`（每次启动的第一次）、`UpCmdPveGame1`、`UpCmdPveGameEnd` 附带。只有服务器在刷新标志里下发 `D007=1` 后才是原生反作弊数据，否则是空串 |

- `SimpleRequestData` 的子类（`BaseProtocols.ts`、各 `*Protocol.ts`、WS 命令）把 `protocolId` 当实例属性，会一起被序列化。
- 同一个请求类可以改 `head.cmdId` 复用，例如 `UpCmdTriathlonExpeditionEndless*` 用的是 `UpCmdExpeditionEndless*` 的类。目录里的 `reusedBy` 记录了这些。
- `UpCmdMultiRequest`（`cmdId 300`）是主界面的批量通道：`requests` 数组里每一项都是**完整的子请求 JSON**（带自己的 `head` 和逐条递增的 `head.cmdSequence`），外层请求再占下一个序号；只有外层按 `ns.e()` 加密，子请求以明文 JSON 留在外层的请求体里。下行 `DownCmdMultiRequest`（`cmdId 1300`）的 `responses` 是 `[{ cmdId, data }]`，`data` 是完整的子应答（带自己的 `head`）；客户端按位置或 `cmdId` 取对应项，允许重复命令（如两条 `UpCmdRelationshipInfo`）。某个子应答失败只影响该子命令，整包是否成功看外层应答。协议层的 `front.batch(items, options)` 封装了这套报头、序号、加密和匹配规则。
- `UpCmdUpdateBlackList`、`UpCmdMultiTowerGuideReward`、`UpCmdGetNotice`、`UpCmdTopBulletin`、`UpCmdPlayerLogout` 只出现在枚举里，当前客户端没有发它们的代码。

## 响应

```json
{
  "head": {
    "headVersion": 1, "cmdId": 1261, "cmdVersion": 4, "cmdLength": 0, "cmdSequence": 32355,
    "timestamp": 1798229144604, "cmdDataSplitLength": 0,
    "success": true, "state": 0, "msg": "操作成功", "gain": "", "properties": "", "refresh": 0, "crcVerify": 0
  },
  "url": "https://ugsrv.jj5agame.com", "id": "2", "key": "…"
}
```

- 业务字段与 `head` 平级，没有 `data` 包一层（代码里的 `response.data` 是整个 JSON 对象）。
- 成功判定：`head.success === true` 且 `head.state === 0`。`state` 是 `NetErrorCode`（目录末尾有表），`msg` 是提示文案。
- 失败时服务器用的 `head.cmdId` 是 9999，不是对应的下行命令。
- `gain`、`properties`、`refresh`、`extensions` 是通用的资源变更与刷新指令，由 `NetHandleCloverImpl` 解释（例如 `refresh` 的二进制位，以及 `properties` 里逗号分隔的 `KEY:value`，`D007:1` 控制反作弊采集开关）。
- 客户端不校验响应里的 `cmdSequence`。非 2xx–3xx 状态码或解密失败，客户端按网络异常/重连处理，没有额外的错误体格式。
- 错误码之后客户端怎么做：`ErrorSequence`(3)、`SessionInvalid`(4) → 放弃会话回登录；`Maintain`(17)、`ClientVersionTooLow`(29) → 弹框后重启；`BattleCheat`(63) → 重启；其余由配置表 `httpTipsData[state].deal` 决定（刷新游戏 / 返回登录 / 只提示）。

## 登录、退出、公告、扫码、兑换码

客户端的登录流水线（`UILogin.startOwnAccountLogin`，Android 官方包 `cloverEnv.channel = "android-official"`）：

1. `UpCmdMaintainInfo`、`UpCmdXsdkConfig`（登录连接）→ `{ url, id, key }`，不需要账号。
2. 原生 UG SDK（XSDK）登录，`UGSDK.onUGLoginSuccess` 得到 `loginResult { uid, name, loginName, accountType, token, newAccount, wxOpenID }`。
3. `UpCmdAppLogin`（登录连接；`xsdkChannel = 1`，`username` 在正式包恒为空串，`channel = cloverEnv.channel`）→ 返回 `openId`。
4. 前台连接的第一个请求触发 `UpCmdLogin`（`cmdSequence` 0；`openId, flowType, paymentType = cloverEnv.channel, paymentChannel = "Android"`）→ 返回 `uid, sid, serverId, flowType, registered, limit, …`；`limit === 1` 是「登录达到上限」。成功后每 10 秒一次 `UpCmdHeartbeat`。
5. 之后依次是 `UpCmdFriendList`、`UpCmdPVPMatchCheck`、`UpCmdLateLogin`（登录连接，返回 WebSocket 用的 `secret`）、`UpCmdIndex`（全量玩家数据）、客户端数据请求、公告。

| 事项 | 结论 |
|---|---|
| 退出登录 | **没有协议**。设置界面的退出按钮调 SDK 的 `logout()` 再重启游戏，`UpCmdPlayerLogout` 客户端从不发送。库里的 `logout()` 停心跳、清会话 |
| 心跳 | `UpCmdHeartbeat`，10 秒一次，30 秒内 3 次没有响应判定超时。字段 `maxSysNoticeId, maxGiftMsgId, maxSysMsgId, lastBulletinId`（已收到的最大消息 id）、`pt = 0`、`someData`（`M.ts` 环形缓冲区里最近 5 个 `ns.n()` 返回值，后跟 `debug`、`skipAD` 两个标志）、`data1`（原生采集队列，未开采集时是空数组）、三个星系战开关（默认 `false`）。响应增量下发 `giftMsgs / sysMsgs / sysBulletin` |
| 公告 | **不走协议**。`NoticeData` 从 CDN 拉 `https://wxmini-cdn.jj5agame.com/clover/notice/cfg_news_news.json`，按 `channel`（-1 全部 / 0 微信 / 1 App / 2 抖音 / 3 支付宝）、`device`（-1 全部 / 0 非 iOS / 1 iOS）和起止时间过滤，时间是服务器时区（UTC+8）。不需要登录 |
| 扫码登录 | 不在游戏协议里，在原生 UG SDK 里，输出同样是 `loginResult`。已实现为 `@ltzj/wechat-qr`，流程见下一节 |
| 兑换码 | 兑换是协议命令 `UpCmdCdKey`(109)：`CdKeyMgr.sendCdkeyRequestData` 用 `sendFront` 发 `CdKeyRequestData { cdkeyCode }`，`PopupCdKey.onBtnCdKeyClick` 把输入框的文本原样交出去（不去空白、不改大小写）。**最新的码不在游戏里**，由第三方在 RunJS 上手工维护，取回它已实现为 `@ltzj/cdkey`，见下文；功能层没有封装兑换这条命令，Web 控制台的账号 CDKEY 模块直接用 `protocol.front.send('UpCmdCdKey', …)` 逐个发送（自己模拟的并发抖动池，不走 `UpCmdMultiRequest`），见 README |

其他登录变体都在 `UILogin.ts`：`UpCmdOwnLogin { account }`、`UpCmdWxMiniLogin { code }`、`UpCmdZfbMiniLogin`、`UpCmdDyMiniLogin`、`UpCmdDyMgAppLogin { code }`，响应都含 `openId`。`UpCmdOwnLogin` 在正式服是否放行没有验证。

### 扫码登录（`@ltzj/wechat-qr`）

在原生 UG SDK 里，jadx 反编译 `classes2.dex` / `classes4.dex` 得出：`PhoneLoginFragment` 的二维码按钮 → `WXLoginPlugin.requireQRCode` → `LoginActivity.onWxQRCodeAuthFinish` → `WXLoginPlugin.onQRCodeLogin` → `UserApi.wxLogin`。输出就是普通的 `loginResult`（`accountType` 为 4），之后走上面流水线的第 3 步。

| 步骤 | 请求 | 说明 |
|---|---|---|
| 1 | `POST <UG>/user/wxLoginTicket` | 回 `data.ticket`，86 字符 |
| 2 | `GET https://open.weixin.qq.com/connect/sdk/qrconnect?appid=&noncestr=&timestamp=&scope=snsapi_userinfo&signature=` | 微信 OpenSDK 的 `OpenSdkGetQRCodeTask`。`signature = sha1("appid=…&noncestr=…&sdk_ticket=…&timestamp=…")`，`noncestr` 是 8 位随机串，`timestamp` 是秒。回 `{ errcode, uuid, appname, qrcode: { qrcodebase64 } }`；二维码编码的是 `https://open.weixin.qq.com/connect/confirm?uuid=…` |
| 3 | `GET https://long.open.weixin.qq.com/connect/l/qrconnect?f=json&uuid=…[&last=N]` | `OpenSdkNoopingTask` 的长轮询，服务器约 15 秒返回一次：`wx_errcode` 408 继续等、404 已扫码、405 已确认并带 `wx_code`、402 过期、403 取消、500 失败。`last` 是上一次的 `wx_errcode`，第一次不带 |
| 4 | `POST <UG>/user/wxLogin` | 表单 `deviceID`、`code`（就是 `wx_code`）、`channelID`，回 `loginResult` 的各个字段 |

- `<UG>`、`appID`、`appKey` 就是 `UpCmdXsdkConfig` 的 `url`、`id`、`key`，`UGSDKForCocos.doInitAndLogin` 原样交给 SDK。UG 的接口是 UTF-8 表单 POST，`ApiRequest.execute` 补上 `appID`、`timestamp`（秒）和 `sign`。`SignUtils.sign`：参数按 key 排序拼成 `k=v&`（空值和 `sign` 本身不算），接上 `secretKey=<appKey>`，取 MD5 转大写。回 `{ code, msg, data }`，`code` 为 0 才成功，2 是 token 失效。
- 微信 AppID（`wx6673…0f9f`，全文见 `packages/wechat-qr/src/login.ts` 的 `DEFAULT_WECHAT_APP_ID`；文档里打码了，GitHub 的 secret scanning 会把它当密钥报出来）不在 APK 里：SDK 初始化时 `/user/device/init` 下发的配置带 `wxAppID` 和 `wxLoginState`。包里把它作为默认值，`appId` 选项可以覆盖。
- `deviceID` 是 SDK 的 `ug_device_id`：拿不到 IMEI 的设备（Android 10 起）上就是一个随机 UUID 去掉连字符，首次生成后存起来。Web 控制台给**每个游戏账号**各存一个（`game_accounts.device_id`）：「扫码登录」（`POST /api/game/qr`）每次用 `newDeviceId()` 生成一个新的并新建账号行，不同账号互不共用；账号详情的「重新扫码登录」（`POST /api/game/accounts/:id/relogin`）则沿用该账号原有的 `device_id`，扫到另一个 SDK 用户时新建行并共享这个设备 id；不再写文件。
- `channelID` 来自清单的 `XSDK_CHANNEL_ID`，这个包的清单里没有，所以是 0。
- **更正**：早先写“只对模拟器开放”是错的。那句 `curr device is not simulator. no qrcode support.` 在 `PayFragment` 里，说的是扫码支付；登录面板的二维码按钮只看配置里的 `wxLoginState`。
- 字段叫 `qrcodebase64`，解出来是 **JPEG**（470×470 灰度，版本 6），不是 PNG。

2026-12-26 实测：第 1、2 步和一次长轮询先走通（`code=0`、`errcode=0`、15 秒后回 408）；随后真人扫码一次，整条链路走通：`/user/wxLogin` 回 `loginResult`，`UpCmdAppLogin → UpCmdLogin → UpCmdLateLogin → UpCmdIndex` 成功（`DownCmdLogin` 回的 `serverId` 是 `wxmini`，`flowType` 是 2）。不扫码时约 5 分钟后回 402。线上心跳仍未验证。

一个观察：扫码后微信发来的登录通知写的是「网站登录操作」，「登录网址」一栏是 APP。扫码打开的确认页是微信里的 H5 页 `connect/confirm`，推断微信按这个页面把它归为网站登录、按 AppID 的类型填了 APP；这与本库的实现无关，发出的请求和官方 SDK 的 `requireQRCode` 完全相同。这是推断，没有找到微信官方对这条文案的说明。

### 抖音登录为什么不能扫码（2026-12-28 结论）

抖音渠道**不能用网页扫码登录**，游戏里的抖音登录只有原生「抖音 App 内授权」一条路。

| 事实 | 证据 |
|---|---|
| App 端抖音登录是应用内授权 | `DouyinAppLoginPlugin.login()` → `DouYinOpenApi.authorize(scope="user_info", state="xsdk_douyin_auth")` → 抖音 App 回调 `authCode` → `UserApi.douyinAppLogin(deviceID, code, channelID)` → `POST <UG>/user/dyAppLogin`。`loginResult.accountType = 8`（`XSDKLoginType.DOUYIN_APP`），之后走正常 `UpCmdAppLogin` 链 |
| 另两条抖音登录也都需要一个授权 code | 抖音小游戏包（`isDouYin`）：`tt.login()` → `UpCmdDyMiniLogin { code }`；`android-dy` 包（小游戏转 App，`cloverEnv.channel = "android-dy"`）：原生 `MinigameTransferSDK` → `UpCmdDyMgAppLogin { code, username }`，响应 `{ openId, dyOpenId }`。客户端里 `DownCmdDyMiniLogin` / `DownCmdDyMgAppLogin` 都按 `setOpenId(openId)` 处理 |
| UG SDK 没有抖音扫码 ticket 接口 | `UserApi`（classes2.dex）只有 `/user/dyAppLogin`，没有类似微信 `/user/wxLoginTicket` 的端点；dex 里 `/user/*` 路径清单也没有 dy 的 ticket 端点。微信扫码靠的是 UG 的 `wxLoginTicket` → 微信 `qrconnect` → `wxLogin` 这条链，抖音没有对应物 |
| 线上配置：抖音 App 登录是开的，client_key 是移动应用 | 实测 `UpCmdXsdkConfig` → UG `/user/device/init`（随机 deviceID，无账号）：`douyinAppLoginState: 1`、`douyinAppClientKey: "aw9d9whq97yd5isd"`（`client_name` 雷霆战机集结，北京爱乐游）、`wxLoginState: 1`、`wxAppID: "wx6673…0f9f"`。开放平台 `open.douyin.com/aweme/v1/open/auth/info/v4/` 返回 `client_info.client_app_type: 1`（移动应用，非网站应用）、`scope_info.block_aweme_h5: true`、`scene_info.secure_path_only: true` |
| 网页扫码接口拒绝这个 client_key | `open.douyin.com/oauth/get_qrcode/`（PC 扫码页 `platform/oauth/pc/auth` 取二维码用的接口）带 `client_key=aw9d9whq97yd5isd` 实测回 `{"error_code":10015,"description":"应用类型错误，如将APP应用类型的client_key 用于网页应用"}`。抖音扫码 OAuth 只支持网站应用类型，游戏的 key 是移动应用类型，且 `block_aweme_h5: true` |
| 游戏侧 `UpCmdDyMgAppLogin` 本身只收 `code` | 字段只有 `{ protocolId: 483, code, username }`；`code` 只能由抖音 App SDK 用该移动应用 key 授权产生，网页扫码拿不到 |

- 附带说明：APK 资源 `assets/config.json` 里的 `douyin_key: aw9kphb36dd5pvs1` 是 OSDK/GB SDK 的另一套配置，不是 UG 用的那个（UG 线上下发的是 `aw9d9whq97yd5isd`）。
- 若以后要支持网页控制台登录抖音账号，需要官方给这个游戏开通「网站应用」类型的抖音开放平台应用（网页 client_key + app secret），并由服务端对接；当前的协议与 UG 配置里没有可行入口。

### 兑换码（`@ltzj/cdkey`）

兑换码在游戏里怎么用见上表；这个包只管把最新的码取回来。码由第三方整理后放在 RunJS 的公开项目「数据备份-ltzj」（`id` 为 `e73c35`，昵称「小灰灰」，2024-12-06 创建）里**手工维护**，不是官方数据源，地址和格式都可能变。包不依赖本仓库的其他包，也没有第三方依赖，只用 Web 标准的 `fetch` 和 `AbortSignal`；接口允许跨域，浏览器里可以直接调：2026-12-27 在控制台概览页的兑换码卡片里实测直连成功（26 个码，源 `updateTime` 2026/12/27）。

| 项 | 值 |
|---|---|
| 请求 | `GET https://runjs.work/transformer/project?id=e73c35`。不需要任何请求头，Node 自带的 `fetch` 就能通；响应带 `access-control-allow-origin: *`。2026-12-26 实测 145–274 ms，3.8 KB |
| 外层 | HTTP 200，JSON `{ code: 0, data: { projectId, title, js: { source }, changedAt, … } }`。项目的 JS 不是程序：`data.js.source` 是一段 JSON 文本，数据都在里面 |
| 内层 | `{ url, updateTime, rewardKeyMap, IDList, data: [{ c, r, e, t?, n? }] }` |
| 出错 | 项目不存在或不公开时**仍是 HTTP 200**，body 是 `{ code: 1, message: "项目不存在" }`。不带 `id` 请求时服务器不回（25 秒没有响应），所以客户端带超时（默认 10 秒） |

2026-12-26 读到 26 个码：8 个永久码，其余到期日从当天到 2027/01/31，3 个标了 `n`。

| 字段 | 含义 | 包里的字段 |
|---|---|---|
| `c` | 兑换码 | `code`（去掉首尾空白） |
| `r` | 奖励，下标对齐 `rewardKeyMap`（钻石、金币、体力、扫荡卡、银钥匙、金钥匙、爆弹、次级魔方）；空串表示没有这一项，所以 `["", "", "50", "10"]` 是体力×50、扫荡卡×10 | `rewards: { name, amount }[]`，空位略去 |
| `e` | 有效期：`永久`，或 `YYYY/MM/DD` | `expiry`：`permanent`、`text`（原文）、`date`（`YYYY-MM-DD`）、`endsAt` |
| `t` | 奖励表里放不下的内容，如 `6烈火,6圣光,6灰烬,6小矿石` | `note` |
| `n` | 数据源标的「新」 | `isNew` |
| `updateTime` | 维护者更新列表的日期，`YYYY/MM/DD` | `updatedAt` |
| `url` | 给人看的页面 `https://runjs.work/projects/e73c35` | `pageUrl` |
| `IDList` | 空数组，用途不明 | `idList`（原样保留） |

- **推断**：`e` 的日期按北京时间算，到期日当天仍有效，`endsAt` 是次日的 0 点（UTC+8）。依据只有一条：到期日等于读取当天（2026/12/26）的码还在列表里；数据源没有说明。
- 行是手写的，可选字段读得宽：没有 `r` 当作奖励未知；`e` 认不出（既不是 `永久` 也不是日期）就没有 `endsAt`，也永远不会被判为过期；`r` 里不是数字的项原样留在 `text`。只有缺 `c` 的行会报错——整个格式变了时应当立刻发现，而不是悄悄返回空列表。
- **不做条件请求**：RunJS 对 `If-None-Match` 会回 304，但 `fetch` 只要带上这个头就会自动加 `Cache-Control: no-cache`，RunJS 以它为准，总是回 200（见「踩过的坑」）。所以每次都取完整的 4 KB。

```ts
import { activeCdkeys, CdkeyClient, CdkeyError, fetchCdkeys, newCdkeys } from '@ltzj/cdkey';

const list = await fetchCdkeys();               // { codes, updatedAt, rewardKeys, pageUrl, idList, url, fetchedAt }
const usable = activeCdkeys(list.codes);        // 现在还能用的；expiredCdkeys 反过来，at 参数可指定时刻
const latest = newCdkeys(list.codes);           // 数据源标了 n 的

// 要换数据源、超时或中止时用客户端；fetch 可注入，测试不联网
const client = new CdkeyClient({ projectId: 'e73c35', timeoutMs: 5000 });
const other = await client.list({ signal: AbortSignal.timeout(3000) });

try {
  await fetchCdkeys();
} catch (err) {
  // CdkeyError.kind：network（没发出去 / 读到一半断开）、timeout、http（非 200）、
  //                 source（RunJS 的 code≠0，code 属性是它）、parse（不是约定的结构）
  if (err instanceof CdkeyError) console.log(err.kind, err.code, err.message);
}
```

## 风控相关（本库没有模拟的部分）

| 机制 | 位置 | 作用 |
|---|---|---|
| 心跳 `someData` | `NetConnectionCloverFront.addSomeData` → `M.getCurrent()` | 最近 5 次 `ns.n()` 的返回值。库用真实的 wasm 生成，不是伪造 |
| 心跳 `data1` / `head.data2` | `Comp007.getData()` / `getData2()` → `com.cocos.game.CloverUtils.get007Data` | 原生反作弊采集的数据。库没有原生层，发空数组 / 空串，与客户端未开采集时一致；服务器下发 `D007:1` 时功能层记一条警告并抛 `anticheat` 事件 |
| `ga` / `fp` | `CommonUtilsImpl.registerFunc` | 上报 22 个类的源码签名和战斗事件 |
| `gs` | `BattleData` | 提交整份战斗数据，配合 `battleMode` |

前面两行是 TP2（`com.tencent.tersafe2.TP2Sdk` → `TssSdk.getsdkantidata` → `libtersafe2.so`）的 native 采集：`getReportData()`（`data1`，不超过 1024 字节）和 `getReportData2()`（`data2`，不超过 128 字节），`CloverUtils` Base64 之后交给 JS。`D007` 只开关这一条。

`ga` / `fp` / `gs` 是另一条，在 wasm 里，没有开关，一直在调。`@ltzj/ns` 里有同一份 wasm，所以这一条可以按客户端的方式真调：`Features.telemetry`（`packages/features/src/telemetry.ts`）把它们封出来了。

### wasm 通道：`ga` / `fp` / `gs`

| 导出 | wasm 签名 | 调用处 | 传的东西 |
|---|---|---|---|
| `gs` | `(ptr, len, retptr, mode)`，无返回 | `BattleData` | 整份战斗数据 JSON + `battleMode` |
| `ga` | `(i32, i32)` | BattleMgr / StageMgr / DashMgr / Bomb / PlaneMgr / EntityMgr / BossMgr，以及 `CommonUtilsImpl.registerFunc` | 战斗事件 0–7、类签名 10001–10022 |
| `fp` | `(i32, i32)` | `CommonUtilsImpl.registerFunc(true)` | 同格式的第二张登记表（同样 10001–10022） |

`ga` 的战斗事件（编号从调用点读出来，含义是推断）：`0` BattleMgr 每帧 `ga(0, state)`、`1` StageMgr 每个 action `ga(1, dashNum>0?1:0)`、`2` DashMgr 冲刺结束、`3` Bomb 手动炸弹、`5` PlaneMgr 复活、`6` EntityMgr 清敌人、`7` BossMgr Boss 动作；`4` 没有调用点。对应 `BATTLE_EVENT`，`telemetry.event('bomb')` 之类。

`10001`–`10022` 是类签名：`getSign` 取类原型上每个 getter / setter / 方法的 `toString()`（含 `constructor`），按 UTF-16 码元做 `n = (n<<5) - n + c` 的 32 位滚动哈希（客户端的 `n &= n` 只是把值压成 int32）。所以它查的是**这些方法的源码文本有没有被改**，格式变了哈希就变。`telemetry.classSignature(prototype)` 是逐字移植，`registerSignatures('ga' | 'fp', [...])` 按 `10001 + i` 递进去。

**本库没有的东西**：那 22 个类的源码在游戏包里，不在这个仓库，所以库里不预置任何签名值——编一个是假的，会给出一条比不发更糟的信号。库里也没有实现战斗相关请求（`UpCmdPveGame1` / `UpCmdPveGameEnd` / `UpCmdPveGameCheck`），这些导出只封了封装与调用点，**没有接进任何请求**，跑普通脚本时 `calls` 一直是 0。

也就是说：单条请求（登录、拉数据、查询类）只依赖 `head` 和请求体本身；战斗结算类接口的校验在 wasm 内部，本库不覆盖。

## 指纹与节奏

服务器现在对库发出的请求不做任何校验：用 `fetch`、不带 `User-Agent`、节奏固定，一样返回 `success: true`。所以下面两层对**功能**没有影响，它们只影响“像不像真机”。其中**网络层（请求头与 TLS 指纹）是默认开的**，协议层不靠调用方记得打开；行为层（登录后的完整序列与抖动）仍然可选。

两层都是读代码读出来的，**没有用真机抓包核对过**，标「推断」的地方就是推断。2026-12-26 用默认传输发过一次 `UpCmdXsdkConfig`：TLS 握手通过，服务器照常回 `success: true`。

### 网络层：HTTP 与 TLS 指纹

客户端这一层是 Cocos 的原生 `XMLHttpRequest`：JS（`NetConnectionHttp.ts`）只 `setRequestHeader("content-type", …)`，其余由 `com.cocos.lib.CocosHttpURLConnection`（`classes2.dex`）转给 `java.net.HttpURLConnection`——HTTP/1.1、一个 keep-alive 连接、不协商 HTTP/2，TLS 用的是 Android 平台默认（10 以上是 Conscrypt）。

| 头 | 值 | 来源 |
|---|---|---|
| `Accept-Encoding` | `identity` | `CocosHttpURLConnection.createHttpURLConnection`，连之前就设上，所以游戏通道不压缩 |
| `content-type` | `application/octet-stream` | 游戏 JS，小写，照原样 |
| `Host` | 区服 url 的主机 | `HttpURLConnection` |
| `Connection` | `Keep-Alive` | `HttpURLConnection` |
| `User-Agent` | `Dalvik/2.1.0 (Linux; U; Android 13; 2201123C Build/TP1A.220624.014)` | 系统的 `http.agent` 属性 |

没有 `Accept`、`Accept-Language`、`Origin`：`HttpURLConnection` 一个都不加。**头的顺序是推断**（用户头按设置顺序在前，`Host`/`Connection`/`User-Agent`/`Content-Length` 由系统加在后面），没有抓包对照。

| 项 | 取值 |
|---|---|
| TLS | `TLSv1.2`..`TLSv1.3`，21 个套件，按 Conscrypt 的顺序（先是 TLS 1.3 的三个，再 ECDHE+AEAD，最后 CBC） |
| 组 | `X25519:P-256:P-384:P-521` |
| 签名算法 | `ECDSA+SHA256:…:RSA+SHA1`，11 个 |
| ALPN | 只 `http/1.1` |

**Node 做不到的地方**：`node:tls` 由 OpenSSL 决定 ClientHello 里扩展的**顺序**，所以这样握出来的 JA3 不会等于 Conscrypt 的 JA3；套件表、组、签名算法、TLS 版本、ALPN 这几项是对得上的。想要 JA3 完全一致得换 TLS 栈（`curl-impersonate` 之类，或自己发 ClientHello），本库没有做，`fingerprint.ts` 里也没有假装做了——`TlsFingerprint` 结构留在那儿，换栈时按它填即可。

实现：`packages/protocol/src/fingerprint.ts`（profile）、`transport-http1.ts`（用 `node:https` 发，保持头顺序、复用一个 socket）。`ProtocolClient` 不传 `fetch`/`transport` 时用的就是它；`fetch` 选项仍在，给测试和自带 `fetch` 的调用方（Web 控制台的测试就靠它注入假 fetch）。`ANDROID_DEVICES` 里有几款机型可换 `dalvikUserAgent`。

### 行为层：登录后的请求序列与节奏

`UILogin.startOwnAccountLogin` 把登录做成一条 pipeline，每步完了调 `pipelineFlow()`：

```
loadConfig → loadRemoteConfig → clearSingletonData → checkReview → checkHotUpdate
→ xSdkInitAndLogin（UpCmdXsdkConfig → UG SDK → UpCmdAppLogin）
→ doLogin（UpCmdLogin）
→ fetchPlayerDatas → checkPvpMatch → lateLogin → doIndex → checkInvite
→ loadClientData → loadClientDataNew → loadNoticeData
```

握手之后的游戏协议部分，按客户端发的顺序：

| 步骤 | 命令 | 通道 | 条件 |
|---|---|---|---|
| `fetchPlayerDatas` | `UpCmdGetClientVars` `key=RECOVER_BATTLE` | 前台 | 恒发 |
| | `UpCmdGetClientVars` `key=REPORT_CHEAT` | 前台 | 恒发 |
| | `UpCmdFriendList` | 前台 | 恒发 |
| | `UpCmdSoloTowerInfo` | 前台 | 恒发 |
| `checkPvpMatch` | `UpCmdPVPMatchCheck` | 前台 | `RECOVER_BATTLE` 的值解析出存档时**跳过**（`checkPvpMatch` 走的是重置分支） |
| `lateLogin` | `UpCmdLateLogin` | 登录 | 恒发，`secret` 给 WebSocket 用 |
| `doIndex` | `UpCmdIndex`（带 `head.data2`） | 前台 | 恒发 |
| `loadClientData` | `UpCmdGetClientVars` `key=CLIENT_DATA` | 前台 | 恒发 |
| | `UpCmdGetClientData` | 前台 | 上一条的 `value` 为空（长度 ≤ 2）时 |
| `loadClientDataNew` | `UpCmdGetClientVars` `key=CLIENT_DATA_KEY_NEW` | 前台 | 恒发 |

四个 key 的原文：`RecoverBattleData.ts` 的 `b = "RECOVER_BATTLE"`、`ReportCheatData.ts` 的 `p = "REPORT_CHEAT"`、`ClientData.ts` 的 `P = "CLIENT_DATA"`、`ClientDataNew.ts` 的 `clientVarKey = "CLIENT_DATA_KEY_NEW"`。`DownCmdGetClientVars` 的值在响应的 `value` 字段。`loadNoticeData` 是 CDN 上的 `cfg_news_news.json`，不进协议，对应 `Features.fetchNotices()`。

节奏：客户端发下一条是因为上一条回来了，间隔是 RTT 加加载耗时，不是常数。库里的 `Pacing` 在 `[min, max]` 里均匀取值，默认 80–260 ms（**这个范围是猜的**，没有测过真机的间隔）。`ClientPipeline` 打开这条序列，`Pacing` 换范围。

心跳**不加抖动**：客户端的 `setDoHeartbeat(true, 10, 30)` 就是固定 10 秒的定时器，抖动反而更不像它。

```ts
import { Pacing, seededRandom } from '@ltzj/features';

// 网络层已经是默认的（http1Transport）：这里不用传 transport
const protocol = new ProtocolClient({ ns });
const game = new Features({ protocol, ns, log, pipeline: { pacing: new Pacing({ minMs: 80, maxMs: 260 }) } });
const outcome = await game.loginWithXsdk(loginResult, { pipeline: true });   // 行为层：整条序列
console.log(outcome.pipeline?.steps);                                       // 每一步的命令、通道、等了多久
```

## 分层实现

依赖方向：`@ltzj/wechat-qr → @ltzj/features → @ltzj/protocol`，功能层直接调用 `@ltzj/ns`；`apps/web` 在这几层之上。协议层不依赖 ns 包，只要求传入结构相同的对象。扫码登录 `@ltzj/wechat-qr` 实现功能层的 `CredentialProvider`，Web 控制台通过 `Features.loginWith(provider)`（扫码）用它；它是唯一带第三方依赖的包（`jpeg-js` 解 JPEG、`jsqr` 读出二维码内容、`qrcode` 为终端重新编码，都是纯 JS）。兑换码 `@ltzj/cdkey` 与协议无关，不依赖任何包。

| 包 | 职责 |
|---|---|
| `@ltzj/ns` | wasm 加载器，包内自带 `ns.wasm`；`loadNs()` 无参可用，查找顺序：显式路径 → `$LTZJ_NS_WASM` → 包内副本 |
| `@ltzj/protocol` | 纯协议：目录、请求构造、加解密、两条连接的序号、串行传输、会话、服务器时钟、错误码；只暴露 `request / response / error` 事件；传输默认是 Android 的 HTTP/TLS 指纹（`fingerprint.ts` / `transport-http1.ts`） |
| `@ltzj/features` | 功能层：登录链路、登录后的完整请求序列与节奏（`ClientPipeline` / `Pacing`）、退出、心跳、公告、拉取角色数据、wasm 反作弊通道（`Telemetry` / `classSignature`）；日志（可插拔 logger、`[上行]`/`[下行]` 流量记录、脱敏、文件 sink） |
| `@ltzj/wechat-qr` | 扫码登录：UG 的 `wxLoginTicket` / `wxLogin`、微信 OpenSDK 的扫码 OAuth、终端里的二维码。`qrcode` 事件带上原始图片（Web 端直接渲染 `dataUrl`）和终端文本 |
| `@ltzj/cdkey` | 最新兑换码：`GET runjs.work/transformer/project?id=e73c35`，解出每个码的奖励、有效期、备注和「新」标记；`activeCdkeys` / `newCdkeys` / `findCdkey` 等筛选函数。取回与解析分开，`parseEnvelope` / `parseCdkeys` 可对保存下来的文本单独用 |

```ts
import { createLogger, consoleSink, Features, fileSink } from '@ltzj/features';
import { loadNs } from '@ltzj/ns';
import { ProtocolClient } from '@ltzj/protocol';

const log = createLogger({ sinks: [{ sink: consoleSink(), level: 'info' }, { sink: fileSink('ltzj.log'), level: 'debug' }] });
const ns = await loadNs();                       // 包内自带的 ns.wasm
const protocol = new ProtocolClient({ ns, zone: 3 });
const game = new Features({ protocol, ns, log });

await game.auth.maintainInfo();                  // 登录连接，cmdSequence 0
const { openId } = await game.auth.appLogin(loginResult);  // loginResult 来自 UG SDK
const session = await game.login({ openId });    // UpCmdLogin → uid/sid，随后自动起心跳
const index = await game.player.index();         // UpCmdIndex，带 head.data2
const notices = await game.fetchNotices();       // CDN 公告，不需要登录
game.logout();
```

扫码登录只需要多一个 `CredentialProvider`：

```ts
import { WeChatQrLogin } from '@ltzj/wechat-qr';

const config = await game.auth.xsdkConfig();     // { url, id, key }：UG SDK 的服务器、appID、appKey
const qr = new WeChatQrLogin({ ug: { baseUrl: config.url, appId: config.id, appKey: config.key }, log });
qr.on('qrcode', (code) => {                      // 终端打印 code.terminal；Web 端把 code.dataUrl 交给 <img>
  process.stderr.write(`${code.terminal}\n`);
});
qr.on('scanned', () => console.error('已扫码，请在手机上确认'));
const { openId, uid } = await game.loginWith(qr); // 等扫码确认 → loginResult → appLogin → login → lateLogin → index → 心跳
```

日志的级别：`error` 请求失败、心跳超时、传输错误；`warn` 服务器开启 `D007`、心跳被拒或漏响应；`info` 登录各步骤、心跳启停、公告条数；`debug` 每条请求与响应（脱敏后的明文）、`telemetry.ga` / `fp` / `gs`；`trace` 再加密文头。`sid`、`openId`、`token`、`secret`、`key`、`wxOpenID`、`password` 在进任何 sink 之前打码。外部日志库通过 `Sink` 接入。

wasm 的 `ga` / `fp` / `gs` 要自己发的时候：

```ts
game.telemetry.event('bomb');                      // ga(3, 0)，编号见 BATTLE_EVENT
game.telemetry.gs({ battleMode: 1 }, 1);           // 整份战斗数据 + battleMode
game.telemetry.registerSignatures('fp', sigs);     // 10001…，sigs 是 classSignature(prototype) 的真值
game.telemetry.calls;                             // { ga, fp, gs }，默认全是 0：库不自己调
```

### WebSocket 通道（未实现）

`NetConnectionPomelo` 用 `pomelo-creator-client` 连 `wss://…/p.u`，消息体是 `JSON.stringify(msg)` 再 `NetUtils.xorBytes`（用 `[len & 255, (len >> 8) & 255]` 或 `[len, 255 - len]` 逐字节异或），不经 `ns`。登录消息 `UpCmdLoginWS { secret, sessionGroup, realTimeBattleType }` 的 `secret` 来自 `DownCmdLateLogin`。这条通道的 12 条命令和字段在目录里，收发没有做。

## 文件

| 路径 | 作用 | git |
|---|---|---|
| `packages/ns/` | `@ltzj/ns`：wasm 加载器，`ns.wasm` 随包跟踪 | 跟踪 |
| `packages/protocol/` | `@ltzj/protocol`：纯协议层；`data/api.json` 是目录数据，`src/generated/command-names.ts` 是命令名与错误码名的联合类型 | 跟踪 |
| `packages/features/` | `@ltzj/features`：功能层与日志；`rewards.ts` / `unlock.ts` 是领取判定（真机 `RewardMgr` / `SystemUnlockMgr` 的规则），`src/generated/game-tables.ts` 是它读的配置表 | 跟踪 |
| `packages/wechat-qr/` | `@ltzj/wechat-qr`：扫码登录 | 跟踪 |
| `packages/cdkey/` | `@ltzj/cdkey`：最新兑换码，取自 RunJS 上的公开列表；`test/fixtures/project.json` 是 2026-12-26 的一份真实响应 | 跟踪 |
| `apps/web/` | `@ltzj/web`：Web 控制台（Hono API + React 单进程）：账号（注册/登录/长期会话）与 `admin`/`user` 角色，游戏接入（扫码登录、完整真机后登录序列、游戏账号上线/下线/移除、玩家快照与奖励查看/按判定领取、账号级 CDKEY 模块与服务端每 10 分钟维护的兑换码目录、账号战队模块：战队 BOSS 扫荡/每日与阶段奖励/捐献、逐星长阶：每日逐星信标与逐星补给、CDN 公告、版本），概览页兑换码卡片（浏览器直连 RunJS + `localStorage`）；72 个 `node --test` 测试；README 的「Web 服务」 | 跟踪 |
| `scripts/net/catalog.py` | 从主包和 `config/auto` 生成目录（JSON、TS 类型、表格） | 跟踪 |
| `scripts/config/` | 解码游戏的二进制配置表，提取领取判定要用的表，见 [claims.md](claims.md) | 跟踪 |
| `scripts/hotupdate/` | 应用线上热更（下载、校验、解包、解密），见 [hotupdate.md](hotupdate.md) | 跟踪 |
| `docs/api-catalog.md` | 目录表格 | 跟踪，勿手改 |
| `hot-update/`、`apps/web/data/`、`*.log` | 热更产物、SQLite 数据（账号与会话）、日志留档 | 忽略 |

## 版本升级后的 checklist

线上发版有两种，先分清是哪种：`node scripts/hotupdate/apply.mjs --check` 能对上线上 hash 就是热更；提示 `forceUpgrade` 或需要重装 APK 才走右边。

| 步骤 | 只是热更（脚本和资源变了） | 出了新 APK |
|---|---|---|
| 0 | `node scripts/hotupdate/apply.mjs` | 按 [decrypt.md](decrypt.md) 重新解包、解密，再把新的 wasm 复制到 `packages/ns/ns.wasm` |
| 1 | 看 `done: ok=N failed=0`、`MISMATCH`；`wasm … replaced` 表示包里换了 wasm，已自动写进 `packages/ns/` | XXTEA key 可能变：`jsc_all.py --only` 先试一个；`sha256sum packages/ns/ns.wasm` 和之前是否一致 |
| 2 | 目录已自动重建：`packages/protocol/data/api.json`、`command-names.ts`、`docs/api-catalog.md`，以及领取判定的配置表 `packages/features/src/generated/game-tables.ts`；`pnpm build` | `pnpm build`；要 APK 版的目录时 `python3 -I scripts/net/catalog.py --bundle … --auto …`，配置表 `node scripts/config/extract.mjs --bundle …` |
| 3 | `pnpm test`，再发一条 `UpCmdXsdkConfig` | 同左 |

## 踩过的坑

- **配置表是大端序**：`ConfigBase` 的 `DataView` 读取全都没传 `littleEndian`，按小端解析会得到乱码。
- **`zoneData` 按数组下标取**：`excel.zoneData[zoneIndex]`，下标 3 恰好是 `id = 3` 的正式服；`isOpt` 为真时走下标 1（运维服）。
- **请求体没有 body 级会话字段**：`RequestDataBase` 的 `sid, uid, reconnect, platform, crcVerify` 声明了但从不赋值，不上线路。早先的工具多发过，见上文。
- **序号按连接分两套**：早先的 `client.mjs` 对所有请求用同一个递增计数，发无需登录的接口也能通，但不是客户端的行为。
- **不带账号的请求不校验版本**：`UpCmdXsdkConfig`、`UpCmdMaintainInfo` 用旧版本号一样成功，所以错误 29 只会在登录后的请求上出现，排查版本问题时别拿它们当证据。
- **处理模块/响应字段是启发式的**：很多响应走请求回调而不是 `case X.DownCmdY:`，目录里这部分会显示 `—`。
- **UG 的二维码是 JPEG**：`qrcode.qrcodebase64` 解出来是 JPEG（470×470 灰度），不是字段名暗示的 PNG；`WXQRCodeFragment` 直接交给 `BitmapFactory`。
- **`jadx-*-all.jar` 的默认入口是图形界面**：命令行要显式写 `jadx.cli.JadxCLI`，否则无头环境下抛 `HeadlessException`。
- **微信 AppID 不在包里**：`wxae65…1ed0` 在主包里，但那是微信小游戏的；手游微信登录用的移动应用 AppID 只在 UG 的 `/user/device/init` 配置里。
- **`fetch` 带 `If-None-Match` 时会自带 `Cache-Control: no-cache`**：runjs.work 的接口用 curl 带 `If-None-Match` 能拿到 304，用 Node 的 `fetch` 带同一个 ETag 却总是 200。Fetch 规范规定，请求里出现条件请求头时附上 `Cache-Control: no-cache`，undici 照做；RunJS 见到它就不再按 ETag 判断（实测：只加 `Cache-Control: no-cache` 回 200，只加 `Pragma: no-cache` 仍是 304）。省不下这 4 KB，所以 `@ltzj/cdkey` 不做条件请求。
- **runjs.work 的错误也是 HTTP 200**：项目不存在时状态码不变，只有 body 里的 `code` 是 1；只看状态码会把它当成一份空数据。
