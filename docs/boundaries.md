# 已知边界

- 登录之后的链路（`appLogin → login → lateLogin → index`）和扫码登录已在 2026-12-26 用真实账号扫码走通过一次，只有那一次。登录后完整请求序列（`ClientPipeline`：`UpCmdGetClientVars` ×4、`UpCmdFriendList`、`UpCmdSoloTowerInfo`、`UpCmdPVPMatchCheck`、`UpCmdGetClientData`）、主界面 `UpCmdMultiRequest` 批次（按真机 82 个调用点和条件）以及领取命令（`UpCmdGainReward` / `UpCmdGainActionAward` / `UpCmdSysmsgItem`、`UpCmdSoloTowerSweep` 与每日免费的 10 条）、账号 CDKEY 兑换（`UpCmdCdKey`）和战队相关命令（`UpCmdGuildInfo` / `UpCmdGuildDetail` / `UpCmdGuildBossInfo` / `UpCmdGuildBossSweep` / `UpCmdGainGuildBossReward` / `UpCmdGuildContribute`）按真机代码实现、只有桩测试，**没有**在线上逐一验证；Web 控制台的扫码登录与上线默认走这条完整序列。
- 默认的指纹传输只验证过一次：2026-12-26 发 `UpCmdXsdkConfig`，TLS 握手通过、服务器回 `success: true`。请求头的顺序是推断的，JA3 不一致（Node 改不了 ClientHello 的扩展顺序），详见 [api.md](api.md)「指纹与节奏」。
- 线上心跳没有长时间验证过：Web 控制台账号上线后每 10 秒发一次心跳，超时（30 秒无应答）自动掉线。
- 没做：重连/重发、WebSocket 通道，以及不在登录管线与主界面批次里的客户端请求（如聊天心跳的定时器、`UpCmdBestHistory`、每周优势装备刷新、抖音端专属请求）。主界面批次里除每日免费外的面板应答已存进快照但没有在详情页展示。
- 兑换码列表来自第三方（RunJS 项目「数据备份-ltzj」，手工维护），不是官方数据源：地址、格式都可能变，也可能停更；2026-12-26 实测可用，格式和推断见 [api.md](api.md)。
- 本库复刻的是客户端的协议行为：字段顺序、版本号、序号、串行发送、心跳节奏。网络层默认就按 Android 客户端的指纹发：请求头顺序、`Dalvik/…` 的 `User-Agent`、Conscrypt 形状的 TLS 参数（传 `fetch` 才换回平台 fetch）。登录后那一串请求与随机间隔是可选的（`ClientPipeline`；客户端本身发固定 10 秒心跳，所以心跳不加抖动）。这些依据都来自读代码，**没有和真机抓包对比过**，抖动的默认范围也是猜的。不伪造原生反作弊数据（`data1`、`head.data2`）。wasm 里的 `ga` / `fp` / `gs` 是真 wasm，封在 `Features.telemetry` 里但库里不自己调；那 22 个类的签名算不出来，因为类的源码在游戏包里。
