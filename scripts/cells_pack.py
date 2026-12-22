"""Pack the 20 x 20 um window for the cell scene: true polygons per layer, 5 nm units, as plain JSON.

    python3 scripts/cells_pack.py .work public/data/cells.json
"""
import json, sys
src = json.load(open(f"{sys.argv[1]}/cells.json"))
U = 5
flat = lambda ring: [round(v / U) for p in ring for v in p]
out = {"unit": .005, "size": src["size"] / 1000, "origin": [v / 1000 for v in src["origin"]], "layers": {}, "cells": []}
for name, polys in src["layers"].items():
    if not polys or name == "pad":
        continue
    if name == "contact" or name.startswith("via"):          # squares: corner and size (clipped ones keep their size)
        out["layers"][name] = [v for p in polys for v in (min(q[0] for q in p["hull"]) // U, min(q[1] for q in p["hull"]) // U,
                                                         (max(q[0] for q in p["hull"]) - min(q[0] for q in p["hull"])) // U, (max(q[1] for q in p["hull"]) - min(q[1] for q in p["hull"])) // U)]
    else:
        out["layers"][name] = [[flat(p["hull"])] + [flat(h) for h in p["holes"]] for p in polys]
for name, x, y, w, h in src["instances"]:
    if "fd_sc" in name:                                      # outline of the cell itself, without the well overhang (0.43 um)
        out["cells"].append([name.split("__")[1], round(x / 1000 + .43, 3), round(y / 1000 + .43, 3), round(w / 1000 - .86, 3), round(h / 1000 - .86, 3)])
text = json.dumps(out, separators=(",", ":"))
open(sys.argv[2], "w").write(text)
import gzip; print(len(text), "bytes,", len(gzip.compress(text.encode(), 9)), "gzipped;", {k: len(v) // (4 if k == "contact" or k.startswith("via") else 1) for k, v in out["layers"].items()})
