"""Step 2 of 2: pack the geometry from die_dump.py into one small file for the browser.

    python3 scripts/die_pack.py .work public/data/die.bin

Coordinates are stored in 5 nm units (the GF180 manufacturing grid). Layout of the file, after gunzip:
  u32 header length, JSON header, then the columns. Each column is delta-coded where that helps and written as
  zigzag varints, so gzip sees long runs of small numbers. The header lists every column in order.
"""
import gzip, json, struct, sys
import numpy as np

SRC, DST = sys.argv[1:3]
U = 5
meta = json.load(open(f"{SRC}/meta.json"))
rects = np.fromfile(f"{SRC}/rects.i32", np.int32).reshape(-1, 4)
place = np.fromfile(f"{SRC}/placements.i32", np.int32).reshape(-1, 4)
LAYERS = meta["layers"]
CUTS = {"contact": 220 // U, "via1": 260 // U, "via2": 260 // U, "via3": 260 // U, "via4": 260 // U}
SOLID = [l for l in LAYERS if l not in CUTS]

columns, blob = [], bytearray()


def varint(v):
    v = np.asarray(v, np.int64)
    z = np.where(v < 0, -2 * v - 1, 2 * v).astype(np.uint64)
    out = np.zeros((len(z), 5), np.uint8); used = np.zeros((len(z), 5), bool)
    for k in range(5):
        more = z >> np.uint64(7) != 0
        live = np.ones(len(z), bool) if k == 0 else used[:, k - 1] & (out[:, k - 1] >= 128)
        used[:, k] = live
        out[live, k] = ((z & np.uint64(127)) | (more.astype(np.uint64) << np.uint64(7)))[live]
        z = np.where(live, z >> np.uint64(7), z)
    return out[used].tobytes()


def col(name, v, delta=False):
    v = np.asarray(v, np.int64)
    if delta and len(v):
        v = np.diff(v, prepend=0)
    data = varint(v)
    columns.append([name, int(len(v)), int(delta), len(data)])
    blob.extend(data)


def snap(a):
    return np.floor_divide(np.asarray(a, np.int64) + U // 2, U)


def order(a):
    return np.lexsort((a[:, 0], a[:, 1]))


def arrays(pts):
    """Group equal squares into regular grids: rows of constant pitch, then equal rows of constant pitch."""
    pts = pts[np.lexsort((pts[:, 0], pts[:, 1]))]
    rows = []
    i, n, X, Y = 0, len(pts), pts[:, 0].tolist(), pts[:, 1].tolist()
    while i < n:
        j, px = i + 1, 0
        if j < n and Y[j] == Y[i]:
            px = X[j] - X[i]
            while j + 1 < n and Y[j + 1] == Y[i] and X[j + 1] - X[j] == px:
                j += 1
            j += 1
        rows.append((X[i], Y[i], j - i, px)); i = j
    groups = {}
    for x, y, c, px in rows:
        groups.setdefault((x, c, px), []).append(y)
    out = []
    for (x, c, px), ys in groups.items():
        ys.sort(); i = 0
        while i < len(ys):
            j, py = i + 1, 0
            if j < len(ys):
                py = ys[j] - ys[i]
                while j + 1 < len(ys) and ys[j + 1] - ys[j] == py:
                    j += 1
                j += 1
            out.append((x, ys[i], c, j - i, px, py)); i = j
    out.sort(key=lambda r: (r[1], r[0]))
    return np.array(out, np.int64).reshape(-1, 6)


# --- masters
pos, solid, cuts = 0, {l: [] for l in SOLID}, {l: [] for l in CUTS}
ns, nc = {l: [] for l in SOLID}, {l: [] for l in CUTS}
total_cuts = 0
for m in meta["masters"]:
    for l, n in zip(LAYERS, m["counts"]):
        r = snap(rects[pos:pos + n]); pos += n
        if l in CUTS:
            a = arrays(r[:, :2]) if n else np.zeros((0, 6), np.int64)
            assert int((a[:, 2] * a[:, 3]).sum()) == n
            cuts[l].append(a); nc[l].append(len(a)); total_cuts += n
        else:
            solid[l].append(r[order(r)]); ns[l].append(n)
for l in SOLID:
    col(f"n.{l}", ns[l]); r = np.concatenate(solid[l])
    col(f"y.{l}", r[:, 1], True); col(f"x.{l}", r[:, 0], True); col(f"w.{l}", r[:, 2] - r[:, 0]); col(f"h.{l}", r[:, 3] - r[:, 1])
for l in CUTS:
    col(f"n.{l}", nc[l]); r = np.concatenate(cuts[l])
    col(f"y.{l}", r[:, 1], True); col(f"x.{l}", r[:, 0], True)
    for k, c in enumerate("cr"): col(f"{c}.{l}", r[:, 2 + k])
    for k, c in enumerate("pq"): col(f"{c}.{l}", r[:, 4 + k])

# --- placements, row by row, left to right
p = place.copy(); p[:, 2:] = snap(p[:, 2:]); p = p[np.lexsort((p[:, 2], p[:, 3]))]
col("place.y", p[:, 3], True); col("place.x", p[:, 2], True); col("place.master", p[:, 0]); col("place.rot", p[:, 1])

# --- top-level wires and vias
for l, n in zip(LAYERS, meta["top"]):
    r = snap(rects[pos:pos + n]); pos += n
    if not n: continue
    r = r[order(r)] if l in CUTS or l in ("m1", "m3", "m5") else r[np.lexsort((r[:, 1], r[:, 0]))]
    first, second = (1, 0) if l in CUTS or l in ("m1", "m3", "m5") else (0, 1)
    col(f"top.{'xy'[first]}.{l}", r[:, first], True); col(f"top.{'xy'[second]}.{l}", r[:, second], True)
    if l not in CUTS:
        col(f"top.w.{l}", r[:, 2] - r[:, 0]); col(f"top.h.{l}", r[:, 3] - r[:, 1])
assert pos == len(rects)

# --- the few 45 degree shapes (seal ring and pad corners): h-trapezoids as y0 y1, then x at bottom left/right, top left/right
sl = []
for owner, layer, pts in meta["slanted"]:
    ys = sorted({q[1] for q in pts}); assert len(ys) == 2, pts
    b = sorted(q[0] for q in pts if q[1] == ys[0]); t = sorted(q[0] for q in pts if q[1] == ys[1])
    sl.append([owner, LAYERS.index(layer), *(int(v) for v in snap([ys[0], ys[1], b[0], b[-1], t[0], t[-1]]))])
sl = np.array(sl, np.int64)
for k, c in enumerate(["owner", "layer", "y0", "y1", "bl", "br", "tl", "tr"]): col(f"slant.{c}", sl[:, k])

head = json.dumps({"unit": U / 1000, "size": meta["bbox"][2] // U, "layers": LAYERS, "cut": CUTS,
                   "masters": [m["name"].replace("gf180mcu_fd_sc_mcu7t5v0__", "").replace("gf180mcu_fd_io__", "io_") for m in meta["masters"]],
                   "columns": columns}, separators=(",", ":")).encode()
raw = struct.pack("<I", len(head)) + head + bytes(blob)
gz = gzip.compress(raw, 9, mtime=0)
open(DST, "wb").write(gz)
big = sorted(((len(gzip.compress(bytes(blob[o:o + c[3]]), 9)), c[0], c[1]) for c, o in zip(columns, np.cumsum([0] + [c[3] for c in columns]))), reverse=True)[:14]
print("cut squares in masters", total_cuts, "-> arrays", sum(len(a) for l in cuts for a in cuts[l]))
print("raw %.2f MB  packed %.2f MB" % (len(raw) / 1e6, len(gz) / 1e6)); print(big)
