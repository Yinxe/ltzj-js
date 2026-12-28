// 我们自己实现带随机抖动的兑换码批次：每个兑换码一个 `UpCmdCdKey`，绝不用游戏的
// `UpCmdMultiRequest`（客户端只把主页请求包在其中）。最多同时启动 `concurrency`
// 个请求，每个请求前有各自的随机停顿；协议层的前置队列仍会在单一连接上
// 逐个发送它们，与客户端自己的连接行为一致。

import { describeFailure } from '@ltzj/protocol';
import type { CdkeyRedeemResult } from '../../shared/schemas.ts';

export interface JitterBatchOptions {
  /** 同时等待/启动的请求数上限；默认 3。 */
  concurrency?: number;
  /** 请求前最短随机停顿；默认 80 毫秒。 */
  minDelayMs?: number;
  /** 请求前最长随机停顿；默认 260 毫秒。 */
  maxDelayMs?: number;
  /** `[0, 1)`，默认 `Math.random`。 */
  random?: () => number;
  /** 默认 `setTimeout`；测试会传入自己的实现。 */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });

/**
 * 以小型并发池对每个兑换码运行 `send`，每个请求带随机停顿。结果按 `codes` 的顺序
 * 返回，每个兑换码一个，即使某次 send 抛出异常。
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
