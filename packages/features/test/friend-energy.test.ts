import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyFriendEnergy, friendEnergyView, GAME_TABLES } from '../src/index.ts';

function indexWithReceive(count: number): Record<string, unknown> {
  const nums = new Array(68).fill(0);
  nums[52] = count;
  return { playerPo: { nums_limit: nums.join(','), energy: 50 } };
}

function panel(type: number, players: Array<Record<string, unknown>>): Record<string, unknown> {
  return { DownCmdRelationshipInfo: { type, playersInfo: players } };
}

test('friendEnergyView: needs the type 1 friend list and counts canReceive/canSend', () => {
  const missing = friendEnergyView(GAME_TABLES, indexWithReceive(0), {});
  assert.equal(missing.loaded, false);
  assert.equal(missing.oneClick.available, false);
  assert.match(missing.oneClick.reason ?? '', /还没有好友列表数据/);

  const applyOnly = friendEnergyView(GAME_TABLES, indexWithReceive(0), panel(2, [{ baseInfo: { uid: 'a' } }]));
  assert.equal(applyOnly.loaded, false, 'type 2 is the apply list, not the friend list');

  const view = friendEnergyView(
    GAME_TABLES,
    indexWithReceive(21),
    panel(1, [
      { baseInfo: { uid: 'f1' }, canRecvEnergy: true, canSendEnergy: false },
      { baseInfo: { uid: 'f2' }, canRecvEnergy: true, canSendEnergy: true },
      { baseInfo: { uid: 'f3' }, canRecvEnergy: false, canSendEnergy: true },
    ]),
  );
  assert.equal(view.loaded, true);
  assert.equal(view.friendCount, 3);
  assert.equal(view.receiveCount, 21);
  assert.equal(view.receiveLimit, 30);
  assert.equal(view.canReceiveCount, 2);
  assert.equal(view.canSendCount, 2);
  assert.equal(view.receiveAvailable, true);
  assert.equal(view.sendAvailable, true);
  assert.equal(view.oneClick.available, true);
  assert.equal(view.oneClick.reason, undefined);
});

test('friendEnergyView: receive limit blocks receiving, but sending still enables one-click', () => {
  const friends = panel(1, [
    { baseInfo: { uid: 'f1' }, canRecvEnergy: true, canSendEnergy: false },
    { baseInfo: { uid: 'f2' }, canRecvEnergy: false, canSendEnergy: true },
  ]);
  const receiveFull = friendEnergyView(GAME_TABLES, indexWithReceive(30), friends);
  assert.equal(receiveFull.receiveAvailable, false);
  assert.equal(receiveFull.sendAvailable, true);
  assert.equal(receiveFull.oneClick.available, true);

  const onlyReceive = friendEnergyView(
    GAME_TABLES,
    indexWithReceive(30),
    panel(1, [{ baseInfo: { uid: 'f1' }, canRecvEnergy: true, canSendEnergy: false }]),
  );
  assert.equal(onlyReceive.oneClick.available, false);
  assert.match(onlyReceive.oneClick.reason ?? '', /今日已领取 30\/30/);

  const none = friendEnergyView(
    GAME_TABLES,
    indexWithReceive(10),
    panel(1, [{ baseInfo: { uid: 'f1' }, canRecvEnergy: false, canSendEnergy: false }]),
  );
  assert.equal(none.oneClick.available, false);
  assert.match(none.oneClick.reason ?? '', /今日没有可领取或可回赠/);

  const empty = friendEnergyView(GAME_TABLES, indexWithReceive(10), panel(1, []));
  assert.equal(empty.oneClick.available, false);
  assert.match(empty.oneClick.reason ?? '', /还没有好友/);
});

test('applyFriendEnergy updates friend energy flags and nums_limit slot 52', () => {
  const panels = panel(1, [
    { baseInfo: { uid: 'f1' }, canRecvEnergy: true, canSendEnergy: true, isFocus: false },
    { baseInfo: { uid: 'f2' }, canRecvEnergy: true, canSendEnergy: false, isFocus: false },
  ]);
  const index = indexWithReceive(20);
  applyFriendEnergy(panels, index, {
    friendsState: [
      { fuid: 'f1', isFocus: true, canRecvEnergy: false, canSendEnergy: false },
      { fuid: 'f2', canRecvEnergy: false, canSendEnergy: true },
    ],
    recvEnergyNum: 22,
  });
  const friends = (panels.DownCmdRelationshipInfo as { playersInfo: Array<Record<string, unknown>> }).playersInfo;
  assert.deepEqual(
    friends.map((friend) => [friend.canRecvEnergy, friend.canSendEnergy, friend.isFocus]),
    [
      [false, false, true],
      [false, true, false],
    ],
  );
  const view = friendEnergyView(GAME_TABLES, index, panels);
  assert.equal(view.receiveCount, 22);
  assert.equal(view.canReceiveCount, 0);
  assert.equal(view.canSendCount, 1);
  assert.equal(view.receiveAvailable, false);
  assert.equal(view.sendAvailable, true);
});
