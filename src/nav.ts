// Links inside the page fly to their section. The page scrolls the whole way, so the camera passes through every scene in between.
// The wheel, a touch or a key stops the flight at once. Another link bends it towards the new place without a stop.
import type { Camera } from './camera';
import { current } from './glass';

const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion:reduce)'), main = document.querySelector<HTMLElement>('main')!;
const texts = [document.querySelector<HTMLElement>('.scenes')!, ...main.children] as HTMLElement[], stops = ['top', 'die', 'cells', 'grid', 'coreaccel', 'contact'].map((id) => document.getElementById(id)!);

/** What the 3D page tells the flight, and hears from it. */
export const flight = {
  on: false,
  /** Exact place, finer than whole pixels, while flying. */
  y: 0,
  /** The planned camera at a scroll position, if there is one. */
  view: null as ((y: number) => Camera) | null,
  begin: () => {}, moved: () => {}, end: () => {},
};

const last = () => root.scrollHeight - innerHeight, limit = (y: number) => Math.max(0, Math.min(y, last()));
/** The cell scene starts empty, so its link goes on to where the model stands. */
const goal = (e: HTMLElement) => {
  const inside = e.id === 'cells' && root.classList.contains('is-live') && !calm.matches ? (e.offsetHeight - innerHeight) * .22 : 0;
  return e.id === 'top' ? 0 : limit(e.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(e).scrollMarginTop) || 0) + inside);
};

// ---- the way: equal steps along it look equally large, whether the page moves or the camera zooms
let way: { y: number[]; s: number[] } = { y: [], s: [] }, surveyed = '';
function survey() {
  const n = 480, end = last(), key = [end, innerWidth, innerHeight, flight.view ? JSON.stringify([0, .3, .45, .6].map((k) => flight.view!(end * k))) : ''].join(); if (key === surveyed) return; surveyed = key; const y: number[] = [], s: number[] = []; let was: Camera | null = null, sum = 0;
  for (let i = 0; i <= n; i++) {
    const at = end * i / n, c = flight.view?.(at) ?? null; let d = end / n / innerHeight * .55;
    if (c && was) d = Math.hypot(d, Math.log(c.scale / was.scale) * .62, (c.tilt - was.tilt) * .9, (c.turn - was.turn) * .9);
    if (i) sum += d; y.push(at); s.push(sum); was = c;
  }
  way = { y, s };
}
const look = (from: number[], to: number[], v: number) => { let a = 0, b = from.length - 1; if (v <= from[0]) return to[0]; if (v >= from[b]) return to[b]; while (b - a > 1) { const m = (a + b) >> 1; if (from[m] <= v) a = m; else b = m; } return to[a] + (to[b] - to[a]) * (v - from[a]) / (from[b] - from[a] || 1); };
/** 2.5 = half way between the third and the fourth section. */
const section = (y: number) => { const g = stops.map(goal); let i = 0; while (i < g.length - 2 && y >= g[i + 1]) i++; return i + Math.max(0, Math.min(1, (y - g[i]) / Math.max(1, g[i + 1] - g[i]))); };

// ---- the flight
let settle = 0, run = 0, tick = 0, pos = 0, speed = 0, push = 0, rising: Animation[] = [], landed = true;
const fade = (v: number) => { for (const e of texts) e.style.opacity = v > .995 ? '' : v.toFixed(3); };

/** The heading and what follows it wait out of sight, and rise once on arrival. What is already on screen stays. */
function wait(e: HTMLElement) {
  const parts = [...e.querySelectorAll<HTMLElement>(e.id === 'top' ? '.who>*,.cap' : e.id === 'contact' ? ':scope>:not(picture)' : e.id === 'die' || e.id === 'cells' ? '.intro>*,.numbers' : ':scope>h2,.cols>*')];
  const out = parts.filter((p) => { const r = p.getBoundingClientRect(); return r.bottom < 0 || r.top > innerHeight; });
  return out.map((p, i) => { const a = p.animate([{ opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }], { duration: 620, delay: Math.min(i, 5) * 65, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }); a.pause(); return a; });
}
const land = () => { if (landed) return; landed = true; root.classList.remove('flying'); for (const a of rising) a.play(); rising = []; };
const stop = () => { if (!run) return; cancelAnimationFrame(run); run = 0; flight.on = false; pos = speed = push = 0; fade(1); land(); flight.end(); place(); clearTimeout(settle); settle = window.setTimeout(keep, 250); };
const eager = (e: Element) => { for (const i of e.querySelectorAll('img')) i.loading = 'eager'; };

function fly(e: HTMLElement, to: number) {
  eager(e);
  if (calm.matches) return cut(to);
  if (Math.abs(to - scrollY) < 1.5 && !run) return;
  const going = !!run; cancelAnimationFrame(run); for (const a of rising) a.cancel(); rising = wait(e); landed = false; survey();
  if (!going) { pos = look(way.y, way.s, scrollY); speed = push = 0; }
  const goalS = look(way.y, way.s, to), far = Math.abs(section(to) - section(going ? flight.y : scrollY)), zoom = flight.view ? Math.abs(Math.log(flight.view(to).scale / flight.view(going ? flight.y : scrollY).scale)) : 0,
    T = .9 + Math.max(1.3 * Math.max(0, Math.min(1, (far - 1) / 4)), Math.min(.25, zoom * .05));   // seconds; the dive on its own gets a little longer
  // u runs from 1 to 0. Starts with the speed it already has, and comes to rest with no speed, no acceleration and no jerk
  const D = pos - goalS, W = -speed * T, Q = push * T * T, a = 15 * D - 5 * W + Q / 2, b = 6 * D - 2 * a - W, c = W + a - 5 * D, t0 = going ? tick : performance.now(); let y0 = going ? flight.y : scrollY, was = t0;
  current(e.id, T * .8); flight.on = true; flight.y = y0; root.classList.add('flying'); if (!going) flight.begin();
  // the time of the frame, not of this moment: even steps, even when the frame before was busy
  const step = (now: number) => {
    now = Math.max(now, was); const u = Math.max(0, 1 - (now - t0) / 1000 / T), p = u ** 4 * (a + b * u + c * u * u);
    pos = goalS + p; speed = -(u ** 3) * (4 * a + 5 * b * u + 6 * c * u * u) / T; push = u * u * (12 * a + 20 * b * u + 30 * c * u * u) / T / T;
    const y = u ? look(way.s, way.y, pos) : to, rate = Math.abs(y - y0) / Math.max(8, now - was) * 1000 / innerHeight; y0 = y; tick = was = now; flight.y = y;
    scrollTo({ top: y, behavior: 'instant' }); flight.moved(); fade(1 - .5 * Math.min(1, rate / 3.2));
    if (u < .24) land();
    if (u) run = requestAnimationFrame(step); else stop();
  };
  run = requestAnimationFrame(step);
}
/** Reduced motion: a short fade in place of the flight. */
function cut(to: number) {
  const all = [document.querySelector('.world')!, main], out = all.map((e) => e.animate({ opacity: [1, 0] }, { duration: 110, fill: 'forwards' }));
  out[0].onfinish = () => { scrollTo({ top: to, behavior: 'instant' }); for (const e of all) e.animate({ opacity: [0, 1] }, { duration: 190 }); for (const o of out) o.cancel(); };
}

// ---- links
const linkOf = (t: EventTarget | null) => (t as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]') ?? null;
addEventListener('wheel', stop, { passive: true }); addEventListener('touchstart', (e) => { if (!linkOf(e.target)) stop(); }, { passive: true });
addEventListener('pointerdown', (e) => { if (!linkOf(e.target)) stop(); }, { passive: true }); addEventListener('keydown', (e: KeyboardEvent) => { if (!(e.key === 'Enter' && linkOf(e.target))) stop(); });
addEventListener('pointerover', (e) => { const a = linkOf(e.target), to = a && document.getElementById(a.hash.slice(1)); if (to) eager(to); }, { passive: true });

addEventListener('click', (ev: MouseEvent) => {
  const a = linkOf(ev.target), to = a && document.getElementById(a.hash.slice(1));
  if (!to || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
  ev.preventDefault();
  if (location.hash !== a.hash) { keep(); history.pushState(null, '', a.hash); }
  fly(to, goal(to)); to.tabIndex = -1; to.focus({ preventScroll: true });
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

function place() {
  root.classList.toggle('at-work', main.getBoundingClientRect().top < 60);
  if (!flight.on) current(stops.filter((e) => scrollY >= goal(e) - innerHeight * .4).at(-1)?.id ?? 'top');
}
addEventListener('scroll', place, { passive: true }); place();
