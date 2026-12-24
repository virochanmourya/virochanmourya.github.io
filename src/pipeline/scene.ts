// Draws the processor at a moment in time: `draw(run, t)`, t in clock cycles. What is lit comes from the recording (runs.ts) and from nothing else,
// so any moment can be drawn on its own, forwards or backwards. The still parts are the SVG in index.html, and so is the geometry.
import type { Block, Cycle, Run, Wire } from './runs';
import { faded as fadedAt, named as namedAt, theme } from '../theme';

/** The colour of each instruction, by its name in the theme. */
export const COLOURS = ['--i1', '--i2', '--i3', '--i4', '--i5'];
type P = [number, number]; interface Box { x: number; y: number; w: number; h: number }
interface Line { at: P[]; s: number[]; len: number }
/** When, within a cycle, the light starts along a wire and when it arrives. */
const TIME: Record<Wire, P> = { if: [.02, .4], rr: [.2, .6], ex: [.12, .52], mem: [.12, .52], wb: [.46, .86], pc: [.45, .85], ma: [.3, .66], mb: [.34, .8], md: [.12, .5], mr: [.2, .55], st: [.4, .82], ld: [.12, .52] };
/** Whose colour the light has: the instruction in this stage. */
const FROM: Record<Wire, number> = { if: 0, rr: 1, ex: 3, mem: 4, wb: 4, pc: 2, ma: 2, mb: 2, md: 2, mr: 2, st: 2, ld: 3 };
/** Where single steps stop: everything that a cycle does is on screen. */
export const REST = .58;
const clamp = (v: number) => Math.max(0, Math.min(1, v)), up = (u: number, a: number, b: number) => { const k = clamp((u - a) / (b - a)); return k * k * (3 - 2 * k); };
const STAGES: Block[] = ['if', 'id', 'ex', 'mem', 'wb'];

/** The blocks that work in a cycle. Stages: an instruction of the program is in them. The others: one of their wires is in use, or the MAC unit calculates, or something is stalled, dropped or forwarded. */
export function working(c: Cycle): Block[] {
  const w = c.w, on = STAGES.filter((_, i) => c.s[i] > 0);
  if (w.if) on.push('im'); if (w.rr || w.wb) on.push('rf'); if (c.o) on.push('mac'); if (w.st || w.ld || w.mb || w.md) on.push('tcm'); if (c.d.hz) on.push('hz'); return on;
}

export class Scene {
  private g: CanvasRenderingContext2D; private wires = new Map<Wire, Line>(); private blocks = new Map<Block, Box & { colour: string; fill: string; glow: HTMLCanvasElement }>(); private bars: Box[] = []; private way: Line; private bend: number;
  private tube: Box; private W: number; private k = 1; private flat: boolean; private line: number; private last: P; private pills = new Map<string, HTMLCanvasElement>(); private spot: HTMLCanvasElement | null = null;
  /** What the last picture had lit. For the check against the recording. */
  seen = { wires: [] as string[], blocks: [] as string[] };

  /** The colours that apply where the picture stands, and whether its ground is pale: a dark screen on the light page has those of the dark theme. */
  private named(n: string) { return namedAt(n, this.canvas); } private faded(n: string, a: number) { return fadedAt(n, a, this.canvas); }
  private get pale() { return theme.light && !this.canvas.closest('.screen'); }

  constructor(readonly svg: SVGSVGElement, readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!; const v = svg.viewBox.baseVal; this.W = v.width; const box = (e: Element): Box => ({ x: +e.getAttribute('x')!, y: +e.getAttribute('y')!, w: +e.getAttribute('width')!, h: +e.getAttribute('height')! });
    for (const e of svg.querySelectorAll<SVGPathElement>('[data-w]')) this.wires.set(e.dataset.w as Wire, this.trace(e));
    for (const e of svg.querySelectorAll<SVGRectElement>('[data-b]')) this.blocks.set(e.dataset.b as Block, { ...box(e), colour: /--[\w-]+/.exec(e.style.stroke)![0], fill: /--[\w-]+/.exec(e.style.stroke)![0].replace('--w-', '--t-'), glow: document.createElement('canvas') });
    this.bars = [...svg.querySelectorAll('[data-r]')].map(box); this.tube = box(svg.querySelector('[data-tube]')!); this.way = this.trace(svg.querySelector<SVGPathElement>('[data-in]')!);
    const [axis, line] = svg.dataset.track!.split(' '); this.flat = axis === 'x'; this.line = +line; this.last = svg.dataset.last!.split(' ').map(Number) as P;
    // the capsule waits in the middle of IF: where its way comes nearest to that
    const f = this.blocks.get('if')!, mid: P = this.flat ? [f.x + f.w / 2, this.line] : [this.line, f.y + f.h / 2]; let best = 1e9; this.bend = 0; this.way.at.forEach((p, i) => { const d = Math.hypot(p[0] - mid[0], p[1] - mid[1]); if (d < best) { best = d; this.bend = this.way.s[i]; } });
  }
  private trace(e: SVGPathElement): Line { const len = e.getTotalLength(), n = Math.max(8, Math.ceil(len / 4)), at: P[] = [], s: number[] = []; for (let i = 0; i <= n; i++) { const p = e.getPointAtLength(len * i / n); at.push([p.x, p.y]); s.push(len * i / n); } return { at, s, len }; }
  private on(l: Line, s: number): P { const q = clamp(s / l.len) * (l.at.length - 1), i = Math.min(l.at.length - 2, Math.floor(q)), f = q - i, a = l.at[i], b = l.at[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }

  /** Fits the canvas to the picture. False while the picture is not shown. */
  resize() {
    const w = this.svg.clientWidth, h = this.svg.clientHeight; if (!w) return false; const d = Math.min(devicePixelRatio || 1, 2), W = Math.round(w * d), H = Math.round(h * d); this.k = W / this.W;
    if (this.canvas.width === W && this.canvas.height === H && this.spot) return true; this.canvas.width = W; this.canvas.height = H; this.pills.clear();
    this.spot = this.sprite(40, 40, (g) => { const r = g.createRadialGradient(20, 20, 0, 20, 20, 20); r.addColorStop(0, this.named('--spark')); r.addColorStop(.16, this.faded('--spark', 204)); r.addColorStop(.45, this.faded('--spark', 51)); r.addColorStop(1, this.faded('--spark', 0)); g.fillStyle = r; g.fillRect(0, 0, 40, 40); });
    for (const b of this.blocks.values()) b.glow = this.sprite(b.w + 48, b.h + 48, (g) => {
      const box = () => { g.beginPath(); g.roundRect(24, 24, b.w, b.h, 3); }, f = g.createLinearGradient(0, 24, 0, 24 + b.h); g.shadowColor = g.strokeStyle = this.named(b.colour);
      if (this.pale) { // a tint, thin enough to read the text under it, a firm line, and a small soft shadow outside only
        f.addColorStop(0, this.faded(b.fill, 62)); f.addColorStop(1, this.faded(b.fill, 40)); g.save(); g.beginPath(); g.rect(0, 0, b.w + 48, b.h + 48); g.roundRect(24, 24, b.w, b.h, 3); g.clip('evenodd'); g.shadowColor = this.faded('--warm-shadow', 66); g.shadowBlur = 16 * this.k; g.shadowOffsetX = 0; g.shadowOffsetY = 5 * this.k; g.fillStyle = '#000'; box(); g.fill(); g.restore(); g.lineWidth = 2.4; box(); g.stroke();
      } else { f.addColorStop(0, this.faded(b.fill, 48)); f.addColorStop(1, this.faded(b.fill, 18)); g.lineWidth = 1.6; g.shadowBlur = 22 * this.k; box(); g.stroke(); g.shadowBlur = 9 * this.k; g.stroke(); g.shadowBlur = 0; }
      g.fillStyle = f; g.fill();
    });
    return true;
  }
  /** The letters have arrived: draw the capsules again. `all`: the theme has changed, so the blocks and the spark too. */
  fresh(all = false) { this.pills.clear(); if (all) this.spot = null; }
  private sprite(w: number, h: number, f: (g: CanvasRenderingContext2D) => void) { const c = document.createElement('canvas'); c.width = Math.ceil(w * this.k); c.height = Math.ceil(h * this.k); const g = c.getContext('2d')!; g.scale(this.k, this.k); f(g); return c; }
  private put(s: HTMLCanvasElement, x: number, y: number, a: number, k = 1) { if (a <= .003) return; const g = this.g, w = s.width / this.k * k, h = s.height / this.k * k; g.globalAlpha = Math.min(1, a); g.drawImage(s, x - w / 2, y - h / 2, w, h); }
  /** A glowing capsule with the name of an instruction, or an empty one for a bubble. In the upright picture a long name is set closer, to stay inside its stage. */
  private pill(name: string, colour: string) {
    const id = name + colour; let s = this.pills.get(id); if (s) return s; const long = !this.flat && name.length > 9, fs = this.flat ? 15 : long ? 11 : 11.5, h = this.flat ? 28 : 21, font = `650 ${fs}px "Public Sans Variable",sans-serif`, near = long ? '-.35px' : '0px'; this.g.font = font; this.g.letterSpacing = near; const w = name ? Math.max(this.flat ? 58 : 42, this.g.measureText(name).width / 1 + (this.flat ? 26 : long ? 7 : 17)) : this.flat ? 50 : 36, p = 22;
    s = this.sprite(w + 2 * p, h + 2 * p, (g) => {
      g.beginPath(); g.roundRect(p, p, w, h, h / 2);
      if (!name) { g.setLineDash([5, 4]); g.strokeStyle = this.named('--bubble-line'); g.lineWidth = 1.5; g.fillStyle = this.named('--bubble'); g.fill(); g.stroke(); return; }
      g.shadowColor = g.fillStyle = this.named(colour); g.shadowBlur = (this.pale ? 6 : 16) * this.k; if (this.pale) { g.shadowColor = this.faded('--warm-shadow', 82); g.shadowOffsetX = this.k; g.shadowOffsetY = 2 * this.k; } g.fill(); g.shadowBlur = g.shadowOffsetX = g.shadowOffsetY = 0; const l = g.createLinearGradient(0, p, 0, p + h); l.addColorStop(0, this.named('--pill-top')); l.addColorStop(.5, this.named('--pill-mid')); l.addColorStop(1, this.named('--pill-foot')); g.fillStyle = l; g.fill(); g.font = font; g.letterSpacing = near; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = this.named('--pill-text'); g.fillText(name, p + w / 2, p + h / 2 + .6);
    }); this.pills.set(id, s); return s;
  }

  /** Where something in a stage is: 0 it comes through the register before it, .5 the middle, 1 it leaves through the next. */
  private place(stage: number, e: number, fetched = false): P {
    if (!stage && fetched) { // round the corner, but through the very middle of IF, where a held one stands
      const f = this.blocks.get('if')!, mid: P = this.flat ? [f.x + f.w / 2, this.line] : [this.line, f.y + f.h / 2], q = this.on(this.way, this.bend), p = this.on(this.way, e < .5 ? 2 * e * this.bend : this.bend + (2 * e - 1) * (this.way.len - this.bend)), k = up(1 - Math.abs(2 * e - 1), .3, 1); return [p[0] + (mid[0] - q[0]) * k, p[1] + (mid[1] - q[1]) * k];
    }
    const b = (i: number) => { const r = this.bars[i]; return this.flat ? r.x + r.w / 2 : r.y + r.h / 2; }, s = this.blocks.get(STAGES[stage])!, mid = stage === 4 ? this.last[this.flat ? 0 : 1] : this.flat ? s.x + s.w / 2 : s.y + s.h / 2, a = stage ? b(stage - 1) : mid, z = stage < 4 ? b(stage) : mid, v = e < .5 ? a + (mid - a) * 2 * e : mid + (z - mid) * (2 * e - 1); return this.flat ? [v, this.line] : [this.line, v];
  }

  draw(run: Run, t: number, names: string[]) {
    const g = this.g, n = run.cycles.length, i = Math.floor(t), u = t - i, c = run.cycles[i], before = run.cycles[i - 1], after = run.cycles[i + 1]; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.canvas.width, this.canvas.height); g.setTransform(this.k, 0, 0, this.k, 0, 0); this.seen = { wires: [], blocks: [] };
    // ---- the clock: one edge, through all four registers at the same moment. A register that holds stays closed
    const beat = i >= 0 && i <= n ? Math.exp(-u * 7) : 0, ahead = i >= -1 && i < n ? up(u, .93, 1) : 0, sweep = clamp(u / .22), add = this.pale ? 'source-over' : 'lighter'; g.globalCompositeOperation = add;
    this.bars.forEach((b, k) => {
      const shut = c?.h?.includes(k + 1) ? up(u, 0, .12) * (1 - up(u, .9, 1)) : 0, a = Math.max(beat, ahead * .8); if (a > .01) { g.globalAlpha = a * .75; g.fillStyle = this.named('--edge-clock'); g.fillRect(b.x, b.y, b.w, b.h); }
      if (shut > .01) { g.globalAlpha = shut * .8; g.fillStyle = this.named('--edge-clock'); g.fillRect(b.x - (this.flat ? 2 : 0), b.y - (this.flat ? 0 : 2), b.w + (this.flat ? 4 : 0), b.h + (this.flat ? 0 : 4)); }
      if (beat && sweep < 1) this.put(this.spot!, this.flat ? b.x + b.w / 2 : b.x + b.w * sweep, this.flat ? b.y + b.h * sweep : b.y + b.h / 2, 1 - sweep * .5, this.flat ? 1 : .8);
    });
    if (!c) { g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; this.fill(run, i < 0 ? 0 : run.cycles[n - 1].a); return; }

    // ---- blocks at work. Where the next cycle works too, the light does not go out in between
    const now = working(c), was = before ? working(before) : [], next = after ? working(after) : [];
    for (const b of now) {
      const q = this.blocks.get(b); if (!q) continue; const rise = up(u, 0, .22), fall = 1 - up(u, .82, 1), a = Math.min(was.includes(b) ? .62 + .38 * rise : rise, next.includes(b) ? .62 + .38 * fall : fall); let more = 0;
      if (b === 'ex' && (c.w.ex || c.w.mem)) more = Math.exp(-(((u - .56) / .1) ** 2)); this.put(q.glow, q.x + q.w / 2, q.y + q.h / 2, a * .85 + more * .6); if (more > .2) this.put(q.glow, q.x + q.w / 2, q.y + q.h / 2, more * .7); this.seen.blocks.push(b);
    }
    // ---- wires in use, and the streak of data along each
    for (const w of Object.keys(c.w) as Wire[]) {
      const l = this.wires.get(w)!, [a, b] = TIME[w], who = c.s[FROM[w]], colour = this.named(COLOURS[who - 1] ?? '--spark'), lit = up(u, a - .08, a + .04) * (1 - up(u, .9, 1)); this.seen.wires.push(w); if (lit <= 0) continue;
      const path = (from: number, to: number) => { g.beginPath(); const p = this.on(l, from); g.moveTo(...p); l.at.forEach((q, k) => { if (l.s[k] > from && l.s[k] < to) g.lineTo(...q); }); g.lineTo(...this.on(l, to)); };
      g.strokeStyle = colour; g.lineJoin = 'round'; g.lineCap = 'round'; g.globalAlpha = lit * (this.pale ? .28 : .16); g.lineWidth = this.flat ? 8 : 6; path(0, l.len); g.stroke(); g.globalAlpha = lit * (this.pale ? 1 : .62); g.lineWidth = (this.flat ? 2.2 : 1.8) * (this.pale ? 1.25 : 1); g.stroke();
      const x = (u - a) / (b - a); if (x > 0 && x < 1.25) {
        if (this.pale) g.lineCap = 'butt'; const e = x < 1 ? x * x * (3 - 2 * x) * .6 + x * .4 : 1, head = e * l.len, tail = Math.min(this.flat ? 96 : 52, l.len * .7), gone = 1 - clamp((x - 1) / .25);
        for (let k = 0; k < 6; k++) { const f = Math.max(0, head - tail * (1 - k / 6)), to = Math.max(0, head - tail * (1 - (k + 1) / 6)); if (to <= f) continue; g.globalAlpha = lit * gone * ((k + 1) / 6) ** 1.6; g.lineWidth = (this.flat ? 4.2 : 3.2) * (.45 + .55 * (k + 1) / 6) * (this.pale ? 1.8 : 1); g.strokeStyle = k > 3 && !this.pale ? this.named('--spark') : colour; path(f, to); g.stroke(); }
        if (this.pale) this.drop(this.on(l, head), colour, lit * gone); else this.put(this.spot!, ...this.on(l, head), lit * gone * .9, this.flat ? .75 : .55);
      }
    }
    g.globalCompositeOperation = 'source-over';
    // ---- bubbles: empty places that move on like instructions. A bubble is born where an instruction did not come
    c.s.forEach((q, k) => { if (q >= 0) return; const born = !before || !k || before.s[k - 1] >= 0, end = k === 4 || !after || after.s[k + 1] >= 0, e = k === 4 ? .5 * (1 - (1 - clamp(u / .6)) ** 3) : this.flow(u); this.put(this.pill('', ''), ...this.place(k, e), (born ? up(u, .05, .3) : 1) * (end ? 1 - up(u, .75, 1) : 1)); });
    // ---- instructions: the capsules
    c.s.forEach((q, k) => {
      if (q <= 0) return; const stays = !!c.h?.includes(k), stayed = !!before && before.s[k] === q, name = names[q - 1], p = this.pill(name, COLOURS[q - 1]); let a = 1, size = 1;
      const e = k === 4 ? .5 * (1 - (1 - clamp(u / .62)) ** 4) : stays && stayed ? .5 : stays ? .5 * (1 - (1 - u) ** 4) : stayed ? .5 + .5 * u ** 4 : this.flow(u), at = this.place(k, e, !stayed);
      if (!k && !stayed) { a = up(u, 0, .12); size = .7 + .3 * up(u, 0, .2); }
      if (k === 4) { a = 1 - (c.w.wb ? .5 * up(u, .44, .6) : 0) - up(u, .84, 1); size = 1 - .12 * up(u, .44, .62); }
      if (c.x?.includes(q)) { const d = up(u, .52, .96); a = (1 - d) ** 1.4; this.dust(at, q, d, p.width / this.k - 44); }
      this.put(p, ...at, a, size);
      if (stays) { const w = p.width / this.k - 44, h = p.height / this.k - 44; g.globalAlpha = up(u, .3, .5) * (after?.h?.includes(k) ? 1 : 1 - up(u, .85, 1)); if (stayed) g.globalAlpha = 1; g.strokeStyle = this.named('--pill-ring'); g.lineWidth = this.flat ? 2 : 1.5; const o = !this.flat && w > 68 ? 2.5 : 4; g.beginPath(); g.roundRect(at[0] - w / 2 - o, at[1] - h / 2 - o, w + 2 * o, h + 2 * o, h / 2 + o); g.stroke(); }
    });
    // ---- the accumulator: it takes its new value at the clock edge
    const from = before?.a ?? 0; this.fill(run, from + (c.a - from) * up(u, 0, .4)); g.globalAlpha = 1;
  }
  /** On a pale ground light does not show: there the head of a streak is a drop of its colour with a white core. */
  private drop(at: P, colour: string, a: number) { const g = this.g, z = this.flat ? 1 : .74; g.globalAlpha = a; for (const [c, r] of [[colour, 6.8], [this.named('--spark'), 3]] as const) { g.fillStyle = c; g.beginPath(); g.arc(...at, r * z, 0, 7); g.fill(); } }
  /** Through a stage in one cycle: in and out quickly, slowly past the middle. The speed at both ends is the same, so the stages join without a jerk. */
  private flow(u: number) { const v = 2 * u - 1; return .5 + .5 * (.36 * v + .64 * v ** 3); }
  private dust(at: P, seed: number, d: number, w: number) { if (d <= 0 || d >= 1) return; const g = this.g; g.fillStyle = this.named(COLOURS[seed - 1]); for (let k = 0; k < 22; k++) { const r = (n: number) => { const x = Math.sin((k + 1) * 12.99 * n + seed * 78.2) * 43758.5; return x - Math.floor(x); }, z = this.flat ? 1 : .7; g.globalAlpha = (1 - d) * .9; g.beginPath(); g.arc(at[0] + (r(1) - .5) * w * (1 + d * .5), at[1] + (r(2) - .5) * 20 * z + (r(3) - .75) * 46 * d * z, (1 + r(4) * 1.6) * z * (1 - d * .5), 0, 7); g.fill(); } }
  private fill(run: Run, v: number) { const top = Math.max(...run.cycles.map((q) => q.a)); if (!top || v <= 0) return; const g = this.g, b = this.tube, w = (b.w - 4) * v / top; g.globalAlpha = 1; const l = g.createLinearGradient(0, b.y, 0, b.y + b.h); l.addColorStop(0, this.named('--acc-top')); l.addColorStop(.35, this.named('--acc')); l.addColorStop(1, this.named('--acc-foot')); g.fillStyle = l; g.beginPath(); g.roundRect(b.x + 2, b.y + 2, w, b.h - 4, 2); g.fill(); g.globalCompositeOperation = this.pale ? 'source-over' : 'lighter'; this.put(this.spot!, b.x + 2 + w, b.y + b.h / 2, .5, this.flat ? 1 : .6); g.globalCompositeOperation = 'source-over'; }
}
