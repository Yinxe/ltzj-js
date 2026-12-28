// Our own jittered concurrent pool for cdkey redemption: order kept, throws turned into results,
// delays drawn inside the requested range.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redeemCdkeys } from '../server/game/cdkey-batch.ts';

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

test('redeemCdkeys sends every code once with jittered pauses and bounded concurrency', async () => {
  const delays: number[] = [];
  let active = 0;
  let maxActive = 0;
  const results = await redeemCdkeys(
    ['A', 'B', 'C', 'D'],
    async (code) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await pause(1);
      active -= 1;
      return { code, ok: true, usedAt: 1 };
    },
    {
      concurrency: 2,
      minDelayMs: 10,
      maxDelayMs: 30,
      random: () => 0.5,
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  );
  assert.deepEqual(results.map((result) => result.code), ['A', 'B', 'C', 'D']);
  assert.ok(results.every((result) => result.ok));
  assert.deepEqual(delays, [20, 20, 20, 20], 'each request draws its own pause from [10, 30]');
  assert.equal(maxActive, 2, 'two requests were in flight at once, no more');
});

test('redeemCdkeys keeps input order, captures throws and handles an empty list', async () => {
  const results = await redeemCdkeys(
    ['slow', 'fast', 'boom'],
    async (code) => {
      if (code === 'boom') throw new Error('nope');
      if (code === 'slow') await pause(10);
      return { code, ok: true };
    },
    { concurrency: 3, minDelayMs: 0, maxDelayMs: 0 },
  );
  assert.deepEqual(results.map((result) => [result.code, result.ok]), [
    ['slow', true],
    ['fast', true],
    ['boom', false],
  ]);
  assert.match(results[2]?.message ?? '', /nope/);
  assert.deepEqual(await redeemCdkeys([], async () => {
    throw new Error('should not be sent');
  }), []);
});
