#!/usr/bin/env python3
"""Build the API catalog of the game's network protocol from the decrypted main bundle.

    python3 -I scripts/net/catalog.py [--bundle BUNDLE] [--auto CONFIG_AUTO_BIN] [--clover-env JS]
                                      [--json OUT.json] [--md OUT.md] [--ts OUT.ts]

Reads the SystemJS main bundle (one module per line) and the combined config table `config/auto`,
and writes

  packages/protocol/data/api.json                commands, request classes and their fields, zones, response handlers
  packages/protocol/src/generated/command-names.ts  the command and error-code names as TypeScript union types
  docs/api-catalog.md                            the same as tables

Everything here is static analysis of minified code. Field lists come from the `this.x = ...`
assignments of each request class constructor; `void 0` means the game sends nothing for that
field unless the caller sets it (JSON.stringify drops undefined), any other initializer is what it
sends by default. Handler columns come from `case X.DownCmdY:` branches and are a best effort:
responses consumed through request callbacks instead of a central handler are not attributed.
"""

import argparse
import glob
import json
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_BUNDLE = os.path.join(ROOT, "apk-decrypt/assets/assets/main/index.*.js")
DEFAULT_AUTO = os.path.join(ROOT, "apk-extract/assets/assets/resources/native/1b/1bac6736-a930-4dfe-b683-82e9235c5094.*.bin")
DEFAULT_CLOVER_ENV = os.path.join(ROOT, "apk-extract/assets/cloverEnv.js")
DEFAULT_JSON = os.path.join(ROOT, "packages/protocol/data/api.json")
DEFAULT_TS = os.path.join(ROOT, "packages/protocol/src/generated/command-names.ts")
DEFAULT_MD = os.path.join(ROOT, "docs/api-catalog.md")

HEADER = re.compile(r'^System\.register\("chunks:///_virtual/([^"]+)",\[')
IDENT = r"[A-Za-z_$][\w$]*"
CLASS = re.compile(r"class(?:\s+(%s))?\s+extends\s+(%s)\s*\{" % (IDENT, IDENT))
CTOR = re.compile(r"constructor\(([^)]*)\)\{")
FIELD = re.compile(r"this\.([\w$]+)\s*=\s*(.+)$", re.S)
ENUM_ENTRY = re.compile(r"(%s)\[(%s)\.(%s)=(-?[\d.e+]+)\]" % (IDENT, IDENT, IDENT))
CASE_LABEL = re.compile(r"\s*case\s+%s\.\w+:" % IDENT)
ZONE_NAMES = {0: "ZONE_TRAIL", 1: "ZONE_OPE", 2: "ZONE_REVIEW", 3: "ZONE_RELEASE", 4: "ZONE_DESIGN"}
REQUEST_BASES = ("HeadDataBase.ts", "RequestDataBase.ts", "SimpleRequestData.ts", "PveGameRequestDataBase.ts")

# first match wins, matched against the command name without its UpCmd prefix
CATEGORIES = [
    ("登录 / 会话 / 系统", r"Login|Logout|Account|Xsdk|LateLogin|^Index$|Heartbeat|HeartBeat|Maintain|Test$|RegCnt|UpInfo|RemovePlayer|Report|Cheat|PostLogin|Session|Notice|Bulletin|Message|Chat|Config"),
    ("商店 / 支付 / 礼包", r"Buy|Store|Shop|Pay|Recharge|CdKey|Gift|Fund|Privilege|Vip|Wishlist|Exchange|Refresh|Bonus|Sign$|Survey|Lottery|TurnTable|Wheel|BlindBox|Procurement|QuickSell|Sell"),
    ("战斗 / 关卡 / 实时", r"Pve|Stage|Battle|Boss|Endless|Expedition|Tower|Curse|PVP|Rogue|Crystal|Room|Ready|Reborn|Revive|Score|Energy|Sweep|Sync|Match|Galaxy|Triathlon|Hyper|WorldChicken|Coop|Solo|Multi|Check|SkillBall|Phase"),
    ("社交 / 公会", r"Friend|Aid|Guild|SendGoods|Invit|Rank|Snapshot|Visit|Apply|Kick|Danmaku|Club"),
    ("养成 / 背包", r"Equip|Pilot|Treasure|Weapon|Item|Use|Advance|Upgrade|Compose|Merge|Convert|Decompose|Split|Reset|Skin|Preset|Array|Module|Component|Dismantle|Lock|Glory|Wing|Pet|Stellar|Blade|Curse"),
    ("活动 / 任务", r"Activity|Festival|Event|Daily|Task|Decade|Anniversary|Gather|Mars|ThreeBody|Zfb|Dy[A-Z]|Wx|Spring|Fools|Luck|StarDomain|StarRace|Starmap|Idle|Return|Card|Race|Token|Cup|Invite|Milestone|Story|Week|Period|Month|Newbie|Total|Welfare|Discount|Promotion|Trial|Protect|CatchUp|Fuel|Procure"),
]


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


def split_top(s, seps=","):
    """Split on separators that sit outside brackets and strings."""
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
        elif depth == 0 and c in seps:
            parts.append(s[start:i])
            start = i + 1
        i += 1
    parts.append(s[start:])
    return parts


def top_level(body):
    """Statements of a constructor body, split on top-level ',' and ';'."""
    return [s.strip() for s in split_top(body, ",;") if s.strip()]


def dedupe(items):
    return list(dict.fromkeys(items))


class Module:
    def __init__(self, line_no, line):
        m = HEADER.match(line)
        self.line, self.name, self.text = line_no, m.group(1), line
        deps_start = m.end() - 1
        deps_end = closing(line, deps_start, "[", "]")
        inner = line[deps_start + 1: deps_end - 1].strip()
        self.deps = [p.strip().strip('"') for p in split_top(inner)] if inner else []
        k = line.index("setters:[", deps_end)
        setters_end = closing(line, k + len("setters:[") - 1, "[", "]")
        setters = split_top(line[k + len("setters:["): setters_end - 1])
        fn = re.compile(r"\(function\(([\w$]*)\)\{").search(line, deps_end)
        self.export_fn = fn.group(1) if fn else "\x00"
        # local name -> "Dep.ts:Export" (named binding) or "Dep.ts:*" (whole namespace)
        self.bindings = {}
        for dep, setter in zip(self.deps, setters):
            for local, export in self.parse_setter(setter):
                self.bindings[local] = "%s:%s" % (dep.lstrip("./"), export)
        k = line.index("execute:function(){", setters_end)
        self.body = line[k + len("execute:function(){"):]

    @staticmethod
    def parse_setter(setter):
        m = re.fullmatch(r"\s*function\(([\w$]*)\)\{(.*)\}\s*", setter, re.S)
        if not m:
            return []
        param, body = m.groups()
        out = [(b.group(1), b.group(2)) for b in re.finditer(
            r"(?<![\w$.])(%s)\s*=\s*%s\.([\w$]+)" % (IDENT, re.escape(param)), body)]
        return out + [(b.group(1), "*") for b in re.finditer(
            r"(?<![\w$.])(%s)\s*=\s*%s(?![\w$.])" % (IDENT, re.escape(param)), body)]

    def resolve(self, expr):
        """'o.UpCmdBuy' -> 'NetCmdEnum.ts:UpCmdBuy' when `o` holds one of the command enums, else None.

        The enums are consumed as named exports (`function(e){o=e.NetCmdEnum}`), so a command is a
        member of the bound export, not of the module namespace.
        """
        m = re.match(r"(%s)\s*\.\s*(\w+)\s*$" % IDENT, expr.strip())
        if not m:
            return None
        b = self.bindings.get(m.group(1), "")
        dep = b.rsplit(":", 1)[0]
        return dep + ":" + m.group(2) if dep in ("NetCmdEnum.ts", "NetCmdEnumWS.ts") else None

    def qualify(self, text):
        """Rewrite `local.member` as `Export.member` (or `Dep.ts:member` for a namespace) for display."""
        def sub(m):
            b = self.bindings.get(m.group(1))
            if not b:
                return m.group(0)
            dep, export = b.rsplit(":", 1)
            return dep + ":" + m.group(2) if export == "*" else export + "." + m.group(2)
        return re.sub(r"(?<![\w$.])(%s)\.([\w$]+)" % IDENT, sub, text)


def literal(expr):
    """JS initializer -> (value, kind); kind is unset | literal | expr."""
    e = expr.strip()
    if e == "void 0":
        return None, "unset"
    if e in ("!0", "!1"):
        return e == "!0", "literal"
    if e.startswith(('"', "[", "{")) or e in ("null", "true", "false") or re.fullmatch(r"-?\d+\.?\d*(?:e\d+)?", e):
        try:
            return json.loads(e), "literal"
        except ValueError:
            pass
    return e, "expr"


def parse_enum(module):
    """{name: id} of an enum module (all key families: UpCmd, DownCmd, ...)."""
    # the enum module assigns through its own IIFE parameter, so every entry is `e[e.Name=id]`
    return {m.group(3): int(float(m.group(4))) for m in ENUM_ENTRY.finditer(module.text)}


def parse_classes(mod, is_request_base):
    """Request classes of a module: [{export, base, fields, extra, cmd, ...}].

    Only classes whose base passes `is_request_base` are parsed: the bundle holds thousands of UI
    classes with bodies no bracket matcher should be trusted on, and none of them carry a command.
    A class without a constructor has no fields.
    """
    text = mod.text
    classes = []
    for m in CLASS.finditer(text):
        base_binding = mod.bindings.get(m.group(2), m.group(2))
        if not is_request_base(base_binding):
            continue
        open_brace = m.end() - 1
        try:
            class_end = closing(text, open_brace, "{", "}")
        except ValueError:
            continue
        cls_text = text[open_brace:class_end]
        name, base = m.group(1), m.group(2)
        export = name
        if name:
            em = re.search(r'(?<![\w$])%s\("([\w$]+)",%s\)' % (re.escape(mod.export_fn), re.escape(name)), text)
            if em:
                export = em.group(1)
        else:  # anonymous: `e("UpCmdX",class extends a{...})`
            am = re.search(r'%s\("([\w$]+)",?\s*$' % re.escape(mod.export_fn), text[max(0, m.start() - 60): m.start()])
            if am:
                export = am.group(1)
        fields, cmd, extra = [], None, []
        cm = CTOR.match(cls_text, 1)
        if cm:
            try:
                ctor = cls_text[cm.end(): closing(cls_text, cm.end() - 1, "{", "}") - 1]
            except ValueError:
                ctor = ""
            for st in top_level(ctor):
                if st.startswith("this.head.cmdId="):
                    cmd = mod.resolve(st[len("this.head.cmdId="):]) or cmd
                    continue
                f = FIELD.match(st)
                if not f:
                    continue
                value, kind = literal(f.group(2))
                if kind == "expr":
                    value = mod.qualify(value)
                if f.group(1) == "protocolId" and mod.resolve(f.group(2)):
                    cmd = mod.resolve(f.group(2))
                    value, kind = cmd.split(":")[-1], "cmdname"
                fields.append({"name": f.group(1), "default": value, "kind": kind})
        # a field assigned twice keeps its first position and its final value
        fields = list({f["name"]: f for f in fields}.values())
        for dm in re.finditer(r"doCreate\(\)\{", cls_text):
            body = cls_text[dm.end(): closing(cls_text, dm.end() - 1, "{", "}") - 1]
            for st in top_level(body):
                if st.startswith("this.head.cmdId="):
                    cmd = mod.resolve(st[len("this.head.cmdId="):]) or cmd
                elif st.startswith("this.") and st != "this.doCreate()":
                    extra.append(mod.qualify(st))
        if cmd is None and name:  # static `n.protocolId=o.UpCmdX` right after the class body
            sm = re.search(r"(?<![\w$.])%s\.protocolId=([^,;]+)" % re.escape(name), text[class_end:class_end + 300])
            if sm:
                cmd = mod.resolve(sm.group(1))
        classes.append({"export": export, "base": mod.bindings.get(base, base), "fields": fields,
                        "extra": extra, "cmd": cmd, "line": mod.line, "module": mod.name})
    return classes


def parse_dynamic(mod):
    """`x.head.cmdId=o.UpCmdY` outside class bodies; the class is the `new X` just before it."""
    out = []
    for m in re.finditer(r"(%s)\.head\.cmdId=(%s)\.(UpCmd\w+)" % (IDENT, IDENT), mod.body):
        cmd = mod.resolve(m.group(2) + "." + m.group(3))
        if not cmd:
            continue
        before = mod.body[max(0, m.start() - 400): m.start()]
        news = re.findall(r"new (%s)\b" % IDENT, before)
        reuse = mod.bindings.get(news[-1], news[-1]) if news else None
        out.append({"cmd": cmd, "module": mod.name, "line": mod.line, "class": reuse.split(":")[-1] if reuse else None})
    return out


def parse_handlers(mod):
    """`case o.DownCmdX:` branches and the `data` fields they read (heuristic)."""
    out = []
    cases = list(re.finditer(r"case\s+(%s)\.(DownCmd\w+):" % IDENT, mod.body))
    fns = [(f.start(), f.group(1)) for f in re.finditer(r"handleResponse\((%s)\)\{" % IDENT, mod.body)]
    for i, m in enumerate(cases):
        cmd = mod.resolve(m.group(1) + "." + m.group(2))
        if not cmd:
            continue
        end = cases[i + 1].start() if i + 1 < len(cases) else len(mod.body)
        branch = mod.body[m.end(): end]
        # consecutive labels share one branch: start after them
        while True:
            nxt = CASE_LABEL.match(branch)
            if not nxt:
                break
            branch = branch[nxt.end():]
        param = next((p for pos, p in reversed(fns) if pos < m.start()), None)
        reads = []
        if param:
            aliases = [param] + [a.group(1) for a in re.finditer(
                r"(?<![\w$.])(%s)\s*=\s*%s\.data(?![\w$.])" % (IDENT, re.escape(param)), branch)]
            for a in aliases:
                if a == param:
                    reads += re.findall(r"(?<![\w$.])%s\.data\.([\w$]+)" % re.escape(a), branch)
                else:
                    reads += [r for r in re.findall(r"(?<![\w$.])%s\.([\w$]+)(?![\w$(])" % re.escape(a), branch)]
        reads = [r for r in reads if not r.startswith("_")]
        out.append({"down": cmd, "fields": dedupe(reads)})
    return out


def parse_constants(modules):
    out = {}
    for name in ("Common2.ts", "NetConstant.ts", "NetErrorCode.ts"):
        mod = next((m for m in modules if m.name == name), None)
        if mod is None:
            continue
        if name == "Common2.ts":
            out["buildVersion"] = int(re.search(r"static get buildVersion\(\)\{return (\d+)\}", mod.text).group(1))
            out["clientVersion"] = re.search(r"static get clientVersion\(\)\{return\"([^\"]+)\"", mod.text).group(1)
            out["cdnUrl"] = re.search(r"static get cdnUrl\(\)\{return\"([^\"]+)\"", mod.text).group(1)
        elif name == "NetConstant.ts":
            out["requestHeadVersion"] = int(re.search(r"CLIENT_REQUEST_HEAD_VERSION=(\d+)", mod.text).group(1))
        else:
            out["errorCodes"] = {m.group(1): int(float(m.group(2))) for m in re.finditer(
                r"e\[e\.(\w+)=(-?[\d.e+]+)\]", mod.text)}
    return out


def load_auto_entries(path):
    """{name: (offset, length)} of every table packed in the combined config file (big-endian)."""
    data = open(path, "rb").read()
    entries, n = {}, 0
    while n < len(data):
        name_len, data_len = struct.unpack_from(">ii", data, n)
        name = data[n + 8: n + 8 + name_len].decode("utf-8")
        entries[name] = (n + 8 + name_len, data_len)
        n += 8 + name_len + data_len
    return data, entries


def parse_zone_table(data, entries):
    """cfg_zone_data rows: ZoneData { desc, id, url, url2, wss } — int32 string indices, big-endian."""
    off, length = entries["cfg_zone_data"]
    d = data[off: off + length]
    strings_at = struct.unpack_from(">i", d, 0)[0]
    count = struct.unpack_from(">h", d, strings_at)[0]
    strings = []
    for i in range(count):
        o, ln = struct.unpack_from(">ih", d, strings_at + 2 + 6 * i)
        strings.append(d[o:o + ln].decode("utf-8"))
    _, _, rows = struct.unpack_from(">HHh", d, 260)
    zones = []
    for i in range(rows):
        ptr = struct.unpack_from(">i", d, 266 + 4 * i)[0]
        desc, zid, url, url2, wss = struct.unpack_from(">5i", d, ptr)
        zones.append({"id": zid, "desc": strings[desc], "url": strings[url], "url2": strings[url2],
                      "wss": strings[wss], "const": ZONE_NAMES.get(zid)})
    return zones


def categorize(name):
    body = name[5:] if name.startswith("UpCmd") else name
    for label, pattern in CATEGORIES:
        if re.search(pattern, body):
            return label
    return "其他"


def field_list(fields, limit=None):
    """`name`, `name=value` or `name=<expr>` joined by ', '; None values that mean unset are bare."""
    parts = []
    for f in fields:
        if f["name"] == "head":
            continue
        if f["kind"] == "unset":
            parts.append(f["name"])
        elif f["kind"] == "literal":
            parts.append("%s=%s" % (f["name"], json.dumps(f["default"], ensure_ascii=False)))
        else:
            parts.append("%s=<%s>" % (f["name"], f["default"]))
    if limit and len(parts) > limit:
        return ", ".join(parts[:limit]) + " …(+%d)" % (len(parts) - limit)
    return ", ".join(parts)


def union_type(name, names, doc):
    """A TypeScript string-literal union, one name per line, in the order given."""
    lines = ["/** %s */" % doc, "export type %s =" % name]
    lines += ["  | '%s'%s" % (n, ";" if i == len(names) - 1 else "") for i, n in enumerate(names)]
    return lines


def write_ts(catalog, path):
    """The names of the catalog as TypeScript types for `@ltzj/protocol` (types only, nothing at runtime)."""
    cmds = catalog["commands"]
    http = [c["name"] for c in cmds if c["channel"] == "http"]
    ws = [c["name"] for c in cmds if c["channel"] == "ws"]
    codes = [k for k, _ in sorted(catalog["constants"].get("errorCodes", {}).items(), key=lambda kv: kv[1])]
    L = ["// Generated by `python3 -I scripts/net/catalog.py`; do not edit.",
         "// Source bundle: %s" % catalog["source"]["bundle"], ""]
    L += union_type("HttpCommandName", http, "Up commands of `NetCmdEnum` (HTTP channel), in cmdId order.")
    L.append("")
    L += union_type("WsCommandName", ws,
                    "Up commands of `NetCmdEnumWS` (Pomelo WebSocket channel), in cmdId order.")
    L.append("")
    L += union_type("ErrorCodeName", codes, "Names of `NetErrorCode.ts`, in code order.")
    L.append("")
    L += ["/** Number of up commands in `NetCmdEnum` and `NetCmdEnumWS`. */",
          "export const HTTP_COMMAND_COUNT = %d;" % len(http),
          "export const WS_COMMAND_COUNT = %d;" % len(ws)]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(L) + "\n")


def write_md(catalog, path):
    cmds = catalog["commands"]
    consts = catalog["constants"]
    L = ["# 接口目录（自动生成）", "",
         "> 由 `python3 -I scripts/net/catalog.py` 从 `%s` 生成，请勿手改。" % catalog["source"]["bundle"],
         "> 完整字段、默认值和响应字段以 `packages/protocol/data/api.json` 为准；说明见 `docs/api.md`。", ""]
    L += ["## 常量", "", "| 项 | 值 |", "|---|---|"]
    L += ["| %s | `%s` |" % (k, json.dumps(v, ensure_ascii=False)) for k, v in consts.items() if k != "errorCodes"]
    L += ["| channel / env | `%s / %s` |" % (catalog["cloverEnv"].get("channel"), catalog["cloverEnv"].get("env")), ""]
    L += ["## 区服（cfg_zone_data）", "", "| id | 常量 | 名称 | url | 备用 url | 实时战斗 wss |", "|---|---|---|---|---|---|"]
    for z in catalog["zones"]:
        if z["id"] <= 12:
            L.append("| %d | %s | %s | `%s` | %s | %s |" % (
                z["id"], z["const"] or "", z["desc"], z["url"],
                ("`%s`" % z["url2"]) if z["url2"] else "—", ("`%s`" % z["wss"]) if z["wss"] else "—"))
    dev = [z for z in catalog["zones"] if z["id"] > 12]
    if dev:
        L.append("| 13+ | | 开发机 ×%d | `http://192.168.x.x:18080/p.f` | | |" % len(dev))
    http = [c for c in cmds if c["channel"] == "http"]
    ws = [c for c in cmds if c["channel"] == "ws"]
    L += ["", "## HTTP 通道命令（%d 个上行，按 cmdId）" % len(http), "",
          "POST `<zone.url>/p.f`，请求体 = `ns.e`/`ns.ge` 加密后的 JSON。字段列：`name` 为不设则不发送，"
          "`name=value` 为默认值，`name=<expr>` 为运行时表达式。", "",
          "| id | 上行命令 | 请求类 | 字段 | 下行 | 处理模块 |", "|---|---|---|---|---|---|"]
    for c in http:
        L.append("| %d | `%s` | %s | %s | %s | %s |" % (
            c["id"], c["name"], ("`%s`" % c["class"]) if c["class"] else "—",
            field_list(c["fields"], 14) or "—",
            ("%d `%s`" % (c["downId"], c["down"])) if c["down"] else "—",
            ", ".join(h["module"] for h in catalog["handlers"].get(c["name"], [])) or "—"))
    L += ["", "## WebSocket 通道命令（%d 个上行；Pomelo 封帧，消息体 = JSON + `NetUtils.xorBytes` 异或，不经 ns）" % len(ws), "",
          "入口 `wss://…/p.u`，需先由 `UpCmdLateLogin` 拿到 `secret`。本目录未实现该通道的收发。", "",
          "| id | 上行命令 | 请求类 | 字段 | 下行 |", "|---|---|---|---|---|"]
    for c in ws:
        L.append("| %d | `%s` | %s | %s | %s |" % (
            c["id"], c["name"], ("`%s`" % c["class"]) if c["class"] else "—",
            field_list(c["fields"], 14) or "—",
            ("%d `%s`" % (c["downId"], c["down"])) if c["down"] else "—"))
    groups = {}
    for c in http:
        groups.setdefault(categorize(c["name"]), []).append(c)
    L += ["", "## HTTP 命令按功能分组（按命令名关键字归类，仅供导航）", ""]
    for label in [c[0] for c in CATEGORIES] + ["其他"]:
        if label not in groups:
            continue
        L += ["### %s（%d）" % (label, len(groups[label])), "", "| id | 上行命令 | 字段 |", "|---|---|---|"]
        for c in groups[label]:
            L.append("| %d | `%s` | %s |" % (c["id"], c["name"], field_list(c["fields"], 10) or "—"))
        L.append("")
    by_name = {c["name"]: c for c in cmds}
    handled = {k: v for k, v in catalog["handlers"].items() if k in by_name}
    L += ["## 响应字段（启发式：只覆盖写法为 `case X.DownCmdY:` 的集中处理器，字段为分支里读到的 `data` 顶层键）", "",
          "| 上行命令 | 下行命令 | 处理模块: 读取的字段 |", "|---|---|---|"]
    for up in sorted(handled, key=lambda n: by_name[n]["id"]):
        mods = "<br>".join("%s: %s" % (h["module"], ", ".join(h["fields"][:12]) or "—") for h in handled[up])
        L.append("| `%s` | %s | %s |" % (up, ("%d `%s`" % (by_name[up]["downId"], by_name[up]["down"])) if by_name[up]["down"] else "—", mods))
    L += ["", "## 错误码（NetErrorCode）", "", "| code | 名称 |", "|---|---|"]
    codes = consts.get("errorCodes", {})
    L += ["| %d | `%s` |" % (v, k) for k, v in sorted(codes.items(), key=lambda kv: kv[1])]
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(L) + "\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bundle", default=DEFAULT_BUNDLE)
    ap.add_argument("--auto", default=DEFAULT_AUTO)
    ap.add_argument("--clover-env", default=DEFAULT_CLOVER_ENV)
    ap.add_argument("--json", dest="out_json", default=DEFAULT_JSON)
    ap.add_argument("--ts", dest="out_ts", default=DEFAULT_TS)
    ap.add_argument("--md", dest="out_md", default=DEFAULT_MD)
    args = ap.parse_args()

    # after scripts/hotupdate/apply.mjs ran, the live protocol is the hot-updated bundle's, not the APK's
    bundle_glob, auto_glob = args.bundle, args.auto
    state_file = os.path.join(ROOT, "hot-update", "current.json")
    if args.bundle == DEFAULT_BUNDLE and os.path.exists(state_file):
        with open(state_file, encoding="utf-8") as fh:
            current = json.load(fh)
        if current.get("bundle"):
            bundle_glob = os.path.join(ROOT, current["bundle"])
        hot_auto = glob.glob(os.path.join(ROOT, current["dir"], "assets/resources/native/1b/1bac6736-a930-4dfe-b683-82e9235c5094.*.bin"))
        if args.auto == DEFAULT_AUTO and hot_auto:
            auto_glob = hot_auto[0]

    bundle = sorted(glob.glob(bundle_glob))[0]
    with open(bundle, encoding="utf-8", errors="replace") as fh:
        modules = [Module(i, line) for i, line in enumerate(fh, 1) if HEADER.match(line)]
    by_name = {m.name: m for m in modules}

    enum_http = parse_enum(by_name["NetCmdEnum.ts"])
    enum_ws = parse_enum(by_name["NetCmdEnumWS.ts"])
    consts = parse_constants(modules)

    # request classes: those extending a request base, or (transitively) another request class
    def is_request_base(binding, exports):
        dep, _, export = binding.rpartition(":")
        return dep in REQUEST_BASES or export in exports
    request_exports, classes = set(), []
    for _ in range(4):
        classes = [c for m in modules for c in parse_classes(m, lambda b: is_request_base(b, request_exports))]
        exports = {c["export"] for c in classes if c["export"]}
        if exports <= request_exports:
            break
        request_exports |= exports
    bases = {c["export"]: c["base"].split(":")[-1] for c in classes if c["export"]}

    def chain(export):
        """The export names from this class up through its bases, outermost last."""
        seen = []
        while export in bases and export not in seen:
            seen.append(export)
            export = bases[export]
        return seen + [export]

    def attach(entry, cls):
        """Give a command the request class that carries it, plus what it inherits."""
        lineage = chain(cls["export"])
        fields = list(cls["fields"])
        for ancestor in lineage[1:]:  # nearest first; RequestDataBase's own fields are the session, not per-command
            if ancestor == "PveGameRequestDataBase":
                inherited = next((c for c in classes if c["export"] == ancestor), None)
                if inherited:
                    fields = [dict(f, inherited=True) for f in inherited["fields"]] + fields
        for f in fields:
            if f["kind"] == "cmdname":  # SimpleRequestData subclasses keep the id as an own property
                f["default"], f["kind"] = entry["id"], "literal"
        entry.update({"class": cls["export"], "classModule": cls["module"], "base": cls["base"],
                      "baseChain": lineage, "fields": fields, "extra": cls["extra"], "line": cls["line"]})
        entry["encrypt"] = "ge" if "PveGameRequestDataBase" in lineage else "e"

    # the command table: one row per UpCmd of either enum
    commands = {}
    for enum_name, enum, channel in (("NetCmdEnum.ts", enum_http, "http"), ("NetCmdEnumWS.ts", enum_ws, "ws")):
        down_by_id = {v: k for k, v in enum.items() if k != "DownCmdNone" and (k.startswith("DownCmd") or k.startswith("DowCmd"))}
        for cname, cid in sorted(enum.items(), key=lambda kv: kv[1]):
            if not cname.startswith("UpCmd") or cname == "UpCmdNone":
                continue
            down_name = down_by_id.get(cid + 1000)
            commands[enum_name + ":" + cname] = {
                "name": cname, "id": cid, "channel": channel, "down": down_name, "downId": cid + 1000 if down_name else None,
                "class": None, "classModule": None, "base": None, "baseChain": [],
                "fields": [], "extra": [], "encrypt": "e", "line": None, "reusedBy": [],
            }

    for cls in classes:
        if cls["cmd"] in commands and commands[cls["cmd"]]["class"] is None:
            attach(commands[cls["cmd"]], cls)

    # commands sent by retagging another class's instance: `n.head.cmdId=o.UpCmdY`
    for mod in modules:
        for d in parse_dynamic(mod):
            entry = commands.get(d["cmd"])
            if entry is None:
                continue
            if entry["class"] is None and d["class"]:
                src = next((c for c in classes if c["export"] == d["class"]), None)
                if src:
                    attach(entry, src)
                    entry["line"] = d["line"]
                    entry["classModule"] = d["module"] + " (retag)"
            entry["reusedBy"].append({"module": d["module"], "line": d["line"], "class": d["class"]})

    # a retagged command takes the fields of the class it reuses, so its own class is a different name
    for entry in commands.values():
        entry["reusedBy"] = [u for u in entry["reusedBy"] if u["class"] != entry["class"]]

    handlers = {}
    for mod in modules:
        for h in parse_handlers(mod):
            handlers.setdefault(h["down"].split(":")[-1], []).append({"module": mod.name, "fields": h["fields"]})
    # attribute each handler to the up command it answers, keyed by the up command name
    by_down = {c["down"]: c["name"] for c in commands.values() if c["down"]}
    handlers = {by_down.get(k, k): v for k, v in handlers.items()}

    zones, tables = [], 0
    autos = sorted(glob.glob(auto_glob))
    if autos:
        data, entries = load_auto_entries(autos[0])
        zones = parse_zone_table(data, entries)
        tables = len(entries)
    env = {}
    if os.path.exists(args.clover_env):
        for m in re.finditer(r"(\w+)\s*:\s*(\"[^\"]*\"|true|false|-?[\d.]+)", open(args.clover_env, encoding="utf-8").read()):
            env[m.group(1)] = json.loads(m.group(2))

    catalog = {
        "source": {"bundle": os.path.relpath(bundle, ROOT), "modules": len(modules),
                   "configAuto": os.path.relpath(autos[0], ROOT) if autos else None, "configTables": tables},
        "constants": consts,
        "cloverEnv": env,
        "zones": zones,
        "commands": sorted(commands.values(), key=lambda c: (c["channel"] != "http", c["id"])),
    }
    catalog["handlers"] = handlers
    with open(args.out_json, "w", encoding="utf-8") as fh:
        json.dump(catalog, fh, ensure_ascii=False, indent=1)
    write_ts(catalog, args.out_ts)
    write_md(catalog, args.out_md)
    http = [c for c in catalog["commands"] if c["channel"] == "http"]
    print("modules %d, config tables %d, zones %d" % (len(modules), tables, len(zones)))
    print("commands: http %d (with class %d), ws %d (with class %d)" % (
        len(http), sum(1 for c in http if c["class"]), len(commands) - len(http),
        sum(1 for c in catalog["commands"] if c["channel"] == "ws" and c["class"])))
    print("handlers attributed: %d down commands" % len(handlers))
    print("wrote %s, %s, %s" % (os.path.relpath(args.out_json, ROOT), os.path.relpath(args.out_ts, ROOT),
                                os.path.relpath(args.out_md, ROOT)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
