// 客户端反作弊的 wasm 侧：`ns.ga` / `ns.fp` / `ns.gs`，以及游戏对它们的调用
// （`CommonUtilsImpl.registerFunc`、`BattleData` 和战斗管理器）。
//
// 不要与 `data1` / `head.data2` 混淆：它们来自腾讯 TP2 原生 SDK
// （`com.tencent.tersafe2.TP2Sdk` → `libtersafe2.so`），本库没有原生层，因此发送的内容
// 与未采集的客户端一致——什么都不发。这三个是客户端自身 wasm 的导出，
// `@ltzj/ns` 携带同一个 wasm，所以调用它们就是调用真实实现。
//
// 这里没有的内容：编号 10001–10022 的 22 个类签名。`getSign` 会对类的 getter、setter
// 和方法的 `.toString()` 做哈希——这些类位于游戏 bundle 中，
// 不在本仓库，因此本库无法计算它们的真实哈希，也不会编造。
// 如果你有真实原型，请传给 `classSignature()`。

import type { Logger } from './log/types.ts';

/** 这里用到的三个 wasm 导出；`@ltzj/ns` 满足该接口。 */
export interface NsTelemetry {
  ga(code: number, value: number): void;
  fp(code: number, value: number): void;
  gs(bytes: Uint8Array, mode: number): void;
}

/**
 * `ga` 携带的战斗事件，按 code 索引。取自调用点（`docs/decrypt.md`）：BattleMgr、StageMgr、
 * DashMgr、Bomb、PlaneMgr、EntityMgr、BossMgr。这些含义是从调用点读出来的——
 * wasm 是黑盒，因此它们是最接近客户端自身命名的描述。
 */
export const BATTLE_EVENT = {
  /** `BattleMgr.update`：`ga(0, this.state)`，战斗状态 */
  state: 0,
  /** `StageMgr`：`ga(1, dashNum > 0 ? 1 : 0)`，关卡的每个动作一次 */
  stageAction: 1,
  /** `DashMgr`：`ga(2, 0)`，一次冲刺结束时 */
  dash: 2,
  /** `Bomb`：`ga(3, 0)`，手动放置的炸弹（`source === Manual`） */
  bomb: 3,
  /** `PlaneMgr`：`ga(5, 0)`，重生 */
  revive: 5,
  /** `EntityMgr`：`ga(6, 0)`，敌人已清空 */
  entityClear: 6,
  /** `BossMgr`：`ga(7, 0)`，BOSS 的一个动作 */
  bossAction: 7,
} as const;

/** code 4 在 bundle 中没有调用点。 */
export type BattleEventName = keyof typeof BATTLE_EVENT;

/** `CommonUtilsImpl.registerFunc`：每个类一个 code，10001 … 10022。 */
export const SIGNATURE_CODES = { first: 10001, count: 22 } as const;

/** `registerFunc()` 填充 `ga` 注册表，`registerFunc(true)` 填充 `fp` 注册表。 */
export type SignatureRegistry = 'ga' | 'fp';

/**
 * `CommonUtilsImpl.getSign`：对原型上每个 getter、setter 和方法的 `.toString()` 的 UTF-16 码元
 * 计算 `n = (n << 5) - n + c`，保留 32 位（客户端的 `n &= n` 是空操作，只是强制截断）。
 * `constructor` 是原型的自有属性，也计入。
 *
 * 这是对方法*源文本*的校验：hook 或改写其中任何一个，数字就会变化。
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
  /** 每个导出被调用的次数。 */
  readonly calls: TelemetryCounts = { ga: 0, fp: 0, gs: 0 };

  readonly #ns: Partial<NsTelemetry>;

  /** `ns` 是任何可能带有 `ga` / `fp` / `gs` 的对象；缺少的导出会在调用时报告。 */
  constructor(ns: object, logger: Logger) {
    this.#ns = ns as Partial<NsTelemetry>;
    this.log = logger.child('telemetry');
  }

  /** `ns.ga(code, value)`：战斗事件（`BATTLE_EVENT`）或类签名（10001–10022）。 */
  ga(code: number, value: number): void {
    this.#fn('ga').call(this.#ns, code, value);
    this.calls.ga += 1;
    this.log.debug(`ga(${code}, ${value})`, { event: 'telemetry.ga', data: { code, value } });
  }

  /** `ns.fp(code, value)`：同一通道的第二个注册表。 */
  fp(code: number, value: number): void {
    this.#fn('fp').call(this.#ns, code, value);
    this.calls.fp += 1;
    this.log.debug(`fp(${code}, ${value})`, { event: 'telemetry.fp', data: { code, value } });
  }

  /** `BattleData`：完整的战斗数据 JSON 和 `battleMode`，与客户端传递的内容一致。 */
  gs(data: string | Record<string, unknown>, mode: number): void {
    const json = typeof data === 'string' ? data : JSON.stringify(data);
    const bytes = new TextEncoder().encode(json);
    this.#fn('gs').call(this.#ns, bytes, mode);
    this.calls.gs += 1;
    this.log.debug(`gs(${bytes.length} B, mode ${mode})`, {
      event: 'telemetry.gs',
      data: { bytes: bytes.length, mode },
    });
  }

  /** `BATTLE_EVENT` 中的一个战斗事件，即 `ga(code, value)`。 */
  event(name: BattleEventName, value = 0): void {
    this.ga(BATTLE_EVENT[name], value);
  }

  /**
   * `CommonUtilsImpl.registerFunc`：按顺序注册各类的签名，code 为 10001、10002……
   * 这里不填入任何内容——请传入真实原型的 `classSignature()`。
   */
  registerSignatures(registry: SignatureRegistry, signatures: readonly number[]): void {
    if (signatures.length > SIGNATURE_CODES.count) {
      throw new Error(
        `registerSignatures: ${signatures.length} signatures, the client registers ${SIGNATURE_CODES.count}`,
      );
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
