# 网络接口与协议（雷霆战机：集结）

游戏与服务器之间的全部接口、加解密方式，以及分层的实现：`packages/` 里的 `@ltzj/ns`（wasm）、`@ltzj/protocol`（纯协议）、`@ltzj/features`（功能层与日志），加命令行 `@ltzj/cli`。接口目录 `packages/protocol/data/api.json` / [api-catalog.md](api-catalog.md) 当前由**热更后的线上版本 1.33.1（`0af104ac`，buildVersion 13301）**生成；APK 自带的 1.30.5（`69b3e070`，buildVersion 13005）比它少 18 条命令、8 条命令字段不同，版本升级见 [hotupdate.md](hotupdate.md)。事实均为实测或从主包静态分析得出，推断处单独标注。

## 结论速览

| 项 | 值 |
|---|---|
| HTTP 主通道 | `POST <zone.url>`，正式服 `https://wxmini.jj5agame.com/p.f`，`content-type: application/octet-stream` |
| 命令数 | `NetCmdEnum`：500 个上行命令，498 个有对应的下行（`UpCmdRemovePlayer`=1000、`UpCmdRegCnt`=10000 没有），498 个对应到了请求类。APK 版 1.30.5 是 482 / 480 |
| WebSocket 通道 | Pomelo 客户端，`wss://wxmini-unit.jj5agame.com/p.u`，`NetCmdEnumWS` 12 个上行（多人塔、诅咒之战同步等） |
| 请求加密 | `JSON → ns.e()`；请求类继承 `PveGameRequestDataBase` 时用 `ns.ge()`（只有 `UpCmdPveGameEnd`、`UpCmdPveGameCheck`） |
| 响应解密 | `ns.d(responseBytes) → UTF-8 → JSON.parse` |
| 区服表 | `cfg_zone_data`，在 `config/auto` 合并配置里；共 31 个区服，`ZONE_RELEASE = 3` |
| 线上验证 | 2026-12-26 用 `UpCmdXsdkConfig`、`UpCmdMaintainInfo` 走通完整往返：HTTP 200，`ns.d` 解出 `success: true`。这两条不带账号的请求服务器不做版本校验，13005 和 13301 结果相同。无会话发 `UpCmdIndex` 回 `state 50 会话参数错误` |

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
- `UpCmdMultiRequest` 把多个请求的 data 放进 `requests` 数组一次发出，响应在 `responses[]` 里按 `cmdId` 对应。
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

## 登录、退出、公告、扫码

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
| 扫码登录 | 不在游戏协议里，在原生 UG SDK 里：`com.game.sdk.ui.activities.fragments.WXQRCodeFragment`，微信 OAuth 扫码（从字符串推断，未反编译确认），只对模拟器开放，输出同样是 `loginResult`。逆向 SDK 的流程之前做不出来，功能层留了 `CredentialProvider` 接口给后续的扫码包 |

其他登录变体都在 `UILogin.ts`：`UpCmdOwnLogin { account }`、`UpCmdWxMiniLogin { code }`、`UpCmdZfbMiniLogin`、`UpCmdDyMiniLogin`、`UpCmdDyMgAppLogin { code }`，响应都含 `openId`。`UpCmdOwnLogin` 在正式服是否放行没有验证。

## 风控相关（本库没有模拟的部分）

| 机制 | 位置 | 作用 |
|---|---|---|
| 心跳 `someData` | `NetConnectionCloverFront.addSomeData` → `M.getCurrent()` | 最近 5 次 `ns.n()` 的返回值。库用真实的 wasm 生成，不是伪造 |
| 心跳 `data1` / `head.data2` | `Comp007.getData()` / `getData2()` → `com.cocos.game.CloverUtils.get007Data` | 原生反作弊采集的数据。库没有原生层，发空数组 / 空串，与客户端未开采集时一致；服务器下发 `D007:1` 时功能层记一条警告并抛 `anticheat` 事件 |
| `ga` / `fp` | `CommonUtilsImpl.registerFunc` | 上报 22 个类的源码签名和战斗事件 |
| `gs` | `BattleData` | 提交整份战斗数据，配合 `battleMode` |

也就是说：单条请求（登录、拉数据、查询类）只依赖 `head` 和请求体本身；战斗结算类接口的校验在 wasm 内部，本库不覆盖。

## 分层实现

依赖方向：`@ltzj/cli → @ltzj/features → @ltzj/protocol`，功能层直接调用 `@ltzj/ns`。协议层不依赖 ns 包，只要求传入结构相同的对象。

| 包 | 职责 |
|---|---|
| `@ltzj/ns` | wasm 加载器，包内自带 `ns.wasm`；`loadNs()` 无参可用，查找顺序：显式路径 → `$LTZJ_NS_WASM` → 包内副本 |
| `@ltzj/protocol` | 纯协议：目录、请求构造、加解密、两条连接的序号、串行传输、会话、服务器时钟、错误码；只暴露 `request / response / error` 事件 |
| `@ltzj/features` | 功能层：登录链路、退出、心跳、公告、拉取角色数据；日志（可插拔 logger、`[上行]`/`[下行]` 流量记录、脱敏、文件 sink） |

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

日志的级别：`error` 请求失败、心跳超时、传输错误；`warn` 服务器开启 `D007`、心跳被拒或漏响应；`info` 登录各步骤、心跳启停、公告条数；`debug` 每条请求与响应（脱敏后的明文）；`trace` 再加密文头。`sid`、`openId`、`token`、`secret`、`key`、`wxOpenID`、`password` 在进任何 sink 之前打码。外部日志库通过 `Sink` 接入。

## 命令行

`apps/cli`（`@ltzj/cli`），Node ≥ 22.18（实测 v24.21.0）。运行时零依赖，构建只需要 `typescript` 和 `@types/node`：

```bash
pnpm install && pnpm build                 # 构建四个包
pnpm test                                  # ns、protocol、features、cli 的测试
B="node apps/cli/dist/index.js"            # 也可以 pnpm cli …
$B selftest                                # 离线：ns 自检、请求布局、加密
$B zones                                   # 区服表
$B cmds Shop                               # 按关键字列命令：id、请求类、字段
$B show UpCmdBuy                           # 一条命令的完整字段与默认值（JSON）
$B send UpCmdXsdkConfig                    # 登录连接上的命令，cmdSequence 0
$B send UpCmdBuy shopIndex=3 --dry-run     # 只构造、加密，不发送
$B send UpCmdXsdkConfig --verbose          # stderr 上看 [上行]/[下行]，敏感字段打码
$B send UpCmdMaintainInfo --build-version 13005           # 临时换掉 head.cmdVersion
$B send 11 --zone 12 --url http://127.0.0.1:18080/p.f     # 可按 id 指定、可换区服或地址
$B app-login --result '{"uid":"…","token":"…"}'           # UpCmdAppLogin，openId 存进会话
$B login --open-id <openId>                # UpCmdLogin，uid/sid 存进会话
$B send UpCmdIndex                         # 用会话里的 openId 重新握手，再按前台连接发送
$B heartbeat --seconds 30                  # 每 10 秒一次心跳
$B logout
$B notices --text                          # CDN 公告；--channel N 过滤渠道，--all 不过滤
$B decrypt response.bin                    # 解密一份抓包得到的响应体
```

- 字段用 `key=value` 给，值能按 JSON 解析就按 JSON（`sdTargetData='{"a":1}'`）；复杂请求可用 `--json '{…}'`。没给的字段：类里有字面量默认值的用默认值，`void 0` 的不发送。
- 路由：客户端走登录连接的命令（`UpCmdXsdkConfig`、`UpCmdMaintainInfo`、`UpCmdAppLogin`、`UpCmdLateLogin` 等）自动走登录连接；其余命令有会话时先用 `openId` 握手再走前台连接，没有会话时仍按登录连接发出以便探测（会有一条说明）。`--channel login|front` 可强制。
- 标准输出只有结果（JSON），状态行和日志在 stderr。`--quiet` 只留结果；`--log-level`、`--verbose`、`--log FILE`（另写一份 debug 级 JSON 行）、`--no-redact` 控制日志。
- 会话文件默认是当前目录的 `.ltzj-session.json`（权限 0600，已加入 `.gitignore`，里面是 `uid/sid/openId`，不要提交），`--state FILE` 换位置，`--no-state` 不读写。
- `--save-raw FILE` 保存解密前的响应字节，`decrypt` 子命令可以再解一次。`--seq N` 手动指定 `cmdSequence`（此时不自动握手）。
- 退出码：0 成功，2 服务器返回失败（`success` 为假或 `state` 非 0）或心跳超时，1 其他错误。

### WebSocket 通道（未实现）

`NetConnectionPomelo` 用 `pomelo-creator-client` 连 `wss://…/p.u`，消息体是 `JSON.stringify(msg)` 再 `NetUtils.xorBytes`（用 `[len & 255, (len >> 8) & 255]` 或 `[len, 255 - len]` 逐字节异或），不经 `ns`。登录消息 `UpCmdLoginWS { secret, sessionGroup, realTimeBattleType }` 的 `secret` 来自 `DownCmdLateLogin`。这条通道的 12 条命令和字段在目录里，收发没有做。

## 文件

| 路径 | 作用 | git |
|---|---|---|
| `packages/ns/` | `@ltzj/ns`：wasm 加载器，`ns.wasm` 随包跟踪 | 跟踪 |
| `packages/protocol/` | `@ltzj/protocol`：纯协议层；`data/api.json` 是目录数据，`src/generated/command-names.ts` 是命令名与错误码名的联合类型 | 跟踪 |
| `packages/features/` | `@ltzj/features`：功能层与日志 | 跟踪 |
| `apps/cli/` | `@ltzj/cli`：命令行 | 跟踪 |
| `scripts/net/catalog.py` | 从主包和 `config/auto` 生成目录（JSON、TS 类型、表格） | 跟踪 |
| `scripts/hotupdate/` | 应用线上热更（下载、校验、解包、解密），见 [hotupdate.md](hotupdate.md) | 跟踪 |
| `docs/api-catalog.md` | 目录表格 | 跟踪，勿手改 |
| `hot-update/`、`.ltzj-session.json`、`*.log` | 热更产物、客户端会话、日志留档 | 忽略 |

## 版本升级后的 checklist

线上发版有两种，先分清是哪种：`node scripts/hotupdate/apply.mjs --check` 能对上线上 hash 就是热更；提示 `forceUpgrade` 或需要重装 APK 才走右边。

| 步骤 | 只是热更（脚本和资源变了） | 出了新 APK |
|---|---|---|
| 0 | `node scripts/hotupdate/apply.mjs` | 按 [decrypt.md](decrypt.md) 重新解包、解密，再把新的 wasm 复制到 `packages/ns/ns.wasm` |
| 1 | 看 `done: ok=N failed=0`、`MISMATCH`；`wasm … replaced` 表示包里换了 wasm，已自动写进 `packages/ns/` | XXTEA key 可能变：`jsc_all.py --only` 先试一个；`sha256sum packages/ns/ns.wasm` 和之前是否一致 |
| 2 | 目录已自动重建：`packages/protocol/data/api.json`、`command-names.ts`、`docs/api-catalog.md`；`pnpm build` | `pnpm build`；要 APK 版的目录时 `python3 -I scripts/net/catalog.py --bundle … --auto …` |
| 3 | `pnpm test`，再发一条 `UpCmdXsdkConfig` | 同左 |

## 踩过的坑

- **配置表是大端序**：`ConfigBase` 的 `DataView` 读取全都没传 `littleEndian`，按小端解析会得到乱码。
- **`zoneData` 按数组下标取**：`excel.zoneData[zoneIndex]`，下标 3 恰好是 `id = 3` 的正式服；`isOpt` 为真时走下标 1（运维服）。
- **请求体没有 body 级会话字段**：`RequestDataBase` 的 `sid, uid, reconnect, platform, crcVerify` 声明了但从不赋值，不上线路。早先的工具多发过，见上文。
- **序号按连接分两套**：早先的 `client.mjs` 对所有请求用同一个递增计数，发无需登录的接口也能通，但不是客户端的行为。
- **不带账号的请求不校验版本**：`UpCmdXsdkConfig`、`UpCmdMaintainInfo` 用旧版本号一样成功，所以错误 29 只会在登录后的请求上出现，排查版本问题时别拿它们当证据。
- **处理模块/响应字段是启发式的**：很多响应走请求回调而不是 `case X.DownCmdY:`，目录里这部分会显示 `—`。
