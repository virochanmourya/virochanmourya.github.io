// Links inside the page travel to their section. To a neighbour the page scrolls the whole way, one slow camera move through what lies between.
// The opening, the chip and its cells are one journey: every way between them is flown in one move. Farther away it would have to race,
// so the view dissolves into the new one instead.
// The wheel, a touch or a key stops either at once. Another link bends it towards the new place without a stop.
import { theme } from './theme';
import { clamp, mix, type Camera } from './camera';
import { current, PAGED } from './glass';

const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion:reduce)'), main = document.querySelector<HTMLElement>('main')!;
const texts = [document.querySelector<HTMLElement>('.scenes')!, ...main.children] as HTMLElement[], stops = ['top', 'die', 'cells', 'grid', 'coreaccel', 'skills', 'contact'].map((id) => document.getElementById(id)!);

/** What the 3D page tells the flight, and hears from it. */
export const flight = {
  on: false,
  /** Exact place, finer than whole pixels, while flying. */
  y: 0,
  /** The planned camera at a scroll position, if there is one. */
  view: null as ((y: number) => Camera) | null,
  /** Size of the model, 1 = as planned. A dissolve eases it back, and lets it come nearer again. */
  zoom: 1,
  /** On the journey the camera cuts the corners where one stage meets the next. This is how much of the way it averages, in pixels to each side. */
  soft: 0,
  begin: (_leap: boolean) => {}, moved: () => {}, end: () => {},
  /** Copies the scene as it is now. False: there is none. */
  snap: (_to: HTMLCanvasElement): boolean => false,
  /** The link to the cells: all layers, and assembled, whatever a hand has done to them. */
  fold: () => {},
  /** The page stands somewhere else now: draw that at once. */
  leapt: () => {},
};

const last = () => root.scrollHeight - innerHeight, limit = (y: number) => Math.max(0, Math.min(y, last()));
/** The cell scene starts empty. Its link goes on to where the stack stands assembled and Metal 5 is about to lift: scrolling on opens it. */
const goal = (e: HTMLElement) => {
  const inside = e.id === 'cells' && root.classList.contains('is-live') && !calm.matches ? (e.offsetHeight - innerHeight) * .22 : 0;
  return e.id === 'top' ? 0 : limit(e.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(e).scrollMarginTop) || 0) + inside);
};

// ---- the way: equal steps along it look equally large, whether the page moves or the camera zooms
let way: { y: number[]; s: number[] } = { y: [], s: [] }, surveyed = '';
function survey() {
  const n = 720, end = last(), key = [end, innerWidth, innerHeight, flight.view ? JSON.stringify([0, .3, .45, .6].map((k) => flight.view!(end * k))) : ''].join(); if (key === surveyed) return; surveyed = key; const y: number[] = []; let steps: number[] = [], was: Camera | null = null, sum = 0;
  for (let i = 0; i <= n; i++) {
    const at = end * i / n, c = flight.view?.(at) ?? null; let d = end / n / innerHeight * .55;
    if (c && was) d = Math.hypot(d, Math.log(c.scale / was.scale) * .62, (c.tilt - was.tilt) * .9, (c.turn - was.turn) * .9);
    y.push(at); steps.push(d); was = c;
  }
  // no sudden change where one kind of movement hands over to the next: averaged three times over half a screen
  const r = Math.max(1, Math.round(innerHeight * .24 / (end / n))); steps[0] = steps[1];
  for (let k = 0; k < 3; k++) steps = steps.map((_, i) => { let v = 0; for (let j = -r; j <= r; j++) v += steps[Math.max(0, Math.min(n, i + j))]; return v / (2 * r + 1); });
  way = { y, s: steps.map((d, i) => (i ? sum += d : 0)) };
}
const look = (from: number[], to: number[], v: number) => { let a = 0, b = from.length - 1; if (v <= from[0]) return to[0]; if (v >= from[b]) return to[b]; while (b - a > 1) { const m = (a + b) >> 1; if (from[m] <= v) a = m; else b = m; } return to[a] + (to[b] - to[a]) * (v - from[a]) / (from[b] - from[a] || 1); };
/** 2.5 = half way between the third and the fourth section. */
const section = (y: number) => { const g = stops.map(goal); let i = 0; while (i < g.length - 2 && y >= g[i + 1]) i++; return i + Math.max(0, Math.min(1, (y - g[i]) / Math.max(1, g[i + 1] - g[i]))); };

// ---- one loop for both ways of travelling: `move` flies along the page, `hop` dissolves from one place to another
let settle = 0, anchored = 0, run = 0, tick = 0, pos = 0, speed = 0, push = 0, rising: Animation[] = [], landed = true, move: ((now: number) => boolean) | null = null;
const fade = (v: number) => { for (const e of texts) e.style.opacity = v > .995 ? '' : v.toFixed(3); };
const ease = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const loop = (now: number) => { run = requestAnimationFrame(loop); if (move && !move(now)) move = null; if (hop) hopStep(now); if (!move && !hop) rest(); };
/** While words glide into their place Firefox would take that for a change of the page and scroll along: a link to the end of the page would stop short of it. */
const anchor = (on: boolean) => { root.style.setProperty('overflow-anchor', on ? '' : 'none'); };
const go = () => { anchor(false); clearTimeout(anchored); if (!run) run = requestAnimationFrame(loop); };
function rest() { cancelAnimationFrame(run); run = 0; move = null; flight.on = false; flight.soft = 0; pos = speed = push = 0; fade(1); land(); flight.end(); place(); clearTimeout(anchored); anchored = window.setTimeout(anchor, 1400, true); clearTimeout(settle); settle = window.setTimeout(keep, 250); }

/** What a section shows, in pieces. */
const pieces = (e: HTMLElement) => [...e.querySelectorAll<HTMLElement>(e.id === 'top' ? '.who,.cap' : e.id === 'die' || e.id === 'cells' ? '.intro,.numbers,.now' : ':scope>:not(.cols,picture),:scope>picture>img,.cols>*')];
const seen = (p: HTMLElement) => { const r = p.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; };
/** The heading and what follows it wait out of sight, and rise once on arrival. What is already on screen stays. */
function wait(e: HTMLElement) {
  const out = (e.id === 'top' ? [...e.querySelectorAll<HTMLElement>('.who>*,.cap')] : pieces(e)).filter((p) => !seen(p) && p.tagName !== 'IMG');
  // Firefox: along with the page, not in its compositor (see --o in style.css)
  return out.map((p, i) => { if (PAGED) p.classList.add('rises'); const a = p.animate((PAGED ? [{ '--o': 0, '--up': '24px' }, { '--o': 1, '--up': '0px' }] : [{ opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }]) as Keyframe[], { duration: 900, delay: Math.min(i, 5) * 70, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }); if (PAGED) a.onfinish = a.oncancel = () => { if (p.getAnimations().every((q) => q === a || q.playState === 'finished' || q.playState === 'idle')) p.classList.remove('rises'); }; a.pause(); return a; });
}
const land = () => { if (landed) return; landed = true; root.classList.remove('flying'); for (const a of rising) a.play(); rising = []; };
/** The visitor takes over. A flight ends where it is. A dissolve that has not moved the page yet runs backwards, one that has finishes quickly. */
const stop = () => { if (hop) { move = null; hop.ebb = true; flight.on = false; } else if (run) rest(); };
/** Whether the page stands in the journey from the opening to the cells, with the scene still filling most of the screen. */
const aboard = (y: number) => y < main.getBoundingClientRect().top + scrollY - innerHeight / 2;
/** Seconds for a way inside the journey, sections as in `section`. From somewhere on the way it takes less, but never hurries. */
function trip(a: number, b: number) {
  const to = Math.round(b), full = to === 0 ? mix(1.8, 3.8, clamp(a - 1)) : to === 1 ? a > 1 ? 2.8 : 1.8 : a > 2 ? 2.3 : mix(3.8, 3.2, clamp(a));
  return Math.max(1.4, full * Math.sqrt(clamp(Math.abs(a - b))));
}
/** From rest to rest: a gentle start, a steady middle, a long soft landing. Way, speed and push, for a time from 0 to 1. */
const UP = .27, DOWN = .53, WHOLE = 1 - (UP + DOWN) / 2, sum = (k: number) => k ** 3 - k ** 4 / 2;
const glided = (x: number) => (x < UP ? [UP * sum(x / UP), ease(x / UP), 6 * (x / UP) * (1 - x / UP) / UP] : x < 1 - DOWN ? [x - UP / 2, 1, 0] : [WHOLE - DOWN * sum((1 - x) / DOWN), ease((1 - x) / DOWN), -6 * ((1 - x) / DOWN) * (1 - (1 - x) / DOWN) / DOWN]).map((v) => v / WHOLE);
const eager = (e: Element) => { for (const i of e.querySelectorAll('img')) { i.loading = 'eager'; } };

function fly(e: HTMLElement, to: number) {
  eager(e);
  if (calm.matches || !flight.view) return cut(to);
  if (Math.abs(to - scrollY) < 1.5 && !run) return;
  const at = move ? flight.y : scrollY;
  const joined = aboard(at) && aboard(to); if (!joined && (hop || Math.abs(section(to) - section(at)) > 1.4)) return leap(e, to);
  if (hop) hop.ebb = true;   // it was about to dissolve to somewhere else, or had just come from there: that ends while this one starts
  const going = !!move; for (const a of rising) a.cancel(); rising = wait(e); landed = false; survey();
  if (!going) { pos = look(way.y, way.s, at); speed = push = 0; }
  const goalS = look(way.y, way.s, to), T = joined ? trip(section(at), section(to)) : Math.max(2.3, Math.min(2.8, 1.9 + .4 * Math.abs(goalS - pos)));   // seconds
  // u runs from 1 to 0. Starts with the speed it already has, and comes to rest with no speed, no acceleration and no jerk
  const smooth = joined && !going, D = pos - goalS, W = -speed * T, Q = push * T * T, a = 15 * D - 5 * W + Q / 2, b = 6 * D - 2 * a - W, c = W + a - 5 * D; let t0 = going ? tick : 0, y0 = at, was = t0;
  current(e.id, T * .8); flight.on = true; flight.y = y0; root.classList.add('flying'); if (!going) flight.begin(false);
  // the time of the frame, not of this moment: even steps, even when the frame before was busy
  move = (now) => {
    if (!t0) t0 = was = now - 8; now = Math.max(now, was); const u = Math.max(0, 1 - (now - t0) / 1000 / T), p = u ** 4 * (a + b * u + c * u * u);
    pos = goalS + p; speed = -(u ** 3) * (4 * a + 5 * b * u + 6 * c * u * u) / T; push = u * u * (12 * a + 20 * b * u + 30 * c * u * u) / T / T;
    if (smooth) { const [s, v, f] = glided(1 - u); pos = goalS + D * (1 - s); speed = -D * v / T; push = -D * f / T / T; }
    const y = u ? look(way.s, way.y, pos) : to, rate = Math.abs(y - y0) / Math.max(8, now - was) * 1000 / innerHeight; y0 = y; tick = was = now; flight.y = y; flight.soft = joined ? Math.min(innerHeight * .36, Math.abs(y - at) * .6, Math.abs(to - y) * .6) : 0;
    scrollTo({ top: y, behavior: 'instant' }); flight.moved(); if (!hop) { fade(1 - .7 * ease(rate / 1.7)); if (u < .42) land(); }
    return u > 0;
  };
  go();
}

// ---- farther away: the view eases back and dissolves, the page moves while a picture of it stands in, and the new place glides in underneath
const JUMP = .22, GONE = .64, END = JUMP + 1.08;                  // seconds
interface Piece { p: HTMLElement; base: number; scene: boolean }
let hop: { e: HTMLElement; to: number; t: number; last: number; ebb: boolean; jumped: boolean; from: number; zoom: number; out: Piece[]; inn: Piece[]; ghosted: number } | null = null;
const stage = document.querySelector<HTMLElement>('.stage'), ghost = document.createElement('div'), film = document.createElement('canvas'); ghost.className = 'ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.append(film);
const wipe = (l: Piece[]) => { for (const { p } of l) { p.style.opacity = p.style.translate = p.style.scale = p.style.transformOrigin = ''; } };
const onStage = () => !!stage && stage.getBoundingClientRect().bottom > 0 && main.getBoundingClientRect().top > 0;
const gather = (l: HTMLElement[]) => l.filter(seen).map((p) => ({ p, base: +getComputedStyle(p).opacity || 1, scene: !main.contains(p) }));
/** Comes up quickly at first, so the two pictures overlap and it never gets dark in between. */
const appear = (s: number) => 1 - (1 - Math.max(0, Math.min(1, s / .42))) ** 2.2;
const everything = () => stops.flatMap(pieces);

function leap(e: HTMLElement, to: number) {
  current(e.id, .6); for (const i of e.querySelectorAll('img')) void i.decode().catch(() => {});
  if (hop && !hop.jumped) { Object.assign(hop, { e, to, ebb: false }); flight.on = true; if (!move) flight.y = scrollY; return; }
  for (const a of rising) a.cancel(); rising = []; landed = false; const was = hop, from = was ? appear(was.t - JUMP) : 1;
  if (was) wipe(was.out);
  const out = was ? was.inn : gather(everything()); if (!move) flight.y = scrollY; flight.on = true; root.classList.add('flying'); if (!was && !move) flight.begin(true);
  hop = { e, to, t: 0, last: 0, ebb: false, jumped: false, from, zoom: flight.zoom, out, inn: [], ghosted: 0 };
  for (const { p } of out) { const r = p.getBoundingClientRect(); p.style.transformOrigin = `${(innerWidth / 2 - r.left).toFixed()}px ${(innerHeight / 2 - r.top).toFixed()}px`; }
  go();
}
function hopStep(now: number) {
  const h = hop!, dt = h.last ? Math.min(.034, Math.max(0, (now - h.last) / 1000)) : .008; h.last = now;
  h.t += h.jumped ? dt * (h.ebb ? 3.2 : 1) : h.ebb ? -dt * 1.8 : dt;
  if (!h.jumped && h.t <= 0) { finish(); return; }
  if (!h.jumped && h.t >= JUMP) over(h);
  const gone = h.from * (1 - ease((h.t - .02) / (GONE - .02))), back = ease(h.t / .8), quick = h.from * (1 - ease(h.t / JUMP));
  for (const q of h.out) { q.p.style.opacity = ((q.scene ? quick : gone) * q.base).toFixed(3); q.p.style.scale = (1 - .05 * back).toFixed(4); }
  if (!h.jumped) { flight.zoom = h.zoom * (1 - .1 * back); if (stage) stage.style.opacity = gone.toFixed(3); if (!move) flight.moved(); return; }
  ghost.style.opacity = gone.toFixed(3); film.style.scale = ((1 - .1 * back) / h.ghosted).toFixed(4); if (gone <= .002 && ghost.isConnected) { ghost.remove(); wipe(h.out); h.out = []; }
  const s = h.t - JUMP, x = Math.min(1, s / (END - JUMP)), g = (1 - x) ** 3, shown = appear(s); flight.zoom = 1 - .07 * g; if (stage) stage.style.opacity = shown.toFixed(3);
  h.inn.forEach((q, i) => { const d = Math.min(i, 5) * .035, k = Math.min(1, Math.max(0, s - d) / (END - JUMP - .25)); q.p.style.opacity = (appear(s - d) * q.base).toFixed(3); q.p.style.translate = `0 ${(34 * (1 - k) ** 3).toFixed(2)}px`; });
  flight.moved(); if (s > .5 && !move) root.classList.remove('flying');
  if (x >= 1) finish();
}
/** The page moves. A picture of the scene stays in front of it, and text that was on screen keeps its place. */
function over(h: NonNullable<typeof hop>) {
  move = null; pos = speed = push = 0; fade(1); h.jumped = true; h.ghosted = 1 - .1 * ease(h.t / .8); const r = stage?.getBoundingClientRect();
  if (r && onStage() && flight.snap(film)) { Object.assign(ghost.style, { visibility: '', top: `${r.top}px`, height: `${r.height}px`, clipPath: `inset(0 0 ${Math.max(0, r.bottom - main.getBoundingClientRect().top)}px 0)`, opacity: '1' }); for (const e of ghost.querySelectorAll('.shade,.mist')) e.remove(); for (const e of stage!.querySelectorAll('.shade,.mist')) ghost.append(e.cloneNode()); document.body.append(ghost); }
  const old = h.out.filter((q) => !q.scene), was = old.map((q) => q.p.getBoundingClientRect().top); wipe(h.out.filter((q) => q.scene)); h.out = old;
  flight.y = h.to; flight.zoom = .93; scrollTo({ top: h.to, behavior: 'instant' }); flight.leapt();
  old.forEach((q, i) => { q.p.style.translate = `0 ${(was[i] - q.p.getBoundingClientRect().top).toFixed(1)}px`; });
  h.inn = gather(pieces(h.e).concat(everything()).filter((p, i, l) => l.indexOf(p) === i && !old.some((q) => q.p === p)));
}
// the picture that fades out is one of the old theme
theme.onset(() => { ghost.style.visibility = 'hidden'; });
function finish() { const h = hop!; hop = null; wipe(h.out); wipe(h.inn); ghost.remove(); if (stage) stage.style.opacity = ''; flight.zoom = 1; if (!move) rest(); }

/** Reduced motion: a short fade in place of the flight. */
function cut(to: number) {
  const all = [document.querySelector('.world')!, main], out = all.map((e) => e.animate({ opacity: [1, 0] }, { duration: 110, fill: 'forwards' }));
  out[0].onfinish = () => { scrollTo({ top: to, behavior: 'instant' }); for (const e of all) e.animate({ opacity: [0, 1] }, { duration: 190 }); for (const o of out) o.cancel(); };
}

// ---- links
const quiet = (t: EventTarget | null) => !!(t as Element | null)?.closest?.('.theme');   // the theme changes under way, nothing stops for it
const linkOf = (t: EventTarget | null) => (t as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]') ?? null;
addEventListener('wheel', stop, { passive: true }); addEventListener('touchstart', (e) => { if (!linkOf(e.target) && !quiet(e.target)) stop(); }, { passive: true });
addEventListener('pointerdown', (e) => { if (!linkOf(e.target) && !quiet(e.target)) stop(); }, { passive: true }); addEventListener('keydown', (e: KeyboardEvent) => { if (!(e.key === 'Enter' && linkOf(e.target)) && !quiet(e.target)) stop(); });
addEventListener('pointerover', (e) => { const a = linkOf(e.target), to = a && document.getElementById(a.hash.slice(1)); if (to) eager(to); }, { passive: true });

addEventListener('click', (ev: MouseEvent) => {
  const a = linkOf(ev.target), to = a && document.getElementById(a.hash.slice(1));
  if (!to || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
  ev.preventDefault();
  if (location.hash !== a.hash) { keep(); history.pushState(null, '', a.hash); }
  if (to.id === 'cells') flight.fold(); fly(to, goal(to)); to.tabIndex = -1; to.focus({ preventScroll: true });
});

// ---- mail links open the mail program as always, and leave the address on the clipboard for those who have none
const copied = document.createElement('p'); copied.className = 'copied'; copied.setAttribute('role', 'status'); document.body.append(copied); let copiedFor = 0;
addEventListener('click', async (e: MouseEvent) => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="mailto:"]'); if (!a) return; const r = a.getBoundingClientRect();
  try { await navigator.clipboard.writeText(a.href.slice(7).split('?')[0]); } catch { return; }          // not allowed here: say nothing, the mail program opens anyway
  copied.textContent = 'Email copied'; const w = copied.offsetWidth, h = copied.offsetHeight, up = r.top > h + 14;
  // after the last link of the row, where nothing is written. On a narrow screen above the link
  const row = (a.closest('nav')?.lastElementChild ?? a).getBoundingClientRect(), beside = row.right + 14 + w < innerWidth - 8 && Math.abs(row.top - r.top) < 12 && !a.closest('.topbar');
  copied.style.transform = beside ? `translate(${Math.round(row.right + 14)}px,${Math.round(r.top + (r.height - h) / 2)}px)` : `translate(${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px,${Math.round(up ? r.top - h - 6 : r.bottom + 6)}px)`;
  copied.classList.add('on'); clearTimeout(copiedFor); copiedFor = window.setTimeout(() => { copied.classList.remove('on'); }, 1900);
});

// ---- Back and Forward fly too. Each history entry remembers where the page stood.
history.scrollRestoration = 'manual';
let state: { y?: number; explore?: boolean } | null = history.state;
const keep = () => { clearTimeout(settle); history.replaceState(state = { ...history.state, y: Math.round(flight.on ? flight.y : scrollY) }, ''); };
addEventListener('scroll', () => { clearTimeout(settle); if (!flight.on) settle = window.setTimeout(keep, 250); }, { passive: true });
addEventListener('pagehide', () => { if (!flight.on) keep(); });
addEventListener('popstate', (e: PopStateEvent) => {
  clearTimeout(settle); const was = state; state = e.state; if (was?.explore && !state?.explore) return;
  const to = document.getElementById(location.hash.slice(1)) ?? stops[0], y = state?.y ?? goal(to); fly(stops[Math.round(section(limit(y)))] ?? to, limit(y));
});
{ const y = history.state?.y; if (y && performance.getEntriesByType('navigation').some((n) => (n as PerformanceNavigationTiming).type !== 'navigate')) { const go = () => scrollTo({ top: y, behavior: 'instant' }); go(); addEventListener('load', go, { once: true }); } }

// ---- back to top: up after the first screen, and out of the way while something to press lies under it
const up = document.querySelector<HTMLElement>('.up')!; let looked = 0;
/** In Contact, but on a phone held upright, it always stays: the links stand clear of it there, and the traces end before it (traces.ts). */
const contact = document.getElementById('contact')!, stays = (r: DOMRect) => contact.classList.contains('on-board') && contact.getBoundingClientRect().top < r.top;
function clear() {
  looked = 0; const r = up.getBoundingClientRect(), hit = [...document.querySelectorAll<Element>('main :is(a,button,[role=button],.chart,.model canvas),.names button,.panel :is(button,input),.hold,.scale')].some((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.left < r.right + 6 && q.right > r.left - 6 && q.top < r.bottom + 6 && q.bottom > r.top - 6 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); });
  up.classList.toggle('yield', hit && !stays(r));
}
/** Set while the words about the cells stand over the metal, before their section has come: they are what the menu marks. */
let early = false; export const spy = { set cells(on: boolean) { if (on !== early) { early = on; place(); } } };
function place() {
  root.classList.toggle('off-top', scrollY > 2); root.classList.toggle('past', scrollY > innerHeight * .9); looked ||= requestAnimationFrame(clear);
  root.classList.toggle('at-work', main.getBoundingClientRect().top < 60);
  if (!flight.on) { const id = stops.filter((e) => scrollY >= goal(e) - innerHeight * .4 && (e.id !== 'contact' || e.getBoundingClientRect().top < innerHeight * .6 || scrollY + innerHeight > root.scrollHeight - 4)).at(-1)?.id ?? 'top'; current(early && id === 'die' ? 'cells' : id); }
}
addEventListener('scroll', place, { passive: true }); addEventListener('resize', place, { passive: true }); place();
