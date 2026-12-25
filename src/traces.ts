// Circuit-board traces in Contact. They leave the pads of the chip in the picture, turn at 45 degrees only, never cross, and four of them end at the four links.
// Everything is worked out from where the text, the links and the picture really are, so it fits any window. Wide: lanes below the links, and the free lines between the text.
// Narrow: down the margins of the page. The lines are still SVG; a pulse is one small canvas that is moved, so the page is never drawn again as a whole.
import { clamp } from './camera';
import { faded } from './theme';

type P = [number, number];
interface Trace { pad: P; /** From the pad to where the fixed part begins. */ root(at: P): P[]; run: P[]; /** The link it ends at. */ to: number; el?: SVGPathElement; at: P }
interface Pulse { trace: Trace; s: number; v: number; tail: number; bright: boolean; there: boolean; c: HTMLCanvasElement }

/** Centres of the pads in the wide picture (1770 × 936), measured on it. The narrow picture is the same view, smaller. Clockwise from the left corner: upper left, upper right, lower right, and lower left from the left corner on. */
const UL: P[] = [[455, 372], [493, 349], [531, 326], [567, 304], [603, 282], [638, 261], [672, 240], [705, 220], [737, 201]], UR: P[] = [[963, 185], [1010, 200], [1058, 216], [1106, 232], [1156, 248], [1206, 264], [1258, 281], [1311, 298]];
const LR: P[] = [[1388, 429], [1357, 458], [1326, 487], [1292, 518], [1258, 549], [1223, 582], [1187, 615], [1149, 650]], LL: P[] = [[453, 507], [500, 528], [536, 544], [573, 560], [623, 582], [661, 599], [700, 616], [740, 633], [780, 651], [822, 669], [863, 687]];
const WIDE = 1770, TALL = 860, TALL_K = .583, TALL_AT: P = [-104.1, 37.4], CORNER = 287, NS = 'http://www.w3.org/2000/svg';
/** Pixels a second, the pauses between two pulses in ms, how many at once, and the seconds a pulse needs to a link that is pointed at. */
const SPEED = 330, PAUSE = [420, 1900], MOST = 3, CALL = .55;

const end = document.querySelector<HTMLElement>('#contact')!, show = end.querySelector<HTMLElement>('.show')!, card = show.querySelector<HTMLElement>('.lean')!, img = card.querySelector('img')!, links = [...end.querySelectorAll<HTMLAnchorElement>('nav a')], calm = matchMedia('(prefers-reduced-motion: reduce)');
const svg = (name: string, a: Record<string, string | number> = {}, to?: Element) => { const e = document.createElementNS(NS, name); for (const k in a) e.setAttribute(k, String(a[k])); to?.append(e); return e; };
const board = document.createElement('div'), still = svg('svg'), roots = svg('svg'), pads = svg('svg', { class: 'blink', 'aria-hidden': 'true' }); board.className = 'traces'; board.setAttribute('aria-hidden', 'true'); board.append(still, roots); end.append(board); card.append(pads);
let all: Trace[] = [], pulses: Pulse[] = [], spare: HTMLCanvasElement[] = [], lean = [0, 0], size = '', seen = false, near = false, run = 0, last = 0, timer = 0, blink = new Map<Trace, Element>(), edge = 0, scale = 1, box = { x: 0, y: 0, w: 1, h: 1 };
let pad = (p: P): P => p;

const path = (l: P[]) => l.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
/** Without the points that lie on each other. */
const clean = (l: P[]) => l.filter((p, i) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > .05);
/** The pad in the picture that leans towards the mouse: the same turn as in contact.ts. */
function leant([x, y]: P): P {
  if (!lean[0] && !lean[1]) return [x, y]; const ox = box.x + box.w / 2, oy = box.y + box.h * .46, a = lean[0] * Math.PI / 180, b = lean[1] * Math.PI / 180, X = x - ox, Y = y - oy, x1 = X * Math.cos(b), z1 = -X * Math.sin(b), y2 = Y * Math.cos(a) - z1 * Math.sin(a), z2 = Y * Math.sin(a) + z1 * Math.cos(a), k = 1500 / (1500 - z2); return [ox + x1 * k, oy + y2 * k];
}

/** Level to `q`, a small step at 45 degrees where the pad has moved up or down. */
const level = (q: P, way: number) => (p: P): P[] => { const d = Math.abs(q[1] - p[1]), m = q[0] - way * 12; return clean([p, [m - way * d, p[1]], [m, q[1]], q]); };
/** Down at 45 degrees to `q`, and a small straight step where the pad has moved off that line. */
const slope = (q: P, way: number) => (p: P): P[] => { const off = (p[1] - q[1]) - way * (p[0] - q[0]), m: P = [q[0] - way * 14, q[1] - 14]; return clean(off < 0 ? [p, [m[0], m[1] + off], m, q] : [p, [m[0] - way * off, m[1]], m, q]); };

function plan() {
  const E = end.getBoundingClientRect(), S = show.getBoundingClientRect(), R = (e: Element) => { const r = e.getBoundingClientRect(); return { l: r.left - E.left, r: r.right - E.left, t: r.top - E.top, b: r.bottom - E.top }; }, W = E.width, H = E.height, nav = links.map(R), text = ['h2', '.when', '.mail'].map((s) => R(end.querySelector(s)!)), vias: [P, string][] = [], out: [Trace, string, (string | undefined)?, P[]?][] = [];
  edge = E.left; const tall = R(end.querySelector('.talk')!).t > S.top - E.top + S.height * .7; box = { x: S.left - E.left, y: S.top - E.top, w: S.width, h: S.width * (tall ? 588 / TALL : 936 / WIDE) };
  const k = scale = tall ? box.w / TALL * TALL_K : box.w / WIDE; pad = (p) => tall ? [box.x + (p[0] * TALL_K + TALL_AT[0]) * box.w / TALL, box.y + (p[1] * TALL_K + TALL_AT[1]) * box.w / TALL] : [box.x + p[0] * k, box.y + p[1] * k];
  const add = (p: P, root: (at: P) => P[], line: P[], tone: string, to = -1, then?: string, more?: P[]) => { const t: Trace = { pad: p, root, run: clean(more ? [...line, ...more] : line), to, at: p }; all.push(t); out.push([t, tone, then, more]); }; all = [];
  if (!tall) {
    // ---- lower left: 45 degrees down, then along lanes below the links. The first four lanes belong to the links, the last link the highest, so nothing crosses
    const top = nav[0].b, room = H - top - 12, pitch = clamp(room / 11.5, 5.5, 11), n = Math.min(LL.length, Math.floor(room / pitch)), far = [0, .1, 0, .34, .2, 0, .46], talk = text[0].r;
    for (let i = 0; i < n; i++) {
      const p = pad(LL[i]), y = Math.max(top + 11 + i * pitch + (i > 3 ? pitch * .5 : 0), p[1] + 18), c = p[0] + p[1], x = c - y, j = Math.min(40, (y - p[1]) * .75), q: P = [p[0] - j, p[1] + j];
      if (i < 4) { const b = nav[3 - i], m = (b.l + b.r) / 2, r = Math.min(7, y - top - 3); if (x < m + 20) continue; add(p, slope(q, -1), [q, [x, y], [m + r, y], [m, y - r], [m, b.b]], 'gold', 3 - i); }
      else { const f = far[i - 4], stop = f ? talk * f + 14 : -edge - 4, cut = talk * (.86 - .09 * (i - 4)); if (i % 2) add(p, slope(q, -1), [q, [x, y], [cut, y]], 'gold', -1, 'copper', [[stop, y]]); else add(p, slope(q, -1), [q, [x, y], [stop, y]], 'copper'); if (i % 2) vias.push([[cut, y], 'gold']); if (f) vias.push([[stop, y], 'copper']); }
    }
    // ---- upper left: level away from the chip, then apart into the lines that the text leaves free: over the heading, between its lines, over the links
    const free: number[] = [], over = text[0].t - 12, gap = clamp(over / 6, 9, 22); for (let y = over; y > 5 && free.length < 5; y -= gap) free.unshift(y); free.push((text[0].b + text[1].t) / 2, (text[1].b + text[2].t) / 2, text[2].b + (nav[0].t - text[2].b) * .36, text[2].b + (nav[0].t - text[2].b) * .7);
    const every = Math.max(1, Math.ceil(6 / (21.4 * k))), from = UL.filter((_, i) => i % every === 0).map(pad).reverse(), m = Math.min(free.length, from.length), lanes = free.slice(free.length - m), used = from.slice(from.length - m), left = [0, .27, .07, .5, 0, .38, .56, .16, .68], start = box.x + CORNER * k - 8;
    const up = lanes.filter((y, i) => y < used[i][1]).length;
    lanes.forEach((y, i) => {
      const p = used[i], d = Math.abs(y - p[1]), nth = i < up ? i : m - 1 - i, a = start - 3.2 * nth, b = a - d; if (b < talk + 4) return; const f = left[(i + 9 - m) % 9], stop = f ? talk * f + 10 : -edge - 4, q: P = [a, p[1]], cut = b - 10 - 7 * (i % 3), two = i % 3 !== 1;
      if (two) { add(p, level(q, -1), [q, [b, y], [cut, y]], 'gold', -1, 'copper', [[stop, y]]); vias.push([[cut, y], 'gold']); } else add(p, level(q, -1), [q, [b, y], [stop, y]], 'gold'); if (f) vias.push([[stop, y], two ? 'copper' : 'gold']);
    });
  } else {
    // ---- down the margins: the outer line to the outer link, the inner one to the inner link, across in the space over the links
    const g = Math.min(edge, 26), high = text[0].t - 5, gap = nav[0].t - text[2].b, row = nav[0].t;
    for (const [way, list, outer, inner] of [[-1, LL, 0, 1], [1, LR, 3, 2]] as [number, P[], number, number][]) for (const [k, from, lane] of [[outer, way < 0 ? 1 : 0, .68], [inner, way < 0 ? 4 : 3, .35]] as [number, number, number][]) {
      const p = pad(list[from]), x = way < 0 ? -g * lane : W + g * lane, out = k === outer, y = high - (out ? 13 : 0), a = x - way * (y - p[1]), q: P = [a, p[1]], b = nav[k], m = (b.l + b.r) / 2, r = 5;
      add(p, level(q, way), [q, [x, y], ...home(x, y, b, m, r, out, way, gap, row)], 'gold', k);
    }
    for (const [way, list, which] of [[-1, UL, [0, 3, 6]], [1, UR, [7, 4, 1]]] as [number, P[], number[]][]) which.forEach((n, i) => { const p = pad(list[n]), x = way < 0 ? -edge - 4 : W + edge + 4, stop = i === 1 ? x - way * 18 : x, q: P = [p[0] + way * 26, p[1]]; if (way * (stop - q[0]) < 6) return; add(p, level(q, way), [q, [stop, p[1]]], 'copper'); if (i === 1) vias.push([[stop, p[1]], 'copper']); });
  }
  // ---- draw them
  for (const s of [still, roots]) { s.replaceChildren(); s.setAttribute('viewBox', `${-edge} 0 ${W + 2 * edge} ${H}`); } board.style.left = `${-edge}px`; board.style.width = `${W + 2 * edge}px`;
  const defs = svg('defs', {}, still), fade = text[0].r; for (const tone of ['gold', 'copper']) { const g = svg('linearGradient', { id: `t-${tone}`, gradientUnits: 'userSpaceOnUse', x1: 0, x2: fade + 40, y1: 0, y2: 0 }, defs); for (const [at, o] of [[0, .5], [.9, .5], [1, 1]]) svg('stop', { offset: at, class: tone, 'stop-opacity': o }, g); }
  // clipped to where they are needed: only this small picture is drawn again when the chip leans
  let l = 1e9, r = -1e9, b = 0, t = 1e9;
  for (const [tr, tone, then, more] of out) { const calmer = !tall && tr.to < 0 ? ' fade' : '', first = more ? tr.run.slice(0, tr.run.length - more.length) : tr.run; svg('path', { d: path(first), class: `${tone}${calmer}` }, still); if (more) svg('path', { d: path([first[first.length - 1], ...more]), class: `${then}${calmer}` }, still); tr.el = svg('path', { class: tone }, roots) as SVGPathElement; for (const p of [tr.pad, tr.run[0]]) { l = Math.min(l, p[0] - 30); r = Math.max(r, p[0] + 30); t = Math.min(t, p[1] - 30); b = Math.max(b, p[1] + 30); } }
  // on whole pixels of the page, or the two pictures would not meet exactly
  const down = E.top + scrollY; l = Math.floor(l + edge) - edge; r = Math.ceil(r + edge) - edge; t = Math.floor(t + down) - down; b = Math.ceil(b + down) - down;
  if (all.length) { roots.setAttribute('viewBox', `${l} ${t} ${r - l} ${b - t}`); Object.assign(roots.style, { left: `${l + edge}px`, top: `${t}px`, width: `${r - l}px`, height: `${b - t}px` }); }
  for (const [p, tone] of vias) svg('circle', { cx: p[0], cy: p[1], r: 2.6, class: `via ${tone}` }, still);
  // the pads that can light up, in the picture itself: they lean with it
  pads.replaceChildren(); pads.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`); blink = new Map();
  for (const tr of all) { const K = scale * .0148 * (13.4 + ((tr.pad[1] - box.y) / (box.h / 936) - 201) * .0198) / 19.8, [x, y] = tr.pad, u: P = [678 * K, 220 * K], v: P = [-543 * K, 327 * K]; blink.set(tr, svg('path', { d: path([[x + u[0] + v[0], y + u[1] + v[1]], [x + u[0] - v[0], y + u[1] - v[1]], [x - u[0] - v[0], y - u[1] - v[1]], [x - u[0] + v[0], y - u[1] + v[1]]]) + 'z' }, pads)); }
  hang();
}
/** Down the margin and to its link: across above the first row, or to the side of a link in a second row. */
function home(x: number, y: number, b: { l: number; r: number; t: number; b: number }, m: number, r: number, outer: boolean, way: number, gap: number, row: number): P[] {
  if (b.t > row + 10) { const s = way < 0 ? b.l : b.r, c = (b.t + b.b) / 2; return [[x, y], [x, c - r], [x - way * r, c], [s, c]]; }
  const a = b.t - gap * (outer ? .4 : .7); return [[x, y], [x, a - r], [x - way * r, a], [m + way * r, a], [m, a + r], [m, b.t]];
}
/** The first part of every trace hangs on its pad. */
function hang() { for (const t of all) { t.at = leant(t.pad); t.el!.setAttribute('d', path(t.root(t.at))); } }
/** The chip leans: degrees about x and y. */
export function leaning(x: number, y: number) { lean = [x, y]; if (near) hang(); }

// ---- the pulses
const line = (t: Trace) => clean([...t.root(t.at), ...t.run]);
function measure(l: P[]) { const s = [0]; for (let i = 1; i < l.length; i++) s.push(s[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1])); return s; }
function along(l: P[], s: number[], d: number): P { let i = 1; while (i < l.length - 1 && s[i] < d) i++; const f = clamp((d - s[i - 1]) / (s[i] - s[i - 1] || 1)); return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f]; }
const HALF = 84;
function send(t: Trace, bright = false) {
  if (pulses.some((p) => p.trace === t && (p.bright || !bright))) return; const old = pulses.find((p) => p.trace === t); if (old) drop(old); const l = line(t), s = measure(l), long = s[s.length - 1], c = spare.pop() ?? document.createElement('canvas'), d = Math.min(devicePixelRatio || 1, 2); c.width = c.height = HALF * 2 * d; c.className = 'pulse'; board.append(c);
  pulses.push({ trace: t, s: 0, v: bright ? long / CALL : SPEED * (.8 + Math.random() * .5), tail: bright ? 76 : 48, bright, there: false, c }); blink.get(t)?.animate({ opacity: [0, 1, 0] }, { duration: bright ? 520 : 760, easing: 'ease-out' }); wake();
}
function drop(p: Pulse) { p.c.remove(); spare.push(p.c); pulses = pulses.filter((q) => q !== p); }
function frame(now: number) {
  run = 0; const dt = Math.min(.05, (now - last) / 1000); last = now;
  for (const p of [...pulses]) {
    const l = line(p.trace), s = measure(l), long = s[s.length - 1]; p.s += p.v * dt; if (p.s >= long + p.tail) { drop(p); continue; } if (p.s >= long && p.bright && !p.there) { p.there = true; arrive(p.trace.to); }
    const h = along(l, s, Math.min(p.s, long)), g = p.c.getContext('2d')!, d = p.c.width / (HALF * 2); p.c.style.transform = `translate(${(h[0] + edge - HALF).toFixed(2)}px,${(h[1] - HALF).toFixed(2)}px)`; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, HALF * 2, HALF * 2); g.translate(HALF - h[0], HALF - h[1]); g.lineCap = 'round';
    // at the end of the trace the light runs into the link and its tail follows; elsewhere it fades towards the end
    const fades = p.trace.to < 0 ? clamp((long - p.s) / 70) : 1, N = 18, name = '--trace-light', far = p.bright ? 7 : 5;
    for (let i = 0; i < N; i++) { const a = p.s - p.tail * (1 - i / N), b = p.s - p.tail * (1 - (i + 1) / N); if (b <= 0 || a >= long) continue; const A = along(l, s, clamp(a, 0, long)), B = along(l, s, clamp(b, 0, long)), f = ((i + 1) / N) ** 1.6 * fades; g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.strokeStyle = faded(name, Math.round(46 * f * (p.bright ? 1.5 : 1))); g.lineWidth = far; g.stroke(); g.strokeStyle = faded(name, Math.round(255 * f)); g.lineWidth = p.bright ? 2.4 : 1.7; g.stroke(); }
    if (p.s < long) { const r = p.bright ? 11 : 7.5, w = g.createRadialGradient(h[0], h[1], 0, h[0], h[1], r); w.addColorStop(0, faded('--trace-core', Math.round(255 * fades))); w.addColorStop(.2, faded('--trace-core', Math.round(255 * fades))); w.addColorStop(.3, faded(name, Math.round(190 * fades))); w.addColorStop(1, faded(name, 0)); g.fillStyle = w; g.beginPath(); g.arc(h[0], h[1], r, 0, 7); g.fill(); }
  }
  if (pulses.length && seen) run = requestAnimationFrame(frame);
}
const wake = () => { if (!run && seen) { last = performance.now(); run = requestAnimationFrame(frame); } };
/** Now and then one more, on a trace that has none. */
function next() { clearTimeout(timer); if (!seen || calm.matches) return; timer = window.setTimeout(() => { const free = all.filter((t) => !pulses.some((p) => p.trace === t)); if (free.length && pulses.length < MOST && !document.hidden) send(free[Math.floor(Math.random() * free.length)]); next(); }, PAUSE[0] + Math.random() ** 1.7 * (PAUSE[1] - PAUSE[0])); }

// ---- the links: the edge lights up where the light arrives, and stays lit while the link is pointed at
const over = new Set<Element>(), held = (a: Element) => over.has(a) || a.matches(':focus-visible');
function arrive(k: number) { const a = links[k]; if (!a) return; a.classList.add('reached'); if (!held(a)) setTimeout(() => { if (!held(a)) a.classList.remove('reached'); }, 650); }
function call(k: number) { const t = all.find((q) => q.to === k); if (calm.matches || !t || !seen) links[k].classList.add('reached'); else if (!links[k].classList.contains('reached')) send(t, true); }
links.forEach((a, k) => { a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { over.add(a); call(k); } }); a.addEventListener('pointerleave', () => over.delete(a)); a.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') call(k); }); a.addEventListener('focus', () => { if (a.matches(':focus-visible')) call(k); }); for (const n of ['pointerleave', 'blur']) a.addEventListener(n, () => setTimeout(() => { if (!held(a) && !pulses.some((p) => p.bright && !p.there && p.trace.to === k)) a.classList.remove('reached'); }, 60)); });

const again = () => { if (!near) return; const now = [end, show, ...links].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.left, r.top - end.getBoundingClientRect().top].map(Math.round).join(); }).join(';'); if (now === size) return; size = now; pulses.forEach((p) => p.c.remove()); pulses = []; plan(); };
new ResizeObserver(again).observe(end); document.fonts?.ready.then(again); img.addEventListener('load', again);
new IntersectionObserver((es) => { if (es[es.length - 1].isIntersecting) { near = true; again(); hang(); } }, { rootMargin: '60% 0px' }).observe(end);
new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; if (seen) { wake(); next(); } else { clearTimeout(timer); for (const p of [...pulses]) drop(p); } }, { threshold: .15 }).observe(end);
calm.addEventListener('change', () => { for (const p of [...pulses]) drop(p); next(); });
/** For the checks. */
export const seenNow = () => ({ lines: all.map((t) => ({ to: t.to, pad: t.at, line: line(t) })), pulses: pulses.map((p) => ({ to: p.trace.to, s: p.s, bright: p.bright })), running: !!run, edge });
