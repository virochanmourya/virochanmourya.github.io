"""Step 1 of 2: read the signed-off GDS with KLayout and dump plain geometry for die_pack.py.

    klayout -zz -r scripts/die_dump.py -rd gds=<lora_pole_chip.gds> -rd out=.work

Nothing is redrawn or simplified: every cell master is merged per layer and cut into rectangles, and the
placements, top-level wires and vias are written as they are. Units are database units (1 nm).
"""
import json, os
from array import array
import pya

GDS, OUT = globals()["gds"], globals()["out"]
TOP = "lora_pole_chip"
LAYERS = [("nwell", 21), ("comp", 22), ("poly", 30), ("contact", 33), ("m1", 34), ("via1", 35), ("m2", 36), ("via2", 38),
          ("m3", 42), ("via3", 40), ("m4", 46), ("via4", 41), ("m5", 81), ("pad", 37)]
CUTS = {"contact", "via1", "via2", "via3", "via4"}
# window for the cell scene, um
CELL_WINDOW = [float(v) for v in globals().get("cell", "686.3,984.2,20").split(",")]

os.makedirs(OUT, exist_ok=True)
ly = pya.Layout()
ly.read(GDS)
top = ly.cell(TOP)
index = {n: ly.find_layer(l, 0) for n, l in LAYERS}
rects, slanted = array("i"), []          # rects: x0 y0 x1 y1 ...   slanted: polygons that are not rectilinear
meta = {"layers": [n for n, _ in LAYERS], "masters": [], "bbox": [top.bbox().left, top.bbox().bottom, top.bbox().right, top.bbox().top]}


def cut(region, layer, owner):
    """Append a merged region as rectangles; return how many."""
    region.merge()
    n0 = len(rects) // 4
    for p in region.each():
        if p.is_box():
            b = p.bbox()
            rects.extend((b.left, b.bottom, b.right, b.top))
        elif p.is_rectilinear():
            # cut along whichever direction gives fewer pieces
            for q in min((p.decompose_trapezoids(m) for m in (pya.Polygon.TD_htrapezoids, pya.Polygon.TD_vtrapezoids)), key=len):
                b = q.bbox()
                rects.extend((b.left, b.bottom, b.right, b.top))
        else:
            for q in p.decompose_trapezoids(pya.Polygon.TD_htrapezoids):
                b = q.bbox()
                if q.is_box():
                    rects.extend((b.left, b.bottom, b.right, b.top))
                else:
                    slanted.append([owner, layer, [[pt.x, pt.y] for pt in q.each_point()]])
    return len(rects) // 4 - n0


# Neighbouring standard cells share their power rails and wells, and router via pads sit on cell pins. Drawn as they are,
# those overlaps would count twice, so cells give up what is outside their own outline and the router's list keeps only
# what no cell has drawn (top_level). The union is unchanged.
SHARED = {"nwell", "m1"}
outline = ly.find_layer(0, 0)
drawn = {n: ly.insert_layer(pya.LayerInfo(1000 + k, 0)) for k, (n, _) in enumerate(LAYERS)}
ids, placements = {}, array("i")
for inst in top.each_inst():
    c = inst.cell
    if c.name not in ids:
        ids[c.name] = len(ids)
        counts = []
        for n, _ in LAYERS:
            r = pya.Region(c.begin_shapes_rec(index[n]))
            if n in SHARED and "fd_sc" in c.name:
                r &= pya.Region(c.bbox(outline))
            r.merge()
            if n not in CUTS:
                c.shapes(drawn[n]).insert(r)
            counts.append(cut(r, n, len(ids) - 1))
        meta["masters"].append({"name": c.name, "counts": counts})
    t = inst.trans
    placements.extend((ids[c.name], t.rot, t.disp.x, t.disp.y))


def top_level(name):
    if name in CUTS:
        return pya.Region(top.shapes(index[name]))
    every, cells_only = pya.Region(top.begin_shapes_rec(index[name])), pya.Region(top.begin_shapes_rec(drawn[name]))
    return every - cells_only


meta["top"] = [cut(top_level(n), n, -1) for n, _ in LAYERS]
meta["slanted"] = slanted
for name, data in (("rects", rects), ("placements", placements)):
    with open(f"{OUT}/{name}.i32", "wb") as f:
        data.tofile(f)

# --- the 20 x 20 um window for the cell scene: true polygons, clipped at the window edge
x, y, w = CELL_WINDOW
box = pya.DBox(x, y, x + w, y + w).to_itype(ly.dbu)
cells = {"origin": [box.left, box.bottom], "size": box.width(), "layers": {}, "instances": []}
for n, _ in LAYERS:
    r = pya.Region(top.begin_shapes_rec_touching(index[n], box)) & pya.Region(box)
    r.merge()
    cells["layers"][n] = [{"hull": [[p.x - box.left, p.y - box.bottom] for p in poly.each_point_hull()],
                           "holes": [[[p.x - box.left, p.y - box.bottom] for p in poly.each_point_hole(h)] for h in range(poly.holes())]}
                          for poly in r.each()]
for inst in top.each_inst():
    b = inst.bbox()
    if b.overlaps(box):
        cells["instances"].append([inst.cell.name, b.left - box.left, b.bottom - box.bottom, b.width(), b.height()])
json.dump(meta, open(f"{OUT}/meta.json", "w"))
json.dump(cells, open(f"{OUT}/cells.json", "w"))
print("masters", len(ids), "placements", len(placements) // 4, "rects", len(rects) // 4, "slanted", len(slanted))
print("top", dict(zip(meta["layers"], meta["top"])))
print("cell window", {k: len(v) for k, v in cells["layers"].items()}, len(cells["instances"]), "instances")
