#!/usr/bin/env python3
"""Decrypt the XXTEA-encrypted .jsc scripts of 雷霆战机：集结 and collect its wasm.

Usage:
    python3 -I scripts/decrypt/jsc_all.py apk-extract --out apk-decrypt
    python3 -I scripts/decrypt/jsc_all.py apk-extract --out /tmp/probe --only assets/assets/sign/index.5ceab.jsc

Every *.jsc under SRC is written to OUT as *.js at the same relative path. A full run also
copies the wasm loaded by the game's `ns` module to OUT/wasm/ns.wasm (see ns.mjs).

Layout of xxtea.c as shipped in libcocos.so (v1.30.5 / Creator 3.8.8):
  * bytes are read as little-endian uint32 words, zero padded to a multiple of 4
  * the plaintext length rides along as one extra final word; the whole word array
    is XXTEA-decrypted with the 16-byte key (zero padded) read as 4 little-endian words
  * a plaintext starting with 1f 8b is gzip-compressed and gets inflated

Keep this script outside the extracted tree and run it with `python3 -I`.
"""

import argparse
import gzip
import os
import struct
import sys
import time

MASK = 0xFFFFFFFF
DELTA = 0x9E3779B9
DEFAULT_KEY = "fdL/X2CBpMD7P8i4"  # literal at arm64 libcocos.so VA 0x2a0a31 (v1.30.5)
WASM_MAGIC = b"\x00asm"


def to_words(data):
    n = (len(data) + 3) // 4
    return list(struct.unpack("<%dI" % n, data + b"\x00" * (n * 4 - len(data))))


def to_bytes(words):
    return struct.pack("<%dI" % len(words), *words)


def key_words(key):
    key = key[:16].ljust(16, b"\x00")
    return list(struct.unpack("<4I", key))


def btea_decrypt_words(v, n, k):
    """XXTEA decode of v[0:n] in place, i.e. btea(v, -n, key)."""
    # key[(p & 3) ^ e] for every e, so the inner loop only pays for one lookup
    t = (
        (k[0], k[1], k[2], k[3]),
        (k[1], k[0], k[3], k[2]),
        (k[2], k[3], k[0], k[1]),
        (k[3], k[2], k[1], k[0]),
    )
    rounds = 6 + 52 // n
    total = (rounds * DELTA) & MASK
    v0 = v[0]
    while total:
        te = t[(total >> 2) & 3]
        y = v0
        for p in range(n - 1, 0, -1):
            z = v[p - 1]
            mx = (((z >> 5) ^ ((y << 2) & MASK)) + ((y >> 3) ^ ((z << 4) & MASK))) & MASK
            mx ^= ((total ^ y) + (te[p & 3] ^ z)) & MASK
            y = (v[p] - mx) & MASK
            v[p] = y
        z = v[n - 1]
        mx = (((z >> 5) ^ ((y << 2) & MASK)) + ((y >> 3) ^ ((z << 4) & MASK))) & MASK
        mx ^= ((total ^ y) + (te[0] ^ z)) & MASK
        v0 = (v0 - mx) & MASK
        v[0] = v0  # the next round reads v[0] through v[p - 1]
        total = (total - DELTA) & MASK


def xxtea_decrypt(cipher, k):
    words = to_words(cipher)
    n = len(words) - 1
    if n < 2:
        raise ValueError("too short for XXTEA (%d words)" % len(words))
    btea_decrypt_words(words, n + 1, k)
    length = words[n]
    if not 4 * n - 3 <= length <= 4 * n:
        raise ValueError("length check failed: L=%d n=%d" % (length, n))
    return to_bytes(words[:n])[:length]


def decrypt_jsc(data, k):
    plain = xxtea_decrypt(data, k)
    gzipped = plain[:2] == b"\x1f\x8b"
    if gzipped:
        plain = gzip.decompress(plain)
    return plain, gzipped


def collect_wasm(src, out):
    """Copy each file under SRC that starts with the wasm magic to OUT/wasm/*.wasm."""
    found = []
    for root, _dirs, files in os.walk(src):
        for f in files:
            path = os.path.join(root, f)
            with open(path, "rb") as fh:
                if fh.read(4) == WASM_MAGIC:
                    found.append(path)
    if not found:
        print("wasm: none found")
        return
    os.makedirs(os.path.join(out, "wasm"), exist_ok=True)
    # the single module the game ships is the `ns` wasm; should there be several, keep their asset stems
    names = ["ns.wasm"] if len(found) == 1 else [os.path.basename(p).split(".")[0] + ".wasm" for p in found]
    for path, name in zip(found, names):
        dst = os.path.join(out, "wasm", name)
        with open(path, "rb") as src_fh, open(dst, "wb") as dst_fh:
            dst_fh.write(src_fh.read())
        print("wasm: %s -> %s (%d bytes)" % (os.path.relpath(path, src), os.path.relpath(dst, out), os.path.getsize(dst)))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src", help="root of the extracted APK")
    ap.add_argument("--out", required=True, help="output root (paths mirror SRC)")
    ap.add_argument("--key", default=DEFAULT_KEY, help="XXTEA key (default: v1.30.5 key)")
    ap.add_argument("--only", action="append", default=[], help="decrypt just this path relative to SRC (no wasm copy)")
    ap.add_argument("--preview", type=int, default=0, help="print this many leading bytes of each result")
    args = ap.parse_args()

    k = key_words(args.key.encode())
    if args.only:
        rels = args.only
    else:
        rels = []
        for root, _dirs, files in os.walk(args.src):
            for f in files:
                if f.endswith(".jsc"):
                    rels.append(os.path.relpath(os.path.join(root, f), args.src))
        rels.sort()

    ok = failed = 0
    total_modules = 0
    print("%-6s %-3s %-10s %-10s %-6s %s" % ("status", "gz", "cipher", "plain", "mods", "path"))
    for rel in rels:
        src = os.path.join(args.src, rel)
        dst = os.path.join(args.out, rel[:-4] + ".js")
        t0 = time.time()
        try:
            with open(src, "rb") as fh:
                data = fh.read()
            plain, gzipped = decrypt_jsc(data, k)
        except Exception as exc:  # report every file, do not abort the batch
            failed += 1
            print("%-6s %-3s %-10d %s  %s (%.1fs)" % ("FAIL", "-", os.path.getsize(src), "-", rel, time.time() - t0))
            print("    %s: %s" % (type(exc).__name__, exc))
            continue
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "wb") as fh:
            fh.write(plain)
        modules = plain.count(b"System.register(")
        total_modules += modules
        ok += 1
        print(
            "%-6s %-3s %-10d %-10d %-6d %s (%.1fs)"
            % ("ok", "y" if gzipped else "n", len(data), len(plain), modules, rel, time.time() - t0)
        )
        if args.preview:
            print("    %r" % plain[: args.preview])
    print("done: ok=%d failed=%d modules=%d" % (ok, failed, total_modules))
    if not args.only:
        collect_wasm(args.src, args.out)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
