/**
 * 读取游戏的二进制配置表（`ConfigBase.ts` / `ConfigLoader.ts`），供
 * `scripts/config/extract.mjs` 使用。全部采用大端序，这也是 `DataView` 的默认读取方式。
 *
 * 表数据块（`ConfigData.loadData`）：
 *   int32 @0        字符串表的偏移
 *   256 字节 @4    其余部分的 RSA 加密 CRC（客户端会因它抛出
 *                   `LoadBinError` 的完整性校验；这里不依赖它）
 *   container @260  行数据
 * 容器（`loadContainer`）：uint16 kind（1 = 列表，否则为以字符串表索引为键的字典）、
 * uint16 元素类型（1 = 嵌套容器，否则为 `configTypeMap` id 或基本类型 id）、int16
 * 数量，然后是条目：列表包含 int32 偏移，字典包含 uint16 键 + int32 偏移。
 * 一行是由 int32 槽位组成的结构体；其类在 `Config.ts` 中的 getter 偏移指明了各槽位。
 *
 * `config/auto` 和 `config/stage_infos` 打包了多张表：int32 名称长度、int32 数据长度、
 * 名称、表数据块。
 *
 * 资源通过 bundle 的 `cc.config.*.json` 按路径名查找（`paths` → 压缩后的
 * uuid → `native/xx/<uuid>[.<hash>].bin`）；热更新只包含它改过的文件，因此
 * APK 中的 bundle 作为后备。
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** `ConfigBase.handleArray` 的基本类型 id：int32 槽位的读取方式。 */
const PRIMITIVES = new Set([3, 4, 5, 6, 7, 8]);

export function readModuleLine(bundlePath, moduleName) {
  const prefix = `System.register("chunks:///_virtual/${moduleName}",`;
  const line = readFileSync(bundlePath, 'utf8')
    .split('\n')
    .find((l) => l.startsWith(prefix));
  if (line === undefined) throw new Error(`${moduleName} is not in ${bundlePath}`);
  return line;
}

/** 模块行中所有枚举的 `{ name: value }`：`e("Name",function(e){return e[e.K=1]="K",…}({}))`。 */
export function readEnums(bundlePath, moduleName) {
  const line = readModuleLine(bundlePath, moduleName);
  const enums = {};
  for (const m of line.matchAll(/\w+\("(\w+)",function\(\w\)\{return ([^}]*)\}\(\{\}\)\)/g)) {
    enums[m[1]] = Object.fromEntries(
      [...m[2].matchAll(/\w+\.\w+=([^=\]]+)\]="(\w+)"/g)].map((e) => [e[2], Number(e[1])]),
    );
  }
  return enums;
}

/**
 * `Config.ts` 关于表的描述：每个行类的槽位布局（name → 字段）、
 * `configTypeMap`（类型 id → 行类）以及路径 → 属性映射。
 */
export function readConfigDecls(bundlePath) {
  const line = readModuleLine(bundlePath, 'Config.ts');
  const decls = { varNames: new Map(), layouts: new Map(), typeMap: new Map(), paths: new Map() };
  for (const m of line.matchAll(/\b\w+\("([A-Za-z0-9_]+)",([A-Za-z$_][\w$]*)\)/g)) {
    if (!decls.varNames.has(m[2])) decls.varNames.set(m[2], m[1]);
  }
  const classRe = /class ([A-Za-z$_][\w$]*) extends \w+\{([\s\S]*?)\}\w+\("([A-Za-z0-9_]+)",\1\)/g;
  for (const m of line.matchAll(classRe)) {
    const body = m[2];
    const fields = [];
    const push = (name, offset, kind, type) =>
      fields.push({ name, offset: Number(offset), kind, ...(type ? { type } : {}) });
    for (const g of body.matchAll(
      /get (\w+)\(\)\{return this\.view\.get(Int32|Uint32|Float32|Int16|Uint16|Int8|Uint8)\((\d+)\)\}/g,
    )) {
      push(g[1], g[3], g[2]);
    }
    for (const g of body.matchAll(
      /get (\w+)\(\)\{const \w+=this\.view\.get(Int32|Uint16)\((\d+)\);return this\.strings\[\w+\]\}/g,
    )) {
      push(g[1], g[3], 'string');
    }
    for (const g of body.matchAll(/get (\w+)\(\)\{return 1==this\.view\.getInt32\((\d+)\)\}/g)) {
      push(g[1], g[2], 'bool');
    }
    for (const g of body.matchAll(/this\.(\w+)=this\.handleArray\(this\.view\.getInt32\((\d+)\)\)/g)) {
      push(g[1], g[2], 'array');
    }
    // `<Class>.createData(<RowClass>, …)`：该槽位指向该类的一行
    for (const g of body.matchAll(
      /this\.(\w+)=[A-Za-z$_][\w$]*\.createData\(([A-Za-z$_][\w$]*),this\.view\.buffer,this\.view\.getInt32\((\d+)\),this\.strings\)/g,
    )) {
      push(g[1], g[3], 'object', decls.varNames.get(g[2]) ?? g[2]);
    }
    if (!decls.layouts.has(m[3])) decls.layouts.set(m[3], { name: m[3], fields });
  }
  const mapEntries = (key) => {
    const start = line.indexOf(`t("${key}",new Map([`);
    if (start < 0) return [];
    return [...line.slice(start, line.indexOf(']))', start)).matchAll(/\["([^"]+)","([^"]+)"\]/g)].map((m) => [
      m[1],
      m[2],
    ]);
  };
  const typeStart = line.indexOf('t("configTypeMap",new Map([');
  for (const m of line.slice(typeStart, line.indexOf(']))', typeStart)).matchAll(/\[(\d+),([A-Za-z$_][\w$]*)\]/g)) {
    decls.typeMap.set(Number(m[1]), decls.varNames.get(m[2]) ?? m[2]);
  }
  for (const [name, property] of [
    ...mapEntries('configPaths'),
    ...mapEntries('remoteConfigPaths'),
    ...mapEntries('stageConfigPaths'),
  ]) {
    decls.paths.set(name, property);
  }
  return decls;
}

function readPrimitive(kind, view, offset, strings) {
  switch (kind) {
    case 3:
      return view.getInt8(offset);
    case 4:
      return view.getInt8(offset) === 1;
    case 5:
      return view.getInt16(offset);
    case 6:
      return view.getInt32(offset);
    case 7:
      return view.getFloat32(offset);
    case 8:
      return strings[view.getUint16(offset)];
    default:
      throw new Error(`unhandled config type ${kind} at ${offset}`);
  }
}

/** 应用了 `decls` 槽位布局的解码结果。行按名称保留类字段。 */
export class TableReader {
  constructor(decls) {
    this.decls = decls;
    this.buffer = undefined;
    this.view = undefined;
    this.strings = undefined;
  }

  read(buffer) {
    this.buffer = buffer;
    this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const tableOffset = this.view.getInt32(0);
    const count = this.view.getUint16(tableOffset);
    const strings = [];
    for (let k = 0; k < count; k++) {
      const entry = tableOffset + 2 + 6 * k;
      const offset = this.view.getInt32(entry);
      const length = this.view.getUint16(entry + 4);
      strings.push(Buffer.from(buffer.slice(offset, offset + length)).toString('utf8'));
    }
    this.strings = strings;
    return this.container(260);
  }

  container(offset) {
    const view = this.view;
    const isList = view.getUint16(offset) === 1;
    const kind = view.getUint16(offset + 2);
    const count = view.getInt16(offset + 4);
    const base = offset + 6;
    const out = isList ? [] : {};
    for (let k = 0; k < count; k++) {
      let key;
      let valueOffset;
      if (isList) valueOffset = view.getInt32(base + 4 * k);
      else {
        key = this.strings[view.getUint16(base + 6 * k)];
        valueOffset = view.getInt32(base + 6 * k + 2);
      }
      const value = this.value(kind, valueOffset);
      if (isList) out.push(value);
      else out[key] = value;
    }
    return out;
  }

  value(kind, offset) {
    if (kind === 1) return this.container(offset);
    const rowClass = this.decls.typeMap.get(kind);
    if (rowClass !== undefined) return this.row(rowClass, offset);
    return readPrimitive(kind, this.view, offset, this.strings);
  }

  /** `ConfigData.handleArray`：该槽位指向一个由基本类型、行或嵌套数组构成的容器。 */
  array(pointer) {
    if (pointer <= 0) return null;
    const kind = this.view.getUint16(pointer + 2);
    const count = this.view.getInt16(pointer + 4);
    const base = pointer + 6;
    const out = [];
    for (let k = 0; k < count; k++) {
      if (kind === 1) out.push(this.array(this.view.getInt32(base + 4 * k)));
      else if (this.decls.typeMap.has(kind))
        out.push(this.row(this.decls.typeMap.get(kind), this.view.getInt32(base + 4 * k)));
      else if (PRIMITIVES.has(kind))
        out.push(readPrimitive(kind, this.view, base + primitiveSize(kind) * k, this.strings));
      else throw new Error(`unhandled array type ${kind} at ${pointer}`);
    }
    return out;
  }

  row(rowClass, offset) {
    const layout = this.decls.layouts.get(rowClass);
    if (layout === undefined) throw new Error(`Config.ts has no class ${rowClass}`);
    const row = {};
    for (const field of layout.fields) {
      const slot = offset + field.offset;
      if (field.kind === 'array') row[field.name] = this.array(this.view.getInt32(slot));
      else if (field.kind === 'string') row[field.name] = this.strings[this.view.getInt32(slot)];
      else if (field.kind === 'bool') row[field.name] = this.view.getInt32(slot) === 1;
      else if (field.kind === 'object') {
        const pointer = this.view.getInt32(slot);
        row[field.name] = pointer <= 0 || pointer >= this.buffer.byteLength ? undefined : this.row(field.type, pointer);
      } else row[field.name] = this.view[`get${field.kind}`](slot);
    }
    return row;
  }
}

function primitiveSize(kind) {
  return kind === 3 || kind === 4 ? 1 : kind === 5 || kind === 8 ? 2 : 4;
}

/** `ConfigData.loadCombineData`：组合文件中 `[name, 表数据块]` 的对。 */
export function* iterateCombined(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let n = 0;
  while (n + 8 <= buffer.byteLength) {
    const nameLength = view.getInt32(n);
    const dataLength = view.getInt32(n + 4);
    const start = n + 8 + nameLength;
    const end = start + dataLength;
    if (nameLength < 0 || dataLength < 0 || end > buffer.byteLength)
      throw new Error(`bad combined config entry at ${n}`);
    yield [Buffer.from(buffer.slice(n + 8, n + 8 + nameLength)).toString('utf8'), buffer.slice(start, end)];
    n = end;
  }
}

// ── 查找文件 ─────────────────────────────────────────────────────────────────

const HEX = '0123456789abcdef'.split('');
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** `cc.config.uuids` 保留前两个字符，并压缩其余 30 个十六进制位。 */
export function decodeUuid(compressed) {
  if (compressed.length !== 22) return compressed;
  const out = [compressed[0], compressed[1]];
  for (let i = 2; i < 22; i += 2) {
    const lhs = BASE64.indexOf(compressed[i]);
    const rhs = BASE64.indexOf(compressed[i + 1]);
    out.push(HEX[lhs >> 2], HEX[((lhs & 3) << 2) | (rhs >> 4)], HEX[rhs & 0xf]);
  }
  return out.join('');
}

/** bundle 的 `cc.config.*.json` 中的 `paths`：资源路径名 → uuid 和类型。 */
export function indexBundle(bundleDir) {
  if (!existsSync(bundleDir)) return undefined;
  const configFile = readdirSync(bundleDir).find((f) => /^cc\.config\..*\.json$/.test(f));
  if (configFile === undefined) throw new Error(`no cc.config.*.json in ${bundleDir}`);
  const config = JSON.parse(readFileSync(path.join(bundleDir, configFile), 'utf8'));
  const paths = new Map();
  for (const [index, entry] of Object.entries(config.paths)) {
    paths.set(entry[0], { uuid: decodeUuid(config.uuids[Number(index)]), type: entry[1] });
  }
  return { dir: bundleDir, config, paths };
}

/** 第一个（按顺序）磁盘上存在该资源的 bundle：`<nativeBase>/xx/<uuid>[.<hash>].<ext>`。 */
export function findAsset(bundles, assetPath, ext = 'bin') {
  for (const bundle of bundles) {
    const entry = bundle?.paths.get(assetPath);
    if (entry === undefined) continue;
    const dashed = entry.uuid.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    const dir = path.join(bundle.dir, bundle.config.nativeBase ?? 'native', entry.uuid.slice(0, 2));
    if (!existsSync(dir)) continue;
    const file = readdirSync(dir).find(
      (f) => (f.startsWith(entry.uuid) || f.startsWith(dashed)) && (f.endsWith(`.${ext}`) || f.endsWith(`.${ext}.gz`)),
    );
    if (file !== undefined) {
      const hash = file
        .replace(new RegExp(`\\.${ext}(?:\\.gz)?$`), '')
        .split('.')
        .at(-1);
      return { file: path.join(dir, file), uuid: entry.uuid, hash };
    }
  }
  return undefined;
}
