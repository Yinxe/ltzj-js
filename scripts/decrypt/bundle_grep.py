#!/usr/bin/env python3
"""Search tools for the decrypted SystemJS bundle (one module per line, lines up to several MB).

    python3 -I scripts/decrypt/bundle_grep.py BUNDLE ctx REGEX [-w WIDTH] [-m MAX] [-l LINES]
    python3 -I scripts/decrypt/bundle_grep.py BUNDLE dep DEP [-w WIDTH] [-m MAX]

ctx   print every regex hit with WIDTH characters of context on both sides
dep   for every module importing DEP (e.g. "./ns.ts"), resolve which local names bind
      to which of its exports and print each member access through those names
"""

import argparse
import re
import sys

HEADER = re.compile(r'^System\.register\("([^"]+)",\[')


def split_top(s):
    """Split on commas that sit outside brackets and strings."""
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
    """Index just past the bracket that closes the one at s[i], string aware."""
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
        # `local = PARAM.export` binds one export; `local = PARAM` binds the whole namespace
        bound = {}
        whole = re.fullmatch(r"\s*(?:var\s+)?([A-Za-z_$][\w$]*)\s*=\s*%s\s*;?\s*" % re.escape(p), param.group(2))
        if whole:
            bound[whole.group(1)] = {"*"}
        for b in re.finditer(r"(?<![\w$.])([A-Za-z_$][\w$]*)\s*=\s*%s\.([A-Za-z_$][\w$]*)" % re.escape(p), param.group(2)):
            bound.setdefault(b.group(1), set()).add(b.group(2))
        print("%d  %s  %s" % (lineno, m.group(1), ", ".join("%s<-%s.%s" % (v, p, "|".join(sorted(e))) for v, e in bound.items())))
        shown = 0
        for v, exports in bound.items():
            # VAR.export(...) for a named binding, or VAR(...) when VAR holds the default export
            rx = re.compile(r"(?<![\w$.])%s(?:\.([A-Za-z_$][\w$]*))?\s*\(" % re.escape(v))
            for b in rx.finditer(line):
                member = b.group(1)
                # a namespace object is only read through its members; a function binding is called directly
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
