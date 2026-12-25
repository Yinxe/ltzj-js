# 网络接口与协议（雷霆战机：集结）

游戏与服务器之间的全部接口、加解密方式，以及一个能发请求、解响应的命令行客户端。接口目录 `docs/api.json` / [api-catalog.md](api-catalog.md) 当前由**热更后的线上版本 1.33.1（`0af104ac`，buildVersion 13301）**生成；APK 自带的 1.30.5（`69b3e070`，buildVersion 13005）比它少 18 条命令、8 条命令字段不同，版本升级见 [hotupdate.md](hotupdate.md)。事实均为实测或从主包静态分析得出，推断处单独标注。

## 结论速览

| 项 | 值 |
|---|---|
| HTTP 主通道 | `POST <zone.url>`，正式服 `https://wxmini.jj5agame.com/p.f`，`content-type: application/octet-stream` |
| 命令数 | `NetCmdEnum`：500 个上行命令，498 个有对应的下行（`UpCmdRemovePlayer`=1000、`UpCmdRegCnt`=10000 没有），498 个对应到了请求类。APK 版 1.30.5 是 482 / 480 |
| WebSocket 通道 | Pomelo 客户端，`wss://wxmini-unit.jj5agame.com/p.u`，`NetCmdEnumWS` 12 个上行（多人塔、诅咒之战同步等） |
| 请求加密 | `JSON → ns.e()`；请求类继承 `PveGameRequestDataBase` 时用 `ns.ge()`（只有 `UpCmdPveGameEnd`、`UpCmdPveGameCheck`） |
| 响应解密 | `ns.d(responseBytes) → UTF-8 → JSON.parse` |
| 区服表 | `cfg_zone_data`，在 `config/auto` 合并配置里；共 31 个区服，`ZONE_RELEASE = 3` |
| 线上验证 | 2026-12-26 用 `UpCmdXsdkConfig`、`UpCmdMaintainInfo` 走通完整往返：HTTP 200，`ns.d` 解出 `success: true`。这两条不带账号的请求服务器不做版本校验，13005 和 13301 结果相同 |

## 请求

一条请求就是一个 `RequestDataBase` 子类实例的 `JSON.stringify`，键顺序等于游戏里的赋值顺序：

```json
{
  "head": {
    "cmdDataSplitLength": 0, "cmdId": 261, "cmdLength": 0, "cmdSequence": 1,
    "cmdVersion": 13301, "headVersion": 0, "timestamp": 1798229144323,
    "crcVerify": 0, "platform": 0, "reconnect": false, "sid": "", "uid": "", "os": "Android"
  },
  "sid": "", "uid": "", "reconnect": false, "platform": 0, "crcVerify": 0,
  "…请求类自己的字段，undefined 的不出现…"
}
```

| 字段 | 来源（`RequestDataBase.doCreate`） | 说明 |
|---|---|---|
| `head.cmdId` | 请求类的 `protocolId` | 命令 ID，见目录 |
| `head.cmdVersion` | `Common.buildVersion` | APK 版 13005，热更后 13301；服务器嫌低回 `ClientVersionTooLow`(29)，客户端 `MaintainMgr` 弹「客户端版本过低」并重启 |
| `head.headVersion` | `NetConstant.CLIENT_REQUEST_HEAD_VERSION` | 0 |
| `head.timestamp` | `TimeTool.currentTime` | `Date.now()`，同步过服务器时间后加偏移 |
| `head.cmdSequence` | `NetRequestClover.init` | 每条请求 +1；`UpCmdLogin` 为 0 |
| `head.sid` / `head.uid` | `RequestDataBase.sid/uid` 静态值 | 登录前空串，登录后填 `DownCmdLogin` 返回值 |
| `head.platform` | `PlatformType.Android` | 0 |
| `head.os` | `sys.os` | `"Android"` |
| `head.crcVerify` / `cmdLength` / `cmdDataSplitLength` | 常量 | 全 0，客户端从不计算 |
| `head.data2` | `Comp007.getData2()` | 只在 `UpCmdIndex`（每次启动的第一次）、`UpCmdPveGame1`、`UpCmdPveGameEnd` 附带。只有服务器在刷新标志里下发 `D007=1` 后才是原生反作弊数据，否则是空串 |

- `SimpleRequestData` 的子类（`BaseProtocols.ts`、各 `*Protocol.ts`、WS 命令）把 `protocolId` 当实例属性，会一起被序列化。
- 同一个请求类可以改 `head.cmdId` 复用，例如 `UpCmdTriathlonExpeditionEndless*` 用的是 `UpCmdExpeditionEndless*` 的类。目录里的 `reusedBy` 记录了这些。
- `UpCmdMultiRequest` 把多个请求的 data 放进 `requests` 数组一次发出，响应在 `responses[]` 里按 `cmdId` 对应。
- `UpCmdUpdateBlackList`、`UpCmdMultiTowerGuideReward` 只出现在枚举里，客户端没有发它们的代码。

## 响应

```json
{
  "head": {
    "headVersion": 1, "cmdId": 1261, "cmdVersion": 4, "cmdLength": 0, "cmdSequence": 31062,
    "timestamp": 1798229144604, "cmdDataSplitLength": 0,
    "success": true, "state": 0, "msg": "操作成功", "gain": "", "properties": "", "refresh": 0, "crcVerify": 0
  },
  "url": "https://ugsrv.jj5agame.com", "id": "2", "key": "…"
}
```

- 业务字段与 `head` 平级，没有 `data` 包一层（代码里的 `response.data` 是整个 JSON 对象）。
- 成功判定：`head.success === true` 且 `head.state === 0`。`state` 是 `NetErrorCode`（目录末尾有表），`msg` 是提示文案。
- `gain`、`properties`、`refresh`、`extensions` 是通用的资源变更与刷新指令，由 `NetHandleCloverImpl` 解释（例如 `refresh` 里的 `D007` 控制反作弊采集开关）。
- 非 2xx 状态码或解密失败，客户端按网络异常/重连处理，没有额外的错误体格式。

## 登录链路（Android 官方包，`cloverEnv.channel = "android-official"`）

1. `UpCmdXsdkConfig` → `{ url, id, key }`，任何客户端启动都会先发，不需要账号。
2. 原生 XSDK 登录（`ugsrv.jj5agame.com`）得到 `loginResult { uid, name, loginName, accountType, token, newAccount, wxOpenID }`。
3. `UpCmdAppLogin`（`AppLoginRequestData`：`xsdkChannel, xsdkUid, loginId, loginName, loginType, token, newAccount, wxOpenID, username, channel`）→ 返回 `openId`。
4. `UpCmdLogin`（`LoginRequestData`：`openId, flowType, paymentType, paymentChannel`；App 上 `paymentType = cloverEnv.channel`，`paymentChannel = "Android"`）→ 返回 `uid, sid, serverId, flowType, miniGameOpenId, registered, unionId, limit, playerReturnBaseData`。
5. `UpCmdIndex` 拉全量玩家数据（`playerPo, equips, items, equipSkins, zhanli, …`）；`UpCmdLateLogin` 返回 WebSocket 通道要用的 `secret`。

其他登录变体都在 `UILogin.ts`：`UpCmdOwnLogin { account }`、`UpCmdWxMiniLogin { code }`、`UpCmdZfbMiniLogin`、`UpCmdDyMiniLogin`、`UpCmdDyMgAppLogin { code }`，响应都含 `openId`。`UpCmdOwnLogin` 在正式服是否放行没有验证。

## 风控相关（客户端没有模拟的部分）

| 机制 | 位置 | 作用 |
|---|---|---|
| 心跳 `someData` | `NetConnectionCloverFront.addSomeData` → `M.getCurrent()` | 最近 5 次 `ns.n()` 的返回值（`EA.ts` 用它做属性混淆的种子），服务器可据此校验 wasm 状态 |
| 心跳 `data1` | `Comp007.getData()` | 原生反作弊周期采集的数据 |
| `ga` / `fp` | `CommonUtilsImpl.registerFunc` | 上报 22 个类的源码签名和战斗事件 |
| `gs` | `BattleData` | 提交整份战斗数据，配合 `battleMode` |

也就是说：单条请求（登录、拉数据、查询类）只依赖 `head` 和请求体本身；战斗结算类接口的校验在 wasm 内部，本工具不覆盖。

## 客户端

`scripts/net/client.mjs`，Node ≥ 18（实测 v24.21.0）。依赖 `apk-decrypt/wasm/ns.wasm`（解密步骤产出，热更没有换它）和 `docs/api.json`：

```bash
python3 -I scripts/decrypt/jsc_all.py apk-extract --out apk-decrypt   # 产出 wasm 与 APK 版主包
node scripts/hotupdate/apply.mjs                                       # 应用线上热更，并重建 docs/api.json（见 hotupdate.md）
python3 -I scripts/net/catalog.py                                      # 只重建目录：默认用热更后的主包，--bundle/--auto 可指回 APK 版
node scripts/net/client.mjs selftest                                    # 离线：请求头布局、魔数、密文长度
```

```bash
B="node scripts/net/client.mjs"
$B zones                                   # 区服表
$B cmds Shop                               # 按关键字列命令：id、请求类、字段
$B show UpCmdBuy                           # 一条命令的完整字段与默认值（JSON）
$B send UpCmdXsdkConfig                    # 发送并打印解密后的响应
$B send UpCmdBuy shopIndex=3 --dry-run     # 只构造、加密，不发送
$B login --open-id <openId>                # 发 UpCmdLogin，成功后把 uid/sid 存进会话
$B send UpCmdIndex                         # 自动带上会话里的 uid/sid，seq 递增
$B send 11 --zone 12 --url http://127.0.0.1:18080/p.f   # 可按 id 指定、可换区服或地址
$B send UpCmdMaintainInfo --build-version 13005           # 临时换掉 head.cmdVersion（默认取目录里的）
$B decrypt response.bin                    # 解密一份抓包得到的响应体
```

- 字段用 `key=value` 给，值能按 JSON 解析就按 JSON（`sdTargetData='{"a":1}'`）；复杂请求可用 `--json '{…}'`。没给的字段：类里有字面量默认值的用默认值，`void 0` 的不发送。
- 会话文件默认是仓库根目录的 `.ltzj-session.json`（已加入 `.gitignore`，里面是 `uid/sid`，不要提交），`--state FILE` 换位置，`--no-state` 不读写。
- `--save-raw FILE` 保存解密前的响应字节，`decrypt` 子命令可以再解一次。
- 退出码：0 成功，2 服务器返回失败（`success` 为假或 `state` 非 0），1 其他错误。

### WebSocket 通道（未实现）

`NetConnectionPomelo` 用 `pomelo-creator-client` 连 `wss://…/p.u`，消息体是 `JSON.stringify(msg)` 再 `NetUtils.xorBytes`（用 `[len & 255, (len >> 8) & 255]` 或 `[len, 255 - len]` 逐字节异或），不经 `ns`。登录消息 `UpCmdLoginWS { secret, sessionGroup, realTimeBattleType }` 的 `secret` 来自 `DownCmdLateLogin`。这条通道的 12 条命令和字段在目录里，收发没有做。

## 文件

| 路径 | 作用 | git |
|---|---|---|
| `scripts/net/catalog.py` | 从主包和 `config/auto` 生成接口目录 | 跟踪 |
| `scripts/net/client.mjs` | 构造请求、`ns` 加解密、发送、会话 | 跟踪 |
| `scripts/hotupdate/` | 应用线上热更（下载、校验、解包、解密），见 [hotupdate.md](hotupdate.md) | 跟踪 |
| `docs/api.json` | 目录数据：命令、字段、默认值、区服、响应字段、错误码 | 跟踪 |
| `docs/api-catalog.md` | 目录表格 | 跟踪，勿手改 |
| `hot-update/`、`.ltzj-session.json` | 热更产物、客户端会话 | 忽略 |

## 版本升级后的 checklist

线上发版有两种，先分清是哪种：`node scripts/hotupdate/apply.mjs --check` 能对上线上 hash 就是热更；提示 `forceUpgrade` 或需要重装 APK 才走右边。

| 步骤 | 只是热更（脚本和资源变了） | 出了新 APK |
|---|---|---|
| 0 | `node scripts/hotupdate/apply.mjs` | 按 [decrypt.md](decrypt.md) 重新解包、解密 |
| 1 | 看 `done: ok=N failed=0`、`MISMATCH`、有没有 `wasm … is in the package` | XXTEA key 可能变：`jsc_all.py --only` 先试一个 |
| 2 | 目录已自动重建；`catalog.py` 默认跟着 `hot-update/current.json` 走 | `python3 -I scripts/net/catalog.py --bundle … --auto …` |
| 3 | `node scripts/net/client.mjs selftest`，再发一条 `UpCmdXsdkConfig` | 同左 |
| 4 | 服务器回 `DecryptError`(2) 说明 wasm 换了：过 `ns.mjs` 自检 | 同左 |

## 踩过的坑

- **配置表是大端序**：`ConfigBase` 的 `DataView` 读取全都没传 `littleEndian`，按小端解析会得到乱码。
- **`zoneData` 按数组下标取**：`excel.zoneData[zoneIndex]`，下标 3 恰好是 `id = 3` 的正式服；`isOpt` 为真时走下标 1（运维服）。
- **`cmdSequence` 服务器会不会校验没有验证**：只实测过单条请求。
- **不带账号的请求不校验版本**：`UpCmdXsdkConfig`、`UpCmdMaintainInfo` 用旧版本号一样成功，所以错误 29 只会在登录后的请求上出现，排查版本问题时别拿它们当证据。
- **处理模块/响应字段是启发式的**：很多响应走请求回调而不是 `case X.DownCmdY:`，目录里这部分会显示 `—`。
