// What to do with a list: the codes that can still be used, the new ones, one by its code.

import type { Cdkey } from './types.ts';

/** `true` once the expiry day is over in Beijing time: never for `永久`, nor for an `e` that could not be read. */
export function isExpired(code: Cdkey, at: number = Date.now()): boolean {
  const { endsAt } = code.expiry;
  return endsAt !== undefined && at >= endsAt;
}

/** The codes that can still be used at `at`, in the order of the list. */
export function activeCdkeys(codes: readonly Cdkey[], at: number = Date.now()): Cdkey[] {
  return codes.filter((code) => !isExpired(code, at));
}

/** The codes whose expiry day is over at `at`. */
export function expiredCdkeys(codes: readonly Cdkey[], at: number = Date.now()): Cdkey[] {
  return codes.filter((code) => isExpired(code, at));
}

/** The codes the source marks as new (`n`). */
export function newCdkeys(codes: readonly Cdkey[]): Cdkey[] {
  return codes.filter((code) => code.isNew);
}

/** The first code named `code`. Blanks around it do not count; the case does, as the game's codes are mixed-case. */
export function findCdkey(codes: readonly Cdkey[], code: string): Cdkey | undefined {
  const wanted = code.trim();
  return codes.find((entry) => entry.code === wanted);
}
