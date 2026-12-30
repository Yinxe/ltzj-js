#!/usr/bin/env node
// 从解密后的主 bundle 构建游戏网络协议的 API 目录。
//
//   node scripts/net/catalog.mjs [--bundle BUNDLE] [--auto CONFIG_AUTO_BIN] [--clover-env JS]
//                                [--json OUT.json] [--md OUT.md] [--ts OUT.ts]
//
// 读取 SystemJS 主 bundle（每行一个模块）和组合配置表 `config/auto`，生成：
//
//   packages/protocol/data/api.json                命令、请求类及其字段、区服、响应处理器
//   packages/protocol/src/generated/command-names.ts  命令与错误码名称，作为 TypeScript 联合类型
//   docs/api-catalog.md                            同样内容的表格版
//
// 这里全是针对压缩代码的静态分析。字段列表来自各请求类构造函数里的 `this.x = ...`
// 赋值；`void 0` 表示调用方没有设置时游戏不发送该字段（JSON.stringify 会丢弃 undefined），
// 其他初始化值就是默认发送的内容。处理器列来自 `case X.DownCmdY:` 分支，是尽力而为的结果：
// 通过请求回调而不是集中处理器消费的应答不会被归属。

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_BUNDLE = path.join(ROOT, 'apk-decrypt/assets/assets/main/index.*.js');
const DEFAULT_AUTO = path.join(
  ROOT,
  'apk-extract/assets/assets/resources/native/1b/1bac6736-a930-4dfe-b683-82e9235c5094.*.bin',
);
const DEFAULT_CLOVER_ENV = path.join(ROOT, 'apk-extract/assets/cloverEnv.js');
const DEFAULT_JSON = path.join(ROOT, 'packages/protocol/data/api.json');
const DEFAULT_TS = path.join(ROOT, 'packages/protocol/src/generated/command-names.ts');
const DEFAULT_MD = path.join(ROOT, 'docs/api-catalog.md');

const HEADER = /^System\.register\("chunks:\/\/\/_virtual\/([^"]+)",\[/;
const IDENT = '[A-Za-z_$][\\w$]*';
const CLASS = new RegExp(`class(?:\\s+(${IDENT}))?\\s+extends\\s+(${IDENT})\\s*\\{`, 'g');
const CTOR = /^constructor\(([^)]*)\)\{/;
const FIELD = /^this\.([\w$]+)\s*=\s*([\s\S]+)$/;
const ENUM_ENTRY = new RegExp(`(${IDENT})\\[(${IDENT})\\.(${IDENT})=(-?[\\d.e+]+)\\]`, 'g');
const CASE_LABEL = new RegExp(`^\\s*case\\s+${IDENT}\\.\\w+:`);
const ZONE_NAMES = { 0: 'ZONE_TRAIL', 1: 'ZONE_OPE', 2: 'ZONE_REVIEW', 3: 'ZONE_RELEASE', 4: 'ZONE_DESIGN' };
const REQUEST_BASES = new Set([
  'HeadDataBase.ts',
  'RequestDataBase.ts',
  'SimpleRequestData.ts',
  'PveGameRequestDataBase.ts',
]);

// 首个匹配者生效，匹配的是去掉 UpCmd 前缀后的命令名
const CATEGORIES = [
  [
    '登录 / 会话 / 系统',
    /Login|Logout|Account|Xsdk|LateLogin|^Index$|Heartbeat|HeartBeat|Maintain|Test$|RegCnt|UpInfo|RemovePlayer|Report|Cheat|PostLogin|Session|Notice|Bulletin|Message|Chat|Config/,
  ],
  [
    '商店 / 支付 / 礼包',
    /Buy|Store|Shop|Pay|Recharge|CdKey|Gift|Fund|Privilege|Vip|Wishlist|Exchange|Refresh|Bonus|Sign$|Survey|Lottery|TurnTable|Wheel|BlindBox|Procurement|QuickSell|Sell/,
  ],
  [
    '战斗 / 关卡 / 实时',
    /Pve|Stage|Battle|Boss|Endless|Expedition|Tower|Curse|PVP|Rogue|Crystal|Room|Ready|Reborn|Revive|Score|Energy|Sweep|Sync|Match|Galaxy|Triathlon|Hyper|WorldChicken|Coop|Solo|Multi|Check|SkillBall|Phase/,
  ],
  ['社交 / 公会', /Friend|Aid|Guild|SendGoods|Invit|Rank|Snapshot|Visit|Apply|Kick|Danmaku|Club/],
  [
    '养成 / 背包',
    /Equip|Pilot|Treasure|Weapon|Item|Use|Advance|Upgrade|Compose|Merge|Convert|Decompose|Split|Reset|Skin|Preset|Array|Module|Component|Dismantle|Lock|Glory|Wing|Pet|Stellar|Blade|Curse/,
  ],
  [
    '活动 / 任务',
    /Activity|Festival|Event|Daily|Task|Decade|Anniversary|Gather|Mars|ThreeBody|Zfb|Dy[A-Z]|Wx|Spring|Fools|Luck|StarDomain|StarRace|Starmap|Idle|Return|Card|Race|Token|Cup|Invite|Milestone|Story|Week|Period|Month|Newbie|Total|Welfare|Discount|Promotion|Trial|Protect|CatchUp|Fuel|Procure/,
  ],
];

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const relPath = (file) => path.relative(ROOT, file).split(path.sep).join('/');

/** 简单 glob：支持路径最后一段里的 `*`，返回排序后的文件列表。 */
function globFiles(pattern) {
  if (!pattern.includes('*')) return existsSync(pattern) ? [pattern] : [];
  const dir = path.dirname(pattern);
  const name = path.basename(pattern);
  if (!existsSync(dir)) return [];
  const rx = new RegExp(`^${name.split('*').map(escapeRegExp).join('.*')}$`);
  return readdirSync(dir)
    .filter((entry) => rx.test(entry))
    .sort()
    .map((entry) => path.join(dir, entry));
}

/** Python `json.dumps(v, ensure_ascii=False)` 的等价输出（默认分隔符带空格）。 */
function pyJsonDumps(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(pyJsonDumps).join(', ')}]`;
  if (typeof value === 'object') {
    return `{${Object.entries(value)
      .map(([key, item]) => `${JSON.stringify(key)}: ${pyJsonDumps(item)}`)
      .join(', ')}}`;
  }
  return JSON.stringify(value);
}

function parseArgs(argv) {
  const args = {
    bundle: DEFAULT_BUNDLE,
    auto: DEFAULT_AUTO,
    cloverEnv: DEFAULT_CLOVER_ENV,
    outJson: DEFAULT_JSON,
    outTs: DEFAULT_TS,
    outMd: DEFAULT_MD,
  };
  const keys = {
    '--bundle': 'bundle',
    '--auto': 'auto',
    '--clover-env': 'cloverEnv',
    '--json': 'outJson',
    '--ts': 'outTs',
    '--md': 'outMd',
  };
  for (let i = 0; i < argv.length; i++) {
    const field = keys[argv[i]];
    if (field !== undefined) {
      args[field] = argv[++i];
    }
  }
  return args;
}

/** 返回越过 s[i] 处括号的索引，能识别字符串。 */
function closing(s, i, openCh, closeCh) {
  let depth = 0;
  let quote = null;
  while (i < s.length) {
    const c = s[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === openCh) depth += 1;
    else if (c === closeCh) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  throw new Error('unbalanced brackets');
}

/** 按位于括号和字符串之外的逗号拆分。 */
function splitTop(s, seps = ',') {
  const parts = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  let quote = null;
  while (i < s.length) {
    const c = s[i];
    if (quote) {
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') depth -= 1;
    else if (depth === 0 && seps.includes(c)) {
      parts.push(s.slice(start, i));
      start = i + 1;
    }
    i += 1;
  }
  parts.push(s.slice(start));
  return parts;
}

/** 构造函数体的各条语句，按顶层的 ',' 和 ';' 拆分。 */
function topLevel(body) {
  return splitTop(body, ',;')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function dedupe(items) {
  return [...new Set(items)];
}

class Module {
  constructor(lineNo, line) {
    const m = HEADER.exec(line);
    if (m === null) throw new Error(`bad module header at line ${lineNo}`);
    this.line = lineNo;
    this.name = m[1];
    this.text = line;
    const depsStart = m[0].length - 1;
    const depsEnd = closing(line, depsStart, '[', ']');
    const inner = line.slice(depsStart + 1, depsEnd - 1).trim();
    this.deps = inner ? splitTop(inner).map((part) => part.trim().replace(/^"|"$/g, '')) : [];
    let k = line.indexOf('setters:[', depsEnd);
    const settersEnd = closing(line, k + 'setters:'.length, '[', ']');
    const setters = splitTop(line.slice(k + 'setters:['.length, settersEnd - 1));
    const fn = /\(function\(([\w$]*)\)\{/.exec(line.slice(depsEnd));
    this.exportFn = fn ? fn[1] : '\x00';
    // 本地名 -> "Dep.ts:Export"（命名绑定）或 "Dep.ts:*"（整个命名空间）
    this.bindings = new Map();
    this.deps.forEach((dep, index) => {
      const setter = setters[index];
      if (setter === undefined) return;
      for (const [local, exported] of Module.parseSetter(setter)) {
        this.bindings.set(local, `${dep.replace(/^[./]+/, '')}:${exported}`);
      }
    });
    k = line.indexOf('execute:function(){', settersEnd);
    this.body = line.slice(k + 'execute:function(){'.length);
  }

  static parseSetter(setter) {
    const m = /^\s*function\(([\w$]*)\)\{([\s\S]*)\}\s*$/.exec(setter);
    if (m === null) return [];
    const param = m[1];
    const body = m[2];
    const escaped = escapeRegExp(param);
    const out = [];
    const named = new RegExp(`(?<![\\w$.])(${IDENT})\\s*=\\s*${escaped}\\.([\\w$]+)`, 'g');
    for (const b of body.matchAll(named)) out.push([b[1], b[2]]);
    const whole = new RegExp(`(?<![\\w$.])(${IDENT})\\s*=\\s*${escaped}(?![\\w$.])`, 'g');
    for (const b of body.matchAll(whole)) out.push([b[1], '*']);
    return out;
  }

  resolve(expr) {
    // `o` 持有某个命令枚举时，把 'o.UpCmdBuy' 转为 'NetCmdEnum.ts:UpCmdBuy'，否则返回 null。
    // 这些枚举通过命名导出使用（`function(e){o=e.NetCmdEnum}`），因此命令是绑定导出
    // 的成员，而不是模块命名空间的成员。
    const m = new RegExp(`^(${IDENT})\\s*\\.\\s*(\\w+)\\s*$`).exec(expr.trim());
    if (m === null) return null;
    const binding = this.bindings.get(m[1]) ?? '';
    const dep = binding.includes(':') ? binding.slice(0, binding.lastIndexOf(':')) : '';
    return dep === 'NetCmdEnum.ts' || dep === 'NetCmdEnumWS.ts' ? `${dep}:${m[2]}` : null;
  }

  qualify(text) {
    // 把 `local.member` 改写为 `Export.member`（命名空间则为 `Dep.ts:member`）以便展示。
    const rx = new RegExp(`(?<![\\w$.])(${IDENT})\\.([\\w$]+)`, 'g');
    return text.replace(rx, (match, local, member) => {
      const binding = this.bindings.get(local);
      if (!binding) return match;
      const at = binding.lastIndexOf(':');
      const dep = binding.slice(0, at);
      const exported = binding.slice(at + 1);
      return exported === '*' ? `${dep}:${member}` : `${exported}.${member}`;
    });
  }
}

/** JS 初始化表达式 -> [value, kind]；kind 为 unset | literal | expr。 */
function literal(expr) {
  const e = expr.trim();
  if (e === 'void 0') return [null, 'unset'];
  if (e === '!0' || e === '!1') return [e === '!0', 'literal'];
  if (
    e.startsWith('"') ||
    e.startsWith('[') ||
    e.startsWith('{') ||
    e === 'null' ||
    e === 'true' ||
    e === 'false' ||
    /^-?\d+\.?\d*(?:e\d+)?$/.test(e)
  ) {
    try {
      return [JSON.parse(e), 'literal'];
    } catch {
      // 落到 expr
    }
  }
  return [e, 'expr'];
}

/** 枚举模块的 {name: id}（包括 UpCmd、DownCmd 等所有键族）。 */
function parseEnum(module) {
  const enumEntries = new RegExp(ENUM_ENTRY.source, 'g');
  return Object.fromEntries([...module.text.matchAll(enumEntries)].map((m) => [m[3], Math.trunc(Number(m[4]))]));
}

/**
 * 模块的请求类：[{export, base, fields, extra, cmd, ...}]。
 *
 * 只解析基类通过 `is_request_base` 的类：bundle 里有成千上万个 UI 类，其类体不适合
 * 交给括号匹配器处理，而且它们都没有命令。没有构造函数的类没有字段。
 */
function parseClasses(mod, isRequestBase) {
  const text = mod.text;
  const classes = [];
  const classRe = new RegExp(CLASS.source, 'g');
  for (const m of text.matchAll(classRe)) {
    const baseBinding = mod.bindings.get(m[2]) ?? m[2];
    if (!isRequestBase(baseBinding)) continue;
    const openBrace = m.index + m[0].length - 1;
    let classEnd;
    try {
      classEnd = closing(text, openBrace, '{', '}');
    } catch {
      continue;
    }
    const clsText = text.slice(openBrace, classEnd);
    const name = m[1];
    const base = m[2];
    let exported = name;
    if (name) {
      const em = new RegExp(
        String.raw`(?<![\w$])${escapeRegExp(mod.exportFn)}\("([\w$]+)",${escapeRegExp(name)}\)`,
      ).exec(text);
      if (em) exported = em[1];
    } else {
      // 匿名：`e("UpCmdX",class extends a{...})`
      const am = new RegExp(String.raw`${escapeRegExp(mod.exportFn)}\("([\w$]+)",?\s*$`).exec(
        text.slice(Math.max(0, m.index - 60), m.index),
      );
      if (am) exported = am[1];
    }
    let fields = [];
    let cmd = null;
    const extra = [];
    const cm = CTOR.exec(clsText.slice(1));
    if (cm) {
      let ctor = '';
      try {
        const ctorBrace = 1 + cm[0].length - 1;
        ctor = clsText.slice(ctorBrace + 1, closing(clsText, ctorBrace, '{', '}') - 1);
      } catch {
        ctor = '';
      }
      for (const st of topLevel(ctor)) {
        if (st.startsWith('this.head.cmdId=')) {
          cmd = mod.resolve(st.slice('this.head.cmdId='.length)) ?? cmd;
          continue;
        }
        const f = FIELD.exec(st);
        if (f === null) continue;
        let [value, kind] = literal(f[2]);
        if (kind === 'expr') value = mod.qualify(value);
        if (f[1] === 'protocolId' && mod.resolve(f[2])) {
          cmd = mod.resolve(f[2]);
          value = cmd.split(':').at(-1);
          kind = 'cmdname';
        }
        fields.push({ name: f[1], default: value, kind });
      }
    }
    // 被赋值两次的字段保留首次出现的位置和最终的值
    const fieldMap = new Map();
    for (const field of fields) fieldMap.set(field.name, field);
    fields = [...fieldMap.values()];
    const doCreateRe = /doCreate\(\)\{/g;
    for (const dm of clsText.matchAll(doCreateRe)) {
      let body = '';
      try {
        const brace = dm.index + dm[0].length - 1;
        body = clsText.slice(dm.index + dm[0].length, closing(clsText, brace, '{', '}') - 1);
      } catch {
        body = '';
      }
      for (const st of topLevel(body)) {
        if (st.startsWith('this.head.cmdId=')) {
          cmd = mod.resolve(st.slice('this.head.cmdId='.length)) ?? cmd;
        } else if (st.startsWith('this.') && st !== 'this.doCreate()') {
          extra.push(mod.qualify(st));
        }
      }
    }
    if (cmd === null && name) {
      // 紧跟在类体之后的静态 `n.protocolId=o.UpCmdX`
      const sm = new RegExp(`(?<![\\w$.])${escapeRegExp(name)}\\.protocolId=([^,;]+)`).exec(
        text.slice(classEnd, classEnd + 300),
      );
      if (sm) cmd = mod.resolve(sm[1]);
    }
    classes.push({
      export: exported,
      base: mod.bindings.get(base) ?? base,
      fields,
      extra,
      cmd,
      line: mod.line,
      module: mod.name,
    });
  }
  return classes;
}

/** 类体之外的 `x.head.cmdId=o.UpCmdY`；该命令对应的类是紧挨在它前面的 `new X`。 */
function parseDynamic(mod) {
  const out = [];
  const rx = new RegExp(`(${IDENT})\\.head\\.cmdId=(${IDENT})\\.(UpCmd\\w+)`, 'g');
  for (const m of mod.body.matchAll(rx)) {
    const cmd = mod.resolve(`${m[2]}.${m[3]}`);
    if (!cmd) continue;
    const before = mod.body.slice(Math.max(0, m.index - 400), m.index);
    const news = [...before.matchAll(new RegExp(`new (${IDENT})\\b`, 'g'))].map((n) => n[1]);
    const reuse = news.length > 0 ? (mod.bindings.get(news[news.length - 1]) ?? news[news.length - 1]) : null;
    out.push({
      cmd,
      module: mod.name,
      line: mod.line,
      class: reuse ? reuse.split(':').at(-1) : null,
    });
  }
  return out;
}

/** `case o.DownCmdX:` 分支及其读取的 `data` 字段（启发式）。 */
function parseHandlers(mod) {
  const out = [];
  const cases = [...mod.body.matchAll(new RegExp(`case\\s+(${IDENT})\\.(DownCmd\\w+):`, 'g'))].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    capture: m[1],
    name: m[2],
  }));
  const fns = [...mod.body.matchAll(new RegExp(`handleResponse\\((${IDENT})\\)\\{`, 'g'))].map((m) => ({
    start: m.index,
    name: m[1],
  }));
  cases.forEach((m, i) => {
    const cmd = mod.resolve(`${m.capture}.${m.name}`);
    if (!cmd) return;
    const end = i + 1 < cases.length ? cases[i + 1].start : mod.body.length;
    let branch = mod.body.slice(m.end, end);
    // 连续标签共享同一个分支：从它们之后开始
    for (;;) {
      const nxt = CASE_LABEL.exec(branch);
      if (nxt === null) break;
      branch = branch.slice(nxt[0].length);
    }
    let param = null;
    for (let j = fns.length - 1; j >= 0; j--) {
      if (fns[j].start < m.start) {
        param = fns[j].name;
        break;
      }
    }
    let reads = [];
    if (param) {
      const escapedParam = escapeRegExp(param);
      const aliases = [
        param,
        ...[
          ...branch.matchAll(new RegExp(`(?<![\\w$.])(${IDENT})\\s*=\\s*${escapedParam}\\.data(?![\\w$.])`, 'g')),
        ].map((a) => a[1]),
      ];
      for (const a of aliases) {
        if (a === param) {
          reads.push(
            ...[...branch.matchAll(new RegExp(`(?<![\\w$.])${escapeRegExp(a)}\\.data\\.([\\w$]+)`, 'g'))].map(
              (r) => r[1],
            ),
          );
        } else {
          reads.push(
            ...[...branch.matchAll(new RegExp(`(?<![\\w$.])${escapeRegExp(a)}\\.([\\w$]+)(?![\\w$(])`, 'g'))].map(
              (r) => r[1],
            ),
          );
        }
      }
    }
    reads = reads.filter((r) => !r.startsWith('_'));
    out.push({ down: cmd, fields: dedupe(reads) });
  });
  return out;
}

function parseConstants(modules) {
  const out = {};
  for (const name of ['Common2.ts', 'NetConstant.ts', 'NetErrorCode.ts']) {
    const mod = modules.find((m) => m.name === name);
    if (mod === undefined) continue;
    if (name === 'Common2.ts') {
      out.buildVersion = Math.trunc(Number(/static get buildVersion\(\)\{return (\d+)\}/.exec(mod.text)?.[1]));
      out.clientVersion = /static get clientVersion\(\)\{return"([^"]+)"/.exec(mod.text)?.[1];
      out.cdnUrl = /static get cdnUrl\(\)\{return"([^"]+)"/.exec(mod.text)?.[1];
    } else if (name === 'NetConstant.ts') {
      out.requestHeadVersion = Math.trunc(Number(/CLIENT_REQUEST_HEAD_VERSION=(\d+)/.exec(mod.text)?.[1]));
    } else {
      out.errorCodes = Object.fromEntries(
        [...mod.text.matchAll(/e\[e\.(\w+)=(-?[\d.e+]+)\]/g)].map((m) => [m[1], Math.trunc(Number(m[2]))]),
      );
    }
  }
  return out;
}

/** 组合配置文件中打包的每张表的 {name: [offset, length]}（大端序）。 */
function loadAutoEntries(file) {
  const data = readFileSync(file);
  const entries = new Map();
  let n = 0;
  while (n < data.length) {
    const nameLen = data.readInt32BE(n);
    const dataLen = data.readInt32BE(n + 4);
    const name = data.subarray(n + 8, n + 8 + nameLen).toString('utf8');
    entries.set(name, [n + 8 + nameLen, dataLen]);
    n += 8 + nameLen + dataLen;
  }
  return [data, entries];
}

/** cfg_zone_data 行：ZoneData { desc, id, url, url2, wss } —— 大端序 int32 字符串索引。 */
function parseZoneTable(data, entries) {
  const [off, length] = entries.get('cfg_zone_data');
  const d = data.subarray(off, off + length);
  const stringsAt = d.readInt32BE(0);
  const count = d.readInt16BE(stringsAt);
  const strings = [];
  for (let i = 0; i < count; i++) {
    const o = d.readInt32BE(stringsAt + 2 + 6 * i);
    const ln = d.readInt16BE(stringsAt + 2 + 6 * i + 4);
    strings.push(d.subarray(o, o + ln).toString('utf8'));
  }
  const rows = d.readInt16BE(260 + 4);
  const zones = [];
  for (let i = 0; i < rows; i++) {
    const ptr = d.readInt32BE(266 + 4 * i);
    const desc = d.readInt32BE(ptr);
    const zid = d.readInt32BE(ptr + 4);
    const url = d.readInt32BE(ptr + 8);
    const url2 = d.readInt32BE(ptr + 12);
    const wss = d.readInt32BE(ptr + 16);
    zones.push({
      id: zid,
      desc: strings[desc],
      url: strings[url],
      url2: strings[url2],
      wss: strings[wss],
      const: ZONE_NAMES[zid] ?? null,
    });
  }
  return zones;
}

function categorize(name) {
  const body = name.startsWith('UpCmd') ? name.slice(5) : name;
  for (const [label, pattern] of CATEGORIES) if (pattern.test(body)) return label;
  return '其他';
}

/** `name`、`name=value` 或 `name=<expr>`，用 ', ' 连接；表示 unset 的 null 值只输出名字。 */
function fieldList(fields, limit = null) {
  const parts = [];
  for (const f of fields) {
    if (f.name === 'head') continue;
    if (f.kind === 'unset') parts.push(f.name);
    else if (f.kind === 'literal') parts.push(`${f.name}=${pyJsonDumps(f.default)}`);
    else parts.push(`${f.name}=<${f.default}>`);
  }
  if (limit && parts.length > limit) return `${parts.slice(0, limit).join(', ')} …(+${parts.length - limit})`;
  return parts.join(', ');
}

/** TypeScript 字符串字面量联合类型，每行一个名称，按给定顺序排列。 */
function unionType(name, names, doc) {
  const lines = [`/** ${doc} */`, `export type ${name} =`];
  lines.push(...names.map((n, i) => `  | '${n}'${i === names.length - 1 ? ';' : ''}`));
  return lines;
}

/** 把目录中的名称导出为 `@ltzj/protocol` 的 TypeScript 类型（仅类型，不含运行时内容）。 */
function writeTs(catalog, outPath) {
  const cmds = catalog.commands;
  const http = cmds.filter((c) => c.channel === 'http').map((c) => c.name);
  const ws = cmds.filter((c) => c.channel === 'ws').map((c) => c.name);
  const codes = Object.entries(catalog.constants.errorCodes ?? {})
    .sort((a, b) => a[1] - b[1])
    .map(([key]) => key);
  const L = ['// 由 `node scripts/net/catalog.mjs` 生成；请勿手动编辑。', `// 来源主包：${catalog.source.bundle}`, ''];
  L.push(...unionType('HttpCommandName', http, '`NetCmdEnum` 的上行命令（HTTP 通道），按 cmdId 顺序排列。'));
  L.push('');
  L.push(...unionType('WsCommandName', ws, '`NetCmdEnumWS` 的上行命令（Pomelo WebSocket 通道），按 cmdId 顺序排列。'));
  L.push('');
  L.push(...unionType('ErrorCodeName', codes, '`NetErrorCode.ts` 中的名称，按错误码顺序排列。'));
  L.push('');
  L.push(
    '/** `NetCmdEnum` 与 `NetCmdEnumWS` 中的上行命令数量。 */',
    `export const HTTP_COMMAND_COUNT = ${http.length};`,
    `export const WS_COMMAND_COUNT = ${ws.length};`,
  );
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${L.join('\n')}\n`);
}

function writeMd(catalog, outPath) {
  const cmds = catalog.commands;
  const consts = catalog.constants;
  const L = [
    '# 接口目录（自动生成）',
    '',
    `> 由 \`node scripts/net/catalog.mjs\` 从 \`${catalog.source.bundle}\` 生成，请勿手改。`,
    '> 完整字段、默认值和响应字段以 `packages/protocol/data/api.json` 为准；说明见 `docs/api.md`。',
    '',
  ];
  L.push('## 常量', '', '| 项 | 值 |', '|---|---|');
  for (const [k, v] of Object.entries(consts)) {
    if (k !== 'errorCodes') L.push(`| ${k} | \`${pyJsonDumps(v)}\` |`);
  }
  L.push(`| channel / env | \`${catalog.cloverEnv.channel ?? 'None'} / ${catalog.cloverEnv.env ?? 'None'}\` |`, '');
  L.push(
    '## 区服（cfg_zone_data）',
    '',
    '| id | 常量 | 名称 | url | 备用 url | 实时战斗 wss |',
    '|---|---|---|---|---|---|',
  );
  for (const z of catalog.zones) {
    if (z.id <= 12) {
      L.push(
        `| ${z.id} | ${z.const ?? ''} | ${z.desc} | \`${z.url}\` | ${z.url2 ? `\`${z.url2}\`` : '—'} | ${z.wss ? `\`${z.wss}\`` : '—'} |`,
      );
    }
  }
  const dev = catalog.zones.filter((z) => z.id > 12);
  if (dev.length > 0) L.push(`| 13+ | | 开发机 ×${dev.length} | \`http://192.168.x.x:18080/p.f\` | | |`);
  const http = cmds.filter((c) => c.channel === 'http');
  const ws = cmds.filter((c) => c.channel === 'ws');
  L.push(
    '',
    `## HTTP 通道命令（${http.length} 个上行，按 cmdId）`,
    '',
    'POST `<zone.url>/p.f`，请求体 = `ns.e`/`ns.ge` 加密后的 JSON。字段列：`name` 为不设则不发送，' +
      '`name=value` 为默认值，`name=<expr>` 为运行时表达式。',
    '',
    '| id | 上行命令 | 请求类 | 字段 | 下行 | 处理模块 |',
    '|---|---|---|---|---|---|',
  );
  for (const c of http) {
    L.push(
      `| ${c.id} | \`${c.name}\` | ${c.class ? `\`${c.class}\`` : '—'} | ${fieldList(c.fields, 14) || '—'} | ${
        c.down ? `${c.downId} \`${c.down}\`` : '—'
      } | ${(catalog.handlers[c.name] ?? []).map((h) => h.module).join(', ') || '—'} |`,
    );
  }
  L.push(
    '',
    `## WebSocket 通道命令（${ws.length} 个上行；Pomelo 封帧，消息体 = JSON + \`NetUtils.xorBytes\` 异或，不经 ns）`,
    '',
    '入口 `wss://…/p.u`，需先由 `UpCmdLateLogin` 拿到 `secret`。本目录未实现该通道的收发。',
    '',
    '| id | 上行命令 | 请求类 | 字段 | 下行 |',
    '|---|---|---|---|---|',
  );
  for (const c of ws) {
    L.push(
      `| ${c.id} | \`${c.name}\` | ${c.class ? `\`${c.class}\`` : '—'} | ${fieldList(c.fields, 14) || '—'} | ${
        c.down ? `${c.downId} \`${c.down}\`` : '—'
      } |`,
    );
  }
  const groups = new Map();
  for (const c of http) {
    const label = categorize(c.name);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(c);
  }
  L.push('', '## HTTP 命令按功能分组（按命令名关键字归类，仅供导航）', '');
  for (const label of [...CATEGORIES.map((c) => c[0]), '其他']) {
    if (!groups.has(label)) continue;
    const group = groups.get(label);
    L.push(`### ${label}（${group.length}）`, '', '| id | 上行命令 | 字段 |', '|---|---|---|');
    for (const c of group) L.push(`| ${c.id} | \`${c.name}\` | ${fieldList(c.fields, 10) || '—'} |`);
    L.push('');
  }
  const byName = new Map(cmds.map((c) => [c.name, c]));
  const handled = Object.fromEntries(Object.entries(catalog.handlers).filter(([k]) => byName.has(k)));
  L.push(
    '## 响应字段（启发式：只覆盖写法为 `case X.DownCmdY:` 的集中处理器，字段为分支里读到的 `data` 顶层键）',
    '',
    '| 上行命令 | 下行命令 | 处理模块: 读取的字段 |',
    '|---|---|---|',
  );
  for (const up of Object.keys(handled).sort((a, b) => byName.get(a).id - byName.get(b).id)) {
    const down = byName.get(up).down ? `${byName.get(up).downId} \`${byName.get(up).down}\`` : '—';
    const mods = handled[up].map((h) => `${h.module}: ${h.fields.slice(0, 12).join(', ') || '—'}`).join('<br>');
    L.push(`| \`${up}\` | ${down} | ${mods} |`);
  }
  L.push('', '## 错误码（NetErrorCode）', '', '| code | 名称 |', '|---|---|');
  const codes = consts.errorCodes ?? {};
  for (const [k, v] of Object.entries(codes).sort((a, b) => a[1] - b[1])) L.push(`| ${v} | \`${k}\` |`);
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${L.join('\n')}\n`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  // 在 scripts/hotupdate/apply.mjs 运行后，线上协议来自热更新后的 bundle，而不是 APK 的
  let bundleGlob = args.bundle;
  let autoGlob = args.auto;
  const stateFile = path.join(ROOT, 'hot-update', 'current.json');
  if (args.bundle === DEFAULT_BUNDLE && existsSync(stateFile)) {
    const current = JSON.parse(readFileSync(stateFile, 'utf8'));
    if (current.bundle) bundleGlob = path.join(ROOT, current.bundle);
    const hotAuto = globFiles(
      path.join(ROOT, current.dir ?? '', 'assets/resources/native/1b/1bac6736-a930-4dfe-b683-82e9235c5094.*.bin'),
    );
    if (args.auto === DEFAULT_AUTO && hotAuto.length > 0) autoGlob = hotAuto[0];
  }

  const bundle = globFiles(bundleGlob)[0];
  if (bundle === undefined) throw new Error(`no bundle matches ${bundleGlob}`);
  const modules = readFileSync(bundle, 'utf8')
    .split(/\r?\n/)
    .map((line, index) => (HEADER.test(line) ? new Module(index + 1, line) : null))
    .filter((mod) => mod !== null);
  const byName = new Map(modules.map((m) => [m.name, m]));
  const enumHttp = parseEnum(byName.get('NetCmdEnum.ts'));
  const enumWs = parseEnum(byName.get('NetCmdEnumWS.ts'));
  const consts = parseConstants(modules);

  // 请求类：继承请求基类的类，或（间接）继承另一个请求类的类
  const isRequestBase = (binding, exports) => {
    const at = binding.lastIndexOf(':');
    const dep = at < 0 ? '' : binding.slice(0, at);
    const exported = at < 0 ? binding : binding.slice(at + 1);
    return REQUEST_BASES.has(dep) || exports.has(exported);
  };
  let requestExports = new Set();
  let classes = [];
  for (let round = 0; round < 4; round++) {
    classes = modules.flatMap((m) => parseClasses(m, (binding) => isRequestBase(binding, requestExports)));
    const exports = new Set(classes.map((c) => c.export).filter(Boolean));
    if ([...exports].every((entry) => requestExports.has(entry))) break;
    requestExports = new Set([...requestExports, ...exports]);
  }
  const bases = Object.fromEntries(classes.filter((c) => c.export).map((c) => [c.export, c.base.split(':').at(-1)]));
  /** 从当前类沿基类链向外的所有导出名，最外层在最后。 */
  const chain = (exported) => {
    const seen = [];
    let current = exported;
    while (current in bases && !seen.includes(current)) {
      seen.push(current);
      current = bases[current];
    }
    return [...seen, current];
  };
  /** 为一个命令关联携带它的请求类，以及它继承的请求类。 */
  const attach = (entry, cls) => {
    const lineage = chain(cls.export);
    let fields = [...cls.fields];
    for (const ancestor of lineage.slice(1)) {
      // 最近的在前；RequestDataBase 自身的字段属于会话，而非每个命令
      if (ancestor === 'PveGameRequestDataBase') {
        const inherited = classes.find((c) => c.export === ancestor);
        if (inherited) fields = [...inherited.fields.map((f) => ({ ...f, inherited: true })), ...fields];
      }
    }
    for (const f of fields) {
      if (f.kind === 'cmdname') {
        // SimpleRequestData 子类把 id 保留为自身属性
        f.default = entry.id;
        f.kind = 'literal';
      }
    }
    Object.assign(entry, {
      class: cls.export,
      classModule: cls.module,
      base: cls.base,
      baseChain: lineage,
      fields,
      extra: cls.extra,
      line: cls.line,
      encrypt: lineage.includes('PveGameRequestDataBase') ? 'ge' : 'e',
    });
  };

  // 命令表：两个枚举中的每个 UpCmd 对应一行
  const commands = new Map();
  for (const [enumName, enumMap, channel] of [
    ['NetCmdEnum.ts', enumHttp, 'http'],
    ['NetCmdEnumWS.ts', enumWs, 'ws'],
  ]) {
    const downById = new Map();
    for (const [key, id] of Object.entries(enumMap)) {
      if (key !== 'DownCmdNone' && (key.startsWith('DownCmd') || key.startsWith('DowCmd'))) downById.set(id, key);
    }
    for (const [cname, cid] of Object.entries(enumMap).sort((a, b) => a[1] - b[1])) {
      if (!cname.startsWith('UpCmd') || cname === 'UpCmdNone') continue;
      const downName = downById.get(cid + 1000) ?? null;
      commands.set(`${enumName}:${cname}`, {
        name: cname,
        id: cid,
        channel,
        down: downName,
        downId: downName ? cid + 1000 : null,
        class: null,
        classModule: null,
        base: null,
        baseChain: [],
        fields: [],
        extra: [],
        encrypt: 'e',
        line: null,
        reusedBy: [],
      });
    }
  }

  for (const cls of classes) {
    if (cls.cmd !== null && commands.has(cls.cmd) && commands.get(cls.cmd).class === null) {
      attach(commands.get(cls.cmd), cls);
    }
  }

  // 通过给另一个类的实例重新打标发送的命令：`n.head.cmdId=o.UpCmdY`
  for (const mod of modules) {
    for (const d of parseDynamic(mod)) {
      const entry = commands.get(d.cmd);
      if (entry === undefined) continue;
      if (entry.class === null && d.class) {
        const src = classes.find((c) => c.export === d.class);
        if (src) {
          attach(entry, src);
          entry.line = d.line;
          entry.classModule = `${d.module} (retag)`;
        }
      }
      entry.reusedBy.push({ module: d.module, line: d.line, class: d.class });
    }
  }

  // 重新打标的命令沿用其复用类的字段，因此它自身的类名不同
  for (const entry of commands.values()) {
    entry.reusedBy = entry.reusedBy.filter((u) => u.class !== entry.class);
  }

  const handlerMap = new Map();
  for (const mod of modules) {
    for (const h of parseHandlers(mod)) {
      const key = h.down.split(':').at(-1);
      if (!handlerMap.has(key)) handlerMap.set(key, []);
      handlerMap.get(key).push({ module: mod.name, fields: h.fields });
    }
  }
  // 将每个处理器归属到它所响应的上行命令，使用上行命令名作为键
  const byDown = new Map([...commands.values()].filter((c) => c.down).map((c) => [c.down, c.name]));
  const handlers = Object.fromEntries([...handlerMap].map(([key, value]) => [byDown.get(key) ?? key, value]));

  let zones = [];
  let tables = 0;
  const autos = globFiles(autoGlob);
  if (autos.length > 0) {
    const [data, entries] = loadAutoEntries(autos[0]);
    zones = parseZoneTable(data, entries);
    tables = entries.size;
  }
  let env = {};
  if (existsSync(args.cloverEnv)) {
    for (const m of readFileSync(args.cloverEnv, 'utf8').matchAll(/(\w+)\s*:\s*("[^"]*"|true|false|-?[\d.]+)/g)) {
      env[m[1]] = JSON.parse(m[2]);
    }
  }
  if (Object.keys(env).length === 0) {
    // 全新 clone 没有解包 APK：沿用已跟踪目录里的 cloverEnv
    const existing = path.join(ROOT, 'packages/protocol/data/api.json');
    if (existsSync(existing)) {
      try {
        env = JSON.parse(readFileSync(existing, 'utf8')).cloverEnv ?? {};
      } catch {
        env = {};
      }
    }
  }

  const catalog = {
    source: {
      bundle: relPath(bundle),
      modules: modules.length,
      configAuto: autos.length > 0 ? relPath(autos[0]) : null,
      configTables: tables,
    },
    constants: consts,
    cloverEnv: env,
    zones,
    commands: [...commands.values()].sort((a, b) => {
      if ((a.channel !== 'http') !== (b.channel !== 'http')) return a.channel !== 'http' ? 1 : -1;
      return a.id - b.id;
    }),
  };
  catalog.handlers = handlers;
  mkdirSync(path.dirname(args.outJson), { recursive: true });
  writeFileSync(args.outJson, JSON.stringify(catalog, null, 1));
  writeTs(catalog, args.outTs);
  writeMd(catalog, args.outMd);
  const http = catalog.commands.filter((c) => c.channel === 'http');
  console.log(`modules ${modules.length}, config tables ${tables}, zones ${zones.length}`);
  console.log(
    `commands: http ${http.length} (with class ${http.filter((c) => c.class).length}), ws ${
      catalog.commands.length - http.length
    } (with class ${catalog.commands.filter((c) => c.channel === 'ws' && c.class).length})`,
  );
  console.log(`handlers attributed: ${Object.keys(handlers).length} down commands`);
  console.log(`wrote ${relPath(args.outJson)}, ${relPath(args.outTs)}, ${relPath(args.outMd)}`);
  return 0;
}

process.exitCode = main();
