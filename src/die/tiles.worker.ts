// Unpacks die.bin (see scripts/die_pack.py) and expands it into 128 um tiles of plain rectangles.
import { gunzip, unpack, type Column } from './columns';
import { CUTS, GRID, LAYERS, PARTS, TILE, type FromWorker, type LayerName, type ToWorker } from './format';

interface Header {
  size: number;
  layers: string[];
  cut: Record<string, number>;
  masters: string[];
  columns: Column[];
}

const L = LAYERS.length;
let head: Header;
let cols = new Map<string, Int32Array>();
const EMPTY = new Int32Array(0);
const get = (n: string) => cols.get(n) ?? EMPTY;

// per master and layer: the range of its rectangles (or via arrays) in the columns
let start: Int32Array[] = [];
let extent: Int32Array;         // master outline from metal 1: x0 y0 x1 y1
let placeOf: Int32Array[] = []; // placements touching each tile
let wireOf: Int32Array[][] = [];

const post = (m: FromWorker, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

/** Placement transform: KLayout codes r0 r90 r180 r270 m0 m45 m90 m135. */
function rot(code: number): [number, number, number, number] {
  return ([[1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1], [0, 1, -1, 0], [1, 0, 0, -1], [0, 1, 1, 0], [-1, 0, 0, 1], [0, -1, -1, 0]] as
    [number, number, number, number][])[code];
}

function index() {
  const M = head.masters.length;
  start = LAYERS.map((l) => {
    const n = get(`n.${l}`), s = new Int32Array(M + 1);
    for (let i = 0; i < M; i++) s[i + 1] = s[i] + n[i];
    return s;
  });
  // bounding boxes: everything for tiling, metal 1 for picking
  const full = new Int32Array(M * 4);
  extent = new Int32Array(M * 4);
  for (let m = 0; m < M; m++) {
    const b = [1e9, 1e9, -1e9, -1e9], o = [1e9, 1e9, -1e9, -1e9];
    LAYERS.forEach((l, li) => {
      const cut = CUTS.has(l), x = get(`x.${l}`), y = get(`y.${l}`);
      for (let i = start[li][m]; i < start[li][m + 1]; i++) {
        const w = cut ? (get(`c.${l}`)[i] - 1) * get(`p.${l}`)[i] + head.cut[l] : get(`w.${l}`)[i];
        const h = cut ? (get(`r.${l}`)[i] - 1) * get(`q.${l}`)[i] + head.cut[l] : get(`h.${l}`)[i];
        for (const t of l === 'm1' ? [b, o] : [b]) {
          t[0] = Math.min(t[0], x[i]); t[1] = Math.min(t[1], y[i]); t[2] = Math.max(t[2], x[i] + w); t[3] = Math.max(t[3], y[i] + h);
        }
      }
    });
    full.set(b, m * 4); extent.set(o, m * 4);
  }
  const lists: number[][] = Array.from({ length: GRID * GRID }, () => []);
  const px = get('place.x'), py = get('place.y'), pm = get('place.master'), pr = get('place.rot');
  const clampT = (v: number) => Math.max(0, Math.min(GRID - 1, Math.floor(v / TILE)));
  for (let i = 0; i < px.length; i++) {
    const [x0, y0, x1, y1] = place(full, pm[i], pr[i], px[i], py[i]);
    for (let ty = clampT(y0); ty <= clampT(y1); ty++) for (let tx = clampT(x0); tx <= clampT(x1); tx++) lists[ty * GRID + tx].push(i);
  }
  placeOf = lists.map((l) => Int32Array.from(l));
  wireOf = LAYERS.map((l) => {
    const bins: number[][] = Array.from({ length: GRID * GRID }, () => []);
    const x = get(`top.x.${l}`), y = get(`top.y.${l}`), w = get(`top.w.${l}`), h = get(`top.h.${l}`), c = head.cut[l] ?? 0;
    for (let i = 0; i < x.length; i++) {
      const x1 = x[i] + (c || w[i]), y1 = y[i] + (c || h[i]);
      for (let ty = clampT(y[i]); ty <= clampT(y1); ty++) for (let tx = clampT(x[i]); tx <= clampT(x1); tx++) bins[ty * GRID + tx].push(i);
    }
    return bins.map((b) => Int32Array.from(b));
  });
}

function place(boxes: Int32Array, m: number, r: number, dx: number, dy: number): [number, number, number, number] {
  const [a, b, c, d] = rot(r), i = m * 4;
  const x0 = a * boxes[i] + b * boxes[i + 1] + dx, y0 = c * boxes[i] + d * boxes[i + 1] + dy;
  const x1 = a * boxes[i + 2] + b * boxes[i + 3] + dx, y1 = c * boxes[i + 2] + d * boxes[i + 3] + dy;
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

let scratch = new Uint16Array(1 << 20);

function expand(tile: number, cutsOnly: boolean) {
  const ox = (tile % GRID) * TILE, oy = Math.floor(tile / GRID) * TILE;
  const first = new Uint32Array(L + 1);
  let n = 0;
  const put = (x0: number, y0: number, x1: number, y1: number) => {
    x0 -= ox; y0 -= oy; x1 -= ox; y1 -= oy;
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > TILE) x1 = TILE; if (y1 > TILE) y1 = TILE;
    if (x1 <= x0 || y1 <= y0) return;
    if (n + 4 > scratch.length) { const s = new Uint16Array(scratch.length * 2); s.set(scratch); scratch = s; }
    scratch[n++] = x0; scratch[n++] = y0; scratch[n++] = x1; scratch[n++] = y1;
  };
  const px = get('place.x'), py = get('place.y'), pm = get('place.master'), pr = get('place.rot');
  LAYERS.forEach((l, li) => {
    first[li] = n / 4;
    const cut = CUTS.has(l);
    if (cut !== cutsOnly) return;
    const X = get(`x.${l}`), Y = get(`y.${l}`), W = get(`w.${l}`), H = get(`h.${l}`);
    const C = get(`c.${l}`), R = get(`r.${l}`), P = get(`p.${l}`), Q = get(`q.${l}`), S = head.cut[l] ?? 0;
    for (const i of placeOf[tile]) {
      const m = pm[i], a = start[li][m], z = start[li][m + 1];
      if (a === z) continue;
      const [ra, rb, rc, rd] = rot(pr[i]), dx = px[i], dy = py[i];
      const one = (x: number, y: number, w: number, h: number) => {
        const x0 = ra * x + rb * y + dx, y0 = rc * x + rd * y + dy;
        const x1 = x0 + ra * w + rb * h, y1 = y0 + rc * w + rd * h;
        put(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
      };
      for (let k = a; k < z; k++) {
        if (!cut) one(X[k], Y[k], W[k], H[k]);
        else for (let r = 0; r < R[k]; r++) for (let c = 0; c < C[k]; c++) one(X[k] + c * P[k], Y[k] + r * Q[k], S, S);
      }
    }
    const tx = get(`top.x.${l}`), ty = get(`top.y.${l}`), tw = get(`top.w.${l}`), th = get(`top.h.${l}`);
    for (const i of wireOf[li][tile]) put(tx[i], ty[i], tx[i] + (S || tw[i]), ty[i] + (S || th[i]));
  });
  first[L] = n / 4;
  // sort every layer's shapes by square, row by row and back again, so neighbours in the picture are neighbours in the list
  const data = new Uint16Array(n), part = new Uint32Array(L * PARTS + 1), box = new Uint16Array(L * PARTS * 4), side = Math.sqrt(PARTS), sub = TILE / side, of = (i: number) => { const x = Math.min(side - 1, Math.floor((scratch[i] + scratch[i + 2]) / 2 / sub)), y = Math.min(side - 1, Math.floor((scratch[i + 1] + scratch[i + 3]) / 2 / sub)); return y * side + (y & 1 ? side - 1 - x : x); };
  for (let li = 0; li < L; li++) {
    const count = new Uint32Array(PARTS), at = new Uint32Array(PARTS); for (let i = first[li] * 4; i < first[li + 1] * 4; i += 4) count[of(i)]++;
    for (let k = 0, a = first[li]; k < PARTS; k++) { part[li * PARTS + k] = at[k] = a; a += count[k]; box[(li * PARTS + k) * 4] = box[(li * PARTS + k) * 4 + 1] = 65535; }
    for (let i = first[li] * 4; i < first[li + 1] * 4; i += 4) { const k = of(i), o = at[k]++ * 4, b = (li * PARTS + k) * 4; for (let q = 0; q < 4; q++) { const v = data[o + q] = scratch[i + q]; box[b + q] = q < 2 ? Math.min(box[b + q], v) : Math.max(box[b + q], v); } }
  }
  part[L * PARTS] = first[L];
  post({ type: 'tile', tile: { tile, cuts: cutsOnly, data, first, part, box } }, [data.buffer, part.buffer, box.buffer]);
}

function pick(id: number, x: number, y: number) {
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  let name: string | null = null, box: [number, number, number, number] | null = null, area = Infinity;
  if (tx >= 0 && ty >= 0 && tx < GRID && ty < GRID) {
    const px = get('place.x'), py = get('place.y'), pm = get('place.master'), pr = get('place.rot');
    for (const i of placeOf[ty * GRID + tx]) {
      if (head.masters[pm[i]] === 'sealring') continue;
      const b = place(extent, pm[i], pr[i], px[i], py[i]);
      const s = (b[2] - b[0]) * (b[3] - b[1]);
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && s < area) { area = s; name = head.masters[pm[i]]; box = b; }
    }
  }
  post({ type: 'pick', id, name, box });
}

function shapes() {
  // every shape as drawn on the chip: masters times placements, plus top-level wires and vias
  let n = 0;
  const per = new Float64Array(head.masters.length);
  LAYERS.forEach((l: LayerName, li) => {
    for (let m = 0; m < per.length; m++) for (let i = start[li][m]; i < start[li][m + 1]; i++) per[m] += CUTS.has(l) ? get(`c.${l}`)[i] * get(`r.${l}`)[i] : 1;
    n += get(`top.x.${l}`).length;
  });
  for (const m of get('place.master')) n += per[m];
  return n;
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      ({ head, cols } = unpack<Header>(await gunzip(m.url)));
      index();
      const n = get('slant.layer').length;
      // slanted shapes belong to a few masters: place each copy
      const list: number[] = [], ll: number[] = [];
      const px = get('place.x'), py = get('place.y'), pm = get('place.master'), pr = get('place.rot'), own = get('slant.owner');
      const masters = new Set(own);
      for (let i = 0; i < pm.length; i++) if (masters.has(pm[i])) {
        const [a, b, c, d] = rot(pr[i]);
        for (let k = 0; k < n; k++) if (own[k] === pm[i]) {
          const y0 = get('slant.y0')[k], y1 = get('slant.y1')[k];
          const q = [[get('slant.bl')[k], y0], [get('slant.br')[k], y0], [get('slant.tr')[k], y1], [get('slant.tl')[k], y1]]
            .map(([x, y]) => [a * x + b * y + px[i], c * x + d * y + py[i]]);
          for (const v of q) list.push(v[0], v[1]);
          ll.push(LAYERS.indexOf(head.layers[get('slant.layer')[k]] as LayerName));
        }
      }
      post({ type: 'ready', info: { size: head.size, shapes: shapes(), slant: Float32Array.from(list), slantLayer: Uint8Array.from(ll) } });
    } else if (m.type === 'tile') expand(m.tile, m.cuts);
    else pick(m.id, m.x, m.y);
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
};
