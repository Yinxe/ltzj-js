// The wasm side of the client's anti-cheat: `ns.ga` / `ns.fp` / `ns.gs`, and the calls the game makes
// to them (`CommonUtilsImpl.registerFunc`, `BattleData`, and the battle managers).
//
// Not to be confused with `data1` / `head.data2`: those come from Tencent's TP2 native SDK
// (`com.tencent.tersafe2.TP2Sdk` → `libtersafe2.so`) and there is no native layer here, so the
// library sends what an un-collected client sends — nothing. These three are exports of the client's
// own wasm, and `@ltzj/ns` carries the same wasm, so calling them is calling the real thing.
//
// What is *not* here: the 22 class signatures of codes 10001–10022. `getSign` hashes the `.toString()`
// of the class' getters, setters and methods — those classes live in the game bundle, not in this
// repository, so the library cannot compute their real hashes and does not make any up. Pass the real
// prototypes to `classSignature()` if you have them.

import type { Logger } from './log/types.ts';

/** The three wasm exports this uses; `@ltzj/ns` satisfies it. */
export interface NsTelemetry {
  ga(code: number, value: number): void;
  fp(code: number, value: number): void;
  gs(bytes: Uint8Array, mode: number): void;
}

/**
 * The battle events `ga` carries, by code. Taken from the call sites (`docs/decrypt.md`): BattleMgr,
 * StageMgr, DashMgr, Bomb, PlaneMgr, EntityMgr, BossMgr. The meanings are read off those call sites —
 * the wasm is a black box, so they are the closest thing to the client's own naming.
 */
export const BATTLE_EVENT = {
  /** `BattleMgr.update`: `ga(0, this.state)`, the battle state */
  state: 0,
  /** `StageMgr`: `ga(1, dashNum > 0 ? 1 : 0)`, one per action of the stage */
  stageAction: 1,
  /** `DashMgr`: `ga(2, 0)`, when a dash ends */
  dash: 2,
  /** `Bomb`: `ga(3, 0)`, a bomb placed by hand (`source === Manual`) */
  bomb: 3,
  /** `PlaneMgr`: `ga(5, 0)`, reborn */
  revive: 5,
  /** `EntityMgr`: `ga(6, 0)`, enemies cleared */
  entityClear: 6,
  /** `BossMgr`: `ga(7, 0)`, a boss action */
  bossAction: 7,
} as const;

/** Code 4 has no call site in the bundle. */
export type BattleEventName = keyof typeof BATTLE_EVENT;

/** `CommonUtilsImpl.registerFunc`: one code per class, 10001 … 10022. */
export const SIGNATURE_CODES = { first: 10001, count: 22 } as const;

/** `registerFunc()` fills the `ga` registry, `registerFunc(true)` the `fp` one. */
export type SignatureRegistry = 'ga' | 'fp';

/**
 * `CommonUtilsImpl.getSign`: `n = (n << 5) - n + c` over the UTF-16 code units of the `.toString()`
 * of every getter, setter and method on the prototype, kept in 32 bits (the client's `n &= n` is a
 * no-op that only forces that). `constructor` is an own property of the prototype and counts too.
 *
 * It is a check on the *source text* of those methods: hook or rewrite one and the number changes.
 */
export function classSignature(prototype: object): number {
  let hash = 0;
  const feed = (text: string): void => {
    for (let i = 0; i < text.length; i += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
  };
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(prototype))) {
    const { get, set, value } = descriptor as PropertyDescriptor;
    if (get) feed(get.toString());
    if (set) feed(set.toString());
    if (typeof value === 'function') feed(value.toString());
  }
  return hash;
}

export interface TelemetryCounts {
  ga: number;
  fp: number;
  gs: number;
}

export class Telemetry {
  readonly log: Logger;
  /** How many times each export was called. */
  readonly calls: TelemetryCounts = { ga: 0, fp: 0, gs: 0 };

  readonly #ns: Partial<NsTelemetry>;

  /** `ns` is anything that may carry `ga` / `fp` / `gs`; a missing export is reported on the call. */
  constructor(ns: object, logger: Logger) {
    this.#ns = ns as Partial<NsTelemetry>;
    this.log = logger.child('telemetry');
  }

  /** `ns.ga(code, value)`: a battle event (`BATTLE_EVENT`) or a class signature (10001–10022). */
  ga(code: number, value: number): void {
    this.#fn('ga').call(this.#ns, code, value);
    this.calls.ga += 1;
    this.log.debug(`ga(${code}, ${value})`, { event: 'telemetry.ga', data: { code, value } });
  }

  /** `ns.fp(code, value)`: the same channel, the second registry. */
  fp(code: number, value: number): void {
    this.#fn('fp').call(this.#ns, code, value);
    this.calls.fp += 1;
    this.log.debug(`fp(${code}, ${value})`, { event: 'telemetry.fp', data: { code, value } });
  }

  /** `BattleData`: the whole battle data JSON and the `battleMode`, as the client hands them over. */
  gs(data: string | Record<string, unknown>, mode: number): void {
    const json = typeof data === 'string' ? data : JSON.stringify(data);
    const bytes = new TextEncoder().encode(json);
    this.#fn('gs').call(this.#ns, bytes, mode);
    this.calls.gs += 1;
    this.log.debug(`gs(${bytes.length} B, mode ${mode})`, { event: 'telemetry.gs', data: { bytes: bytes.length, mode } });
  }

  /** A battle event of `BATTLE_EVENT`, `ga(code, value)`. */
  event(name: BattleEventName, value = 0): void {
    this.ga(BATTLE_EVENT[name], value);
  }

  /**
   * `CommonUtilsImpl.registerFunc`: the signatures of the classes, in order, as codes 10001, 10002, …
   * Nothing is filled in here — pass `classSignature()` of the real prototypes.
   */
  registerSignatures(registry: SignatureRegistry, signatures: readonly number[]): void {
    if (signatures.length > SIGNATURE_CODES.count) {
      throw new Error(`registerSignatures: ${signatures.length} signatures, the client registers ${SIGNATURE_CODES.count}`);
    }
    signatures.forEach((value, index) => {
      const code = SIGNATURE_CODES.first + index;
      if (registry === 'ga') this.ga(code, value);
      else this.fp(code, value);
    });
  }

  #fn<K extends keyof NsTelemetry>(name: K): NsTelemetry[K] {
    const fn = this.#ns[name];
    if (typeof fn !== 'function') {
      throw new Error(`the ns has no ${name}(): @ltzj/ns does, a stub has to bring its own`);
    }
    return fn as NsTelemetry[K];
  }
}
