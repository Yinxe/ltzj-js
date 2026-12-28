// Our own jittered batch for redeeming codes: one `UpCmdCdKey` per code, never the game's
// `UpCmdMultiRequest` (the client only wraps its main-page requests in that). Up to `concurrency`
// requests are started at once, each after its own random pause; the protocol layer's front queue
// still sends them one at a time on the single connection, as the client's own connection does.

import { describeFailure } from '@ltzj/protocol';
import type { CdkeyRedeemResult } from '../../shared/schemas.ts';

export interface JitterBatchOptions {
  /** How many requests may be waiting/started at once; default 3. */
  concurrency?: number;
  /** Shortest random pause before a request; default 80 ms. */
  minDelayMs?: number;
  /** Longest random pause before a request; default 260 ms. */
  maxDelayMs?: number;
  /** `[0, 1)`, default `Math.random`. */
  random?: () => number;
  /** Default `setTimeout`; tests pass their own. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });

/**
 * Runs `send` for every code in a small concurrent pool with a random pause per request. Results are
 * returned in the order of `codes`, one per code, even when a send throws.
 */
export async function redeemCdkeys(
  codes: readonly string[],
  send: (code: string) => Promise<CdkeyRedeemResult>,
  options: JitterBatchOptions = {},
): Promise<CdkeyRedeemResult[]> {
  if (codes.length === 0) return [];
  const minDelayMs = Math.max(0, options.minDelayMs ?? 80);
  const maxDelayMs = Math.max(minDelayMs, options.maxDelayMs ?? 260);
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, codes.length));
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? defaultSleep;
  const results: Array<CdkeyRedeemResult | undefined> = new Array(codes.length);
  let next = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = next++;
      if (index >= codes.length) return;
      const code = codes[index]!;
      const delayMs = Math.round(minDelayMs + (maxDelayMs - minDelayMs) * random());
      if (delayMs > 0) await sleep(delayMs);
      try {
        results[index] = await send(code);
      } catch (err) {
        results[index] = { code, ok: false, message: describeFailure(err) };
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results as CdkeyRedeemResult[];
}
