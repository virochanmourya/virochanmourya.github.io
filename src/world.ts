// Everything that is drawn, and the one loop that draws it. Nothing runs while nothing moves.
import { Pace, TIGHT } from './pace';
import { blend, camera, clamp, close, type Camera } from './camera';
import { CellStack, GROUPS } from './cells/stack';
import { ClockTree } from './die/clock';
import { LAYERS, type LayerName } from './die/format';
import { DieViewer } from './die/viewer';

export const reduced = matchMedia('(prefers-reduced-motion: reduce)');

/** The switches people see. Cuts follow the metals they join. */
export const SWITCHES: { id: LayerName; name: string; with: LayerName[] }[] = [
  { id: 'comp', name: 'Diffusion', with: [] }, { id: 'poly', name: 'Poly', with: [] },
  { id: 'm1', name: 'Metal 1', with: ['contact'] }, { id: 'm2', name: 'Metal 2', with: ['via1'] }, { id: 'm3', name: 'Metal 3', with: ['via2'] },
  { id: 'm4', name: 'Metal 4', with: ['via3'] }, { id: 'm5', name: 'Metal 5', with: ['via4'] }, { id: 'pad', name: 'Pad openings', with: [] },
];
export const LIGHT = { x: -.12, y: .62, z: .95 };

/** How much brighter a picked layer stands without the pointer on it. Under the pointer it is 1. */
const PICKED = .66;
export class World {
  die: DieViewer;
  stack: CellStack | null = null;
  clock: ClockTree | null = null;
  cam: Camera = camera({});
  /** Where the camera should be now. The page decides. */
  goal: () => Camera = () => this.cam;
  /** How eagerly the camera follows: low for flights, high while a hand is on it. */
  rate = 10;
  private pace = 1;
  readonly want = Object.fromEntries(LAYERS.map((l) => [l, l === 'nwell' ? 0 : 1])) as Record<LayerName, number>;
  /** Pointer light, die coordinates -1 to 1. */
  light = { ...LIGHT };
  lens = { x: 0, y: 0, on: 0, r: 150 };
  private lensAt = { x: 0, y: 0, on: 0, t: 0, r: 0, deep: 0 };
  /** How large the lens may be at a place, in CSS pixels, its shadow already taken off. The page keeps it away from text and links. */
  lensRoom: (x: number, y: number) => number = () => Infinity;
  /** Whether there is anything to see there: not beside the die, and not where it is bare. */
  lensWorth: (x: number, y: number) => boolean = () => true;
  /** Whether the lens stands over the pads there. */
  lensDeep: (x: number, y: number) => boolean = () => false;
  /** Whether there is enough room for a lens worth looking through. */
  lensFits(x: number, y: number) { return this.lensRoom(x, y) >= this.lens.r * .42 && this.lensWorth(x, y); }
  /** Someone has flown to a part: the pale page comes in around the pool of light, at the pace of the flight, and goes with the way back. */
  hazy = false;
  /** Where the cursor has taken the light to in a flown view, and the same place as the light gets there. */
  led: { x: number; y: number } | null = null; ledAt = { x: 0, y: 0 };
  /** The pad ring is the subject: show its layers in full colour. */
  ring = false;
  /** The layer whose name is pointed at: it lights up a little, and what lies on top of it gives way. */
  lit: LayerName | null = null;
  clockOn = false; private clockTime = 0;
  /** The cell stack: what the page asks for. */
  cell = { alpha: 0, rise: 0, slab: 0, open: 0, only: -1, dieDim: 1 };
  private openAt = 0;
  private fades = new Float32Array(GROUPS.length).fill(1);
  focusOn = 0; private anim: { t: number; step: (t: number) => boolean } | null = null;
  onframe: (dt: number) => void = () => {};
  onclock: (ns: number | null) => void = () => {};
  running = false;
  /** Frame times while moving, ms. For the measurements. */
  readonly times: number[] = [];
  private last = 0; private late = 0; private size = { w: 1, h: 1, dpr: 1 };
  /** Something the page moves by itself is under way: keep drawing. */
  busy = false;
  /** On the way between sections: too fast for soft shadows to be seen, so they rest until the landing. */
  rush = false;
  /** Kinds of picture that go without soft shadows while moving. They fade back in at rest. */
  readonly lean = { far: false, apart: false, near: false, both: false, cells: false };
  private rich = 1;
  private readonly small: boolean;
  /** Share of the full resolution. Only a phone that cannot keep up goes below 1, one step at a time. */
  private sharp = 1; private behind = 0;
  /** Only the lens is wandering, nobody is touching anything: every second picture is enough, and keeps a phone cool. */
  lazy = false; private odd = false;
  private hidden = false; private kind: keyof World['lean'] = 'far';

  constructor(private readonly canvas: HTMLCanvasElement, private readonly base: string, private readonly phone: boolean) {
    this.die = new DieViewer(canvas, `${base}data/die.bin`, phone ? 2048 : 4096);
    // a graphics unit inside the processor: start from what one of them draws in 14 ms, instead of finding out by stuttering
    const gl = this.die.gl, ext = gl.getExtension('WEBGL_debug_renderer_info'); this.small = /intel|uhd|iris|mali|adreno|powervr|radeon\(tm\) graphics/i.test(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    this.die.onneeds = () => this.wake(); this.die.glow = 1.5; this.die.spot = .55;
    this.die.lens = { x: 0, y: 0, r: 0, size: this.lens.r, on: 0, deep: 0 };
    this.die.over = (v, w, h, dpr) => this.clock?.draw(v, this.cam.x, this.cam.y, w, h, dpr);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
  }

  /** The graphics memory is back after the system had taken it: everything in it has to be made again. */
  revive() {
    const old = this.die, v = new DieViewer(this.canvas, `${this.base}data/die.bin`, old.maskSize); v.onerror = old.onerror; v.onready = old.onready; old.retire(v); v.onneeds = () => this.wake();
    this.die = v; this.stack = null; this.clock = null; this.clockOn = false; v.resize(this.size.w, this.size.h, this.size.dpr); this.wake();
  }

  async loadRest(base: string) {
    const v = this.die, gl = v.gl, idle = () => new Promise<void>((r) => ('requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: 600 }) : setTimeout(r, 120)));
    await v.warm(idle); await idle(); const stack = await CellStack.load(gl, `${base}data/cells.json`); if (v !== this.die) return; this.stack = stack; this.wake(); await v.warm(idle, true); if (v !== this.die) return;
    await idle(); const clock = await ClockTree.load(gl, `${base}data/clock.bin`); if (v !== this.die) return; this.clock = clock; this.wake();
  }

  resize(w: number, h: number) {
    this.size = { w, h, dpr: Math.max(1, Math.min(devicePixelRatio || 1, 2) * this.sharp) };
    const px = w * h * this.size.dpr ** 2; if (this.small) for (const [k, m] of [['far', 1.6e6], ['apart', 1.3e6], ['near', 1e6], ['both', .68e6], ['cells', 1.5e6]] as const) this.lean[k] = px > m;
    this.die.resize(w, h, this.size.dpr); this.lens.r = Math.round(clamp(Math.min(w, h) * .17, 84, 168)); this.wake(); }
  wake() { if (!this.running && !this.hidden) { this.running = true; this.last = performance.now(); requestAnimationFrame(this.tick); } }
  /** Off screen: stop drawing. */
  sleep(on: boolean) { this.hidden = on; if (!on) this.wake(); else if (this.cut) this.paint(); }
  /** How much of the picture is still on the page, from below. While the cells leave it, only that part is drawn, and a bit more for a page that scrolls ahead. */
  private was: Camera = { ...this.cam }; private dimmed = 1; private weak: Partial<Record<string, boolean>> = {};
  left = Infinity; private cut = false; readonly steady = new Pace(() => this.die.gl);

  /** Start a flight: it gathers speed first, like something heavy. */
  fly(rate = 3.6) { this.rate = rate; this.pace = 0; this.wake(); }
  /** A hand or the scroll wheel is on it: follow closely. */
  follow(rate = 16) { this.rate = rate; if (this.pace < .3) this.pace = .3; this.wake(); }
  /** Back on screen after a while: start from the right picture, not from the one that was left. */
  arrive() { const s = this.stack, c = this.cell; this.cam = { ...this.goal() }; this.die.dim = this.die.there = c.dieDim; this.die.haze = +this.hazy; this.openAt = c.open; if (s) { s.alpha = c.alpha; s.rise = c.rise; s.slab = c.slab; s.spread(c.open); } }
  /** The chip and the cells. While both show, the cells come first, so the chip is not lit where they hide it. */
  private both(fine: (more: boolean) => boolean, over: boolean, part = Infinity) {
    const v = this.die, s = this.stack, on = !!s && s.alpha > 0, cells = (more: boolean) => s!.render(this.cam, v.canvas.width, v.canvas.height, this.size.dpr, fine(more), over, part);
    v.under = on; v.camera = this.cam; let drawn = false; v.veil = on && over ? (more, to, w, h) => (drawn = cells(more)) && s!.cover(to, w, h) : null; const more = v.render();
    if (on && v.ready && (drawn || cells(more))) s!.put(); this.cut = part < v.canvas.height; return more;
  }
  /** One picture, now. True if there is more to do. */
  paint() {
    return this.both(() => false, this.die.dim > .002);
  }
  copy(to: HTMLCanvasElement) { this.paint(); const c = this.die.canvas; if (to.width !== c.width || to.height !== c.height) { to.width = c.width; to.height = c.height; } const g = to.getContext('2d', { alpha: false }); g?.drawImage(c, 0, 0); return !!g; }
  jump() { this.cam = { ...this.goal() }; this.wake(); }

  setLayer(id: LayerName, on: boolean) { const s = SWITCHES.find((q) => q.id === id)!; for (const l of [s.id, ...s.with]) this.want[l] = +on; this.wake(); }
  hasLayer(id: LayerName) { return this.want[id] > 0; }

  get assembling() { return !!this.anim; }
  stopAssembly() { if (!this.anim) return; this.anim = null; for (const l of LAYERS) { this.die.drop[l] = 0; this.want[l] = l === 'nwell' ? 0 : 1; } this.wake(); }

  /** Build the chip upwards. Each layer comes down onto the ones below it and lands with a little weight. */
  assemble(named: (id: LayerName | null) => void) {
    const each = .58, lead = .5, order = SWITCHES, v = this.die; let last = -1;
    for (const l of LAYERS) { this.want[l] = 0; if (reduced.matches) v.show[l] = 0; }
    this.anim = { t: 0, step: (t) => {
      let busy = false;
      order.forEach((s, i) => {
        const k = clamp((t - lead - i * each) / (each * 1.7)), e = 1 - (1 - k) ** 3, land = k > .72 ? Math.sin((k - .72) / .28 * Math.PI) * .012 : 0;
        for (const l of [s.id, ...s.with]) { v.drop[l] = reduced.matches || k >= 1 ? 0 : (1 - e - land) * 620; if (k > 0) this.want[l] = 1; if (k <= 0) v.show[l] = Math.max(0, v.show[l] - .06); else v.show[l] = Math.max(v.show[l], clamp(k * 2.6)); }
        if (k > 0 && k < 1 && i > last) { last = i; named(s.id); } if (k < 1) busy = true;
      });
      if (!busy) named(null); return busy;
    } };
    this.wake();
  }

  playClock(on: boolean) { this.clockOn = on; if (on && this.clock) this.clockTime = reduced.matches ? this.clock.to : this.clock.from - 200; this.wake(); }

  private tick = (now: number) => {
    if (document.hidden || this.hidden) { this.running = false; return; }
    if (this.lazy && this.phone && (this.odd = !this.odd)) { requestAnimationFrame(this.tick); return; }
    if (!this.steady.due(now)) { requestAnimationFrame(this.tick); return; }
    const raw = now - this.last, dt = Math.min(.05, Math.max(0, raw / 1000)), v = this.die, still = reduced.matches; this.last = now;
    let moving = false; const near = (a: number, b: number, k: number, eps: number) => { if (Math.abs(b - a) < eps) return b; moving = true; return a + (b - a) * k; }, kk = (r: number) => (still ? 1 : 1 - Math.exp(-dt * r));
    this.onframe(dt); if (this.busy) moving = true;
    // camera
    const goal = this.goal(); this.pace = Math.min(1, this.pace + dt * 2.4);
    if (close(this.cam, goal)) this.cam = { ...goal }; else { this.cam = blend(this.cam, goal, kk(this.rate * this.pace)); moving = true; }
    // layers
    if (this.anim) { this.anim.t += dt; moving = true; if (!this.anim.step(this.anim.t)) this.anim = null; }
    for (const l of LAYERS) v.show[l] = near(v.show[l], this.want[l], kk(12), .004);
    { const s = this.lit && SWITCHES.find((q) => q.id === this.lit); LAYERS.forEach((l, i) => { const on = s && (l === s.id || s.with.includes(l)); v.lit[i] = near(v.lit[i], on ? 1 : 0, kk(10), .004); }); }
    // light and lens: the lens has a little more weight than the light
    v.light.x = near(v.light.x, this.light.x, kk(9), .002); v.light.y = near(v.light.y, this.light.y, kk(9), .002); v.light.z = near(v.light.z, this.light.z, kk(6), .002);
    if (this.led) { const a = this.ledAt; if (v.clear) { a.x = near(a.x, this.led.x, kk(9), .5); a.y = near(a.y, this.led.y, kk(9), .5); } else Object.assign(a, this.led); }
    v.clear = near(v.clear, +!!this.led, kk(6), .004);
    // It never reaches into the space it must leave free: there it gets smaller at once, and where too little is left it is gone in 150 ms.
    const L = this.lensAt, want = this.lens.on > 0 && this.lensFits(this.lens.x, this.lens.y);
    if (want && L.t <= 0) { L.x = this.lens.x; L.y = this.lens.y; L.r = this.lens.r; L.deep = +this.lensDeep(L.x, L.y); }
    if (want) { L.x = near(L.x, this.lens.x, kk(15), .1); L.y = near(L.y, this.lens.y, kk(15), .1); L.deep = near(L.deep, +this.lensDeep(L.x, L.y), kk(7), .004); }
    if (L.t > 0 || want) {
      const room = this.lensRoom(L.x, L.y), up = want && this.lensFits(L.x, L.y); L.t = still ? +up : clamp(L.t + (up ? dt / .26 : -dt / .15)); if (L.t !== +up) moving = true;
      const r = Math.min(this.lens.r, room); L.r = r < L.r ? r : near(L.r, r, kk(9), .2); L.on = L.t * L.t * (3 - 2 * L.t);
    }
    Object.assign(v.lens!, { x: L.x, y: L.y, on: L.on, deep: L.deep, r: Math.max(0, L.r) * (.55 + .45 * L.on), size: this.lens.r });
    // clock: the edge runs through once, then again after a rest
    const ck = this.clock; let dim = this.cell.dieDim;
    if (ck) {
      ck.on = near(ck.on, +this.clockOn, kk(7), .004);
      if (this.clockOn && !still) { this.clockTime += dt * 620; if (this.clockTime > ck.to + 500) this.clockTime = ck.from - 200; moving = true; }
      ck.now = still ? ck.to : this.clockTime; dim *= 1 - .74 * ck.on; if (ck.on > 0) this.onclock(this.clockOn ? clamp(ck.now, 0, ck.head.last_ps) / 1000 : null);
    }
    v.dim = near(v.dim, dim, kk(12), .003); v.there = near(v.there, this.cell.dieDim, kk(12), .003); v.quiet = near(v.quiet, this.ring ? .12 : 1, kk(4), .004); v.haze = near(v.haze, +this.hazy, kk(this.rate * this.pace), .002);
    if (v.focus) { v.focus.amount = near(v.focus.amount, this.focusOn, kk(10), .004); if (!v.focus.amount && !this.focusOn) v.focus = null; }
    // How far the picture moves from one frame to the next, about 300 px from its middle. A screen shows a thing that moves 3 px per picture as a smear of 3 px:
    // while pictures come late the chip may then have three quarters of its pixels in each direction, which is a loss of 1.3. Slower than 2, and at rest, it always has all of them.
    // Behind the cells it is only the background and fades out: two thirds do there, from half that speed on, and at any speed once it is nearly black.
    // In a menu flight, at more than 6 px per picture, half of them.
    { const a = this.was, b = this.cam, px = this.size.dpr * (Math.hypot(b.x - a.x, b.y - a.y) * b.scale + 300 * (Math.abs(Math.log(b.scale / a.scale)) + Math.abs(b.tilt - a.tilt) + Math.abs(b.turn - a.turn))) * Math.min(1, 14 / Math.max(7, raw)) + (this.kind === 'both' ? 60 * Math.abs(v.dim - this.dimmed) : 0); this.was = { ...b }; this.dimmed = v.dim;
      if (TIGHT && this.steady.strained && moving && !this.lazy) this.weak[this.kind] = this.weak.both = true; v.less = moving && !still && this.weak[this.kind] && (this.kind === 'both' ? px > (v.less < 1 ? 1 : 1.5) || v.dim < .12 : px > (v.less < 1 ? 2 : 3)) ? (this.rush && px > 6 ? .5 : this.kind === 'both' ? .66 : .75) : 1; }
    // cells
    const s = this.stack, c = this.cell;
    if (s) {
      s.alpha = near(s.alpha, c.alpha, kk(14), .003); s.rise = near(s.rise, c.rise, kk(12), .002); s.slab = near(s.slab, c.slab, kk(12), .003);
      this.openAt = near(this.openAt, c.open, kk(11), .0008); s.spread(this.openAt);
      GROUPS.forEach((_, i) => { this.fades[i] = near(this.fades[i], c.only < 0 || c.only === i ? 1 : .07, kk(10), .004); }); s.fade.set(this.fades);
      GROUPS.forEach((_, i) => { s.lit[i] = near(s.lit[i], s.hover === i ? 1 : c.only === i ? PICKED : 0, kk(10), .004); s.hot[i] = near(s.hot[i], +(s.hover === i), kk(10), .004); s.soft[i] = near(s.soft[i], c.only === i ? PICKED : 0, kk(10), .004); }); if (c.only >= 0) s.picked = c.only; s.glow = near(s.glow, c.only >= 0 ? 1 : 0, kk(8), .004);
    }
    // frames late for a while: go without soft shadows while moving. The resolution never drops.
    if (v.ready && moving && raw < 200 && !this.lazy) { if (this.times.length < 4000) this.times.push(raw); this.late = Math.max(0, this.late + (raw > 20.5 ? 1 : -.4)); if (this.late > 7) { this.late = 0; this.lean[this.kind] = true; }
      if (this.phone) { this.behind = Math.max(0, this.behind + (raw > 30 ? 1 : -.6)); if (this.behind > 24 && this.sharp > .65) { this.behind = 0; this.sharp = Math.max(.64, this.sharp * .8); this.resize(this.size.w, this.size.h); } } }
    this.kind = s && s.alpha > 0 ? (v.dim > .002 ? 'both' : 'cells') : v.stats.near > 0 ? 'near' : this.cam.gap > 0 ? 'apart' : 'far';
    const soft = this.rush || moving && this.lean[this.kind] ? 0 : 1; this.rich = still ? 1 : clamp(this.rich + Math.sign(soft - this.rich) * dt * (soft ? 4 : 9)); v.rich = this.rich; if (s) s.rich = this.rich; const settling = !moving && this.rich < 1;
    const more = this.both((more) => !moving && !more && !settling && this.size.dpr < 1.5, this.kind === 'both', moving && this.kind === 'cells' ? Math.ceil((this.left + 320) * this.size.dpr) : Infinity);
    this.steady.drawn(); this.drawn?.();
    if (moving || more || settling) requestAnimationFrame(this.tick); else this.running = false;
  };
  /** After each frame: move the labels that are pinned to the model. */
  drawn: (() => void) | null = null;
  get openNow() { return this.openAt; }
  get lensNow() { return this.lensAt; }
}
