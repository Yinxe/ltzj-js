// 对列表的操作：仍可使用的兑换码、新兑换码，以及按码查找单个兑换码。

import type { Cdkey } from './types.ts';

/** 北京时间下过期日结束后返回 `true`；`永久` 以及无法读取的 `e` 永远不过期。 */
export function isExpired(code: Cdkey, at: number = Date.now()): boolean {
  const { endsAt } = code.expiry;
  return endsAt !== undefined && at >= endsAt;
}

/** 在 `at` 时仍可使用的兑换码，按列表顺序排列。 */
export function activeCdkeys(codes: readonly Cdkey[], at: number = Date.now()): Cdkey[] {
  return codes.filter((code) => !isExpired(code, at));
}

/** 在 `at` 时过期日已结束的兑换码。 */
export function expiredCdkeys(codes: readonly Cdkey[], at: number = Date.now()): Cdkey[] {
  return codes.filter((code) => isExpired(code, at));
}

/** 来源标记为新（`n`）的兑换码。 */
export function newCdkeys(codes: readonly Cdkey[]): Cdkey[] {
  return codes.filter((code) => code.isNew);
}

/** 第一个名为 `code` 的兑换码。前后的空白不计，但大小写敏感，因为游戏的兑换码是大小写混合的。 */
export function findCdkey(codes: readonly Cdkey[], code: string): Cdkey | undefined {
  const wanted = code.trim();
  return codes.find((entry) => entry.code === wanted);
}
