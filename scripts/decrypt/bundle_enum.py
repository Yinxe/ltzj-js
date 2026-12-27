#!/usr/bin/env python3
"""Print the members of the game's string enums (`e("Name", function (e) { return e[e.A = 0] = "A", ... }({}))`).

    python3 -I scripts/decrypt/bundle_enum.py BUNDLE Name [Name ...]

A name that is not an enum in this build prints as `not found`; names are matched exactly.
"""

import re
import sys

ENUM_START = re.compile(r'"([A-Za-z0-9_]+)",\s*function\s*\(\w+\)\s*\{\s*return\s*(.*?)}\(\{\}\)\)')
MEMBER = re.compile(r'\w+\[\w+\.([A-Za-z0-9_]+)\s*=\s*(-?\d+)\]\s*=\s*"\1"')


def main():
    if len(sys.argv) < 3:
        sys.exit('usage: bundle_enum.py BUNDLE Name [Name ...]')
    bundle, wanted = sys.argv[1], set(sys.argv[2:])
    found = {}
    with open(bundle, encoding='utf-8', errors='replace') as f:
        for line in f:
            for match in ENUM_START.finditer(line):
                name = match.group(1)
                if name in wanted and name not in found:
                    members = MEMBER.findall(match.group(2))
                    if members:
                        found[name] = members
            if len(found) == len(wanted):
                break
    for name in sys.argv[2:]:
        members = found.get(name)
        print(f'{name}: ' + ('not found' if members is None else ', '.join(f'{key}={value}' for key, value in members)))


if __name__ == '__main__':
    main()
