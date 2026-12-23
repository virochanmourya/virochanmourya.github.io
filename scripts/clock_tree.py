"""Pull the clock tree out of the routed DEF and time it with the sign-off SDF.

    python3 scripts/clock_tree.py <final.def> <nom_tt.sdf> public/data/clock.bin

Every wire is the router's own. Arrival times are the extracted delays of the typical corner, rising edge, counted from
the clk pad: cell delay and wire delay to each buffer and flip-flop come from the SDF. Inside one net the time along the
wire is interpolated by length between the driver and its furthest sink.
"""
import collections, gzip, heapq, json, re, struct, sys
import numpy as np

DEF, SDF, OUT = sys.argv[1:4]
U = 10                                                   # DEF units (0.5 nm) in one 5 nm unit
WIDTH = {"Metal1": 46, "Metal2": 56, "Metal3": 56, "Metal4": 56, "Metal5": 88}      # tech LEF widths, 5 nm units
NAMES = list(WIDTH)

# --- delays: driver cell arcs and the wires between them, first number (rise, typical)
cell, wire, inst = {}, {}, None
num = lambda s: float(s.split(":")[1])
for line in open(SDF):
    if "INTERCONNECT" in line:
        m = re.search(r"INTERCONNECT (\S+) (\S+) \(([^)]+)\)", line)
        if m: wire[m[1], m[2]] = num(m[3])
    elif "(INSTANCE" in line:
        m = re.search(r"INSTANCE (\S+)\)", line); inst = m and m[1]
    elif "IOPATH" in line and inst:
        m = re.search(r"IOPATH (?:\(\w+ )?(\S+?)\)? (\S+) \(([^)]+)\)", line)
        if m: cell.setdefault((inst, m[2]), num(m[3]))

# --- clock nets and their routes
nets, text, on = [], [], False
for line in open(DEF):
    if line.startswith("NETS"): on = True; continue
    if line.startswith("END NETS"): break
    if not on: continue
    if line.startswith("    - "): text = []
    text.append(line)
    if line.rstrip().endswith(";"):
        s = "".join(text)
        if "+ USE CLOCK" in s: nets.append(s)
print(len(nets), "clock nets")

pins, by_driver = {}, {}
for s in nets:
    head, _, body = s.partition("+ ROUTED")
    name = head.split()[1]
    p = re.findall(r"\( (\S+) (\S+) \)", head)
    drv = next((q for q in p if q[1] in ("Z", "Y")), None)          # buffers and the pad cell drive Z and Y
    if drv is None: continue                                        # the outside net, bond pad to pad cell: no wire
    pins[name] = (drv, [q for q in p if q != drv], body, "NONDEFAULTRULE" in head)
    by_driver[drv[0]] = name

# arrival at each driver output, walking from the pad
root = "clk_c"
start = {root: cell["u_pad_clk", "Y"]}
level = {root: 0}
queue, sink_t = [root], {}
while queue:
    n = queue.pop(0); drv, sinks, _, _ = pins[n]
    for i, p in sinks:
        t = start[n] + wire[f"{drv[0]}.{drv[1]}", f"{i}.{p}"]
        if i in by_driver:
            m = by_driver[i]; start[m] = t + cell[i, pins[m][0][1]]; level[m] = level[n] + 1; queue.append(m)
        else: sink_t[i] = t
assert len(start) == len(pins), (len(start), len(pins))
print("levels", collections.Counter(level.values()), "sinks", len(sink_t), "arrival %.3f to %.3f ns" % (min(sink_t.values()), max(sink_t.values())))

place = {}
for line in open(DEF):
    m = re.match(r"\s+- (\S+) (\S+) .*(?:PLACED|FIXED) \( (-?\d+) (-?\d+) \) (\w+)", line)
    if m and (m[1] in by_driver or m[1] in sink_t): place[m[1]] = (m[2], int(m[3]), int(m[4]))

rows, dots, steps = [], [], []
for n, (drv, sinks, body, ndr) in pins.items():
    segs, vias = [], []
    for part in re.split(r"\bNEW\b", body):
        tok = part.replace(";", " ").split()
        if not tok: continue
        layer = tok[0]; taper = "TAPER" in tok; pts, cur, i = [], None, 1
        if "RECT" in tok: continue                                  # a patch on a via, inside the wire's outline
        while i < len(tok):
            if tok[i] == "(":
                j = tok.index(")", i); x, y = tok[i + 1:i + 3]
                cur = (cur[0] if x == "*" else int(x), cur[1] if y == "*" else int(y)); pts.append(cur); i = j + 1
            else: i += 1
        w = WIDTH[layer] * (2 if ndr and not taper and layer not in ("Metal1", "Metal5") else 1)
        for a, b in zip(pts, pts[1:]): segs.append((a, b, NAMES.index(layer), w))
    # split wires where another one lands on them, then walk outwards from the driver
    nodes = {p for a, b, _, _ in segs for p in (a, b)}
    graph = collections.defaultdict(list); pieces = []
    for a, b, l, w in segs:
        on_it = sorted(p for p in nodes if min(a[0], b[0]) <= p[0] <= max(a[0], b[0]) and min(a[1], b[1]) <= p[1] <= max(a[1], b[1]))
        for p, q in zip(on_it, on_it[1:]):
            d = abs(p[0] - q[0]) + abs(p[1] - q[1]); graph[p].append((q, d)); graph[q].append((p, d)); pieces.append((p, q, l, w))
    if not pieces: continue
    _, dx, dy = place[drv[0]]
    near = min(nodes, key=lambda p: abs(p[0] - dx) + abs(p[1] - dy)) if drv[0] != "u_pad_clk" else min(nodes)
    dist, heap = {near: 0}, [(0, near)]
    while True:
        while heap:
            d, p = heapq.heappop(heap)
            if d > dist[p]: continue
            for q, e in graph[p]:
                if d + e < dist.get(q, 1 << 60): dist[q] = d + e; heapq.heappush(heap, (d + e, q))
        rest = [p for p in nodes if p not in dist]
        if not rest: break
        # two wires can meet through a cell's own pin instead of touching: step across the pin
        gap, p, q = min((abs(p[0] - q[0]) + abs(p[1] - q[1]), p, q) for p in dist for q in rest)
        graph[p].append((q, gap)); graph[q].append((p, gap)); dist[q] = dist[p] + gap; heapq.heappush(heap, (dist[q], q)); steps.append(gap / 2000)
    far = max(dist.values()) or 1
    span = max(wire[f"{drv[0]}.{drv[1]}", f"{i}.{p}"] for i, p in sinks)
    at = lambda p: start[n] + span * dist.get(p, 0) / far
    for p, q, l, w in pieces:
        if at(p) > at(q): p, q = q, p
        rows.append((level[n], l, w, *(round(v / U) for v in (*p, *q)), round(at(p) * 1000), round(at(q) * 1000)))
for i, t in sink_t.items(): dots.append((0, place[i][1] // U, place[i][2] // U, round(t * 1000)))
for i, n in by_driver.items():
    if i != "u_pad_clk": dots.append((level[n], place[i][1] // U, place[i][2] // U, round(start[n] * 1000)))

rows = np.array(sorted(rows, key=lambda r: (r[0], r[4], r[3])), np.int64); dots = np.array(sorted(dots), np.int64)
length = float((np.abs(rows[:, 3] - rows[:, 5]) + np.abs(rows[:, 4] - rows[:, 6])).sum()) * .005
print("steps across pins:", len(steps), "median %.2f, largest %.2f um" % (np.median(steps), max(steps)))
print("wires", len(rows), "length %.1f mm" % (length / 1000))


def varint(v):
    out = bytearray()
    for x in v.tolist():
        z = -2 * x - 1 if x < 0 else 2 * x
        while z > 127: out.append(z & 127 | 128); z >>= 7
        out.append(z)
    return bytes(out)


columns, blob = [], bytearray()
def col(name, v, delta=False):
    d = varint(np.diff(v, prepend=0) if delta else v); columns.append([name, len(v), int(delta), len(d)]); blob.extend(d)
col("level", rows[:, 0], True); col("layer", rows[:, 1]); col("w", rows[:, 2]); col("y0", rows[:, 4], True); col("x0", rows[:, 3], True)
col("dx", rows[:, 5] - rows[:, 3]); col("dy", rows[:, 6] - rows[:, 4]); col("t0", rows[:, 7], True); col("dt", rows[:, 8] - rows[:, 7])
for k, c in enumerate(["dot.level", "dot.x", "dot.y", "dot.t"]): col(c, dots[:, k], True)
head = json.dumps({"nets": len(pins), "buffers": len(by_driver) - 1, "sinks": len(sink_t), "length_mm": round(length / 1000, 1),
                   "first_ps": round(min(sink_t.values()) * 1000), "last_ps": round(max(sink_t.values()) * 1000), "columns": columns}, separators=(",", ":")).encode()
gz = gzip.compress(struct.pack("<I", len(head)) + head + bytes(blob), 9, mtime=0)
open(OUT, "wb").write(gz); print(len(gz), "bytes", head[:140])
