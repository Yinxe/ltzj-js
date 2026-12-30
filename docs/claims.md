# 领取判定（活跃度、战令与基金、奖励中心、行动奖励、系统邮件、每日免费）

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

`rewardStatePo.doing` 是 `"任务id#成就id#活动id#火星id"`。处理 `DownCmdIndex` 时，客户端加载 `doing` / `finished` / `rewardList` 后：

1. `checkRewardProgress` 逐条处理 `rewardList`（`{ type, sd_id, collect, state }`）：某奖励的 `collect >= maxNum` 且 `state === 1` 时，把它从 `finished` 移到 `doing`（`setRewardDoing` / `removeRewardFinished`）——这就是「进度已完成、等待领取」的奖励，即使它还在服务器 `finished` 串里；
2. `updateRewardDoing(Task)` / `updateRewardDoing(Achievement)` 清空并重建这两类的 `doing`：列出配置表里未完成（不在 `finished`）且 `frontIdList` 都已完成的奖励；活动保留服务器的 `doing` 列表（加上第 1 步移入的）；
3. 控制台按同样规则得到有效 `doing` 列表，只列这些条目（真正的已领取奖励、前置未完成的链式奖励不在列表里），进度用 `rewardList[].collect`（没有条目按 0），服务器 `doing` 里配置表没有的 id 保留为 `unknown`。

一个奖励要可领取需要：配置表里有它（`cfg_reward_task` / `cfg_reward_achievement` / `cfg_reward_activity`）；不在有效 `finished` 里且在有效 `doing` 里；`frontIdList` 都已领完；`collect >= maxNum`（阶段 1 的 `state === 1 && collect >= maxNum` 已把它移入 `doing`）。火星那一段客户端不处理（`_rewardTypeMap` 没有 Mars），控制台也不列。

### 活跃度（`UpCmdGainDailyTaskReward`，`DailyTaskMgr`）

`DownCmdIndex.dailyTaskPo.nums` 是 `"任务类型-次数,任务类型-次数,…"`，每条配置的 `valuePerTime` 乘次数求和得到当前活跃度；`dailyTaskPo.flags` 按阶段下标给状态（0 CanGet、1 HasGet）。一个阶段可领取需要配置里有它、状态是 0 且当前活跃度达到 `type` 门槛；领取发 `UpCmdGainDailyTaskReward { index }`（index 是阶段表下标），客户端成功后把 `type <= 当前活跃度` 的阶段都标成 HasGet。控制台照这个规则判定与更新。

### 战令与基金

这些战令/基金的进度和节点状态已经在主界面批次里：`DownCmdFuelFundInfo`、`DownCmdFundMonthlyInfo`、`DownCmdFundDailyInfo`、`DownCmdCatchUpFundInfo`、`DownCmdMultiTowerFundInfo`。

- **三体战令**（`FuelFundMgr`，`threeBodyFuelFundConfig` / `threeBodyFuelFundLevel`）：漫游/竞速/克敌三个战令，每个有免费、普通、高级三档；`level`、`cost`、`freeGainLevel`/`ordinaryGainLevel`/`advancedGainLevel`、`ordinaryBuy`/`advancedBuy` 判定档位是否已领/可领。`UpCmdFuelFundGain { nodes: [] }` 由服务端按当前等级发放固定的三档奖励；带自选奖励（`*OptionReward`）的档位需要客户端选择，控制台判 `unknown` 不领。
- **月度基金**（`FundMonthlyMgr`，`fundMonthlyValue` / `fundMonthlyData`，`DownCmdFundMonthlyInfo.fundMonthly`）：节点 `freeStatus === 0` 或（`status === 0` 且基金 `status === 1` 已购买）可领；按节点发 `UpCmdFundMonthlyGain { phaseId, nodes: [{ id, freeBonus, bonus, option: { id: -1, index: 0, groupId: 0 } }] }`。付费自选节点需要选奖励，判 `unknown`。
- **每日基金**（`FundDailyMgr`，`fundDailyValue` / `fundDailyReward`，`DownCmdFundDailyInfo.fundDaily`）：只在 `fundDaily.id > 0` 时出现；按服务端节点状态判免费/普通/高级三档，活动过期后判 `ended`；一键领取按客户端发 `UpCmdFundDailyGain { phaseId, nodes }`（固定奖励的 `optionRewards` 用 `{ id: -1, index: -1, groupId: -1 }` 占位）。
- **追赶基金**（`CatchUpFundMgr`，`catchUpFundValue` / `catchUpFundData` / `catchUpFundRewardData`，`DownCmdCatchUpFundInfo.funds`）：`unlockId` 受 `SystemUnlock` 限制，节点配置的 `cond <= progress` 才解锁；免费节点 `freeStatus === 0` 或已购买后的 `status === 0` 可领，节点一键领取 `UpCmdCatchUpFundGain { type, phaseId, nodes: [{ id, freeBonus, bonus, options: [] }] }`；任务状态 0 Claimable 的可一键领取所有非自选任务：`UpCmdCatchUpFundGainTask { type, phaseId, tasks: [{ id, options: [] }] }`；需要自选奖励的节点/任务判 `unknown`。
- **裂隙远征令**（`MultiTowerFundMgr`，`multiTowerFundActivity` / `multiTowerFundLevelData`，`DownCmdMultiTowerFundInfo`）：等级 `level <= 当前等级` 的免费/付费档位未领则可领，一键领取发 `UpCmdMultiTowerFundGain { phaseId, nodes: [{ level, free, paid }] }`；远征令任务自动累计经验，只展示奖励，不在奖励中心领取。

### 奖励中心分栏

`RewardMgr.getCurShowRewardDataList` 把任务段的奖励按配置的 `isClean` / `isCycle` 拆成「日常任务」（任一 > 0）和「任务」（都为 0），成就、活动各一栏；控制台的奖励中心按同样规则分栏。

### 行动奖励（`UpCmdGainActionAward`，`ActionAwardMgr`）

`actionAwards[].status === 0` 只说明「没领过」，**不等于能领**。每一种都在它自己功能的界面里领，发请求前那个功能先查自己的条件：

| 类型 | 配置行 | 客户端发请求前还要满足 |
|---|---|---|
| 添加到桌面 / 添加到小程序 / 问卷 ×2 / 关注（id 1–5） | `type 0` | 真做了平台动作（从桌面图标启动、加过小程序、提交过问卷、抖音关注过） |
| 月卡礼包 6、时光赠礼 8、活力礼包 16 | `type 1 / 3 / 11` | `SystemUnlockMgr` 没锁 + 礼包活动当前开放（活动数据来自各自的 Info 请求） |
| 逐星信标 7（`SoloTowerDailyTicket`，单人塔即逐星长阶） | `type 2` | 逐星长阶已解锁（关卡 112）+ 背包里逐星信标数量没有超过持有上限（`DownCmdIndex.items` 匹配 `soloTowerConstant.ticket`，上限 `soloTowerConstant.ticketLimit` = 100；超过时客户端 `isTicketOverLimit` 拦下，不发请求）；控制台在信标已满（100/100）或超过上限时，领取每日逐星信标前会自动先兑换 5 次逐星补给消耗信标，再发领取请求 |
| 联邦采购站 9 / 10 | `type 4 / 5` | 采购站已解锁（关卡 32）+ 活动开放 |
| 星域 / 星轨 / 协作卡每日燃料 11 / 13 / 14 | `type 6 / 8 / 9` | `isCurrentActivityPlayable()`：服务器给的当前活动 id 在配置的起止时间内 |
| 三体飞行员预览 12 | `type 7` | `params` 里的结束时间还没到 |
| 游戏俱乐部 0 | — | 走另一条请求 `UpCmdGameClubGain` |

### 逐星长阶：逐星补给（`solo-tower.ts`）

逐星补给的数据来自登录管线捕获的 `DownCmdSoloTowerInfo`（`maxStageLevel` / `drawnStageLevel`，客户端进入逐星长阶界面时也会发 `UpCmdSoloTowerInfo`）、配置表 `soloTowerConstant`（`sweepUnLockLevel` = 30、`ticketLimit` = 100、门票物品 `type 14 / id 131 / star 500 / level 0`）与 `soloTowerData[currentLevel].sweepReward`（各阶消耗 1 个逐星信标领取的补给奖励，来自 `stage_solo_tower_0_stage-info_solo-tower`，共 500 阶）。

- **逐星补给兑换**（`PopupSoloTowerSweep` / `UpCmdSoloTowerSweep { num }`）：客户端入口在 `maxStageLevel >= sweepUnLockLevel`（30，即通过第 30 阶）后开启，最后一阶（500）显示敬请期待、不开放；弹窗按钮只有「领 1 次」和「领 `min(5, 持有信标数)` 次」两种，分别发送 `UpCmdSoloTowerSweep { num: 1 }` 与 `{ num: min(5, held) }`，消耗对应数量的逐星信标并领取当前阶的 `sweepReward`。控制台按同样规则校验并暴露 `soloSupply` 领取动作（`num` 只能是 1 或 `supply.maxTimes`），成功后重拉 `UpCmdIndex`。
- **每日逐星信标与自动补给**：每日领取是行动奖励 7。信标达到或超过持有上限（`ticketCount >= ticketLimit`）时页面会提示先兑换逐星补给；实际领取时若客户端判定 `limit`（`> 100`）或恰好 `100/100` 已满，控制台会先发送 `UpCmdSoloTowerSweep { num: 5 }`（今日的 5 份补给）消耗信标，再重拉 `UpCmdIndex`，等判定变为可领取后再发送 `UpCmdGainActionAward { actionId: 7, isNotShowReward: false }`；若仍超过上限则继续兑换 5 份直到可领（最多 10 次）。
- 视图还包含已领取状态（`actionAwards` 中 status 1 时仍显示「已领取」而不是从奖励模块消失）、补给是否解锁/可用及原因、当前阶数、持有信标数与奖励预览。

### 好友体力：一键领取并回赠（`friend-energy.ts`）

好友数据来自主界面批次的 `UpCmdRelationshipInfo { type: 1 }`（存入 `DownCmdRelationshipInfo`，`playersInfo[]` 每项含 `baseInfo.uid`、`canRecvEnergy`、`canSendEnergy`）；`UpCmdRelationshipInfo { type: 2 }` 的申请列表另存为 `DownCmdRelationshipInfoApply`，不再覆盖好友列表。今日已收好友体力次数是 `DownCmdIndex.playerPo.nums_limit` 的第 53 项（下标 52），每日可收上限是 `cfg_util_data` / `cfg_util_remote` 的 `UtilType.GameFriendReceiveCount`（55 = 30）。

- 客户端 `UIGameFriends.onBtnSendGainEnergyClick` 的按钮条件：`hasReceiveFriendEnergy()`（`已收次数 < 上限` 且有好友 `canRecvEnergy`）或 `hasSendFriendEnergy()`（有好友 `canSendEnergy`），两者都不满足时提示「没有可领取或可回赠」、不发请求。
- 一键收赠请求是 `UpCmdGiveAndGainAllFriendsEnergy`（客户端调用不设置 `uids` / `type`，请求体只有 head）；应答 `friendsState[{ fuid, isFocus, canRecvEnergy, canSendEnergy }]` 更新好友标记，`recvEnergyNum` 写回 `nums_limit[52]`，随后控制台重读 `UpCmdIndex` 更新体力与索引。
- 控制台的 `soloSupply` 同级的 `{ kind: 'friendEnergy' }` 领取动作只在可收或可送时发送；奖励信息里有「好友体力」卡片显示好友数、今日已收 `N/30`、可领取/可回赠人数和「一键收赠」按钮。

### 系统邮件（`UpCmdSysmsgItem`，`MessageMgr`）

消息弹窗「领取」只收 `type !== CannotGain(0)` 且 `state === HasNotGain(1)` 的系统邮件；过期（`endDt`）的红点会灭。礼包页签（`type` 11 / 15）用另一个 `type` 参数，不在这里领。

## 每日免费（`daily.ts`）

这些条目分散在商城、商店基金、寻宝、转盘、每日体力、星辉兑换、星际探索、十年集结各自的界面里，判定的依据是 `DownCmdIndex` 和**各面板的 `*Info` 应答**（见下一节）加配置表。其中商城商店的免费资源、寻宝免费抽、每日体力广告领取和星际探索广告快速探索在真机上要先看完激励视频广告才发请求（条目带 `ad: true`，页面标「广告」，见下）。

| 条目（`key`） | 数据来源（`*Info` 应答） | 客户端的规则 | 领取请求 |
|---|---|---|---|
| 商城·商店 每日免费资源（`storeFree:<id>`） | `DownCmdIndex.storeFrees[{id,buyCnt}]` + `cfg_store_free`（`dailyLimit`、`canShow`、`storeId`）+ `cfg_store_data` | `canShow > 0`；`dailyLimit - buyCnt > 0` 才有「领取」；价格类型是广告（`priceType 1`），**先看完激励视频才发请求**（见下） | `UpCmdBuyStoreFree { id, num }`：有免广告特权时 `num = dailyLimit - buyCnt`（一次领完当天全部），否则 `num = 1` |
| 商城·礼包 每日免费限购（`storePeriod:<id>`） | `DownCmdStorePeriodInfo.storePeriods[{id,buyCnt,refreshTime}]` + `cfg_store_period`（`limit`、`type` 0 日 / 1 周 / 2 月、`canShow`）+ `cfg_store_data` | 只列 `canShow > 0` 且货物 `priceType 0`（免费）的礼包；`buyCnt >= limit` 已领完；`floor(refreshTime/1000) < floor(now/1000)` 这一期已过 | `UpCmdBuyStorePeriod { id, orderId: "" }` |
| 商店基金 一键领取（`fund`） | `DownCmdFundInfo.funds[{type,phaseId,status,cond,nodes[{id,freeStatus,status}]}]` + `cfg_fund_data` | 一个节点只要 `freeStatus` 未领（0）或已购那一半 `status` 未领（1）就可领；超维基金（`type 2`）在 `StoreFundHero`（关卡 72）没解锁时不显示（`checkFundRedDot`）；同界面有多个可领节点时才有「一键领取」 | 每个有可领节点的基金发一条 `UpCmdGainFund { type, phaseId, nodes: [{ id, freeBonus, bonus }] }`，`freeBonus`/`bonus` 标明领哪一半 |
| 寻宝 免费抽奖（`treasureAd:70` / `71`） | `DownCmdTreasureHunt.explores[{boxType,adsCdTime,dayLeftNum,…}]` + `cfg_shop_explore` | 70 是 B 箱、71 是 A 箱；`dayLeftNum <= 0` 今日用完；`floor((adsCdTime - now)/1000) > 0` 是冷却倒计时（`cooldown`，`availableAt = adsCdTime`）；冷却结束后和商店免费资源一样要先看广告 | `UpCmdBuy { shopIndex: 4, sdTargetData: { type: 12, sd_id: 21\|22, quality: 4, level: 0, num: 1 }, adBuy: "1", specialTreasureId: 0, clientContext: { buyItemType: 2, gainShowType: 4 } }`，应答就是箱子的新状态 |
| 每日免费转盘（`wheel`） | `DownCmdTurnTableShow` | 解锁 `Wheel`（关卡 36）；`buyTime >= 0 && buyTime <= 0` 今日次数用完；`freeTime > 0` 才是免费抽 | `startLottery` 的顺序：先 `UpCmdTurnTableLastRefreshTime {}`，`refreshMillis` 变了才重新 `UpCmdTurnTableShow { isRefresh: false }`，然后 `UpCmdTurnTableBuy {}` |
| 每日体力购买（`energyBuy`） | `DownCmdIndex.playerPo.{nums_limit,energy,m2,vipLevel}` + `cfg_shop_effect` + `cfg_vip_data` + `cfg_item_drug` + `cfg_util_data` | `PopupBuyEnergy` 的钻石按钮：每日次数为 `cfg_shop_effect.time`（2）加 VIP 的 `BuyEnergyTimesAdd`（1 级 0、2–8 级 1、9 级以上 2）；已用次数是 `nums_limit` 第 4 项（下标 3）；体力达到 `PlayerEnergyLimit`（2000）或钻石不足时客户端不发请求 | `UpCmdBuy { shopIndex: 3, sdTargetData: { type: 8, sd_id: 0, quality: 3, level: 0, num: 1 }, adBuy: "0", specialTreasureId: 0, clientContext: { buyItemType: 1, gainShowType: 0 } }`（每次 50 钻石换 100 体力） |
| 每日体力广告领取（`energyAd`） | 同上 | 看广告按钮：每日次数 `cfg_shop_effect.time`（4），已用次数是 `nums_limit` 第 40 项（下标 39）；同样受 `PlayerEnergyLimit` 限制；先看完激励视频（有免广告特权时跳过） | 同一 `UpCmdBuy`，`sdTargetData.sd_id` 为 1，`clientContext.buyItemType` 为 4（每次 50 体力） |
| 星辉兑换每日免费（`starShop`） | `DownCmdSEquipShopInfo.shopItems[{id,buyCount}]` + `cfg_s-equip-shop_product` | 解锁 `SEquipShop`（关卡 2）；`getFreeSEquipProduct` 取服务器列表里第一个配置为免费的（全表只有 id 1：星辉 ×1，`buyLimit 1`）；`buyCount < buyLimit` 可领 | `UpCmdSEquipShopBuy { shopItemId }` |
| 星际探索 领取（`idle`） | `DownCmdIdleBonusInfo` + `cfg_idle-bonus_value` | 解锁 `IdleBonus`（关卡 8）；`lastGainTime > 0` 且 `now - lastGainTime >= CoolDownTime(600 秒)` 且 `bonus` 非空可领 | `UpCmdGainIdleBonus {}`，随后客户端会重发 `UpCmdIdleBonusInfo {}` 取新状态（控制台照做） |
| 星际探索 快速探索·免费（`idleQuick`） | 同上 | `quickFreeCnt < FreeCount(1) + 特权卡 IdleFreeTimes` 可领 | `UpCmdGainQuickIdleBonus { type: 0 }` |
| 星际探索 快速探索·广告（`idleQuickAd`） | 同上 | 免费次数没用完时客户端不显示广告按钮（`incomplete`）；用完后它是广告按钮（`AdCount 3` 次），先看广告 | `UpCmdGainQuickIdleBonus { type: 1 }` |
| 十年集结 每日首发弹幕（`decadeDanmaku`） | `DownCmdDecadeUniteInfo.firstSend` + `cfg_decade-unite_danmaku` | 解锁 `DecadeUnite`（关卡 16）；`danmakuDiamondGained = !firstSend`；发的是配置里第一条预设弹幕「三亿手机的忠实陪伴！」 | `UpCmdDecadeUniteSendBullet { message: "", presetMessage }` |
| 十年集结 召集宝箱（`decadeInvite`） | `DownCmdDecadeUniteInfo.invite.{invitedNum,inviteRewardState}` + `cfg_decade-unite_invite` | 解锁 `DecadeUnite`；`invitedNum >= minInviteNum(1)` 且 `inviteRewardState !== 1`（每日一次） | `UpCmdGainDecadeUniteInviteReward {}` |

`cooldown` 是这次新加的判定：不是「已领完」，而是到某个时间点又能领，详情里带 `availableAt`（服务器时钟毫秒），页面显示倒计时。

### 广告条目

`PlatformMgrBase.rewardedVideoAd(type, onReward)`：账号有免看广告特权（`PrivilegeCardMgr.skipAD`，来自 `DownCmdPrivilegeCardInfo.privilegeCards` 里 `activating` 的卡，经 `cfg_privilege-card_data` / `cfg_privilege-card_privilege` 查到类型 2 `NoAd`「免看广告得奖励」）时**不看广告直接回调**；否则要真看完一段激励视频，回调里才发上面那些请求。控制台放不了广告，所以广告类条目（商店免费资源、寻宝免费抽、每日体力广告领取、星际探索广告快速探索）都带 `ad: true`，详情页在标题旁显示「广告」徽标；规则满足时判 `claimable`，领取时直接发真机看完广告后发的那条请求，**能不能领到以服务端的回答为准**（服务端拒绝就是 502「领取失败：…」，本地不应用任何状态）。「免看广告」特权不改变条目的可领取与否，只影响两处：`UpCmdBuyStoreFree` 的 `num`（有特权 `dailyLimit - buyCnt`，一次领完当天剩余；没有就 `num = 1`，一次广告一个），以及特权卡的 `IdleFreeTimes`（快速探索免费次数 +1）。

### 主界面请求（`UpCmdMultiRequest`）

真机主界面 `NetHandleCloverImpl.fetchPlayerData()` 在每次进入主界面时，用 `startRecordBatchRequests` / `finishRecordBatchRequests` 把主界面的全部数据请求打包成**一条** `UpCmdMultiRequest`（`cmdId 300`）发出去。`packages/features/src/main-page.ts` 的 `MAIN_PAGE_REQUESTS` 按真机调用顺序复刻了全部 **82 个调用点**（含条件和字段）：

- 每个子请求是完整的请求体：带自己的 `head` 和自己的 `head.cmdSequence`（接着前一条序号递增），不是裸 data；外层 `UpCmdMultiRequest` 再占下一个序号。只有外层加密（`ns.e`），子请求以 JSON 留在 `requests` 数组里。
- 顺序、字段和条件与客户端一致：按 `SystemUnlockMgr` 的解锁状态跳过未开放功能的请求（如 `DecadeUnite`、`SEquipShop`、`GuildShow`/`GuildOpen`、`FestivalSignBonus`、`MultiTower` 等），按活动时间判断（圆月活动、每月基金、节日签到、多塔基金），并按 `isReturnPlayer`、公会 id、`smax` 等条件跳过；带参数的字面量也照真机写（如 `UpCmdTurnTableShow { isRefresh: false }`、`UpCmdSEquipShopInfo { manualOpen: false }`、`UpCmdGuildInfo { isWaitJumpGuildHome: false }`、`UpCmdFriendRank { rankType: 1 }`、`UpCmdRelationshipInfo { type: 1 }` 与 `{ type: 2 }`、`UpCmdMultiTowerInfo { stageType: 13 }`、`UpCmdRefreshShopInfo { shopType: 1 }`、`UpCmdPVPShopShow { refresh: false }`）。
- 应答 `DownCmdMultiRequest.responses[{ cmdId, data }]` 里的 `data` 是完整的子应答（带自己的 `head`）。控制台先按位置、`cmdId` 对得上时就按位置匹配，否则按尚未匹配的 `cmdId` 匹配，所以重复的 `UpCmdRelationshipInfo` 也能分开；某个子请求失败（`success: false`）只是该子应答不可用，不影响整批，外层失败才整批没有数据。
- 成功的子应答按各自下行命令名存进快照的 `panels_json`（如 `DownCmdIdleBonusInfo`、`DownCmdStorePeriodInfo`、`DownCmdFundInfo`），每日免费判定读取的就是这些数据；快照里同时保留其他主页面板的应答。某个面板没有应答或服务器回失败时该面板数据留空，相关条目判 `unknown`，不领。

扫码登录成功和上线时在登录管线之后发一次；「刷新数据」发 `UpCmdIndex` 后再发一遍同样的批次（真机 `refreshDaily` 的做法），上下文取新索引里的关卡进度、`smax` 和当前公会 id。`DownCmdGuildInfo` 会同步 `guildId`，没在公会时跳过 `UpCmdGuildDetail`。领每日条目后不重拉面板，而是像客户端一样把应答应用到本地状态（`applyDailyClaim`：`refreshStoreFrees`、`refreshBuyCnt`、`refreshNodesState`、`setOneTreasureHuntData`、`onLotterySuccess`、`updateProductData`、`handleResponse` 等）存回快照，只重发 `UpCmdIndex`。领取中途失败（可能有请求已经发出去）时会先把面板重拉一遍再报 502。

## 签到奖励（`signs.ts`）

签到面板来自主界面批次：`DownCmdNewbieBonusInfo`（新手签到）、`DownCmdDailyBonusInfo`（每日累计签到与累计天数宝箱），配置来自 `cfg_newbie-bonus_data`、`cfg_daily-bonus_data`、`cfg_daily-bonus_total`。控制台按 `SignMgr` / `SignData` 的规则判定：

| 项 | 数据 | 规则 | 请求 |
|---|---|---|---|
| 新手签到 | `DownCmdNewbieBonusInfo.{days,gainDays}` + `cfg_newbie-bonus_data` | 解锁 `SevenSign`（关卡进度）；`day <= days` 且不在 `gainDays` 即为可领；一次领取全部可领天数 | `UpCmdGainNewbieBonus { days: [可领天数…] }` |
| 每日累计签到 | `DownCmdDailyBonusInfo.{days,gainDays}` + `cfg_daily-bonus_data` | 解锁 `ContinueSign`（关卡进度）；`day <= days` 且不在 `gainDays` 为可领；一次领取全部可领天数 | `UpCmdGainDailyBonus { days: [可领天数…] }` |
| 累计天数宝箱 | `DownCmdDailyBonusInfo.{totalDays,curTotalDays,totalPeriodSize,gainTotalDays}` + `cfg_daily-bonus_total` | 每个宝箱的本地天数 `n = dayId + curTotalDays - totalPeriodSize`；`n <= totalDays` 且不在 `gainTotalDays` 为可领；否则显示 `累计 totalDays/n 天` | `UpCmdGainTotalDailyBonus { day: n }` |

每日首次登录上线（扫码登录或点「上线」完成登录管线与主界面批次后）会自动领取当前所有可领的签到天数与宝箱；领取后按客户端处理器更新 `DownCmdNewbieBonusInfo` / `DownCmdDailyBonusInfo`。刷新与手动领取遵循同一判定，不在可领状态时不发请求。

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

产出 `packages/features/src/generated/game-tables.ts`（随 `@ltzj/features` 编译，不需要运行时读文件）：`systemUnlock`（144 行）、`actionAwards`（16 行）、`rewards.task` / `achievement` / `activity`、`stages`（普通与英雄模式每个大关的小关数，以及各小关的名字/类型/次数/体力/掉落 `stages.{normal,hero}.info`）、扫荡用的 `boss.{stages,weeklySubStages}`（BOSS 4 个大关 × 5 个难度的名字/次数/金币 `prize`/掉落与解锁关卡 `unlocks`，来自 `stage_boss_*`、`cfg_client_init_data` 第 52/118 行）、`vip.timesAdd`（`cfg_vip_data` 的挑战次数加成与英雄体力减免 `StoryType1TimesAdd` / `StoryType2TimesAdd` / `HeroModeCostTimesAdd` / `HeroModeCostEnergyReduce`）、`optionPrize`（`cfg_battle-option-prize_data` 的自选奖励槽位）、`util.MarsFunctionAvaliable`，活跃度与战令用的 `dailyTasks`、`passes.{monthly,daily,fuel,catchUp,multiTower}`，每日免费用的 `store.{free,period,goods}`、`funds`、`treasureAd`、`starShop`、`idle`、`privilege.{cards,privileges}`、`decade.{danmaku,minInviteNum}`，主界面活动请求判断时间窗用的 `moonBonusActivity`、`festivalSignBonusData`、`fundMonthlyValue`、`multiTowerFundActivity`，战队模块用的 `guild.{constants,contributes,dailyRewards,stageRewards,bosses,levels,sweepCard}`（扫荡卡取自 `cfg_client_init_data` 第 64 行的 `stageWipOutStr`），逐星长阶用的 `soloTower.{ticketLimit,sweepUnlockLevel,ticket,sweepRewards}`（逐星信标物品/上限取自 `cfg_solo-tower_constant`，各阶补给奖励取自 `stage_solo_tower_0_stage-info_solo-tower`），以及好友体力用的 `friendEnergy.{receiveLimit,receiveEnergy,sendLimit,sendEnergy}`。热更新只会带上它改过的文件，所以目录按顺序找，APK 的 `apk-extract/assets/assets/resources` 永远是最后一个。`scripts/hotupdate/apply.mjs` 应用热更后会自动重跑它。解码库是 `scripts/config/decode.mjs`（类的槽位布局直接从主包的 `Config.ts` 里解析，不用手抄）。

读主包里某个模块、某个枚举时用 `scripts/decrypt/bundle_module.mjs <主包> --list [正则]` / `--out DIR 模块名…`（用 babel 把 SystemJS 模块还原成可读的 JS）和 `scripts/decrypt/bundle_enum.mjs <主包> 枚举名…`。

## 控制台里的实现

- `@ltzj/features`：`unlock.ts`（`parseStageState` → `stageCounts` → `systemLock`）、`rewards.ts`（`judgeReward` / `judgeActionAward` / `judgeMail`）、`passes.ts`（`activityRewards` / `passRewards` / `claimPass` / `applyPassClaim`：活跃度与战令、基金奖励的判定和领取）、`solo-tower.ts`（`soloTowerView`：逐星长阶进度、每日逐星信标与逐星补给判定）、`friend-energy.ts`（`friendEnergyView` / `applyFriendEnergy`：好友体力一键收赠判定与应答应用）、`main-page.ts`（`MAIN_PAGE_REQUESTS` / `MainPage`：按真机顺序和条件把 82 个主界面请求打包成一条 `UpCmdMultiRequest`）、`daily.ts`（`dailyEntries` / `claimDaily` / `applyDailyClaim`：每日免费的判定、领取请求序列、把应答应用到本地；`ad: true` 的条目是要看广告的），每个条目给出一个判定：
  `claimable` 可领取；`locked` 功能未解锁；`notStarted` / `ended` 活动未开始 / 已结束；`cooldown` 冷却中（带 `availableAt`）；`incomplete` 进度未完成；`limit` 已达持有上限（客户端自己就不发请求，如逐星信标超过 100 个）；`claimed` 已领取；`unsupported` 只有真机在它的平台上才能领（或不在这个入口领）；`unknown` 控制台没有足够的数据判断。
- 心跳应答如果是 `head.success: false, head.state: 16, msg: "会话已失效，请重新登录"`，`Heartbeat` 会停止并触发 `sessionExpired`，控制台随即把该账号下线并广播 SSE `kind: "account"`、`reason: "session-expired"`。
- `apps/web/server/game/snapshot.ts` 的 `accountRewards` 给每个条目附上配置表里的名字、描述、进度上限和判定，再加上 `daily`（每条带 `groupName` 所在位置）；时间用在线时的服务器时钟（`protocol.clock`），详情里同时给出 `serverNow` 供页面倒计时用。
- `manager.claim` 只对 `claimable` 的条目发请求，其余直接回 409 并带上原因，一个字节都不发。**`unknown` 永远不发。** 每日条目（`{ kind: 'daily', key }`）走 `claimDaily` 的请求序列，其余同上。
- 详情页的奖励卡片先展示活跃度（任务进度 + 五档阶段奖励）、战令与基金（每个战令/基金可展开看等级档位与任务奖励）、签到、逐星长阶（每日逐星信标、持有信标数与逐星补给兑换按钮）和好友体力（好友数、今日已收 `N/30`、可领取/可回赠人数与一键收赠按钮）；通用奖励再分「可领取」「不可领取」两个 tab（标签带数量，默认停在有条目的那个），每个 tab 里按日常任务 / 任务 / 成就 / 活动 / 行动奖励 / 系统邮件 / 每日免费分栏（`lg` 两栏）；「不可领取」里每个条目带判定徽标和原因，只有「可领取」里的才有「领取」按钮；要看完广告的每日条目带「广告」徽标；倒计时（寻宝免费抽、星际探索冷却）按服务器时钟每秒走。

实测（2026-12-27，对库里两份快照跑判定，与日志里服务器的回答一致）：关卡 128 的账号，奖励中心全是 `incomplete`（VIP 专属每日任务 0/1、首杀 15-7 BOSS 0/1、无尽模式IV 805/1000）；关卡 5 的账号，月卡礼包 / 时光赠礼 / 逐星信标 / 联邦采购站 / 活力礼包都是 `locked`。

## 战队（战队 BOSS / 战队捐献）

战队模块的数据来自 `DownCmdGuildInfo`（主界面批次；`info.bossInfo` 带玩家 BOSS 数据）、`DownCmdGuildDetail`（`info.guildInfo` 里的名称/等级/经验/成员数）和 `UpCmdGuildBossInfo { bossInfo, bossPlayerInfo }`；详情和 BOSS 信息不在主界面批次里，由「刷新战队」按真机打开界面的顺序补发（`UpCmdGuildInfo` → 在战队中时 `UpCmdGuildDetail { guildId }` → 战队 BOSS 解锁时 `UpCmdGuildBossInfo`）。判定规则与请求：

- **战队 BOSS 扫荡**（`GuildBossMgr.sweepBattle`）：`SystemUnlock.GuildBoss` 解锁（通过关卡 64）、`now < bossBattleOverTime`、`now >= canChallengeTime`、`weekDmgMax > 0`、`dailyChallengeTotalTimes - bossChallengeTimes > 0`、背包里扫荡卡数量 >= `sweepConsumptionNum`（5）。扫荡卡是 `stageWipOutStr = "14,1,100,0"` 对应的背包物品（`type` 14、`sd_id` 1、`quality` 100、`level` 0），请求 `UpCmdGuildBossSweep { sweepCardId: 该物品的 id }`；扫荡预计伤害 `max(floor(weekDmgMax × guildBossSweepPercent / 100), dailyDmgMax)`，成功后扣掉 5 张扫荡卡并应用应答的 `bossDamage / bossChallengeTimes / bossCurStage / bossCurHpPercent`。
- **每日伤害奖励**（`cfg_guild_bossDailyReward`，`type = 1`）：按 `id` 顺序累计上一个档位的伤害 `lastDamage`，进度 `(bossDamage - lastDamage) / (damage - lastDamage)`；`!gain && bossDamage >= damage` 可领取，发 `UpCmdGainGuildBossReward { activityId, type: 1 }`，应答 `gainRewardIds` 写回 `dailyRewardGainedIds`。
- **阶段奖励**（`cfg_guild_bossStageReward`，`type = 2`）：客户端列表按钮条件为 `!gain && (bossCurStage > stage || stageMax)`（`stageMax` 是达到最后一阶段且血量 >= 100%），可领取时发 `UpCmdGainGuildBossReward { activityId, type: 2 }`，应答 `gainRewardIds` 写回 `stageRewardGainedIds`；展示顺序与客户端一致（可领取 → 进行中 → 已领取 → 阶段升序）。
- **战队捐献**（`cfg_guild_contribute`，`GuildMgr` / `PopupGuildContribute`）：type 1 金币每次 2000、type 2 钻石每次 50，每日各 3 次；`contributeData[{ type, count }]` 记录已捐次数。客户端按钮只有 `num = 1` 和 `num = remainTimes` 两种；请求 `UpCmdGuildContribute { type, num }`，成功后按应答更新 `contributeData.count`、战队币 `coin`、战队等级/经验（`DownCmdGuildDetail.info.guildInfo`）、玩家金币/钻石；应答 `state !== 0` 视为失败（`state` 是 `GuildNetResultState`，如 16 未加入战队）。
- 服务端模块：`packages/features/src/guild.ts` 的 `guildView`（解析、判定、预计伤害、奖励列表）与 `applyGuildBossReward` / `applyGuildBossSweep` / `applyGuildContribute`（把应答应用到快照）；`apps/web/server/game/manager.ts` 的 `accountGuild` / `refreshGuild` / `guildAction` 负责在线校验、发送客户端请求、更新快照并返回视图。

## 关卡扫荡（快速扫荡 / BOSS 模式扫荡）

扫荡模块的数据来自主界面批次存下的 `DownCmdBattleArray`（普通模式 `battleArrayPo` 的 `stars` / `nums` 字符串 `"#大关,小关-值"`、`battle_array` / `b_location` / `unlockId`）、`DownCmdHeroPkData`（英雄模式 `stage` / `subStage` / `unlock` / `stars[]` / `nums[]`）、`DownCmdBossPkData`（`dailyNum` 免费券、`dailyBuyNum` 可购买次数、`finished[]` 已击败、`nums[]` 剩余次数）与 `DownCmdBattleOptionPrizeInfo`（已选的自选奖励）；关卡配置来自 `stages.*.info`、`boss.stages`、`vip.timesAdd`、`optionPrize`。判定规则与请求：

- **普通/英雄关卡扫荡**（`StageUIMgr.sendSweepRequestData` / `PopupQuickSweep` / 关卡详情「扫荡」）：`SystemUnlock.StageSweep`（通过关卡 24）未开启时不发；快速扫荡入口还要求 `QuickSweepNormal`（通过关卡 64）或 `QuickSweepHero`（通过英雄难度关卡 8）；小关必须三星（`starNum >= 3`）；背包里扫荡卡（`stageWipOutStr = "14,1,100,0"`，`type` 14 / `sd_id` 1 / `quality` 100 / `level` 0）至少 1 张；`remainTimes = (limitNum < 0 ? 9999 : limitNum) + VIP 次数加成 - todayTimes > 0`（普通模式精英/BOSS 关卡用 `StoryType1TimesAdd` / `StoryType2TimesAdd`，英雄模式 BOSS 关卡用 `HeroModeCostTimesAdd`）；体力 >= 关卡 `energyCost`；背包未满。请求 `UpCmdSweep { type: 0 | 3, id: 大关, subId: 小关, sweepCardId: 扫荡卡的背包 id }`，每次消耗 1 张扫荡卡和该关体力，成功后把 `todayTimes` + 1、扣体力与扫荡卡（客户端 `DownCmdSweep` 的 `setTodayTimes` + 请求资源扣除），并重读 `UpCmdIndex`。列表只包含玩家进度内且 `unlockId` 以内的小关，排序与客户端一致（剩余次数 > 0 → 三星 → 大关/小关倒序）。
- **活动模式扫荡**（`UpCmdPeriodSweep { count, id, subId }`）：仅激活的特权卡带 `PrivilegeType.ActivitySweep` 时显示扫荡按钮；`SystemUnlock.StagePeriod`（通过关卡 16）开启，各难度按 `periodUnlocks`（通过关卡 16/40/64/88，`getFriendStageNum` 计算）解锁；要求 `DownCmdPeriodPkData.nums[].isOpen` 今日开放、`finished` 已通关、`nums[].remains > 0`、体力 >= 关卡 `energyCost × count`、背包未满（导弹猎场 `stageId=2` 跳过背包检查）；成功后扣体力与剩余次数（`applyPeriodSweep`），不消耗扫荡卡。无特权卡时的 `StageMultiActivity`（通过关卡 72）是「闪击」多倍挑战（真实战斗，不是扫荡）。
- **BOSS 模式扫荡**（`UIStageBossDetail.onBtnSweepClick` / `PopupMultiBattle`）：仅激活的特权卡带 `PrivilegeType.BossSweep` 时显示扫荡按钮；`SystemUnlock.StageBoss`（通过关卡 32）开启；各难度解锁所需关卡来自 `bossModeUnlocks`（通过关卡 32/48/64/88/92，按 `getFriendStageNum(stage, sub)` 计算）；`DownCmdBossPkData.finished` 里有该 BOSS（已通关）；极难（sub3）与噩梦（sub4）检查 `battleOptionPrizeData` 的自选奖励是否已全部选完（`DownCmdBattleOptionPrizeInfo`）；`dailyNum + dailyBuyNum > 0`；剩余次数 > 0；金币 >= `boss-info-data.prize`（500/1000/1500/3000/10000）；背包未满。一次最多 `min(剩余次数, 免费券 + 可买次数)` 次（`bossModeWeeklySubStages` 的噩梦按周刷新、固定 1 次）；请求 `UpCmdBossSweep { count, id: 大关, subId: 难度 }`，消耗金币 `prize × count` 和 1 张/次 BOSS 挑战券（免费券用完按 `bossPkCost1` 用钻石购买，`getBossTicketPrize(s)`），成功后扣剩余次数、`dailyNum` / `dailyBuyNum`、金币与钻石，并重读 `UpCmdIndex`。BOSS 扫荡不消耗扫荡卡与体力。
- 服务端模块：`packages/features/src/sweep.ts` 的 `sweepView`（视图与判定）、`bossSweepCost`（一次 BOSS 扫荡的金币/券/钻石消耗）、`applyStageSweep` / `applyBossSweep`（把成功结果应用到保存的 index/panels）；`apps/web/server/game/manager.ts` 的 `accountSweep` / `sweepAction` 负责在线校验、发送请求、保存快照并重拉索引。

## 还没有覆盖的

- 主界面 `UpCmdMultiRequest` 已按真机的 82 个调用点和条件复刻，应答整体存进快照；详情页目前只用其中每日免费相关的面板、特权卡和战队面板（`DownCmdGuildInfo`，外加战队模块单独刷新得到的 `DownCmdGuildDetail` / `DownCmdGuildBossInfo`），活动、排行榜、商店等其余面板的应答已存下但没有展示。
- 活动类行动奖励（燃料、礼包、采购站）的判定还没接上主界面批次里的活动面板应答（月卡、节日签到、每月基金、多塔基金、回归、采购站等），所以仍一律 `unknown`，不领。要领就得按客户端对应界面的条件解析这些面板；其中每月基金、每日基金、追赶基金和裂隙远征令已经按各自面板接入了奖励模块。
- 战令 / 基金里带自选奖励（`*OptionReward`）的档位需要在客户端选择，控制台无法确认选择，判 `unknown` 不领；裂隙远征令的任务只展示奖励，不能单独领取。
- 客户端还有一些不在主界面批次里的请求没有复刻（如聊天心跳的定时器、`UpCmdBestHistory`、每周优势装备刷新、抖音端专属请求），控制台只发登录管线、主界面批次、刷新和领取所需的请求。
- 控制台不会放激励视频：标「广告」的条目（商店免费资源、寻宝免费抽、星际探索广告快速探索）直接发真机看完广告后发的请求，领没领到以服务端回答为准（拒绝时就是 502「领取失败：…」，状态不变）。
- `SystemUnlockMgr` 里 `EndlessWorldPvp` 的一条额外规则（无尽最高分为 0 时也算锁），领取用不到，没有实现。
- 游戏俱乐部走 `UpCmdGameClubGain`，不在领取范围内。
