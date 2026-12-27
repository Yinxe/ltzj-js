# 解密与复现笔记（雷霆战机：集结 v1.30.5）

从 APK 到可读的游戏 JS，以及在 Node 里调用 `ns` wasm 的最短路径。事实均为 v1.30.5 实测，推断处单独标注。

## 结论速览

| 项 | 值 |
|---|---|
| APK | `apks/雷霆战机：集结_1.30.5.apk`，1,231,995,774 字节；包名 `com.a5game.ltzj.jj`，versionCode 13005 |
| 引擎 | Cocos Creator 3.8.8，`cc.config.*.json` 里 `encrypted: true` |
| 脚本加密 | XXTEA，密钥 `fdL/X2CBpMD7P8i4`（arm64 `libcocos.so` VA `0x2a0a31`） |
| `.jsc` 数量 | 155 个：153 个空壳 bundle（约 600–708 字节）、`internal`（8 KB）、`main`（12.1 MB） |
| 核心 JS | `apk-decrypt/assets/assets/main/index.a4fb4.js`，12,139,699 字节，7,491 行，3736 个模块 |
| wasm | `ns` 模块（Rust 包 `wasm_encrypt`），429,981 字节，sha256 `8b400b2094161d0700f8a9a0a6213f962262f49f137d776663cdad3aeb804a7e` |

## 环境

`unzip`、`python3`（只用标准库）、Node.js ≥ 22.18（实测 v24.21.0）。`@ltzj/ns`、`@ltzj/protocol`、`@ltzj/features` 运行时零依赖，`@ltzj/wechat-qr` 带三个纯 JS 依赖；`pnpm install` 装这些和 `typescript`、`@types/node`。看 dex 另外需要 jadx 和 Java（见第 4 步）。

Python 脚本一律用 `python3 -I` 运行，且不要在 `apk-extract/` 里执行解释器：解包内容是不可信数据。

## 复现步骤

### 1. 解包

```bash
mkdir -p apk-extract
unzip -q "apks/雷霆战机：集结_1.30.5.apk" -d apk-extract/
```

得到 42,458 个文件，约 2.5 GB。

### 2. 解密

```bash
python3 -I scripts/decrypt/jsc_all.py apk-extract --out apk-decrypt
```

输出末尾应是：

```
done: ok=155 failed=0 modules=4046
wasm: assets/assets/resources/native/07/076d9b02-40fb-4e8c-adab-b6458c16c5a2.97e86.bin -> wasm/ns.wasm (429981 bytes)
```

- `.jsc` 按相对路径变成 `.js`（`apk-extract/` → `apk-decrypt/`）。主包约 30 秒，其余瞬间完成。
- `modules` 是 `System.register(` 的出现次数：每个空壳 2 次（模块 + 外壳），`internal` 3 次，`main` 3737 次（3736 个模块 + 1 个外壳）。
- wasm 只在全量模式下复制；用 `--only` 试解单个文件时不会。

### 3. 调用 wasm

加载器是 `packages/ns`（`@ltzj/ns`），包内自带一份 `ns.wasm`（就是这一步产出的那个文件，已跟踪在 git 里），所以日常使用不必先解包：

```bash
pnpm install && pnpm build
pnpm --filter @ltzj/ns exec node --input-type=module -e "import { formatSelfCheck, selfCheck } from './dist/index.js'; console.log(formatSelfCheck(await selfCheck()))"
```

自检输出（路径、时间戳和密文长度以外的内容应逐行一致），退出码 0：

```
wasm     .../packages/ns/ns.wasm
         429981 bytes, sha256 8b400b2094161d0700f8a9a0a6213f962262f49f137d776663cdad3aeb804a7e
e          ok   262 bytes for "{}"; ciphertext differs per call and per instance
size       ok   2 byte input -> 262 bytes, 414 byte input -> 671 bytes
ge         ok   same length as e for "{}"
n gs ga fp ok   no error
e again    ok   still 262 bytes after the calls above
d          ok   rejects an e() ciphertext (2); it decrypts server responses, and this check has none
head layout   ok   {"head":{…}}
magic         ok   LTZJ
size          ok   214 plain → 474 cipher
pve uses ge   ok   1798 plain → 2058 cipher
build version  13301 (client 1.33.1)
```

在程序里调用：

```js
import { loadNs } from '@ltzj/ns';

const ns = await loadNs(); // 包内自带的 ns.wasm；可以传路径，或设环境变量 LTZJ_NS_WASM
const cipher = ns.e(new TextEncoder().encode(JSON.stringify(data))); // Uint8Array
```

第 2 步仍然会把 wasm 复制到 `apk-decrypt/wasm/ns.wasm`，那是换新 APK 时的来源：把它复制到 `packages/ns/ns.wasm`，`@ltzj/ns` 就用上了新版本。

### 4. 原生代码（dex）

游戏逻辑在 `.jsc` 里；登录 SDK（UG）、微信 OpenSDK、反作弊的 Java 桥在 dex 里。用 jadx 反编译成 Java：

```bash
R=$PWD
JAR=/home/yinxin/tools/jadx/lib/jadx-1.5.7-all.jar     # 仓库外；从 GitHub Releases 下载，经 gh-proxy.com 镜像
java -cp "$JAR" jadx.cli.JadxCLI -d "$R/apk-jadx/classes2" --no-res -j 4 --show-bad-code "$R/apk-extract/classes2.dex"
```

- `jadx-*-all.jar` 的默认入口是图形界面，命令行必须显式写 `jadx.cli.JadxCLI`，否则无头环境下抛 `HeadlessException`。
- 在仓库外运行，路径当参数传，不要 `cd` 进 `apk-extract/`。输出 `apk-jadx/` 已忽略，一个 dex 约 31 MB、两千多个 `.java`，一两分钟。
- UG SDK 在 `classes2.dex`（`com/game/sdk`、`com/cocos/game`），微信 OpenSDK 在 `classes4.dex`（`com/tencent/mm/opensdk`）。先用 Python 在 dex 里搜字符串定位，再只反编译需要的那一个。
- 清单里的 meta-data：`apkanalyzer manifest print <APK> | grep -A1 meta-data`（`apkanalyzer` 在 Android SDK 的 `cmdline-tools/latest/bin/`）。

扫码登录就是从这里读出来的，流程记在 [api.md](api.md) 的「扫码登录」。

## 目录与 git 跟踪

| 路径 | 作用 | git |
|---|---|---|
| `apks/`、`apk-extract/` | 原始 APK、解包结果 | 忽略 |
| `apk-jadx/` | jadx 反编译出的 Java 源码 | 忽略，由第 4 步重新产出 |
| `apk-decrypt/assets/assets/main/index.*.js` | 核心游戏 JS | **跟踪** |
| `apk-decrypt/` 其余 | 空壳 bundle、`internal`、`wasm/ns.wasm` | 忽略，由第 2 步重新产出 |
| `packages/ns/ns.wasm` | `@ltzj/ns` 包内自带的 wasm，运行时用的就是它 | **跟踪** |
| `packages/` | `@ltzj/ns`、`@ltzj/protocol`、`@ltzj/features`、`@ltzj/wechat-qr`、`@ltzj/cdkey` | 跟踪（`dist/`、`node_modules/` 忽略） |
| `scripts/decrypt/`、`scripts/net/`、`scripts/hotupdate/` | Python 与热更工具 | 跟踪 |
| `docs/` | 笔记 | 跟踪 |

`.gitignore` 先用 `apk-decrypt/**` 忽略全部，再逐级 `!` 放行到 `main/index.*.js`。必须逐级写，因为 git 不会重新包含父目录已被排除的文件。

## 原理

### `.jsc` 的 XXTEA 布局

以下由密文反推，并与全部 155 个文件吻合：

- 密文按**小端** `uint32` 读成字数组。
- 明文长度作为额外的一个字追加在末尾，**和正文一起加密**：整组 n+1 个字都过 XXTEA。解密后取最后一个字为长度 L，校验 `4n-3 ≤ L ≤ 4n`，截取前 L 字节。
- key 不足 16 字节补 0，按**小端**读成 4 个字。xxtea.com 的原版库会把 key 转成大端（`fix_key_sequence`），引擎没有这样做，照原版库实现会解不出来。
- 轮数 `6 + 52/n`，DELTA `0x9E3779B9`。
- 脚本保留了「解出来以 `1F 8B` 开头则再解 gzip」这一步，但 v1.30.5 没有一个文件触发。

### 密钥在哪

| 位置（arm64 `libcocos.so`） | 内容 | 来源 |
|---|---|---|
| `0x2a0a31` | 密钥字面量 `fdL/X2CBpMD7P8i4` | 本次复核 |
| `0x2e6fb8` | `" (%s, %d): Can't decrypt code for %s"` | 本次复核 |
| `0x323d56` | `".jsc"` | 本次复核 |
| `Game::init()` `0x748050` → 虚表第 18 项 `CocosApplication::setXXTeaKey`（thunk `0x8152a4`）→ `jsb_set_xxtea_key` `0xdcdf6c`，写入全局 `std::string` `0x1d5a7e8` | 密钥设置链 | 此前的逆向记录，本次未复核 |
| `0xdce734` / `0xdced3c` → `0xdf1d70`（key 补 0）→ `0xdf1e34`（XXTEA 核心） | 解密调用链 | 同上 |

x86_64 和 x86 版 `libcocos.so` 里同一密钥字面量分别在 `0x299ee1` 和 `0x13bb60`。

### `ns` wasm

- **身份**：Rust 包 `wasm_encrypt`（胶水里的默认文件名是 `wasm_encrypt_bg.wasm`），rustc 1.91.1，wasm-bindgen 0.2.93。依赖里有 `rsa 0.9.6`（PKCS#1 v1.5）、`serde_json`、`rand_chacha`、`zeroize`、`num-bigint-dig`。导出名被压缩成了单字母。
- **APK 里的位置**：`assets/assets/resources/native/07/076d9b02-40fb-4e8c-adab-b6458c16c5a2.97e86.bin`。它是全包唯一以 `\0asm` 开头的文件，没有压缩。
- **游戏怎么加载**（`Launcher.ts` 主包第 3837 行，`WasmLoader.ts` 第 7367 行）：微信小游戏读 `ns/ns.wasm.br`，支付宝小游戏读 `ns/ns.wasm`，其余平台从 `WasmLoader` 组件上的 `BufferAsset`（`netWasm`）取字节。

接口定义在 `ns.ts`（主包第 4235 行），签名来自 wasm 的 type 段和 export 段：

| 导出 | wasm 签名 | 调用处（主包行号） | 用途 |
|---|---|---|---|
| `e` | `(ptr, len, retptr)` → 字节 | `NetRequestClover.getSendData`（4143） | 加密普通请求体 |
| `ge` | 同上 | 同上，`data instanceof PveGameRequestDataBase` 时 | 加密战斗结算类请求体 |
| `d` | 同上 | `NetConnectionHttp`（4099） | 解密响应体 |
| `gs` | `(ptr, len, retptr, mode)` → 无返回 | `BattleData`（207），传入整份战斗数据 JSON 和 `battleMode` | 提交战斗数据 |
| `ga` | `(i32, i32)` | BattleMgr（215）、Bomb（305）、BossMgr（323）、DashMgr（1163）、EntityMgr（2195）、PlaneMgr（4487）、StageMgr（5833），以及 `CommonUtilsImpl.registerFunc`（639） | 上报战斗事件（编号 0–7）和 22 个类的代码签名（10001–10022） |
| `fp` | `(i32, i32)` | `CommonUtilsImpl.registerFunc(true)`（639） | 与 `ga` 同一通道的第二张登记表 |
| `n` | `()` → f64 | `EA.ts`（2048） | 返回一个逐次变化的数值，游戏拿它做属性混淆的种子 |

`ga` 上报的代码签名由 `CommonUtilsImpl.getSign` 计算：把类原型上所有 getter、setter、方法的 `toString()` 拼起来做 32 位的 `31h + c` 哈希。它检测的是 JS 方法源码有没有被改。

`e` 的输出格式（实测）：`4C 54 5A 4A`（`"LTZJ"`）+ 256 字节 + 与输入等长的数据，总长 = 输入长度 + 260，对 0、2、200、214、215、400、414 字节的输入都成立。推测是「RSA-2048 包裹一个密钥，再对载荷做等长的变换」，没有反汇编验证。

`d(e(x))` 会抛 `2`。`e` 加密的是发往服务端的请求，`d` 解的是服务端响应，两者不是互逆关系，所以往返不是有效的测试。

**Node 下的一个坑。** wasm 取随机数有三条路径，跟踪导入调用得到的实测结果：

| 路径 | 触发条件 | 做法 | 结果 |
|---|---|---|---|
| 浏览器 | `globalThis.crypto` 存在 | `getRandomValues` 填进一个 JS 数组，再拷回 wasm 内存 | 外部引用堆被破坏，随机数也没拷进去 |
| Node | 没有 `crypto`，有 `process.versions.node` | `require('crypto').randomFillSync` 直接写进 wasm 内存的视图 | 正常 |
| 回退 | 两者都没有 | `Math.random` | 正常 |

第一条路径坏在：胶水把那个数组当成「被调用方接管」交出去（`takeObject`，槽位随即被释放复用），而 wasm 仍然按原来的槽位使用它，于是拷贝拷到了别的对象上，随后又对这个槽位释放了两次。这是纯粹的 JS 语义，在哪台机器上走这条路径都会出问题。表现是：新实例的第一次加密结果完全相同，调过 `n`/`ga`/`fp`/`gs` 之后的加密报 `Cannot read properties of undefined`。

Node 默认满足第一条路径的条件。所以 `@ltzj/ns` 的加载器（`packages/ns/src/load.ts`）做了唯一一处有意的改动：给 wasm 看的全局对象里隐藏 `crypto`，让它在 Node 里走第二条路径。胶水本身与 `ns.ts` 一致。

### `NativeEncrypt` 回退

- `ns.ts` 里只有 `sys.platform` 为 `IOS` 或 `OPENHARMONY` 时才回退到 `NativeEncrypt.native_encrypt_*`，不是微信平台。
- `NativeEncrypt` 在整个 JS 包里只有 `ns.ts` 的 7 处引用，没有定义，是原生侧注入的全局对象。APK 里的 `libEncryptor.so` 和 `libEncryptorP.so` 只导出 `JNI_OnLoad` 和 `ttEncrypt`。iOS 上由谁实现，从 APK 判断不了。

## 版本升级后的 checklist

| 步骤 | 做什么 | 判定 |
|---|---|---|
| 0 | `unzip -l` 看结构，确认仍是 Cocos、`cc.config.*.json` 的 `encrypted` 仍为 `true` | 问题没变 |
| 1 | 直接跑第 2 步的命令，旧密钥是脚本默认值 | `failed=0` 就结束了 |
| 2 | 有 FAIL 时：先在 `libcocos.so` 里搜旧密钥字面量。搜不到就从 `Can't decrypt code for` 或 `.jsc` 字符串的引用回溯 key 设置链（地址见上表） | 拿到新 key，用 `--key` 传入 |
| 3 | 用 `--only` 挑一个 600 字节左右的空壳先试，加 `--preview 200` 看开头 | 出现 `System.register("chunks:///_virtual/` 即成功 |
| 4 | 全量解密，确认 `main/index.*.js` 的模块数量级仍是 3700 左右；把 `apk-decrypt/wasm/ns.wasm` 复制到 `packages/ns/ns.wasm` | `sha256sum` 和上一版不一样就说明 wasm 换了 |
| 5 | `pnpm build && pnpm test` | 全部 ok。报 `… is missing from the glue` 说明 wasm 的导入变了，按新的 `ns.ts` 补 `packages/ns/src/load.ts` 的 `IMPORTS` |
| 6 | 文件名里的 hash 会变（`index.a4fb4` 变成别的） | `.gitignore` 写的是 `index.*.js`，不用改；本笔记里的行号要重新定位 |

## 工具

解密工具在 `scripts/decrypt/`，wasm 加载器是 `packages/ns`。

### `jsc_all.py`

```bash
python3 -I scripts/decrypt/jsc_all.py SRC --out DIR [--key KEY] [--only REL_PATH]... [--preview N]
```

全量模式下解密 `SRC` 下所有 `.jsc`，并把以 wasm 魔数开头的文件复制到 `DIR/wasm/ns.wasm`。`--only` 只解指定文件，用于试 key。

### `@ltzj/ns`

`loadNs(path?)` 返回 `{ d, e, ge, gs, ga, fp, n }`，接口同 `ns.ts`；`selfCheck()` / `formatSelfCheck()` 是上面那段自检输出。导入名带有构建哈希后缀（如 `__wbg_random_dcc13e3a22966e32`），加载器按前缀匹配，遇到不认识的导入会报错。

### `bundle_grep.py`

主包一行就是一个模块，单行可达几 MB。本机的 `grep` 实际是 ugrep，在这种行上做 `.{0,N}` 上下文匹配会报 `exceeds complexity limits`，所以写了它。

```bash
B=apk-decrypt/assets/assets/main/index.a4fb4.js
# 按正则找，带上下文；-l 限定行号
python3 -I scripts/decrypt/bundle_grep.py "$B" ctx 'static getSign' -l 639 -w 600 -m 1
# 谁导入了某个模块、绑定到哪个局部名、在哪里调用
python3 -I scripts/decrypt/bundle_grep.py "$B" dep './ns.ts' -w 130 -m 5
```

网络协议这一侧（命令目录、区服表、分层实现、扫码登录、Web 控制台）见 [api.md](api.md)：`packages/` 里的 `@ltzj/ns`、`@ltzj/protocol`、`@ltzj/features`、`@ltzj/wechat-qr`、`@ltzj/cdkey` 和 `apps/web`，目录生成器在 `scripts/net/catalog.py`。线上脚本经热更新升级，不换 APK 时用 `scripts/hotupdate/apply.mjs` 拿新主包，见 [hotupdate.md](hotupdate.md)。

## 踩过的坑

- **key 的字节序**：按小端读，不是 xxtea.com 原版库的大端。
- **长度字在加密范围内**：整组 n+1 个字一起解，解完再读最后一个字。
- **`d(e(x))` 不是往返测试**：会抛 `2`。排查时曾经把 `d` 抛的错记到了 `e` 头上，因为两者写在同一个 `try` 里。
- **WebCrypto 路径会破坏堆**：见上文的表。`@ltzj/ns` 已处理。
- **ugrep 的复杂度限制**：用 `bundle_grep.py` 或 Python 代替带上下文的 `grep`。
- **`rea` CLI**：本机装了 v6.7.0，但 `rea doctor` 显示不健康，Ghidra、Hopper、IDA、Jadx、Kuna、WABT、Rizin 都没有。它的反编译和 wasm 相关命令在配好这些工具之前不可用。本笔记的流程不需要它。
