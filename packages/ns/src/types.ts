/** 游戏 `ns` wasm 的导出，由游戏内模块 `ns.ts` 包装。 */
export interface Ns {
  /** 解密响应体。会拒绝 `e()` / `ge()` 的输出。 */
  d(bytes: Uint8Array): Uint8Array;
  /** 加密请求体。 */
  e(bytes: Uint8Array): Uint8Array;
  /** 加密 `PveGameRequestDataBase` 请求体。 */
  ge(bytes: Uint8Array): Uint8Array;
  /** 传入战斗数据 JSON 和 `battleMode`。 */
  gs(bytes: Uint8Array, mode: number): void;
  /** 上报战斗事件（0..7）或类代码签名（10001..）。 */
  ga(code: number, value: number): void;
  /** 与 `ga` 相同的通道，第二个注册表。 */
  fp(code: number, value: number): void;
  /** 游戏用作混淆种子的运行值（`EA.ts`）。 */
  n(): number;
}
