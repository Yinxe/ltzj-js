/** The exports of the game's `ns` wasm, as wrapped by the in-game module `ns.ts`. */
export interface Ns {
  /** Decrypt a response body. Rejects the output of `e()` / `ge()`. */
  d(bytes: Uint8Array): Uint8Array;
  /** Encrypt a request body. */
  e(bytes: Uint8Array): Uint8Array;
  /** Encrypt a `PveGameRequestDataBase` request body. */
  ge(bytes: Uint8Array): Uint8Array;
  /** Hand over the battle data JSON and the `battleMode`. */
  gs(bytes: Uint8Array, mode: number): void;
  /** Report a battle event (0..7) or a class code signature (10001..). */
  ga(code: number, value: number): void;
  /** Same channel as `ga`, second registry. */
  fp(code: number, value: number): void;
  /** Running value the game uses as an obfuscation seed (`EA.ts`). */
  n(): number;
}
