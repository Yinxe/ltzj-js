# 接口目录（自动生成）

> 由 `node scripts/net/catalog.mjs` 从 `hot-update/39edeb29.decrypted/assets/main/index.53928.js` 生成，请勿手改。
> 完整字段、默认值和响应字段以 `packages/protocol/data/api.json` 为准；说明见 `docs/api.md`。

## 常量

| 项 | 值 |
|---|---|
| buildVersion | `13310` |
| clientVersion | `"1.33.10"` |
| cdnUrl | `"https://wxmini-cdn.jj5agame.com/clover"` |
| requestHeadVersion | `0` |
| channel / env | `android-official / prod` |

## 区服（cfg_zone_data）

| id | 常量 | 名称 | url | 备用 url | 实时战斗 wss |
|---|---|---|---|---|---|
| 0 | ZONE_TRAIL | 体验服 | `https://clover-exp.lightboat.games/p.f` | — | `wss://clover-unit.lightboat.games/p.u` |
| 1 | ZONE_OPE | 运维服 | `https://clover-opt.lightboat.games/p.f` | — | — |
| 2 | ZONE_REVIEW | 评审服 | `https://clover-wxrev.lightboat.games/p.f` | — | — |
| 3 | ZONE_RELEASE | 正式服 | `https://wxmini.jj5agame.com/p.f` | `https://clover-wxmini.lightboat.games/p.f` | `wss://wxmini-unit.jj5agame.com/p.u` |
| 4 | ZONE_DESIGN | 策划服 | `https://clover-dev.lightboat.games/p.f` | — | `wss://clover-unit.lightboat.games/p.u` |
| 5 |  | 审核服 | `https://clover-rev.lightboat.games/p.f` | — | — |
| 6 |  | qa服 | `https://clover-qa.lightboat.games/p.f` | — | `wss://clover-unit.lightboat.games/p.u` |
| 7 |  | Android评审服 | `https://clover-irev.lightboat.games/p.f` | — | — |
| 8 |  | iOS评审服 | `https://clover-arev.lightboat.games/p.f` | — | — |
| 9 |  | 抖音评审服 | `https://clover-dyrev.lightboat.games/p.f` | — | — |
| 10 |  | 活动服 | `https://clover-act.lightboat.games/p.f` | — | `wss://clover-unit.lightboat.games/p.u` |
| 11 |  | 关卡服 | `https://clover-stage.lightboat.games/p.f` | — | `wss://clover-unit.lightboat.games/p.u` |
| 12 |  | 本地 | `http://127.0.0.1:18080/p.f` | — | — |
| 13+ | | 开发机 ×18 | `http://192.168.x.x:18080/p.f` | | |

## HTTP 通道命令（500 个上行，按 cmdId）

POST `<zone.url>/p.f`，请求体 = `ns.e`/`ns.ge` 加密后的 JSON。字段列：`name` 为不设则不发送，`name=value` 为默认值，`name=<expr>` 为运行时表达式。

| id | 上行命令 | 请求类 | 字段 | 下行 | 处理模块 |
|---|---|---|---|---|---|
| 0 | `UpCmdTest` | `TestRequestData` | clientSayHello | 1000 `DownCmdTest` | — |
| 1 | `UpCmdIndex` | `IndexRequestData` | — | 1001 `DownCmdIndex` | NetHandleCloverImpl.ts, PopupEndlessCupJoin.ts, PopupWorldChickenJoin.ts, SceneMain.ts, UIEndlessBuyReady.ts, UIEndlessFriendRank.ts, UIEndlessWorldPvp.ts, UILogin.ts, UIMainPage.ts |
| 2 | `UpCmdOwnLogin` | `OwnLoginRequestData` | account | 1002 `DownCmdOwnLogin` | UILogin.ts |
| 3 | `UpCmdLogin` | `LoginRequestData` | openId, flowType, paymentType, paymentChannel | 1003 `DownCmdLogin` | NetConnection.ts, UILogin.ts |
| 4 | `UpCmdUpgrade` | `UpgradeRequestData` | id, ids | 1004 `DownCmdUpgrade` | ItemMgr.ts |
| 5 | `UpCmdAdvance` | `AdvanceRequestData` | id, index, ids | 1005 `DownCmdAdvance` | ItemMgr.ts |
| 6 | `UpCmdEquip` | `EquipRequestData` | type, id | 1006 `DownCmdEquip` | ItemMgr.ts |
| 7 | `UpCmdSell` | `SellRequestData` | ids | 1007 `DownCmdSell` | ItemMgr.ts, PopupQuickSale.ts |
| 8 | `UpCmdSendGoods` | `SendGoodsRequestData` | rewardData, mailRewardData, balance, flushData, battle_array, b_location, vipLevel, heroStage, heroSubstage, costEnergy, dailyTask, expedition, fundMonthlyExp, pilotToMax …(+21) | 1008 `DownCmdSendGoods` | NetHandleCloverImpl.ts |
| 10 | `UpCmdUseItem` | `UseItemRequestData` | id | 1010 `DownCmdUseItem` | — |
| 11 | `UpCmdBuy` | `BuyRequestData` | shopIndex, sdTargetData, adBuy, specialTreasureId, clientContext=null | 1011 `DownCmdBuy` | ShopMgrImpl.ts, WishlistMgr.ts |
| 13 | `UpCmdPveGameEnd` | `PveGameEndRequestData` | aidTime, ashTime, totalDashTime, boomATK, bombMinCD, autoBombMinCD, bossCount, bossLarge, bossLargeScore, bossReward, bossSmall, bossSmallScore, comboTotalNum=0, comboNum …(+138) | 1013 `DownCmdPveGameEnd` | NetMgr.ts, UIMainPage.ts |
| 14 | `UpCmdGainDailyTaskReward` | `GainDailyTaskRewardRequestData` | index | 1014 `DownCmdGainDailyTaskReward` | DailyTaskMgr.ts |
| 15 | `UpCmdGainLoginReward` | `GainLoginRewardRequestData` | — | 1015 `DownCmdGainLoginReward` | — |
| 16 | `UpCmdHeartbeat` | `HeartbeatRequestData` | maxSysNoticeId, maxGiftMsgId, maxSysMsgId, lastBulletinId, pt, someData=[], data1=[], gbSyncSwitch, gbEquipSync, gbFightSync | 1016 `DownCmdHeartbeat` | GuildMgr.ts, MaintainMgr.ts, NetConnection.ts, NetHandleCloverImpl.ts, PopupEndlessTierBattleResult.ts, PopupEndlessWorldPvpBattleResult.ts, PopupMaintainPreNotice.ts, UIEndlessWorldPvpBattleInfo.ts, UIGalaxyBattleMain.ts, UIWorldChickenMain.ts |
| 17 | `UpCmdFeedback` | `FeedbackRequestData` | msg | 1017 `DownCmdFeedback` | — |
| 18 | `UpCmdGiftEnergy` | `GiftEnergyRequestData` | ids | 1018 `DownCmdGiftEnergy` | — |
| 19 | `UpCmdSysmsgItem` | `SysmsgItemRequestData` | ids, type | 1019 `DownCmdSysmsgItem` | MessageMgr.ts |
| 20 | `UpCmdSendEnergy` | `SendEnergyRequestData` | fuid | 1020 `DownCmdSendEnergy` | — |
| 21 | `UpCmdGainReward` | `GainRewardRequestData` | type, id, ids, rewardIndex | 1021 `DownCmdGainReward` | RewardMgr.ts |
| 22 | `UpCmdUnlockPve` | `UnlockPveRequestData` | id | 1022 `DownCmdUnlockPve` | StageUIMgr.ts |
| 23 | `UpCmdEnergySwitch` | `EnergySwitchRequestData` | energySwitch | 1023 `DownCmdEnergySwitch` | — |
| 24 | `UpCmdGuide` | `GuideRequestData` | step | 1024 `DownCmdGuide` | GuideMgr.ts |
| 25 | `UpCmdRandData` | `RandDataRequestData` | — | 1025 `DownCmdRandData` | — |
| 26 | `UpCmdFriendData` | `FriendDataRequestData` | fuid, battleMode, param | 1026 `DownCmdFriendData` | GameFriendsMgr.ts |
| 27 | `UpCmdEnergy` | `EnergyRequestData` | — | 1027 `DownCmdEnergy` | NetHandleCloverImpl.ts |
| 28 | `UpCmdQqLogin` | `QqLoginRequestData` | openid, openkey, openkeyExpire, refresh_token, pt, pf, pfkey, ClientVersion, SystemSoftware, SystemHardware, TelecomOper, Network, ScreenWidth, ScreenHight …(+6) | 1028 `DownCmdQqLogin` | — |
| 29 | `UpCmdQqShare` | `QqShareRequestData` | share_type, fuids, title, summary, previewText, image_url, target_url, pt, accessToken | 1029 `DownCmdQqShare` | — |
| 30 | `UpCmdQqGetBalance` | `QqGetBalanceRequestData` | pt, amount | 1030 `DownCmdQqGetBalance` | — |
| 34 | `UpCmdRecharge` | `RechargeRequestData` | balance, genBalance | 1034 `DownCmdRecharge` | — |
| 35 | `UpCmdRandomSupply` | `RandomSupplyRequestData` | — | 1035 `DownCmdRandomSupply` | — |
| 36 | `UpCmdPlayerLogout` | `PlayerLogoutRequestData` | OnlineTime, PlayerFriendsNum, ClientVersion, SystemSoftware, SystemHardware, TelecomOper, Network, ScreenWidth, ScreenHight, Density, LoginChannel, CpuHardware, Memory, GLRender …(+2) | 1036 `DownCmdPlayerLogout` | — |
| 37 | `UpCmdAntiData` | `AntiDataRequestData` | strData | 1037 `DownCmdAntiData` | — |
| 38 | `UpCmdReportRechargeFail` | `ReportRechargeFailRequestData` | — | 1038 `DownCmdReportRechargeFail` | — |
| 39 | `UpCmdUseSupply` | `UseSupplyRequestData` | supply | 1039 `DownCmdUseSupply` | — |
| 40 | `UpCmdModule` | `ModuleRequestData` | target | 1040 `DownCmdModule` | ItemMgr.ts |
| 41 | `UpCmdGetIosPreview` | `GetIosPreviewRequestData` | clientVersion | 1041 `DownCmdGetIosPreview` | — |
| 42 | `UpCmdGetNotice` | `GetNoticeRequestData` | — | 1042 `DownCmdGetNotice` | — |
| 43 | `UpCmdSecRoundStartData` | `SecRoundStartDataRequestData` | BattleID, ClientStartTime, UserName, Mapid, RoundMode, UserType1, UserLevel1, UserInfo1, UserType2, UserLevel2, UserInfo2, UserType3, UserLevel3, UserInfo3 …(+16) | 1043 `DownCmdSecRoundStartData` | — |
| 44 | `UpCmdSecRoundEndData` | `SecRoundEndDataRequestData` | stageId, subStageId, stageType, bossIds, BattleID, ClientEndTime, ClientVersion, Result, PauseTime1, PauseTime2, PauseTimeDetail, PauseTimeIntervalDetail, MoveUpTotal, MoveDownTotal …(+64) | 1044 `DownCmdSecRoundEndData` | — |
| 45 | `UpCmdSecRoundEndCountData` | `SecRoundEndCountDataRequestData` | BattleID, UserPlaneHP, UserPlaneInitHP, AttactUserMax, AttactUserMin, AttactUserCount, AttactUserTotal, UserDeathCount, UserReviveCount, UserDeathSite, HealHpCount, HealHpMax, HealHpMin, HealHpTotal …(+112) | 1045 `DownCmdSecRoundEndCountData` | — |
| 46 | `UpCmdRechargeMoney` | `RechargeMoneyRequestData` | id | 1046 `DownCmdRechargeMoney` | StoreMgr.ts |
| 48 | `UpCmdPveGame1` | `PveGame1RequestData` | type, id, subId, targets, md5s, fuid, pvpAreaId, hyperBossType, multi, hyperBossStageId, galaxyBattleStarLv, galaxyBattleStarId, galaxyBattleCometId, galaxyBattleTeamFight …(+2) | 1048 `DownCmdPveGame1` | CurseBattleMatchLoadingAdapter.ts, PopupLoadingAnim.ts, PopupLoadingAnim.ts, PopupRoomLoading.ts, StageUIMgr.ts |
| 49 | `UpCmdFriendList` | `FriendListRequestData` | — | 1049 `DownCmdFriendList` | NetHandleCloverImpl.ts |
| 50 | `UpCmdBestHistory` | `BestHistoryRequestData` | — | 1050 `DownCmdBestHistory` | NetHandleCloverImpl.ts |
| 51 | `UpCmdBattleArray` | `BattleArrayRequestData` | — | 1051 `DownCmdBattleArray` | NetHandleCloverImpl.ts, StageUIMgr.ts |
| 52 | `UpCmdTopBulletin` | `TopBulletinRequestData` | lastTopBulletinVersion | 1052 `DownCmdTopBulletin` | — |
| 53 | `UpCmdBossPkData` | `BossPkDataRequestData` | — | 1053 `DownCmdBossPkData` | NetHandleCloverImpl.ts, StageUIMgr.ts |
| 54 | `UpCmdSplit` | `SplitRequestData` | id | 1054 `DownCmdSplit` | ItemMgr.ts |
| 55 | `UpCmdGainVIPFirstPrize` | `GainVIPFirstPrizeRequestData` | vipLevel | 1055 `DownCmdGainVIPFirstPrize` | VipMgr.ts |
| 56 | `UpCmdInvite` | `InviteRequestData` | snsType | 1056 `DownCmdInvite` | — |
| 57 | `UpCmdMix` | `MixRequestData` | id, ids | 1057 `DownCmdMix` | ItemMgr.ts |
| 58 | `UpCmdAidRequestList` | `AidRequestListRequestData` | — | 1058 `DownCmdAidRequestList` | NetHandleCloverImpl.ts |
| 59 | `UpCmdAidInvitationList` | `AidInvitationListRequestData` | — | 1059 `DownCmdAidInvitationList` | MessageMgr.ts, NetHandleCloverImpl.ts |
| 60 | `UpCmdGainAidReward` | `GainAidRewardRequestData` | — | 1060 `DownCmdGainAidReward` | MessageMgr.ts |
| 61 | `UpCmdSingleGuide` | `SingleGuideRequestData` | singleGuideType, stepValue | 1061 `DownCmdSingleGuide` | GuideMgr.ts |
| 62 | `UpCmdPullback` | `PullbackRequestData` | fuid | 1062 `DownCmdPullback` | — |
| 63 | `UpCmdTurnTableShow` | `TurnTableShowRequestData` | isRefresh | 1063 `DownCmdTurnTableShow` | NetHandleCloverImpl.ts, TreasureWheelMgr.ts |
| 64 | `UpCmdTurnTableBuy` | `TurnTableBuyRequestData` | — | 1064 `DownCmdTurnTableBuy` | TreasureWheelMgr.ts |
| 65 | `UpCmdPilotMix` | `PilotMixRequestData` | sd_id, ids | 1065 `DownCmdPilotMix` | PilotMgr.ts |
| 66 | `UpCmdPilotUpgrade` | `PilotUpgradeRequestData` | id | 1066 `DownCmdPilotUpgrade` | PilotMgr.ts |
| 67 | `UpCmdPilotAdvance` | `PilotAdvanceRequestData` | id, ids | 1067 `DownCmdPilotAdvance` | PilotMgr.ts |
| 68 | `UpCmdPilotReplace` | `PilotReplaceRequestData` | pilotIdUp, pilotIdDown, stateType | 1068 `DownCmdPilotReplace` | PilotMgr.ts |
| 69 | `UpCmdTurnTableLastRefreshTime` | `TurnTableLastRefreshTimeRequestData` | — | 1069 `DownCmdTurnTableLastRefreshTime` | TreasureWheelMgr.ts |
| 71 | `UpCmdRogueShow` | `RogueShowRequestData` | refresh | 1071 `DownCmdRogueShow` | — |
| 72 | `UpCmdRogueBuy` | `RogueBuyRequestData` | position, index | 1072 `DownCmdRogueBuy` | — |
| 73 | `UpCmdRogueLastRefreshTime` | `RogueLastRefreshTimeRequestData` | — | 1073 `DownCmdRogueLastRefreshTime` | — |
| 74 | `UpCmdPeriodPkData` | `PeriodPkDataRequestData` | — | 1074 `DownCmdPeriodPkData` | NetHandleCloverImpl.ts, StageUIMgr.ts |
| 75 | `UpCmdHeroPkData` | `HeroPkDataRequestData` | — | 1075 `DownCmdHeroPkData` | NetHandleCloverImpl.ts, StageUIMgr.ts |
| 76 | `UpCmdUnlockPveHero` | `UnlockPveHeroRequestData` | id | 1076 `DownCmdUnlockPveHero` | StageUIMgr.ts |
| 77 | `UpCmdSweep` | `SweepRequestData` | type, id, subId, sweepCardId | 1077 `DownCmdSweep` | StageUIMgr.ts |
| 78 | `UpCmdMarsActivation` | `MarsActivationRequestData` | equips, showId | 1078 `DownCmdMarsActivation` | MarsMgr.ts |
| 79 | `UpCmdMarsDeactivation` | `MarsDeactivationRequestData` | marsId | 1079 `DownCmdMarsDeactivation` | — |
| 80 | `UpCmdEnterPVPArea` | `EnterPVPAreaRequestData` | pvpAreaId, multi | 1080 `DownCmdEnterPVPArea` | PopupLoadingAnim.ts, PopupLoadingAnim.ts, StageUIMgr.ts |
| 81 | `UpCmdQueryPVPMatch` | `QueryPVPMatchRequestData` | — | 1081 `DownCmdQueryPVPMatch` | PopupLoadingAnim.ts, PopupLoadingAnim.ts |
| 82 | `UpCmdPVPShopShow` | `PVPShopShowRequestData` | refresh | 1082 `DownCmdPVPShopShow` | EndlessWorldShopMgr.ts |
| 83 | `UpCmdPVPShopBuy` | `PVPShopBuyRequestData` | position, index | 1083 `DownCmdPVPShopBuy` | EndlessWorldShopMgr.ts |
| 84 | `UpCmdPVPShopLastRefreshTime` | `PVPShopLastRefreshTimeRequestData` | — | 1084 `DownCmdPVPShopLastRefreshTime` | — |
| 85 | `UpCmdCheckPVPResult` | `CheckPVPResultRequestData` | ids=[] | 1085 `DownCmdCheckPVPResult` | NetHandleCloverImpl.ts, UIEndlessWorldPvpBattleInfo.ts |
| 86 | `UpCmdIdleBonusInfo` | `IdleBonusInfoRequestData` | — | 1086 `DownCmdIdleBonusInfo` | NetHandleCloverImpl.ts |
| 87 | `UpCmdGainIdleBonus` | `GainIdleBonusRequestData` | — | 1087 `DownCmdGainIdleBonus` | IdleBonusMgr.ts |
| 88 | `UpCmdGainQuickIdleBonus` | `GainQuickIdleBonusRequestData` | type=0 | 1088 `DownCmdGainQuickIdleBonus` | IdleBonusMgr.ts |
| 89 | `UpCmdNewbieBonusInfo` | `NewbieBonusInfoRequsetData` | isRefresh | 1089 `DownCmdNewbieBonusInfo` | NetHandleCloverImpl.ts, SignMgr.ts, SignMgr.ts |
| 90 | `UpCmdGainNewbieBonus` | `NewbieGainBonusRequsetData` | days, isRefresh | 1090 `DownCmdGainNewbieBonus` | SignMgr.ts, SignMgr.ts |
| 91 | `UpCmdDailyBonusInfo` | `DailyBonusInfoRequsetData` | — | 1091 `DownCmdDailyBonusInfo` | NetHandleCloverImpl.ts, SignMgr.ts, SignMgr.ts |
| 92 | `UpCmdGainDailyBonus` | `GainDailyBonusRequsetData` | days | 1092 `DownCmdGainDailyBonus` | SignMgr.ts |
| 93 | `UpCmdGainTotalDailyBonus` | `GainTotalDailyBonusRequsetData` | day | 1093 `DownCmdGainTotalDailyBonus` | SignMgr.ts, SignMgr.ts |
| 94 | `UpCmdRandomAidFriendList` | `RandomAidFriendListRequestData` | — | 1094 `DownCmdRandomAidFriendList` | NetHandleCloverImpl.ts |
| 96 | `UpCmdBuyStoreFree` | `BuyStoreFreeRequestData` | id, num | 1096 `DownCmdBuyStoreFree` | StoreMgr.ts |
| 97 | `UpCmdGainStoreStage` | `GainStoreStageRequestData` | stageId, freeStoreId | 1097 `DownCmdGainStoreStage` | StoreMgr.ts |
| 98 | `UpCmdBuyStoreStage` | `BuyStoreStageRequestData` | stageId, orderId | 1098 `DowCmdBuyStoreStage` | — |
| 99 | `UpCmdPlaceOrder` | `PlaceOrderRequestData` | type, id, test, isIos, hasIosMidas | 1099 `DownCmdPlaceOrder` | PayMgr.ts |
| 100 | `UpCmdRechargeM2` | `RechargeM2RequestData` | id, orderId | 1100 `DownCmdRechargeM2` | StoreMgr.ts |
| 101 | `UpCmdBuyStorePeriod` | `BuyStorePeriodRequestData` | id, orderId | 1101 `DownCmdBuyStorePeriod` | StoreMgr.ts |
| 102 | `UpCmdSetInfo` | `SetInfoRequestData` | headUrl, nick | 1102 `DownCmdSetInfo` | NetHandleCloverImpl.ts |
| 103 | `UpCmdBuyStoreFirst` | `BuyStoreFirstRequestData` | orderId | 1103 `DownCmdBuyStoreFirst` | StoreMgr.ts |
| 104 | `UpCmdGainStoreFirst` | `GainStoreFirstRequestData` | dayId | 1104 `DownCmdGainStoreFirst` | StoreMgr.ts |
| 105 | `UpCmdBuyFund` | `BuyFundRequestData` | type, phaseId, orderId | 1105 `DownCmdBuyFund` | StoreMgr.ts |
| 106 | `UpCmdGainFund` | `GainFundRequestData` | type, phaseId, nodes | 1106 `DownCmdGainFund` | StoreMgr.ts |
| 107 | `UpCmdSetClientData` | `SetClientDataRequestData` | data | 1107 `DownCmdSetClientData` | — |
| 108 | `UpCmdGetClientData` | `GetClientDataRequestData` | — | 1108 `DownCmdGetClientData` | ClientData.ts |
| 109 | `UpCmdCdKey` | `CdKeyRequestData` | cdkeyCode | 1109 `DownCmdCdKey` | CdKeyMgr.ts |
| 110 | `UpCmdStoreFirstInfo` | `StoreFirstInfoRequestData` | — | 1110 `DownCmdStoreFirstInfo` | NetHandleCloverImpl.ts |
| 111 | `UpCmdFundInfo` | `UpCmdFundInfoRequestData` | — | 1111 `DownCmdFundInfo` | NetHandleCloverImpl.ts |
| 112 | `UpCmdTreasureHunt` | `UpCmdTreasureHuntRequesetData` | id | 1112 `DownCmdTreasureHunt` | NetHandleCloverImpl.ts, TreasureWheelMgr.ts |
| 113 | `UpCmdPrivilegeCardInfo` | `PrivilegeCardInfoRequestData` | — | 1113 `DownCmdPrivilegeCardInfo` | NetHandleCloverImpl.ts |
| 114 | `UpCmdBuyPrivilegeCard` | `BuyPrivilegeCardRequestData` | id, orderId | 1114 `DownCmdBuyPrivilegeCard` | PrivilegeCardMgr.ts |
| 115 | `UpCmdGainPrivilegeCard` | `GainPrivilegeCardRequestData` | id, dailyCnt | 1115 `DownCmdGainPrivilegeCard` | PrivilegeCardMgr.ts |
| 116 | `UpCmdStorePeriodInfo` | `StorePeriodInfoRequestData` | — | 1116 `DownCmdStorePeriodInfo` | NetHandleCloverImpl.ts |
| 117 | `UpCmdWxMiniLogin` | `WxMiniLoginRequestData` | code, username | 1117 `DownCmdWxMiniLogin` | UILogin.ts |
| 118 | `UpCmdPveRewardDouble` | `PveDoubleRewardRequestData` | mode | 1118 `DownCmdPveRewardDouble` | DoubleRewardMgr.ts |
| 119 | `UpCmdSetClientVars` | `SetClientVarsRequestData` | key, value | 1119 `DownCmdSetClientVars` | — |
| 120 | `UpCmdGetClientVars` | `GetClientVarsRequestData` | key | 1120 `DownCmdGetClientVars` | — |
| 121 | `UpCmdDecadeUniteInfo` | `DecadeUniteInfoRequestData` | — | 1121 `DownCmdDecadeUniteInfo` | NetHandleCloverImpl.ts |
| 122 | `UpCmdDecadeUniteInvite` | `DecadeUniteInviteRequestData` | invitePlatform=0, inviteTime=0, inviteUid="" | 1122 `DownCmdDecadeUniteInvite` | PlatformMgrBase.ts, PlatformMgrBase.ts |
| 123 | `UpCmdGainDecadeUniteInviteReward` | `GainDecadeUniteInviteRewardRequestData` | — | 1123 `DownCmdGainDecadeUniteInviteReward` | DecadeUniteMgr.ts |
| 124 | `UpCmdDecadeUniteSkin` | `DecadeUniteSkinRequestData` | skinId, equipIndex, activate | 1124 `DownCmdDecadeUniteSkin` | DecadeUniteMgr.ts |
| 125 | `UpCmdDecadeUniteSendBullet` | `DecadeUniteSendBulletRequestData` | message, presetMessage | 1125 `DownCmdDecadeUniteSendBullet` | PopupDecadeUniteSendDanmaku.ts |
| 126 | `UpCmdEndlessIndividualCupStart` | `EndlessIndividualCupStartRequestData` | — | 1126 `DownCmdEndlessIndividualCupStart` | EndlessCupMgr.ts, EndlessCupMgr.ts |
| 127 | `UpCmdEndlessIndividualCupInfo` | `EndlessIndividualCupInfoRequestData` | — | 1127 `DownCmdEndlessIndividualCupInfo` | EndlessCupMgr.ts, EndlessCupMgr.ts |
| 128 | `UpCmdEndlessIndividualCupGainReward` | `EndlessIndividualCupGainRewardRequestData` | — | 1128 `DownCmdEndlessIndividualCupGainReward` | EndlessCupMgr.ts |
| 129 | `UpCmdGainDecadeUniteMilestoneReward` | `GainDecadeUniteMilestoneRewardRequestData` | type, id | 1129 `DownCmdGainDecadeUniteMilestoneReward` | DecadeUniteMgr.ts |
| 130 | `UpCmdGainDecadeUniteDailyTasksReward` | `GainDecadeUniteDailyTasksRewardRequestData` | dayId, taskId | 1130 `DownCmdGainDecadeUniteDailyTasksReward` | DecadeUniteMgr.ts |
| 131 | `UpCmdGainDecadeUniteDailyTasksTotalReward` | `GainDecadeUniteDailyTasksTotalRewardRequestData` | nodeIndex | 1131 `DownCmdGainDecadeUniteDailyTasksTotalReward` | DecadeUniteMgr.ts |
| 132 | `UpCmdPeriodicGiftInfo` | `PeriodicGiftInfoRequestData` | — | 1132 `DownCmdPeriodicGiftInfo` | NetHandleCloverImpl.ts |
| 133 | `UpCmdPeriodicGiftGainReward` | `PeriodicGiftGainRewardRequestData` | activityId, giftId, rewardId, optionRewards | 1133 `DownCmdPeriodicGiftGainReward` | PeriodicGiftMgr.ts |
| 134 | `UpCmdBuyPeriodicGiftReward` | `BuyPeriodicGiftRewardRequestData` | id, orderId, optionRewards | 1134 `DownCmdBuyPeriodicGiftReward` | PeriodicGiftMgr.ts |
| 135 | `UpCmdGainActionAward` | `GainActionAwardRequestData` | actionId, isNotShowReward | 1135 `DownCmdGainActionAward` | ActionAwardMgr.ts |
| 136 | `UpCmdEquipSkinActivate` | `EquipSkinActivateRequestData` | skinId, id, type | 1136 `DownCmdEquipSkinActivate` | SkinMgr.ts |
| 137 | `UpCmdEquipSkinChange` | `EquipSkinChangeRequestData` | id, type | 1137 `DownCmdEquipSkinChange` | SkinMgr.ts |
| 138 | `UpCmdPVPScoreSync` | `UpCmdPVPScoreSync` | score, playerOperate=false, playerOnHide=false, battleFrameCount=0, isDash=false, skillScores | 1138 `DownCmdPVPScoreSync` | NetHandleCloverImpl.ts, NetMgr.ts, UIBattle.ts |
| 139 | `UpCmdMoonBonusInfo` | `MoonBonusInfoRequsetData` | isRefresh | 1139 `DownCmdMoonBonusInfo` | NetHandleCloverImpl.ts, SignMgr.ts |
| 140 | `UpCmdGainMoonBonus` | `GainMoonBonusRequsetData` | days | 1140 `DownCmdGainMoonBonus` | SignMgr.ts |
| 141 | `UpCmdMoonGiftInfo` | `MoonGiftInfoRequestData` | — | 1141 `DownCmdMoonGiftInfo` | NetHandleCloverImpl.ts |
| 142 | `UpCmdMoonGiftGainReward` | `MoonGiftGainRewardRequestData` | activityId, rewardId, moonOptionRewards | 1142 `DownCmdMoonGiftGainReward` | MoonGiftMgr.ts |
| 143 | `UpCmdBuyMoonGiftReward` | `BuyMoonGiftRewardRequestData` | id, orderId, moonOptionRewards | 1143 `DownCmdBuyMoonGiftReward` | MoonGiftMgr.ts |
| 144 | `UpCmdFundMonthlyInfo` | `FundMonthlyInfoRequestData` | — | 1144 `DownCmdFundMonthlyInfo` | FundMonthlyMgr.ts, FundMonthlyMgr.ts, NetHandleCloverImpl.ts |
| 145 | `UpCmdFundMonthlyGain` | `FundMonthlyGainRequestData` | phaseId, nodes | 1145 `DownCmdFundMonthlyGain` | FundMonthlyMgr.ts, FundMonthlyMgr.ts |
| 146 | `UpCmdFundMonthlyBuy` | `FundMonthlyBuyRequestData` | orderId | 1146 `DownCmdFundMonthlyBuy` | FundMonthlyMgr.ts |
| 147 | `UpCmdFundMonthlyBuyLevel` | `FundMonthlyBuyLevelRequestData` | — | 1147 `DownCmdFundMonthlyBuyLevel` | FundMonthlyMgr.ts |
| 148 | `UpCmdSignBonusInfo` | `SignBonusInfoRequsetData` | isRefresh | 1148 `DownCmdSignBonusInfo` | NetHandleCloverImpl.ts, SignMgr.ts, SignMgr.ts |
| 149 | `UpCmdGainSignBonus` | `GainSignBonusRequsetData` | id, days | 1149 `DownCmdGainSignBonus` | SignMgr.ts, SignMgr.ts |
| 150 | `UpCmdDailyTasksStarmapInfo` | `DailyTasksStarmapInfoRequestData` | — | 1150 `DownCmdDailyTasksStarmapInfo` | NetHandleCloverImpl.ts |
| 151 | `UpCmdPostLogin` | `PostLoginRequestData` | clear | 1151 `DownCmdPostLogin` | UILogin.ts |
| 152 | `UpCmdDailyTasksStarmapPromotion` | `DailyTasksStarmapPromotionRequestData` | chestId | 1152 `DownCmdDailyTasksStarmapPromotion` | DailyTaskStarmapMgr.ts |
| 153 | `UpCmdGainDailyTasksStarmapChestReward` | `GainDailyTasksStarmapChestRewardRequestData` | chestId | 1153 `DownCmdGainDailyTasksStarmapChestReward` | DailyTaskStarmapMgr.ts |
| 154 | `UpCmdGainDailyTasksStarmapReward` | `GainDailyTasksStarmapRewardRequestData` | dayId, taskId | 1154 `DownCmdGainDailyTasksStarmapReward` | DailyTaskStarmapMgr.ts |
| 155 | `UpCmdGainDailyTasksStarmapTotalReward` | `GainDailyTasksStarmapTotalRewardRequestData` | nodeIndex | 1155 `DownCmdGainDailyTasksStarmapTotalReward` | DailyTaskStarmapMgr.ts |
| 156 | `UpCmdEndlessWorldChickenStart` | `EndlessWorldChickenStartRequestData` | — | 1156 `DownCmdEndlessWorldChickenStart` | WorldChickenMgr.ts |
| 157 | `UpCmdEndlessWorldChickenInfo` | `EndlessWorldChickenInfoRequestData` | — | 1157 `DownCmdEndlessWorldChickenInfo` | WorldChickenMgr.ts |
| 158 | `UpCmdEndlessCheck` | `UpCmdEndlessCheck` | — | 1158 `DownCmdEndlessCheck` | — |
| 159 | `UpCmdEndlessWorldChickenGainReward` | `EndlessWorldChickenGainRewardRequestData` | — | 1159 `DownCmdEndlessWorldChickenGainReward` | WorldChickenMgr.ts |
| 160 | `UpCmdPVPMatchCheck` | `UpCmdPVPMatchCheck` | — | 1160 `DownCmdPVPMatchCheck` | NetHandleCloverImpl.ts, UILogin.ts |
| 161 | `UpCmdBuyStorePack` | `BuyStoreSkinRequestData` | id, orderId | 1161 `DownCmdBuyStorePack` | StoreMgr.ts |
| 162 | `UpCmdBuyPack` | `GemBuyStoreSkinRequestData` | id | 1162 `DownCmdBuyPack` | StoreMgr.ts |
| 163 | `UpCmdPveGameCheck` | `PveGameCheckRequestData` | aidTime, ashTime, totalDashTime, boomATK, bombMinCD, autoBombMinCD, bossCount, bossLarge, bossLargeScore, bossReward, bossSmall, bossSmallScore, comboTotalNum=0, comboNum …(+137) | 1163 `DownCmdPveGameCheck` | NetMgr.ts |
| 164 | `UpCmdFundDailyInfo` | `FundDailyInfoRequestData` | — | 1164 `DownCmdFundDailyInfo` | FundDailyMgr.ts, FundDailyMgr.ts, NetHandleCloverImpl.ts |
| 165 | `UpCmdFundDailyBuy` | `FundDailyBuyRequestData` | id, storeId, orderId | 1165 `DownCmdFundDailyBuy` | FundDailyMgr.ts |
| 166 | `UpCmdFundDailyGain` | `FundDailyGainRequestData` | nodes, phaseId | 1166 `DownCmdFundDailyGain` | FundDailyMgr.ts, FundDailyMgr.ts |
| 167 | `UpCmdProtosparSplit` | `ProtosparSplitRequestData` | ids | 1167 `DownCmdProtosparSplit` | ProtosparMgr.ts |
| 168 | `UpCmdProtosparPutOn` | `ProtosparPutOnRequestData` | id, index, quality, sd_id, type, pquality, psd_id, ptype | 1168 `DownCmdProtosparPutOn` | ProtosparMgr.ts |
| 169 | `UpCmdProtosparTakeOff` | `ProtosparTakeOffRequestData` | index, quality, sd_id, type | 1169 `DownCmdProtosparTakeOff` | ProtosparMgr.ts |
| 170 | `UpCmdProtosparMix` | `ProtosparMixRequestData` | id, ids | 1170 `DownCmdProtosparMix` | ProtosparMgr.ts |
| 171 | `UpCmdProtosparInfo` | `ProtosparInfoRequestData` | — | 1171 `DownCmdProtosparInfo` | NetHandleCloverImpl.ts |
| 172 | `UpCmdWishlistInfo` | `WishlistInfoRequestData` | — | 1172 `DownCmdWishlistInfo` | NetHandleCloverImpl.ts |
| 173 | `UpCmdSetWishlist` | `SetWishlistRequestData` | id, armor, engine, weapon, wingman | 1173 `DownCmdSetWishlist` | WishlistMgr.ts |
| 174 | `UpCmdItemConvert` | `itemConvertRequestData` | type=0, items | 1174 `DownCmdItemConvert` | PopupExpMerge.ts, PopupExpMerge.ts |
| 175 | `UpCmdExpeditionInfo` | `ExpeditionInfoRequestData` | — | 1175 `DownCmdExpeditionInfo` | NetHandleCloverImpl.ts |
| 176 | `UpCmdExpeditionSetAttackEquip` | `ExpeditionSetAttackEquipRequestData` | attackEquipId | 1176 `DownCmdExpeditionSetAttackEquip` | ExpeditionMgr.ts |
| 177 | `UpCmdExpeditionSelectCrystal` | `ExpeditionSelectCrystalRequestData` | crystalId, equipIndex, targetEquipId | 1177 `DownCmdExpeditionSelectCrystal` | ExpeditionMgr.ts |
| 178 | `UpCmdExpeditionCancelSelectCrystal` | `ExpeditionCancelSelectCrystalRequestData` | — | 1178 `DownCmdExpeditionCancelSelectCrystal` | ExpeditionMgr.ts |
| 179 | `UpCmdExpeditionGainStageReward` | `ExpeditionGainStageRewardRequestData` | expeditionIndex | 1179 `DownCmdExpeditionGainStageReward` | ExpeditionMgr.ts |
| 180 | `UpCmdHyperBossPkData` | `HyperBossPkDataRequestData` | orderId | 1180 `DownCmdHyperBossPkData` | HyperBossMgr.ts, NetHandleCloverImpl.ts, SoloTowerMgr.ts |
| 181 | `UpCmdRanking` | `RankingRequestData` | param, type, size | 1181 `DownCmdRanking` | CoopCardBattleMgr.ts, CoopCardBattleMgr.ts, EndlessTierMgr.ts, GalaxyBattleMgr.ts, MultiTowerMgr.ts, StarRaceMgr.ts, StarRaceMgr.ts |
| 182 | `UpCmdHyperBossPkPower` | `HyperBossPkPowerRequestData` | id, subId, orderId | 1182 `DownCmdHyperBossPkPower` | HyperBossMgr.ts |
| 183 | `UpCmdRefreshStrangers` | `RefreshStrangersRequestData` | — | 1183 `DownCmdRefreshStrangers` | GameFriendsMgr.ts |
| 184 | `UpCmdApplyAddFriend` | `ApplyAddFriendRequestData` | uids, batchApply, sourceType | 1184 `DownCmdApplyAddFriend` | GameFriendsMgr.ts, PlatformMgrBase.ts, PlatformMgrBase.ts |
| 185 | `UpCmdHandleApplyAddFriends` | `HandleApplyAddFriendsRequestData` | type, uids | 1185 `DownCmdHandleApplyAddFriends` | GameFriendsMgr.ts |
| 186 | `UpCmdGiveOrGainFriendEnergy` | `GiveOrGainFriendEnergyRequestData` | uids, type | 1186 `DownCmdGiveOrGainFriendEnergy` | GameFriendsMgr.ts |
| 187 | `UpCmdSetFocusFriend` | `SetFocusFriendRequestData` | fuid, focus | 1187 `DownCmdSetFocusFriend` | GameFriendsMgr.ts |
| 188 | `UpCmdGiveAndGainAllFriendsEnergy` | `GiveAndGainAllFriendsEnergyRequestData` | uids, type | 1188 `DownCmdGiveAndGainAllFriendsEnergy` | GameFriendsMgr.ts |
| 189 | `UpCmdDeleteFriends` | `DeleteFriendsRequestData` | uids | 1189 `DownCmdDeleteFriends` | GameFriendsMgr.ts |
| 190 | `UpCmdUpdateBlackList` | — | — | 1190 `DownCmdUpdateBlackList` | GameFriendsMgr.ts |
| 191 | `UpCmdSearchPlayer` | `SearchPlayerRequestData` | playerUid | 1191 `DownCmdSearchPlayer` | — |
| 192 | `UpCmdRelationshipInfo` | `RelationshipInfoRequestData` | type | 1192 `DownCmdRelationshipInfo` | GameFriendsMgr.ts |
| 193 | `UpCmdExpeditionEquipData` | `ExpeditionEquipDataRequestData` | — | 1193 `DownCmdExpeditionEquipData` | ExpeditionMgr.ts |
| 194 | `UpCmdExpeditionRefreshSelectCrystal` | `ExpeditionRefreshSelectCrystalRequestData` | — | 1194 `DownCmdExpeditionRefreshSelectCrystal` | ExpeditionMgr.ts |
| 195 | `UpCmdCustomSetInfo` | `CustomSetInfoRequestData` | headUrl, nick, type, frameId | 1195 `DownCmdCustomSetInfo` | GameFriendsMgr.ts |
| 196 | `UpCmdProtosparTakeOffAll` | `ProtosparTakeOffAllRequestData` | quality, sd_id, type | 1196 `DownCmdProtosparTakeOffAll` | ProtosparMgr.ts |
| 198 | `UpCmdAdvantageEquipInfo` | `UpCmdAdvantageEquipInfo` | — | 1198 `DownCmdAdvantageEquipInfo` | NetHandleCloverImpl.ts, PopupEndlessCupJoin.ts, PopupWorldChickenJoin.ts, SceneMain.ts, UIEndlessBuyReady.ts, UIEndlessFriendRank.ts |
| 199 | `UpCmdSetEquipUp` | `SetEquipUpRequestData` | type, value | 1199 `DownCmdSetEquipUp` | — |
| 201 | `UpCmdQueryOrder` | `QueryOrderRequestData` | — | 1201 `DownCmdQueryOrder` | PayMgr.ts |
| 202 | `UpCmdFriendRank` | `FriendRankRequestData` | rankType | 1202 `DownCmdFriendRanks` | GameFriendsMgr.ts |
| 203 | `UpCmdSpecialTreasureInfo` | `SpecialTreasureInfoRequesetData` | id | 1203 `DownCmdSpecialTreasureInfo` | NetHandleCloverImpl.ts |
| 204 | `UpCmdTreasureShopInfo` | `TreasureShopInfoRequestData` | — | 1204 `DownCmdTreasureShopInfo` | NetHandleCloverImpl.ts, TreasureTicketCenterMgr.ts |
| 205 | `UpCmdTreasureShopGainReward` | `TreasureShopGainRewardRequestData` | rewardId, buyNumForDiamond, optionRewards=[] | 1205 `DownCmdTreasureShopGainReward` | TreasureTicketCenterMgr.ts, TreasureTicketCenterMgr.ts |
| 206 | `UpCmdTreasureShopBuyGift` | `TreasureShopBuyGiftRequestData` | id, storeId, orderId, optionRewards=[] | 1206 `DownCmdTreasureShopBuyGift` | TreasureTicketCenterMgr.ts, TreasureTicketCenterMgr.ts |
| 207 | `UpCmdProtosparReconfiguration` | `ProtosparReconfigurationRequestData` | ids, params, quality | 1207 `DownCmdProtosparReconfiguration` | ProtosparMgr.ts |
| 208 | `UpCmdMaintainInfo` | `UpCmdMaintainInfo` | — | 1208 `DownCmdMaintainInfo` | MaintainMgr.ts, PopupMaintainPreNotice.ts |
| 209 | `UpCmdExpeditionResetCrystal` | `ExpeditionResetCrystalRequestData` | — | 1209 `DownCmdExpeditionResetCrystal` | ExpeditionMgr.ts |
| 210 | `UpCmdExpeditionGetResetCrystal` | `ExpeditionGetResetCrystalRequestData` | — | 1210 `DownCmdExpeditionGetResetCrystal` | ExpeditionMgr.ts |
| 211 | `UpCmdFestivalGatherCardInfo` | `FestivalGatherCardInfoRequestData` | — | 1211 `DownCmdFestivalGatherCardInfo` | NetHandleCloverImpl.ts |
| 212 | `UpCmdFestivalGatherCardGainRewardOfCardFirstGot` | `FestivalGatherCardGainRewardOfCardFirstGotRequestData` | cardId | 1212 `DownCmdFestivalGatherCardGainRewardOfCardFirstGot` | — |
| 213 | `UpCmdFestivalGatherCardGainRewardOfCardSuite` | `FestivalGatherCardGainRewardOfCardSuiteRequestData` | — | 1213 `DownCmdFestivalGatherCardGainRewardOfCardSuite` | — |
| 214 | `UpCmdFestivalGatherCardGainRewardOfGoldenCardSuite` | `FestivalGatherCardGainRewardOfGoldenCardSuiteRequestData` | — | 1214 `DownCmdFestivalGatherCardGainRewardOfGoldenCardSuite` | GatherCardMgr.ts |
| 215 | `UpCmdFestivalGatherCardGainRewardOfDailyTask` | `FestivalGatherCardGainRewardOfDailyTaskRequestData` | taskId | 1215 `DownCmdFestivalGatherCardGainRewardOfDailyTask` | — |
| 216 | `UpCmdFestivalGatherCardGiveCardToFriend` | `FestivalGatherCardGiveCardToFriendRequestData` | cardId | 1216 `DownCmdFestivalGatherCardGiveCardToFriend` | — |
| 217 | `UpCmdFestivalGatherCardRecvCardFromFriend` | `FestivalGatherCardRecvCardFromFriendRequestData` | giftUid | 1217 `DownCmdFestivalGatherCardRecvCardFromFriend` | — |
| 218 | `UpCmdFestivalGatherCardGainCardFromSystemReward` | `FestivalGatherCardGainCardFromSystemRewardRequestData` | giftUid | 1218 `DownCmdFestivalGatherCardGainCardFromSystemReward` | — |
| 219 | `UpCmdFestivalSignBonusInfo` | `FestivalSignBonusInfoRequestData` | — | 1219 `DownCmdFestivalSignBonusInfo` | FestivalSignMgr.ts |
| 220 | `UpCmdGainFestivalSignBonus` | `GainFestivalSignBonusRequestData` | useItem, day | 1220 `DownCmdGainFestivalSignBonus` | FestivalSignMgr.ts |
| 221 | `UpCmdFestivalLuckyInfo` | `FestivalLuckyInfoRequestData` | — | 1221 `DownCmdFestivalLuckyInfo` | FestivalLuckyMgr.ts |
| 222 | `UpCmdCongratsFestivalReward` | `CongratsFestivalRewardRequestData` | luckyRewardId | 1222 `DownCmdCongratsFestivalReward` | FestivalLuckyMgr.ts |
| 223 | `UpCmdGainFestivalLuckyReward` | `GainFestivalLuckyRewardRequestData` | luckyRewardId | 1223 `DownCmdGainFestivalLuckyReward` | FestivalLuckyMgr.ts |
| 224 | `UpCmdSpringDiscountInfo` | `SpringDiscountInfoRequestData` | — | 1224 `DownCmdSpringDiscountInfo` | NetHandleCloverImpl.ts, SpringDiscountMgr.ts |
| 225 | `UpCmdSpringDiscountBuyGift` | `SpringDiscountBuyGiftRequestData` | id, storeId, orderId, optionRewards | 1225 `DownCmdSpringDiscountBuyGift` | SpringDiscountMgr.ts, SpringDiscountMgr.ts |
| 226 | `UpCmdSpringDiscountGainReward` | `SpringDiscountGainRewardRequestData` | rewardId, buyNum | 1226 `DownCmdSpringDiscountGainReward` | SpringDiscountMgr.ts, SpringDiscountMgr.ts |
| 227 | `UpCmdFestivalGatherCardChestPromotion` | `FestivalGatherCardChestPromotionRequestData` | activityId | 1227 `DownCmdFestivalGatherCardChestPromotion` | GatherCardMgr.ts |
| 228 | `UpCmdFestivalGatherCardChestReward` | `FestivalGatherCardChestRewardRequestData` | activityId | 1228 `DownCmdFestivalGatherCardChestReward` | GatherCardMgr.ts |
| 229 | `UpCmdBatchSplit` | `BatchSplitRequestData` | ids | 1229 `DownCmdBatchSplit` | — |
| 230 | `UpCmdExpeditionEndlessInfo` | `ExpeditionEndlessInfoRequestData` | — | 1230 `DownCmdExpeditionEndlessInfo` | ExpeditionMgr.ts |
| 231 | `UpCmdExpeditionEndlessGainWaveReward` | `ExpeditionEndlessGainWaveRewardRequestData` | ids | 1231 `DownCmdExpeditionEndlessGainWaveReward` | ExpeditionMgr.ts |
| 232 | `UpCmdPlayerSnapshotInfo` | `PlayerSnapshotInfoRequestData` | type=0, fuid="", param="" | 1232 `DownCmdPlayerSnapshotInfo` | GameFriendsMgr.ts |
| 233 | `UpCmdExpeditionEndlessGainExp` | `UpCmdExpeditionEndlessGainExp` | exp=0, wave=0 | 1233 `DownCmdExpeditionEndlessGainExp` | NetHandleCloverImpl.ts, NetMgr.ts |
| 234 | `UpCmdExpeditionEndlessSelectCrystal` | `UpCmdExpeditionEndlessSelectCrystal` | crystalId=0, lv | 1234 `DownCmdExpeditionEndlessSelectCrystal` | NetHandleCloverImpl.ts, PopupSelectRogue.ts, UIBattle.ts |
| 235 | `UpCmdExpeditionEndlessRefreshCrystal` | `UpCmdExpeditionEndlessRefreshCrystal` | lv=0, curRefreshTimes=0 | 1235 `DownCmdExpeditionEndlessRefreshCrystal` | NetHandleCloverImpl.ts, PopupSelectRogue.ts |
| 236 | `UpCmdHyperBossPkBuyTrialEquip` | `HyperBossPkBuyTrialEquipRequestData` | id, subId | 1236 `DownCmdHyperBossPkBuyTrialEquip` | HyperBossMgr.ts |
| 237 | `UpCmdCustomActivateInfo` | `CustomActivateInfoRequestData` | type, activateId, itemId | 1237 `DownCmdCustomActivateInfo` | PlayerCustomMgr.ts |
| 238 | `UpCmdCustomGetInfo` | `CustomGetInfoRequestData` | — | 1238 `DownCmdCustomGetInfo` | PlayerCustomMgr.ts |
| 239 | `UpCmdPilotPotentialInfo` | `PilotPotentialInfoRequestData` | — | 1239 `DownCmdPilotPotentialInfo` | PilotMgr.ts |
| 240 | `UpCmdPilotPotentialNodeUnlock` | `PilotPotentialNodeUnlockRequestData` | pilotId | 1240 `DownCmdPilotPotentialNodeUnlock` | — |
| 241 | `UpCmdPilotPotentialNodeUpgrade` | `PilotPotentialNodeUpgradeRequestData` | pilotId, costItem | 1241 `DownCmdPilotPotentialNodeUpgrade` | — |
| 242 | `UpCmdPilotPotentialSkillPutOn` | `PilotPotentialSkillPutOnRequestData` | pilotId, skillPos | 1242 `DownCmdPilotPotentialSkillPutOn` | — |
| 243 | `UpCmdPilotPotentialSkillTakeoff` | `PilotPotentialSkillTakeoffRequestData` | pilotId, skillPos | 1243 `DownCmdPilotPotentialSkillTakeoff` | — |
| 244 | `UpCmdGameClubInfo` | `GameClubInfoRequestData` | signature, encryptedData, iv, cloudID, errMsg, type, gameClubDyData, gameClubZfbData | 1244 `DownCmdGameClubInfo` | ActionAwardMgr.ts, NetHandleCloverImpl.ts |
| 245 | `UpCmdGameClubGain` | `GameClubGainRequestData` | ids | 1245 `DownCmdGameClubGain` | ActionAwardMgr.ts |
| 246 | `UpCmdPilotTreasureInfo` | `PilotTreasureInfoRequestData` | — | 1246 `DownCmdPilotTreasureInfo` | NetHandleCloverImpl.ts, PilotTreasureMgr.ts, PilotTreasureMgr.ts |
| 247 | `UpCmdPilotTreasureSetBigReward` | `PilotTreasureSetBigRewardRequestData` | rewardIdx | 1247 `DownCmdPilotTreasureSetBigReward` | PilotTreasureMgr.ts |
| 248 | `UpCmdPilotTreasureRollReward` | `PilotTreasureRollRewardRequestData` | num | 1248 `DownCmdPilotTreasureRollReward` | PilotTreasureMgr.ts |
| 249 | `UpCmdPilotTreasureClaimTaskReward` | `PilotTreasureClaimTaskRewardRequestData` | taskId | 1249 `DownCmdPilotTreasureClaimTaskReward` | PilotTreasureMgr.ts |
| 252 | `UpCmdEquipPresetInfo` | `EquipPresetInfoRequestData` | — | 1252 `DownCmdEquipPresetInfo` | EquipPresetMgr.ts |
| 253 | `UpCmdEquipPresetSave` | `EquipPresetSaveRequestData` | presetInfo, isQuery=false | 1253 `DownCmdEquipPresetSave` | — |
| 254 | `UpCmdEquipPresetSwitch` | `EquipPresetSwitchRequestData` | id, state, type | 1254 `DownCmdEquipPresetSwitch` | — |
| 255 | `UpCmdEquipPresetCheck` | `EquipPresetCheckRequestData` | type, id, subId, equipPresetId, equipPresetIds | 1255 `DownCmdEquipPresetCheck` | — |
| 256 | `UpCmdAppUserInfo` | `AppUserInfoRequestData` | supply | 1256 `DownCmdAppUserInfo` | — |
| 257 | `UpCmdSetUp` | `SetUpRequestData` | protocolId=257, type, targetId | 1257 `DownCmdSetUp` | — |
| 258 | `UpCmdBattleOptionPrizeInfo` | `BattleOptionPrizeInfoRequestData` | — | 1258 `DownCmdBattleOptionPrizeInfo` | NetHandleCloverImpl.ts |
| 259 | `UpCmdSetBattleOptionPrize` | `SetBattleOptionPrizeRequestData` | mode, stageId, subStageId, optionPrizes | 1259 `DownCmdSetBattleOptionPrize` | BattleOptionPrizeMgr.ts |
| 260 | `UpCmdSetBattlePrizeUp` | `SetBattlePrizeUpRequestData` | mode, stageId, subStageId, prizeUpIndex | 1260 `DownCmdSetBattlePrizeUp` | BattleOptionPrizeMgr.ts |
| 261 | `UpCmdXsdkConfig` | `XsdkConfigRequestData` | — | 1261 `DownCmdXsdkConfig` | UILogin.ts |
| 262 | `UpCmdCurseBattleInfo` | `CurseBattleInfoRequestData` | — | 1262 `DownCmdCurseBattleInfo` | NetHandleCloverImpl.ts |
| 263 | `UpCmdCurseBattleGainReward` | `CurseBattleGainRewardRequestData` | — | 1263 `DownCmdCurseBattleGainReward` | CurseBattleMgr.ts |
| 264 | `UpCmdCurseBattleJoinMatch` | `UpCmdCurseBattleJoinMatch` | — | 1264 `DownCmdCurseBattleJoinMatch` | CurseBattleMatchLoadingAdapter.ts, StageUIMgr.ts |
| 265 | `UpCmdCurseBattleQueryMatch` | `UpCmdCurseBattleQueryMatch` | — | 1265 `DownCmdCurseBattleQueryMatch` | CurseBattleMatchLoadingAdapter.ts |
| 266 | `UpCmdCurseBattleCancelMatch` | `UpCmdCurseBattleCancelMatch` | — | 1266 `DownCmdCurseBattleCancelMatch` | CurseBattleMatchLoadingAdapter.ts |
| 267 | `UpCmdCurseBattleSyncBattle` | `UpCmdCurseBattleSyncBattle` | syncState, lives, hp, armorValue, exp, rogues, playerOperate, playerOnHide, energyTime | 1267 `DownCmdCurseBattleSyncBattle` | CurseBattleMgr.ts, NetHandleCloverImpl.ts, NetMgr.ts, UIBattle.ts |
| 268 | `UpCmdCurseBattleGainExp` | `UpCmdCurseBattleGainExp` | exp=0, killBossCount=0 | 1268 `DownCmdCurseBattleGainExp` | NetHandleCloverImpl.ts, NetMgr.ts, NetMgr.ts |
| 269 | `UpCmdCurseBattleSelectRogue` | `UpCmdCurseBattleSelectRogue` | rogueId=0, lv=0, reborn | 1269 `DownCmdCurseBattleSelectRogue` | NetHandleCloverImpl.ts, PopupSelectRogue.ts, UIBattle.ts |
| 270 | `UpCmdCurseBattleReborn` | `UpCmdCurseBattleReborn` | reborn, exp | 1270 `DownCmdCurseBattleReborn` | NetHandleCloverImpl.ts, NetMgr.ts, PopupReborn.ts |
| 271 | `UpCmdCurseBattleRefreshRogue` | `UpCmdCurseBattleRefreshRogue` | protocolId=271, curRefreshTimes=0 | 1271 `DownCmdCurseBattleRefreshRogue` | NetHandleCloverImpl.ts |
| 272 | `UpCmdCurseBattleRankInfo` | `CurseBattleRankInfoRequestData` | — | 1272 `DownCmdCurseBattleRankInfo` | CurseBattleMgr.ts |
| 273 | `UpCmdSEquipShopInfo` | `SEquipShopInfoRequestData` | manualOpen | 1273 `DownCmdSEquipShopInfo` | SEquipShopMgr.ts |
| 274 | `UpCmdSEquipShopBuy` | `SEquipShopBuyRequestData` | shopItemId | 1274 `DownCmdSEquipShopBuy` | SEquipShopMgr.ts |
| 275 | `UpCmdCurseBattlePkInfo` | `CurseBattlePkInfoRequestData` | — | 1275 `DownCmdCurseBattlePkInfo` | — |
| 282 | `UpCmdGravityEngineInit` | `GravityEngineInitRequestData` | — | 1282 `DownCmdGravityEngineInit` | — |
| 283 | `UpCmdCurseBattleRoomInfo` | `CurseBattleRoomInfoRequestData` | roomId | 1283 `DownCmdCurseBattleRoomInfo` | CurseBattleRoomMgr.ts |
| 284 | `UpCmdCurseBattleCreateRoom` | `CurseBattleCreateRoomRequestData` | — | 1284 `DownCmdCurseBattleCreateRoom` | CurseBattleRoomMgr.ts |
| 285 | `UpCmdCurseBattleJoinRoom` | `CurseBattleJoinRoomRequestData` | roomId | 1285 `DownCmdCurseBattleJoinRoom` | CurseBattleRoomMgr.ts |
| 286 | `UpCmdCurseBattleExitRoom` | `CurseBattleExitRoomRequestData` | — | 1286 `DownCmdCurseBattleExitRoom` | CurseBattleRoomMgr.ts |
| 287 | `UpCmdCurseBattleKickoutPlayer` | `CurseBattleKickoutPlayerRequestData` | joinerUid | 1287 `DownCmdCurseBattleKickoutPlayer` | CurseBattleRoomMgr.ts |
| 288 | `UpCmdCurseBattlePlayerReady` | `CurseBattlePlayerReadyRequestData` | roomId, ready | 1288 `DownCmdCurseBattlePlayerReady` | CurseBattleRoomMgr.ts |
| 289 | `UpCmdCurseBattleStartRoomBattle` | `CurseBattleStartRoomBattleRequestData` | — | 1289 `DownCmdCurseBattleStartRoomBattle` | CurseBattleRoomMgr.ts |
| 290 | `UpCmdGalaxyBattleInfo` | `GalaxyBattleInfoRequestData` | — | 1290 `DownCmdGalaxyBattleInfo` | NetHandleCloverImpl.ts |
| 291 | `UpCmdGalaxyBattleJoin` | `GalaxyBattleJoinRequestData` | — | 1291 `DownCmdGalaxyBattleJoin` | GalaxyBattleMgr.ts |
| 292 | `UpCmdGalaxyBattleGainReward` | `GalaxyBattleGainRewardRequestData` | type, meritIdList | 1292 `DownCmdGalaxyBattleGainReward` | GalaxyBattleMgr.ts |
| 293 | `UpCmdOpenBlindBox` | `OpenBlindBoxRequestData` | id, boxId, openCnt | 1293 `DownCmdOpenBlindBox` | — |
| 294 | `UpCmdGainBlindBoxHideReward` | `GainBlindBoxHideRewardRequestData` | boxId | 1294 `DownCmdGainBlindBoxHideReward` | — |
| 295 | `UpCmdQuickAdvance` | `QuickAdvanceRequestData` | equips, exps, gold, materials, results, sd_id, type | 1295 `DownCmdQuickAdvance` | — |
| 296 | `UpCmdGetEquipPresetPower` | `GetEquipPresetPowerRequestData` | battleMode, param, onlyEquipPresetPower=false | 1296 `DownCmdGetEquipPresetPower` | CurseBattleMgr.ts, EquipPresetMgr.ts |
| 297 | `UpCmdGalaxyBattleAssistFighting` | `GalaxyBattleAssistFightingRequestData` | pos, assistUid | 1297 `DownCmdGalaxyBattleAssistFighting` | GalaxyBattleMgr.ts |
| 298 | `UpCmdGalaxyBattleInvite` | `GalaxyBattleInviteRequestData` | activityId, type, inviterUid | 1298 `DownCmdGalaxyBattleInvite` | GalaxyBattleMgr.ts |
| 299 | `UpCmdGalaxyBattleMessage` | `GalaxyBattleMessageRequestData` | msgId, type | 1299 `DownCmdGalaxyBattleMessage` | GalaxyBattleMgr.ts, PopupGalaxyBattleMessage.ts |
| 300 | `UpCmdMultiRequest` | `MultiRequestData` | requests | 1300 `DownCmdMultiRequest` | NetHandleCloverImpl.ts |
| 301 | `UpCmdAppLogin` | `AppLoginRequestData` | xsdkChannel, xsdkUid, loginId, loginName, loginType, token, newAccount, wxOpenID, username, channel="" | 1301 `DownCmdAppLogin` | UILogin.ts |
| 302 | `UpCmdAccountDeletion` | `AccountDeletionRequestData` | doDeletion | 1302 `DownCmdAccountDeletion` | UILogin.ts |
| 303 | `UpCmdSkinCenterInfo` | `SkinCenterInfoRequestData` | — | 1303 `DownCmdSkinCenterInfo` | NetHandleCloverImpl.ts |
| 304 | `UpCmdSkinCenterGainCoin` | `SkinCenterGainCoinRequestData` | exchangeId | 1304 `DownCmdSkinCenterGainCoin` | — |
| 305 | `UpCmdBattlePassSkinExchangeSkin` | `BattlePassSkinExchangeSkinRequestData` | exchangeId | 1305 `DownCmdBattlePassSkinExchangeSkin` | — |
| 306 | `UpCmdExchangeShopInfo` | `ExchangeShopInfoRequestData` | — | 1306 `DownCmdExchangeShopInfo` | ExchangeShopMgr.ts |
| 308 | `UpCmdGainEventPromotionReward` | `GainEventPromotionRewardRequestData` | eId | 1308 `DownCmdGainEventPromotionReward` | EventPromotionMgr.ts |
| 309 | `UpCmdStarsGateInfo` | `StarsGateInfoRequestData` | — | 1309 `DownCmdStarsGateInfo` | NetHandleCloverImpl.ts |
| 310 | `UpCmdStarsGateBuildInfo` | `StarsGateBuildInfoRequestData` | — | 1310 `DownCmdStarsGateBuildInfo` | NetHandleCloverImpl.ts |
| 311 | `UpCmdStarsGateGainReward` | `StarsGateGainRewardRequestData` | type, activityId, subActivityId, day, rewardIds, taskId | 1311 `DownCmdStarsGateGainReward` | StarsGateMgr.ts |
| 312 | `UpCmdBuyStarsGate` | `BuyStarsGateRequestData` | activityId, day, storeId, subActivityId, orderId | 1312 `DownCmdBuyStarsGate` | StarsGateMgr.ts |
| 313 | `UpCmdStarsGateSetOptionReward` | `StarsGateSetOptionRewardRequestData` | type, activityId, subActivityId, day, taskId, chargeId, optionGroupId, optionIndex | 1313 `DownCmdStarsGateSetOptionReward` | StarsGateMgr.ts |
| 314 | `UpCmdStarsGateUpChest` | `StarsGateUpChestRequestData` | activityId, day, subActivityId, taskId | 1314 `DownCmdStarsGateUpChest` | StarsGateMgr.ts |
| 315 | `UpCmdCurseBattleSummery` | `CurseBattleSummeryRequestData` | — | 1315 `DownCmdCurseBattleSummery` | — |
| 316 | `UpCmdPlayerBattleInfo` | `PlayerBattleInfoRequestData` | battleMode, uid, extraParam | 1316 `DownCmdPlayerBattleInfo` | GameFriendsMgr.ts |
| 317 | `UpCmdDyMiniLogin` | `DyMiniLoginRequestData` | code, username | 1317 `DownCmdDyMiniLogin` | UILogin.ts |
| 318 | `UpCmdDailyWelfareInfo` | `DailyWelfareInfoRequestData` | — | 1318 `DownCmdDailyWelfareInfo` | NetHandleCloverImpl.ts |
| 319 | `UpCmdDailyWelfareGainReward` | `DailyWelfareGainRewardRequestData` | activityId, rewId | 1319 `DownCmdDailyWelfareGainReward` | — |
| 320 | `UpCmdStarsGateGainChest` | `StarsGateGainChestRequestData` | activityId, day, subActivityId, taskId | 1320 `DownCmdStarsGateGainChest` | StarsGateMgr.ts |
| 321 | `UpCmdExpeditionSweep` | `ExpeditionSweepRequestData` | — | 1321 `DownCmdExpeditionSweep` | — |
| 322 | `UpCmdGuildCreate` | `GuildCreateRequestData` | autoJoin, badge, declaration, name, requireCombatPower, shortName | 1322 `DownCmdGuildCreate` | — |
| 323 | `UpCmdGuildInfo` | `GuildInfoRequestData` | isWaitJumpGuildHome | 1323 `DownCmdGuildInfo` | GuildMgr.ts |
| 324 | `UpCmdGuildDetail` | `GuildDetailRequestData` | guildId | 1324 `DownCmdGuildDetail` | GuildMgr.ts |
| 325 | `UpCmdGuildApplyJoin` | `GuildApplyJoinRequestData` | guildId | 1325 `DownCmdGuildApplyJoin` | — |
| 326 | `UpCmdGuildAllowJoinApply` | `GuildAllowJoinApplyRequestData` | applierUid | 1326 `DownCmdGuildAllowJoinApply` | — |
| 327 | `UpCmdGuildRefuseJoinApply` | `GuildRefuseJoinApplyRequestData` | applierUid | 1327 `DownCmdGuildRefuseJoinApply` | — |
| 328 | `UpCmdGuildAllowAllJoinApply` | `GuildAllowAllJoinApplyRequestData` | — | 1328 `DownCmdGuildAllowAllJoinApply` | — |
| 329 | `UpCmdGuildRefuseAllJoinApply` | `GuildRefuseAllJoinApplyRequestData` | — | 1329 `DownCmdGuildRefuseAllJoinApply` | — |
| 330 | `UpCmdGuildSendInvitation` | `GuildSendInvitationRequestData` | toUid | 1330 `DownCmdGuildSendInvitation` | — |
| 331 | `UpCmdGuildAgreeInvitation` | `GuildAgreeInvitationRequestData` | guildId | 1331 `DownCmdGuildAgreeInvitation` | — |
| 332 | `UpCmdGuildRefuseInvitation` | `GuildRefuseInvitationRequestData` | guildId | 1332 `DownCmdGuildRefuseInvitation` | — |
| 333 | `UpCmdGuildRefuseAllInvitation` | `GuildRefuseAllInvitationRequestData` | — | 1333 `DownCmdGuildRefuseAllInvitation` | — |
| 334 | `UpCmdGuildKickOut` | `GuildKickOutRequestData` | memberUid | 1334 `DownCmdGuildKickOut` | — |
| 335 | `UpCmdGuildQuit` | `GuildQuitRequestData` | guildId | 1335 `DownCmdGuildQuit` | — |
| 336 | `UpCmdGuildAppointOfficer` | `GuildAppointOfficerRequestData` | memberUid, title | 1336 `DownCmdGuildAppointOfficer` | — |
| 337 | `UpCmdGuildModifyInfo` | `GuildModifyInfoRequestData` | type, str, autoJoin, combatPower | 1337 `DownCmdGuildModifyInfo` | — |
| 338 | `UpCmdGuildShopBuy` | `GuildShopBuyRequestData` | shopItemId, num | 1338 `DownCmdGuildShopBuy` | GuildMgr.ts |
| 339 | `UpCmdGuildContribute` | `GuildContributeRequestData` | type, num | 1339 `DownCmdGuildContribute` | GuildMgr.ts |
| 340 | `UpCmdGuildChangeName` | `GuildChangeNameRequestData` | newName | 1340 `DownCmdGuildChangeName` | — |
| 341 | `UpCmdGuildChangeShortName` | `GuildChangeShortNameRequestData` | newShortName | 1341 `DownCmdGuildChangeShortName` | — |
| 342 | `UpCmdGuildTransferLeader` | `GuildTransferLeaderRequestData` | toUid | 1342 `DownCmdGuildTransferLeader` | — |
| 343 | `UpCmdGuildRecommendGuilds` | `GuildRecommendGuildsRequestData` | — | 1343 `DownCmdGuildRecommendGuilds` | GuildMgr.ts |
| 344 | `UpCmdChatSend` | `ChatSendRequestData` | channel, type, content, lastMsgId | 1344 `DownCmdChatSend` | ChatMgr.ts |
| 345 | `UpCmdChatInfo` | `ChatInfoRequestData` | channel, msgId, type | 1345 `DownCmdChatInfo` | ChatMgr.ts |
| 346 | `UpCmdGuildLog` | `GuildLogRequestData` | — | 1346 `DownCmdGuildLog` | GuildMgr.ts |
| 347 | `UpCmdGuildSearch` | `GuildSearchRequestData` | guildId | 1347 `DownCmdGuildSearch` | — |
| 348 | `UpCmdGuildQuickJoin` | `GuildQuickJoinRequestData` | — | 1348 `DownCmdGuildQuickJoin` | — |
| 349 | `UpCmdOrderCompensation` | `OrderCompensationRequestData` | — | 1349 `DownCmdOrderCompensation` | PayMgr.ts |
| 350 | `UpCmdGalaxyBattleSweep` | `GalaxyBattleSweepRequestData` | starId | 1350 `DownCmdGalaxyBattleSweep` | GalaxyBattleMgr.ts |
| 351 | `UpCmdGalaxyBattleInstruction` | `GalaxyBattleInstructionRequestData` | activityId, instructionId, starId | 1351 `DownCmdGalaxyBattleInstruction` | GalaxyBattleMgr.ts |
| 352 | `UpCmdGalaxyBattleTeamInfo` | `GalaxyBattleTeamInfoRequestData` | isJustRefreshTeamData=false | 1352 `DownCmdGalaxyBattleTeamInfo` | GalaxyBattleMgr.ts |
| 353 | `UpCmdGalaxyBattleTeamCreate` | `GalaxyBattleTeamCreateRequestData` | starId | 1353 `DownCmdGalaxyBattleTeamCreate` | GalaxyBattleMgr.ts |
| 354 | `UpCmdGalaxyBattleTeamJoin` | `GalaxyBattleTeamJoinRequestData` | teamId, activityId | 1354 `DownCmdGalaxyBattleTeamJoin` | GalaxyBattleMgr.ts |
| 355 | `UpCmdGalaxyBattleTeamLeave` | `GalaxyBattleTeamLeaveRequestData` | — | 1355 `DownCmdGalaxyBattleTeamLeave` | GalaxyBattleMgr.ts |
| 356 | `UpCmdGalaxyBattleTeamFire` | `GalaxyBattleTeamFireRequestData` | playerUid | 1356 `DownCmdGalaxyBattleTeamFire` | GalaxyBattleMgr.ts |
| 357 | `UpCmdGalaxyBattleTeamDisband` | `GalaxyBattleTeamDisbandRequestData` | — | 1357 `DownCmdGalaxyBattleTeamDisband` | GalaxyBattleMgr.ts |
| 358 | `UpCmdGalaxyBattleTeamMsg` | `GalaxyBattleTeamMsgRequestData` | teamMsgId | 1358 `DownCmdGalaxyBattleTeamMsg` | GalaxyBattleMgr.ts |
| 359 | `UpCmdGuildDissolve` | `GuildDissolveRequestData` | memberUid | 1359 `DownCmdGuildDissolve` | — |
| 360 | `UpCmdGuildListAll` | `GuildListAllRequestData` | protocolId=360 | 1360 `DownCmdGuildListAll` | — |
| 361 | `UpCmdGuildBanChatMember` | `GuildBanChatMemberRequestData` | memberUid, type, banTimeIndex | 1361 `DownCmdGuildBanChatMember` | — |
| 362 | `UpCmdCheckTeamInfo` | `CheckTeamInfoRequestData` | teamId | 1362 `DownCmdCheckTeamInfo` | GalaxyBattleMgr.ts |
| 363 | `UpCmdGalaxyBattleFightSync` | `GalaxyBattleFightSyncRequestData` | — | 1363 `DownCmdGalaxyBattleFightSync` | GalaxyBattleMgr.ts |
| 364 | `UpCmdChatHeartbeat` | `ChatHeartbeatRequestData` | — | 1364 `DownCmdChatHeartbeat` | ChatMgr.ts |
| 365 | `UpCmdStageSynchroInfo` | `UpCmdStageSynchroInfoRequestData` | — | 1365 `DownCmdStageSynchroInfo` | NetHandleCloverImpl.ts |
| 367 | `UpCmdEquipPresetSaveMulti` | `EquipPresetSaveMultiRequestData` | presetInfos | 1367 `DownCmdEquipPresetSaveMulti` | — |
| 368 | `UpCmdRelationShipSettingFilterFriendApply` | `RelationShipSettingFilterFriendApplyRequestData` | filter, combatPower | 1368 `DownCmdRelationShipSettingFilterFriendApply` | GameFriendsMgr.ts |
| 369 | `UpCmdGuildBossRankInfo` | `GuildBossRankInfoRequestData` | — | 1369 `DownCmdGuildBossRankInfo` | GuildBossMgr.ts |
| 370 | `UpCmdGainGuildBossReward` | `GainGuildBossRewardRequestData` | activityId="", type=0 | 1370 `DownCmdGainGuildBossReward` | GuildBossMgr.ts |
| 371 | `UpCmdGuildBossSweep` | `GuildBossSweepRequestData` | sweepCardId | 1371 `DownCmdGuildBossSweep` | GuildBossMgr.ts |
| 372 | `UpCmdLateLogin` | `LateLoginRequestData` | — | 1372 `DownCmdLateLogin` | UILogin.ts |
| 373 | `UpCmdSoloTowerInfo` | `UpCmdSoloTowerInfoRequestData` | protocolId=373 | 1373 `DownCmdSoloTowerInfo` | SoloTowerMgr.ts |
| 375 | `UpCmdUltimateWeaponInfo` | `UltimateWeaponInfoRequestData` | — | 1375 `DownCmdUltimateWeaponInfo` | UltimateWeaponMgr.ts |
| 376 | `UpCmdUltimateWeaponUnlock` | `UltimateWeaponUnlockRequestData` | id, useTargets | 1376 `DownCmdUltimateWeaponUnlock` | UltimateWeaponMgr.ts |
| 377 | `UpCmdUltimateWeaponUpgrade` | `UltimateWeaponUpgradeRequestData` | id, useTargets | 1377 `DownCmdUltimateWeaponUpgrade` | UltimateWeaponMgr.ts |
| 378 | `UpCmdUltimateWeaponAdvance` | `UltimateWeaponAdvanceRequestData` | id, useTargets | 1378 `DownCmdUltimateWeaponAdvance` | UltimateWeaponMgr.ts |
| 379 | `UpCmdUltimateWeaponSetState` | `UltimateWeaponSetStateRequestData` | id, pos | 1379 `DownCmdUltimateWeaponSetState` | UltimateWeaponMgr.ts |
| 380 | `UpCmdTriathlonInfo` | `UpCmdTriathlonInfoRequestData` | protocolId=380 | 1380 `DownCmdTriathlonInfo` | NetHandleCloverImpl.ts |
| 381 | `UpCmdTriathlonJoin` | `UpCmdTriathlonJoinRequestData` | protocolId=381 | 1381 `DownCmdTriathlonJoin` | TriathlonMgr.ts |
| 382 | `UpCmdTriathlonGainReward` | `UpCmdTriathlonGainRewardRequestData` | protocolId=382 | 1382 `DownCmdTriathlonGainReward` | — |
| 384 | `UpCmdTriathlonExpeditionEndlessGainExp` | `UpCmdExpeditionEndlessGainExp` | exp=0, wave=0 | 1384 `DownCmdTriathlonExpeditionEndlessGainExp` | NetHandleCloverImpl.ts, NetMgr.ts |
| 385 | `UpCmdTriathlonExpeditionEndlessSelectCrystal` | `UpCmdExpeditionEndlessSelectCrystal` | crystalId=0, lv | 1385 `DownCmdTriathlonExpeditionEndlessSelectCrystal` | NetHandleCloverImpl.ts, PopupSelectRogue.ts |
| 386 | `UpCmdTriathlonExpeditionEndlessRefreshCrystal` | `UpCmdExpeditionEndlessRefreshCrystal` | lv=0, curRefreshTimes=0 | 1386 `DownCmdTriathlonExpeditionEndlessRefreshCrystal` | NetHandleCloverImpl.ts, PopupSelectRogue.ts |
| 387 | `UpCmdGuildAllMembersInfo` | `GuildAllMembersInfoRequestData` | protocolId=387 | 1387 `DownCmdGuildAllMembersInfo` | — |
| 388 | `UpCmdGuildBossInfo` | `GuildBossInfoRequestData` | protocolId=388 | 1388 `DownCmdGuildBossInfo` | GuildBossMgr.ts |
| 389 | `UpCmdSocialGiftBuy` | `SocialGiftBuyRequestData` | protocolId=389, socialGiftId | 1389 `DownCmdSocialGiftBuy` | SocialGiftMgr.ts |
| 390 | `UpCmdSocialGiftGiveToOther` | `SocialGiftGiveToOtherRequestData` | protocolId=390, socialGiftId, fuid, fType | 1390 `DownCmdSocialGiftGiveToOther` | — |
| 391 | `UpCmdSocialGiftGiftAblePlayerList` | `SocialGiftGiftAblePlayerListRequestData` | protocolId=391, fType, socialGiftId | 1391 `DownCmdSocialGiftGiftAblePlayerList` | — |
| 392 | `UpCmdWatchGuildInfo` | `WatchGuildInfoRequestData` | protocolId=392, guildId | 1392 `DownCmdWatchGuildInfo` | — |
| 393 | `UpCmdEndlessTierInfo` | `EndlessTierInfoRequestData` | protocolId=393 | 1393 `DownCmdEndlessTierInfo` | NetHandleCloverImpl.ts |
| 394 | `UpCmdEndlessTierJoin` | `EndlessTierJoinRequestData` | protocolId=394 | 1394 `DownCmdEndlessTierJoin` | EndlessTierMgr.ts |
| 395 | `UpCmdEndlessTierGainReward` | `EndlessTierGainRewardRequestData` | protocolId=395, rewardTierIds | 1395 `DownCmdEndlessTierGainReward` | EndlessTierMgr.ts |
| 396 | `UpCmdSlotMachineSetUp` | `SlotMachineSetUpRequestData` | protocolId=396, activityId, upIds | 1396 `DownCmdSlotMachineSetUp` | SlotMachineTreasureMgr.ts |
| 397 | `UpCmdSlotMachineInfo` | `SlotMachineInfoRequestData` | protocolId=397 | 1397 `DownCmdSlotMachineInfo` | SlotMachineTreasureMgr.ts |
| 398 | `UpCmdSlotMachineReward` | `SlotMachineRewardRequestData` | protocolId=398, activityId, count | 1398 `DownCmdSlotMachineReward` | SlotMachineTreasureMgr.ts |
| 399 | `UpCmdSlotMachineGetTicket` | `SlotMachineGetTicketRequestData` | protocolId=399, activityId | 1399 `DownCmdSlotMachineGetTicket` | SlotMachineTreasureMgr.ts |
| 400 | `UpCmdSkinExtraPartInfo` | `SkinExtraPartInfoRequestData` | protocolId=400 | 1400 `DownCmdSkinExtraPartInfo` | SkinMgr.ts |
| 401 | `UpCmdSkinExtraPartShow` | `SkinExtraPartShowRequestData` | protocolId=401, cfgId | 1401 `DownCmdSkinExtraPartShow` | SkinMgr.ts |
| 402 | `UpCmdMultiTowerInfo` | `UpCmdMultiTowerInfoRequestData` | protocolId=402, stageType | 1402 `DownCmdMultiTowerInfo` | MultiTowerMgr.ts |
| 403 | `UpCmdSoloTowerSweep` | `UpCmdSoloTowerSweepRequestData` | protocolId=403, num | 1403 `DownCmdSoloTowerSweep` | SoloTowerMgr.ts |
| 405 | `UpCmdMultiTowerFestivalInfo` | `MultiTowerFestivalInfoRequestData` | protocolId=405 | 1405 `DownCmdMultiTowerFestivalInfo` | NetHandleCloverImpl.ts |
| 406 | `UpCmdMultiTowerRoomCreate` | `UpCmdMultiTowerRoomCreateRequestData` | protocolId=406, roomType, isPublic, needPower, subStageId | 1406 `DownCmdMultiTowerRoomCreate` | TowerRoomMgr.ts |
| 407 | `UpCmdMultiTowerRoomJoin` | `UpCmdMultiTowerRoomJoinRequestData` | protocolId=407, stageId=0, roomType, roomId, isInvited=false, isFromRecommend=false | 1407 `DownCmdMultiTowerRoomJoin` | TowerRoomMgr.ts |
| 408 | `UpCmdMultiTowerRoomSearch` | `UpCmdMultiTowerRoomSearchRequestData` | protocolId=408, roomType, roomId | 1408 `DownCmdMultiTowerRoomSearch` | — |
| 409 | `UpCmdMultiTowerRoomModifySetting` | `UpCmdMultiTowerRoomModifySettingRequestData` | protocolId=409, roomType, isPublic, needPower | 1409 `DownCmdMultiTowerRoomModifySetting` | TowerRoomMgr.ts |
| 410 | `UpCmdMultiTowerRoomKickOut` | `UpCmdMultiTowerRoomKickOutRequestData` | protocolId=410, roomType, memberUid | 1410 `DownCmdMultiTowerRoomKickOut` | TowerRoomMgr.ts |
| 411 | `UpCmdMultiTowerRoomMemberChangeReady` | `UpCmdMultiTowerRoomMemberChangeReadyRequestData` | protocolId=411, roomType, ready | 1411 `DownCmdMultiTowerRoomMemberChangeReady` | TowerRoomMgr.ts |
| 412 | `UpCmdMultiTowerRoomStartBattle` | `UpCmdMultiTowerRoomStartBattleRequestData` | protocolId=412, stageType | 1412 `DownCmdMultiTowerRoomStartBattle` | TowerRoomMgr.ts |
| 413 | `UpCmdMultiTowerRoomQuit` | `UpCmdMultiTowerRoomQuitRequestData` | protocolId=413, roomType | 1413 `DownCmdMultiTowerRoomQuit` | TowerRoomMgr.ts |
| 414 | `UpCmdMultiTowerRoomInfo` | `UpCmdMultiTowerRoomInfoRequestData` | protocolId=414, roomType, roomId | 1414 `DownCmdMultiTowerRoomInfo` | TowerRoomMgr.ts |
| 415 | `UpCmdMultiTowerFestivalGainReward` | `MultiTowerFestivalGainRewardRequestData` | protocolId=415, activityId | 1415 `DownCmdMultiTowerFestivalGainReward` | — |
| 416 | `UpCmdUltimateWeaponModuleInfo` | `UltimateWeaponModuleInfoRequestData` | protocolId=416 | 1416 `DownCmdUltimateWeaponModuleInfo` | UltimateWeaponModuleMgr.ts |
| 417 | `UpCmdUltimateWeaponModuleSetState` | `UltimateWeaponModuleSetStateRequestData` | protocolId=417, uwId, cmd, setData | 1417 `DownCmdUltimateWeaponModuleSetState` | UltimateWeaponModuleMgr.ts |
| 418 | `UpCmdUltimateWeaponModuleLock` | `UltimateWeaponModuleLockRequestData` | protocolId=418, moduleId, locked | 1418 `DownCmdUltimateWeaponModuleLock` | UltimateWeaponModuleMgr.ts |
| 419 | `UpCmdUltimateWeaponModuleSplit` | `UltimateWeaponModuleSplitRequestData` | protocolId=419, moduleIds, timestamp=0 | 1419 `DownCmdUltimateWeaponModuleSplit` | — |
| 420 | `UpCmdUltimateWeaponModuleResetAttr` | `UltimateWeaponModuleResetAttrRequestData` | protocolId=420, moduleId, attrPos, cmd | 1420 `DownCmdUltimateWeaponModuleResetAttr` | UltimateWeaponModuleMgr.ts |
| 421 | `UpCmdUltimateWeaponModuleRandomAttr` | `UltimateWeaponModuleRandomAttrRequestData` | protocolId=421, moduleId, attrPos, cmd | 1421 `DownCmdUltimateWeaponModuleRandomAttr` | UltimateWeaponModuleMgr.ts |
| 422 | `UpCmdConditionAvatarFrameGainReward` | `BreakAvatarFrameRequestData` | protocolId=422, avatarFrameId | 1422 `DownCmdConditionAvatarFrameGainReward` | PlayerCustomMgr.ts |
| 423 | `UpCmdMultiTowerCancelLoading` | `UpCmdMultiTowerCancelLoadingRequestData` | protocolId=423, roomType, quitRoom=false | 1423 `DownCmdMultiTowerCancelLoading` | TowerRoomMgr.ts |
| 424 | `UpCmdMultiTowerGameId` | `UpCmdMultiTowerGameIdRequestData` | protocolId=424, stageType | 1424 `DownCmdMultiTowerGameId` | PopupRoomLoading.ts |
| 425 | `UpCmdMultiTowerRoomRecommendList` | `UpCmdMultiTowerRoomRecommendListRequestData` | protocolId=425, roomType, stageId | 1425 `DownCmdMultiTowerRoomRecommendList` | TowerRoomMgr.ts |
| 426 | `UpCmdMultiTowerRoomQuickJoin` | `UpCmdMultiTowerRoomQuickJoinRequestData` | protocolId=426, roomType, stageId | 1426 `DownCmdMultiTowerRoomQuickJoin` | TowerRoomMgr.ts |
| 427 | `UpCmdUltimateWeaponModuleResetAttrPreview` | `UltimateWeaponModuleResetAttrPreviewRequestData` | protocolId=427, cfgId, attrPos | 1427 `DownCmdUltimateWeaponModuleResetAttrPreview` | — |
| 428 | `UpCmdMultiTowerSharedRoomCheck` | `UpCmdMultiTowerSharedRoomCheckRequestData` | protocolId=428, roomId, shareCfgId, ownerUid, createTime, expireTime | 1428 `DownCmdMultiTowerSharedRoomCheck` | — |
| 429 | `UpCmdChromaSkinUse` | `ChromaSkinUseRequestData` | protocolId=429, type, originId, id, useSkin | 1429 `DownCmdChromaSkinUse` | SkinMgr.ts |
| 430 | `UpCmdMultiTowerRoomModifyEquipPreset` | `UpCmdMultiTowerRoomModifyEquipPresetRequestData` | protocolId=430, roomType | 1430 `DownCmdMultiTowerRoomModifyEquipPreset` | TowerRoomMgr.ts |
| 431 | `UpCmdChromaSkinActivate` | `ChromaSkinActivateRequestData` | protocolId=431, type, chromaSkinId, id | 1431 `DownCmdChromaSkinActivate` | SkinMgr.ts |
| 432 | `UpCmdHomepageBackgroundInfo` | `HomepageBackgroundInfoRequestData` | — | 1432 `DownCmdHomepageBackgroundInfo` | NetHandleCloverImpl.ts |
| 433 | `UpCmdHomepageBackgroundUse` | `HomepageBackgroundUseRequestData` | cfgId=0 | 1433 `DownCmdHomepageBackgroundUse` | — |
| 434 | `UpCmdBattleReadyEnd` | `UpCmdBattleReadyEndRequestData` | protocolId=434, battleMode, subBattleMode | 1434 `DownCmdBattleReadyEnd` | — |
| 435 | `UpCmdMultiTowerRoomEmoji` | `UpCmdMultiTowerRoomEmojiRequestData` | protocolId=435, roomType, content | 1435 `DownCmdMultiTowerRoomEmoji` | — |
| 436 | `UpCmdBossSweep` | `BossSweepRequestData` | protocolId=436, count, id, subId | 1436 `DownCmdBossSweep` | StageUIMgr.ts |
| 437 | `UpCmdPeriodSweep` | `PeriodSweepRequestData` | protocolId=437, count, id, subId | 1437 `DownCmdPeriodSweep` | StageUIMgr.ts |
| 438 | `UpCmdMultiTowerOpenChest` | `UpCmdMultiTowerOpenChestRequestData` | protocolId=438, boxType, count | 1438 `DownCmdMultiTowerOpenChest` | MultiTowerMgr.ts |
| 439 | `UpCmdMultiTowerBuyChestKeys` | `UpCmdMultiTowerBuyChestKeysRequestData` | protocolId=439, shopId, orderId | 1439 `DownCmdMultiTowerBuyChestKeys` | MultiTowerMgr.ts |
| 440 | `UpCmdMultiTowerAbandonChests` | `UpCmdMultiTowerAbandonChestsRequestData` | protocolId=440 | 1440 `DownCmdMultiTowerAbandonChests` | — |
| 441 | `UpCmdMultiTowerGuideReward` | — | — | 1441 `DownCmdMultiTowerGuideReward` | — |
| 442 | `UpCmdFoolsSpecInfo` | `FoolsSpecInfoRequestData` | protocolId=442 | 1442 `DownCmdFoolsSpecInfo` | FoolsSpecMgr.ts |
| 443 | `UpCmdFoolsSpecReport` | `FoolsSpecReportRequestData` | protocolId=443, taskId=0, progress=0 | 1443 `DownCmdFoolsSpecReport` | FoolsSpecMgr.ts |
| 444 | `UpCmdFoolsSpecGainReward` | `FoolsSpecGainRewardRequestData` | protocolId=444, taskId=0 | 1444 `DownCmdFoolsSpecGainReward` | FoolsSpecMgr.ts |
| 445 | `UpCmdDouyinUrlLink` | `UpCmdDouyinUrlLinkRequestData` | protocolId=445 | 1445 `DownCmdDouyinUrlLink` | NetHandleCloverImpl.ts |
| 446 | `UpCmdStarDomainInfo` | `UpCmdStarDomainInfoRequestData` | protocolId=446 | 1446 `DownCmdStarDomainInfo` | StarDomainMgr.ts, StarDomainMgr.ts |
| 447 | `UpCmdStarDomainDice` | `UpCmdStarDomainDiceRequestData` | protocolId=447, vipDice | 1447 `DownCmdStarDomainDice` | StarDomainMgr.ts, StarDomainMgr.ts |
| 448 | `UpCmdStarDomainFinishCurNode` | `UpCmdStarDomainFinishCurNodeRequestData` | protocolId=448, isAgent | 1448 `DownCmdStarDomainFinishCurNode` | StarDomainMgr.ts, StarDomainMgr.ts |
| 449 | `UpCmdStarDomainChooseOption` | `UpCmdStarDomainChooseOptionRequestData` | protocolId=449, chooseId | 1449 `DownCmdStarDomainChooseOption` | StarDomainMgr.ts, StarDomainMgr.ts |
| 450 | `UpCmdThreeBodyTokenShopInfo` | `ThreeBodyTokenShopInfoRequestData` | protocolId=450 | 1450 `DownCmdThreeBodyTokenShopInfo` | ThreeBodyTokenShopMgr.ts |
| 451 | `UpCmdThreeBodyTokenShopExchange` | `ThreeBodyTokenShopExchangeRequestData` | protocolId=451, itemId, count | 1451 `DownCmdThreeBodyTokenShopExchange` | ThreeBodyTokenShopMgr.ts |
| 452 | `UpCmdFuelFundInfo` | `FuelFundInfoRequestData` | protocolId=452 | 1452 `DownCmdFuelFundInfo` | FuelFundMgr.ts |
| 453 | `UpCmdFuelFundBuy` | `FuelFundBuyRequestData` | protocolId=453, activityId, storeId, orderId | 1453 `DownCmdFuelFundBuy` | FuelFundMgr.ts |
| 454 | `UpCmdFuelFundGain` | `FuelFundGainRequestData` | protocolId=454, nodes | 1454 `DownCmdFuelFundGain` | FuelFundMgr.ts |
| 455 | `UpCmdFuelFundBuyLevel` | `FuelFundBuyLevelRequestData` | protocolId=455 | 1455 `DownCmdFuelFundBuyLevel` | FuelFundMgr.ts |
| 456 | `UpCmdEnterStarDomain` | `UpCmdEnterStarDomainRequestData` | protocolId=456 | 1456 `DownCmdEnterStarDomain` | StarDomainMgr.ts, StarDomainMgr.ts |
| 457 | `UpCmdPlayerReturnInfo` | `PlayerReturnInfoRequestData` | protocolId=457 | 1457 `DownCmdPlayerReturnInfo` | PlayerReturnMgr.ts |
| 458 | `UpCmdPlayerReturnClaimWelcome` | `PlayerReturnClaimWelcomeRequestData` | protocolId=458 | 1458 `DownCmdPlayerReturnClaimWelcome` | PlayerReturnMgr.ts |
| 459 | `UpCmdPlayerReturnClaimSupply` | `PlayerReturnClaimSupplyRequestData` | protocolId=459 | 1459 `DownCmdPlayerReturnClaimSupply` | PlayerReturnMgr.ts |
| 460 | `UpCmdPlayerReturnMissionSelect` | `PlayerReturnMissionSelectRequestData` | protocolId=460, type, optionRewards | 1460 `DownCmdPlayerReturnMissionSelect` | PlayerReturnMgr.ts |
| 461 | `UpCmdPlayerReturnMissionClaim` | `PlayerReturnMissionClaimRequestData` | protocolId=461, configId | 1461 `DownCmdPlayerReturnMissionClaim` | PlayerReturnMgr.ts |
| 462 | `UpCmdStarDomainGainEasterEggReward` | `UpCmdStarDomainGainEasterEggRewardRequestData` | protocolId=462, easterEggId | 1462 `DownCmdStarDomainGainEasterEggReward` | StarDomainMgr.ts, StarDomainMgr.ts |
| 463 | `UpCmdProcurementStationInfo` | `ProcurementStationInfoRequestData` | protocolId=463 | 1463 `DownCmdProcurementStationInfo` | ProcurementStationMgr.ts |
| 464 | `UpCmdEndlessPkInfo` | `EndlessPkInfoRequestData` | protocolId=464 | 1464 `DownCmdEndlessPkInfo` | — |
| 465 | `UpCmdProcurementStationBuy` | `ProcurementStationBuyRequestData` | protocolId=465, id=0, optionRewards=[] | 1465 `DownCmdProcurementStationBuy` | ProcurementStationMgr.ts |
| 466 | `UpCmdProcurementStationClaimFree` | `ProcurementStationClaimFreeRequestData` | protocolId=466, id=0, optionRewards=[] | 1466 `DownCmdProcurementStationClaimFree` | ProcurementStationMgr.ts |
| 467 | `UpCmdStarDomainJournalInfo` | `UpCmdStarDomainJournalInfoRequestData` | protocolId=467 | 1467 `DownCmdStarDomainJournalInfo` | StarDomainMgr.ts, StarDomainMgr.ts |
| 468 | `UpCmdStarDomainMoveToNextNode` | `UpCmdStarDomainMoveToNextNodeRequestData` | protocolId=468, nodePos, isAgent | 1468 `DownCmdStarDomainMoveToNextNode` | StarDomainMgr.ts, StarDomainMgr.ts |
| 469 | `UpCmdStarDomainGainAvatarFrame` | `UpCmdStarDomainGainAvatarFrameRequestData` | protocolId=469 | 1469 `DownCmdStarDomainGainAvatarFrame` | StarDomainMgr.ts, StarDomainMgr.ts |
| 470 | `UpCmdCatchUpFundInfo` | `CatchUpFundInfoRequestData` | protocolId=470 | 1470 `DownCmdCatchUpFundInfo` | CatchUpFundMgr.ts |
| 471 | `UpCmdCatchUpFundGain` | `CatchUpFundGainRequestData` | protocolId=471, type, phaseId, nodes | 1471 `DownCmdCatchUpFundGain` | CatchUpFundMgr.ts |
| 472 | `UpCmdCatchUpFundGainTask` | `CatchUpFundGainTaskRequestData` | protocolId=472, type, phaseId, tasks | 1472 `DownCmdCatchUpFundGainTask` | CatchUpFundMgr.ts |
| 473 | `UpCmdBuyCatchUpFund` | `CatchUpFundBuyRequestData` | protocolId=473, type, phaseId, orderId | 1473 `DownCmdBuyCatchUpFund` | CatchUpFundMgr.ts |
| 474 | `UpCmdUWModuleResearchInfo` | `UWModuleResearchInfoRequestData` | protocolId=474 | 1474 `DownCmdUWModuleResearchInfo` | UltimateWeaponModuleMgr.ts |
| 475 | `UpCmdUWModuleResearchProduce` | `UWModuleResearchProduceRequestData` | protocolId=475, batchCount=1 | 1475 `DownCmdUWModuleResearchProduce` | UltimateWeaponModuleMgr.ts |
| 476 | `UpCmdThreeBodyStarRaceInfo` | `UpCmdThreeBodyStarRaceInfoRequestData` | protocolId=476 | 1476 `DownCmdThreeBodyStarRaceInfo` | StarRaceMgr.ts, StarRaceMgr.ts |
| 477 | `UpCmdThreeBodyStarRaceStart` | `UpCmdThreeBodyStarRaceStartRequestData` | protocolId=477 | 1477 `DownCmdThreeBodyStarRaceStart` | StarRaceMgr.ts, StarRaceMgr.ts |
| 478 | `UpCmdThreeBodyStarRaceSprint` | `UpCmdThreeBodyStarRaceSprintRequestData` | protocolId=478, sprintType=<c.Normal> | 1478 `DownCmdThreeBodyStarRaceSprint` | StarRaceMgr.ts, StarRaceMgr.ts |
| 479 | `UpCmdThreeBodyStarRaceEnd` | `UpCmdThreeBodyStarRaceEndRequestData` | protocolId=479 | 1479 `DownCmdThreeBodyStarRaceEnd` | StarRaceMgr.ts, StarRaceMgr.ts |
| 480 | `UpCmdThreeBodyStarRaceMultiSet` | `UpCmdThreeBodyStarRaceMultiSetRequestData` | protocolId=480, multiplier=1 | 1480 `DownCmdThreeBodyStarRaceMultiSet` | StarRaceMgr.ts, StarRaceMgr.ts |
| 481 | `UpCmdThreeBodyStarRaceGambling` | `UpCmdThreeBodyStarRaceGamblingRequestData` | protocolId=481, targetUid="" | 1481 `DownCmdThreeBodyStarRaceGambling` | StarRaceMgr.ts, StarRaceMgr.ts |
| 482 | `UpCmdThreeBodyStarRaceGain` | `UpCmdThreeBodyStarRaceGainRequestData` | protocolId=482, eventType=<o.Welfare>, targetUids=[] | 1482 `DownCmdThreeBodyStarRaceGain` | StarRaceMgr.ts, StarRaceMgr.ts |
| 483 | `UpCmdDyMgAppLogin` | `UpCmdDyMgAppLoginRequestData` | protocolId=483, code, username | 1483 `DownCmdDyMgAppLogin` | UILogin.ts |
| 484 | `UpCmdUltimateWeaponEditCheck` | `UltimateWeaponEditCheckRequestData` | protocolId=484, lines | 1484 `DownCmdUltimateWeaponEditCheck` | — |
| 485 | `UpCmdUltimateWeaponSelectPlan` | `UltimateWeaponSelectPlanRequestData` | protocolId=485, sd_id, editId | 1485 `DownCmdUltimateWeaponSelectPlan` | UltimateWeaponMgr.ts |
| 486 | `UpCmdCoopCardBattleInfo` | `UpCmdCoopCardBattleInfoRequestData` | protocolId=486 | 1486 `DownCmdCoopCardBattleInfo` | CoopCardBattleMgr.ts, CoopCardBattleMgr.ts |
| 487 | `UpCmdCoopCardBattleMuster` | `UpCmdCoopCardBattleMusterRequestData` | protocolId=487 | 1487 `DownCmdCoopCardBattleMuster` | CoopCardBattleMgr.ts, CoopCardBattleMgr.ts |
| 488 | `UpCmdCoopCardBattleReplace` | `UpCmdCoopCardBattleReplaceRequestData` | protocolId=488, selectedPos=[] | 1488 `DownCmdCoopCardBattleReplace` | CoopCardBattleMgr.ts, CoopCardBattleMgr.ts |
| 489 | `UpCmdCoopCardBattleFight` | `UpCmdCoopCardBattleFightRequestData` | protocolId=489 | 1489 `DownCmdCoopCardBattleFight` | CoopCardBattleMgr.ts, CoopCardBattleMgr.ts |
| 490 | `UpCmdCoopCardBattleMultiSet` | `UpCmdCoopCardBattleMultiSetRequestData` | protocolId=490, multiplier=1 | 1490 `DownCmdCoopCardBattleMultiSet` | CoopCardBattleMgr.ts, CoopCardBattleMgr.ts |
| 491 | `UpCmdZfbMiniLogin` | `UpCmdZfbMiniLoginRequestData` | protocolId=491, code, username | 1491 `DownCmdZfbMiniLogin` | UILogin.ts |
| 492 | `UpCmdMultiTowerClaimLuckySat` | `UpCmdMultiTowerClaimLuckySatRequestData` | protocolId=492 | 1492 `DownCmdMultiTowerClaimLuckySat` | MultiTowerMgr.ts |
| 493 | `UpCmdMultiTowerGemBuyChestKeys` | `UpCmdMultiTowerGemBuyChestKeysRequestData` | protocolId=493, shopId, count | 1493 `DownCmdMultiTowerGemBuyChestKeys` | MultiTowerMgr.ts |
| 494 | `UpCmdMultiTowerChallengeResult` | `UpCmdMultiTowerChallengeResultRequestData` | protocolId=494, gameId | 1494 `DownCmdMultiTowerChallengeResult` | MultiTowerMgr.ts |
| 495 | `UpCmdUpInfo` | `UpInfoRequestData` | protocolId=495 | 1495 `DownCmdUpInfo` | UpInfoMgr.ts |
| 497 | `UpCmdSkinShopInfo` | `UpCmdSkinShopInfoRequestData` | protocolId=497 | 1497 `DownCmdSkinShopInfo` | SkinShopMgr.ts |
| 498 | `UpCmdSkinShopBuy` | `UpCmdSkinShopBuyRequestData` | protocolId=498, goodsList=[] | 1498 `DownCmdSkinShopBuy` | SkinShopMgr.ts |
| 499 | `UpCmdRechargeCurrency` | `RechargeCurrencyRequestData` | protocolId=499, id, orderId | 1499 `DownCmdRechargeCurrency` | StoreMgr.ts |
| 500 | `UpCmdSkinShopConsumeRecord` | `UpCmdSkinShopConsumeRecordRequestData` | protocolId=500 | 1500 `DownCmdSkinShopConsumeRecord` | SkinShopMgr.ts |
| 501 | `UpCmdRefreshShopInfo` | `RefreshShopInfoRequestData` | protocolId=501, shopType=0 | 1501 `DownCmdRefreshShopInfo` | RefreshShopMgr.ts |
| 502 | `UpCmdRefreshShopRefresh` | `RefreshShopRefreshRequestData` | protocolId=502, shopType=0, periodId=0 | 1502 `DownCmdRefreshShopRefresh` | RefreshShopMgr.ts |
| 503 | `UpCmdRefreshShopOpenBox` | `RefreshShopOpenBoxRequestData` | protocolId=503, shopType=0, periodId=0, slotIndex=0 | 1503 `DownCmdRefreshShopOpenBox` | RefreshShopMgr.ts |
| 505 | `UpCmdZfbMiniGameAction` | `UpCmdZfbMiniGameActionRequestData` | protocolId=505, actionFinishChannel | 1505 `DownCmdZfbMiniGameAction` | — |
| 506 | `UpCmdSlotMachineSetPool` | `SlotMachineSetPoolRequestData` | protocolId=506, activityId, selectIds | 1506 `DownCmdSlotMachineSetPool` | SlotMachineTreasureMgr.ts |
| 507 | `UpCmdSkinShopGiftPlayerList` | `UpCmdSkinShopGiftPlayerListRequestData` | protocolId=507, fType=0 | 1507 `DownCmdSkinShopGiftPlayerList` | — |
| 508 | `UpCmdSkinShopGiftSkinList` | `UpCmdSkinShopGiftSkinListRequestData` | protocolId=508, fUid="" | 1508 `DownCmdSkinShopGiftSkinList` | — |
| 509 | `UpCmdSkinShopGiftSend` | `UpCmdSkinShopGiftSendRequestData` | protocolId=509, fUid="", goodsId=0 | 1509 `DownCmdSkinShopGiftSend` | SkinShopMgr.ts |
| 510 | `UpCmdPilotGloryConvert` | `UpCmdPilotGloryConvertRequestData` | protocolId=510, action=0 | 1510 `DownCmdPilotGloryConvert` | — |
| 511 | `UpCmdEnergyGiftInfo` | `EnergyGiftInfoRequestData` | protocolId=511 | 1511 `DownCmdEnergyGiftInfo` | NetHandleCloverImpl.ts |
| 512 | `UpCmdEnergyGiftGainReward` | `EnergyGiftGainRewardRequestData` | protocolId=512, rewardId=0, optionRewards=[] | 1512 `DownCmdEnergyGiftGainReward` | EnergyGiftMgr.ts |
| 513 | `UpCmdBuyEnergyGiftReward` | `BuyEnergyGiftRewardRequestData` | protocolId=513, id=0, optionRewards=[] | 1513 `DownCmdBuyEnergyGiftReward` | EnergyGiftMgr.ts |
| 514 | `UpCmdMultiTowerFundInfo` | `MultiTowerFundInfoRequestData` | protocolId=514 | 1514 `DownCmdMultiTowerFundInfo` | MultiTowerFundMgr.ts |
| 515 | `UpCmdMultiTowerFundGain` | `MultiTowerFundGainRequestData` | protocolId=515, phaseId=0, nodes=[] | 1515 `DownCmdMultiTowerFundGain` | MultiTowerFundMgr.ts |
| 516 | `UpCmdMultiTowerFundBuy` | `MultiTowerFundBuyRequestData` | protocolId=516, phaseId=0, orderId="" | 1516 `DownCmdMultiTowerFundBuy` | MultiTowerFundMgr.ts |
| 517 | `UpCmdMultiTowerFundBuyLevel` | `MultiTowerFundBuyLevelRequestData` | protocolId=517, phaseId=0, count=1 | 1517 `DownCmdMultiTowerFundBuyLevel` | MultiTowerFundMgr.ts |
| 518 | `UpCmdSecondaryPwdInfo` | `UpCmdSecondaryPwdInfoRequestData` | protocolId=518 | 1518 `DownCmdSecondaryPwdInfo` | — |
| 519 | `UpCmdSecondaryPwdEdit` | `UpCmdSecondaryPwdEditRequestData` | protocolId=519, op=0, password="", confirm="", newPassword="", actionIds=[], diamondDailyThreshold, bypassEnabled=false | 1519 `DownCmdSecondaryPwdEdit` | — |
| 520 | `UpCmdSecondaryPwdVerify` | `UpCmdSecondaryPwdVerifyRequestData` | protocolId=520, password="" | 1520 `DownCmdSecondaryPwdVerify` | — |
| 521 | `UpCmdGuildBossBattleEndPreview` | `UpCmdGuildBossBattleEndPreviewRequestData` | protocolId=521, dmg=0 | 1521 `DownCmdGuildBossBattleEndPreview` | NetMgr.ts |
| 522 | `UpCmdSoloTowerStageAutoClear` | `UpCmdSoloTowerStageAutoClearRequestData` | protocolId=522 | 1522 `DownCmdSoloTowerStageAutoClear` | SoloTowerMgr.ts |
| 1000 | `UpCmdRemovePlayer` | `RemovePlayerRequestData` | — | — | — |
| 10000 | `UpCmdRegCnt` | `RegCntRequestData` | uuid | — | — |

## WebSocket 通道命令（12 个上行；Pomelo 封帧，消息体 = JSON + `NetUtils.xorBytes` 异或，不经 ns）

入口 `wss://…/p.u`，需先由 `UpCmdLateLogin` 拿到 `secret`。本目录未实现该通道的收发。

| id | 上行命令 | 请求类 | 字段 | 下行 |
|---|---|---|---|---|
| 0 | `UpCmdTest` | `UpCmdTestWS` | protocolId=0, clientSayHello="" | 1000 `DownCmdTest` |
| 10001 | `UpCmdLoginWS` | `UpCmdLoginWS` | protocolId=10001, secret="", sessionGroup=0, realTimeBattleType=0 | 11001 `DownCmdLoginWS` |
| 10002 | `UpCmdHeartBeatWS` | `UpCmdHeartBeatWS` | protocolId=10002, seq=0 | 11002 `DownCmdHeartBeatWS` |
| 10003 | `UpCmdRenewSessionWS` | — | — | 11003 `DownCmdRenewSessionWS` |
| 10011 | `UpCmdMultiTowerBattleLoaded` | `UpCmdMultiTowerBattleLoaded` | protocolId=10011, gameId, loaded, progress | 11011 `DownCmdMultiTowerBattleLoaded` |
| 10012 | `UpCmdMultiTowerBattlePhaseStart` | `UpCmdMultiTowerBattlePhaseStart` | protocolId=10012, phaseId, phaseLimitTime, gameId | 11012 `DownCmdMultiTowerBattlePhaseStart` |
| 10013 | `UpCmdMultiTowerBattleData` | `UpCmdMultiTowerBattleData` | protocolId=10013, gameId, myself | 11013 `DownCmdMultiTowerBattleData` |
| 10014 | `UpCmdMultiTowerOfficialBattleLoaded` | `UpCmdMultiTowerOfficialBattleLoaded` | protocolId=10014, gameId, loaded, progress | 11014 `DownCmdMultiTowerOfficialBattleLoaded` |
| 10015 | `UpCmdMultiTowerOfficialBattleData` | `UpCmdMultiTowerOfficialBattleData` | protocolId=10015, gameId, myself | 11015 `DownCmdMultiTowerOfficialBattleData` |
| 10016 | `UpCmdMultiTowerOfficialSkillBallObtain` | `UpCmdMultiTowerOfficialSkillBallObtain` | protocolId=10016, gameId, index | 11016 `DownCmdMultiTowerOfficialSkillBallObtain` |
| 10017 | `UpCmdMultiTowerOfficialSkillBallUse` | `UpCmdMultiTowerOfficialSkillBallUse` | protocolId=10017, gameId, index | 11017 `DownCmdMultiTowerOfficialSkillBallUse` |
| 10018 | `UpCmdMultiTowerOfficialBattleStart` | `UpCmdMultiTowerOfficialBattleStart` | protocolId=10018, gameId | 11018 `DownCmdMultiTowerOfficialBattleStart` |

## HTTP 命令按功能分组（按命令名关键字归类，仅供导航）

### 登录 / 会话 / 系统（30）

| id | 上行命令 | 字段 |
|---|---|---|
| 0 | `UpCmdTest` | clientSayHello |
| 1 | `UpCmdIndex` | — |
| 2 | `UpCmdOwnLogin` | account |
| 3 | `UpCmdLogin` | openId, flowType, paymentType, paymentChannel |
| 15 | `UpCmdGainLoginReward` | — |
| 16 | `UpCmdHeartbeat` | maxSysNoticeId, maxGiftMsgId, maxSysMsgId, lastBulletinId, pt, someData=[], data1=[], gbSyncSwitch, gbEquipSync, gbFightSync |
| 28 | `UpCmdQqLogin` | openid, openkey, openkeyExpire, refresh_token, pt, pf, pfkey, ClientVersion, SystemSoftware, SystemHardware …(+10) |
| 36 | `UpCmdPlayerLogout` | OnlineTime, PlayerFriendsNum, ClientVersion, SystemSoftware, SystemHardware, TelecomOper, Network, ScreenWidth, ScreenHight, Density …(+6) |
| 38 | `UpCmdReportRechargeFail` | — |
| 42 | `UpCmdGetNotice` | — |
| 52 | `UpCmdTopBulletin` | lastTopBulletinVersion |
| 117 | `UpCmdWxMiniLogin` | code, username |
| 151 | `UpCmdPostLogin` | clear |
| 208 | `UpCmdMaintainInfo` | — |
| 261 | `UpCmdXsdkConfig` | — |
| 299 | `UpCmdGalaxyBattleMessage` | msgId, type |
| 301 | `UpCmdAppLogin` | xsdkChannel, xsdkUid, loginId, loginName, loginType, token, newAccount, wxOpenID, username, channel="" |
| 302 | `UpCmdAccountDeletion` | doDeletion |
| 317 | `UpCmdDyMiniLogin` | code, username |
| 344 | `UpCmdChatSend` | channel, type, content, lastMsgId |
| 345 | `UpCmdChatInfo` | channel, msgId, type |
| 361 | `UpCmdGuildBanChatMember` | memberUid, type, banTimeIndex |
| 364 | `UpCmdChatHeartbeat` | — |
| 372 | `UpCmdLateLogin` | — |
| 443 | `UpCmdFoolsSpecReport` | protocolId=443, taskId=0, progress=0 |
| 483 | `UpCmdDyMgAppLogin` | protocolId=483, code, username |
| 491 | `UpCmdZfbMiniLogin` | protocolId=491, code, username |
| 495 | `UpCmdUpInfo` | protocolId=495 |
| 1000 | `UpCmdRemovePlayer` | — |
| 10000 | `UpCmdRegCnt` | uuid |

### 商店 / 支付 / 礼包（113）

| id | 上行命令 | 字段 |
|---|---|---|
| 7 | `UpCmdSell` | ids |
| 11 | `UpCmdBuy` | shopIndex, sdTargetData, adBuy, specialTreasureId, clientContext=null |
| 18 | `UpCmdGiftEnergy` | ids |
| 34 | `UpCmdRecharge` | balance, genBalance |
| 46 | `UpCmdRechargeMoney` | id |
| 63 | `UpCmdTurnTableShow` | isRefresh |
| 64 | `UpCmdTurnTableBuy` | — |
| 69 | `UpCmdTurnTableLastRefreshTime` | — |
| 72 | `UpCmdRogueBuy` | position, index |
| 73 | `UpCmdRogueLastRefreshTime` | — |
| 82 | `UpCmdPVPShopShow` | refresh |
| 83 | `UpCmdPVPShopBuy` | position, index |
| 84 | `UpCmdPVPShopLastRefreshTime` | — |
| 86 | `UpCmdIdleBonusInfo` | — |
| 87 | `UpCmdGainIdleBonus` | — |
| 88 | `UpCmdGainQuickIdleBonus` | type=0 |
| 89 | `UpCmdNewbieBonusInfo` | isRefresh |
| 90 | `UpCmdGainNewbieBonus` | days, isRefresh |
| 91 | `UpCmdDailyBonusInfo` | — |
| 92 | `UpCmdGainDailyBonus` | days |
| 93 | `UpCmdGainTotalDailyBonus` | day |
| 96 | `UpCmdBuyStoreFree` | id, num |
| 97 | `UpCmdGainStoreStage` | stageId, freeStoreId |
| 98 | `UpCmdBuyStoreStage` | stageId, orderId |
| 100 | `UpCmdRechargeM2` | id, orderId |
| 101 | `UpCmdBuyStorePeriod` | id, orderId |
| 103 | `UpCmdBuyStoreFirst` | orderId |
| 104 | `UpCmdGainStoreFirst` | dayId |
| 105 | `UpCmdBuyFund` | type, phaseId, orderId |
| 106 | `UpCmdGainFund` | type, phaseId, nodes |
| 109 | `UpCmdCdKey` | cdkeyCode |
| 110 | `UpCmdStoreFirstInfo` | — |
| 111 | `UpCmdFundInfo` | — |
| 113 | `UpCmdPrivilegeCardInfo` | — |
| 114 | `UpCmdBuyPrivilegeCard` | id, orderId |
| 115 | `UpCmdGainPrivilegeCard` | id, dailyCnt |
| 116 | `UpCmdStorePeriodInfo` | — |
| 132 | `UpCmdPeriodicGiftInfo` | — |
| 133 | `UpCmdPeriodicGiftGainReward` | activityId, giftId, rewardId, optionRewards |
| 134 | `UpCmdBuyPeriodicGiftReward` | id, orderId, optionRewards |
| 139 | `UpCmdMoonBonusInfo` | isRefresh |
| 140 | `UpCmdGainMoonBonus` | days |
| 141 | `UpCmdMoonGiftInfo` | — |
| 142 | `UpCmdMoonGiftGainReward` | activityId, rewardId, moonOptionRewards |
| 143 | `UpCmdBuyMoonGiftReward` | id, orderId, moonOptionRewards |
| 144 | `UpCmdFundMonthlyInfo` | — |
| 145 | `UpCmdFundMonthlyGain` | phaseId, nodes |
| 146 | `UpCmdFundMonthlyBuy` | orderId |
| 147 | `UpCmdFundMonthlyBuyLevel` | — |
| 148 | `UpCmdSignBonusInfo` | isRefresh |
| 149 | `UpCmdGainSignBonus` | id, days |
| 161 | `UpCmdBuyStorePack` | id, orderId |
| 162 | `UpCmdBuyPack` | id |
| 164 | `UpCmdFundDailyInfo` | — |
| 165 | `UpCmdFundDailyBuy` | id, storeId, orderId |
| 166 | `UpCmdFundDailyGain` | nodes, phaseId |
| 172 | `UpCmdWishlistInfo` | — |
| 173 | `UpCmdSetWishlist` | id, armor, engine, weapon, wingman |
| 183 | `UpCmdRefreshStrangers` | — |
| 194 | `UpCmdExpeditionRefreshSelectCrystal` | — |
| 204 | `UpCmdTreasureShopInfo` | — |
| 205 | `UpCmdTreasureShopGainReward` | rewardId, buyNumForDiamond, optionRewards=[] |
| 206 | `UpCmdTreasureShopBuyGift` | id, storeId, orderId, optionRewards=[] |
| 219 | `UpCmdFestivalSignBonusInfo` | — |
| 220 | `UpCmdGainFestivalSignBonus` | useItem, day |
| 225 | `UpCmdSpringDiscountBuyGift` | id, storeId, orderId, optionRewards |
| 235 | `UpCmdExpeditionEndlessRefreshCrystal` | lv=0, curRefreshTimes=0 |
| 236 | `UpCmdHyperBossPkBuyTrialEquip` | id, subId |
| 271 | `UpCmdCurseBattleRefreshRogue` | protocolId=271, curRefreshTimes=0 |
| 273 | `UpCmdSEquipShopInfo` | manualOpen |
| 274 | `UpCmdSEquipShopBuy` | shopItemId |
| 293 | `UpCmdOpenBlindBox` | id, boxId, openCnt |
| 294 | `UpCmdGainBlindBoxHideReward` | boxId |
| 305 | `UpCmdBattlePassSkinExchangeSkin` | exchangeId |
| 306 | `UpCmdExchangeShopInfo` | — |
| 312 | `UpCmdBuyStarsGate` | activityId, day, storeId, subActivityId, orderId |
| 338 | `UpCmdGuildShopBuy` | shopItemId, num |
| 386 | `UpCmdTriathlonExpeditionEndlessRefreshCrystal` | lv=0, curRefreshTimes=0 |
| 389 | `UpCmdSocialGiftBuy` | protocolId=389, socialGiftId |
| 390 | `UpCmdSocialGiftGiveToOther` | protocolId=390, socialGiftId, fuid, fType |
| 391 | `UpCmdSocialGiftGiftAblePlayerList` | protocolId=391, fType, socialGiftId |
| 439 | `UpCmdMultiTowerBuyChestKeys` | protocolId=439, shopId, orderId |
| 450 | `UpCmdThreeBodyTokenShopInfo` | protocolId=450 |
| 451 | `UpCmdThreeBodyTokenShopExchange` | protocolId=451, itemId, count |
| 452 | `UpCmdFuelFundInfo` | protocolId=452 |
| 453 | `UpCmdFuelFundBuy` | protocolId=453, activityId, storeId, orderId |
| 454 | `UpCmdFuelFundGain` | protocolId=454, nodes |
| 455 | `UpCmdFuelFundBuyLevel` | protocolId=455 |
| 463 | `UpCmdProcurementStationInfo` | protocolId=463 |
| 465 | `UpCmdProcurementStationBuy` | protocolId=465, id=0, optionRewards=[] |
| 466 | `UpCmdProcurementStationClaimFree` | protocolId=466, id=0, optionRewards=[] |
| 470 | `UpCmdCatchUpFundInfo` | protocolId=470 |
| 471 | `UpCmdCatchUpFundGain` | protocolId=471, type, phaseId, nodes |
| 472 | `UpCmdCatchUpFundGainTask` | protocolId=472, type, phaseId, tasks |
| 473 | `UpCmdBuyCatchUpFund` | protocolId=473, type, phaseId, orderId |
| 493 | `UpCmdMultiTowerGemBuyChestKeys` | protocolId=493, shopId, count |
| 497 | `UpCmdSkinShopInfo` | protocolId=497 |
| 498 | `UpCmdSkinShopBuy` | protocolId=498, goodsList=[] |
| 499 | `UpCmdRechargeCurrency` | protocolId=499, id, orderId |
| 500 | `UpCmdSkinShopConsumeRecord` | protocolId=500 |
| 501 | `UpCmdRefreshShopInfo` | protocolId=501, shopType=0 |
| 502 | `UpCmdRefreshShopRefresh` | protocolId=502, shopType=0, periodId=0 |
| 503 | `UpCmdRefreshShopOpenBox` | protocolId=503, shopType=0, periodId=0, slotIndex=0 |
| 507 | `UpCmdSkinShopGiftPlayerList` | protocolId=507, fType=0 |
| 508 | `UpCmdSkinShopGiftSkinList` | protocolId=508, fUid="" |
| 509 | `UpCmdSkinShopGiftSend` | protocolId=509, fUid="", goodsId=0 |
| 511 | `UpCmdEnergyGiftInfo` | protocolId=511 |
| 512 | `UpCmdEnergyGiftGainReward` | protocolId=512, rewardId=0, optionRewards=[] |
| 513 | `UpCmdBuyEnergyGiftReward` | protocolId=513, id=0, optionRewards=[] |
| 514 | `UpCmdMultiTowerFundInfo` | protocolId=514 |
| 515 | `UpCmdMultiTowerFundGain` | protocolId=515, phaseId=0, nodes=[] |
| 516 | `UpCmdMultiTowerFundBuy` | protocolId=516, phaseId=0, orderId="" |
| 517 | `UpCmdMultiTowerFundBuyLevel` | protocolId=517, phaseId=0, count=1 |

### 战斗 / 关卡 / 实时（136）

| id | 上行命令 | 字段 |
|---|---|---|
| 13 | `UpCmdPveGameEnd` | aidTime, ashTime, totalDashTime, boomATK, bombMinCD, autoBombMinCD, bossCount, bossLarge, bossLargeScore, bossReward …(+142) |
| 20 | `UpCmdSendEnergy` | fuid |
| 22 | `UpCmdUnlockPve` | id |
| 23 | `UpCmdEnergySwitch` | energySwitch |
| 27 | `UpCmdEnergy` | — |
| 48 | `UpCmdPveGame1` | type, id, subId, targets, md5s, fuid, pvpAreaId, hyperBossType, multi, hyperBossStageId …(+6) |
| 51 | `UpCmdBattleArray` | — |
| 53 | `UpCmdBossPkData` | — |
| 71 | `UpCmdRogueShow` | refresh |
| 76 | `UpCmdUnlockPveHero` | id |
| 77 | `UpCmdSweep` | type, id, subId, sweepCardId |
| 80 | `UpCmdEnterPVPArea` | pvpAreaId, multi |
| 81 | `UpCmdQueryPVPMatch` | — |
| 85 | `UpCmdCheckPVPResult` | ids=[] |
| 118 | `UpCmdPveRewardDouble` | mode |
| 126 | `UpCmdEndlessIndividualCupStart` | — |
| 127 | `UpCmdEndlessIndividualCupInfo` | — |
| 128 | `UpCmdEndlessIndividualCupGainReward` | — |
| 138 | `UpCmdPVPScoreSync` | score, playerOperate=false, playerOnHide=false, battleFrameCount=0, isDash=false, skillScores |
| 156 | `UpCmdEndlessWorldChickenStart` | — |
| 157 | `UpCmdEndlessWorldChickenInfo` | — |
| 158 | `UpCmdEndlessCheck` | — |
| 159 | `UpCmdEndlessWorldChickenGainReward` | — |
| 160 | `UpCmdPVPMatchCheck` | — |
| 163 | `UpCmdPveGameCheck` | aidTime, ashTime, totalDashTime, boomATK, bombMinCD, autoBombMinCD, bossCount, bossLarge, bossLargeScore, bossReward …(+141) |
| 175 | `UpCmdExpeditionInfo` | — |
| 176 | `UpCmdExpeditionSetAttackEquip` | attackEquipId |
| 177 | `UpCmdExpeditionSelectCrystal` | crystalId, equipIndex, targetEquipId |
| 178 | `UpCmdExpeditionCancelSelectCrystal` | — |
| 179 | `UpCmdExpeditionGainStageReward` | expeditionIndex |
| 180 | `UpCmdHyperBossPkData` | orderId |
| 182 | `UpCmdHyperBossPkPower` | id, subId, orderId |
| 186 | `UpCmdGiveOrGainFriendEnergy` | uids, type |
| 188 | `UpCmdGiveAndGainAllFriendsEnergy` | uids, type |
| 193 | `UpCmdExpeditionEquipData` | — |
| 209 | `UpCmdExpeditionResetCrystal` | — |
| 210 | `UpCmdExpeditionGetResetCrystal` | — |
| 230 | `UpCmdExpeditionEndlessInfo` | — |
| 231 | `UpCmdExpeditionEndlessGainWaveReward` | ids |
| 233 | `UpCmdExpeditionEndlessGainExp` | exp=0, wave=0 |
| 234 | `UpCmdExpeditionEndlessSelectCrystal` | crystalId=0, lv |
| 255 | `UpCmdEquipPresetCheck` | type, id, subId, equipPresetId, equipPresetIds |
| 258 | `UpCmdBattleOptionPrizeInfo` | — |
| 259 | `UpCmdSetBattleOptionPrize` | mode, stageId, subStageId, optionPrizes |
| 260 | `UpCmdSetBattlePrizeUp` | mode, stageId, subStageId, prizeUpIndex |
| 262 | `UpCmdCurseBattleInfo` | — |
| 263 | `UpCmdCurseBattleGainReward` | — |
| 264 | `UpCmdCurseBattleJoinMatch` | — |
| 265 | `UpCmdCurseBattleQueryMatch` | — |
| 266 | `UpCmdCurseBattleCancelMatch` | — |
| 267 | `UpCmdCurseBattleSyncBattle` | syncState, lives, hp, armorValue, exp, rogues, playerOperate, playerOnHide, energyTime |
| 268 | `UpCmdCurseBattleGainExp` | exp=0, killBossCount=0 |
| 269 | `UpCmdCurseBattleSelectRogue` | rogueId=0, lv=0, reborn |
| 270 | `UpCmdCurseBattleReborn` | reborn, exp |
| 272 | `UpCmdCurseBattleRankInfo` | — |
| 275 | `UpCmdCurseBattlePkInfo` | — |
| 283 | `UpCmdCurseBattleRoomInfo` | roomId |
| 284 | `UpCmdCurseBattleCreateRoom` | — |
| 285 | `UpCmdCurseBattleJoinRoom` | roomId |
| 286 | `UpCmdCurseBattleExitRoom` | — |
| 287 | `UpCmdCurseBattleKickoutPlayer` | joinerUid |
| 288 | `UpCmdCurseBattlePlayerReady` | roomId, ready |
| 289 | `UpCmdCurseBattleStartRoomBattle` | — |
| 290 | `UpCmdGalaxyBattleInfo` | — |
| 291 | `UpCmdGalaxyBattleJoin` | — |
| 292 | `UpCmdGalaxyBattleGainReward` | type, meritIdList |
| 297 | `UpCmdGalaxyBattleAssistFighting` | pos, assistUid |
| 298 | `UpCmdGalaxyBattleInvite` | activityId, type, inviterUid |
| 300 | `UpCmdMultiRequest` | requests |
| 315 | `UpCmdCurseBattleSummery` | — |
| 316 | `UpCmdPlayerBattleInfo` | battleMode, uid, extraParam |
| 321 | `UpCmdExpeditionSweep` | — |
| 350 | `UpCmdGalaxyBattleSweep` | starId |
| 351 | `UpCmdGalaxyBattleInstruction` | activityId, instructionId, starId |
| 352 | `UpCmdGalaxyBattleTeamInfo` | isJustRefreshTeamData=false |
| 353 | `UpCmdGalaxyBattleTeamCreate` | starId |
| 354 | `UpCmdGalaxyBattleTeamJoin` | teamId, activityId |
| 355 | `UpCmdGalaxyBattleTeamLeave` | — |
| 356 | `UpCmdGalaxyBattleTeamFire` | playerUid |
| 357 | `UpCmdGalaxyBattleTeamDisband` | — |
| 358 | `UpCmdGalaxyBattleTeamMsg` | teamMsgId |
| 362 | `UpCmdCheckTeamInfo` | teamId |
| 363 | `UpCmdGalaxyBattleFightSync` | — |
| 365 | `UpCmdStageSynchroInfo` | — |
| 367 | `UpCmdEquipPresetSaveMulti` | presetInfos |
| 369 | `UpCmdGuildBossRankInfo` | — |
| 370 | `UpCmdGainGuildBossReward` | activityId="", type=0 |
| 371 | `UpCmdGuildBossSweep` | sweepCardId |
| 373 | `UpCmdSoloTowerInfo` | protocolId=373 |
| 380 | `UpCmdTriathlonInfo` | protocolId=380 |
| 381 | `UpCmdTriathlonJoin` | protocolId=381 |
| 382 | `UpCmdTriathlonGainReward` | protocolId=382 |
| 384 | `UpCmdTriathlonExpeditionEndlessGainExp` | exp=0, wave=0 |
| 385 | `UpCmdTriathlonExpeditionEndlessSelectCrystal` | crystalId=0, lv |
| 388 | `UpCmdGuildBossInfo` | protocolId=388 |
| 393 | `UpCmdEndlessTierInfo` | protocolId=393 |
| 394 | `UpCmdEndlessTierJoin` | protocolId=394 |
| 395 | `UpCmdEndlessTierGainReward` | protocolId=395, rewardTierIds |
| 402 | `UpCmdMultiTowerInfo` | protocolId=402, stageType |
| 403 | `UpCmdSoloTowerSweep` | protocolId=403, num |
| 405 | `UpCmdMultiTowerFestivalInfo` | protocolId=405 |
| 406 | `UpCmdMultiTowerRoomCreate` | protocolId=406, roomType, isPublic, needPower, subStageId |
| 407 | `UpCmdMultiTowerRoomJoin` | protocolId=407, stageId=0, roomType, roomId, isInvited=false, isFromRecommend=false |
| 408 | `UpCmdMultiTowerRoomSearch` | protocolId=408, roomType, roomId |
| 409 | `UpCmdMultiTowerRoomModifySetting` | protocolId=409, roomType, isPublic, needPower |
| 410 | `UpCmdMultiTowerRoomKickOut` | protocolId=410, roomType, memberUid |
| 411 | `UpCmdMultiTowerRoomMemberChangeReady` | protocolId=411, roomType, ready |
| 412 | `UpCmdMultiTowerRoomStartBattle` | protocolId=412, stageType |
| 413 | `UpCmdMultiTowerRoomQuit` | protocolId=413, roomType |
| 414 | `UpCmdMultiTowerRoomInfo` | protocolId=414, roomType, roomId |
| 415 | `UpCmdMultiTowerFestivalGainReward` | protocolId=415, activityId |
| 423 | `UpCmdMultiTowerCancelLoading` | protocolId=423, roomType, quitRoom=false |
| 424 | `UpCmdMultiTowerGameId` | protocolId=424, stageType |
| 425 | `UpCmdMultiTowerRoomRecommendList` | protocolId=425, roomType, stageId |
| 426 | `UpCmdMultiTowerRoomQuickJoin` | protocolId=426, roomType, stageId |
| 428 | `UpCmdMultiTowerSharedRoomCheck` | protocolId=428, roomId, shareCfgId, ownerUid, createTime, expireTime |
| 430 | `UpCmdMultiTowerRoomModifyEquipPreset` | protocolId=430, roomType |
| 434 | `UpCmdBattleReadyEnd` | protocolId=434, battleMode, subBattleMode |
| 435 | `UpCmdMultiTowerRoomEmoji` | protocolId=435, roomType, content |
| 436 | `UpCmdBossSweep` | protocolId=436, count, id, subId |
| 437 | `UpCmdPeriodSweep` | protocolId=437, count, id, subId |
| 438 | `UpCmdMultiTowerOpenChest` | protocolId=438, boxType, count |
| 440 | `UpCmdMultiTowerAbandonChests` | protocolId=440 |
| 441 | `UpCmdMultiTowerGuideReward` | — |
| 464 | `UpCmdEndlessPkInfo` | protocolId=464 |
| 480 | `UpCmdThreeBodyStarRaceMultiSet` | protocolId=480, multiplier=1 |
| 484 | `UpCmdUltimateWeaponEditCheck` | protocolId=484, lines |
| 486 | `UpCmdCoopCardBattleInfo` | protocolId=486 |
| 487 | `UpCmdCoopCardBattleMuster` | protocolId=487 |
| 488 | `UpCmdCoopCardBattleReplace` | protocolId=488, selectedPos=[] |
| 489 | `UpCmdCoopCardBattleFight` | protocolId=489 |
| 490 | `UpCmdCoopCardBattleMultiSet` | protocolId=490, multiplier=1 |
| 492 | `UpCmdMultiTowerClaimLuckySat` | protocolId=492 |
| 494 | `UpCmdMultiTowerChallengeResult` | protocolId=494, gameId |
| 521 | `UpCmdGuildBossBattleEndPreview` | protocolId=521, dmg=0 |
| 522 | `UpCmdSoloTowerStageAutoClear` | protocolId=522 |

### 社交 / 公会（50）

| id | 上行命令 | 字段 |
|---|---|---|
| 8 | `UpCmdSendGoods` | rewardData, mailRewardData, balance, flushData, battle_array, b_location, vipLevel, heroStage, heroSubstage, costEnergy …(+25) |
| 26 | `UpCmdFriendData` | fuid, battleMode, param |
| 49 | `UpCmdFriendList` | — |
| 56 | `UpCmdInvite` | snsType |
| 58 | `UpCmdAidRequestList` | — |
| 59 | `UpCmdAidInvitationList` | — |
| 60 | `UpCmdGainAidReward` | — |
| 94 | `UpCmdRandomAidFriendList` | — |
| 122 | `UpCmdDecadeUniteInvite` | invitePlatform=0, inviteTime=0, inviteUid="" |
| 123 | `UpCmdGainDecadeUniteInviteReward` | — |
| 181 | `UpCmdRanking` | param, type, size |
| 184 | `UpCmdApplyAddFriend` | uids, batchApply, sourceType |
| 185 | `UpCmdHandleApplyAddFriends` | type, uids |
| 187 | `UpCmdSetFocusFriend` | fuid, focus |
| 189 | `UpCmdDeleteFriends` | uids |
| 202 | `UpCmdFriendRank` | rankType |
| 216 | `UpCmdFestivalGatherCardGiveCardToFriend` | cardId |
| 217 | `UpCmdFestivalGatherCardRecvCardFromFriend` | giftUid |
| 232 | `UpCmdPlayerSnapshotInfo` | type=0, fuid="", param="" |
| 244 | `UpCmdGameClubInfo` | signature, encryptedData, iv, cloudID, errMsg, type, gameClubDyData, gameClubZfbData |
| 245 | `UpCmdGameClubGain` | ids |
| 322 | `UpCmdGuildCreate` | autoJoin, badge, declaration, name, requireCombatPower, shortName |
| 323 | `UpCmdGuildInfo` | isWaitJumpGuildHome |
| 324 | `UpCmdGuildDetail` | guildId |
| 325 | `UpCmdGuildApplyJoin` | guildId |
| 326 | `UpCmdGuildAllowJoinApply` | applierUid |
| 327 | `UpCmdGuildRefuseJoinApply` | applierUid |
| 328 | `UpCmdGuildAllowAllJoinApply` | — |
| 329 | `UpCmdGuildRefuseAllJoinApply` | — |
| 330 | `UpCmdGuildSendInvitation` | toUid |
| 331 | `UpCmdGuildAgreeInvitation` | guildId |
| 332 | `UpCmdGuildRefuseInvitation` | guildId |
| 333 | `UpCmdGuildRefuseAllInvitation` | — |
| 334 | `UpCmdGuildKickOut` | memberUid |
| 335 | `UpCmdGuildQuit` | guildId |
| 336 | `UpCmdGuildAppointOfficer` | memberUid, title |
| 337 | `UpCmdGuildModifyInfo` | type, str, autoJoin, combatPower |
| 339 | `UpCmdGuildContribute` | type, num |
| 340 | `UpCmdGuildChangeName` | newName |
| 341 | `UpCmdGuildChangeShortName` | newShortName |
| 342 | `UpCmdGuildTransferLeader` | toUid |
| 343 | `UpCmdGuildRecommendGuilds` | — |
| 346 | `UpCmdGuildLog` | — |
| 347 | `UpCmdGuildSearch` | guildId |
| 348 | `UpCmdGuildQuickJoin` | — |
| 359 | `UpCmdGuildDissolve` | memberUid |
| 360 | `UpCmdGuildListAll` | protocolId=360 |
| 368 | `UpCmdRelationShipSettingFilterFriendApply` | filter, combatPower |
| 387 | `UpCmdGuildAllMembersInfo` | protocolId=387 |
| 392 | `UpCmdWatchGuildInfo` | protocolId=392, guildId |

### 养成 / 背包（60）

| id | 上行命令 | 字段 |
|---|---|---|
| 4 | `UpCmdUpgrade` | id, ids |
| 5 | `UpCmdAdvance` | id, index, ids |
| 6 | `UpCmdEquip` | type, id |
| 10 | `UpCmdUseItem` | id |
| 19 | `UpCmdSysmsgItem` | ids, type |
| 39 | `UpCmdUseSupply` | supply |
| 40 | `UpCmdModule` | target |
| 54 | `UpCmdSplit` | id |
| 65 | `UpCmdPilotMix` | sd_id, ids |
| 66 | `UpCmdPilotUpgrade` | id |
| 67 | `UpCmdPilotAdvance` | id, ids |
| 68 | `UpCmdPilotReplace` | pilotIdUp, pilotIdDown, stateType |
| 112 | `UpCmdTreasureHunt` | id |
| 124 | `UpCmdDecadeUniteSkin` | skinId, equipIndex, activate |
| 136 | `UpCmdEquipSkinActivate` | skinId, id, type |
| 137 | `UpCmdEquipSkinChange` | id, type |
| 167 | `UpCmdProtosparSplit` | ids |
| 174 | `UpCmdItemConvert` | type=0, items |
| 198 | `UpCmdAdvantageEquipInfo` | — |
| 199 | `UpCmdSetEquipUp` | type, value |
| 203 | `UpCmdSpecialTreasureInfo` | id |
| 229 | `UpCmdBatchSplit` | ids |
| 239 | `UpCmdPilotPotentialInfo` | — |
| 240 | `UpCmdPilotPotentialNodeUnlock` | pilotId |
| 241 | `UpCmdPilotPotentialNodeUpgrade` | pilotId, costItem |
| 242 | `UpCmdPilotPotentialSkillPutOn` | pilotId, skillPos |
| 243 | `UpCmdPilotPotentialSkillTakeoff` | pilotId, skillPos |
| 246 | `UpCmdPilotTreasureInfo` | — |
| 247 | `UpCmdPilotTreasureSetBigReward` | rewardIdx |
| 248 | `UpCmdPilotTreasureRollReward` | num |
| 249 | `UpCmdPilotTreasureClaimTaskReward` | taskId |
| 252 | `UpCmdEquipPresetInfo` | — |
| 253 | `UpCmdEquipPresetSave` | presetInfo, isQuery=false |
| 254 | `UpCmdEquipPresetSwitch` | id, state, type |
| 256 | `UpCmdAppUserInfo` | supply |
| 295 | `UpCmdQuickAdvance` | equips, exps, gold, materials, results, sd_id, type |
| 296 | `UpCmdGetEquipPresetPower` | battleMode, param, onlyEquipPresetPower=false |
| 303 | `UpCmdSkinCenterInfo` | — |
| 304 | `UpCmdSkinCenterGainCoin` | exchangeId |
| 375 | `UpCmdUltimateWeaponInfo` | — |
| 376 | `UpCmdUltimateWeaponUnlock` | id, useTargets |
| 377 | `UpCmdUltimateWeaponUpgrade` | id, useTargets |
| 378 | `UpCmdUltimateWeaponAdvance` | id, useTargets |
| 379 | `UpCmdUltimateWeaponSetState` | id, pos |
| 400 | `UpCmdSkinExtraPartInfo` | protocolId=400 |
| 401 | `UpCmdSkinExtraPartShow` | protocolId=401, cfgId |
| 416 | `UpCmdUltimateWeaponModuleInfo` | protocolId=416 |
| 417 | `UpCmdUltimateWeaponModuleSetState` | protocolId=417, uwId, cmd, setData |
| 418 | `UpCmdUltimateWeaponModuleLock` | protocolId=418, moduleId, locked |
| 419 | `UpCmdUltimateWeaponModuleSplit` | protocolId=419, moduleIds, timestamp=0 |
| 420 | `UpCmdUltimateWeaponModuleResetAttr` | protocolId=420, moduleId, attrPos, cmd |
| 421 | `UpCmdUltimateWeaponModuleRandomAttr` | protocolId=421, moduleId, attrPos, cmd |
| 427 | `UpCmdUltimateWeaponModuleResetAttrPreview` | protocolId=427, cfgId, attrPos |
| 429 | `UpCmdChromaSkinUse` | protocolId=429, type, originId, id, useSkin |
| 431 | `UpCmdChromaSkinActivate` | protocolId=431, type, chromaSkinId, id |
| 433 | `UpCmdHomepageBackgroundUse` | cfgId=0 |
| 474 | `UpCmdUWModuleResearchInfo` | protocolId=474 |
| 475 | `UpCmdUWModuleResearchProduce` | protocolId=475, batchCount=1 |
| 485 | `UpCmdUltimateWeaponSelectPlan` | protocolId=485, sd_id, editId |
| 510 | `UpCmdPilotGloryConvert` | protocolId=510, action=0 |

### 活动 / 任务（53）

| id | 上行命令 | 字段 |
|---|---|---|
| 14 | `UpCmdGainDailyTaskReward` | index |
| 74 | `UpCmdPeriodPkData` | — |
| 78 | `UpCmdMarsActivation` | equips, showId |
| 79 | `UpCmdMarsDeactivation` | marsId |
| 121 | `UpCmdDecadeUniteInfo` | — |
| 125 | `UpCmdDecadeUniteSendBullet` | message, presetMessage |
| 129 | `UpCmdGainDecadeUniteMilestoneReward` | type, id |
| 130 | `UpCmdGainDecadeUniteDailyTasksReward` | dayId, taskId |
| 131 | `UpCmdGainDecadeUniteDailyTasksTotalReward` | nodeIndex |
| 150 | `UpCmdDailyTasksStarmapInfo` | — |
| 152 | `UpCmdDailyTasksStarmapPromotion` | chestId |
| 153 | `UpCmdGainDailyTasksStarmapChestReward` | chestId |
| 154 | `UpCmdGainDailyTasksStarmapReward` | dayId, taskId |
| 155 | `UpCmdGainDailyTasksStarmapTotalReward` | nodeIndex |
| 211 | `UpCmdFestivalGatherCardInfo` | — |
| 212 | `UpCmdFestivalGatherCardGainRewardOfCardFirstGot` | cardId |
| 213 | `UpCmdFestivalGatherCardGainRewardOfCardSuite` | — |
| 214 | `UpCmdFestivalGatherCardGainRewardOfGoldenCardSuite` | — |
| 215 | `UpCmdFestivalGatherCardGainRewardOfDailyTask` | taskId |
| 218 | `UpCmdFestivalGatherCardGainCardFromSystemReward` | giftUid |
| 221 | `UpCmdFestivalLuckyInfo` | — |
| 222 | `UpCmdCongratsFestivalReward` | luckyRewardId |
| 223 | `UpCmdGainFestivalLuckyReward` | luckyRewardId |
| 224 | `UpCmdSpringDiscountInfo` | — |
| 226 | `UpCmdSpringDiscountGainReward` | rewardId, buyNum |
| 227 | `UpCmdFestivalGatherCardChestPromotion` | activityId |
| 228 | `UpCmdFestivalGatherCardChestReward` | activityId |
| 308 | `UpCmdGainEventPromotionReward` | eId |
| 318 | `UpCmdDailyWelfareInfo` | — |
| 319 | `UpCmdDailyWelfareGainReward` | activityId, rewId |
| 442 | `UpCmdFoolsSpecInfo` | protocolId=442 |
| 444 | `UpCmdFoolsSpecGainReward` | protocolId=444, taskId=0 |
| 446 | `UpCmdStarDomainInfo` | protocolId=446 |
| 447 | `UpCmdStarDomainDice` | protocolId=447, vipDice |
| 448 | `UpCmdStarDomainFinishCurNode` | protocolId=448, isAgent |
| 449 | `UpCmdStarDomainChooseOption` | protocolId=449, chooseId |
| 456 | `UpCmdEnterStarDomain` | protocolId=456 |
| 457 | `UpCmdPlayerReturnInfo` | protocolId=457 |
| 458 | `UpCmdPlayerReturnClaimWelcome` | protocolId=458 |
| 459 | `UpCmdPlayerReturnClaimSupply` | protocolId=459 |
| 460 | `UpCmdPlayerReturnMissionSelect` | protocolId=460, type, optionRewards |
| 461 | `UpCmdPlayerReturnMissionClaim` | protocolId=461, configId |
| 462 | `UpCmdStarDomainGainEasterEggReward` | protocolId=462, easterEggId |
| 467 | `UpCmdStarDomainJournalInfo` | protocolId=467 |
| 468 | `UpCmdStarDomainMoveToNextNode` | protocolId=468, nodePos, isAgent |
| 469 | `UpCmdStarDomainGainAvatarFrame` | protocolId=469 |
| 476 | `UpCmdThreeBodyStarRaceInfo` | protocolId=476 |
| 477 | `UpCmdThreeBodyStarRaceStart` | protocolId=477 |
| 478 | `UpCmdThreeBodyStarRaceSprint` | protocolId=478, sprintType=<c.Normal> |
| 479 | `UpCmdThreeBodyStarRaceEnd` | protocolId=479 |
| 481 | `UpCmdThreeBodyStarRaceGambling` | protocolId=481, targetUid="" |
| 482 | `UpCmdThreeBodyStarRaceGain` | protocolId=482, eventType=<o.Welfare>, targetUids=[] |
| 505 | `UpCmdZfbMiniGameAction` | protocolId=505, actionFinishChannel |

### 其他（58）

| id | 上行命令 | 字段 |
|---|---|---|
| 17 | `UpCmdFeedback` | msg |
| 21 | `UpCmdGainReward` | type, id, ids, rewardIndex |
| 24 | `UpCmdGuide` | step |
| 25 | `UpCmdRandData` | — |
| 29 | `UpCmdQqShare` | share_type, fuids, title, summary, previewText, image_url, target_url, pt, accessToken |
| 30 | `UpCmdQqGetBalance` | pt, amount |
| 35 | `UpCmdRandomSupply` | — |
| 37 | `UpCmdAntiData` | strData |
| 41 | `UpCmdGetIosPreview` | clientVersion |
| 43 | `UpCmdSecRoundStartData` | BattleID, ClientStartTime, UserName, Mapid, RoundMode, UserType1, UserLevel1, UserInfo1, UserType2, UserLevel2 …(+20) |
| 44 | `UpCmdSecRoundEndData` | stageId, subStageId, stageType, bossIds, BattleID, ClientEndTime, ClientVersion, Result, PauseTime1, PauseTime2 …(+68) |
| 45 | `UpCmdSecRoundEndCountData` | BattleID, UserPlaneHP, UserPlaneInitHP, AttactUserMax, AttactUserMin, AttactUserCount, AttactUserTotal, UserDeathCount, UserReviveCount, UserDeathSite …(+116) |
| 50 | `UpCmdBestHistory` | — |
| 55 | `UpCmdGainVIPFirstPrize` | vipLevel |
| 57 | `UpCmdMix` | id, ids |
| 61 | `UpCmdSingleGuide` | singleGuideType, stepValue |
| 62 | `UpCmdPullback` | fuid |
| 75 | `UpCmdHeroPkData` | — |
| 99 | `UpCmdPlaceOrder` | type, id, test, isIos, hasIosMidas |
| 102 | `UpCmdSetInfo` | headUrl, nick |
| 107 | `UpCmdSetClientData` | data |
| 108 | `UpCmdGetClientData` | — |
| 119 | `UpCmdSetClientVars` | key, value |
| 120 | `UpCmdGetClientVars` | key |
| 135 | `UpCmdGainActionAward` | actionId, isNotShowReward |
| 168 | `UpCmdProtosparPutOn` | id, index, quality, sd_id, type, pquality, psd_id, ptype |
| 169 | `UpCmdProtosparTakeOff` | index, quality, sd_id, type |
| 170 | `UpCmdProtosparMix` | id, ids |
| 171 | `UpCmdProtosparInfo` | — |
| 190 | `UpCmdUpdateBlackList` | — |
| 191 | `UpCmdSearchPlayer` | playerUid |
| 192 | `UpCmdRelationshipInfo` | type |
| 195 | `UpCmdCustomSetInfo` | headUrl, nick, type, frameId |
| 196 | `UpCmdProtosparTakeOffAll` | quality, sd_id, type |
| 201 | `UpCmdQueryOrder` | — |
| 207 | `UpCmdProtosparReconfiguration` | ids, params, quality |
| 237 | `UpCmdCustomActivateInfo` | type, activateId, itemId |
| 238 | `UpCmdCustomGetInfo` | — |
| 257 | `UpCmdSetUp` | protocolId=257, type, targetId |
| 282 | `UpCmdGravityEngineInit` | — |
| 309 | `UpCmdStarsGateInfo` | — |
| 310 | `UpCmdStarsGateBuildInfo` | — |
| 311 | `UpCmdStarsGateGainReward` | type, activityId, subActivityId, day, rewardIds, taskId |
| 313 | `UpCmdStarsGateSetOptionReward` | type, activityId, subActivityId, day, taskId, chargeId, optionGroupId, optionIndex |
| 314 | `UpCmdStarsGateUpChest` | activityId, day, subActivityId, taskId |
| 320 | `UpCmdStarsGateGainChest` | activityId, day, subActivityId, taskId |
| 349 | `UpCmdOrderCompensation` | — |
| 396 | `UpCmdSlotMachineSetUp` | protocolId=396, activityId, upIds |
| 397 | `UpCmdSlotMachineInfo` | protocolId=397 |
| 398 | `UpCmdSlotMachineReward` | protocolId=398, activityId, count |
| 399 | `UpCmdSlotMachineGetTicket` | protocolId=399, activityId |
| 422 | `UpCmdConditionAvatarFrameGainReward` | protocolId=422, avatarFrameId |
| 432 | `UpCmdHomepageBackgroundInfo` | — |
| 445 | `UpCmdDouyinUrlLink` | protocolId=445 |
| 506 | `UpCmdSlotMachineSetPool` | protocolId=506, activityId, selectIds |
| 518 | `UpCmdSecondaryPwdInfo` | protocolId=518 |
| 519 | `UpCmdSecondaryPwdEdit` | protocolId=519, op=0, password="", confirm="", newPassword="", actionIds=[], diamondDailyThreshold, bypassEnabled=false |
| 520 | `UpCmdSecondaryPwdVerify` | protocolId=520, password="" |

## 响应字段（启发式：只覆盖写法为 `case X.DownCmdY:` 的集中处理器，字段为分支里读到的 `data` 顶层键）

| 上行命令 | 下行命令 | 处理模块: 读取的字段 |
|---|---|---|
| `UpCmdIndex` | 1001 `DownCmdIndex` | NetHandleCloverImpl.ts: playerPo, zhanli, coupon, equipFragment, personalFragment, maxBatchSplit, equipSkins, equips, items, moduleMap, allMixLuckys, payTest<br>PopupEndlessCupJoin.ts: —<br>PopupWorldChickenJoin.ts: —<br>SceneMain.ts: —<br>UIEndlessBuyReady.ts: —<br>UIEndlessFriendRank.ts: —<br>UIEndlessWorldPvp.ts: —<br>UILogin.ts: —<br>UIMainPage.ts: — |
| `UpCmdOwnLogin` | 1002 `DownCmdOwnLogin` | UILogin.ts: openId |
| `UpCmdLogin` | 1003 `DownCmdLogin` | NetConnection.ts: —<br>UILogin.ts: limit, playerReturnBaseData |
| `UpCmdUpgrade` | 1004 `DownCmdUpgrade` | ItemMgr.ts: — |
| `UpCmdAdvance` | 1005 `DownCmdAdvance` | ItemMgr.ts: — |
| `UpCmdEquip` | 1006 `DownCmdEquip` | ItemMgr.ts: — |
| `UpCmdSell` | 1007 `DownCmdSell` | ItemMgr.ts: —<br>PopupQuickSale.ts: — |
| `UpCmdSendGoods` | 1008 `DownCmdSendGoods` | NetHandleCloverImpl.ts: — |
| `UpCmdBuy` | 1011 `DownCmdBuy` | ShopMgrImpl.ts: boxType, specialTreasure<br>WishlistMgr.ts: — |
| `UpCmdPveGameEnd` | 1013 `DownCmdPveGameEnd` | NetMgr.ts: —<br>UIMainPage.ts: — |
| `UpCmdGainDailyTaskReward` | 1014 `DownCmdGainDailyTaskReward` | DailyTaskMgr.ts: — |
| `UpCmdHeartbeat` | 1016 `DownCmdHeartbeat` | GuildMgr.ts: —<br>MaintainMgr.ts: —<br>NetConnection.ts: —<br>NetHandleCloverImpl.ts: giftMsgs, sysMsgs, sysBulletin, gbData, energy, recoverTimestamp<br>PopupEndlessTierBattleResult.ts: —<br>PopupEndlessWorldPvpBattleResult.ts: —<br>PopupMaintainPreNotice.ts: —<br>UIEndlessWorldPvpBattleInfo.ts: —<br>UIGalaxyBattleMain.ts: gbData<br>UIWorldChickenMain.ts: — |
| `UpCmdSysmsgItem` | 1019 `DownCmdSysmsgItem` | MessageMgr.ts: — |
| `UpCmdGainReward` | 1021 `DownCmdGainReward` | RewardMgr.ts: — |
| `UpCmdUnlockPve` | 1022 `DownCmdUnlockPve` | StageUIMgr.ts: — |
| `UpCmdGuide` | 1024 `DownCmdGuide` | GuideMgr.ts: — |
| `UpCmdFriendData` | 1026 `DownCmdFriendData` | GameFriendsMgr.ts: — |
| `UpCmdEnergy` | 1027 `DownCmdEnergy` | NetHandleCloverImpl.ts: energy, recoverTimestamp |
| `UpCmdModule` | 1040 `DownCmdModule` | ItemMgr.ts: — |
| `UpCmdRechargeMoney` | 1046 `DownCmdRechargeMoney` | StoreMgr.ts: — |
| `UpCmdPveGame1` | 1048 `DownCmdPveGame1` | CurseBattleMatchLoadingAdapter.ts: —<br>PopupLoadingAnim.ts: —<br>PopupLoadingAnim.ts: —<br>PopupRoomLoading.ts: —<br>StageUIMgr.ts: towerModeInfo, startGalaxyData |
| `UpCmdFriendList` | 1049 `DownCmdFriendList` | NetHandleCloverImpl.ts: friendsBaseInfo, lastScoreData, highestScoreData |
| `UpCmdBestHistory` | 1050 `DownCmdBestHistory` | NetHandleCloverImpl.ts: score |
| `UpCmdBattleArray` | 1051 `DownCmdBattleArray` | NetHandleCloverImpl.ts: battleArrayPo<br>StageUIMgr.ts: — |
| `UpCmdBossPkData` | 1053 `DownCmdBossPkData` | NetHandleCloverImpl.ts: finished, id, subId, nums, remains, dailyNum, dailyBuyNum, showVars1, showVars2<br>StageUIMgr.ts: — |
| `UpCmdSplit` | 1054 `DownCmdSplit` | ItemMgr.ts: — |
| `UpCmdGainVIPFirstPrize` | 1055 `DownCmdGainVIPFirstPrize` | VipMgr.ts: — |
| `UpCmdMix` | 1057 `DownCmdMix` | ItemMgr.ts: luckyType, luckyValue, currentMustUpSValue, maxMustUpSValue |
| `UpCmdAidRequestList` | 1058 `DownCmdAidRequestList` | NetHandleCloverImpl.ts: scoreBonus, consumes, length, aidSeconds, activityScoreBonus, activityConsumes, activityAidSeconds, requests |
| `UpCmdAidInvitationList` | 1059 `DownCmdAidInvitationList` | MessageMgr.ts: —<br>NetHandleCloverImpl.ts: invitations |
| `UpCmdGainAidReward` | 1060 `DownCmdGainAidReward` | MessageMgr.ts: invitations, length |
| `UpCmdSingleGuide` | 1061 `DownCmdSingleGuide` | GuideMgr.ts: — |
| `UpCmdTurnTableShow` | 1063 `DownCmdTurnTableShow` | NetHandleCloverImpl.ts: —<br>TreasureWheelMgr.ts: — |
| `UpCmdTurnTableBuy` | 1064 `DownCmdTurnTableBuy` | TreasureWheelMgr.ts: — |
| `UpCmdPilotMix` | 1065 `DownCmdPilotMix` | PilotMgr.ts: pilotId |
| `UpCmdPilotUpgrade` | 1066 `DownCmdPilotUpgrade` | PilotMgr.ts: — |
| `UpCmdPilotAdvance` | 1067 `DownCmdPilotAdvance` | PilotMgr.ts: — |
| `UpCmdPilotReplace` | 1068 `DownCmdPilotReplace` | PilotMgr.ts: — |
| `UpCmdTurnTableLastRefreshTime` | 1069 `DownCmdTurnTableLastRefreshTime` | TreasureWheelMgr.ts: — |
| `UpCmdPeriodPkData` | 1074 `DownCmdPeriodPkData` | NetHandleCloverImpl.ts: nums, finished, openState<br>StageUIMgr.ts: — |
| `UpCmdHeroPkData` | 1075 `DownCmdHeroPkData` | NetHandleCloverImpl.ts: stage, subStage, nums, stars, unlock<br>StageUIMgr.ts: — |
| `UpCmdUnlockPveHero` | 1076 `DownCmdUnlockPveHero` | StageUIMgr.ts: — |
| `UpCmdSweep` | 1077 `DownCmdSweep` | StageUIMgr.ts: — |
| `UpCmdMarsActivation` | 1078 `DownCmdMarsActivation` | MarsMgr.ts: — |
| `UpCmdEnterPVPArea` | 1080 `DownCmdEnterPVPArea` | PopupLoadingAnim.ts: —<br>PopupLoadingAnim.ts: —<br>StageUIMgr.ts: — |
| `UpCmdQueryPVPMatch` | 1081 `DownCmdQueryPVPMatch` | PopupLoadingAnim.ts: stat, pvpAreaId, baseInfo, multi, tierId, featureIds, waveRandomSeed<br>PopupLoadingAnim.ts: — |
| `UpCmdPVPShopShow` | 1082 `DownCmdPVPShopShow` | EndlessWorldShopMgr.ts: treasureList |
| `UpCmdPVPShopBuy` | 1083 `DownCmdPVPShopBuy` | EndlessWorldShopMgr.ts: — |
| `UpCmdCheckPVPResult` | 1085 `DownCmdCheckPVPResult` | NetHandleCloverImpl.ts: deleteList, pvpRewList, etPvpDataList<br>UIEndlessWorldPvpBattleInfo.ts: — |
| `UpCmdIdleBonusInfo` | 1086 `DownCmdIdleBonusInfo` | NetHandleCloverImpl.ts: bonus, quickBonus, lastGainTime, quickGainCnt, quickFreeCnt, quickAdCnt |
| `UpCmdGainIdleBonus` | 1087 `DownCmdGainIdleBonus` | IdleBonusMgr.ts: lastGainTime |
| `UpCmdGainQuickIdleBonus` | 1088 `DownCmdGainQuickIdleBonus` | IdleBonusMgr.ts: quickBonus |
| `UpCmdNewbieBonusInfo` | 1089 `DownCmdNewbieBonusInfo` | NetHandleCloverImpl.ts: days<br>SignMgr.ts: —<br>SignMgr.ts: — |
| `UpCmdGainNewbieBonus` | 1090 `DownCmdGainNewbieBonus` | SignMgr.ts: —<br>SignMgr.ts: — |
| `UpCmdDailyBonusInfo` | 1091 `DownCmdDailyBonusInfo` | NetHandleCloverImpl.ts: —<br>SignMgr.ts: —<br>SignMgr.ts: — |
| `UpCmdGainDailyBonus` | 1092 `DownCmdGainDailyBonus` | SignMgr.ts: — |
| `UpCmdGainTotalDailyBonus` | 1093 `DownCmdGainTotalDailyBonus` | SignMgr.ts: —<br>SignMgr.ts: — |
| `UpCmdRandomAidFriendList` | 1094 `DownCmdRandomAidFriendList` | NetHandleCloverImpl.ts: aidersBaseInfo |
| `UpCmdBuyStoreFree` | 1096 `DownCmdBuyStoreFree` | StoreMgr.ts: — |
| `UpCmdGainStoreStage` | 1097 `DownCmdGainStoreStage` | StoreMgr.ts: — |
| `UpCmdPlaceOrder` | 1099 `DownCmdPlaceOrder` | PayMgr.ts: orderId, sign, useIosMidas |
| `UpCmdRechargeM2` | 1100 `DownCmdRechargeM2` | StoreMgr.ts: — |
| `UpCmdBuyStorePeriod` | 1101 `DownCmdBuyStorePeriod` | StoreMgr.ts: — |
| `UpCmdSetInfo` | 1102 `DownCmdSetInfo` | NetHandleCloverImpl.ts: invalidName |
| `UpCmdBuyStoreFirst` | 1103 `DownCmdBuyStoreFirst` | StoreMgr.ts: — |
| `UpCmdGainStoreFirst` | 1104 `DownCmdGainStoreFirst` | StoreMgr.ts: — |
| `UpCmdBuyFund` | 1105 `DownCmdBuyFund` | StoreMgr.ts: — |
| `UpCmdGainFund` | 1106 `DownCmdGainFund` | StoreMgr.ts: — |
| `UpCmdGetClientData` | 1108 `DownCmdGetClientData` | ClientData.ts: data |
| `UpCmdCdKey` | 1109 `DownCmdCdKey` | CdKeyMgr.ts: — |
| `UpCmdStoreFirstInfo` | 1110 `DownCmdStoreFirstInfo` | NetHandleCloverImpl.ts: storeFirsts, equipSkinBuyIds |
| `UpCmdFundInfo` | 1111 `DownCmdFundInfo` | NetHandleCloverImpl.ts: funds |
| `UpCmdTreasureHunt` | 1112 `DownCmdTreasureHunt` | NetHandleCloverImpl.ts: explores<br>TreasureWheelMgr.ts: explores |
| `UpCmdPrivilegeCardInfo` | 1113 `DownCmdPrivilegeCardInfo` | NetHandleCloverImpl.ts: privilegeCards |
| `UpCmdBuyPrivilegeCard` | 1114 `DownCmdBuyPrivilegeCard` | PrivilegeCardMgr.ts: id, orderId |
| `UpCmdGainPrivilegeCard` | 1115 `DownCmdGainPrivilegeCard` | PrivilegeCardMgr.ts: — |
| `UpCmdStorePeriodInfo` | 1116 `DownCmdStorePeriodInfo` | NetHandleCloverImpl.ts: storePeriods |
| `UpCmdWxMiniLogin` | 1117 `DownCmdWxMiniLogin` | UILogin.ts: openId, wxOpenId |
| `UpCmdPveRewardDouble` | 1118 `DownCmdPveRewardDouble` | DoubleRewardMgr.ts: mode, adDoubleRewardNum |
| `UpCmdDecadeUniteInfo` | 1121 `DownCmdDecadeUniteInfo` | NetHandleCloverImpl.ts: nickList, firstSend, invite, regDeadline, milestone, decadeUniteSkinDataIndex, dailyTasks |
| `UpCmdDecadeUniteInvite` | 1122 `DownCmdDecadeUniteInvite` | PlatformMgrBase.ts: —<br>PlatformMgrBase.ts: — |
| `UpCmdGainDecadeUniteInviteReward` | 1123 `DownCmdGainDecadeUniteInviteReward` | DecadeUniteMgr.ts: invitedNum |
| `UpCmdDecadeUniteSkin` | 1124 `DownCmdDecadeUniteSkin` | DecadeUniteMgr.ts: — |
| `UpCmdDecadeUniteSendBullet` | 1125 `DownCmdDecadeUniteSendBullet` | PopupDecadeUniteSendDanmaku.ts: message |
| `UpCmdEndlessIndividualCupStart` | 1126 `DownCmdEndlessIndividualCupStart` | EndlessCupMgr.ts: cup<br>EndlessCupMgr.ts: — |
| `UpCmdEndlessIndividualCupInfo` | 1127 `DownCmdEndlessIndividualCupInfo` | EndlessCupMgr.ts: cup<br>EndlessCupMgr.ts: — |
| `UpCmdEndlessIndividualCupGainReward` | 1128 `DownCmdEndlessIndividualCupGainReward` | EndlessCupMgr.ts: — |
| `UpCmdGainDecadeUniteMilestoneReward` | 1129 `DownCmdGainDecadeUniteMilestoneReward` | DecadeUniteMgr.ts: — |
| `UpCmdGainDecadeUniteDailyTasksReward` | 1130 `DownCmdGainDecadeUniteDailyTasksReward` | DecadeUniteMgr.ts: — |
| `UpCmdGainDecadeUniteDailyTasksTotalReward` | 1131 `DownCmdGainDecadeUniteDailyTasksTotalReward` | DecadeUniteMgr.ts: — |
| `UpCmdPeriodicGiftInfo` | 1132 `DownCmdPeriodicGiftInfo` | NetHandleCloverImpl.ts: activityDatas |
| `UpCmdPeriodicGiftGainReward` | 1133 `DownCmdPeriodicGiftGainReward` | PeriodicGiftMgr.ts: — |
| `UpCmdBuyPeriodicGiftReward` | 1134 `DownCmdBuyPeriodicGiftReward` | PeriodicGiftMgr.ts: id, orderId |
| `UpCmdGainActionAward` | 1135 `DownCmdGainActionAward` | ActionAwardMgr.ts: data |
| `UpCmdEquipSkinActivate` | 1136 `DownCmdEquipSkinActivate` | SkinMgr.ts: equipSkin |
| `UpCmdEquipSkinChange` | 1137 `DownCmdEquipSkinChange` | SkinMgr.ts: — |
| `UpCmdPVPScoreSync` | 1138 `DownCmdPVPScoreSync` | NetHandleCloverImpl.ts: —<br>NetMgr.ts: —<br>UIBattle.ts: — |
| `UpCmdMoonBonusInfo` | 1139 `DownCmdMoonBonusInfo` | NetHandleCloverImpl.ts: —<br>SignMgr.ts: — |
| `UpCmdGainMoonBonus` | 1140 `DownCmdGainMoonBonus` | SignMgr.ts: — |
| `UpCmdMoonGiftInfo` | 1141 `DownCmdMoonGiftInfo` | NetHandleCloverImpl.ts: activityDatas |
| `UpCmdMoonGiftGainReward` | 1142 `DownCmdMoonGiftGainReward` | MoonGiftMgr.ts: — |
| `UpCmdBuyMoonGiftReward` | 1143 `DownCmdBuyMoonGiftReward` | MoonGiftMgr.ts: id, orderId, curRewardId |
| `UpCmdFundMonthlyInfo` | 1144 `DownCmdFundMonthlyInfo` | FundMonthlyMgr.ts: —<br>FundMonthlyMgr.ts: —<br>NetHandleCloverImpl.ts: fundMonthly |
| `UpCmdFundMonthlyGain` | 1145 `DownCmdFundMonthlyGain` | FundMonthlyMgr.ts: —<br>FundMonthlyMgr.ts: — |
| `UpCmdFundMonthlyBuy` | 1146 `DownCmdFundMonthlyBuy` | FundMonthlyMgr.ts: id, orderId |
| `UpCmdFundMonthlyBuyLevel` | 1147 `DownCmdFundMonthlyBuyLevel` | FundMonthlyMgr.ts: — |
| `UpCmdSignBonusInfo` | 1148 `DownCmdSignBonusInfo` | NetHandleCloverImpl.ts: —<br>SignMgr.ts: —<br>SignMgr.ts: — |
| `UpCmdGainSignBonus` | 1149 `DownCmdGainSignBonus` | SignMgr.ts: info, responseCmdId<br>SignMgr.ts: — |
| `UpCmdDailyTasksStarmapInfo` | 1150 `DownCmdDailyTasksStarmapInfo` | NetHandleCloverImpl.ts: dailyTasks |
| `UpCmdPostLogin` | 1151 `DownCmdPostLogin` | UILogin.ts: — |
| `UpCmdDailyTasksStarmapPromotion` | 1152 `DownCmdDailyTasksStarmapPromotion` | DailyTaskStarmapMgr.ts: chestId, quality, chestRemains |
| `UpCmdGainDailyTasksStarmapChestReward` | 1153 `DownCmdGainDailyTasksStarmapChestReward` | DailyTaskStarmapMgr.ts: — |
| `UpCmdGainDailyTasksStarmapReward` | 1154 `DownCmdGainDailyTasksStarmapReward` | DailyTaskStarmapMgr.ts: — |
| `UpCmdGainDailyTasksStarmapTotalReward` | 1155 `DownCmdGainDailyTasksStarmapTotalReward` | DailyTaskStarmapMgr.ts: — |
| `UpCmdEndlessWorldChickenStart` | 1156 `DownCmdEndlessWorldChickenStart` | WorldChickenMgr.ts: wc |
| `UpCmdEndlessWorldChickenInfo` | 1157 `DownCmdEndlessWorldChickenInfo` | WorldChickenMgr.ts: wc |
| `UpCmdEndlessWorldChickenGainReward` | 1159 `DownCmdEndlessWorldChickenGainReward` | WorldChickenMgr.ts: wc, responseCmdId |
| `UpCmdPVPMatchCheck` | 1160 `DownCmdPVPMatchCheck` | NetHandleCloverImpl.ts: —<br>UILogin.ts: — |
| `UpCmdBuyStorePack` | 1161 `DownCmdBuyStorePack` | StoreMgr.ts: — |
| `UpCmdBuyPack` | 1162 `DownCmdBuyPack` | StoreMgr.ts: id, orderId, num |
| `UpCmdPveGameCheck` | 1163 `DownCmdPveGameCheck` | NetMgr.ts: — |
| `UpCmdFundDailyInfo` | 1164 `DownCmdFundDailyInfo` | FundDailyMgr.ts: —<br>FundDailyMgr.ts: —<br>NetHandleCloverImpl.ts: fundDaily |
| `UpCmdFundDailyBuy` | 1165 `DownCmdFundDailyBuy` | FundDailyMgr.ts: payMixId, orderId, responseCmdId |
| `UpCmdFundDailyGain` | 1166 `DownCmdFundDailyGain` | FundDailyMgr.ts: fundDaily<br>FundDailyMgr.ts: — |
| `UpCmdProtosparSplit` | 1167 `DownCmdProtosparSplit` | ProtosparMgr.ts: — |
| `UpCmdProtosparPutOn` | 1168 `DownCmdProtosparPutOn` | ProtosparMgr.ts: — |
| `UpCmdProtosparTakeOff` | 1169 `DownCmdProtosparTakeOff` | ProtosparMgr.ts: — |
| `UpCmdProtosparMix` | 1170 `DownCmdProtosparMix` | ProtosparMgr.ts: — |
| `UpCmdProtosparInfo` | 1171 `DownCmdProtosparInfo` | NetHandleCloverImpl.ts: smax, protosparDataIndex |
| `UpCmdWishlistInfo` | 1172 `DownCmdWishlistInfo` | NetHandleCloverImpl.ts: wishlists |
| `UpCmdSetWishlist` | 1173 `DownCmdSetWishlist` | WishlistMgr.ts: — |
| `UpCmdItemConvert` | 1174 `DownCmdItemConvert` | PopupExpMerge.ts: —<br>PopupExpMerge.ts: — |
| `UpCmdExpeditionInfo` | 1175 `DownCmdExpeditionInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdExpeditionSetAttackEquip` | 1176 `DownCmdExpeditionSetAttackEquip` | ExpeditionMgr.ts: — |
| `UpCmdExpeditionSelectCrystal` | 1177 `DownCmdExpeditionSelectCrystal` | ExpeditionMgr.ts: power |
| `UpCmdExpeditionCancelSelectCrystal` | 1178 `DownCmdExpeditionCancelSelectCrystal` | ExpeditionMgr.ts: — |
| `UpCmdExpeditionGainStageReward` | 1179 `DownCmdExpeditionGainStageReward` | ExpeditionMgr.ts: — |
| `UpCmdHyperBossPkData` | 1180 `DownCmdHyperBossPkData` | HyperBossMgr.ts: —<br>NetHandleCloverImpl.ts: —<br>SoloTowerMgr.ts: — |
| `UpCmdRanking` | 1181 `DownCmdRanking` | CoopCardBattleMgr.ts: —<br>CoopCardBattleMgr.ts: —<br>EndlessTierMgr.ts: —<br>GalaxyBattleMgr.ts: —<br>MultiTowerMgr.ts: type<br>StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdHyperBossPkPower` | 1182 `DownCmdHyperBossPkPower` | HyperBossMgr.ts: equipPower |
| `UpCmdRefreshStrangers` | 1183 `DownCmdRefreshStrangers` | GameFriendsMgr.ts: playersInfo |
| `UpCmdApplyAddFriend` | 1184 `DownCmdApplyAddFriend` | GameFriendsMgr.ts: gainDiamond<br>PlatformMgrBase.ts: —<br>PlatformMgrBase.ts: — |
| `UpCmdHandleApplyAddFriends` | 1185 `DownCmdHandleApplyAddFriends` | GameFriendsMgr.ts: playersInfo, beenFriendUids, friendFulledUids |
| `UpCmdGiveOrGainFriendEnergy` | 1186 `DownCmdGiveOrGainFriendEnergy` | GameFriendsMgr.ts: friendsState, recvEnergyNum |
| `UpCmdSetFocusFriend` | 1187 `DownCmdSetFocusFriend` | GameFriendsMgr.ts: friendUid, isFocus |
| `UpCmdGiveAndGainAllFriendsEnergy` | 1188 `DownCmdGiveAndGainAllFriendsEnergy` | GameFriendsMgr.ts: friendsState, recvEnergyNum |
| `UpCmdDeleteFriends` | 1189 `DownCmdDeleteFriends` | GameFriendsMgr.ts: uids |
| `UpCmdUpdateBlackList` | 1190 `DownCmdUpdateBlackList` | GameFriendsMgr.ts: — |
| `UpCmdRelationshipInfo` | 1192 `DownCmdRelationshipInfo` | GameFriendsMgr.ts: type, playersInfo |
| `UpCmdExpeditionEquipData` | 1193 `DownCmdExpeditionEquipData` | ExpeditionMgr.ts: equipCrystalData |
| `UpCmdExpeditionRefreshSelectCrystal` | 1194 `DownCmdExpeditionRefreshSelectCrystal` | ExpeditionMgr.ts: curRefreshTimes, crystalSelect |
| `UpCmdCustomSetInfo` | 1195 `DownCmdCustomSetInfo` | GameFriendsMgr.ts: — |
| `UpCmdProtosparTakeOffAll` | 1196 `DownCmdProtosparTakeOffAll` | ProtosparMgr.ts: — |
| `UpCmdAdvantageEquipInfo` | 1198 `DownCmdAdvantageEquipInfo` | NetHandleCloverImpl.ts: —<br>PopupEndlessCupJoin.ts: —<br>PopupWorldChickenJoin.ts: —<br>SceneMain.ts: —<br>UIEndlessBuyReady.ts: —<br>UIEndlessFriendRank.ts: — |
| `UpCmdQueryOrder` | 1201 `DownCmdQueryOrder` | PayMgr.ts: orders |
| `UpCmdFriendRank` | 1202 `DownCmdFriendRanks` | GameFriendsMgr.ts: rankType, ranksBaseInfo |
| `UpCmdSpecialTreasureInfo` | 1203 `DownCmdSpecialTreasureInfo` | NetHandleCloverImpl.ts: specialTreasures |
| `UpCmdTreasureShopInfo` | 1204 `DownCmdTreasureShopInfo` | NetHandleCloverImpl.ts: —<br>TreasureTicketCenterMgr.ts: — |
| `UpCmdTreasureShopGainReward` | 1205 `DownCmdTreasureShopGainReward` | TreasureTicketCenterMgr.ts: info<br>TreasureTicketCenterMgr.ts: — |
| `UpCmdTreasureShopBuyGift` | 1206 `DownCmdTreasureShopBuyGift` | TreasureTicketCenterMgr.ts: info, id, orderId, responseCmdId<br>TreasureTicketCenterMgr.ts: — |
| `UpCmdProtosparReconfiguration` | 1207 `DownCmdProtosparReconfiguration` | ProtosparMgr.ts: — |
| `UpCmdMaintainInfo` | 1208 `DownCmdMaintainInfo` | MaintainMgr.ts: —<br>PopupMaintainPreNotice.ts: — |
| `UpCmdExpeditionResetCrystal` | 1209 `DownCmdExpeditionResetCrystal` | ExpeditionMgr.ts: resetTimes, resetCrystalTimes, resetCrystalSelect |
| `UpCmdExpeditionGetResetCrystal` | 1210 `DownCmdExpeditionGetResetCrystal` | ExpeditionMgr.ts: resetCrystalTimes, resetCrystalSelect |
| `UpCmdFestivalGatherCardInfo` | 1211 `DownCmdFestivalGatherCardInfo` | NetHandleCloverImpl.ts: activities |
| `UpCmdFestivalGatherCardGainRewardOfGoldenCardSuite` | 1214 `DownCmdFestivalGatherCardGainRewardOfGoldenCardSuite` | GatherCardMgr.ts: — |
| `UpCmdFestivalSignBonusInfo` | 1219 `DownCmdFestivalSignBonusInfo` | FestivalSignMgr.ts: info |
| `UpCmdGainFestivalSignBonus` | 1220 `DownCmdGainFestivalSignBonus` | FestivalSignMgr.ts: info, activityCenterId |
| `UpCmdFestivalLuckyInfo` | 1221 `DownCmdFestivalLuckyInfo` | FestivalLuckyMgr.ts: info |
| `UpCmdCongratsFestivalReward` | 1222 `DownCmdCongratsFestivalReward` | FestivalLuckyMgr.ts: info |
| `UpCmdGainFestivalLuckyReward` | 1223 `DownCmdGainFestivalLuckyReward` | FestivalLuckyMgr.ts: info, privilegeCards |
| `UpCmdSpringDiscountInfo` | 1224 `DownCmdSpringDiscountInfo` | NetHandleCloverImpl.ts: buyCountData<br>SpringDiscountMgr.ts: — |
| `UpCmdSpringDiscountBuyGift` | 1225 `DownCmdSpringDiscountBuyGift` | SpringDiscountMgr.ts: info, id, orderId, responseCmdId<br>SpringDiscountMgr.ts: — |
| `UpCmdSpringDiscountGainReward` | 1226 `DownCmdSpringDiscountGainReward` | SpringDiscountMgr.ts: info<br>SpringDiscountMgr.ts: — |
| `UpCmdFestivalGatherCardChestPromotion` | 1227 `DownCmdFestivalGatherCardChestPromotion` | GatherCardMgr.ts: chestId, quality, chestRemains |
| `UpCmdFestivalGatherCardChestReward` | 1228 `DownCmdFestivalGatherCardChestReward` | GatherCardMgr.ts: — |
| `UpCmdExpeditionEndlessInfo` | 1230 `DownCmdExpeditionEndlessInfo` | ExpeditionMgr.ts: — |
| `UpCmdExpeditionEndlessGainWaveReward` | 1231 `DownCmdExpeditionEndlessGainWaveReward` | ExpeditionMgr.ts: — |
| `UpCmdPlayerSnapshotInfo` | 1232 `DownCmdPlayerSnapshotInfo` | GameFriendsMgr.ts: — |
| `UpCmdExpeditionEndlessGainExp` | 1233 `DownCmdExpeditionEndlessGainExp` | NetHandleCloverImpl.ts: —<br>NetMgr.ts: — |
| `UpCmdExpeditionEndlessSelectCrystal` | 1234 `DownCmdExpeditionEndlessSelectCrystal` | NetHandleCloverImpl.ts: —<br>PopupSelectRogue.ts: —<br>UIBattle.ts: — |
| `UpCmdExpeditionEndlessRefreshCrystal` | 1235 `DownCmdExpeditionEndlessRefreshCrystal` | NetHandleCloverImpl.ts: —<br>PopupSelectRogue.ts: — |
| `UpCmdHyperBossPkBuyTrialEquip` | 1236 `DownCmdHyperBossPkBuyTrialEquip` | HyperBossMgr.ts: — |
| `UpCmdCustomActivateInfo` | 1237 `DownCmdCustomActivateInfo` | PlayerCustomMgr.ts: — |
| `UpCmdCustomGetInfo` | 1238 `DownCmdCustomGetInfo` | PlayerCustomMgr.ts: avatars, avatarFrames |
| `UpCmdPilotPotentialInfo` | 1239 `DownCmdPilotPotentialInfo` | PilotMgr.ts: datas, length, type, id, star, num, upCost |
| `UpCmdGameClubInfo` | 1244 `DownCmdGameClubInfo` | ActionAwardMgr.ts: info<br>NetHandleCloverImpl.ts: info |
| `UpCmdGameClubGain` | 1245 `DownCmdGameClubGain` | ActionAwardMgr.ts: info |
| `UpCmdPilotTreasureInfo` | 1246 `DownCmdPilotTreasureInfo` | NetHandleCloverImpl.ts: —<br>PilotTreasureMgr.ts: —<br>PilotTreasureMgr.ts: — |
| `UpCmdPilotTreasureSetBigReward` | 1247 `DownCmdPilotTreasureSetBigReward` | PilotTreasureMgr.ts: rewardIdx, responseCmdId |
| `UpCmdPilotTreasureRollReward` | 1248 `DownCmdPilotTreasureRollReward` | PilotTreasureMgr.ts: prayRewards, turnNum, prayCount, ticketNum |
| `UpCmdPilotTreasureClaimTaskReward` | 1249 `DownCmdPilotTreasureClaimTaskReward` | PilotTreasureMgr.ts: — |
| `UpCmdEquipPresetInfo` | 1252 `DownCmdEquipPresetInfo` | EquipPresetMgr.ts: equipPresets |
| `UpCmdBattleOptionPrizeInfo` | 1258 `DownCmdBattleOptionPrizeInfo` | NetHandleCloverImpl.ts: infos |
| `UpCmdSetBattleOptionPrize` | 1259 `DownCmdSetBattleOptionPrize` | BattleOptionPrizeMgr.ts: — |
| `UpCmdSetBattlePrizeUp` | 1260 `DownCmdSetBattlePrizeUp` | BattleOptionPrizeMgr.ts: — |
| `UpCmdXsdkConfig` | 1261 `DownCmdXsdkConfig` | UILogin.ts: url, id, key |
| `UpCmdCurseBattleInfo` | 1262 `DownCmdCurseBattleInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdCurseBattleGainReward` | 1263 `DownCmdCurseBattleGainReward` | CurseBattleMgr.ts: rewardedPhases |
| `UpCmdCurseBattleJoinMatch` | 1264 `DownCmdCurseBattleJoinMatch` | CurseBattleMatchLoadingAdapter.ts: —<br>StageUIMgr.ts: — |
| `UpCmdCurseBattleQueryMatch` | 1265 `DownCmdCurseBattleQueryMatch` | CurseBattleMatchLoadingAdapter.ts: — |
| `UpCmdCurseBattleCancelMatch` | 1266 `DownCmdCurseBattleCancelMatch` | CurseBattleMatchLoadingAdapter.ts: — |
| `UpCmdCurseBattleSyncBattle` | 1267 `DownCmdCurseBattleSyncBattle` | CurseBattleMgr.ts: —<br>NetHandleCloverImpl.ts: —<br>NetMgr.ts: —<br>UIBattle.ts: buffID |
| `UpCmdCurseBattleGainExp` | 1268 `DownCmdCurseBattleGainExp` | NetHandleCloverImpl.ts: —<br>NetMgr.ts: —<br>NetMgr.ts: — |
| `UpCmdCurseBattleSelectRogue` | 1269 `DownCmdCurseBattleSelectRogue` | NetHandleCloverImpl.ts: —<br>PopupSelectRogue.ts: —<br>UIBattle.ts: — |
| `UpCmdCurseBattleReborn` | 1270 `DownCmdCurseBattleReborn` | NetHandleCloverImpl.ts: —<br>NetMgr.ts: —<br>PopupReborn.ts: — |
| `UpCmdCurseBattleRefreshRogue` | 1271 `DownCmdCurseBattleRefreshRogue` | NetHandleCloverImpl.ts: rogueData, addExp |
| `UpCmdCurseBattleRankInfo` | 1272 `DownCmdCurseBattleRankInfo` | CurseBattleMgr.ts: — |
| `UpCmdSEquipShopInfo` | 1273 `DownCmdSEquipShopInfo` | SEquipShopMgr.ts: coin, manualOpened, shopItems |
| `UpCmdSEquipShopBuy` | 1274 `DownCmdSEquipShopBuy` | SEquipShopMgr.ts: coin, id, buyCount |
| `UpCmdCurseBattleRoomInfo` | 1283 `DownCmdCurseBattleRoomInfo` | CurseBattleRoomMgr.ts: roomInfo, fSyncData, rivalMaxHp, baseInfo, param |
| `UpCmdCurseBattleCreateRoom` | 1284 `DownCmdCurseBattleCreateRoom` | CurseBattleRoomMgr.ts: — |
| `UpCmdCurseBattleJoinRoom` | 1285 `DownCmdCurseBattleJoinRoom` | CurseBattleRoomMgr.ts: — |
| `UpCmdCurseBattleExitRoom` | 1286 `DownCmdCurseBattleExitRoom` | CurseBattleRoomMgr.ts: — |
| `UpCmdCurseBattleKickoutPlayer` | 1287 `DownCmdCurseBattleKickoutPlayer` | CurseBattleRoomMgr.ts: — |
| `UpCmdCurseBattlePlayerReady` | 1288 `DownCmdCurseBattlePlayerReady` | CurseBattleRoomMgr.ts: — |
| `UpCmdCurseBattleStartRoomBattle` | 1289 `DownCmdCurseBattleStartRoomBattle` | CurseBattleRoomMgr.ts: — |
| `UpCmdGalaxyBattleInfo` | 1290 `DownCmdGalaxyBattleInfo` | NetHandleCloverImpl.ts: data |
| `UpCmdGalaxyBattleJoin` | 1291 `DownCmdGalaxyBattleJoin` | GalaxyBattleMgr.ts: data |
| `UpCmdGalaxyBattleGainReward` | 1292 `DownCmdGalaxyBattleGainReward` | GalaxyBattleMgr.ts: type, meritIdList |
| `UpCmdGetEquipPresetPower` | 1296 `DownCmdGetEquipPresetPower` | CurseBattleMgr.ts: —<br>EquipPresetMgr.ts: power |
| `UpCmdGalaxyBattleAssistFighting` | 1297 `DownCmdGalaxyBattleAssistFighting` | GalaxyBattleMgr.ts: battle |
| `UpCmdGalaxyBattleInvite` | 1298 `DownCmdGalaxyBattleInvite` | GalaxyBattleMgr.ts: errorCode, inviter, inviterJoined |
| `UpCmdGalaxyBattleMessage` | 1299 `DownCmdGalaxyBattleMessage` | GalaxyBattleMgr.ts: msgList<br>PopupGalaxyBattleMessage.ts: — |
| `UpCmdMultiRequest` | 1300 `DownCmdMultiRequest` | NetHandleCloverImpl.ts: — |
| `UpCmdAppLogin` | 1301 `DownCmdAppLogin` | UILogin.ts: openId, loginId |
| `UpCmdAccountDeletion` | 1302 `DownCmdAccountDeletion` | UILogin.ts: — |
| `UpCmdSkinCenterInfo` | 1303 `DownCmdSkinCenterInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdExchangeShopInfo` | 1306 `DownCmdExchangeShopInfo` | ExchangeShopMgr.ts: — |
| `UpCmdGainEventPromotionReward` | 1308 `DownCmdGainEventPromotionReward` | EventPromotionMgr.ts: — |
| `UpCmdStarsGateInfo` | 1309 `DownCmdStarsGateInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdStarsGateBuildInfo` | 1310 `DownCmdStarsGateBuildInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdStarsGateGainReward` | 1311 `DownCmdStarsGateGainReward` | StarsGateMgr.ts: dayChargeValue, totalChargeValue |
| `UpCmdBuyStarsGate` | 1312 `DownCmdBuyStarsGate` | StarsGateMgr.ts: dayChargeValue, totalChargeValue, taskDataMap, chargeRewardDataMap |
| `UpCmdStarsGateSetOptionReward` | 1313 `DownCmdStarsGateSetOptionReward` | StarsGateMgr.ts: — |
| `UpCmdStarsGateUpChest` | 1314 `DownCmdStarsGateUpChest` | StarsGateMgr.ts: chestId, quality, chestRemains |
| `UpCmdPlayerBattleInfo` | 1316 `DownCmdPlayerBattleInfo` | GameFriendsMgr.ts: — |
| `UpCmdDyMiniLogin` | 1317 `DownCmdDyMiniLogin` | UILogin.ts: — |
| `UpCmdDailyWelfareInfo` | 1318 `DownCmdDailyWelfareInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdStarsGateGainChest` | 1320 `DownCmdStarsGateGainChest` | StarsGateMgr.ts: dayChargeValue, totalChargeValue |
| `UpCmdGuildInfo` | 1323 `DownCmdGuildInfo` | GuildMgr.ts: info |
| `UpCmdGuildDetail` | 1324 `DownCmdGuildDetail` | GuildMgr.ts: info |
| `UpCmdGuildShopBuy` | 1338 `DownCmdGuildShopBuy` | GuildMgr.ts: coin, id, buyCount |
| `UpCmdGuildContribute` | 1339 `DownCmdGuildContribute` | GuildMgr.ts: state, count, level, exp, coin, weeklyContribute, totalContribute |
| `UpCmdGuildRecommendGuilds` | 1343 `DownCmdGuildRecommendGuilds` | GuildMgr.ts: guildInfos |
| `UpCmdChatSend` | 1344 `DownCmdChatSend` | ChatMgr.ts: chatInfo |
| `UpCmdChatInfo` | 1345 `DownCmdChatInfo` | ChatMgr.ts: chatInfo |
| `UpCmdGuildLog` | 1346 `DownCmdGuildLog` | GuildMgr.ts: logs |
| `UpCmdOrderCompensation` | 1349 `DownCmdOrderCompensation` | PayMgr.ts: status |
| `UpCmdGalaxyBattleSweep` | 1350 `DownCmdGalaxyBattleSweep` | GalaxyBattleMgr.ts: galaxyBattle |
| `UpCmdGalaxyBattleInstruction` | 1351 `DownCmdGalaxyBattleInstruction` | GalaxyBattleMgr.ts: commanderData, insSummaryData, starFactionData |
| `UpCmdGalaxyBattleTeamInfo` | 1352 `DownCmdGalaxyBattleTeamInfo` | GalaxyBattleMgr.ts: teamDataVO, fightTimes, reason |
| `UpCmdGalaxyBattleTeamCreate` | 1353 `DownCmdGalaxyBattleTeamCreate` | GalaxyBattleMgr.ts: — |
| `UpCmdGalaxyBattleTeamJoin` | 1354 `DownCmdGalaxyBattleTeamJoin` | GalaxyBattleMgr.ts: teamDataVO |
| `UpCmdGalaxyBattleTeamLeave` | 1355 `DownCmdGalaxyBattleTeamLeave` | GalaxyBattleMgr.ts: — |
| `UpCmdGalaxyBattleTeamFire` | 1356 `DownCmdGalaxyBattleTeamFire` | GalaxyBattleMgr.ts: teamDataVO |
| `UpCmdGalaxyBattleTeamDisband` | 1357 `DownCmdGalaxyBattleTeamDisband` | GalaxyBattleMgr.ts: hasOwnProperty, teamDisbandDt |
| `UpCmdGalaxyBattleTeamMsg` | 1358 `DownCmdGalaxyBattleTeamMsg` | GalaxyBattleMgr.ts: teamMsgList |
| `UpCmdCheckTeamInfo` | 1362 `DownCmdCheckTeamInfo` | GalaxyBattleMgr.ts: teamDataVO |
| `UpCmdGalaxyBattleFightSync` | 1363 `DownCmdGalaxyBattleFightSync` | GalaxyBattleMgr.ts: responseCmdId, responseState, meritDatas, config, isCommander, instructionSate, cdEndTime |
| `UpCmdChatHeartbeat` | 1364 `DownCmdChatHeartbeat` | ChatMgr.ts: chatHeartDatas, chatInfo, banChatExpire |
| `UpCmdStageSynchroInfo` | 1365 `DownCmdStageSynchroInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdRelationShipSettingFilterFriendApply` | 1368 `DownCmdRelationShipSettingFilterFriendApply` | GameFriendsMgr.ts: — |
| `UpCmdGuildBossRankInfo` | 1369 `DownCmdGuildBossRankInfo` | GuildBossMgr.ts: — |
| `UpCmdGainGuildBossReward` | 1370 `DownCmdGainGuildBossReward` | GuildBossMgr.ts: gainRewardIds |
| `UpCmdGuildBossSweep` | 1371 `DownCmdGuildBossSweep` | GuildBossMgr.ts: — |
| `UpCmdLateLogin` | 1372 `DownCmdLateLogin` | UILogin.ts: secret |
| `UpCmdSoloTowerInfo` | 1373 `DownCmdSoloTowerInfo` | SoloTowerMgr.ts: maxStageLevel, drawnStageLevel |
| `UpCmdUltimateWeaponInfo` | 1375 `DownCmdUltimateWeaponInfo` | UltimateWeaponMgr.ts: positions, ultimateWeapons |
| `UpCmdUltimateWeaponUnlock` | 1376 `DownCmdUltimateWeaponUnlock` | UltimateWeaponMgr.ts: ultimateWeapon, positions |
| `UpCmdUltimateWeaponUpgrade` | 1377 `DownCmdUltimateWeaponUpgrade` | UltimateWeaponMgr.ts: ultimateWeapon |
| `UpCmdUltimateWeaponAdvance` | 1378 `DownCmdUltimateWeaponAdvance` | UltimateWeaponMgr.ts: ultimateWeapon |
| `UpCmdUltimateWeaponSetState` | 1379 `DownCmdUltimateWeaponSetState` | UltimateWeaponMgr.ts: ultimateWeapons |
| `UpCmdTriathlonInfo` | 1380 `DownCmdTriathlonInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdTriathlonJoin` | 1381 `DownCmdTriathlonJoin` | TriathlonMgr.ts: — |
| `UpCmdTriathlonExpeditionEndlessGainExp` | 1384 `DownCmdTriathlonExpeditionEndlessGainExp` | NetHandleCloverImpl.ts: —<br>NetMgr.ts: — |
| `UpCmdTriathlonExpeditionEndlessSelectCrystal` | 1385 `DownCmdTriathlonExpeditionEndlessSelectCrystal` | NetHandleCloverImpl.ts: crystalSelect, selectTimes, curRefreshTimes, lv<br>PopupSelectRogue.ts: — |
| `UpCmdTriathlonExpeditionEndlessRefreshCrystal` | 1386 `DownCmdTriathlonExpeditionEndlessRefreshCrystal` | NetHandleCloverImpl.ts: —<br>PopupSelectRogue.ts: — |
| `UpCmdGuildBossInfo` | 1388 `DownCmdGuildBossInfo` | GuildBossMgr.ts: bossInfo, bossPlayerInfo |
| `UpCmdSocialGiftBuy` | 1389 `DownCmdSocialGiftBuy` | SocialGiftMgr.ts: — |
| `UpCmdEndlessTierInfo` | 1393 `DownCmdEndlessTierInfo` | NetHandleCloverImpl.ts: coin, diamond, coupon, equipFragment, type, sd_id, quality, level, num, length, playerReturnPrivilege, id |
| `UpCmdEndlessTierJoin` | 1394 `DownCmdEndlessTierJoin` | EndlessTierMgr.ts: — |
| `UpCmdEndlessTierGainReward` | 1395 `DownCmdEndlessTierGainReward` | EndlessTierMgr.ts: rewardTierIds, maxStarNum |
| `UpCmdSlotMachineSetUp` | 1396 `DownCmdSlotMachineSetUp` | SlotMachineTreasureMgr.ts: — |
| `UpCmdSlotMachineInfo` | 1397 `DownCmdSlotMachineInfo` | SlotMachineTreasureMgr.ts: activityInfos |
| `UpCmdSlotMachineReward` | 1398 `DownCmdSlotMachineReward` | SlotMachineTreasureMgr.ts: activityInfo, rewardList |
| `UpCmdSlotMachineGetTicket` | 1399 `DownCmdSlotMachineGetTicket` | SlotMachineTreasureMgr.ts: activityId, remainingItemCount, drawnList, ticketNum |
| `UpCmdSkinExtraPartInfo` | 1400 `DownCmdSkinExtraPartInfo` | SkinMgr.ts: — |
| `UpCmdSkinExtraPartShow` | 1401 `DownCmdSkinExtraPartShow` | SkinMgr.ts: dataList |
| `UpCmdMultiTowerInfo` | 1402 `DownCmdMultiTowerInfo` | MultiTowerMgr.ts: — |
| `UpCmdSoloTowerSweep` | 1403 `DownCmdSoloTowerSweep` | SoloTowerMgr.ts: — |
| `UpCmdMultiTowerFestivalInfo` | 1405 `DownCmdMultiTowerFestivalInfo` | NetHandleCloverImpl.ts: — |
| `UpCmdMultiTowerRoomCreate` | 1406 `DownCmdMultiTowerRoomCreate` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerRoomJoin` | 1407 `DownCmdMultiTowerRoomJoin` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerRoomModifySetting` | 1409 `DownCmdMultiTowerRoomModifySetting` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerRoomKickOut` | 1410 `DownCmdMultiTowerRoomKickOut` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerRoomMemberChangeReady` | 1411 `DownCmdMultiTowerRoomMemberChangeReady` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerRoomStartBattle` | 1412 `DownCmdMultiTowerRoomStartBattle` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerRoomQuit` | 1413 `DownCmdMultiTowerRoomQuit` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerRoomInfo` | 1414 `DownCmdMultiTowerRoomInfo` | TowerRoomMgr.ts: — |
| `UpCmdUltimateWeaponModuleInfo` | 1416 `DownCmdUltimateWeaponModuleInfo` | UltimateWeaponModuleMgr.ts: modulePackCapability, ultimateWeaponModules |
| `UpCmdUltimateWeaponModuleSetState` | 1417 `DownCmdUltimateWeaponModuleSetState` | UltimateWeaponModuleMgr.ts: ultimateWeaponModules |
| `UpCmdUltimateWeaponModuleLock` | 1418 `DownCmdUltimateWeaponModuleLock` | UltimateWeaponModuleMgr.ts: moduleId, locked |
| `UpCmdUltimateWeaponModuleResetAttr` | 1420 `DownCmdUltimateWeaponModuleResetAttr` | UltimateWeaponModuleMgr.ts: module |
| `UpCmdUltimateWeaponModuleRandomAttr` | 1421 `DownCmdUltimateWeaponModuleRandomAttr` | UltimateWeaponModuleMgr.ts: module |
| `UpCmdConditionAvatarFrameGainReward` | 1422 `DownCmdConditionAvatarFrameGainReward` | PlayerCustomMgr.ts: — |
| `UpCmdMultiTowerCancelLoading` | 1423 `DownCmdMultiTowerCancelLoading` | TowerRoomMgr.ts: — |
| `UpCmdMultiTowerGameId` | 1424 `DownCmdMultiTowerGameId` | PopupRoomLoading.ts: — |
| `UpCmdMultiTowerRoomRecommendList` | 1425 `DownCmdMultiTowerRoomRecommendList` | TowerRoomMgr.ts: roomInfos |
| `UpCmdMultiTowerRoomQuickJoin` | 1426 `DownCmdMultiTowerRoomQuickJoin` | TowerRoomMgr.ts: roomInfo, state |
| `UpCmdChromaSkinUse` | 1429 `DownCmdChromaSkinUse` | SkinMgr.ts: — |
| `UpCmdMultiTowerRoomModifyEquipPreset` | 1430 `DownCmdMultiTowerRoomModifyEquipPreset` | TowerRoomMgr.ts: roomInfo |
| `UpCmdChromaSkinActivate` | 1431 `DownCmdChromaSkinActivate` | SkinMgr.ts: equipSkin |
| `UpCmdHomepageBackgroundInfo` | 1432 `DownCmdHomepageBackgroundInfo` | NetHandleCloverImpl.ts: backgrounds, currentCfgId, currentMusicCfgId |
| `UpCmdBossSweep` | 1436 `DownCmdBossSweep` | StageUIMgr.ts: — |
| `UpCmdPeriodSweep` | 1437 `DownCmdPeriodSweep` | StageUIMgr.ts: — |
| `UpCmdMultiTowerOpenChest` | 1438 `DownCmdMultiTowerOpenChest` | MultiTowerMgr.ts: newDropLevel, newDropLevelExp |
| `UpCmdMultiTowerBuyChestKeys` | 1439 `DownCmdMultiTowerBuyChestKeys` | MultiTowerMgr.ts: boughtCount |
| `UpCmdFoolsSpecInfo` | 1442 `DownCmdFoolsSpecInfo` | FoolsSpecMgr.ts: — |
| `UpCmdFoolsSpecReport` | 1443 `DownCmdFoolsSpecReport` | FoolsSpecMgr.ts: taskId |
| `UpCmdFoolsSpecGainReward` | 1444 `DownCmdFoolsSpecGainReward` | FoolsSpecMgr.ts: activityId, canClaimGrandReward, activityResource, startTime, endTime, revealTime, unlockId, event, handler, length, taskId, serverProgress |
| `UpCmdDouyinUrlLink` | 1445 `DownCmdDouyinUrlLink` | NetHandleCloverImpl.ts: urlLink |
| `UpCmdStarDomainInfo` | 1446 `DownCmdStarDomainInfo` | StarDomainMgr.ts: rewardedEasterEggs, curEventId<br>StarDomainMgr.ts: — |
| `UpCmdStarDomainDice` | 1447 `DownCmdStarDomainDice` | StarDomainMgr.ts: diceNum, diceRange, activeBuffs<br>StarDomainMgr.ts: — |
| `UpCmdStarDomainFinishCurNode` | 1448 `DownCmdStarDomainFinishCurNode` | StarDomainMgr.ts: —<br>StarDomainMgr.ts: — |
| `UpCmdStarDomainChooseOption` | 1449 `DownCmdStarDomainChooseOption` | StarDomainMgr.ts: chooseId, curOptionRewardId, diceCostFuel, blankNodeTokenNum, activeBuffs, battleComplete<br>StarDomainMgr.ts: — |
| `UpCmdThreeBodyTokenShopInfo` | 1450 `DownCmdThreeBodyTokenShopInfo` | ThreeBodyTokenShopMgr.ts: activityId, coin, items |
| `UpCmdThreeBodyTokenShopExchange` | 1451 `DownCmdThreeBodyTokenShopExchange` | ThreeBodyTokenShopMgr.ts: itemId, boughtCount, coin |
| `UpCmdFuelFundInfo` | 1452 `DownCmdFuelFundInfo` | FuelFundMgr.ts: — |
| `UpCmdFuelFundBuy` | 1453 `DownCmdFuelFundBuy` | FuelFundMgr.ts: activityId, storeId, ordinaryBuy, advancedBuy, orderId |
| `UpCmdFuelFundGain` | 1454 `DownCmdFuelFundGain` | FuelFundMgr.ts: — |
| `UpCmdFuelFundBuyLevel` | 1455 `DownCmdFuelFundBuyLevel` | FuelFundMgr.ts: cost, level, activityCenterId |
| `UpCmdEnterStarDomain` | 1456 `DownCmdEnterStarDomain` | StarDomainMgr.ts: starDomainId, nodePos<br>StarDomainMgr.ts: — |
| `UpCmdPlayerReturnInfo` | 1457 `DownCmdPlayerReturnInfo` | PlayerReturnMgr.ts: — |
| `UpCmdPlayerReturnClaimWelcome` | 1458 `DownCmdPlayerReturnClaimWelcome` | PlayerReturnMgr.ts: — |
| `UpCmdPlayerReturnClaimSupply` | 1459 `DownCmdPlayerReturnClaimSupply` | PlayerReturnMgr.ts: — |
| `UpCmdPlayerReturnMissionSelect` | 1460 `DownCmdPlayerReturnMissionSelect` | PlayerReturnMgr.ts: type, optionRewards |
| `UpCmdPlayerReturnMissionClaim` | 1461 `DownCmdPlayerReturnMissionClaim` | PlayerReturnMgr.ts: missions |
| `UpCmdStarDomainGainEasterEggReward` | 1462 `DownCmdStarDomainGainEasterEggReward` | StarDomainMgr.ts: easterEggId<br>StarDomainMgr.ts: — |
| `UpCmdProcurementStationInfo` | 1463 `DownCmdProcurementStationInfo` | ProcurementStationMgr.ts: — |
| `UpCmdProcurementStationBuy` | 1465 `DownCmdProcurementStationBuy` | ProcurementStationMgr.ts: id, orderId |
| `UpCmdProcurementStationClaimFree` | 1466 `DownCmdProcurementStationClaimFree` | ProcurementStationMgr.ts: activityId, storeId, activityType |
| `UpCmdStarDomainJournalInfo` | 1467 `DownCmdStarDomainJournalInfo` | StarDomainMgr.ts: —<br>StarDomainMgr.ts: — |
| `UpCmdStarDomainMoveToNextNode` | 1468 `DownCmdStarDomainMoveToNextNode` | StarDomainMgr.ts: —<br>StarDomainMgr.ts: — |
| `UpCmdStarDomainGainAvatarFrame` | 1469 `DownCmdStarDomainGainAvatarFrame` | StarDomainMgr.ts: —<br>StarDomainMgr.ts: — |
| `UpCmdCatchUpFundInfo` | 1470 `DownCmdCatchUpFundInfo` | CatchUpFundMgr.ts: funds |
| `UpCmdCatchUpFundGain` | 1471 `DownCmdCatchUpFundGain` | CatchUpFundMgr.ts: — |
| `UpCmdCatchUpFundGainTask` | 1472 `DownCmdCatchUpFundGainTask` | CatchUpFundMgr.ts: tasks, progress, status, targetDetail |
| `UpCmdBuyCatchUpFund` | 1473 `DownCmdBuyCatchUpFund` | CatchUpFundMgr.ts: — |
| `UpCmdUWModuleResearchInfo` | 1474 `DownCmdUWModuleResearchInfo` | UltimateWeaponModuleMgr.ts: — |
| `UpCmdUWModuleResearchProduce` | 1475 `DownCmdUWModuleResearchProduce` | UltimateWeaponModuleMgr.ts: qualityNames, typeNames, callbacks, weaponData, hideLockToggle, sysUnlock |
| `UpCmdThreeBodyStarRaceInfo` | 1476 `DownCmdThreeBodyStarRaceInfo` | StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdThreeBodyStarRaceStart` | 1477 `DownCmdThreeBodyStarRaceStart` | StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdThreeBodyStarRaceSprint` | 1478 `DownCmdThreeBodyStarRaceSprint` | StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdThreeBodyStarRaceEnd` | 1479 `DownCmdThreeBodyStarRaceEnd` | StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdThreeBodyStarRaceMultiSet` | 1480 `DownCmdThreeBodyStarRaceMultiSet` | StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdThreeBodyStarRaceGambling` | 1481 `DownCmdThreeBodyStarRaceGambling` | StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdThreeBodyStarRaceGain` | 1482 `DownCmdThreeBodyStarRaceGain` | StarRaceMgr.ts: —<br>StarRaceMgr.ts: — |
| `UpCmdDyMgAppLogin` | 1483 `DownCmdDyMgAppLogin` | UILogin.ts: openId, dyOpenId |
| `UpCmdUltimateWeaponSelectPlan` | 1485 `DownCmdUltimateWeaponSelectPlan` | UltimateWeaponMgr.ts: — |
| `UpCmdCoopCardBattleInfo` | 1486 `DownCmdCoopCardBattleInfo` | CoopCardBattleMgr.ts: —<br>CoopCardBattleMgr.ts: — |
| `UpCmdCoopCardBattleMuster` | 1487 `DownCmdCoopCardBattleMuster` | CoopCardBattleMgr.ts: —<br>CoopCardBattleMgr.ts: — |
| `UpCmdCoopCardBattleReplace` | 1488 `DownCmdCoopCardBattleReplace` | CoopCardBattleMgr.ts: —<br>CoopCardBattleMgr.ts: — |
| `UpCmdCoopCardBattleFight` | 1489 `DownCmdCoopCardBattleFight` | CoopCardBattleMgr.ts: —<br>CoopCardBattleMgr.ts: — |
| `UpCmdCoopCardBattleMultiSet` | 1490 `DownCmdCoopCardBattleMultiSet` | CoopCardBattleMgr.ts: —<br>CoopCardBattleMgr.ts: — |
| `UpCmdZfbMiniLogin` | 1491 `DownCmdZfbMiniLogin` | UILogin.ts: openId, zfbOpenId |
| `UpCmdMultiTowerClaimLuckySat` | 1492 `DownCmdMultiTowerClaimLuckySat` | MultiTowerMgr.ts: — |
| `UpCmdMultiTowerGemBuyChestKeys` | 1493 `DownCmdMultiTowerGemBuyChestKeys` | MultiTowerMgr.ts: boughtCount |
| `UpCmdMultiTowerChallengeResult` | 1494 `DownCmdMultiTowerChallengeResult` | MultiTowerMgr.ts: — |
| `UpCmdUpInfo` | 1495 `DownCmdUpInfo` | UpInfoMgr.ts: upDatas |
| `UpCmdSkinShopInfo` | 1497 `DownCmdSkinShopInfo` | SkinShopMgr.ts: coupon, equipFragment, personalFragment |
| `UpCmdSkinShopBuy` | 1498 `DownCmdSkinShopBuy` | SkinShopMgr.ts: — |
| `UpCmdRechargeCurrency` | 1499 `DownCmdRechargeCurrency` | StoreMgr.ts: — |
| `UpCmdSkinShopConsumeRecord` | 1500 `DownCmdSkinShopConsumeRecord` | SkinShopMgr.ts: records, players, type, id, star |
| `UpCmdRefreshShopInfo` | 1501 `DownCmdRefreshShopInfo` | RefreshShopMgr.ts: shopType |
| `UpCmdRefreshShopRefresh` | 1502 `DownCmdRefreshShopRefresh` | RefreshShopMgr.ts: — |
| `UpCmdRefreshShopOpenBox` | 1503 `DownCmdRefreshShopOpenBox` | RefreshShopMgr.ts: dropLevel, dropExp |
| `UpCmdSlotMachineSetPool` | 1506 `DownCmdSlotMachineSetPool` | SlotMachineTreasureMgr.ts: selectIds, upIds |
| `UpCmdSkinShopGiftSend` | 1509 `DownCmdSkinShopGiftSend` | SkinShopMgr.ts: mailId |
| `UpCmdEnergyGiftInfo` | 1511 `DownCmdEnergyGiftInfo` | NetHandleCloverImpl.ts: activityData |
| `UpCmdEnergyGiftGainReward` | 1512 `DownCmdEnergyGiftGainReward` | EnergyGiftMgr.ts: nodes, conditionValue |
| `UpCmdBuyEnergyGiftReward` | 1513 `DownCmdBuyEnergyGiftReward` | EnergyGiftMgr.ts: id, orderId, nodes |
| `UpCmdMultiTowerFundInfo` | 1514 `DownCmdMultiTowerFundInfo` | MultiTowerFundMgr.ts: — |
| `UpCmdMultiTowerFundGain` | 1515 `DownCmdMultiTowerFundGain` | MultiTowerFundMgr.ts: freeGainLevels, paidGainLevels |
| `UpCmdMultiTowerFundBuy` | 1516 `DownCmdMultiTowerFundBuy` | MultiTowerFundMgr.ts: id, orderId |
| `UpCmdMultiTowerFundBuyLevel` | 1517 `DownCmdMultiTowerFundBuyLevel` | MultiTowerFundMgr.ts: level, exp |
| `UpCmdGuildBossBattleEndPreview` | 1521 `DownCmdGuildBossBattleEndPreview` | NetMgr.ts: bossCurStage, bossCurHpPercent |
| `UpCmdSoloTowerStageAutoClear` | 1522 `DownCmdSoloTowerStageAutoClear` | SoloTowerMgr.ts: maxStageLevel, drawnStageLevel, responseCmdId |
| `UpCmdMultiTowerBattleLoaded` | 11011 `DownCmdMultiTowerBattleLoaded` | MultiTowerSyncMgr.ts: — |
| `UpCmdMultiTowerBattlePhaseStart` | 11012 `DownCmdMultiTowerBattlePhaseStart` | MultiTowerSyncMgr.ts: — |
| `UpCmdMultiTowerBattleData` | 11013 `DownCmdMultiTowerBattleData` | MultiTowerSyncMgr.ts: — |
| `UpCmdMultiTowerOfficialBattleLoaded` | 11014 `DownCmdMultiTowerOfficialBattleLoaded` | MultiTowerOfficialSyncMgr.ts: — |
| `UpCmdMultiTowerOfficialBattleData` | 11015 `DownCmdMultiTowerOfficialBattleData` | MultiTowerOfficialSyncMgr.ts: — |
| `UpCmdMultiTowerOfficialSkillBallObtain` | 11016 `DownCmdMultiTowerOfficialSkillBallObtain` | MultiTowerOfficialSyncMgr.ts: — |
| `UpCmdMultiTowerOfficialSkillBallUse` | 11017 `DownCmdMultiTowerOfficialSkillBallUse` | MultiTowerOfficialSyncMgr.ts: — |
| `UpCmdMultiTowerOfficialBattleStart` | 11018 `DownCmdMultiTowerOfficialBattleStart` | MultiTowerOfficialSyncMgr.ts: — |

## 错误码（NetErrorCode）

| code | 名称 |
|---|---|
| 0 | `Success` |
| 1 | `SystemError` |
| 2 | `DecryptError` |
| 3 | `ErrorSequence` |
| 4 | `SessionInvalid` |
| 15 | `DataExpired` |
| 17 | `Maintain` |
| 18 | `DataAlreadyHandled` |
| 29 | `ClientVersionTooLow` |
| 63 | `BattleCheat` |
| 65 | `UpCmdParamError` |
| 78 | `DiamondNotEnough` |
| 105 | `EquipComposeNotEnoughResource` |
| 140 | `PvpAlreadyInMatchingState` |
| 243 | `PlayerNotFound` |
| 246 | `ExpeditionExpired` |
| 261 | `ExpeditionGainExpAfterExpired` |
| 268 | `ExpeditionEndlessRankRequestTooFast` |
| 279 | `SelectRogueNotExist` |
| 286 | `CurseBattleActivityExpired` |
| 292 | `CurseBattleRoomNotExist` |
| 301 | `AccountDeleting` |
| 302 | `AccountDeleted` |
| 315 | `CurseBattleAlreadyInProgress` |
| 343 | `GuildNotExists` |
| 374 | `GalaxyBattleCometEnd` |
| 384 | `GuildChatBanned` |
| 396 | `GuildBossExpired` |
| 422 | `TriathlonExpired` |
| 423 | `TriathlonSelectRogueExpired` |
| 436 | `EndlessTierExpired` |
| 445 | `TowerRoomNotExist` |
| 449 | `EndlessTierBattleReadyEndTimeout` |
| 450 | `EndlessTierBattleDurationExceeded` |
| 496 | `SkinShopNotOnSale` |
| 497 | `SkinShopFragmentRefreshed` |
| 498 | `SkinShopAlreadyOwned` |
| 499 | `SkinShopChromaNeedOrigin` |
| 500 | `SkinShopCouponNotEnough` |
| 501 | `SkinShopEquipFragmentNotEnough` |
| 502 | `SkinShopPersonalFragmentNotEnough` |
| 503 | `SkinShopGiftDailyLimit` |
| 504 | `SkinShopGiftPerPlayerLimit` |
| 505 | `SkinShopGiftRelationHours` |
| 506 | `SkinShopGiftNotGiftable` |
| 507 | `SkinShopGiftGiverLocked` |
| 508 | `SkinShopGiftTargetLocked` |
| 509 | `SkinShopGiftTargetOwned` |
| 510 | `SkinShopGiftNoCouponPrice` |
| 519 | `SecondaryPasswordNeedVerify` |
| 520 | `SecondaryPasswordVerifyFail` |
| 521 | `SecondaryPasswordLocked` |
| 522 | `SecondaryPasswordInvalidFormat` |
| 523 | `SecondaryPasswordInvalidLength` |
| 524 | `SecondaryPasswordMismatch` |
| 525 | `SecondaryPasswordSameAsOld` |
| 526 | `SecondaryPasswordInvalidAction` |
| 527 | `SecondaryPasswordNotEnabled` |
| 528 | `SecondaryPasswordForceClosePending` |
| 529 | `SecondaryPasswordForceCloseUi` |
| 530 | `SecondaryPasswordNotPending` |
| 531 | `SecondaryPasswordAlreadyEnabled` |
| 532 | `EndlessIndividualCupCheat` |
| 533 | `SecondaryPasswordDiamondLimit` |
| 1000 | `ParamError` |
| 1001 | `ParamInvalid` |
| 1103 | `OnlineStageStateError` |
| 1117 | `OfflineStageStateError` |
