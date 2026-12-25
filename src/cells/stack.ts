import Earcut from 'three/src/extras/lib/earcut.js';
import { ray, smooth, view, type Camera, type View } from '../camera';
import type { LayerName } from '../die/format';
import { HIDE_FS, HIDE_VS, LINE_FS, LINE_VS, MASK_FS, MASK_VS, SHOW_FS, SHOW_VS, SOLID_FS, SOLID_VS } from './shaders';
import { studio } from './studio';
import { Shadow } from '../shadow';
import { theme } from '../theme';
import { CELLS, DAY, NIGHT, cellFrame, RIG, cast, cellGlow, cellLight, metals, placed } from '../theme/scene';

interface Data { unit: number; size: number; origin: [number, number]; layers: Partial<Record<LayerName, number[] | number[][][]>>; cells: [string, number, number, number, number][] }

/** One group lifts as a whole: a metal together with the cuts that hang under it. */
export const GROUPS: { id: LayerName; name: string; what: string; cut?: LayerName }[] = [
  { id: 'comp', name: 'Diffusion', what: 'where the transistors sit' },
  { id: 'poly', name: 'Poly', what: 'the transistor gates' },
  { id: 'm1', name: 'Metal 1', what: 'power rails, wiring inside cells', cut: 'contact' },
  { id: 'm2', name: 'Metal 2', what: 'vertical routing', cut: 'via1' },
  { id: 'm3', name: 'Metal 3', what: 'horizontal routing', cut: 'via2' },
  { id: 'm4', name: 'Metal 4', what: 'vertical routing, power straps', cut: 'via3' },
  { id: 'm5', name: 'Metal 5', what: 'long horizontal routing', cut: 'via4' },
];
/** Heights in um, schematic. */
const Z: Record<string, [number, number]> = {
  comp: [0, .2], poly: [.28, .6], contact: [.2, 1.25], m1: [1.25, 1.8], via1: [1.8, 2.5], m2: [2.5, 3.05], via2: [3.05, 3.75], m3: [3.75, 4.3],
  via3: [4.3, 5], m4: [5, 5.6], via4: [5.6, 6.4], m5: [6.4, 7.2],
};
const TOP = 7.2, GAPS = [0, 2.5, 3.2, 3.2, 3.2, 3.2, 3.4];

// reflectance of each layer: the colours of the layout, as tinted metal
/** The colours of the layers come from the theme (`dress`). */
const METAL: Record<string, { f0: number[]; mat: [rough: number, sheen: number, wave: number, mirror: number] }> = {
  comp: { f0: [], mat: [.4, .42, .02, .6] }, poly: { f0: [], mat: [.32, .3, .02, .8] },
  m1: { f0: [], mat: [.2, .06, .035, 1] }, m2: { f0: [], mat: [.2, .06, .035, .95] }, m3: { f0: [], mat: [.2, .06, .035, 1] },
  m4: { f0: [], mat: [.17, .05, .03, 1] }, m5: { f0: [], mat: [.15, .04, .026, .95] },
  plug: { f0: [.5, .52, .56], mat: [.3, .12, 0, .8] }, base: { f0: [.09, .105, .135], mat: [.08, .03, .003, .9] },
};

let dressed = -1;
const dress = () => { const now = theme.day + +theme.crisp; if (dressed === now) return; dressed = now; const c = metals(); GROUPS.forEach((g, i) => { METAL[g.id].f0 = c.slice(i * 3, i * 3 + 3); }); };

interface Part { vao: WebGLVertexArrayObject; n: number }
interface Group { metal: Part; cuts: Part | null; mask: WebGLTexture; bits: Uint8Array; frame: WebGLVertexArrayObject; shapes: number }
const MASK = 1024, BITS = 512;

export class CellStack {
  /** Thickness of the silicon under the stack, um. Schematic, like the heights. */
  static readonly BASE = 1.1;
  readonly size: number; readonly centre: [number, number];
  readonly cells: Data['cells'];
  /** 0: flat in the die. 1: full height. */
  rise = 1;
  /** How far each layer has lifted off the one below, 0 to 1. Index 0 stays put. */
  open = new Float32Array(GROUPS.length);
  /** Opacity of the whole stack, and of each layer. */
  alpha = 1; fade = new Float32Array(GROUPS.length).fill(1);
  /** Thickness of the silicon under it: hidden while the die is still around it. */
  slab = 1;
  hover = -1;
  /** The layer that was picked, and how strongly it glows, 0 to 1. */
  picked = -1; glow = 0;
  /** How far each layer is lit up, 0 to 1. */
  readonly lit = new Float32Array(GROUPS.length);
  /** The same in two parts, for the crisp light theme: how far it is pointed at, and how far it is lit up because it was picked. */
  readonly hot = new Float32Array(GROUPS.length); readonly soft = new Float32Array(GROUPS.length);
  /** 1: wires throw shadows on the layers below. 0: without them, and with fewer samples at the edges. */
  rich = 1;
  readonly counts: number[] = [];

  private groups: Group[] = [];
  private base!: Part;
  private night: WebGLTexture; private bright: WebGLTexture | null = null; private shadow: Shadow | null = null; private blank: WebGLTexture;
  private solidDay: WebGLProgram | null = null; private sillDay: WebGLProgram | null = null; private solid: WebGLProgram; private sill: WebGLProgram; private line: WebGLProgram; private show: WebGLProgram; private hide: WebGLProgram; private u = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private ms: ({ fbo: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer; out: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number; of: number } | null)[] = [null, null];
  private none: WebGLVertexArrayObject;

  static async load(gl: WebGL2RenderingContext, url: string) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return new CellStack(gl, await r.json()); }

  private constructor(private gl: WebGL2RenderingContext, d: Data) {
    this.size = d.size; this.centre = [d.origin[0] + d.size / 2, d.origin[1] + d.size / 2]; this.cells = d.cells;
    this.solid = this.program(SOLID_VS, SOLID_FS(false)); this.sill = this.program(SOLID_VS, SOLID_FS(true)); this.line = this.program(LINE_VS, LINE_FS); this.show = this.program(SHOW_VS, SHOW_FS); this.hide = this.program(HIDE_VS, HIDE_FS);
    this.none = gl.createVertexArray()!; this.night = studio(gl, NIGHT);
    this.blank = this.texture(1, 1, gl.R8, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));
    const mask = this.program(MASK_VS, MASK_FS); for (const g of GROUPS) this.groups.push(this.group(d, g, mask));
    this.base = this.slabPart(); gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private program(vs: string, fs: string) {
    const gl = this.gl, p = gl.createProgram()!;
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    this.u.set(p, new Map()); return p;
  }
  private loc(p: WebGLProgram, n: string) { const m = this.u.get(p)!; if (!m.has(n)) m.set(n, this.gl.getUniformLocation(p, n)); return m.get(n)!; }

  private texture(w: number, h: number, format: number, levels: number) {
    const gl = this.gl, t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
  }

  private part(v: number[], ix: number[]): Part {
    const gl = this.gl, n = v.length / 6, buf = new ArrayBuffer(n * 16), f = new Float32Array(buf), b = new Int8Array(buf), vao = gl.createVertexArray()!;
    for (let i = 0; i < n; i++) { f.set([v[i * 6], v[i * 6 + 1], v[i * 6 + 2]], i * 4); for (let k = 0; k < 3; k++) b[i * 16 + 12 + k] = Math.round(v[i * 6 + 3 + k] * 127); }
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 16, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), gl.STATIC_DRAW);
    return { vao, n: ix.length };
  }

  /** Real outlines, raised: flat top, straight walls, and a rounded edge between them that catches the lights. */
  private group(d: Data, g: (typeof GROUPS)[number], maskProg: WebGLProgram): Group {
    const gl = this.gl, half = d.size / 2, [z0, z1] = Z[g.id], b = Math.min(.075, (z1 - z0) * .22), v: number[] = [], ix: number[] = [], flat: number[] = [], fix: number[] = [];
    const polys = (d.layers[g.id] ?? []) as number[][][];
    for (const rings of polys) {
      const all: [number, number][][] = rings.map((r, k) => {
        let p: [number, number][] = []; for (let i = 0; i < r.length; i += 2) p.push([r[i] * d.unit - half, r[i + 1] * d.unit - half]);
        const area = p.reduce((s, q, i) => { const n = p[(i + 1) % p.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0);
        return (area > 0) === (k === 0) ? p : p.reverse();                                  // material on the left of every edge
      });
      const outer: number[] = [], inner: number[] = [], holes: number[] = [];
      all.forEach((p, k) => {
        if (k) holes.push(outer.length / 2);
        const n = p.length, into = p.map((q, i) => { const r = p[(i + 1) % n], l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1; return [-(r[1] - q[1]) / l, (r[0] - q[0]) / l]; });
        const m = p.map((_, i) => { const a = into[(i + n - 1) % n], c = into[i], s = 1 + a[0] * c[0] + a[1] * c[1]; return s < .1 ? c : [(a[0] + c[0]) / s, (a[1] + c[1]) / s]; });
        p.forEach((q, i) => { outer.push(...q); inner.push(q[0] + m[i][0] * b, q[1] + m[i][1] * b); });
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, o = [-into[i][0], -into[i][1]], at = v.length / 6;
          for (const [z, inset, nz] of [[z0, 0, 0], [z1 - b, 0, 0], [z1 - b * .2929, .2929, Math.SQRT1_2], [z1, 1, 1]] as const) {
            const nr = Math.sqrt(1 - nz * nz);
            for (const e of [i, j]) v.push(p[e][0] + m[e][0] * b * inset, p[e][1] + m[e][1] * b * inset, z, o[0] * nr, o[1] * nr, nz);
          }
          for (let s = 0; s < 3; s++) ix.push(at + s * 2, at + s * 2 + 1, at + s * 2 + 2, at + s * 2 + 1, at + s * 2 + 3, at + s * 2 + 2);
        }
      });
      const tri: number[] = Earcut(outer, holes, 2), at = v.length / 6, fa = flat.length / 2;
      for (let i = 0; i < inner.length; i += 2) v.push(inner[i], inner[i + 1], z1, 0, 0, 1);
      for (const t of tri) { ix.push(at + t); fix.push(fa + t); } flat.push(...outer);
      const under = v.length / 6; for (let i = 0; i < outer.length; i += 2) v.push(outer[i], outer[i + 1], z0, 0, 0, -1);
      for (let t = 0; t < tri.length; t += 3) ix.push(under + tri[t], under + tri[t + 2], under + tri[t + 1]);      // the underside, for looking up from below
    }
    const metal = this.part(v, ix), cutData = (g.cut && d.layers[g.cut]) as number[] | undefined; let cuts: Part | null = null;
    if (g.cut && cutData) {
      const cv: number[] = [], ci: number[] = [], [c0, c1] = Z[g.cut];
      for (let k = 0; k < cutData.length; k += 4) {
        const [x, y, w, h] = cutData.slice(k, k + 4).map((q) => q * d.unit), x0 = x - half, y0 = y - half, x1 = x0 + w, y1 = y0 + h;
        // a plug is round in silicon; the normals bend around it so that it shines like a column
        for (const [ax, ay, bx, by, nx, ny] of [[x0, y0, x1, y0, 0, -1], [x1, y0, x1, y1, 1, 0], [x1, y1, x0, y1, 0, 1], [x0, y1, x0, y0, -1, 0]]) {
          const at = cv.length / 6, dx = Math.sign(bx - ax) * .45, dy = Math.sign(by - ay) * .45;
          for (const [px, py, sx, sy] of [[ax, ay, -dx, -dy], [bx, by, dx, dy]]) for (const z of [c0, c1]) { const l = Math.hypot(nx + sx, ny + sy); cv.push(px, py, z, (nx + sx) / l, (ny + sy) / l, 0); }
          ci.push(at, at + 2, at + 1, at + 2, at + 3, at + 1);
        }
        const e = cv.length / 6; cv.push(x0, y0, c0, 0, 0, -1, x1, y0, c0, 0, 0, -1, x1, y1, c0, 0, 0, -1, x0, y1, c0, 0, 0, -1); ci.push(e, e + 2, e + 1, e, e + 3, e + 2);
      }
      cuts = this.part(cv, ci);
    }
    this.counts.push(polys.length);
    // the outline as a picture: what the neighbours see of this layer
    const tex = this.texture(MASK, MASK, gl.R8, 11), fbo = gl.createFramebuffer()!, vao = gl.createVertexArray()!, vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.viewport(0, 0, MASK, MASK); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(maskProg); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(flat), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(fix), gl.STATIC_DRAW);
    gl.drawElements(gl.TRIANGLES, fix.length, gl.UNSIGNED_INT, 0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 1); const px = new Uint8Array(BITS * BITS * 4), bits = new Uint8Array(BITS * BITS);
    gl.readPixels(0, 0, BITS, BITS, gl.RGBA, gl.UNSIGNED_BYTE, px); for (let i = 0; i < bits.length; i++) bits[i] = px[i * 4]; gl.deleteFramebuffer(fbo); gl.deleteVertexArray(vao); gl.deleteBuffer(vb); gl.deleteBuffer(ib);
    // hairline around the layer
    const frame = gl.createVertexArray()!, hi = z1, s = half + .25; gl.bindVertexArray(frame); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-s, -s, hi, s, -s, hi, s, s, hi, -s, s, hi]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    return { metal, cuts, mask: tex, bits, frame, shapes: polys.length };
  }

  private slabPart() {
    const h = this.size / 2, v: number[] = [], ix: number[] = [], b = .035, D = -CellStack.BASE;
    const quad = (p: number[][], n: number[]) => { const at = v.length / 6; for (const q of p) v.push(...q, ...n); ix.push(at, at + 1, at + 2, at, at + 2, at + 3); };
    const i = h - b; quad([[-i, -i, 0], [i, -i, 0], [i, i, 0], [-i, i, 0]], [0, 0, 1]); quad([[-i, i, D], [i, i, D], [i, -i, D], [-i, -i, D]], [0, 0, -1]);
    for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const t = [-y, x], at = (k: number, r: number, z: number) => [x * r + t[0] * k * r, y * r + t[1] * k * r, z];
      quad([at(-1, h, -b), at(1, h, -b), at(1, i, 0), at(-1, i, 0)], [x * .7071, y * .7071, .7071]); quad([at(-1, h, D + b), at(1, h, D + b), at(1, h, -b), at(-1, h, -b)], [x, y, 0]);
      quad([at(-1, i, D), at(1, i, D), at(1, h, D + b), at(-1, h, D + b)], [x * .7071, y * .7071, -.7071]);
    }
    return this.part(v, ix);
  }

  /** Heights of the layers right now, um. */
  lift(i: number) { let z = 0; for (let k = 1; k <= i; k++) z += this.open[k] * GAPS[k]; return z; }
  top() { return TOP * this.rise + this.lift(GROUPS.length - 1); }
  level(i: number, side: 0 | 1 = 1) { return Z[GROUPS[i].id][side] * this.rise + this.lift(i); }
  /** Opening from the top metal down: each layer starts a little after the one above it. */
  static gap(i: number, p: number) { return i ? smooth(p * 1.9 - (GROUPS.length - 1 - i) * .18) : 0; }
  static height(p: number) { return GAPS.reduce((z, g, i) => z + g * CellStack.gap(i, p), TOP); }
  spread(p: number) { for (let i = 1; i < GROUPS.length; i++) this.open[i] = CellStack.gap(i, p); }

  /** Which layer is under a point of the picture (CSS pixels)? The nearest shape that is hit, from any side, otherwise the layer whose plate is hit first. */
  pick(c: Camera, w: number, h: number, px: number, py: number) {
    const { o, d } = ray(c, w, h, px, py), S = this.size / 2, x = o[0] + c.x - this.centre[0], y = o[1] + c.y - this.centre[1], z = o[2] + c.z; let plate = -1, first = Infinity, best = Infinity, hit = -1;
    // where the line of sight enters a flat box of the stack's outline, or Infinity
    const box = (z0: number, z1: number) => { let a = 0, b = Infinity; for (const [p, q, lo, hi] of [[x, d[0], -S, S], [y, d[1], -S, S], [z, d[2], z0, z1]]) { const k = 1 / (q || 1e-12), s = (lo - p) * k, e = (hi - p) * k; a = Math.max(a, Math.min(s, e)); b = Math.min(b, Math.max(s, e)); } return a < b ? a : Infinity; };
    const wall = box(-CellStack.BASE, 0);                                                              // nothing is seen through the silicon
    for (let i = 0; i < GROUPS.length; i++) {
      if (this.fade[i] < .5) continue; const z0 = this.level(i, 0), z1 = this.level(i), t = box(z0, z1); if (t >= wall) continue;
      if (t < first) { first = t; plate = i; }
      const f = ((d[2] < 0 ? z1 : z0) - z) / (d[2] || 1e-12), a = (x + d[0] * f) / this.size + .5, b = (y + d[1] * f) / this.size + .5;
      if (f > 0 && f < best && f < wall && a >= 0 && b >= 0 && a < 1 && b < 1 && this.groups[i].bits[Math.floor(b * BITS) * BITS + Math.floor(a * BITS)] > 90) { best = f; hit = i; }
    }
    return hit >= 0 ? hit : plate;
  }

  /** A point of the stack (um from its centre, height) in CSS pixels. */
  project(c: Camera, w: number, h: number, x: number, y: number, z: number) {
    const m = view(c, w, h, 1, 1).m, X = x + this.centre[0] - c.x, Y = y + this.centre[1] - c.y, Q = z - c.z, k = m[3] * X + m[7] * Y + m[11] * Q + m[15];
    return { x: ((m[0] * X + m[4] * Y + m[8] * Q + m[12]) / k + 1) / 2 * w, y: (1 - (m[1] * X + m[5] * Y + m[9] * Q + m[13]) / k) / 2 * h };
  }

  /** One set for each number of samples: making them anew whenever a movement starts or ends costs a late picture. */
  private buffers(w: number, h: number, samples: number) {
    const gl = this.gl, slot = samples === 2 ? 1 : samples === 8 ? 2 : 0, had = this.ms[slot]; if (had?.w === w && had.h === h && had.of === samples) return had;
    if (had) { gl.deleteFramebuffer(had.fbo); gl.deleteFramebuffer(had.out); gl.deleteRenderbuffer(had.color); gl.deleteRenderbuffer(had.depth); gl.deleteTexture(had.tex); }
    const n = Math.min(samples, gl.getParameter(gl.MAX_SAMPLES)), color = gl.createRenderbuffer()!, depth = gl.createRenderbuffer()!, fbo = gl.createFramebuffer()!, out = gl.createFramebuffer()!, tex = this.texture(w, h, gl.RGBA8, 1);
    gl.bindRenderbuffer(gl.RENDERBUFFER, color); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGBA8, w, h); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return this.ms[slot] = { fbo, color, depth, out, tex, w, h, of: samples };
  }

  /** Draws the picture aside. `fine`: twice the size, scaled down, because the lit edges are thinner than a pixel. `put` lays it over what is there. In between, `cover` keeps the chip from being lit where the cells hide it. */
  render(c: Camera, W: number, H: number, dpr: number, fine = false, over = false, part = Infinity) {
    this.last = null; if (this.alpha < .004) return false; dress(); if (fine) { W *= 2; H *= 2; dpr *= 2; }
    const gl = this.gl, b = this.buffers(W, H, fine ? 2 : dpr < 1.5 && !over && this.rich > 0 ? 8 : 4), v: View = view(c, W, H, dpr, 1), n = GROUPS.length; let p = this.solid; const L = (k: string) => this.loc(p, k);
    const ox = this.centre[0] - c.x, oy = this.centre[1] - c.y, eye = [v.eye[0] - ox, v.eye[1] - oy, v.eye[2] + c.z], top = this.top(), a = c.turn + .34 * Math.sin(c.turn * 2 + .5), ca = Math.cos(a), sa = Math.sin(a);   // the lights lag and lead a little, so highlights slide while it turns
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo); gl.viewport(0, 0, W, H); const box = this.box(v, ox, oy, c.z, top, W, H, fine ? H : part, dpr); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST); gl.scissor(...box);      // clearing all of it is quicker than a part
    this.seen = { m: v.m, at: [ox, oy, -CellStack.BASE * this.slab - c.z], much: smooth((Math.cos(c.tilt) - .02) / .3) * smooth(this.slab * 1.6 - .6), off: cast(c.turn, c.tilt).map((q) => q * this.size * .13) as [number, number] };
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const under = smooth((.15 - Math.cos(c.tilt)) / .5), below = Math.cos(c.tilt) < 0;
    const crisp = theme.crisp, back = crisp ? CELLS.back * Math.max(...this.hot) * (1 - Math.min(1, Math.max(...this.soft) * 2)) : 0, mood = (i: number) => { if (theme.light) gl.uniform4f(L('uMood'), +crisp, crisp && i >= 0 ? this.hot[i] : 0, back * (i >= 0 ? 1 - this.hot[i] : 1), +(i === 6)); };
    const room = theme.light ? this.bright ??= studio(gl, DAY) : this.night;
    const day = theme.light, sill = day ? this.sillDay ??= this.program(SOLID_VS, SOLID_FS(true, true)) : this.sill, solid = day ? this.solidDay ??= this.program(SOLID_VS, SOLID_FS(false, true)) : this.solid, lamp = placed(RIG.key, 0, c.tilt), fill = placed(RIG.fill, 0, c.tilt);
    for (p of [sill, solid]) {
    gl.useProgram(p); gl.uniformMatrix4fv(L('uVP'), false, v.m); gl.uniform3f(L('uOff'), ox, oy, -c.z); gl.uniform3f(L('uEye'), eye[0], eye[1], eye[2]); gl.uniform1f(L('uPx'), v.unit);
    gl.uniformMatrix2fv(L('uTurn'), false, [ca, sa, -sa, ca]); gl.uniform1f(L('uMid'), top * .5); gl.uniform1f(L('uRich'), this.rich);
    { const s = Math.sin(c.turn), k = Math.cos(c.turn), t = Math.cos(c.tilt); gl.uniform3f(L('uCamRight'), k, -s, 0); gl.uniform3f(L('uCamUp'), t * s, t * k, Math.sin(c.tilt)); }
    // the lamp stands left of the camera and moves with it: back from studio to stack coordinates
    const kx = -17, ky = -3, kz = 24; gl.uniform3f(L('uKey'), ca * kx + sa * ky, -sa * kx + ca * ky, (top + kz) * (1 - under) - kz * under); gl.uniform1f(L('uBack'), .22 * under);
    if (day) { const [x, y, z] = lamp.map((q) => q * 34), [i, j, k] = fill; gl.uniform3f(L('uKey'), ca * x + sa * y, -sa * x + ca * y, top * .5 + z); gl.uniform3f(L('uFill'), ca * i + sa * j, -sa * i + ca * j, k); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, room); gl.uniform1i(L('uEnv'), 0); gl.uniform4f(L('uAir'), ...cellLight());
    ['uUp1', 'uUp2', 'uUp3', 'uDn1', 'uDn2', 'uSelf'].forEach((k, i) => gl.uniform1i(L(k), i + 1));
    }
    const bind = (slot: number, i: number) => { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, i >= 0 && i < n && this.fade[i] > .3 ? this.groups[i].mask : this.blank); };
    const tint = (k: string, i: number, by: number) => { const f = i >= 0 && i < n ? METAL[GROUPS[i].id].f0 : [0, 0, 0]; gl.uniform3f(L(k), f[0] * by, f[1] * by, f[2] * by); };
    const set = (m: (typeof METAL)[string]) => { gl.uniform3f(L('uF0'), m.f0[0], m.f0[1], m.f0[2]); gl.uniform4f(L('uMat'), ...m.mat); };
    const around = (up: number, down: number, self: number) => {
      for (let k = 0; k < 3; k++) { bind(1 + k, up + k); tint(`uUpC${k + 1}`, up + k, .1); } bind(4, down); bind(5, down - 1); tint('uDnC1', down, .42); tint('uDnC2', down - 1, .3); bind(6, self);
      const under = (i: number) => (i < n ? this.level(i, 0) : 1e3); gl.uniform3f(L('uUpZ'), under(up), under(up + 1), under(up + 2));
      gl.uniform2f(L('uDnZ'), down >= 0 ? this.level(down) : 0, down >= 1 ? this.level(down - 1) : 0);
    };
    const draw = (q: Part) => { gl.bindVertexArray(q.vao); gl.drawElements(gl.TRIANGLES, q.n, gl.UNSIGNED_INT, 0); };
    const base = () => { /* on a pale ground it stands under the wires, as a thin sheet, before the chip around them has gone */ const slab = Math.max(this.slab, .02 * theme.day), bed = smooth(this.rise / .6); if (slab < .01) return; p = sill; gl.useProgram(p); gl.uniform1f(L('uRise'), slab); gl.uniform1f(L('uUp'), 0); gl.uniform1f(L('uFade'), Math.max(this.fade[0], .25) * (1 + (bed - 1) * theme.day)); mood(-1); set(METAL.base); around(0, -5, -1); gl.uniform2f(L('uSpan'), -CellStack.BASE, 0); gl.uniform1f(L('uBack'), .5 * under); draw(this.base); p = solid; }; const clearly = this.fade.every((f) => f > .995); if (clearly === below) base();
    // nearest first, so that metal hidden under other metal is never lit. See-through layers need the other order.
    const order = [...GROUPS.keys()]; if (clearly !== below) order.reverse();
    // hardly risen yet, they all lie at one height: each gets a slice of the depth, so the upper one wins and nothing hidden is lit
    const flat = this.rise < .5 && clearly && !below;
    for (const i of order) {
      const g = this.groups[i], f = this.fade[i]; if (f < .01) continue; if (flat) gl.depthRange((n - 1 - i) / n * .99, (n - i) / n * .99);
      gl.useProgram(p); gl.uniform1f(L('uRise'), this.rise); gl.uniform1f(L('uUp'), this.lift(i)); gl.uniform1f(L('uFade'), f); mood(i);
      if (g.cuts) { set(METAL.plug); around(i, i - 1, -1); gl.uniform2f(L('uSpan'), this.level(i, 0) - 1, this.level(i, 0)); draw(g.cuts); }
      gl.uniform1f(L('uLitUp'), (crisp ? this.soft : this.lit)[i]); set(METAL[GROUPS[i].id]); around(i + 1, i - 1, i); gl.uniform2f(L('uSpan'), this.level(i, 0), this.level(i)); draw(g.metal); gl.uniform1f(L('uLitUp'), 0);
    }
    if (flat) gl.depthRange(.99, 1);
    if (clearly !== below) base(); gl.depthRange(0, 1);
    for (let i = 0; i < n; i++) {
      const g = this.groups[i], f = this.fade[i], thin = cellFrame()[3] * smooth(this.open[Math.max(1, i)] * 1.5), hot = crisp ? this.hot[i] : 0, a = (crisp ? thin + (1 - thin) * hot : this.hover === i ? .85 : thin) * f;
      if (a > .01) { gl.useProgram(this.line); const q = (k: string) => this.loc(this.line, k); gl.uniformMatrix4fv(q('uVP'), false, v.m); gl.uniform3f(q('uOff'), ox, oy, -c.z); gl.uniform1f(q('uRise'), this.rise); gl.uniform1f(q('uUp'), this.lift(i)); { const own = METAL[GROUPS[i].id].f0, top = Math.max(...own), [x, y, z] = cellFrame().map((v, k) => k > 2 ? v : v + ((own[k] / top) ** .6 * .5 - v) * hot); gl.uniform4f(q('uC'), x, y, z, a); } gl.bindVertexArray(g.frame); gl.drawArrays(gl.LINE_LOOP, 0, 4); }
    }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, b.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.out); { let [x, y, w, h] = box; if (day && this.glow >= .004) { /* the tint around a picked layer reads a little beyond the box: take the empty border along, or older pictures show there */ const m = Math.ceil(27 * dpr), r = Math.min(W, x + w + m), t = Math.min(H, y + h + m); x = Math.max(0, x - m); y = Math.max(0, y - m); w = r - x; h = t - y; gl.scissor(x, y, w, h); }
      gl.blitFramebuffer(x, y, x + w, y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); this.last = { tex: b.tex, W, H, dpr, box }; return true;
  }
  /** The part of the picture the cells can reach, in pixels from the lower left. All else stays as it is. */
  private box(v: View, ox: number, oy: number, z: number, top: number, W: number, H: number, rows: number, dpr: number): [number, number, number, number] {
    const m = v.m, s = this.size / 2 + .5, more = 3 + (this.glow < .004 ? 0 : 27 * dpr); let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
    for (const X of [ox - s, ox + s]) for (const Y of [oy - s, oy + s]) for (const Z of [-CellStack.BASE - .5 - z, top + .5 - z]) {
      const k = m[3] * X + m[7] * Y + m[11] * Z + m[15]; if (k <= 0) return [0, 0, W, Math.min(H, rows)];
      const a = (m[0] * X + m[4] * Y + m[8] * Z + m[12]) / k, b = (m[1] * X + m[5] * Y + m[9] * Z + m[13]) / k; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
    }
    const px = (q: number, n: number, to: number) => Math.min(to, Math.max(0, Math.round((q + 1) / 2 * n))), x = px(x0 - 2 * more / W, W, W), y = px(y0 - 2 * more / H, H, Math.min(H, rows)); return [x, y, px(x1 + 2 * more / W, W, W) - x, px(y1 + 2 * more / H, H, Math.min(H, rows)) - y];
  }
  /** Keeps to that part on the page's picture, which may have half as many pixels. */
  private within(wide = this.gl.drawingBufferWidth) { const gl = this.gl, b = this.last!, k = wide / b.W, [x, y, w, h] = b.box, l = Math.ceil(x * k), t = Math.ceil(y * k); gl.enable(gl.SCISSOR_TEST); gl.scissor(l, t, Math.max(0, Math.floor((x + w) * k) - l), Math.max(0, Math.floor((y + h) * k) - t)); }      // inwards: beside it lies an older picture
  private last: { tex: WebGLTexture; W: number; H: number; dpr: number; box: [number, number, number, number] } | null = null;
  /** Marks in the depth buffer of the page's picture where the cells hide everything. */
  cover(to: WebGLFramebuffer | null, w: number, h: number) {
    const gl = this.gl; if (!this.last || this.alpha < .999) return false; gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, w, h); this.within(w); gl.bindVertexArray(this.none); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true); gl.colorMask(false, false, false, false); gl.useProgram(this.hide); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.last.tex); gl.uniform1i(this.loc(this.hide, 'uT'), 0); const pad = w < gl.drawingBufferWidth ? 2.5 : 0; gl.uniform2f(this.loc(this.hide, 'uPad'), pad / w, pad / h); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.colorMask(true, true, true, true); gl.depthMask(false); gl.depthFunc(gl.LESS); gl.disable(gl.SCISSOR_TEST); return true;
  }
  /** The soft shadow under the silicon, on a pale ground. */
  private seen: { m: Float32Array; at: [number, number, number]; much: number; off: [number, number] } | null = null;
  private ground() {
    const gl = this.gl, q = this.seen, h = this.size / 2; if (!q || q.much < .004) return; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    (this.shadow ??= new Shadow(gl)).draw(q.m, [h, h], q.at, this.size * .42, q.off, q.much * this.alpha); gl.disable(gl.BLEND);
  }
  put() {
    const gl = this.gl, b = this.last; if (!b) return; const { W, H, dpr } = b; if (theme.day > 0) this.ground(); this.within(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.useProgram(this.show); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, b.tex); gl.uniform1i(this.loc(this.show, 'uT'), 0); gl.uniform1f(this.loc(this.show, 'uA'), this.alpha);
    { const [much, dark] = cellGlow(), g = this.glow, f = METAL[GROUPS[Math.max(0, this.picked)].id].f0.map((q) => q ** .45 * dark); gl.uniform4f(this.loc(this.show, 'uGlow'), f[0], f[1], f[2], g < .004 ? 0 : g * much); gl.uniform1f(this.loc(this.show, 'uDeep'), theme.day); const r = 26 * dpr; gl.uniform2f(this.loc(this.show, 'uReach'), r / W, r / H); }
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
  }
}
