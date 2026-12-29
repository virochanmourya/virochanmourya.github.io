import { BODY, DULL, DULL_DAY, POOL, SOFT, FULL_VS, RECT_FS, RECT_VS, SLAB_FS, SLAB_VS, SLANT_FS, SLANT_VS, composeShader, type Mode } from './shaders';
import { apply, camera, clamp, mix, onPlane, smooth, view, type Camera, type View } from '../camera';
import { Shadow } from '../shadow';
import { theme } from '../theme';
import { Ground } from '../ground';
import { HAZE, RIG, cast, chipColour, placed } from '../theme/scene';
import { CUTS, GRID, LAYERS, PARTS, TILE, type DieInfo, type FromWorker, type LayerName, type TileData, type ToWorker } from './format';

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

/** Thickness of the silicon, um, and of the metal stack that shows as a bright line along its edge. Illustrative: neither comes from the project. */
export const SILICON = 100, STACK = 9;

export type Box = [number, number, number, number];
type Mask = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
type GpuTile = { vao: WebGLVertexArrayObject; buf: WebGLBuffer; first: Uint32Array; part: Uint32Array; box: Uint16Array; used: number };

const N = LAYERS.length;
// where each layer lives in the far masks: texture 0..2, channel 0..3
const FAR: Partial<Record<LayerName, [number, number]>> = {
  nwell: [0, 0], comp: [0, 1], poly: [0, 2], pad: [0, 3], m1: [1, 0], m2: [1, 1], m3: [1, 2], m4: [1, 3], m5: [2, 0],
};
const lin = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Contacts and vias are most of the shapes. Below this zoom (device pixels per um) they are smaller than two pixels. */
const CUTS_FROM = 9;
/** What the lens takes away over the core, and where each layer starts across it over the pads: every metal with the vias that stand on it. */
const UNDER = new Set<LayerName>(['via2', 'm3', 'via3', 'm4', 'via4', 'm5', 'pad']);
const STEP: Partial<Record<LayerName, number>> = { m1: -.64, via1: -.64, m2: -.32, via2: -.32, m3: 0, via3: 0, m4: .32, via4: .32, m5: .64, pad: .64 };
const LOW = new Set<LayerName>(['nwell', 'comp', 'poly', 'contact', 'm1', 'via1']);

const EXPOSE: [LayerName, number][] = [['comp', 3.6], ['poly', 3.4], ['m1', 1.8], ['m2', 1.3], ['m3', 1.2], ['m4', 1], ['m5', 1]];

/** The four edges of the picture as lines on the plane at height `z`: a, b, c with a x + b y + c > 0 inside. */
const edges = (m: Float32Array, z: number, margin: number) => [[0, 1], [0, -1], [1, 1], [1, -1]].flatMap(([k, s]) => { const a = m[3] + s * m[k], b = m[7] + s * m[4 + k]; return [a, b, m[15] + s * m[12 + k] + (m[11] + s * m[8 + k]) * z + (Math.abs(a) + Math.abs(b)) * margin]; });
/** Does any of this upright rectangle reach inside all four? */
const inside = (e: number[], x0: number, y0: number, x1: number, y1: number) => { for (let i = 0; i < 12; i += 3) if (e[i] * (e[i] > 0 ? x1 : x0) + e[i + 1] * (e[i + 1] > 0 ? y1 : y0) + e[i + 2] < 0) return false; return true; };

export class DieViewer {
  readonly gl: WebGL2RenderingContext;
  camera: Camera = camera({});
  /** 0..1 per layer: switches and the assemble control write here. */
  show = Object.fromEntries(LAYERS.map((l) => [l, l === 'nwell' ? 0 : 1])) as Record<LayerName, number>;
  /** extra height per layer in um, for the assemble move */
  drop = Object.fromEntries(LAYERS.map((l) => [l, 0])) as Record<LayerName, number>;
  light = { x: -.7, y: .9, z: 1.15 };
  glow = 1.35;
  /** 0: even light. Higher: a tight pool of light, dark around it. */
  spot = 0;
  /** 1: normal, 0: dark. The clock tree and the cell stack stand out against a dimmed die. */
  dim = 1;
  /** 1: the pad ring stays in the background, 0: it is drawn like the core. */
  quiet = 1;
  /** Keep one region bright. `hole` cuts a second box out of it, for the pad ring. Die coordinates in um. */
  focus: { box: Box; hole?: Box; amount: number } | null = null;
  /** The loupe: centre, radius now and at most in CSS pixels, how visible it is, and `deep`: 0 the core with its upper metals taken away, 1 the pads as a cutaway in steps. */
  lens: { x: number; y: number; r: number; size: number; on: number; deep: number } | null = null;
  private worth: { n: number; at: Uint8Array } | null = null;
  /** How much of the chip is still there while the cells take over, 0 to 1. In the dark theme it only gets darker, which is part of `dim`. On a pale ground it gets see-through instead. */
  there = 1;
  /** How far the pale page has come in around the pool of light, 0 to 1. Only the light theme looks at it: 1 where someone has flown to. */
  haze = 0;
  /** Light theme, flown in, 0 to 1: the cursor has the light, and clears a little more of the haze around it. */
  clear = 0;
  /** Drawn over the die with the same matrix (the clock tree). */
  over: ((v: View, w: number, h: number, dpr: number) => void) | null = null;
  info: DieInfo | null = null;
  ready = false;
  stats = { tiles: 0, rects: 0, near: 0, masksMs: 0, packedBytes: 0 };
  onready: () => void = () => {};
  /** How much each layer is picked out, 0 to 1. */
  readonly lit = new Float32Array(N);
  onneeds: () => void = () => {};
  onerror: (m: string) => void = () => {};

  private shadow: Shadow | null = null; private back: Ground | null = null;
  private worker: Worker;
  private slab: WebGLProgram; private slabDay: WebGLProgram | null = null; private slabPool: WebGLProgram | null = null; private rect: WebGLProgram; private slant: WebGLProgram; private compose = new Map<string, WebGLProgram>();
  private u = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private far: Mask[] = [];
  private near: Mask[] = [];
  private glass: Mask[] = [];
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
  /** 1: with the soft shade under every wire. 0: without, which saves a blurred copy of every layer on every frame. */
  rich = 1;
  /** The cell stack stands on it: while the die fades out, its lowest layers go first. */
  under = false;

  constructor(readonly canvas: HTMLCanvasElement, url: string, readonly maskSize = 4096) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.rect = this.program(RECT_VS, RECT_FS);
    this.slant = this.program(SLANT_VS, SLANT_FS); this.slab = this.program(SLAB_VS, SLAB_FS(false));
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
    if (!this.ready) return Promise.resolve({ name: null, box: null });      // the worker has nothing to look in yet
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
    return { vao, buf, first: t.first, part: t.part, box: t.box, used: this.frame };
  }

  /** Draw one layer of one tile. The instance offset is set through the pointer, since WebGL2 has no base instance. */
  private drawRects(t: GpuTile, layer: number, see: number[] | null, ox: number, oy: number) {
    const gl = this.gl; let sum = 0; if (t.first[layer] === t.first[layer + 1]) return 0;
    gl.bindVertexArray(t.vao); gl.bindBuffer(gl.ARRAY_BUFFER, t.buf);
    const run = (a: number, n: number) => { if (!n) return; gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 8, a * 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); sum += n; };
    if (!see) { run(t.first[layer], t.first[layer + 1] - t.first[layer]); return sum; }
    // only the squares of the tile that reach into the picture, neighbours together
    let from = -1; for (let k = layer * PARTS, z = k + PARTS; k <= z; k++) { const b = k * 4, in_ = k < z && t.part[k] < t.part[k + 1] && inside(see, t.box[b] + ox, t.box[b + 1] + oy, t.box[b + 2] + ox, t.box[b + 3] + oy); if (in_ && from < 0) from = t.part[k]; else if (!in_ && from >= 0) { run(from, t.part[k] - from); from = -1; } }
    return sum;
  }

  private drawSlants(layer: number) {
    const gl = this.gl, [a, n] = this.slantGroups[layer] ?? [0, 0];
    if (!n) return;
    gl.bindVertexArray(this.slantVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.slantBuf);
    for (const i of [0, 1]) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, a * 32 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }

  private maskPass(channelsOf: (li: number) => [number, number] | null, targets: Mask[], vp: (m: Mask) => Float32Array, grow: (m: Mask) => number,
                   z: (li: number) => number, tiles: [GpuTile, number][], slants: boolean, cx: number, cy: number, margin = -1) {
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
        gl.uniform1f(this.loc(prog, 'uZ'), z(li)); const see = margin < 0 ? null : edges(vp(m), z(li), margin);
        if (prog === this.slant) { gl.uniform2f(this.loc(prog, 'uOrigin'), -cx, -cy); this.drawSlants(li); }
        else for (const [t, id] of tiles) {
          const ox = (id % GRID) * TILE, oy = Math.floor(id / GRID) * TILE; gl.uniform2f(this.loc(prog, 'uOrigin'), ox - cx, oy - cy);
          n += this.drawRects(t, li, see, ox - cx, oy - cy);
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

  private z(li: number, c = this.camera) { return ((HEIGHT[li] - 2.6) * c.gap + this.drop[LAYERS[li]] - c.z) * 200; }

  /** Is the drawn side turned to the viewer, and not too flat to point at? */
  get facing() { return Math.cos(this.camera.tilt) > .1; }

  /** Work only where the layers are: the box around the corners of the lowest and the highest one. Seen flat, that is a thin strip of the screen. */
  private clip(cam: Camera, v: View, W: number, H: number) {
    const gl = this.gl, m = v.m, S = this.info!.size, z = LAYERS.map((_, i) => this.z(i, cam)); let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
    for (const Z of [Math.min(...z), Math.max(...z)]) for (const X of [-cam.x * 200, S - cam.x * 200]) for (const Y of [-cam.y * 200, S - cam.y * 200]) {
      const k = m[3] * X + m[7] * Y + m[11] * Z + m[15]; if (k <= 0) return;                       // a corner is behind the eye: draw everything
      const a = (m[0] * X + m[4] * Y + m[8] * Z + m[12]) / k, b = (m[1] * X + m[5] * Y + m[9] * Z + m[13]) / k; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
    }
    const px = (q: number, n: number) => clamp((q + 1) / 2 * n, 0, n), l = Math.floor(px(x0, W)) - 3, b = Math.floor(px(y0, H)) - 3; gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.max(0, l), Math.max(0, b), Math.max(0, Math.ceil(px(x1, W)) + 3 - Math.max(0, l)), Math.max(0, Math.ceil(px(y1, H)) + 3 - Math.max(0, b)));
  }

  /** The silicon body: its walls, its back, and its top where the layers have lifted off. Only faces that look at the eye, so none overlap. */
  private body(cam: Camera, v: View, lifted: number, over: boolean) {
    const gl = this.gl, day = theme.day > 0, p = day ? this.haze > 0 ? this.slabPool ??= this.program(SLAB_VS, SLAB_FS(true, true)) : this.slabDay ??= this.program(SLAB_VS, SLAB_FS(true)) : this.slab, L = (n: string) => this.loc(p, n), S = this.info!.size, x = -cam.x * 200, y = -cam.y * 200, top = (-2.6 * cam.gap - cam.z) * 200, h = SILICON * 200, f = this.focus?.amount ?? 0;
    const ca = Math.cos(cam.turn), sa = Math.sin(cam.turn), ct = Math.cos(cam.tilt), st = Math.sin(cam.tilt), local = clamp(Math.log2(cam.scale * cam.tone) / 3);
    gl.viewport(0, 0, ...this.now); gl.useProgram(p); gl.bindVertexArray(this.empty); gl.uniformMatrix4fv(L('uVP'), false, v.m); gl.uniform3f(L('uEye'), ...v.eye); gl.uniform1f(L('uSize'), S); gl.uniform1f(L('uGrow'), 2 / v.unit); gl.uniform1f(L('uStack'), STACK);
    gl.uniform3f(L('uRight'), ca, -sa, 0); gl.uniform3f(L('uUp'), ct * sa, ct * ca, st); gl.uniform3f(L('uTo'), -st * sa, -st * ca, ct); if (day) { gl.uniform3f(L('uKeyAt'), ...placed(RIG.key, cam.turn, cam.tilt)); gl.uniform3f(L('uFillAt'), ...placed(RIG.fill, cam.turn, cam.tilt)); if (this.haze > 0) gl.uniform1f(L('uHaze'), this.haze); }
    const faces: [at: number[], u: number[], v: number[], w: number, h: number, n: [number, number, number], lit: number][] = [
      [[x, y, top - h], [1, 0, 0], [0, 0, 1], S, h, [0, -1, 0], 1], [[x + S, y, top - h], [0, 1, 0], [0, 0, 1], S, h, [1, 0, 0], 1], [[x, y + S, top - h], [1, 0, 0], [0, 0, 1], S, h, [0, 1, 0], 1], [[x, y, top - h], [0, 1, 0], [0, 0, 1], S, h, [-1, 0, 0], 1],
      [[x, y, top - h], [1, 0, 0], [0, 1, 0], S, S, [0, 0, -1], 1], [[x, y, top], [1, 0, 0], [0, 1, 0], S, S, [0, 0, 1], lifted * .8],
    ];
    gl.enable(gl.BLEND);
    // on black the shares of two faces along an edge simply add up. Over other layers the place is cleared first.
    for (const clear of over ? [true, false] : [false]) {
      if (clear) gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE);
      for (const [at, u, w, a, b, n, lit] of faces) {
        if (n[0] * (v.eye[0] - at[0]) + n[1] * (v.eye[1] - at[1]) + n[2] * (v.eye[2] - at[2]) <= 0 || !lit) continue;
        gl.uniform3f(L('uP'), at[0], at[1], at[2]); gl.uniform3f(L('uU'), u[0], u[1], u[2]); gl.uniform3f(L('uV'), w[0], w[1], w[2]); gl.uniform2f(L('uLen'), a, b); gl.uniform3f(L('uN'), ...n);
        gl.uniform1f(L('uSolid'), this.solidity); gl.uniform1f(L('uLit'), lit * (n[2] < 0 ? 1.4 : 1) * this.bright * (1 - .7 * f) * (1 - .3 * local)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.disable(gl.BLEND);
  }

  /** CSS pixel to die position in um, on the metal 1 plane. */
  unproject(px: number, py: number) {
    const { w, h, dpr } = this.css, c = this.camera, [x, y] = apply(onPlane(view(c, w * dpr, h * dpr, dpr, 200).m, this.z(4)), px / w * 2 - 1, 1 - py / h * 2);
    return { x: c.x + x / 200, y: c.y + y / 200 };
  }

  /** Die position in um (and layer height) to CSS pixels. */
  project(x: number, y: number, layer: LayerName = 'm1') {
    const { w, h, dpr } = this.css, c = this.camera, m = view(c, w * dpr, h * dpr, dpr, 200).m, X = (x - c.x) * 200, Y = (y - c.y) * 200, Z = this.z(LAYERS.indexOf(layer));
    const k = m[3] * X + m[7] * Y + m[11] * Z + m[15];
    return { x: ((m[0] * X + m[4] * Y + m[8] * Z + m[12]) / k + 1) / 2 * w, y: (1 - (m[1] * X + m[5] * Y + m[9] * Z + m[13]) / k) / 2 * h };
  }

  resize(cssW = this.css.w, cssH = this.css.h, full = this.css.dpr) {
    this.css = { w: cssW, h: cssH, dpr: full };
    const dpr = this.dpr = full;
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    if (w === this.canvas.width && h === this.canvas.height && this.near.length) return;
    this.canvas.width = w; this.canvas.height = h;
    this.near = this.remake(this.near, w, h);
    for (const o of this.low) { this.gl.deleteFramebuffer(o.fbo); this.gl.deleteTexture(o.tex); this.gl.deleteRenderbuffer(o.depth); for (const m of o.near) { this.gl.deleteTexture(m.tex); this.gl.deleteFramebuffer(m.fbo); } } this.low = [];
  }

  private remake(old: Mask[], w: number, h: number) {
    for (const m of old) { this.gl.deleteTexture(m.tex); this.gl.deleteFramebuffer(m.fbo); }
    return [0, 1, 2, 3].map(() => this.target(w, h, this.gl.RGBA8, true));
  }

  /** Draws the polygons in view into one mask per layer. */
  private polygons(cam: Camera, v: View, targets: Mask[], shown: (l: LayerName) => number) {
    const gl = this.gl, cx = cam.x * 200, cy = cam.y * 200, pxPerUm = v.unit * 200, inv = new Float32Array(9);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const li of [0, N - 1]) {
      onPlane(v.m, this.z(li, cam), inv);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const [x, y] = apply(inv, a, b); x0 = Math.min(x0, x + cx); x1 = Math.max(x1, x + cx); y0 = Math.min(y0, y + cy); y1 = Math.max(y1, y + cy);
      }
    }
    const c = (q: number) => clamp(Math.floor(q / TILE), 0, GRID - 1), tiles: [GpuTile, number][] = [], cuts: [GpuTile, number][] = [], wantCuts = pxPerUm / this.k > CUTS_FROM;
    for (let ty = c(y0); ty <= c(y1); ty++) for (let tx = c(x0); tx <= c(x1); tx++) {
      const id = ty * GRID + tx, s = this.solid.get(id);
      if (s) tiles.push([s, id]);
      if (wantCuts) {
        const k = this.cuts.get(id);
        if (k) { k.used = this.frame; cuts.push([k, id]); }
        else if (!this.asked.has(id)) { this.asked.add(id); this.send({ type: 'tile', tile: id, cuts: true }); }
      }
    }
    for (const t of targets) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    const on = (li: number, cut: boolean): [number, number] | null => CUTS.has(LAYERS[li]) === cut && shown(LAYERS[li]) > 0 ? [li >> 2, li & 3] : null, grow = () => 1 / v.unit, margin = 4 / v.unit + 200;
    this.stats.rects += this.maskPass((li) => on(li, false), targets, () => v.m, grow, (li) => this.z(li, cam), tiles, true, cx, cy, margin);
    if (cuts.length) this.stats.rects += this.maskPass((li) => on(li, true), targets, () => v.m, grow, (li) => this.z(li, cam), cuts, false, cx, cy, margin);
    if (this.rich > 0 || targets === this.glass) for (const t of targets) { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); }
    this.stats.tiles += tiles.length;
    if (this.cuts.size > 24) for (const [id, t] of this.cuts) if (t.used < this.frame - 240) { gl.deleteBuffer(t.buf); gl.deleteVertexArray(t.vao); this.cuts.delete(id); }
  }

  /** Builds the programs of the views to come, one at a time while nothing happens, so the first flight does not wait for them. */
  async warm(idle: () => Promise<void>, pool = false) {
    for (const m of (pool ? ['far', 'both', 'near', 'apart'] : ['near', 'both', 'apart', 'below']) as Mode[]) { await idle(); if (this.gl.isContextLost() || pool && !theme.light) return; this.composed(m, pool); }
  }
  private composed(mode: Mode, pool: boolean) {
    const day = theme.day > 0, crisp = day && theme.crisp, name = mode + (crisp ? '-crisp' : day ? '-day' : '') + (pool ? '-pool' : ''); let p = this.compose.get(name);
    if (!p) this.compose.set(name, p = this.program(FULL_VS, composeShader(mode, day, crisp, pool))); return p;
  }

  /** Stacks the layers and lights them. `at`: lower left corner and size on the canvas, device pixels. `round`: radius of the lens, or 0. */
  private stack(cam: Camera, v: View, mode: Mode, near: number, nearMasks: Mask[], shown: (l: LayerName) => number, at: [number, number, number, number], round: number) {
    const gl = this.gl, size = this.info!.size, cx = cam.x * 200, cy = cam.y * 200, pxPerUm = v.unit * 200, tone = cam.scale * cam.tone;
    gl.viewport(...at);
    const day = theme.day > 0, pool = day && !round && this.haze > 0, p = this.composed(mode, pool); gl.useProgram(p); gl.bindVertexArray(this.empty);
    const L = (n: string) => this.loc(p, n);
    [...this.far, ...nearMasks].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(L(['uFarA', 'uFarB', 'uFarC', 'uNear0', 'uNear1', 'uNear2', 'uNear3'][i]), i); });
    gl.activeTexture(gl.TEXTURE0);
    const invs = new Float32Array(9 * N), col = new Float32Array(3 * N), al = new Float32Array(N);
    // straps and wires fill the frame differently at each zoom, so opacity follows the zoom
    const k = clamp(Math.log2(tone / 1.2) / 3.2), pick = round ? 0 : Math.max(...this.lit), first = this.lit.findIndex((q) => q > .001);
    LAYERS.forEach((l, i) => {
      onPlane(v.m, this.z(i, cam), invs, i * 9); const q = round ? 0 : this.lit[i], g = 1 + .55 * q - .3 * pick * (1 - q); col.set(lin((day ? chipColour : COLORS)[l]).map((x) => x * g), i * 3);
      const cut = CUTS.has(l) ? clamp((pxPerUm / this.k - CUTS_FROM) / 6) : 1;
      al[i] = shown(l) * (l === 'nwell' ? .3 : ALPHA_FAR[l] + (ALPHA_NEAR[l] - ALPHA_FAR[l]) * k) * cut;
      if (pick) al[i] = q > .001 ? mix(al[i], Math.max(al[i], .85), q) : i > first ? al[i] * (1 - .5 * pick) : al[i];
    });
    gl.uniformMatrix3fv(L('uInv'), false, invs); gl.uniform3fv(L('uColor'), col); gl.uniform3fv(L('uDull'), LAYERS.flatMap((_, i) => day ? DULL_DAY(col.subarray(i * 3, i * 3 + 3)) : DULL(col.subarray(i * 3, i * 3 + 3)))); gl.uniform1fv(L('uAlpha'), al);
    gl.uniform2f(L('uAt'), at[0], at[1]); gl.uniform1f(L('uRound'), round); gl.uniform1f(L('uFade'), this.lens?.on ?? 1); if (mode === 'lens') gl.uniform1fv(L('uStep'), this.steps);
    gl.uniform2f(L('uRes'), at[2], at[3]); gl.uniform2f(L('uCentre'), cx, cy); gl.uniform1f(L('uSize'), size);
    // the light is placed in the picture the perspective belongs to, so a cropped view is lit like the whole one
    const H = cam.vh * this.dpr / 2; gl.uniform4f(L('uFrame'), at[2] / 2 / H, at[3] / 2 / H, -cam.ox * this.dpr / H, cam.oy * this.dpr / H);
    gl.uniform1f(L('uNear'), near); gl.uniform1f(L('uRich'), round ? 1 : this.rich); gl.uniform1f(L('uPxUnits'), 1 / v.unit);
    // edge and shade widths grow with the zoom, as if every wire had a fixed thickness
    gl.uniform1f(L('uLift'), clamp(pxPerUm / this.k * .055, 1, 5) * this.k); gl.uniform1f(L('uCast'), clamp(pxPerUm / this.k * .3, 2, 26) * this.k);
    const local = clamp(Math.log2(tone) / 3), glow = this.glow * (round ? 1 : this.bright * mix(this.exposure(), 1, local)); gl.uniform1f(L('uLocal'), local); gl.uniform1f(L('uGlow'), glow); gl.uniform1f(L('uSolid'), round ? 1 : this.solidity); gl.uniform1f(L('uSpot'), round ? 0 : day ? this.spot * .4 : this.spot); if (pool) { gl.uniform1f(L('uPool'), this.spot); gl.uniform1f(L('uHaze'), this.haze); gl.uniform1f(L('uClear'), this.clear * HAZE.clear); const [top, most] = POOL(this.light.z, glow, local, Math.min(1, cam.gap / 120)); gl.uniform1f(L('uTop'), top); gl.uniform1f(L('uMost'), most); } if (day) { gl.uniform4f(L('uKey'), Math.cos(cam.turn), Math.sin(cam.turn), 0, 0); gl.uniform2f(L('uSide'), -1.05, 1.5); } gl.uniform1f(L('uBed'), round ? 0 : (1 - local) * this.quiet);
    { const part = Math.min(1, cam.gap / 120); gl.uniform1f(L('uPart'), part); gl.uniform1fv(L('uBody'), BODY(local, part)); gl.uniform4f(L('uSoft'), ...SOFT(local, part)); }
    gl.uniform1f(L('uQuiet'), round ? 0 : Math.min(this.quiet, 1 - .5 * clamp(Math.log2(tone / .9) / 1.4)));
    gl.uniform3f(L('uLight'), this.light.x, this.light.y, this.light.z);
    gl.uniform3f(L('uEye'), ((cx + v.eye[0]) / size * 2 - 1) * (1 - local), ((cy + v.eye[1]) / size * 2 - 1) * (1 - local), 2.6);
    gl.uniform4f(L('uCore'), .205, .205, .795, .795);
    const f = round ? null : this.focus, hole = f?.hole ?? [0, 0, 0, 0]; gl.uniform1f(L('uFocusOn'), f ? f.amount : 0);
    if (f) { gl.uniform4f(L('uFocus'), ...f.box.map((q) => q * 200 / size) as [number, number, number, number]); gl.uniform4f(L('uHole'), ...hole.map((q) => q * 200 / size) as [number, number, number, number]); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private ground(W: number, H: number) { if (theme.day > 0) (this.back ??= new Ground(this.gl)).draw(.5 + this.camera.ox / this.css.w, .5 - this.camera.oy / this.css.h, W, H, 1 - this.haze); }
  /** What dimming does: in the dark theme it takes light away, on a pale ground it lets the ground through. */
  private get bright() { return theme.day > 0 ? mix(this.dim, Math.min(1, this.dim / Math.max(this.there, .002)), theme.day) : this.dim; }
  private get solidity() { return theme.day > 0 ? mix(1, this.there, theme.day) : 1; }
  /** The lower layers cover little of the chip, so from far away they look dark by themselves. Expose for the highest layer that is on. */
  private exposure() { let g = 1; for (const [l, k] of EXPOSE) g = mix(g, k, this.show[l]); return g; }

  /** The loupe: the same spot magnified, seen from the same side, with the upper metals taken away. */
  private loupe() {
    const l = this.lens!, gl = this.gl, r = l.r; if (r < 4 || l.on <= 0) return;
    const full = Math.ceil(l.size * 2 * this.css.dpr / 32) * 32, dpr = this.dpr, p = this.unproject(l.x, l.y);
    if (this.glass[0]?.w !== full) this.glass = this.remake(this.glass, full, full);
    const c: Camera = { ...this.camera, x: p.x, y: p.y, scale: this.camera.scale * 6 * Math.max(1, 19 / (this.camera.scale * 6)) ** l.deep, ox: 0, oy: 0, vh: l.size * 2, tone: 1 };
    const v = view(c, full, full, this.css.dpr, 200), starts = LAYERS.map((n) => mix(UNDER.has(n) ? 1.3 : -1.3, STEP[n] ?? -1.3, l.deep)), shown = (n: LayerName) => (starts[LAYERS.indexOf(n)] < 1.1 ? 1 : 0);
    this.polygons(c, v, this.glass, shown);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // drawn at the resolution of the canvas, which may be reduced while things move
    const side = full * dpr / this.css.dpr;
    this.steps = starts; this.stack(c, v, 'lens', 1, this.glass, shown, [l.x * dpr - side / 2, (this.css.h - l.y) * dpr - side / 2, side, side], r * dpr);
    gl.disable(gl.BLEND);
  }

  private steps: number[] = [];

  /** Whether there is anything to see under a point: how much metal and silicon lies there, from a tiny copy of the whole die (128 x 128). */
  busyAt(x: number, y: number) {
    if (!this.worth) {
      if (!this.ready) return true; const gl = this.gl, n = 128, fbo = gl.createFramebuffer(), at = new Uint8Array(n * n), px = new Uint8Array(n * n * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      for (const t of [0, 1]) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.far[t].tex, Math.log2(this.far[t].w / n)); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) continue; gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, px); for (let i = 0; i < at.length; i++) at[i] = Math.max(at[i], ...(t ? [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]] : [px[i * 4 + 1], px[i * 4 + 2]])); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fbo); this.worth = { n, at };
    }
    const { n, at } = this.worth, um = this.info!.size / 200, i = Math.floor(x / um * n), j = Math.floor(y / um * n); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) if (i + a >= 0 && j + b >= 0 && i + a < n && j + b < n && at[(j + b) * n + i + a] > 70) return true; return false;
  }

  /** Draws one frame. Returns true if another is needed (work left or a fade running). */
  /** Called when the chip is about to be drawn: may mark in the depth buffer what will be hidden by something in front of it. True if it did. */
  veil: ((more: boolean, to: WebGLFramebuffer | null, w: number, h: number) => boolean) | null = null;
  /** Below 1: fewer pixels for the chip, on their own surface, then spread over the picture. Only for a chip that moves faster than a screen can show it sharp. */
  less = 1; private k = 1; private now: [number, number] = [1, 1]; private low: { w: number; h: number; fbo: WebGLFramebuffer; tex: WebGLTexture; depth: WebGLRenderbuffer; near: Mask[] }[] = [];
  private lower(w: number, h: number) {
    const gl = this.gl, o = this.low.find((q) => q.w === w && q.h === h); if (o) return o;
    const fbo = gl.createFramebuffer()!, tex = gl.createTexture()!, depth = gl.createRenderbuffer()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const made = { w, h, fbo, tex, depth, near: this.remake([], w, h) }; this.low.push(made); return made;
  }
  render(): boolean {
    const gl = this.gl, cam = this.camera, k = this.less < 1 && !(this.lens && this.lens.on > 0) ? this.less : 1, W = Math.round(this.canvas.width * k), H = Math.round(this.canvas.height * k); this.now = [W, H]; this.k = k;
    this.frame++;
    let more = this.info ? this.build(this.ready ? 4 : 10) : false;
    if (!this.ready) return more || this.masksLeft > 0 && this.queue.length > 0;
    this.stats.rects = 0; this.stats.tiles = 0; this.stats.near = 0;
    const solid = this.solidity; if (this.dim <= .002) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); this.ground(this.canvas.width, this.canvas.height); return more; }
    const low = k < 1 ? this.lower(W, H) : null, to = low?.fbo ?? null, masks = low?.near ?? this.near; this.dpr = this.css.dpr * k;
    const size = this.info!.size, v = view(cam, W, H, this.dpr, 200), pxPerUm = v.unit * 200, deep = smooth((this.dim - .2) / .4), shown = (l: LayerName) => this.show[l] * (this.under && LOW.has(l) ? deep : 1);
    // polygons take over from the masks where a mask pixel would be larger than a screen pixel
    const maskPx = this.far[1].w / (size / 200), apart = cam.gap !== 0 || LAYERS.some((l) => this.drop[l] !== 0);
    const from = Math.max(maskPx * 1.25, 2.4) * (1 + cam.tilt * .6);     // earlier than this the frame would hold over a million rectangles
    const flat = Math.cos(cam.tilt), below = flat < 0;
    // seen almost edge on, the picture reaches to the horizon and holds the whole chip: the masks do that better
    const near = apart || below ? 0 : clamp((pxPerUm / from - 1) / .35) * smooth((flat - .24) / .12);
    if (near > 0) this.polygons(cam, v, masks, shown);
    this.stats.near = near;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this.ground(W, H);
    const veiled = this.veil?.(more || this.queue.length > 0, to, W, H) ?? false; gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, W, H);
    // farthest first: usually the silicon and then the layers. From underneath the silicon is in front, and hides layers that lie on it.
    const last = below && v.eye[2] < (-2.6 * cam.gap - cam.z) * 200, lifted = smooth(Math.max(cam.gap / 40, ...LAYERS.map((l) => this.drop[l] / 60)));
    if (theme.day > 0 && near < 1) { const S = size / 2, h = 200 * SILICON; (this.shadow ??= new Shadow(gl)).draw(v.m, [S, S], [S - cam.x * 200, S - cam.y * 200, (-2.6 * cam.gap - cam.z) * 200 - h], size * .34, cast(cam.turn, cam.tilt).map((q) => q * size * .085) as [number, number], smooth((flat - .02) / .3) * solid * (1 - this.haze)); }
    if (!last) this.body(cam, v, lifted, theme.day > 0);
    if (!below || apart) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.clip(cam, v, W, H);
      this.stack(cam, v, near >= 1 ? 'near' : near > 0 ? 'both' : apart ? (below ? 'below' : 'apart') : 'far', near, masks, shown, [0, 0, W, H], 0); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    }
    if (last) this.body(cam, v, lifted, apart || theme.day > 0);
    if (veiled) { gl.disable(gl.DEPTH_TEST); gl.depthMask(true); }
    this.dpr = this.css.dpr;
    if (low) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, low.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null); gl.blitFramebuffer(0, 0, W, H, 0, 0, this.canvas.width, this.canvas.height, gl.COLOR_BUFFER_BIT, gl.LINEAR); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    if (!below) { const w = this.canvas.width, h = this.canvas.height; this.over?.(low ? view(cam, w, h, this.dpr, 200) : v, w, h, this.dpr); }
    if (this.lens && this.lens.on > 0 && !apart && flat > .3) this.loupe();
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

  /** The system took the graphics memory away: this viewer is done. Its settings go to the next one. */
  retire(next: DieViewer) { this.worker.terminate(); this.onneeds = this.onready = () => {}; Object.assign(next.show, this.show); Object.assign(next.light, this.light); Object.assign(next, { glow: this.glow, spot: this.spot, dim: this.dim, quiet: this.quiet, haze: this.haze, clear: this.clear, lens: this.lens, over: this.over }); }
}
