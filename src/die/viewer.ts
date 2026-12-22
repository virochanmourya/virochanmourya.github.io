import { FULL_VS, RECT_FS, RECT_VS, SLANT_FS, SLANT_VS, composeShader, type Mode } from './shaders';
import { CUTS, GRID, LAYERS, TILE, type DieInfo, type FromWorker, type LayerName, type TileData, type ToWorker } from './format';

export interface Camera {
  x: number; y: number;        // look-at point, um
  scale: number;               // CSS pixels per um at the look-at point
  tilt: number; turn: number;  // radians
  gap: number;                 // height between neighbouring layers, um
}

/** Colours follow docs/assets/src/render_chip.py. Pads are pale aluminium: orange is kept for faults. */
export const COLORS: Record<LayerName, string> = {
  nwell: '#b0697c', comp: '#bd74bd', poly: '#2e9521', contact: '#d7dbe0', m1: '#5b8def', via1: '#dfe6f5', m2: '#9fd14a', via2: '#eef5d8',
  m3: '#3fb5b0', via3: '#d8f2f0', m4: '#e0b050', via4: '#f7e6c0', m5: '#e8d27a', pad: '#c9cdd2',
};
export const ALPHA_FAR: Record<LayerName, number> = {
  nwell: 0, comp: .3, poly: .3, contact: 0, m1: .62, via1: 0, m2: .7, via2: 0, m3: .7, via3: 0, m4: .85, via4: 0, m5: .8, pad: .9,
};
export const ALPHA_NEAR: Record<LayerName, number> = {
  nwell: 0, comp: .8, poly: .85, contact: .8, m1: .85, via1: .8, m2: .74, via2: .8, m3: .74, via3: .8, m4: .6, via4: .8, m5: .55, pad: .8,
};
/** Physical order, for heights: a cut sits between its two metals. */
const HEIGHT = [0, 0, .5, .8, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.3];

type Mask = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
type GpuTile = { vao: WebGLVertexArrayObject; buf: WebGLBuffer; first: Uint32Array; used: number };

const N = LAYERS.length;
const FOV = 26 * Math.PI / 180;
// where each layer lives in the far masks: texture 0..2, channel 0..3
const FAR: Partial<Record<LayerName, [number, number]>> = {
  nwell: [0, 0], comp: [0, 1], poly: [0, 2], pad: [0, 3], m1: [1, 0], m2: [1, 1], m3: [1, 2], m4: [1, 3], m5: [2, 0],
};
const lin = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export class DieViewer {
  readonly gl: WebGL2RenderingContext;
  camera: Camera = { x: 1000.5, y: 1000.5, scale: .4, tilt: 0, turn: 0, gap: 0 };
  /** 0..1 per layer: switches and the assemble control write here. */
  show = Object.fromEntries(LAYERS.map((l) => [l, l === 'nwell' ? 0 : 1])) as Record<LayerName, number>;
  /** extra height per layer in um, for the assemble move */
  drop = Object.fromEntries(LAYERS.map((l) => [l, 0])) as Record<LayerName, number>;
  light = { x: -.7, y: .9, z: 1.15 };
  glow = 1.35;
  /** 0: even light. Higher: a tight pool of light, dark around it. */
  spot = 0;
  focus: { box: [number, number, number, number]; amount: number } | null = null;
  info: DieInfo | null = null;
  ready = false;
  stats = { tiles: 0, rects: 0, near: 0, masksMs: 0, packedBytes: 0 };
  onready: () => void = () => {};
  onneeds: () => void = () => {};
  onerror: (m: string) => void = () => {};

  private worker: Worker;
  private rect: WebGLProgram; private slant: WebGLProgram; private compose = new Map<Mode, WebGLProgram>();
  private u = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private far: Mask[] = [];
  private near: Mask[] = [];
  private solid = new Map<number, GpuTile>();
  private cuts = new Map<number, GpuTile>();
  private asked = new Set<number>();
  private slantVao!: WebGLVertexArrayObject; private slantGroups: [number, number][] = [];
  private empty: WebGLVertexArrayObject;
  private queue: TileData[] = [];
  private masksLeft = GRID * GRID;
  private t0 = 0;
  private frame = 0;
  private picks = new Map<number, (r: { name: string | null; box: [number, number, number, number] | null }) => void>();
  private pickId = 0;
  private dpr = 1;
  private css = { w: 0, h: 0, dpr: 1 };
  /** Resolution factor while moving, lowered by the stage when frames run late. */
  quality = 1;

  constructor(readonly canvas: HTMLCanvasElement, url: string, readonly maskSize = 4096) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.rect = this.program(RECT_VS, RECT_FS);
    this.slant = this.program(SLANT_VS, SLANT_FS);
    this.empty = gl.createVertexArray()!;
    const M = Math.min(maskSize, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.far = [M / 2, M, M].map((s, i) => {
      const m = this.target(s, s, i === 2 ? gl.R8 : gl.RGBA8, true);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      return m;
    });
    this.worker = new Worker(new URL('./tiles.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.message(e.data);
    this.t0 = performance.now();
    this.send({ type: 'load', url: new URL(url, location.href).href });
  }

  private send(m: ToWorker) { this.worker.postMessage(m); }

  private message(m: FromWorker) {
    if (m.type === 'ready') {
      this.info = m.info;
      this.slants(m.info);
      for (let t = 0; t < GRID * GRID; t++) this.send({ type: 'tile', tile: t, cuts: false });
    } else if (m.type === 'tile') this.queue.push(m.tile);
    else if (m.type === 'pick') { this.picks.get(m.id)?.(m); this.picks.delete(m.id); }
    else this.onerror(m.message);
    this.onneeds();
  }

  /** The cell master under a point (um), from the real placement list. */
  pick(x: number, y: number) {
    return new Promise<{ name: string | null; box: [number, number, number, number] | null }>((res) => {
      this.picks.set(++this.pickId, res);
      this.send({ type: 'pick', id: this.pickId, x: x * 200, y: y * 200 });
    });
  }

  private program(vs: string, fs: string) {
    const gl = this.gl, p = gl.createProgram()!;
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    this.u.set(p, new Map());
    return p;
  }

  private loc(p: WebGLProgram, n: string) {
    const m = this.u.get(p)!;
    if (!m.has(n)) m.set(n, this.gl.getUniformLocation(p, n));
    return m.get(n)!;
  }

  private target(w: number, h: number, format: number, mips: boolean): Mask {
    const gl = this.gl, tex = gl.createTexture()!, fbo = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }

  private slants(info: DieInfo) {
    const gl = this.gl, order = [...info.slantLayer.keys()].sort((a, b) => info.slantLayer[a] - info.slantLayer[b]);
    const data = new Float32Array(order.length * 8);
    order.forEach((k, i) => data.set(info.slant.subarray(k * 8, k * 8 + 8), i * 8));
    this.slantGroups = LAYERS.map((_, l) => { const a = order.findIndex((k) => info.slantLayer[k] === l); return a < 0 ? [0, 0] : [a, order.filter((k) => info.slantLayer[k] === l).length]; });
    this.slantVao = gl.createVertexArray()!; gl.bindVertexArray(this.slantVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
    this.slantBuf = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
  }
  private slantBuf!: WebGLBuffer;

  private upload(t: TileData): GpuTile {
    const gl = this.gl, vao = gl.createVertexArray()!, buf = gl.createBuffer()!;
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, t.data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 8, 0); gl.vertexAttribDivisor(0, 1);
    return { vao, buf, first: t.first, used: this.frame };
  }

  /** Draw one layer of one tile. The instance offset is set through the pointer, since WebGL2 has no base instance. */
  private drawRects(t: GpuTile, layer: number) {
    const gl = this.gl, a = t.first[layer], n = t.first[layer + 1] - a;
    if (!n) return 0;
    gl.bindVertexArray(t.vao); gl.bindBuffer(gl.ARRAY_BUFFER, t.buf);
    gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 8, a * 8);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    return n;
  }

  private drawSlants(layer: number) {
    const gl = this.gl, [a, n] = this.slantGroups[layer] ?? [0, 0];
    if (!n) return;
    gl.bindVertexArray(this.slantVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.slantBuf);
    for (const i of [0, 1]) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, a * 32 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }

  private maskPass(channelsOf: (li: number) => [number, number] | null, targets: Mask[], vp: (m: Mask) => Float32Array, grow: (m: Mask) => number,
                   z: (li: number) => number, tiles: [GpuTile, number][], slants: boolean, cx: number, cy: number) {
    const gl = this.gl; let n = 0;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (const prog of slants ? [this.rect, this.slant] : [this.rect]) {
      gl.useProgram(prog);
      let bound = -1;
      for (let li = 0; li < N; li++) {
        const c = channelsOf(li); if (!c) continue;
        const m = targets[c[0]];
        if (bound !== c[0]) {
          bound = c[0]; gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo); gl.viewport(0, 0, m.w, m.h);
          gl.uniformMatrix4fv(this.loc(prog, 'uVP'), false, vp(m)); gl.uniform1f(this.loc(prog, 'uGrow'), grow(m));
        }
        gl.colorMask(c[1] === 0, c[1] === 1, c[1] === 2, c[1] === 3);
        gl.uniform1f(this.loc(prog, 'uZ'), z(li));
        if (prog === this.slant) { gl.uniform2f(this.loc(prog, 'uOrigin'), -cx, -cy); this.drawSlants(li); }
        else for (const [t, id] of tiles) {
          gl.uniform2f(this.loc(prog, 'uOrigin'), (id % GRID) * TILE - cx, Math.floor(id / GRID) * TILE - cy);
          n += this.drawRects(t, li);
        }
      }
    }
    gl.colorMask(true, true, true, true); gl.disable(gl.BLEND);
    return n;
  }

  /** Paint arrived tiles into the full-die masks. Returns true while there is more to do. */
  private build(budgetMs: number) {
    const t = performance.now(), size = this.info!.size, k = 2 / size;
    const ortho = new Float32Array([k, 0, 0, 0, 0, k, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    while (this.queue.length && performance.now() - t < budgetMs) {
      const q = this.queue.shift()!;
      const g = this.upload(q);
      if (q.cuts) { this.cuts.set(q.tile, g); this.asked.delete(q.tile); continue; }
      this.solid.set(q.tile, g);
      this.masksLeft--;
      this.maskPass((li) => FAR[LAYERS[li]] ?? null, this.far, () => ortho, (m) => size / m.w * .5, () => 0, [[g, q.tile]], this.masksLeft === 0, size / 2, size / 2);
      if (this.masksLeft === 0) {
        for (const m of this.far) { this.gl.bindTexture(this.gl.TEXTURE_2D, m.tex); this.gl.generateMipmap(this.gl.TEXTURE_2D); }
        this.ready = true; this.stats.masksMs = performance.now() - this.t0;
        this.onready();
      }
    }
    return this.queue.length > 0;
  }

  /** Camera to clip space, relative to the look-at point, in die units (5 nm). */
  private viewProj(w: number, h: number) {
    const c = this.camera, unit = c.scale * this.dpr / 200;            // device pixels per unit
    const d = h / 2 / Math.tan(FOV / 2) / unit;                        // eye distance in units
    const f = 1 / Math.tan(FOV / 2), ca = Math.cos(c.turn), sa = Math.sin(c.turn), ct = Math.cos(c.tilt), st = Math.sin(c.tilt);
    // view = translate(0,0,-d) * rotX(-tilt) * rotZ(turn)
    const r = [[ca, -sa, 0], [ct * sa, ct * ca, st], [-st * sa, -st * ca, ct]];
    const near = d * .02, farZ = d * 8, A = (farZ + near) / (near - farZ), B = 2 * farZ * near / (near - farZ);
    const m = new Float32Array(16);
    for (let j = 0; j < 3; j++) {
      m[j * 4] = f * h / w * r[0][j]; m[j * 4 + 1] = f * r[1][j]; m[j * 4 + 2] = A * r[2][j]; m[j * 4 + 3] = -r[2][j];
    }
    m[14] = -A * d + B; m[15] = d;
    const eye = [r[2][0] * d, r[2][1] * d, r[2][2] * d];
    return { m, eye, unit };
  }

  private inverse(m: Float32Array, z: number, out: Float32Array, at: number) {
    // rows x, y, w of clip = M * (x, y, 1) on the plane at height z
    const a = m[0], b = m[4], c = m[8] * z + m[12], d = m[1], e = m[5], f = m[9] * z + m[13], g = m[3], h = m[7], i = m[11] * z + m[15];
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C);
    out.set([A * k, B * k, C * k, (c * h - b * i) * k, (a * i - c * g) * k, (b * g - a * h) * k, (b * f - c * e) * k, (c * d - a * f) * k, (a * e - b * d) * k], at);
  }

  private z(li: number) { const c = this.camera; return ((HEIGHT[li] - 2.6) * c.gap + this.drop[LAYERS[li]]) * 200; }

  /** CSS pixel to die position in um, on the metal 1 plane. */
  unproject(px: number, py: number) {
    const r = this.canvas, w = r.width, h = r.height, inv = new Float32Array(9);
    this.inverse(this.viewProj(w, h).m, this.z(4), inv, 0);
    const x = px * this.dpr / w * 2 - 1, y = 1 - py * this.dpr / h * 2, k = inv[2] * x + inv[5] * y + inv[8];
    return { x: this.camera.x + (inv[0] * x + inv[3] * y + inv[6]) / k / 200, y: this.camera.y + (inv[1] * x + inv[4] * y + inv[7]) / k / 200 };
  }

  /** Die position in um (and layer height) to CSS pixels. */
  project(x: number, y: number, layer: LayerName = 'm1') {
    const w = this.canvas.width, h = this.canvas.height, m = this.viewProj(w, h).m;
    const X = (x - this.camera.x) * 200, Y = (y - this.camera.y) * 200, Z = this.z(LAYERS.indexOf(layer));
    const k = m[3] * X + m[7] * Y + m[11] * Z + m[15];
    return { x: ((m[0] * X + m[4] * Y + m[8] * Z + m[12]) / k + 1) / 2 * w / this.dpr, y: (1 - (m[1] * X + m[5] * Y + m[9] * Z + m[13]) / k) / 2 * h / this.dpr };
  }

  resize(cssW = this.css.w, cssH = this.css.h, full = this.css.dpr) {
    this.css = { w: cssW, h: cssH, dpr: full };
    const dpr = this.dpr = full * this.quality;
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    if (w === this.canvas.width && h === this.canvas.height && this.near.length) return;
    this.canvas.width = w; this.canvas.height = h;
    for (const m of this.near) { this.gl.deleteTexture(m.tex); this.gl.deleteFramebuffer(m.fbo); }
    this.near = [0, 1, 2, 3].map(() => this.target(w, h, this.gl.RGBA8, true));
  }

  /** Draws one frame. Returns true if another is needed (work left or a fade running). */
  render(): boolean {
    const gl = this.gl, cam = this.camera, W = this.canvas.width, H = this.canvas.height;
    this.frame++;
    let more = this.info ? this.build(this.ready ? 4 : 10) : false;
    if (!this.ready) return more || this.masksLeft > 0 && this.queue.length > 0;
    const size = this.info!.size, { m, eye, unit } = this.viewProj(W, H);
    const cx = cam.x * 200, cy = cam.y * 200, pxPerUm = unit * 200;

    // polygons take over from the masks where a mask pixel would be larger than a screen pixel
    const maskPx = this.far[1].w / (size / 200);
    const from = Math.max(maskPx * 1.25, 2.4) * (1 + cam.tilt * .6);     // earlier than this the frame would hold over a million rectangles
    let near = Math.max(0, Math.min(1, (pxPerUm / from - 1) / .5));
    if (cam.gap || LAYERS.some((l) => this.drop[l])) near = 0;
    this.stats.rects = 0; this.stats.tiles = 0;
    if (near > 0) {
      const inv = new Float32Array(9); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const li of [0, N - 1]) {
        this.inverse(m, this.z(li), inv, 0);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const k = inv[2] * a + inv[5] * b + inv[8], x = (inv[0] * a + inv[3] * b + inv[6]) / k + cx, y = (inv[1] * a + inv[4] * b + inv[7]) / k + cy;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
      const c = (v: number) => Math.max(0, Math.min(GRID - 1, Math.floor(v / TILE)));
      const tiles: [GpuTile, number][] = [], cuts: [GpuTile, number][] = [];
      const wantCuts = pxPerUm > 5;
      for (let ty = c(y0); ty <= c(y1); ty++) for (let tx = c(x0); tx <= c(x1); tx++) {
        const id = ty * GRID + tx, s = this.solid.get(id);
        if (s) tiles.push([s, id]);
        if (wantCuts) {
          const k = this.cuts.get(id);
          if (k) { k.used = this.frame; cuts.push([k, id]); }
          else if (!this.asked.has(id)) { this.asked.add(id); this.send({ type: 'tile', tile: id, cuts: true }); }
        }
      }
      for (const t of this.near) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clear(gl.COLOR_BUFFER_BIT); }
      const on = (li: number, cut: boolean): [number, number] | null => CUTS.has(LAYERS[li]) === cut && this.show[LAYERS[li]] > 0 ? [li >> 2, li & 3] : null;
      const grow = () => 1 / unit;
      this.stats.rects += this.maskPass((li) => on(li, false), this.near, () => m, grow, (li) => this.z(li), tiles, true, cx, cy);
      if (cuts.length) this.stats.rects += this.maskPass((li) => on(li, true), this.near, () => m, grow, (li) => this.z(li), cuts, false, cx, cy);
      for (const t of this.near) { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); }
      this.stats.tiles = tiles.length;
      if (this.cuts.size > 24) for (const [id, t] of this.cuts) if (t.used < this.frame - 240) { gl.deleteBuffer(t.buf); gl.deleteVertexArray(t.vao); this.cuts.delete(id); }
    }
    this.stats.near = near;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    const apart = cam.gap !== 0 || LAYERS.some((l) => this.drop[l] !== 0);
    const mode: Mode = near >= 1 ? 'near' : near > 0 ? 'both' : apart ? 'apart' : 'far';
    if (!this.compose.has(mode)) this.compose.set(mode, this.program(FULL_VS, composeShader(mode)));
    const p = this.compose.get(mode)!; gl.useProgram(p); gl.bindVertexArray(this.empty);
    const L = (n: string) => this.loc(p, n);
    [...this.far, ...this.near].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(L(['uFarA', 'uFarB', 'uFarC', 'uNear0', 'uNear1', 'uNear2', 'uNear3'][i]), i); });
    gl.activeTexture(gl.TEXTURE0);
    const invs = new Float32Array(9 * N), col = new Float32Array(3 * N), al = new Float32Array(N);
    // straps and wires fill the frame differently at each zoom, so opacity follows the zoom
    const k = Math.max(0, Math.min(1, Math.log2(cam.scale / 1.2) / 3.2));
    LAYERS.forEach((l, i) => {
      this.inverse(m, this.z(i), invs, i * 9); col.set(lin(COLORS[l]), i * 3);
      const cut = CUTS.has(l) ? Math.max(0, Math.min(1, (pxPerUm - 5) / 5)) : 1;
      al[i] = this.show[l] * (l === 'nwell' ? .3 : ALPHA_FAR[l] + (ALPHA_NEAR[l] - ALPHA_FAR[l]) * k) * cut;
    });
    gl.uniformMatrix3fv(L('uInv'), false, invs); gl.uniform3fv(L('uColor'), col); gl.uniform1fv(L('uAlpha'), al);
    gl.uniform2f(L('uRes'), W, H); gl.uniform2f(L('uCentre'), cx, cy); gl.uniform1f(L('uSize'), size);
    gl.uniform1f(L('uNear'), near); gl.uniform1f(L('uPxUnits'), 1 / unit);
    // edge and shade widths grow with the zoom, as if every wire had a fixed thickness
    gl.uniform1f(L('uLift'), Math.max(1, Math.min(5, pxPerUm * .055))); gl.uniform1f(L('uCast'), Math.max(2, Math.min(26, pxPerUm * .3)));
    const local = Math.max(0, Math.min(1, Math.log2(cam.scale) / 3)); gl.uniform1f(L('uLocal'), local); gl.uniform1f(L('uGlow'), this.glow); gl.uniform1f(L('uSpot'), this.spot);
    gl.uniform1f(L('uPart'), Math.min(1, cam.gap / 120));
    gl.uniform1f(L('uQuiet'), 1 - .5 * Math.max(0, Math.min(1, Math.log2(cam.scale / .9) / 1.4)));
    gl.uniform3f(L('uLight'), this.light.x, this.light.y, this.light.z);
    gl.uniform3f(L('uEye'), ((cx + eye[0]) / size * 2 - 1) * (1 - local), ((cy + eye[1]) / size * 2 - 1) * (1 - local), 2.6);
    gl.uniform4f(L('uCore'), .205, .205, .795, .795);
    const f = this.focus; gl.uniform1f(L('uFocusOn'), f ? f.amount : 0);
    if (f) gl.uniform4f(L('uFocus'), f.box[0] * 200 / size, f.box[1] * 200 / size, f.box[2] * 200 / size, f.box[3] * 200 / size);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    more ||= this.queue.length > 0;
    return more;
  }

  /** Reads one far mask back, for the check against KLayout. */
  readMask(layer: LayerName) {
    const gl = this.gl, [t, c] = FAR[layer]!, m = this.far[t], px = new Uint8Array(m.w * m.h * 4), out = new Uint8Array(m.w * m.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo); gl.readPixels(0, 0, m.w, m.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (let i = 0; i < out.length; i++) out[i] = px[i * 4 + c];
    return { size: m.w, data: out };
  }

  dispose() { this.worker.terminate(); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
