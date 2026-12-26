import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ServerClock } from '../src/clock.ts';
import { FrontSequence, LoginSequence } from '../src/sequence.ts';

test('login connection: every request is 0', () => {
  const seq = new LoginSequence();
  assert.deepEqual([seq.next(), seq.next(), seq.next()], [0, 0, 0]);
});

test('front connection: closed until the handshake, then 0, 1, 2, …', () => {
  const seq = new FrontSequence();
  assert.equal(seq.isOpen, false);
  assert.equal(seq.peek(), 0, 'a closed front connection would send its first request as 0');
  assert.throws(() => seq.next(), /front connection is not open/);
  assert.equal(seq.open(), 0);
  assert.equal(seq.isOpen, true);
  assert.equal(seq.next(), 1);
  assert.equal(seq.next(), 2);
  assert.equal(seq.peek(), 3);
  seq.reset();
  assert.equal(seq.isOpen, false);
});

test('server clock: local time until the first response, then offset by server time and half the RTT', () => {
  let now = 1_000_000;
  const clock = new ServerClock(() => now);
  assert.equal(clock.currentTime, 1_000_000);
  assert.equal(clock.offset, undefined);

  now = 1_000_050;
  clock.syncFromResponse(2_000_025, 1_000_000, now);
  assert.equal(clock.offset, 1_000_000);
  assert.equal(clock.rtt, 50);
  assert.equal(clock.currentTime, 2_000_050);
});

test('server clock keeps its offset unless it jumps by more than 30 s or a faster sample arrives', () => {
  let now = 1_000_050;
  const clock = new ServerClock(() => now);
  clock.syncFromResponse(2_000_025, 1_000_000, now); // offset 1,000,000 with rtt 50

  now = 1_100_100;
  clock.syncFromResponse(2_100_150, 1_100_000, now); // same offset (within 100 ms) but rtt 100: ignored
  assert.equal(clock.offset, 1_000_000);
  assert.equal(clock.rtt, 50);

  now = 1_200_010;
  clock.syncFromResponse(2_200_015, 1_200_000, now); // offset 1,000,010 with rtt 10: adopted, the faster sample
  assert.equal(clock.offset, 1_000_010);
  assert.equal(clock.rtt, 10);

  now = 1_300_020;
  clock.syncFromResponse(2_500_030, 1_300_000, now); // offset 1,200,020: 200 s away from the one in use, adopted
  assert.equal(clock.offset, 1_200_020);
  assert.equal(clock.rtt, 20);

  now = 1_400_020;
  clock.syncFromResponse(2_602_030, 1_400_000, now); // offset 1,202,020: 2 s off with the same rtt, ignored
  assert.equal(clock.offset, 1_200_020);
  assert.equal(clock.rtt, 20);

  clock.reset();
  assert.equal(clock.offset, undefined);
  assert.equal(clock.currentTime, now);
});

test('server clock ignores a non-positive server time and a missing RTT', () => {
  let now = 5;
  const clock = new ServerClock(() => now);
  clock.syncFromResponse(0, 1, 5);
  assert.equal(clock.offset, undefined);
  clock.syncFromResponse(1_000, 0, 5);
  assert.equal(clock.rtt, 0);
  assert.equal(clock.offset, 995);
  clock.reset();
  clock.syncFromResponse(1_000, 10, 5);
  assert.equal(clock.rtt, 0, 'a negative RTT counts as 0');
});
