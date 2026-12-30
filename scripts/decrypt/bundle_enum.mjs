#!/usr/bin/env node
// 打印游戏字符串枚举的成员（`e("Name", function (e) { return e[e.A = 0] = "A", ... }({}))`）。
//
//   node scripts/decrypt/bundle_enum.mjs BUNDLE Name [Name ...]
//
// 如果某个名字在当前版本里不是枚举，会输出 `not found`；名字按完全匹配处理。

import { readFileSync } from 'node:fs';

const ENUM_START = /"([A-Za-z0-9_]+)",\s*function\s*\(\w+\)\s*\{\s*return\s*(.*?)}\(\{\}\)\)/g;
const MEMBER = /\w+\[\w+\.([A-Za-z0-9_]+)\s*=\s*(-?\d+)\]\s*=\s*"\1"/g;

function main() {
  const argv = process.argv.slice(2);
  if (argv.length < 2) {
    console.error('usage: bundle_enum.mjs BUNDLE Name [Name ...]');
    return 2;
  }
  const [bundle, ...names] = argv;
  const wanted = new Set(names);
  const found = new Map();
  const lines = readFileSync(bundle, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    for (const match of line.matchAll(ENUM_START)) {
      const name = match[1];
      if (wanted.has(name) && !found.has(name)) {
        const members = [...match[2].matchAll(MEMBER)].map((m) => [m[1], m[2]]);
        if (members.length > 0) found.set(name, members);
      }
    }
    if (found.size === wanted.size) break;
  }
  for (const name of names) {
    const members = found.get(name);
    console.log(
      `${name}: ${members === undefined ? 'not found' : members.map(([key, value]) => `${key}=${value}`).join(', ')}`,
    );
  }
  return 0;
}

process.exitCode = main();
