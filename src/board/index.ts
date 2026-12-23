// The circuit board in the Grid ASIC section. The render is there first. When it comes near, the real model is loaded, drawn from the
// same camera in the same light and laid over it. Far away it is thrown out again. Without a good GPU the render simply stays.
import { glide, moves } from '../glass';
import { flight } from '../nav';
import { turned, type Turned } from '../orbit';
import { clamp, smooth } from '../camera';
import type { BoardView } from './view';

const PARTS: [string, string, string, string][] = [
  ['relay', 'Relay', 'Relay K1', 'opens to cut the power at this pole.'],
  ['teensy', 'Teensy', 'Teensy 4.0', 'samples voltage and both currents.'],
  ['radio', 'Radio', 'Ra-02 radio', 'talks to the other poles by LoRa.'],
  ['fuse', 'Fuse', 'Fuse F2', 'a slow 2.5 A fuse in the line.'],
  ['sensors', 'Current sensors', 'Sensor terminals', 'line and neutral current sensors.'],
];
const CAMERA = Math.asin(.45399);                            // how far the render's camera stands above the board
const HIGH = .82;                                            // and how high above it a chosen part is looked at
const calm = matchMedia('(prefers-reduced-motion:reduce)');

export function board(base: string) {
  const fig = document.querySelector<HTMLElement>('.photo.board')!, stage = fig.querySelector<HTMLElement>('.bench')!, list = fig.querySelector<HTMLElement>('.parts')!, line = fig.querySelector<HTMLElement>('.says')!, reset = fig.querySelector<HTMLButtonElement>('.back')!;
  const net = (navigator as { connection?: { saveData?: boolean } }).connection, small = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4 || (navigator.hardwareConcurrency || 8) < 4;
  if (net?.saveData || small || document.documentElement.classList.contains('flat')) { list.remove(); line.remove(); return; }

  let near = false, lost = 0, view: BoardView | null = null, box: HTMLElement | null = null, canvas: HTMLCanvasElement | null = null, stop: AbortController | null = null, seen = false, failed = false, run = 0, last = 0, rate = 9, since = 0, start = 0, sharp = 1, slow = 0, frames = 0, chosen = '', size = { w: 1, h: 1, top: 0 };
  const still = () => calm.matches, wake = () => { if (!run && view && seen) { last = performance.now(); run = requestAnimationFrame(frame); } };
  const world: Turned = { cam: { x: 0, y: 0, z: 0, scale: 1, tilt: 0, turn: 0, gap: 0, ox: 0, oy: 0, vh: 1, tone: 1 } as Turned['cam'], busy: false, follow: (r = 9) => { rate = r; wake(); }, wake };
  const orbit = turned({ world, still, frame: () => size, fade: () => { Object.assign(world.cam, { turn: 0, tilt: 0, ox: 0, oy: 0 }); wake(); }, changed: () => {} });

  /** The page turns it a little: straight on, as in the render, when it was swapped in. */
  const planned = () => { const at = (size.top - scrollY + size.h / 2) / innerHeight; return still() ? 0 : clamp(.5 - at, -.75, .75) * .62; };
  function frame(now: number) {
    run = 0; const v = view, c = world.cam; if (!v || !canvas) return; const dt = clamp((now - last) / 1000, .001, .05); const late = now - last; if (frames > 3 && late > (sharp > .6 ? 36 : 62)) slow++; else slow = Math.max(0, slow - .5); frames++; last = now; orbit.step(dt);
    const k = still() ? 0 : smooth((now - since) / 1600), turn = (planned() - start * (1 - k)) * (since ? 1 : 0), to = orbit.on({ ...c, turn, tilt: 0, ox: 0, oy: 0 }, 1), q = still() ? 1 : 1 - Math.exp(-dt * rate); let busy = world.busy || k < 1 && since > 0;
    for (const n of ['turn', 'tilt', 'ox', 'oy'] as const) { const d = to[n] - c[n]; c[n] += d * q; if (Math.abs(d) > (n[0] === 'o' ? .2 : .0004)) busy = true; else c[n] = to[n]; }
    const box3 = chosen ? v.head.boxes[chosen] : null, g = box3 && !orbit.going && (v.pick === box3 || !v.pick) ? 1 : 0; if (g) v.pick = box3; v.glow += (g - v.glow) * (still() ? 1 : 1 - Math.exp(-dt * 9)); if (Math.abs(g - v.glow) > .01) busy = true; else { v.glow = g; if (!g) { v.pick = null; if (box3 && !orbit.going) busy = true; } }
    v.turn = c.turn; v.tilt = -c.tilt; v.shift = [c.ox / size.w * 2, -c.oy / size.h * 2]; v.fit_(size.w / size.h); v.draw(); if (reset.classList.contains('on') !== orbit.off) reset.classList.toggle('on', orbit.off);
    // a GPU that cannot keep up gets fewer pixels, then the render back
    if (slow > 18) { slow = 0; frames = 0; if (sharp > .6) { sharp *= .7; measure(); } else { failed = true; drop(); return; } }
    if (busy) { moves(); run = requestAnimationFrame(frame); } else { rate = 9; frames = 0; }
  }
  function measure() { const r = stage.getBoundingClientRect(); size = { w: r.width, h: r.height, top: r.top + scrollY }; if (!canvas || !view) return; const d = Math.min(devicePixelRatio || 1, 2, 1800 / r.width) * sharp, w = Math.round(r.width * d), h = Math.round(r.height * d); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } wake(); }

  async function load() {
    if (view || stop || failed) return; const s = stop = new AbortController();
    try {
      while (flight.on) { await new Promise((r) => setTimeout(r, 120)); if (s.signal.aborted) return; }                  // a move across the page keeps its frames
      const b = document.createElement('div'), c = document.createElement('canvas'); b.className = 'model'; c.tabIndex = 0; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'My circuit board in 3D. Turn it with the arrow keys. The buttons below name its main parts.'); b.append(c);
      const { BoardView } = await import('./view'), v = await BoardView.load(c, base, s.signal, () => flight.on); if (s.signal.aborted) { v.free(); return; }
      box = b; canvas = c; view = v; sharp = 1; orbit.clear(); Object.assign(world.cam, { turn: 0, tilt: 0, ox: 0, oy: 0 }); since = 0; controls(c); stage.insertBefore(b, reset); measure(); v.draw();
      c.addEventListener('webglcontextlost', () => { if (view === v) { drop(); failed = ++lost > 3; setTimeout(again, 600); } });
      requestAnimationFrame(() => requestAnimationFrame(() => { if (view !== v) return; fig.classList.add('is-live'); b.classList.add('on'); setTimeout(() => { if (view !== v) return; since = performance.now(); start = planned(); wake(); }, still() ? 0 : 650); }));
    } catch (e) { if (!s.signal.aborted) { failed = true; if (import.meta.env.DEV) console.error(e); fig.classList.remove('is-live'); } } finally { if (stop === s && !view) stop = null; }
  }
  /** A phone took the graphics away while another app was in front. The render stood in: load the model again once somebody looks. */
  const again = () => { if (near && !document.hidden) void load(); }; document.addEventListener('visibilitychange', again);
  function drop() { stop?.abort(); stop = null; cancelAnimationFrame(run); run = 0; if (!view) return; const v = view; view = null; choose(''); fig.classList.remove('is-live'); reset.classList.remove('on'); box?.remove(); box = canvas = null; v.free(); }

  function choose(id: string) {
    chosen = id && id !== chosen ? id : ''; const p = PARTS.find((q) => q[0] === chosen); for (const b of list.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.part === chosen)); pill.mark(list.querySelector<HTMLElement>('[aria-pressed=true]'));
    line.textContent = ''; if (p) { const b = document.createElement('b'); b.textContent = p[2]; line.append(b, `: ${p[3]}`); if (view) { const [turn, tilt] = view.towards(p[0], HIGH - CAMERA); orbit.face(turn - planned() + start * (since ? 0 : 1), tilt); } } wake();
  }
  for (const [id, name] of PARTS) { const b = document.createElement('button'), t = document.createElement('span'); b.type = 'button'; b.dataset.part = id; b.setAttribute('aria-pressed', 'false'); t.textContent = name; b.append(t); b.onclick = () => choose(id); list.append(b); }
  const pill = glide(list, [...list.querySelectorAll('button')]);
  reset.onclick = () => { orbit.release(); choose(''); canvas?.focus({ preventScroll: true }); wake(); };

  // ---- the same hands as on the chip: left, middle or Ctrl + left turns, right or Shift moves, one finger sideways turns, two fingers do both
  function controls(c: HTMLCanvasElement) {
    const pts = new Map<number, { x: number; y: number }>(); let down = { x: 0, y: 0, t: 0, moved: false }, way = '', slide = false, mid = { x: 0, y: 0, a: 0 }, pasted = -1e9;
    const at = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }, hold = () => orbit.grab(CAMERA - world.cam.tilt), two = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, a: Math.atan2(b.y - a.y, b.x - a.x) }; };
    c.addEventListener('pointerdown', (e) => { const p = at(e); pts.set(e.pointerId, p); if (pts.size === 1) down = { ...p, t: performance.now(), moved: false }; else { down.moved = true; mid = two(); } if (e.pointerType === 'mouse' || pts.size > 1) c.setPointerCapture(e.pointerId); slide = e.pointerType === 'mouse' && (e.shiftKey || e.button === 2); way = ''; hold(); });
    c.addEventListener('pointermove', (e) => {
      const q = at(e), p = pts.get(e.pointerId); if (!p) { if (view && e.pointerType === 'mouse') c.classList.toggle('part', !!view.hit(q.x / size.w, q.y / size.h)); return; } pts.set(e.pointerId, q);
      if (pts.size === 2) { const m = two(); let a = m.a - mid.a; if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; orbit.turn(m.x - mid.x - (Math.abs(a) < .4 ? a / orbit.SPEED : 0), m.y - mid.y); mid = m; return; }
      if (Math.hypot(q.x - down.x, q.y - down.y) > (e.pointerType === 'mouse' ? 4 : 9)) down.moved = true; if (!down.moved) return; if (e.pointerType !== 'mouse') { way ||= Math.abs(q.x - down.x) > Math.abs(q.y - down.y) ? 'turn' : 'page'; if (way === 'page') return; }
      c.classList.add('held'); if (slide) orbit.pan(q.x - p.x, q.y - p.y); else orbit.turn(q.x - p.x, q.y - p.y);
    });
    const up = (e: PointerEvent) => { const had = pts.delete(e.pointerId), q = at(e); if (!pts.size) { c.classList.remove('held'); if (had) orbit.drop(down.moved && !slide && e.type !== 'pointercancel'); } if (!had || e.type === 'pointercancel' || down.moved || e.button > 0 || performance.now() - down.t > 600 || !view) return; const id = view.hit(q.x / size.w, q.y / size.h); if (id !== chosen) choose(id ?? ''); };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('contextmenu', (e) => { if (e.ctrlKey || down.moved) e.preventDefault(); });
    for (const n of ['mousedown', 'mouseup', 'auxclick'] as const) c.addEventListener(n, (e) => { if (e.button === 1) { e.preventDefault(); pasted = e.timeStamp; } }); c.addEventListener('paste', (e) => { if (e.timeStamp - pasted < 400) e.preventDefault(); });
    for (const n of ['touchstart', 'touchmove'] as const) c.addEventListener(n, (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
    c.addEventListener('keydown', (e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; if (d && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); if (e.shiftKey) orbit.pan(d[0] * size.w * .08, d[1] * size.h * .08); else { hold(); orbit.turn(d[0] * 28, d[1] * 24, 11); orbit.drop(false); } } else if (e.key === 'Escape' && (orbit.off || chosen)) { orbit.release(); choose(''); } });
  }

  new IntersectionObserver((es) => { near = es[es.length - 1].isIntersecting; if (near) load(); else if (!view) stop?.abort(); }, { rootMargin: '80% 0px' }).observe(stage);
  new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; if (seen) { measure(); wake(); } }, { rootMargin: '4% 0px' }).observe(stage);
  addEventListener('scroll', () => { if (view && Math.abs(size.top + size.h / 2 - scrollY - innerHeight / 2) > innerHeight * 2.5) drop(); if (seen && view) { if (orbit.off && Math.abs(scrollY - orbit.from) > innerHeight * .9) orbit.release(); wake(); } }, { passive: true }); new ResizeObserver(measure).observe(stage); calm.addEventListener('change', wake);
  if (import.meta.env.DEV) Object.assign(window, { pcb: { orbit, world, get view() { return view; }, get size() { return size; }, drop } });
}
