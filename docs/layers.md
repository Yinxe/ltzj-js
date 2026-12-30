# 分层与使用

依赖方向：`@ltzj/wechat-qr → @ltzj/features → @ltzj/protocol`，功能层直接调用 `@ltzj/ns`；`apps/web` 在这几层之上。协议层不依赖 ns 包，只要求传入结构相同的对象，所以能用桩测试。扫码登录 `@ltzj/wechat-qr` 实现功能层的 `CredentialProvider`，依赖三个纯 JS 的公开库（`jpeg-js`、`jsqr`、`qrcode`）；其余包运行时零依赖。`@ltzj/cdkey` 与游戏协议无关，也不依赖本仓库的其他包，可以单独拿去用。`apps/web` 的运行时依赖：hono、@hono/node-server、zod、nodemailer，以及 workspace 包 @ltzj/protocol、@ltzj/features、@ltzj/ns、@ltzj/wechat-qr；前端与构建工具的依赖全在 devDependencies 里（打包后只是静态文件；概览页的 `@ltzj/cdkey` 也由前端打包进去），见 [web.md](web.md)。

## 分层

| 层 | 做什么 | 不做什么 |
|---|---|---|
| `@ltzj/ns` | 加载 wasm，暴露 `d / e / ge / gs / ga / fp / n`，接口同游戏里的 `ns.ts`；`loadNs()` 无参可用 | — |
| `@ltzj/protocol` | 把一条请求构造对、加密、发出去、解密回来；两条连接各自的 `cmdSequence` 规则；串行队列；`uid/sid` 会话；服务器时间偏移；错误码名称；`request / response / error` 事件；默认就是 Android 的 HTTP/TLS 指纹传输 | 不知道任何命令的含义：哪条命令是握手、心跳由谁发，都在功能层；不假装 Node 能改 ClientHello 的扩展顺序（见 [api.md](api.md)） |
| `@ltzj/features` | 登录链路（`appLogin → login → lateLogin → index → 心跳`）、登录后完整请求序列与节奏（`ClientPipeline` / `Pacing`，需要显式打开）、退出、心跳、公告；wasm 反作弊通道的封装（`telemetry`，库不自己调）；日志 | 不模拟原生反作弊，不伪造 `data1` / `data2`；不预置 22 个类的签名（那些类不在本仓库） |
| `@ltzj/wechat-qr` | 扫码登录：向 UG 取 ticket、向微信取二维码并轮询、拿微信的 code 换 `loginResult`；终端里打印二维码，Web 端直接用原始图片（`dataUrl`） | 不发起扫码或确认，那是用户手机上的事 |
| `@ltzj/cdkey` | 最新兑换码：`GET runjs.work/transformer/project?id=e73c35`，解出每一行兑换码、奖励、有效期和「最新」标记；`activeCdkeys` 等筛选函数 | 不兑换（那是 `UpCmdCdKey`，属于协议层）；不保证数据源可用 |

## 使用示例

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
