#!/usr/bin/env python3
"""搜索解密后的 SystemJS bundle 的工具（每行一个模块，行最长可达数 MB）。

    python3 -I scripts/decrypt/bundle_grep.py BUNDLE ctx REGEX [-w WIDTH] [-m MAX] [-l LINES]
    python3 -I scripts/decrypt/bundle_grep.py BUNDLE dep DEP [-w WIDTH] [-m MAX]

ctx   打印每个正则命中，并在两侧各带 WIDTH 个字符的上下文
dep   对每个导入了 DEP（如 "./ns.ts"）的模块，解析哪些局部变量绑定了它的哪些导出，
      并打印通过这些变量进行的成员访问"""

import argparse
import re
import sys

HEADER = re.compile(r'^System\.register\("([^"]+)",\[')


def split_top(s):
    """按位于括号和字符串之外的逗号拆分。"""
    parts, depth, start, i, quote = [], 0, 0, 0, None
    while i < len(s):
        c = s[i]
        if quote:
            if c == "\\":
                i += 2
                continue
            if c == quote:
                quote = None
        elif c in "\"'`":
            quote = c
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
        elif c == "," and depth == 0:
            parts.append(s[start:i])
            start = i + 1
        i += 1
    parts.append(s[start:])
    return parts


def closing(s, i, open_ch, close_ch):
    """返回越过 s[i] 处括号的索引，能识别字符串。"""
    depth, quote = 0, None
    while i < len(s):
        c = s[i]
        if quote:
            if c == "\\":
                i += 1
            elif c == quote:
                quote = None
        elif c in "\"'`":
            quote = c
        elif c == open_ch:
            depth += 1
        elif c == close_ch:
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    raise ValueError("unbalanced brackets")


def show(line, lineno, start, end, width, label=""):
    ctx = line[max(0, start - width): min(len(line), end + width)]
    print("  %s%d:%d  %s«%s»%s" % (label, lineno, start, ctx[: start - max(0, start - width)], line[start:end], ctx[end - max(0, start - width):]))


def run_ctx(lines, pattern, width, limit, only):
    rx = re.compile(pattern)
    shown = 0
    for lineno, line in enumerate(lines, 1):
        if only and lineno not in only:
            continue
        for m in rx.finditer(line):
            if shown >= limit:
                print("  ... limit reached")
                return
            show(line, lineno, m.start(), m.end(), width)
            shown += 1
    print("hits: %d" % shown)


def run_dep(lines, dep, width, limit):
    for lineno, line in enumerate(lines, 1):
        m = HEADER.match(line)
        if not m:
            continue
        deps_end = closing(line, m.end() - 1, "[", "]")
        deps = [p.strip().strip("\"") for p in split_top(line[m.end(): deps_end - 1])]
        if dep not in deps:
            continue
        k = line.index("setters:[", deps_end)
        setters = split_top(line[k + len("setters:["): closing(line, k + len("setters:[") - 1, "[", "]") - 1])
        setter = setters[deps.index(dep)]
        param = re.search(r"function\s*\(\s*([A-Za-z_$][\w$]*)\s*\)?\s*\{(.*)\}\s*$", setter, re.S)
        if not param:
            continue
        p = param.group(1)
        # `local = PARAM.export` 绑定一个导出；`local = PARAM` 绑定整个命名空间
        bound = {}
        whole = re.fullmatch(r"\s*(?:var\s+)?([A-Za-z_$][\w$]*)\s*=\s*%s\s*;?\s*" % re.escape(p), param.group(2))
        if whole:
            bound[whole.group(1)] = {"*"}
        for b in re.finditer(r"(?<![\w$.])([A-Za-z_$][\w$]*)\s*=\s*%s\.([A-Za-z_$][\w$]*)" % re.escape(p), param.group(2)):
            bound.setdefault(b.group(1), set()).add(b.group(2))
        print("%d  %s  %s" % (lineno, m.group(1), ", ".join("%s<-%s.%s" % (v, p, "|".join(sorted(e))) for v, e in bound.items())))
        shown = 0
        for v, exports in bound.items():
            # 命名绑定时为 VAR.export(...)，VAR 持有默认导出时为 VAR(...)
            rx = re.compile(r"(?<![\w$.])%s(?:\.([A-Za-z_$][\w$]*))?\s*\(" % re.escape(v))
            for b in rx.finditer(line):
                member = b.group(1)
                # 命名空间对象只通过其成员读取；函数绑定则直接调用
                if "*" in exports and member is None:
                    continue
                if "*" not in exports and member is not None and member not in exports:
                    continue
                if shown >= limit:
                    print("  ... limit reached")
                    break
                show(line, lineno, b.start(), b.end(), width)
                shown += 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("bundle")
    ap.add_argument("mode", choices=("ctx", "dep"))
    ap.add_argument("pattern")
    ap.add_argument("-w", "--width", type=int, default=100)
    ap.add_argument("-m", "--max", type=int, default=40, help="max hits overall (ctx) or per module (dep)")
    ap.add_argument("-l", "--lines", default="", help="ctx only: restrict to these line numbers, e.g. 639,2048")
    args = ap.parse_args()
    with open(args.bundle, encoding="utf-8", errors="replace") as fh:
        lines = fh.read().split("\n")
    if args.mode == "ctx":
        only = {int(x) for x in args.lines.split(",") if x}
        run_ctx(lines, args.pattern, args.width, args.max, only)
    else:
        run_dep(lines, args.pattern, args.width, args.max)
    return 0


if __name__ == "__main__":
    sys.exit(main())
