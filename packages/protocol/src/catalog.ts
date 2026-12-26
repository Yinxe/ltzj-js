// The command catalog: `data/api.json`, generated from the game's main bundle by
// `python3 -I scripts/net/catalog.py`, plus the names in `generated/command-names.ts`.

import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  HTTP_COMMAND_COUNT,
  WS_COMMAND_COUNT,
  type ErrorCodeName,
  type HttpCommandName,
  type WsCommandName,
} from './generated/command-names.ts';

export type { ErrorCodeName, HttpCommandName, WsCommandName };

export type Channel = 'http' | 'ws';
export type Encrypt = 'e' | 'ge';

/** `unset`: `void 0`, not sent unless the caller sets it; `literal`: the initializer is sent as is;
 * `expr` / `cmdname`: computed at runtime by the game. */
export type FieldKind = 'unset' | 'literal' | 'expr' | 'cmdname';

export interface CommandField {
  name: string;
  kind: FieldKind;
  default: unknown;
  inherited?: boolean;
}

export interface Reuse {
  module: string;
  line: number;
  class: string | null;
}

export interface Command {
  name: string;
  id: number;
  channel: Channel;
  down: string | null;
  downId: number | null;
  class: string | null;
  classModule: string | null;
  base: string | null;
  baseChain: string[];
  fields: CommandField[];
  extra: string[];
  encrypt: Encrypt;
  line: number | null;
  reusedBy: Reuse[];
}

export interface Zone {
  id: number;
  const: string | null;
  desc: string;
  url: string;
  url2: string;
  wss: string;
}

/** `NetErrorCode.ts`: name → code. */
export type ErrorCodes = Record<string, number>;

export interface Constants {
  buildVersion: number;
  clientVersion: string;
  cdnUrl: string;
  requestHeadVersion: number;
  errorCodes: ErrorCodes;
}

export interface CloverEnv {
  channel: string;
  env: string;
  cdnBaseUrl: string;
  isOpt: boolean;
}

export interface Catalog {
  source: { bundle: string; modules: number; configAuto: string | null; configTables: number };
  constants: Constants;
  cloverEnv: CloverEnv;
  zones: Zone[];
  commands: Command[];
  handlers: Record<string, { module: string; fields: string[] }[]>;
}

/** The catalog shipped with this package. `dist/` and `src/` sit at the same depth, so this holds for both. */
export const PACKAGED_CATALOG: URL = new URL('../data/api.json', import.meta.url);

/** `NetClientClover.ZONE_RELEASE`: the zone the release build plays on. */
export const RELEASE_ZONE = 3;

export const COMMAND_COUNTS = { http: HTTP_COMMAND_COUNT, ws: WS_COMMAND_COUNT } as const;

export function isCatalog(value: unknown): value is Catalog {
  return value !== null && typeof value === 'object' && !(value instanceof URL)
    && Array.isArray((value as Partial<Catalog>).commands);
}

function assertCatalog(value: unknown, source: string): asserts value is Catalog {
  if (!isCatalog(value) || !(value as Catalog).constants || !Array.isArray((value as Catalog).zones)) {
    throw new Error(`${source} is not a catalog: expected constants, commands and zones`);
  }
}

export function loadCatalogSync(path?: string | URL): Catalog {
  const file = path ?? PACKAGED_CATALOG;
  const catalog: unknown = JSON.parse(readFileSync(file, 'utf8'));
  assertCatalog(catalog, String(file));
  return catalog;
}

export async function loadCatalog(path?: string | URL): Promise<Catalog> {
  const file = path ?? PACKAGED_CATALOG;
  const catalog: unknown = JSON.parse(await readFile(file, 'utf8'));
  assertCatalog(catalog, String(file));
  return catalog;
}

/** A command by name, request class name or id. HTTP commands win over WebSocket ones with the same key. */
export function findCommand(catalog: Catalog, key: string | number, channel?: Channel): Command | undefined {
  const httpFirst = channel === undefined
    ? [...catalog.commands.filter((c) => c.channel === 'http'), ...catalog.commands.filter((c) => c.channel !== 'http')]
    : catalog.commands.filter((c) => c.channel === channel);
  const text = String(key);
  return httpFirst.find((c) => c.name === key || c.class === key)
    ?? httpFirst.find((c) => String(c.id) === text)
    ?? httpFirst.find((c) => c.name.toLowerCase() === text.toLowerCase());
}

export function findZone(catalog: Catalog, zone: number): Zone | undefined {
  return catalog.zones.find((z) => z.id === zone);
}

export function zoneUrl(catalog: Catalog, zone: number): string {
  const z = findZone(catalog, zone);
  if (!z) throw new Error(`zone ${zone} is not in cfg_zone_data; see the "zones" command`);
  return z.url;
}

/** The name `NetErrorCode.ts` gives a `head.state`, e.g. 29 → `ClientVersionTooLow`. */
export function errorCodeName(catalog: Pick<Catalog, 'constants'>, code: number): ErrorCodeName | undefined {
  return errorCodeNameOf(catalog.constants.errorCodes, code);
}

export function errorCodeNameOf(errorCodes: ErrorCodes, code: number): ErrorCodeName | undefined {
  const entry = Object.entries(errorCodes).find(([, value]) => value === code);
  return entry?.[0] as ErrorCodeName | undefined;
}
