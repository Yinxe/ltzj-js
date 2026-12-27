#!/usr/bin/env node
// Pretty-print single modules of the decrypted SystemJS bundle (one minified module per line) so
// they can be read like source. Each output file starts with a comment that says which local
// variable each dependency's export is bound to (`r ← ./X.ts.Y`).
//
//   node scripts/decrypt/bundle_module.mjs BUNDLE --list [REGEX]
//   node scripts/decrypt/bundle_module.mjs BUNDLE --out DIR Name.ts [Name.ts ...]
//
// Uses whatever @babel/parser and @babel/generator the workspace already has (they come with the
// frontend toolchain); nothing is downloaded.

import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';

const HEADER = /^System\.register\("([^"]+)",\[/;
const PREFIX = 'chunks:///_virtual/';

const here = path.dirname(fileURLToPath(import.meta.url));

function babel(name) {
  try {
    return createRequire(import.meta.url)(name);
  } catch {
    // pnpm keeps the packages' own dependencies in node_modules/.pnpm/node_modules
    return createRequire(import.meta.url)(path.join(here, '../../node_modules/.pnpm/node_modules', name));
  }
}

function parseArgs(argv) {
  const out = { bundle: undefined, list: false, regex: undefined, outDir: undefined, names: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--list') out.list = true;
    else if (arg === '--out') out.outDir = argv[++i];
    else if (out.bundle === undefined) out.bundle = arg;
    else if (out.list && out.regex === undefined) out.regex = arg;
    else out.names.push(arg);
  }
  if (out.bundle === undefined) {
    console.error('usage: bundle_module.mjs BUNDLE (--list [REGEX] | --out DIR Name.ts...)');
    process.exit(2);
  }
  return out;
}

/** Every node below `root`, depth first. */
function* walk(root) {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === null || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    if (typeof node.type === 'string') yield node;
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'range') continue;
      stack.push(node[key]);
    }
  }
}

/**
 * `function (t) { e = t.cclegacy; n = t.Tracer }` → which local each of the module's imports is
 * bound to. Returns one line per dependency.
 */
function importBindings(deps, registerFunction, generate) {
  const returned = registerFunction.body.body.find((statement) => statement.type === 'ReturnStatement');
  const object = returned?.argument;
  const setters = object?.type === 'ObjectExpression'
    ? (object.properties.find((property) => property.key?.name === 'setters' || property.key?.value === 'setters')?.value)
    : undefined;
  const lines = [];
  for (let i = 0; i < deps.length; i++) {
    const setter = setters?.elements?.[i];
    const dep = generate(deps[i]).code;
    if (setter?.type !== 'FunctionExpression') {
      lines.push(`//   dep ${i}: ${dep}`);
      continue;
    }
    const parameter = setter.params[0]?.name;
    const bound = [];
    for (const statement of setter.body.body) {
      if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'AssignmentExpression') continue;
      const { left, right } = statement.expression;
      if (right.type === 'MemberExpression' && right.object.type === 'Identifier' && right.object.name === parameter) {
        bound.push(`${generate(left).code} ← ${generate(right.property).code}`);
      } else if (right.type === 'Identifier' && right.name === parameter) {
        bound.push(`${generate(left).code} ← (default)`);
      }
    }
    lines.push(`//   dep ${i}: ${dep}   ${bound.join(', ')}`);
  }
  return lines;
}

function pretty(line) {
  const { parse } = babel('@babel/parser');
  const generate = babel('@babel/generator').default;
  const ast = parse(line, { sourceType: 'script', allowReturnOutsideFunction: true });
  const call = ast.program.body[0]?.expression;
  const registerFunction = call?.arguments?.[2];
  const body = registerFunction?.body;
  if (call?.type !== 'CallExpression' || body?.type !== 'BlockStatement') throw new Error('not a System.register line');
  const imports = importBindings(call.arguments[1].elements, registerFunction, generate);
  const code = generate(body, { compact: false, comments: true, jsescOption: { minimal: true } }).code;
  return `${imports.join('\n')}\n\n${code}\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.outDir !== undefined && !args.list) mkdirSync(args.outDir, { recursive: true });
  const regex = args.list && args.regex !== undefined ? new RegExp(args.regex, 'i') : undefined;
  const wanted = new Map(args.names.map((name) => [name.startsWith(PREFIX) ? name.slice(PREFIX.length) : name, false]));
  const input = readline.createInterface({ input: createReadStream(args.bundle, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of input) {
    const match = HEADER.exec(line);
    if (match === null) continue;
    const name = match[1].slice(PREFIX.length);
    if (args.list) {
      if (regex === undefined || regex.test(name)) console.log(`${String(line.length).padStart(8)}  ${name}`);
      continue;
    }
    if (!wanted.has(name)) continue;
    const file = path.join(args.outDir, `${name.replace(/\//g, '__')}.js`);
    writeFileSync(file, pretty(line));
    wanted.set(name, true);
  }
  const missing = [...wanted].filter(([, found]) => !found).map(([name]) => name);
  if (missing.length > 0) {
    console.error(`not in the bundle: ${missing.join(', ')}`);
    process.exitCode = 1;
  } else if (!args.list) {
    console.log(`${wanted.size} module(s) written to ${args.outDir}`);
  }
}

await main();
