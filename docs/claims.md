# 领取判定（奖励中心、行动奖励、系统邮件、每日免费）

控制台替玩家领奖励时，哪些请求能发、哪些发了会被服务器当成异常。事实来自 2026-12-27 的线上日志（热更版 1.33.1，`0af104ac`）和对主包 `RewardMgr` / `ActionAwardMgr` / `MessageMgr` / `SystemUnlockMgr` 以及各面板组件（`StoreMallFreeItem`、`StoreGiftBagItem`、`ComponentStoreFund`、`ComponentTreasureBox`、`ComponentTreasureWheel`、`ComponentSEquipShop`、`PopupIdleBonus`、`PopupQuickIdleBonus`、`DecadeUniteMgr`）的静态分析，推断处单独标注。

## 结论速览

| 服务器的回答 | 含义 | 什么时候出现 |
|---|---|---|
| `Unknown(172): 功能尚未解锁` | 请求指向的功能这个账号还没开 | 行动奖励、功能类请求。172 不在客户端的 `NetErrorCode` 里，是服务端自己的拒绝码，客户端从不发这种请求，所以没有对应的名字和提示 |
| `Unknown(198): 活动尚未开启` | 活动还没到开放时间 | 行动奖励里跟着活动走的那些（星域/星轨/协作卡每日燃料等） |
| `Unknown(464): 本次联邦采购站活动已结束，相关内容已进行补发` | 活动已结束 | 联邦采购站的两个行动奖励 |
| `Unknown(67): 与莉莎的通信似乎受到了星盟的干扰，请尝试更换通信频道` | 奖励中心的通用失败：这个奖励现在不能领 | 进度没满的任务/成就（日志里是 VIP 专属每日任务 0/1、首杀 BOSS 0/1、成就 805/1000） |

真机客户端**从不试探**：它只对自己判定为「可领取」的条目发请求。判定用的是两样东西——服务器已经下发的数据（`DownCmdIndex` 里的 `rewardStatePo`、`rewardList`、`actionAwards`、`playerPo.stageState`，心跳的 `sysMsgs`）和客户端自带的配置表。控制台现在照同样的规则判定，判不了的就不发。

## 三类奖励各自的规则

### 奖励中心（`UpCmdGainReward`，`RewardMgr`）

`rewardStatePo.doing` 是 `"任务id#成就id#活动id#火星id"`。一个奖励要同时满足：

1. 配置表里有它（`cfg_reward_task` / `cfg_reward_achievement` / `cfg_reward_activity`），客户端才会把它列出来；
2. 服务器把它列在 `doing` 里，且不在 `finished` 里；
3. 它的 `frontIdList`（前置奖励）都已领完（`getNewRewardsArray`）；
4. `rewardList[].collect >= maxNum`（`maxNum` 来自配置表）。

火星那一段客户端不处理（`_rewardTypeMap` 没有 Mars），控制台也不列。

### 行动奖励（`UpCmdGainActionAward`，`ActionAwardMgr`）

`actionAwards[].status === 0` 只说明「没领过」，**不等于能领**。每一种都在它自己功能的界面里领，发请求前那个功能先查自己的条件：

| 类型 | 配置行 | 客户端发请求前还要满足 |
|---|---|---|
| 添加到桌面 / 添加到小程序 / 问卷 ×2 / 关注（id 1–5） | `type 0` | 真做了平台动作（从桌面图标启动、加过小程序、提交过问卷、抖音关注过） |
| 月卡礼包 6、时光赠礼 8、活力礼包 16 | `type 1 / 3 / 11` | `SystemUnlockMgr` 没锁 + 礼包活动当前开放（活动数据来自各自的 Info 请求） |
| 单人塔每日票 7 | `type 2` | 单人塔已解锁（关卡 112）+ 票数没超上限（`UpCmdSoloTowerInfo`） |
| 联邦采购站 9 / 10 | `type 4 / 5` | 采购站已解锁（关卡 32）+ 活动开放 |
| 星域 / 星轨 / 协作卡每日燃料 11 / 13 / 14 | `type 6 / 8 / 9` | `isCurrentActivityPlayable()`：服务器给的当前活动 id 在配置的起止时间内 |
| 三体飞行员预览 12 | `type 7` | `params` 里的结束时间还没到 |
| 游戏俱乐部 0 | — | 走另一条请求 `UpCmdGameClubGain` |

### 系统邮件（`UpCmdSysmsgItem`，`MessageMgr`）

消息弹窗「领取」只收 `type !== CannotGain(0)` 且 `state === HasNotGain(1)` 的系统邮件；过期（`endDt`）的红点会灭。礼包页签（`type` 11 / 15）用另一个 `type` 参数，不在这里领。

## 每日免费（`daily.ts`）

这些条目分散在商城、商店基金、寻宝、转盘、星辉兑换、星际探索、十年集结各自的界面里，判定的依据是 `DownCmdIndex` 和**各面板的 `*Info` 应答**（见下一节）加配置表。其中商城商店的免费资源、寻宝免费抽和星际探索广告快速探索在真机上要先看完激励视频广告才发请求（条目带 `ad: true`，页面标「广告」，见下）。

| 条目（`key`） | 数据来源（`*Info` 应答） | 客户端的规则 | 领取请求 |
|---|---|---|---|
| 商城·商店 每日免费资源（`storeFree:<id>`） | `DownCmdIndex.storeFrees[{id,buyCnt}]` + `cfg_store_free`（`dailyLimit`、`canShow`、`storeId`）+ `cfg_store_data` | `canShow > 0`；`dailyLimit - buyCnt > 0` 才有「领取」；价格类型是广告（`priceType 1`），**先看完激励视频才发请求**（见下） | `UpCmdBuyStoreFree { id, num }`：有免广告特权时 `num = dailyLimit - buyCnt`（一次领完当天全部），否则 `num = 1` |
| 商城·礼包 每日免费限购（`storePeriod:<id>`） | `DownCmdStorePeriodInfo.storePeriods[{id,buyCnt,refreshTime}]` + `cfg_store_period`（`limit`、`type` 0 日 / 1 周 / 2 月、`canShow`）+ `cfg_store_data` | 只列 `canShow > 0` 且货物 `priceType 0`（免费）的礼包；`buyCnt >= limit` 已领完；`floor(refreshTime/1000) < floor(now/1000)` 这一期已过 | `UpCmdBuyStorePeriod { id, orderId: "" }` |
| 商店基金 一键领取（`fund`） | `DownCmdFundInfo.funds[{type,phaseId,status,cond,nodes[{id,freeStatus,status}]}]` + `cfg_fund_data` | 一个节点只要 `freeStatus` 未领（0）或已购那一半 `status` 未领（1）就可领；超维基金（`type 2`）在 `StoreFundHero`（关卡 72）没解锁时不显示（`checkFundRedDot`）；同界面有多个可领节点时才有「一键领取」 | 每个有可领节点的基金发一条 `UpCmdGainFund { type, phaseId, nodes: [{ id, freeBonus, bonus }] }`，`freeBonus`/`bonus` 标明领哪一半 |
| 寻宝 免费抽奖（`treasureAd:70` / `71`） | `DownCmdTreasureHunt.explores[{boxType,adsCdTime,dayLeftNum,…}]` + `cfg_shop_explore` | 70 是 B 箱、71 是 A 箱；`dayLeftNum <= 0` 今日用完；`floor((adsCdTime - now)/1000) > 0` 是冷却倒计时（`cooldown`，`availableAt = adsCdTime`）；冷却结束后和商店免费资源一样要先看广告 | `UpCmdBuy { shopIndex: 4, sdTargetData: { type: 12, sd_id: 21\|22, quality: 4, level: 0, num: 1 }, adBuy: "1", specialTreasureId: 0, clientContext: { buyItemType: 2, gainShowType: 4 } }`，应答就是箱子的新状态 |
| 每日免费转盘（`wheel`） | `DownCmdTurnTableShow` | 解锁 `Wheel`（关卡 36）；`buyTime >= 0 && buyTime <= 0` 今日次数用完；`freeTime > 0` 才是免费抽 | `startLottery` 的顺序：先 `UpCmdTurnTableLastRefreshTime {}`，`refreshMillis` 变了才重新 `UpCmdTurnTableShow { isRefresh: false }`，然后 `UpCmdTurnTableBuy {}` |
| 星辉兑换每日免费（`starShop`） | `DownCmdSEquipShopInfo.shopItems[{id,buyCount}]` + `cfg_s-equip-shop_product` | 解锁 `SEquipShop`（关卡 2）；`getFreeSEquipProduct` 取服务器列表里第一个配置为免费的（全表只有 id 1：星辉 ×1，`buyLimit 1`）；`buyCount < buyLimit` 可领 | `UpCmdSEquipShopBuy { shopItemId }` |
| 星际探索 领取（`idle`） | `DownCmdIdleBonusInfo` + `cfg_idle-bonus_value` | 解锁 `IdleBonus`（关卡 8）；`lastGainTime > 0` 且 `now - lastGainTime >= CoolDownTime(600 秒)` 且 `bonus` 非空可领 | `UpCmdGainIdleBonus {}`，随后客户端会重发 `UpCmdIdleBonusInfo {}` 取新状态（控制台照做） |
| 星际探索 快速探索·免费（`idleQuick`） | 同上 | `quickFreeCnt < FreeCount(1) + 特权卡 IdleFreeTimes` 可领 | `UpCmdGainQuickIdleBonus { type: 0 }` |
| 星际探索 快速探索·广告（`idleQuickAd`） | 同上 | 免费次数没用完时客户端不显示广告按钮（`incomplete`）；用完后它是广告按钮（`AdCount 3` 次），先看广告 | `UpCmdGainQuickIdleBonus { type: 1 }` |
| 十年集结 每日首发弹幕（`decadeDanmaku`） | `DownCmdDecadeUniteInfo.firstSend` + `cfg_decade-unite_danmaku` | 解锁 `DecadeUnite`（关卡 16）；`danmakuDiamondGained = !firstSend`；发的是配置里第一条预设弹幕「三亿手机的忠实陪伴！」 | `UpCmdDecadeUniteSendBullet { message: "", presetMessage }` |
| 十年集结 召集宝箱（`decadeInvite`） | `DownCmdDecadeUniteInfo.invite.{invitedNum,inviteRewardState}` + `cfg_decade-unite_invite` | 解锁 `DecadeUnite`；`invitedNum >= minInviteNum(1)` 且 `inviteRewardState !== 1`（每日一次） | `UpCmdGainDecadeUniteInviteReward {}` |

`cooldown` 是这次新加的判定：不是「已领完」，而是到某个时间点又能领，详情里带 `availableAt`（服务器时钟毫秒），页面显示倒计时。

### 广告条目

`PlatformMgrBase.rewardedVideoAd(type, onReward)`：账号有免看广告特权（`PrivilegeCardMgr.skipAD`，来自 `DownCmdPrivilegeCardInfo.privilegeCards` 里 `activating` 的卡，经 `cfg_privilege-card_data` / `cfg_privilege-card_privilege` 查到类型 2 `NoAd`「免看广告得奖励」）时**不看广告直接回调**；否则要真看完一段激励视频，回调里才发上面那些请求。控制台放不了广告，所以广告类条目（商店免费资源、寻宝免费抽、星际探索广告快速探索）都带 `ad: true`，详情页在标题旁显示「广告」徽标；规则满足时判 `claimable`，领取时直接发真机看完广告后发的那条请求，**能不能领到以服务端的回答为准**（服务端拒绝就是 502「领取失败：…」，本地不应用任何状态）。「免看广告」特权不改变条目的可领取与否，只影响两处：`UpCmdBuyStoreFree` 的 `num`（有特权 `dailyLimit - buyCnt`，一次领完当天剩余；没有就 `num = 1`，一次广告一个），以及特权卡的 `IdleFreeTimes`（快速探索免费次数 +1）。

### 面板的 `*Info` 请求

真机主界面 `SceneMain` 的 `NetHandleCloverImpl.sendAllPlayerRequest` → `fetchPlayerData()` 在每次登录时把约 78 个带条件的 `*Info` 请求用 `startRecordBatchRequests` / `finishRecordBatchRequests` 打包成**一条** `UpCmdMultiRequest` 发出去（每个子请求是完整数据，带自己的 `head.cmdSequence`）。完整复刻这一大包不在本次范围；控制台只发每日免费条目所在面板（外加特权卡，决定 `UpCmdBuyStoreFree` 的 `num` 与快速探索免费次数）的 8 个 `*Info`，**一个一条**，按真机批量里的顺序，字段也和真机一样：

1. `UpCmdIdleBonusInfo {}`
2. `UpCmdFundInfo {}`
3. `UpCmdPrivilegeCardInfo {}`
4. `UpCmdTreasureHunt {}`
5. `UpCmdStorePeriodInfo {}`
6. `UpCmdDecadeUniteInfo {}` —— `DecadeUnite` 没解锁时真机不发（`sendDecadeUniteInfoRequestData` 直接 return），控制台也不发
7. `UpCmdTurnTableShow { isRefresh: false }`
8. `UpCmdSEquipShopInfo { manualOpen: false }` —— `SEquipShop` 没解锁时不发

扫码登录成功和上线时在登录管线之后发一次并存进快照（`player_snapshots.panels_json`）；「刷新数据」发 `UpCmdIndex` 后再发一遍这 8 个（真机 `refreshDaily` 的做法）；领每日条目后不重拉面板，而是像客户端一样把应答应用到本地状态（`applyDailyClaim`：`refreshStoreFrees`、`refreshBuyCnt`、`refreshNodesState`、`setOneTreasureHuntData`、`onLotterySuccess`、`updateProductData`、`handleResponse` 等）存回快照，只重发 `UpCmdIndex`。某个面板服务器回失败（`success: false`）时该面板数据留空，里面的条目判 `unknown`，不领。领取中途失败（可能有请求已经发出去）时会先把面板重拉一遍再报 502。

## 「功能尚未解锁」是怎么算的

`cfg_system-unlock_data` 给每个功能配了一行：按闯关进度还是英雄难度进度（`unlockType`）、第几关开（`unlockMinSubStageNum`，就是提示里的「关卡 N」）、第几关之后又关（`unlockMaxSubStageNum`，0 表示不关）。`SystemUnlockMgr.getSystemLockReason` 拿玩家当前进度比对：`当前关（从 0 数） < min` 就是锁着，客户端弹 `tipContent`（「通过关卡112后开启」）。

进度这样数（`StageData.handleStageInitialization`）：`playerPo.stageState` 是 `"<大关>-<小关>"`，都从 0 数；普通模式每个大关 8 个小关，`15-7` 就是第 16 个大关的第 8 个小关，即「关卡 128」。几个例子：火星 72、单人塔 112、联邦采购站 32、月卡礼包 12、时光赠礼 12。

服务端做的是同样的校验（外加一些客户端看不到的条件——比如同一个账号在关卡 128 时星域燃料仍回 172，说明还有活动侧的开关）。所以客户端这边算出「已解锁」并不够，还得活动数据也说开着的才会发请求。

## 配置表

配置表在 `resources` bundle 的二进制文件里：`config/auto`（455 张表打包在一起）、`config/stage_infos`（关卡结构）、`cfg_reward_activity`、`cfg_util_remote`。格式（`ConfigBase.ts`）：

- 表头 int32 指向字符串表；偏移 4 起 256 字节是 RSA 加过的 CRC（完整性校验，读表用不到）；偏移 260 起是容器。
- 容器：uint16 种类（1 列表，否则是字符串键的字典）、uint16 元素类型（1 嵌套容器，否则是 `configTypeMap` 的行类 id 或基础类型 id）、int16 个数，然后是偏移。
- 行是 int32 槽位的结构，哪个槽位是哪个字段由 `Config.ts` 里那个类的 getter 偏移决定。

工具：

```bash
node scripts/config/extract.mjs            # 从 hot-update/current.json 指的主包和 resources 里取表
node scripts/config/extract.mjs --bundle 主包.js --resources 某个/assets/resources
```

产出 `packages/features/src/generated/game-tables.ts`（约 48 KB，随 `@ltzj/features` 编译，不需要运行时读文件）：`systemUnlock`（144 行）、`actionAwards`（16 行）、`rewards.task` / `achievement` / `activity`、`stages`（普通与英雄模式每个大关的小关数）、`util.MarsFunctionAvaliable`，以及每日免费用的 `store.{free,period,goods}`、`funds`、`treasureAd`、`starShop`、`idle`、`privilege.{cards,privileges}`、`decade.{danmaku,minInviteNum}`。热更新只会带上它改过的文件，所以目录按顺序找，APK 的 `apk-extract/assets/assets/resources` 永远是最后一个。`scripts/hotupdate/apply.mjs` 应用热更后会自动重跑它。解码库是 `scripts/config/decode.mjs`（类的槽位布局直接从主包的 `Config.ts` 里解析，不用手抄）。

读主包里某个模块、某个枚举时用 `scripts/decrypt/bundle_module.mjs <主包> --list [正则]` / `--out DIR 模块名…`（用 babel 把 SystemJS 模块还原成可读的 JS）和 `scripts/decrypt/bundle_enum.py <主包> 枚举名…`。

## 控制台里的实现

- `@ltzj/features`：`unlock.ts`（`parseStageState` → `stageCounts` → `systemLock`）、`rewards.ts`（`judgeReward` / `judgeActionAward` / `judgeMail`）、`panels.ts`（`PANEL_REQUESTS` / `Panels`：上面的 8 个面板 `*Info` 请求）、`daily.ts`（`dailyEntries` / `claimDaily` / `applyDailyClaim`：每日免费的判定、领取请求序列、把应答应用到本地；`ad: true` 的条目是要看广告的），每个条目给出一个判定：
  `claimable` 可领取；`locked` 功能未解锁；`notStarted` / `ended` 活动未开始 / 已结束；`cooldown` 冷却中（带 `availableAt`）；`incomplete` 进度未完成；`claimed` 已领取；`unsupported` 只有真机在它的平台上才能领（或不在这个入口领）；`unknown` 控制台没有足够的数据判断。
- `apps/web/server/game/snapshot.ts` 的 `accountRewards` 给每个条目附上配置表里的名字、描述、进度上限和判定，再加上 `daily`（每条带 `groupName` 所在位置）；时间用在线时的服务器时钟（`protocol.clock`），详情里同时给出 `serverNow` 供页面倒计时用。
- `manager.claim` 只对 `claimable` 的条目发请求，其余直接回 409 并带上原因，一个字节都不发。**`unknown` 永远不发。** 每日条目（`{ kind: 'daily', key }`）走 `claimDaily` 的请求序列，其余同上。
- 详情页的奖励卡片分「可领取」「不可领取」两个 tab（标签带数量，默认停在有条目的那个），每个 tab 里按奖励中心 / 行动奖励 / 系统邮件 / 每日免费分四栏（`lg` 两栏、`xl` 四栏）；「不可领取」里每个条目带判定徽标和原因，只有「可领取」里的才有「领取」按钮；要看完广告的每日条目带「广告」徽标；倒计时（寻宝免费抽、星际探索冷却）按服务器时钟每秒走。

实测（2026-12-27，对库里两份快照跑判定，与日志里服务器的回答一致）：关卡 128 的账号，奖励中心全是 `incomplete`（VIP 专属每日任务 0/1、首杀 15-7 BOSS 0/1、无尽模式IV 805/1000）；关卡 5 的账号，月卡礼包 / 时光赠礼 / 单人塔每日票 / 联邦采购站 / 活力礼包都是 `locked`。

## 还没有覆盖的

- 真机主界面那条约 78 个请求的 `UpCmdMultiRequest` 大包没有复刻，只单发了每日免费面板的 8 个 `*Info`（见上）；其余面板的数据控制台没有。
- 活动类行动奖励（燃料、礼包、采购站）要进入对应界面才会拉活动数据（各自的 `*Info` 请求），控制台没有发这些请求，所以一律 `unknown`，不领。要领就得按客户端打开那个界面的顺序补上这些请求和解析。
- 控制台不会放激励视频：标「广告」的条目（商店免费资源、寻宝免费抽、星际探索广告快速探索）直接发真机看完广告后发的请求，领没领到以服务端回答为准（拒绝时就是 502「领取失败：…」，状态不变）。
- 单人塔每日票的票数上限（`UpCmdSoloTowerInfo` 登录管线里其实已经发了，但没有存下来用）。
- `SystemUnlockMgr` 里 `EndlessWorldPvp` 的一条额外规则（无尽最高分为 0 时也算锁），领取用不到，没有实现。
- 游戏俱乐部走 `UpCmdGameClubGain`，不在领取范围内。
