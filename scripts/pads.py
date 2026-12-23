"""Pad cells with their place on the die and their signal, from the DEF and the chip's pin table.

    python3 scripts/pads.py <final.def> <pin_table.md> src/die/pads.json
"""
import json, re, sys
place = {}
for line in open(sys.argv[1]):
    m = re.match(r"\s+- (u_pad_\w+) gf180mcu_fd_io__(\w+) \+ FIXED \( (\d+) (\d+) \) (\w+)", line)
    if m: place[m[1]] = (m[2], int(m[3]) / 2000, int(m[4]) / 2000, m[5])
out = []
for line in open(sys.argv[2]):
    c = [s.strip() for s in line.strip().strip("|").split("|")]
    if len(c) < 7 or not c[2].startswith("u_pad"): continue
    kind, x, y, o = place[c[2]]
    long, wide = 350, 5 if kind == "brk5" else 75
    w, h = (long, wide) if o in ("W", "E", "FW", "FE") else (wide, long)
    what = c[4].replace(" (5 V ASSUMED)", ", 5 V assumed")
    direction = re.sub(r" \(.*", "", c[5])
    out.append([what, direction, round(x, 2), round(y, 2), round(x + w, 2), round(y + h, 2)])
json.dump(out, open(sys.argv[3], "w"), separators=(",", ":"))
print(len(out), "pads"); print("\n".join(map(str, out)))
