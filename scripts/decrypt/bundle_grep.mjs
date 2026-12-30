#!/usr/bin/env node
// 搜索解密后的 SystemJS bundle 的工具（每行一个模块，行最长可达数 MB）。
//
//   node scripts/decrypt/bundle_grep.mjs BUNDLE ctx REGEX [-w WIDTH] [-m MAX] [-l LINES]
//   node scripts/decrypt/bundle_grep.mjs BUNDLE dep DEP [-w WIDTH] [-m MAX]
//
// ctx   打印每个正则命中，并在两侧各带 WIDTH 个字符的上下文
// dep   对每个导入了 DEP（如 "./ns.ts"）的模块，解析哪些局部变量绑定了它的哪些导出，
//       并打印通过这些变量进行的成员访问

import { readFileSync } from 'node:fs';

const HEADER = /^System\.register\("([^"]+)",\[/;
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 按位于括号和字符串之外的逗号拆分。 */
function splitTop(s) {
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
    else if (c === ',' && depth === 0) {
      parts.push(s.slice(start, i));
      start = i + 1;
    }
    i += 1;
  }
  parts.push(s.slice(start));
  return parts;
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

function show(line, lineno, start, end, width, label = '') {
  const base = Math.max(0, start - width);
  const ctx = line.slice(base, Math.min(line.length, end + width));
  console.log(
    `  ${label}${lineno}:${start}  ${ctx.slice(0, start - base)}«${line.slice(start, end)}»${ctx.slice(end - base)}`,
  );
}

function runCtx(lines, pattern, width, limit, only) {
  const rx = new RegExp(pattern, 'g');
  let shown = 0;
  for (let index = 0; index < lines.length; index++) {
    const lineno = index + 1;
    const line = lines[index];
    if (only.size > 0 && !only.has(lineno)) continue;
    for (const m of line.matchAll(rx)) {
      if (shown >= limit) {
        console.log('  ... limit reached');
        return;
      }
      show(line, lineno, m.index, m.index + m[0].length, width);
      shown += 1;
    }
  }
  console.log(`hits: ${shown}`);
}

function runDep(lines, dep, width, limit) {
  for (let index = 0; index < lines.length; index++) {
    const lineno = index + 1;
    const line = lines[index];
    const m = HEADER.exec(line);
    if (m === null) continue;
    const depsEnd = closing(line, m[0].length - 1, '[', ']');
    const deps = splitTop(line.slice(m[0].length, depsEnd - 1)).map((part) => part.trim().replace(/^"|"$/g, ''));
    if (!deps.includes(dep)) continue;
    const k = line.indexOf('setters:[', depsEnd);
    const setters = splitTop(
      line.slice(k + 'setters:['.length, closing(line, k + 'setters:['.length - 1, '[', ']') - 1),
    );
    const setter = setters[deps.indexOf(dep)];
    if (setter === undefined) continue;
    const param = /function\s*\(\s*([A-Za-z_$][\w$]*)\s*\)?\s*\{([\s\S]*)\}\s*$/.exec(setter);
    if (param === null) continue;
    const p = param[1];
    // `local = PARAM.export` 绑定一个导出；`local = PARAM` 绑定整个命名空间
    const bound = new Map();
    const whole = new RegExp(`^\\s*(?:var\\s+)?([A-Za-z_$][\\w$]*)\\s*=\\s*${escapeRegExp(p)}\\s*;?\\s*$`).exec(
      param[2],
    );
    if (whole) bound.set(whole[1], new Set(['*']));
    const named = new RegExp(`(?<![\\w$.])([A-Za-z_$][\\w$]*)\\s*=\\s*${escapeRegExp(p)}\\.([A-Za-z_$][\\w$]*)`, 'g');
    for (const b of param[2].matchAll(named)) {
      if (!bound.has(b[1])) bound.set(b[1], new Set());
      bound.get(b[1]).add(b[2]);
    }
    console.log(
      `${lineno}  ${m[1]}  ${[...bound]
        .map(([v, exports]) => `${v}<-${p}.${[...exports].sort().join('|')}`)
        .join(', ')}`,
    );
    let shown = 0;
    for (const [v, exports] of bound) {
      // 命名绑定时为 VAR.export(...)，VAR 持有默认导出时为 VAR(...)
      const rx = new RegExp(`(?<![\\w$.])${escapeRegExp(v)}(?:\\.([A-Za-z_$][\\w$]*))?\\s*\\(`, 'g');
      for (const b of line.matchAll(rx)) {
        const member = b[1] ?? null;
        // 命名空间对象只通过其成员读取；函数绑定则直接调用
        if (exports.has('*') && member === null) continue;
        if (!exports.has('*') && member !== null && !exports.has(member)) continue;
        if (shown >= limit) {
          console.log('  ... limit reached');
          break;
        }
        show(line, lineno, b.index, b.index + b[0].length, width);
        shown += 1;
      }
    }
  }
}

function parseArgs(argv) {
  const args = { bundle: undefined, mode: undefined, pattern: undefined, width: 100, max: 40, lines: '' };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-w' || arg === '--width') args.width = Number(argv[++i]);
    else if (arg === '-m' || arg === '--max') args.max = Number(argv[++i]);
    else if (arg === '-l' || arg === '--lines') args.lines = argv[++i];
    else positional.push(arg);
  }
  [args.bundle, args.mode, args.pattern] = positional;
  if (args.bundle === undefined || (args.mode !== 'ctx' && args.mode !== 'dep') || args.pattern === undefined) {
    console.error(
      'usage: bundle_grep.mjs BUNDLE ctx REGEX [-w WIDTH] [-m MAX] [-l LINES]\n' +
        '       bundle_grep.mjs BUNDLE dep DEP [-w WIDTH] [-m MAX]',
    );
    process.exit(2);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const lines = readFileSync(args.bundle, 'utf8').split('\n');
  if (args.mode === 'ctx') {
    const only = new Set(
      args.lines
        .split(',')
        .filter((x) => x !== '')
        .map(Number),
    );
    runCtx(lines, args.pattern, args.width, args.max, only);
  } else {
    runDep(lines, args.pattern, args.width, args.max);
  }
  return 0;
}

process.exitCode = main();
