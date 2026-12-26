// Draws the packed board (public/board, made by tools/pcb/pack.mjs). Knows nothing about the page.
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Pace } from '../pace';
import { Shadow } from '../shadow';
import { theme } from '../theme';
import { RIG, boardFill, boardFit, boardKey, boardMute, boardPale, boardTone } from '../theme/scene';
import { DEPTH, EDGE, EDGE_VS, FS, SHAPE, VS, WIDE } from './shaders';

type M4 = Float32Array; type V3 = [number, number, number];
interface Head { lo: V3; span: number; max: number; room: number; mean: number; planar: Record<'top' | 'bottom', number[]>; palette: number[][]; draws: { name: string; n: number; i: number; v: [number, number]; x: [number, number] }[]; camera: number[][]; lights: { p: V3; u: V3; v: V3; d: V3; l: V3; size: number[]; disk: number; spread: number }[]; boxes: Record<string, [V3, V3]> }
const mul = (a: M4, b: M4) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
/** Strong greens and reds of the parts lose a little of their colour in the light theme. In linear light, as the palette is. */
const calm = ([r, g, b]: number[]): number[] => { const k = boardMute()[1] * (g > 1.6 * Math.max(r, b) || r > 2.5 * Math.max(g, b) ? 1 : 0), l = .25 * r + .6 * g + .15 * b; return k ? [r, g, b].map((q) => q + (l - q) * k) : [r, g, b]; };
/** Where in a mesh the triangles of each main part are: they lie together, in a few places. First triangle corner and how many, per part. */
function places(V: Uint8Array, I: Uint8Array, h: Head) {
  const P = new Uint16Array(V.buffer), ix = new Uint32Array(I.buffer), at = new Uint8Array(V.length / 24), list = Object.values(h.boxes).map(([l, u]) => [l, u].map((q, s) => q.map((v, j) => (v + (s - .5) - h.lo[j]) / h.span * 65535))), out = list.map(() => [] as [number, number][]);
  for (let i = 0, p = 0; i < at.length; i++, p += 12) for (let k = 0; k < list.length; k++) { const [l, u] = list[k]; if (P[p] >= l[0] && P[p] <= u[0] && P[p + 2] >= l[2] && P[p + 2] <= u[2] && P[p + 1] >= l[1] && P[p + 1] <= u[1]) at[i] |= 1 << k; }
  for (let i = 0; i < ix.length; i += 3) { const m = at[ix[i]] | at[ix[i + 1]] | at[ix[i + 2]]; if (m) for (let k = 0; k < out.length; k++) if (m >> k & 1) { const r = out[k], e = r[r.length - 1]; if (e && i - e[0] - e[1] < 1200) e[1] = i + 3 - e[0]; else r.push([i, 3]); } }
  return out;
}
const PIVOT: V3 = [65, 6, 50], FOV = 2 * Math.atan(18 / 90), EDGES = .035;                               // mm. The render's lens: 90 mm on a 36 mm sensor, across

export class BoardView {
  readonly steady = new Pace(() => this.gl); private gl: WebGL2RenderingContext; private kinds = new Map<string, WebGLProgram>(); private meshes: { name: string; vao: WebGLVertexArrayObject; n: number; big: number; own: [number, number][][] }[] = []; private pics: Record<string, WebGLTexture> = {};
  private shadow: Shadow | null = null; turn = 0; tilt = 0; away = 0; shift = [0, 0];
  /** The picture reaches beyond its box, by these parts of the box's height: now, and at most. `floor`: how low the board may come, as long as there is room above. `aspect`: the box's width by its height. `open`: 0 as in the render, 1 turned: only then is the room outside the box used. */
  up = 0; down = 0; most = 0; floor = 1; open = 0; aspect = 1;
  /** How far the board is lifted, where its highest corner is from the box's top, and how far above the box the picture ends, in the same measure. */
  /** `glow`: how much light the picked part has. `hush`: how far the others have gone down for it in the dark theme. It stays while the light goes from part to part, so the board does not flash in between. */
  raised = 0; top = 0; line = 0; pick: [V3, V3] | null = null; glow = 0; hush = 0; private m: M4 = new Float32Array(16); private eye: V3 = [0, 0, 0]; private key: V3 = [0, 1, 0];
  private constructor(readonly canvas: HTMLCanvasElement, readonly head: Head, gl: WebGL2RenderingContext) { this.gl = gl; }

  static async load(canvas: HTMLCanvasElement, base: string, stop: AbortSignal, wait = () => false) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, failIfMajorPerformanceCaveat: true }); if (!gl) throw new Error('no WebGL');
    const pic = async (n: string) => createImageBitmap(await (await fetch(`${base}board/${n}.webp`, { signal: stop })).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const [file, names] = [fetch(`${base}board/board.bin`, { signal: stop }).then((r) => { if (!r.ok) throw new Error('board.bin'); return r.arrayBuffer(); }), ['top', 'groove', 'light', 'marks', 'under', 'room', 'tone', 'seen'] as const], pics = Promise.all(names.map(pic)), [b, P] = await Promise.all([file, pics, MeshoptDecoder.ready]);
    const n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as Head, v = new BoardView(canvas, head, gl), at = 4 + n, pause = async () => { do await new Promise<void>((r) => setTimeout(r, 24)); while (wait()); if (stop.aborted) { gl.getExtension('WEBGL_lose_context')?.loseContext(); throw new Error('stopped'); } };
    for (const [i, k] of names.entries()) { v.pics[k] = v.texture(P[i], k !== 'light' && k !== 'room' && k !== 'tone' && k !== 'seen', k === 'room'); P[i].close(); await pause(); }
    for (const d of head.draws) {
      const V = new Uint8Array(d.n * 24), I = new Uint8Array(d.i * 4); MeshoptDecoder.decodeVertexBuffer(V, d.n, 24, new Uint8Array(b, at + d.v[0], d.v[1])); MeshoptDecoder.decodeIndexBuffer(I, d.i, 4, new Uint8Array(b, at + d.x[0], d.x[1])); if (stop.aborted) throw new Error('stopped'); const own = d.name === 'flat' || d.name === 'glass' ? places(V, I, head) : [];
      const vao = gl.createVertexArray()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, V, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.n < 65536 ? new Uint16Array(new Uint32Array(I.buffer)) : I, gl.STATIC_DRAW);
      for (const [l, size, type, off] of [[0, 4, gl.UNSIGNED_SHORT, 0], [1, 4, gl.BYTE, 8], [2, 4, gl.UNSIGNED_BYTE, 12], [3, 2, gl.UNSIGNED_SHORT, 16], [4, 4, gl.UNSIGNED_BYTE, 20]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, type, true, 24, off); }
      gl.bindVertexArray(null); v.meshes.push({ name: d.name, vao, n: d.i, big: +(d.n >= 65536), own }); await pause();
    }
    for (const k of ['flat', 'top', 'bottom', 'print', 'glass'] as const) { v.kinds.set(k, v.program(VS, FS(k, head.lights))); await pause(); }
    v.kinds.set('depth', v.program(VS, DEPTH)); v.kinds.set('shape', v.program(VS, SHAPE)); v.kinds.set('edge', v.program(EDGE_VS, EDGE)); v.kinds.set('wide', v.program(EDGE_VS, WIDE)); v.none = gl.createVertexArray()!; return v;
  }
  private texture(p: ImageBitmap, mips: boolean, round = false) { const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, p); if (mips) { gl.generateMipmap(gl.TEXTURE_2D); const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, 8); } gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, round ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
  private program(vs: string, fs: string) { const gl = this.gl, p = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const q = gl.createShader(t)!; gl.shaderSource(q, s); gl.compileShader(q); gl.attachShader(p, q); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error([...gl.getAttachedShaders(p)!].map((s) => gl.getShaderInfoLog(s)).join() + gl.getProgramInfoLog(p)); return p; }

  /** Turns the board around its upright axis, then tilts it towards the camera, which stays where the render's camera stood. */
  private look(W: number, H: number) {
    const c = this.head.camera, R = [0, 1, 2].map((k) => [c[0][k], c[1][k], c[2][k]] as V3), at = [c[0][3] * 1000, c[1][3] * 1000, c[2][3] * 1000], back = 1 + this.away; const d = at.map((v, i) => v - PIVOT[i]).map((v) => v * back);
    const cs = Math.cos(this.turn), sn = Math.sin(this.turn), ct = Math.cos(this.tilt), st = Math.sin(this.tilt), [rx, ry, rz] = R[0], k = 1 - ct;
    const T = [[ct + rx * rx * k, rx * ry * k - rz * st, rx * rz * k + ry * st], [ry * rx * k + rz * st, ct + ry * ry * k, ry * rz * k - rx * st], [rz * rx * k - ry * st, rz * ry * k + rx * st, ct + rz * rz * k]], Y = [[cs, 0, sn], [0, 1, 0], [-sn, 0, cs]];
    const Q = T.map((r) => [0, 1, 2].map((j) => r[0] * Y[0][j] + r[1] * Y[1][j] + r[2] * Y[2][j]));                         // board to world, around the pivot
    const V = new Float32Array(16); for (let r = 0; r < 3; r++) { let off = 0; for (let j = 0; j < 3; j++) { const m = R[r][0] * Q[0][j] + R[r][1] * Q[1][j] + R[r][2] * Q[2][j]; V[j * 4 + r] = m; off -= m * PIVOT[j]; } V[12 + r] = off - (R[r][0] * d[0] + R[r][1] * d[1] + R[r][2] * d[2]); } V[15] = 1;
    const f = 1 / Math.tan(FOV / 2), P = new Float32Array(16), n = 120, z = 1600; P[0] = f; P[5] = f * W / H; P[10] = (z + n) / (n - z); P[11] = -1; P[14] = 2 * z * n / (n - z); P[8] = -this.shift[0]; P[9] = -(this.shift[1] + 2 * this.raised - this.up + this.down) / (1 + this.up + this.down); this.m = mul(P, V); this.key = [0, 1, 2].map((j) => RIG.key.reduce((s, q, r) => s + q * V[j * 4 + r], 0)) as V3;
    this.eye = [0, 1, 2].map((j) => PIVOT[j] + Q[0][j] * d[0] + Q[1][j] * d[1] + Q[2][j] * d[2]) as V3;
  }

  /** The turn that brings a part to the near side of the board, and the tilt to look down on it. */
  towards(name: string, up: number): [number, number] {
    const [l, h] = this.head.boxes[name], c = this.head.camera, a = Math.atan2((l[2] + h[2]) / 2 - PIVOT[2], (l[0] + h[0]) / 2 - PIVOT[0]), b = Math.atan2(c[2][3] * 1000 - PIVOT[2], c[0][3] * 1000 - PIVOT[0]);
    return [a - b, -up];
  }

  /** The corners of the board and of its main parts. */
  private get hull() { return this.bounds ??= [[[0, -1, 0], [130, 1.6, 100]] as [V3, V3], ...Object.values(this.head.boxes)].flatMap(([a, b]) => [a[0], b[0]].flatMap((x) => [a[1], b[1]].flatMap((y) => [a[2], b[2]].map((z) => [x, y, z] as V3)))); }
  private bounds?: V3[];
  /** The box alone, for measuring. Gives back a way to undo it. */
  private plain() { const { turn, tilt, away, shift, up, down, raised } = this; Object.assign(this, { shift: [0, 0], up: 0, down: 0, raised: 0 }); return () => { Object.assign(this, { turn, tilt, away, shift, up, down, raised }); }; }
  /** The highest and the lowest corner, in heights of the box from its top. */
  private ends(): [number, number] { let a = 9, b = -9; for (const q of this.hull) { const { y } = this.project(q); a = Math.min(a, y); b = Math.max(b, y); } return [a, b]; }
  /** The picture has its full height at all times (phones): once the board is turned it fades out only at the upper border of that, and the loose wires, which stand higher than its parts, are not cut off. */
  whole = false;
  /** How far the board is lifted, in heights of its box. `height`: given by a movement to a part or home, which works it out before it starts (index.ts). null: a hand turns it, and it is lifted as far as its lowest corner asks for. `firm`: how much the given height counts, 1 to 0 while it goes over into the rule for a hand. */
  height: number | null = null; firm = 1;
  /** Lifts the board as far as it would come below its floor, softly, but never above the picture. */
  private lift(W: number, H: number) {
    const s = this.shift; this.shift = [0, 0]; this.raised = 0; this.look(W, H); const [a, b] = this.ends(), x = b - this.floor, e = .04, r = x < -e ? 0 : x > e ? x : (x + e) ** 2 / 4 / e, high = a + this.most - EDGES; const o = Math.min(1, this.open * 14); const own = Math.max(0, Math.min(r, high)) * o, set = this.height; this.raised = set === null ? own : this.firm < 1 ? Math.min(own + (set - own) * this.firm, Math.max(own, high)) : set; this.top = a - this.raised; this.line = Math.min(this.most, Math.max(Math.max(0, this.over - this.top) * o + (set === null ? 0 : this.raised * (1 - o)), this.whole ? this.most * this.open : 0)); this.shift = s;
  }
  /** Over how much of the box's height the loose wires fade out above. */
  private get over() { return .07 + (EDGES - .07) * this.open; }
  /** How far above its box the picture has to reach, as the board stands now or would stand at another place. */
  needs(turn = this.turn, tilt = this.tilt, away = this.away, open = this.open, height = this.height) {
    const was = this.stand; Object.assign(this, { turn, tilt, away, open, height }); this.lift(this.canvas.width, this.canvas.height); const n = this.line; Object.assign(this, was); return n;
  }
  private get stand() { const { turn, tilt, away, open, raised, top, line, height } = this; return { turn, tilt, away, open, raised, top, line, height }; }
  /** Between which heights the board has to be at an angle: its lowest corner above the floor, its highest one not cut off. */
  span(turn: number, tilt: number, away: number): [number, number] {
    const undo = this.plain(); Object.assign(this, { turn, tilt, away }); this.look(this.aspect, 1); const [a, b] = this.ends(); undo(); return [b - this.floor, a + this.most - EDGES];
  }
  /** One height for all the parts, so that going from one to another only turns the board. The lowest one that is right all the way round, and on the way up from the render to each part, also if the page has turned the board a little (`sway`). On that way the height may be ahead of the turn (2s - s² at the most), but it only ever goes up. */
  level(parts: [number, number][], sway: number, away: number) {
    const full = 2 * Math.PI; let low = 0, high = 9; for (let i = 0; i < 72; i++) { const [a, b] = this.span(i / 72 * full, -parts[0][1], away); low = Math.max(low, a); high = Math.min(high, b); }
    for (const l of [-sway, 0, sway]) { const from = Math.max(0, this.span(l, 0, away)[0]); for (const [turn, tilt] of parts) { const d = turn - l - Math.round((turn - l) / full) * full; for (let i = 1; i <= 24; i++) { const s = i / 24, [a, b] = this.span(l + d * s, -tilt * s, away); low = Math.max(low, (a - from) / (2 * s - s * s)); high = Math.min(high, b / s); } } }
    return Math.min(low + .006, high);
  }
  /** How much of the board would be cut off or faded away at the borders of all the room there is around the box, in parts of the box. Up to 0 is what the render itself has. */
  private cut(): number {
    this.lift(this.canvas.width, this.canvas.height); this.look(this.canvas.width, this.canvas.height); let a = 9, b = -9, l = 9, r = -9; for (const q of this.hull) { const p = this.project(q); a = Math.min(a, p.y); b = Math.max(b, p.y); l = Math.min(l, p.x); r = Math.max(r, p.x); }
    const side = .05 - .012 * this.open; return this.open ? Math.max(this.over - this.line - a - .017, b - 1 - this.down + EDGES * this.open - .004, side - l - .012, r - 1 + side - .012) : 0;
  }
  /** How far back the camera has to stand at an angle so that nothing is cut off, at least as far as `least`. Almost always that is `least` itself: the picture reaches far enough above its box (`most`). */
  clears(turn: number, tilt: number, least: number, open: number) {
    const was = this.stand, shift = this.shift; Object.assign(this, { turn, tilt, open, shift: [0, 0], height: null }); const ok = (a: number) => { this.away = a; return this.cut() <= 0; };
    let lo = least, hi = ok(least) ? least : Math.max(least, 1.4); for (let i = 0; hi > lo && i < 12; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; } Object.assign(this, was); this.shift = shift; return hi;
  }
  /** How far to step back at an angle until no corner touches the edge of the picture, but at least as far as asked. */
  private reach(aspect: number, turn: number, tilt: number, least: number) {
    const undo = this.plain(); this.turn = turn; this.tilt = tilt; const ok = (a: number) => { this.away = a; this.look(aspect, 1); for (const q of this.hull) { const p = this.project(q); if (Math.abs(p.x - .5) > .49 || Math.abs(p.y - .5) > .485) return false; } return true; };
    let lo = least, hi = ok(least) ? least : 1.4; for (let i = 0; hi > lo && i < 10; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; } undo(); return hi;
  }
  /** The two distances there are: the size of the render, also when the page turns it a little, and the one that fits into the box at every angle. And how high the board can stand in the picture at the first of them. */
  distances(aspect: number, sway: number): { fits: [number, number]; tall: number } {
    let home = 0, free = 0, tall = 1; for (let i = 0; i <= 8; i++) home = this.reach(aspect, (i / 4 - 1) * sway, 0, home); for (let i = 0; i < 48; i++) { const a = i / 24 * Math.PI; for (let j = 0; j < 24; j++) free = this.reach(aspect, a, j / 12 * Math.PI, free); }
    const undo = this.plain(); this.away = home; for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) { this.turn = i / 24 * Math.PI; this.tilt = j / 24 * Math.PI; this.look(aspect, 1); const [a, b] = this.ends(); tall = Math.max(tall, b - a); } undo();
    return { fits: [home, free], tall };
  }

  /** Fewer pixels on a surface of its own, for a board that moves faster than a screen can show it sharp. */
  private low: { w: number; h: number; fbo: WebGLFramebuffer; out: WebGLFramebuffer; tex: WebGLTexture; bufs: WebGLRenderbuffer[] } | null = null;
  private lower(w: number, h: number) {
    const gl = this.gl, o = this.low; if (o && o.w === w && o.h === h) return o; if (o) { gl.deleteFramebuffer(o.fbo); gl.deleteFramebuffer(o.out); gl.deleteTexture(o.tex); o.bufs.forEach((b) => gl.deleteRenderbuffer(b)); }
    const fbo = gl.createFramebuffer()!, out = gl.createFramebuffer()!, tex = gl.createTexture()!, n = Math.min(4, gl.getParameter(gl.SAMPLES) || 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const bufs = [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([f, a]) => { const b = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, b); return b; });
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return this.low = { w, h, fbo, out, tex, bufs };
  }
  /** The outline of the picked part, for the thin light along it in the dark theme: at half size, it is soft anyway, and only where the part is. Gives back how wide the light is, in pixels, and the size of a pixel in the picture of it. */
  private shape: { w: number; h: number; fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null;
  private outline(W: number, H: number): V3 {
    const gl = this.gl, b = this.pick; if (theme.day > 0 || !b || !this.glow) return [0, 0, 0]; const w = Math.ceil(this.canvas.width / 2), h = Math.ceil(this.canvas.height / 2), rim = Math.max(1.4, H / (1 + this.up + this.down) * .0055); let s = this.shape;
    if (!s || s.w !== w || s.h !== h) { if (s) { gl.deleteFramebuffer(s.fbo); gl.deleteTexture(s.tex); } const tex = gl.createTexture()!, fbo = gl.createFramebuffer()!; gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); s = this.shape = { w, h, fbo, tex }; }
    const p = this.kinds.get('shape')!, L = (n: string) => gl.getUniformLocation(p, n); gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo); gl.viewport(0, 0, W / 2, H / 2);
    // where its box is in the picture, and a little more
    let [l, r, t, u] = [1e9, -1e9, 1e9, -1e9]; for (const x of [b[0][0], b[1][0]]) for (const y of [b[0][1], b[1][1]]) for (const z of [b[0][2], b[1][2]]) { const m = this.m, q = m[3] * x + m[7] * y + m[11] * z + m[15], X = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / q + 1) * W / 4, Y = ((m[1] * x + m[5] * y + m[9] * z + m[13]) / q + 1) * H / 4; l = Math.min(l, X); r = Math.max(r, X); t = Math.min(t, Y); u = Math.max(u, Y); } const o = rim + 4, x0 = Math.max(0, Math.floor(l - o)), y0 = Math.max(0, Math.floor(t - o)); gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, Math.max(1, Math.ceil(r + o) - x0), Math.max(1, Math.ceil(u + o) - y0));
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(p); gl.uniformMatrix4fv(L('uVP'), false, this.m); gl.uniform4f(L('uBox'), ...this.head.lo, this.head.span); gl.uniform4f(L('uPickA'), b[0][0], this.eye[1] > 1.6 ? Math.max(b[0][1], 1.6) : b[0][1], b[0][2], 0); gl.uniform4f(L('uPickB'), ...b[1], 0);      // from above without what is under the board
    const k = Object.values(this.head.boxes).indexOf(b); for (const m of this.meshes) for (const [at, n] of m.own[k] ?? []) { gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, n, m.big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, at * (m.big ? 4 : 2)); }
    gl.disable(gl.SCISSOR_TEST); return [rim, .5 / w, .5 / h];
  }
  draw(less = 1) {
    const gl = this.gl, W = Math.round(this.canvas.width * less), H = Math.round(this.canvas.height * less), h = this.head, low = less < 1 ? this.lower(W, H) : null; this.lift(W, H); this.look(W, H); const rim = this.outline(W, H); gl.bindFramebuffer(gl.FRAMEBUFFER, low?.fbo ?? null); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (theme.day > 0) { gl.depthMask(false); (this.shadow ??= new Shadow(gl)).draw(this.m, [65, 50], [65, -3, 50], 58, [-this.key[0], -this.key[2]].map((q) => q / Math.max(this.key[1], .55) * 13) as [number, number], Math.max(0, Math.min(1, this.eye[1] / 60)), true, [H / (1 + this.up + this.down) * this.down * (1 - this.open), H / (1 + this.up + this.down) * .16]); gl.depthMask(true); }
    // the side of the board that faces away is not drawn at all
    const shown = this.meshes.filter((m) => m.name !== (this.eye[1] > 1.6 ? 'bottom' : this.eye[1] < 0 ? 'top' : '')); { const p = this.kinds.get('depth')!, L = (n: string) => gl.getUniformLocation(p, n); gl.useProgram(p); gl.uniformMatrix4fv(L('uVP'), false, this.m); gl.uniform4f(L('uBox'), ...h.lo, h.span); gl.colorMask(false, false, false, false); gl.depthMask(true); for (const m of shown) if (m.name === 'flat') { gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, m.big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0); } gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); }
    for (const m of shown) {
      const kind = m.name === 'solid' || m.name === 'marks' ? 'print' : m.name, p = this.kinds.get(kind)!, L = (n: string) => gl.getUniformLocation(p, n); gl.useProgram(p); gl.uniformMatrix4fv(L('uVP'), false, this.m); gl.uniform3f(L('uEye'), ...(this.eye.map((v) => v / 1000) as V3)); gl.uniform4f(L('uBox'), ...h.lo, h.span); gl.uniform1f(L('uMax'), h.max);
      if (this.dressed !== theme.day) { this.dressed = theme.day; this.set.clear(); }
      if (!this.set.has(p)) { this.set.add(p); gl.uniform4fv(L('uPal'), h.palette.flatMap((q) => [...calm(q), q[3], q[4], 0, 0, 0]));
        gl.uniform1i(L('uPic'), 0); gl.uniform1i(L('uGroove'), 1); gl.uniform1i(L('uShade'), 2); gl.uniform1i(L('uRoom'), 3); gl.uniform1i(L('uTab'), 4); gl.uniform1i(L('uSeen'), 5); gl.uniform1i(L('uShape'), 6); gl.uniform2f(L('uAir'), h.room, h.mean); if (kind === 'top' || kind === 'bottom') { const q = h.planar[kind]; gl.uniform4f(L('uPlan'), q[0], q[1], q[2], q[3]); } }
      gl.uniform4fv(L('uTone'), boardTone()); gl.uniform4fv(L('uFit'), boardFit()); gl.uniform3f(L('uFill'), ...boardFill()); gl.uniform3f(L('uKeyC'), ...boardKey()); gl.uniform1f(L('uMute'), boardMute()[0]); gl.uniform4f(L('uPale'), ...boardPale()); const far = Math.min(1, this.away / .2), o = this.open, n = (a: number, b: number, c: number) => (a + (b - a) * far) * (1 - o) + c * o; gl.uniform2f(L('uReach'), n(78, 18, 10), n(150, 55, 36)); const b = this.pick; gl.uniform4f(L('uPickA'), ...(b?.[0] ?? [0, 0, 0] as V3), b ? this.glow : 0); gl.uniform4f(L('uPickB'), ...(b?.[1] ?? [0, 0, 0] as V3), this.hush); gl.uniform3f(L('uRim'), ...rim); gl.uniform1f(L('uLift'), m.name === 'marks' ? .03 : 0);
      const use = (i: number, t: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); }; use(0, this.pics[kind === 'top' ? 'top' : kind === 'bottom' ? 'under' : 'marks']); use(1, this.pics.groove); use(2, this.pics.light); use(3, this.pics.room); use(4, this.pics.tone); use(5, this.pics.seen); use(6, rim[0] ? this.shape!.tex : this.pics.seen);
      gl.depthMask(m.name !== 'marks' && m.name !== 'glass'); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, m.big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
    }
    gl.depthMask(true);
    if (low) this.spread(low);
    this.fades(this.canvas.width, this.canvas.height);
  }
  private spread(low: NonNullable<BoardView['low']>) {
    const gl = this.gl, p = this.kinds.get('wide')!; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, low.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, low.out); gl.blitFramebuffer(0, 0, low.w, low.h, 0, 0, low.w, low.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.useProgram(p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, low.tex); gl.uniform2f(gl.getUniformLocation(p, 'uSize'), this.canvas.width, this.canvas.height); gl.bindVertexArray(this.none); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.BLEND);
  }
  private fades(W: number, H: number) {
    const gl = this.gl;
    { const p = this.kinds.get('edge')!, o = this.open, box = H / (1 + this.up + this.down), side = W * (.05 - .012 * o), over = box * this.over, high = H - box * (this.up - Math.min(this.up, this.line)), under = box * EDGES, w = Math.ceil(side) + 1, t = Math.min(H, Math.ceil(H - high + over) + 1), u = o ? Math.ceil(under) + 1 : 0; gl.useProgram(p); gl.uniform2f(gl.getUniformLocation(p, 'uSize'), W, high); gl.uniform4f(gl.getUniformLocation(p, 'uFade'), side, over, under, o); gl.bindVertexArray(this.none); gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ZERO, gl.SRC_ALPHA); gl.enable(gl.SCISSOR_TEST);
      for (const [x, y, a, b] of [[0, 0, w, H], [W - w, 0, w, H], [w, H - t, W - 2 * w, t], [w, 0, W - 2 * w, u]]) { gl.scissor(x, y, a, b); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.disable(gl.SCISSOR_TEST); }
  }
  private dressed = -1; private set = new Set<WebGLProgram>(); private none!: WebGLVertexArrayObject;

  /** Place on the board (mm) to a place in the box, 0 to 1. */
  project([x, y, z]: V3) { const m = this.m, w = m[3] * x + m[7] * y + m[11] * z + m[15]; return { x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2, y: (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2 * (1 + this.up + this.down) - this.up }; }
  /** The part under a place in the box. Bare board in front of it counts as board. */
  hit(u: number, v: number): string | null {
    const c = this.eye, best: [number, string | null] = [Infinity, null], m = this.m, X = u * 2 - 1, Y = 1 - (v + this.up) / (1 + this.up + this.down) * 2;
    // the ray: where the two planes of this column and this row meet
    const p = [m[0] - X * m[3], m[4] - X * m[7], m[8] - X * m[11]], q = [m[1] - Y * m[3], m[5] - Y * m[7], m[9] - Y * m[11]]; let d = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; if ((PIVOT[0] - c[0]) * d[0] + (PIVOT[1] - c[1]) * d[1] + (PIVOT[2] - c[2]) * d[2] < 0) d = d.map((x) => -x);
    const test = (lo: V3, hi: V3, name: string | null) => { let a = 0, b = Infinity; for (let i = 0; i < 3; i++) { const s = (lo[i] - c[i]) / d[i], t = (hi[i] - c[i]) / d[i]; a = Math.max(a, Math.min(s, t)); b = Math.min(b, Math.max(s, t)); } if (a <= b && a < best[0]) { best[0] = a; best[1] = name; } };
    test([0, 0, 0], [130, 1.6, 100], null); for (const [n, [lo, hi]] of Object.entries(this.head.boxes)) if (n === 'radio') { test(lo, [hi[0], 18.5, hi[2]], n); test([114.4, 18.5, 41.2], [120.6, hi[1], 48.8], n); } else test([lo[0], 1.6, lo[2]], hi, n);
    return best[1];
  }
  free() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.width = this.canvas.height = 1; }
}
