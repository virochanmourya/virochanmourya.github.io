// The circuit board in the Grid ASIC section. The render is there first. When it comes near, the real model is loaded, drawn from the
// same camera in the same light and laid over it. Far away it is thrown out again. Without a good GPU the render simply stays.
import { TIGHT } from '../pace';
import { glide, moves } from '../glass';
import { flight } from '../nav';
import { turned, type Turned } from '../orbit';
import { clamp, smooth } from '../camera';
import { guard, rotor, wants } from '../touch';
import { phone, theme } from '../theme';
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
const SECONDS = 1.4;                                         // to a part, from part to part, and back
/** The page turns the board by this much at most, either way. */
const SWAY = .75 * .62;
/** Turned this far by hand or by a choice (radians), the picture uses all the room around its box. */
const OPENS = .22;
/** The page turns it by about this much while the board is well in view. */
const LEANS = .3;
/** From any place, at any speed and any change of it (`v`, `a`), to rest at another. */
interface Move { t: number; secs: number; from: number[]; v: number[]; a: number[]; to: number[] }
/** Turn, tilt, sideways, up and down, and how far the board is lifted: one movement, so all of them start and end together. `arc`, `dash`: how much higher it is on the way and in the first moment, only as far as a corner would come too low otherwise. From the render to a part and back the arc is so small that the height still goes one way only (`level` in view.ts); after a hand has turned it, it may be more. `dash` is for a board that still runs on. */
interface Trip extends Move { arc: number; dash: number; glow: number; hush: number; part: string; home: boolean }
const ease = (x: number) => x * x * x * (10 - 15 * x + 6 * x * x);
/** The speed there is at the start runs out within STOPS seconds. Over that lies the way from where it would end to the goal, always with the same easing. So nothing jumps, nothing shoots past its goal, and it turns round only if it was going the other way. */
const STOPS = .35;
const halt = (d: number, v: number, a: number): [number, number] => { let s = a * v < 0 ? Math.min(STOPS, -2.9 * v / a) : STOPS; const way = () => v * s / 2 + a * s * s / 12; if (way() * d > 0 && Math.abs(way()) > Math.abs(d)) s = Math.max(.06, 2 * d / (v / 2 + Math.sign(v || a) * Math.sqrt(Math.max(0, v * v / 4 + a * d / 3)))); return [s, way()]; };
const along = (m: Move, t = m.t) => t >= m.secs ? [...m.to] : m.from.map((p, i) => { const d = m.to[i] - p, v = m.v[i], a = m.a[i], [s, way] = v || a ? halt(d, v, a) : [1, 0], x = clamp(t / s), w = v * s, q = a * s * s; return p + x * (w + x * (q / 2 + x * (-w - q / 1.5 + x * (w / 2 + q / 4)))) + (d - way) * ease(t / m.secs); });
/** 0 at both ends, 1 in the middle of a movement, and 1 a quarter of a second after its start. */
const swell = (m: Move, t: number) => { const s = ease(clamp(t / m.secs)); return 4 * s * (1 - s); }, surge = (t: number) => { const x = clamp(t / .6); return x * x * (1 - x) ** 3 / .03456; };
/** Where a trip is, with its arc. */
const placed = (m: Trip, t = m.t) => { const p = along(m, t); p[4] += m.arc * swell(m, t) + m.dash * surge(t); return p; };
/** The pull of the spring that moves the camera away and back, per second. It never swings over. After .8 s it has done 99 % of its way, and so has the turn that runs on after a throw (orbit.ts): the two settle as one movement. */
const PULL = 8;
const calm = matchMedia('(prefers-reduced-motion:reduce)');

export function board(base: string) {
  const fig = document.querySelector<HTMLElement>('.photo.board')!, stage = fig.querySelector<HTMLElement>('.bench')!, list = fig.querySelector<HTMLElement>('.parts')!, line = fig.querySelector<HTMLElement>('.says')!, reset = fig.querySelector<HTMLButtonElement>('.back')!, turns = fig.querySelector<HTMLButtonElement>('.turns')!;
  const net = (navigator as { connection?: { saveData?: boolean } }).connection, small = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4 || (navigator.hardwareConcurrency || 8) < 4;
  if (net?.saveData || small || document.documentElement.classList.contains('flat')) { list.remove(); line.remove(); return; }

  let near = false, lost = 0, tries = 0, view: BoardView | null = null, box: HTMLElement | null = null, canvas: HTMLCanvasElement | null = null, stop: AbortController | null = null, seen = false, failed = false, run = 0, last = 0, rate = 9, since = 0, start = 0, sharp = 1, slow = 0, frames = 0, chosen = '', trip: Trip | null = null, lead = 0, less = 1, weak = false, scrolledTo = 0, pace = [0, 0, 0, 0], size = { w: 1, h: 1, top: 0 };
  const still = () => calm.matches, wake = () => { if (!run && view && seen) { last = performance.now(); run = requestAnimationFrame(frame); } };
  const world: Turned = { cam: { x: 0, y: 0, z: 0, scale: 1, tilt: 0, turn: 0, gap: 0, ox: 0, oy: 0, vh: 1, tone: 1 } as Turned['cam'], busy: false, follow: (r = 9) => { rate = r; wake(); }, wake };
  const orbit = turned({ world, still, frame: () => size, fade: () => { Object.assign(world.cam, { turn: 0, tilt: 0, ox: 0, oy: 0 }); wake(); }, changed: () => {} });

  /** How far the camera stands back, and how fast that changes. There are two places: the size of the render, and further away while a hand turns it (view.ts). It goes to the second when a turn begins, and back in the moment the hand or the last finger lets go, while the board still runs on.
   *  A hand moves it with a spring (`pull`), which only gets another goal and keeps its speed. Parts, Reset and the first moment are movements of a fixed length (`stand`). Each takes over from the other at the speed there is. */
  let away = 0, speed = 0, sprung = false, fits: [number, number] = [0, 0], tall = 1, shape = 0, hides = false, tidy = false, stood = -1, step: Move | null = null;
  function stand(which: 0 | 1, secs: number) {
    stood = which; const to = fits[which]; if (step ? step.to[0] === to : away === to && !speed) return; sprung = false; if (still()) { step = null; away = to; speed = 0; return; }
    step = { t: 0, secs, from: [away], to: [to], v: [speed], a: [0] };
  }
  /** How far the board is lifted (view.ts). `lifted`: given by a movement, and it stays there afterwards. All parts have the same height, `level`. null: by the rule for a hand. `climb`: how fast it goes up at the moment. `loose`: a hand has begun to turn it, and within half a second its rule takes over, 0 to 1. */
  let lifted: number | null = null, level = 0, climb = 0, loose = 0, shaped = '';
  function pull(which: 0 | 1) { if (still()) { stand(which, 0); return; } if (stood === which) return; stood = which; step = null; sprung = true; wake(); }
  /** The hand is off, or the last key: on the way back in the same moment. */
  const free = () => { tidy = true; if (stood === 1) pull(0); };
  /** The size of the render, or a little further away if the board would be cut off on its way to where the turn runs out. Asked ahead of the turn, so the spring is there in time. */
  function home() { const v = view!, a = world.cam, b = orbit.rests; let to = fits[0]; for (let i = 0; i <= 8; i++) { const k = i / 8; to = v.clears(a.turn + (lead + b.turn - a.turn) * k, -(a.tilt + (b.tilt - a.tilt) * k), to, open([a.turn - lead + (b.turn - a.turn + lead) * k, a.tilt + (b.tilt - a.tilt) * k])); } return to; }
  /** The page turns it a little: straight on, as in the render, when it was swapped in. */
  const planned = () => { const at = (size.top - scrollY + size.h / 2) / innerHeight; return still() ? 0 : clamp(.5 - at, -.75, .75) * .62; };
  function frame(now: number) {
    run = 0; const v = view, c = world.cam; if (!v || !canvas) return; if (!v.steady.due(now)) { run = requestAnimationFrame(frame); return; } const dt = clamp((now - last) / 1000, .001, .05); const late = now - last; if (frames > 3 && late > (sharp > .6 ? 36 : 62)) slow++; else slow = Math.max(0, slow - .5); frames++; last = now; orbit.step(dt);
    const k = still() ? 0 : smooth((now - since) / 1600), turn = (planned() - start * (1 - k)) * (since ? 1 : 0), to = orbit.on({ ...c, turn, tilt: 0, ox: 0, oy: 0 }, 1), q = still() ? 1 : 1 - Math.exp(-dt * rate), was = pose(), low = v.raised, secs = clamp(late / 1000, .001, .1); let busy = world.busy || k < 1 && since > 0;
    if (trip) {
      // the page may still turn the board a little meanwhile: `lead` follows that, the rest is the movement itself
      busy = true; trip.t += secs; const [a, b, x, y, up] = placed(trip); lifted = up; lead += (turn - lead) * q; Object.assign(orbit.at, { turn: a, tilt: b, x, y }); Object.assign(c, { turn: lead + a, tilt: b, ox: x, oy: y });
    } else { lead = turn; for (const n of ['turn', 'tilt', 'ox', 'oy'] as const) { const d = to[n] - c[n]; c[n] += d * q; if (Math.abs(d) > (n[0] === 'o' ? .2 : .0004)) busy = true; else c[n] = to[n]; } }
    // the old part gives its light back in the first third of the way, the new one gets it in the last
    const box3 = chosen ? v.head.boxes[chosen] : null, x = trip ? clamp(trip.t / SECONDS) * 3 : 3;
    if (trip && x < 2) { v.glow = trip.glow * (1 - smooth(x)); if (!v.glow) v.pick = null; } else if (trip && box3) { v.pick = box3; v.glow = smooth(x - 2); }
    else { const g = box3 && (v.pick === box3 || !v.pick) ? 1 : 0; if (g) v.pick = box3; v.glow += (g - v.glow) * (still() ? 1 : 1 - Math.exp(-dt * 7)); if (Math.abs(g - v.glow) > .01) busy = true; else { v.glow = g; if (!g) { v.pick = null; if (box3) busy = true; } } }
    // in dark the others go down with the first part that is chosen, stay down from part to part, and come back when none is
    if (trip && trip.part === chosen) v.hush = chosen ? trip.hush + (1 - trip.hush) * smooth(x - 2) : trip.hush * (1 - smooth(x));
    else { const g = box3 ? 1 : 0; v.hush += (g - v.hush) * (still() ? 1 : 1 - Math.exp(-dt * 7)); if (Math.abs(g - v.hush) > .01) busy = true; else v.hush = g; }
    v.turn = c.turn; v.tilt = -c.tilt; v.open = open(pose()); v.shift = [c.ox / size.w * 2, -c.oy / size.h * 2];
    if (step) { step.t += secs; if (step.t >= step.secs) { away = step.to[0]; speed = 0; step = null; tidy = true; } else { const e = .004, at = (t: number) => along(step!, t)[0]; away = at(step.t); speed = (at(step.t + e) - at(step.t - e)) / 2 / e; busy = true; } }
    if (sprung) { const to = stood ? fits[1] : home(), d = away - to, w = speed + PULL * d, k = Math.exp(-PULL * secs); away = to + (d + w * secs) * k; speed = (speed - PULL * w * secs) * k; if (Math.abs(away - to) < 2e-4 && Math.abs(speed) < 3e-3 && (stood || !world.busy)) { away = to; speed = 0; sprung = false; tidy = !stood; } else busy = true; }
    // while the page scrolls faster than 3 px per picture, and pictures come late: see `less` in world.ts
    { const px = Math.abs(scrollY - scrolledTo) * (devicePixelRatio || 1) * Math.min(1, 14 / Math.max(7, late)); scrolledTo = scrollY; if (TIGHT && v.steady.strained) weak = true; less = weak && !still() && px > (less < 1 ? 2 : 3) ? .75 : 1; if (less < 1) busy = true; }
    // a hand has stopped a movement: what speed the height had runs out
    if (!trip && !loose && lifted !== null && climb) { lifted += climb * secs; climb *= Math.exp(-20 * secs); if (Math.abs(climb) < .004) climb = 0; else busy = true; }
    if (loose) { loose += secs / .5; if (loose >= 1) { loose = 0; lifted = null; } else busy = true; }
    v.height = lifted; v.firm = 1 - ease(loose); v.away = away; { const n = v.needs(); if (n > v.up + 1e-4) room(n + .1, true); else if (!phone.matches && !busy && !orbit.held && (tidy || !orbit.off)) { room(n, true); tidy = false; } } v.draw(less); clear(v.top * size.h); v.steady.drawn(); pace = pose().map((p, i) => (p - was[i]) / dt); if (trip || lifted === null || loose) climb = (v.raised - low) / secs; if (trip && trip.t >= SECONDS) { if (trip.home) lifted = null; trip = null; climb = 0; }
    const off = orbit.off && !trip?.home; if (reset.classList.contains('on') !== off) reset.classList.toggle('on', off);
    // a GPU that cannot keep up gets fewer pixels, then the render back
    if (slow > 18) { slow = 0; frames = 0; if (sharp > .6) { sharp *= .7; measure(); } else { failed = true; drop(); return; } }
    if (busy) { moves(); run = requestAnimationFrame(frame); } else { rate = 9; frames = climb = 0; }
  }
  /** The last words of the section above step aside while the board stands so high that it would cover them. */
  const words = [...document.querySelectorAll<HTMLElement>('.stage :is(.hint,.hold,.scale)')];
  function clear(top: number) { let on = false; if (top < -40) { const r = stage.getBoundingClientRect(); on = words.some((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.right > r.left && q.left < r.right && q.top < r.top && q.bottom > r.top + top - 10; }); } if (on !== hides) { hides = on; document.documentElement.classList.toggle('under-board', on); } }
  /** Turned by hand or by a choice, 0 to 1. Whole turns do not count. */
  const open = (at: number[]) => { const [a, b] = at.map((p) => Math.abs(p - Math.round(p / (2 * Math.PI)) * 2 * Math.PI)); return smooth(clamp(Math.max(a, b) / OPENS)); };
  /** The picture grows upwards only as far as the board needs, in few steps, because every pixel of it costs time, also an empty one. A hand gets all of it at once, before anything moves, so nothing changes while the board turns or zooms. A phone has all of it from the start: a new size costs it a picture just when the finger begins to turn, the height itself next to nothing.
   *  A new size empties the picture, so it is drawn again in the same moment, unless that comes anyway (`soon`). */
  function room(up: number, soon = false) {
    const v = view, c = canvas; if (!v || !c) return; const px = Math.ceil(Math.min(up, v.most) * size.h), low = v.down * size.h, high = size.h + px + low, d = Math.min(devicePixelRatio || 1, 2, 1800 / size.w) * sharp, w = Math.round(size.w * d), h = Math.round(high * d);
    v.up = px / size.h; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.style.top = `${-px}px`; c.style.height = `${high}px`; if (!soon && box) v.draw(less); }
  }
  /** How it is turned by hand or by a choice, without what the page adds. */
  const pose = () => { const c = world.cam; return [c.turn - lead, c.tilt, c.ox, c.oy]; };
  /** To an angle, or home. Starts from where the board is and as fast as it is moving, and takes the shorter way round. */
  function travel(turn: number, tilt: number, home = false) {
    const v = view; if (!v) return; const m = trip, e = .004, a = m && placed(m, m.t - e), b = m && placed(m), d = m && placed(m, m.t + e), spun = world.busy, none = [0, 0, 0, 0]; orbit.yield(); trip = null; loose = 0;
    // the shorter way from where the speed it has would take it
    const from = [...pose(), v.raised], speeds = a && d ? d.map((p, i) => (p - a[i]) / 2 / e) : [...(spun ? pace : none), climb], turned = a && b && d ? d.map((p, i) => (p - 2 * b[i] + a[i]) / e / e) : [...none, 0], near = (g: number, i: number) => g + Math.round((from[i] + halt(0, speeds[i], turned[i])[1] - g) / (2 * Math.PI)) * 2 * Math.PI, to = [near(turn, 0), near(tilt, 1), 0, 0, home ? 0 : level];
    stand(0, SECONDS);
    if (still()) { Object.assign(orbit.at, { turn: to[0], tilt: to[1], x: 0, y: 0 }); lifted = home ? null : level; climb = 0; wake(); return; }
    trip = { t: 0, secs: SECONDS, from, to, v: speeds, a: turned, arc: 0, dash: 0, glow: v.glow, hush: v.hush, part: chosen, home }; lifted = from[4]; bow(trip);
    let n = v.up; for (let i = 0; i <= 14; i++) { const q = placed(trip, i / 14 * SECONDS); n = Math.max(n, v.needs(lead + q[0], -q[1], fits[0], open(q), q[4])); } room(n); wake();
  }
  /** The whole way is looked at before it starts: the arc a trip needs so that no corner comes too low, or is cut off above. Between parts there is never one: `level` is right all the way round. */
  function bow(m: Trip) {
    const v = view!, miss = (t: number) => { const q = placed(m, t), [a, b] = v.span(lead + q[0], -q[1], step ? along(step, t)[0] : away); return [a - q[4], q[4] - b]; }, ends = [miss(0), miss(m.secs)];
    /** How much of a shape is needed between two moments. */
    const ask = (from: number, to: number, shape: (t: number) => number) => { let low = 0, high = 9; for (let t = from; t < to; t += .025) { const k = ease(t / m.secs), s = shape(t), [a, b] = miss(t).map((x, j) => x - Math.max(0, ends[0][j]) * (1 - k) - Math.max(0, ends[1][j]) * k); if (s < .1) continue; if (a > .001) low = Math.max(low, (a + .001) / s); high = Math.min(high, -b / s); } return Math.min(low, high); };
    const runs = m.v.some((q) => q); if (runs) m.dash = ask(.025, .35, surge); m.arc = ask(runs ? .3 : .025, m.secs, (t) => swell(m, t));
  }
  const goHome = () => { if (orbit.off && !trip?.home) travel(0, 0, true); };
  /** The words change over in place: the new ones come up while the old ones go. */
  function say(b: string, text: string) {
    const old = line.querySelector<HTMLElement>('span:not(.old)'); for (const e of line.querySelectorAll('.old')) e.remove(); if (old) { old.classList.add('old'); old.setAttribute('aria-hidden', 'true'); if (still()) old.remove(); else old.animate({ opacity: [getComputedStyle(old).opacity, 0] }, { duration: 300, easing: 'linear', fill: 'forwards' }).onfinish = () => old.remove(); }
    if (!b) return; const e = document.createElement('span'), n = document.createElement('b'); n.textContent = b; e.append(n, `: ${text}`); line.append(e); if (!still()) e.animate({ opacity: [0, 1] }, { duration: 300, delay: old ? 60 : 0, easing: 'linear', fill: 'backwards' });
  }
  function measure() { const r = stage.getBoundingClientRect(); size = { w: r.width, h: r.height, top: r.top + scrollY }; if (!canvas || !view) return; const f = +(r.width / r.height).toFixed(2); if (f !== shape) { shape = f; ({ fits, tall } = view.distances(f, SWAY)); if (stood >= 0) { step = null; sprung = false; speed = 0; away = fits[stood]; } }
    // the picture reaches as far up as the board needs, or to the words above it, and down to the buttons
    const p = fig.previousElementSibling!.getBoundingClientRect(), under = Math.max(0, Math.floor(list.getBoundingClientRect().top - r.bottom) - 2), low = Math.min(under, 4), up = Math.round(Math.min((tall + .11) * r.height - r.height - low, p.right > r.left && p.bottom <= r.top + 1 ? r.top - p.bottom - 4 : 1e4));
    view.most = up / r.height; view.down = under / r.height; view.floor = 1 - .035 + low / r.height; view.whole = phone.matches; view.aspect = r.width / r.height;
    { const key = [shape, view.most, view.floor].map((q) => q.toFixed(4)).join(), old = level; if (key !== shaped) { shaped = key; level = view.level(PARTS.map((q) => view!.towards(q[0], HIGH - CAMERA)), LEANS, fits[0]); if (trip) { if (!trip.home) trip.to[4] = level; } else if (lifted === old) view.height = lifted = level; } }
    room(phone.matches || orbit.held || sprung || stood === 1 ? view.most : view.needs()); wake(); }

  async function load() {
    if (view || stop || failed) return; const s = stop = new AbortController(), c = document.createElement('canvas');
    try {
      while (flight.on) { await new Promise((r) => setTimeout(r, 120)); if (s.signal.aborted) return; }                  // a move across the page keeps its frames
      const b = document.createElement('div'); b.className = 'model'; b.tabIndex = 0; b.setAttribute('role', 'img'); b.setAttribute('aria-label', 'My circuit board in 3D. Turn it with the arrow keys. The buttons below name its main parts.'); b.append(c);
      const { BoardView } = await import('./view'), v = await BoardView.load(c, base, s.signal, () => flight.on); if (s.signal.aborted) { v.free(); return; }
      box = b; canvas = c; view = v; sharp = 1; orbit.clear(); Object.assign(world.cam, { turn: 0, tilt: 0, ox: 0, oy: 0 }); since = lead = away = speed = tries = climb = 0; sprung = false; trip = step = lifted = null; loose = 0; shape = 0; shaped = ''; stood = -1; controls(b); stage.insertBefore(b, reset); measure(); v.draw();
      c.addEventListener('webglcontextlost', () => { if (view === v) { drop(); failed = ++lost > 3; setTimeout(again, 600); } });
      requestAnimationFrame(() => requestAnimationFrame(() => { if (view !== v) return; fig.classList.add('is-live'); b.classList.add('on'); setTimeout(() => { if (view !== v) return; since = performance.now(); start = planned(); stand(0, 1.6); wake(); }, still() ? 0 : 650); }));
    } catch (e) {
      // a phone loses its connection now and then: then once more, a little later. Without WebGL, or after some tries, the render stays
      c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      if (!s.signal.aborted) { if ((e as Error).message === 'no WebGL' || ++tries > 5) failed = true; else setTimeout(again, 1500 * tries); if (import.meta.env.DEV) console.error(e); fig.classList.remove('is-live'); } } finally { if (stop === s && !view) stop = null; }
  }
  /** A phone took the graphics away while another app was in front. The render stood in: load the model again once somebody looks. */
  const again = () => { if (near && !document.hidden) void load(); }; document.addEventListener('visibilitychange', again);
  function drop() { spinner.off(); stop?.abort(); stop = null; cancelAnimationFrame(run); run = 0; if (!view) return; const v = view; view = null; choose(''); fig.classList.remove('is-live'); reset.classList.remove('on'); clear(0); box?.remove(); box = canvas = null; v.free(); }

  function choose(id: string) {
    chosen = id && id !== chosen ? id : ''; const p = PARTS.find((q) => q[0] === chosen); for (const b of list.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.part === chosen)); pill.mark(list.querySelector<HTMLElement>('[aria-pressed=true]'));
    say(p?.[2] ?? '', p?.[3] ?? ''); if (p && view) { const [turn, tilt] = view.towards(p[0], HIGH - CAMERA); travel(turn - planned() + start * (since ? 0 : 1), tilt); } wake();
  }
  for (const [id, name] of PARTS) { const b = document.createElement('button'), t = document.createElement('span'); b.type = 'button'; b.dataset.part = id; b.setAttribute('aria-pressed', 'false'); t.textContent = name; b.append(t); b.onclick = () => choose(id); list.append(b); }
  const pill = glide(list, [...list.querySelectorAll('button')]);
  reset.onclick = () => { choose(''); goHome(); box?.focus({ preventScroll: true }); wake(); };

  /** Turned by hand: the first of it makes the camera step back. Not with reduced motion: there is room for it at its own size. */
  const spin = (dx: number, dy: number, rate?: number) => { if (lifted !== null && !loose) loose = 1e-6; orbit.turn(dx, dy, rate); if (!still()) pull(1); };
  const spinner = rotor(turns, '.turns,.back', () => box, () => true);
  // ---- the same hands as on the chip: left, middle or Ctrl + left turns, right or Shift moves, one finger sideways turns, two fingers do both
  function controls(c: HTMLElement) {
    const pts = new Map<number, { x: number; y: number }>(); let down = { x: 0, y: 0, t: 0, moved: false }, way = '', slide = false, mid = { x: 0, y: 0, a: 0 }, pasted = -1e9;
    const at = (e: { clientX: number; clientY: number }) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }, hold = () => { trip = null; orbit.grab(CAMERA - world.cam.tilt); if (view) room(view.most); }, keys = new Set<string>(), two = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, a: Math.atan2(b.y - a.y, b.x - a.x) }; };
    c.addEventListener('pointerdown', (e) => { const p = at(e); pts.set(e.pointerId, p); if (pts.size === 1) down = { ...p, t: performance.now(), moved: false }; else { down.moved = true; mid = two(); } if (e.pointerType === 'mouse' || pts.size > 1) c.setPointerCapture(e.pointerId); slide = e.pointerType === 'mouse' && (e.shiftKey || e.button === 2); way = pts.size > 1 || e.pointerType !== 'mouse' && spinner.on ? 'turn' : ''; hold(); });
    const lean = (q: { x: number; y: number }) => { if (pts.size === 1) way ||= wants(q.x - down.x, q.y - down.y); };
    c.addEventListener('pointermove', (e) => {
      const q = at(e), p = pts.get(e.pointerId); if (!p) { if (view && e.pointerType === 'mouse') c.classList.toggle('part', !!view.hit(q.x / size.w, q.y / size.h)); return; } pts.set(e.pointerId, q);
      if (pts.size === 2) { const m = two(); let a = m.a - mid.a; if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; spin(m.x - mid.x - (Math.abs(a) < .4 ? a / orbit.SPEED : 0), m.y - mid.y); mid = m; return; }
      if (e.pointerType !== 'mouse') lean(q); if (Math.hypot(q.x - down.x, q.y - down.y) > (e.pointerType === 'mouse' ? 4 : 9)) down.moved = true; if (!down.moved || way === 'page') return;
      c.classList.add('held'); if (slide) orbit.pan(q.x - p.x, q.y - p.y); else spin(q.x - p.x, q.y - p.y);
    });
    const up = (e: PointerEvent) => { const had = pts.delete(e.pointerId), q = at(e); if (!pts.size) { c.classList.remove('held'); if (had) { orbit.drop(down.moved && !slide && e.type !== 'pointercancel'); free(); } wake(); } if (!had || e.type === 'pointercancel' || down.moved || e.button > 0 || performance.now() - down.t > 600 || !view) return; const id = view.hit(q.x / size.w, q.y / size.h); if (id !== chosen) choose(id ?? ''); };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('contextmenu', (e) => { if (e.ctrlKey || down.moved) e.preventDefault(); });
    for (const n of ['mousedown', 'mouseup', 'auxclick'] as const) c.addEventListener(n, (e) => { if (e.button === 1) { e.preventDefault(); pasted = e.timeStamp; } }); c.addEventListener('paste', (e) => { if (e.timeStamp - pasted < 400) e.preventDefault(); });
    guard(c, (e) => { if (e.type === 'touchmove') lean(at(e.touches[0])); return way === 'turn'; });
    const lift = (e: KeyboardEvent | FocusEvent) => { if (!keys.size) return; if (e instanceof KeyboardEvent) keys.delete(e.key); else keys.clear(); if (!keys.size && !pts.size) { free(); wake(); } }; c.addEventListener('keyup', lift); c.addEventListener('blur', lift);
    c.addEventListener('keydown', (e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; if (d && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); if (e.shiftKey) orbit.pan(d[0] * size.w * .08, d[1] * size.h * .08); else { hold(); keys.add(e.key); spin(d[0] * 28, d[1] * 24, 11); orbit.drop(false); } } else if (e.key === 'Escape' && (orbit.off || chosen)) { choose(''); goHome(); } });
  }

  new IntersectionObserver((es) => { near = es[es.length - 1].isIntersecting; if (near) load(); else if (!view) stop?.abort(); }, { rootMargin: '80% 0px' }).observe(stage);
  new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; if (seen) { measure(); wake(); } }, { rootMargin: '4% 0px 50%' }).observe(stage);
  addEventListener('scroll', () => { if (view && Math.abs(size.top + size.h / 2 - scrollY - innerHeight / 2) > innerHeight * 2.5) drop(); if (seen && view) { if (orbit.off && Math.abs(scrollY - orbit.from) > innerHeight * .9) goHome(); wake(); } }, { passive: true }); new ResizeObserver(measure).observe(stage); calm.addEventListener('change', wake);
  theme.onset(() => { view?.draw(); wake(); });
  if (import.meta.env.DEV) Object.assign(window, { pcb: { orbit, world, get view() { return view; }, get size() { return size; }, get trip() { return trip; }, get fits() { return fits; }, get speed() { return speed; }, home, drop } });
}
