import type { Camera, DieViewer } from './viewer';
import { LAYERS, type LayerName } from './format';

const ease = (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

/** The switches people see. Cuts follow the metals they join. */
export const SWITCHES: { id: LayerName; name: string; with: LayerName[] }[] = [
  { id: 'comp', name: 'Diffusion', with: [] }, { id: 'poly', name: 'Poly', with: [] },
  { id: 'm1', name: 'Metal 1', with: ['contact'] }, { id: 'm2', name: 'Metal 2', with: ['via1'] }, { id: 'm3', name: 'Metal 3', with: ['via2'] },
  { id: 'm4', name: 'Metal 4', with: ['via3'] }, { id: 'm5', name: 'Metal 5', with: ['via4'] }, { id: 'pad', name: 'Pad opening', with: [] },
];

/** Moves the camera like a microscope stage: heavy, damped, never past its limits. */
export class Stage {
  target: Camera;
  private want = Object.fromEntries(LAYERS.map((l) => [l, l === 'nwell' ? 0 : 1])) as Record<LayerName, number>;
  private anim: { t: number; dur: number; step: (k: number, t: number) => void; done?: () => void } | null = null;
  private last = 0;
  private running = false;
  private late = 0; private floor = 1;
  onframe: () => void = () => {};
  onlayer: (id: LayerName | null) => void = () => {};

  constructor(readonly v: DieViewer, readonly min = .2, readonly max = 90) {
    this.target = { ...v.camera };
    v.onneeds = () => this.wake();
  }

  wake() { if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame(this.tick); } }
  stop() { this.running = false; }

  private tick = (now: number) => {
    if (!this.running) return;
    const dt = Math.min(.05, (now - this.last) / 1000), v = this.v, c = v.camera, t = this.target; this.last = now;
    let moving = false;
    if (this.anim) {
      const a = this.anim; a.t += dt; a.step(Math.min(1, a.t / a.dur), a.t); moving = true;
      if (a.t >= a.dur) { this.anim = null; a.done?.(); }
    }
    const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 11);
    for (const f of ['x', 'y', 'tilt', 'turn', 'gap'] as const) { const d = t[f] - c[f]; const eps = f === 'x' || f === 'y' ? .02 / c.scale : f === 'gap' ? .01 : 1e-5; if (Math.abs(d) > eps) { c[f] += d * k; moving = true; } else c[f] = t[f]; }
    const z = Math.log(t.scale / c.scale); if (Math.abs(z) > 1e-4) { c.scale *= Math.exp(z * k); moving = true; } else c.scale = t.scale;
    for (const l of LAYERS) { const d = this.want[l] - v.show[l]; if (Math.abs(d) > .004) { v.show[l] += d * Math.min(1, k * 1.3); moving = true; } else v.show[l] = this.want[l]; }
    // frames running late for a while: drop the resolution one step while moving, and draw one sharp frame at rest
    if (v.ready && moving) { this.late = Math.max(0, this.late + (now - this.prev > 19.5 ? 1 : -.5)); if (this.late > 10 && this.floor > .7) { this.floor *= .82; this.late = 0; } }
    this.prev = now;
    const q = moving ? this.floor : 1; if (q !== v.quality) { v.quality = q; v.resize(); }
    const more = v.render(); this.onframe();
    if (moving || more) requestAnimationFrame(this.tick); else this.running = false;
  };
  private prev = 0;

  private clamp() {
    const t = this.target; t.scale = Math.max(this.min, Math.min(this.max, t.scale));
    t.x = Math.max(0, Math.min(2001, t.x)); t.y = Math.max(0, Math.min(2001, t.y));
  }

  cancel() { if (this.anim) { this.anim = null; for (const l of LAYERS) this.v.drop[l] = 0; this.onlayer(null); } }

  pan(dx: number, dy: number) {
    this.cancel(); const v = this.v, a = v.unproject(v.canvas.clientWidth / 2, v.canvas.clientHeight / 2), b = v.unproject(v.canvas.clientWidth / 2 - dx, v.canvas.clientHeight / 2 - dy);
    const k = v.camera.scale / this.target.scale; this.target.x += (b.x - a.x) * k; this.target.y += (b.y - a.y) * k; this.clamp(); this.wake();
  }

  zoom(f: number, px: number, py: number) {
    this.cancel(); const t = this.target, v = this.v, s = Math.max(this.min, Math.min(this.max, t.scale * f)); f = s / t.scale;
    const p = v.unproject(px, py), ox = (p.x - v.camera.x) * v.camera.scale / t.scale, oy = (p.y - v.camera.y) * v.camera.scale / t.scale;
    t.x += ox * (1 - 1 / f); t.y += oy * (1 - 1 / f); t.scale = s; this.clamp(); this.wake();
  }

  /** Fly somewhere. Position follows the zoom, so the destination stays in view on the way. */
  fly(to: Partial<Camera>, dur = 1.8, done?: () => void) {
    this.cancel(); const a = { ...this.v.camera }, b = { ...a, ...to };
    if (reduced.matches) { Object.assign(this.target, b); this.wake(); done?.(); return; }
    this.anim = { t: 0, dur, done, step: (k) => {
      const e = ease(k), s = Math.exp(mix(Math.log(a.scale), Math.log(b.scale), e)), w = Math.abs(b.scale / a.scale - 1) < .02 ? e : (1 / s - 1 / a.scale) / (1 / b.scale - 1 / a.scale);
      const c: Camera = { x: mix(a.x, b.x, w), y: mix(a.y, b.y, w), scale: s, tilt: mix(a.tilt, b.tilt, e), turn: mix(a.turn, b.turn, e), gap: mix(a.gap, b.gap, e) };
      Object.assign(this.v.camera, c); Object.assign(this.target, c);
    } }; this.wake();
  }

  box([x0, y0, x1, y1]: [number, number, number, number], pad = 1.25, dur?: number) {
    const c = this.v.canvas, s = Math.min(c.clientWidth / (x1 - x0), c.clientHeight / (y1 - y0)) / pad;
    this.fly({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale: Math.min(s, this.max), tilt: 0, turn: 0, gap: 0 }, dur);
  }

  isOn(id: LayerName) { return this.want[id] > 0; }
  set(id: LayerName, on: boolean) {
    const s = SWITCHES.find((q) => q.id === id)!; this.want[id] = +on;
    for (const l of s.with) this.want[l] = +on; this.wake();
  }

  /** Build the chip upwards. Each layer comes down onto the ones below it. */
  assemble(home: Camera) {
    this.cancel(); const v = this.v, each = .62, lead = .9, order = SWITCHES, from = { ...v.camera };
    const high: Camera = { x: 1000, y: 1000, scale: home.scale * .98, tilt: 1.0, turn: .72, gap: 90 };
    for (const l of LAYERS) this.want[l] = v.show[l] = 0;
    if (reduced.matches) { for (const s of order) this.set(s.id, true); Object.assign(this.target, home); this.wake(); return; }
    const total = lead + order.length * each + 1.1; let named = -1;
    this.anim = { t: 0, dur: total + 1.7, step: (_, t) => {
      const a = ease(Math.min(1, t / lead)), b = ease(Math.max(0, Math.min(1, (t - total) / 1.7)));
      for (const f of ['x', 'y', 'scale', 'tilt', 'turn', 'gap'] as const) v.camera[f] = this.target[f] = mix(mix(from[f], high[f], a), home[f], b);
      order.forEach((s, i) => {
        const k = Math.max(0, Math.min(1, (t - lead * .8 - i * each) / (each * 1.5))), e = 1 - (1 - k) ** 4;
        for (const l of [s.id, ...s.with]) { v.drop[l] = (1 - e) * 700; v.show[l] = this.want[l] = Math.min(1, k * 2.2); }
        if (k > 0 && k < 1 && i > named) { named = i; this.onlayer(s.id); }
      });
      if (t > total - .3 && named < 99) { named = 99; this.onlayer(null); }
    } }; this.wake();
  }

  /** Drag, wheel, pinch and keys. With `free` off, one finger and the wheel are left to the page. */
  bind(el: HTMLElement, free: () => boolean) {
    const pts = new Map<number, { x: number; y: number }>(); let dist = 0;
    const at = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    el.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, at(e)); if (free() || pts.size > 1) el.setPointerCapture(e.pointerId); dist = 0; });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return; const q = at(e);
      if (pts.size === 1 && (free() || e.pointerType === 'mouse')) this.pan(q.x - p.x, q.y - p.y);
      pts.set(e.pointerId, q);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (dist) this.zoom(d / dist, m.x, m.y); this.pan((q.x - p.x) / 2, (q.y - p.y) / 2); dist = d;
      }
    });
    for (const t of ['pointerup', 'pointercancel'] as const) el.addEventListener(t, (e) => { pts.delete(e.pointerId); dist = 0; });
    el.addEventListener('wheel', (e) => { if (!free() && !e.ctrlKey) return; e.preventDefault(); const p = at(e); this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016) * (e.deltaMode ? 24 : 1)), p.x, p.y); }, { passive: false });
    el.addEventListener('keydown', (e) => {
      const w = el.clientWidth, h = el.clientHeight, s = Math.min(w, h) * .18;
      const act: Record<string, () => void> = { ArrowLeft: () => this.pan(s, 0), ArrowRight: () => this.pan(-s, 0), ArrowUp: () => this.pan(0, s), ArrowDown: () => this.pan(0, -s), '+': () => this.zoom(1.6, w / 2, h / 2), '=': () => this.zoom(1.6, w / 2, h / 2), '-': () => this.zoom(1 / 1.6, w / 2, h / 2) };
      if (act[e.key]) { e.preventDefault(); act[e.key](); }
    });
  }
}
