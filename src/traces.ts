// Circuit-board traces in Contact, from the chip's pads to the email address and the links, and out over the page. Where they run is worked out in traces-board.ts: in the plane of the board, seen by the camera of the chip's picture. They lie under that picture,
// so the package and its shadow cover them. Phones have a layout of their own (`phone` here), over their own picture. This file draws both, and moves what runs along them.
// A trace can be clicked: a light runs from its pad to its end, where the link lights up as if it were pointed at, or the via flashes. The link itself is never opened by that.
// The lines are SVG; a pulse is one small canvas that is moved, so the page is never drawn again as a whole.
import { clamp, mix } from './camera';
import { faded, named } from './theme';
import { HOLE, lay, lens, onBoard, VIA, WIDE, type Lens, type Line, type P } from './traces-board';

interface Side { pads: number[]; at: (v: number, t: number) => P }
/** One place along a lane on the board: its middle, its upper and its lower side, and how far down the lighter edge goes. */
interface Dot { c: P; a: P; b: P; e: P }
/** `lane`: on the board. Its places on the page are `dots`, and `from`, `way` and `run` are not used. */
interface Trace { lane?: Line; dots?: Dot[]; pad: P; /** Where the fixed part begins, and the direction in which it leaves the chip. */ from: P; way: P; run: P[]; /** The link it ends at: 0 to 3 are the buttons, 4 is the email address, -1 is none. */ to: number; el?: SVGPathElement; at: P; /** Ends at a via, which can flash. */ via: boolean }
interface Pulse { trace: Trace; s: number; v: number; tail: number; /** Called by a visitor. */ bright: boolean; there: boolean; c: HTMLCanvasElement }

/** On phones: the surface of the chip as the camera of the picture sees it (`end` in tools/stills_light.mjs): micrometres from the middle of the chip to pixels of the picture. */
const surface = (W: number, H: number, scale: number, ox: number, oy: number, vh: number, k: number) => { const far = vh / 2 / Math.tan(13 * Math.PI / 180), ca = Math.cos(-.62), sa = Math.sin(-.62), ct = Math.cos(1.02), st = Math.sin(1.02); return ([x, y]: P): P => { const up = sa * x + ca * y, w = 1 + st * up * scale / far; return [k * (W / 2 + ox + (ca * x - sa * y) * scale / w), k * (H / 2 + oy - ct * up * scale / w)]; }; };
const BROAD = 1770, TALL = 860, ON_WIDE = surface(1180, 624, .292, 20, -46, 900, 1.5), ON_TALL = surface(430, 294, .128, 0, -12, 400, 2);
/** The pads: a row along each edge, `t` further out. Upper left and lower left begin at the left corner, upper right at the top, lower right at the right corner. */
const PAD = 938, UL: Side = { pads: [-522, -392, -261, -131, 2, 133, 266, 396, 525], at: (v, t) => [-PAD - t, v] }, UR: Side = { pads: [-515, -369, -221, -75, 71, 215, 362, 508], at: (v, t) => [v, PAD + t] };
const LR: Side = { pads: [512, 365, 222, 73, -72, -219, -362, -510], at: (v, t) => [PAD + t, v] }, LL: Side = { pads: [-552, -414, -312, -209, -71, 31, 134, 237, 340, 445, 546], at: (v, t) => [v, -PAD - t] };
/** The lines may begin this far above the section: the page is empty there. */
const ABOVE = 56, NS = 'http://www.w3.org/2000/svg';
/** Pixels a second, the pauses between two pulses in ms, how many at once, and the seconds a pulse needs to a link that is pointed at. */
const SPEED = 330, PAUSE = [420, 1900], MOST = 3, CALL = .55;
/** Half the width of the area that belongs to a trace, for a mouse and for a finger, and how many lights visitors can have running. */
const NEAR = { mouse: 6, touch: 12 }, FULL = 14;

const end = document.querySelector<HTMLElement>('#contact')!, show = end.querySelector<HTMLElement>('.show')!, card = show.querySelector<HTMLElement>('.lean')!, img = card.querySelector('img')!, mail = end.querySelector<HTMLAnchorElement>('.mail a')!, links = [...end.querySelectorAll<HTMLAnchorElement>('nav a')], calm = matchMedia('(prefers-reduced-motion: reduce)');
const svg = (name: string, a: Record<string, string | number> = {}, to?: Element) => { const e = document.createElementNS(NS, name); for (const k in a) e.setAttribute(k, String(a[k])); to?.append(e); return e; };
const board = document.createElement('div'), still = svg('svg'), roots = svg('svg'), pads = svg('svg', { class: 'blink', 'aria-hidden': 'true' }); board.className = 'traces'; board.setAttribute('aria-hidden', 'true'); board.append(still, roots); end.append(board); card.append(pads);
let all: Trace[] = [], pulses: Pulse[] = [], spare: HTMLCanvasElement[] = [], lean = [0, 0], size = '', seen = false, near = false, run = 0, last = 0, timer = 0, blink = new Map<Trace, Element>(), under: Element[] = [], over: Element | null = null, edge = 0, scale = 1, box = { x: 0, y: 0, w: 1, h: 1 };
let onto = (p: P): P => p;
/** On the board: the eye. */
let eye: Lens | null = null;

const path = (l: P[]) => l.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('');
/** Without the points that lie on each other. */
const clean = (l: P[]) => l.filter((p, i) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > .05);
/** The pad in the picture that leans towards the mouse: the same turn as in contact.ts. */
function leant([x, y]: P): P {
  if (!lean[0] && !lean[1]) return [x, y]; const ox = box.x + box.w / 2, oy = box.y + box.h * .46, a = lean[0] * Math.PI / 180, b = lean[1] * Math.PI / 180, X = x - ox, Y = y - oy, x1 = X * Math.cos(b), z1 = -X * Math.sin(b), y2 = Y * Math.cos(a) - z1 * Math.sin(a), z2 = Y * Math.sin(a) + z1 * Math.cos(a), k = 1500 / (1500 - z2); return [ox + x1 * k, oy + y2 * k];
}

/** Every corner of a line turned into an arc, as a row of points close enough to look round. */
function smooth(l: P[], radius: number | number[]): P[] {
  const o: P[] = [l[0]]; for (let i = 1; i < l.length - 1; i++) {
    const [a, b, c] = [l[i - 1], l[i], l[i + 1]], A = Math.hypot(a[0] - b[0], a[1] - b[1]), C = Math.hypot(c[0] - b[0], c[1] - b[1]), u: P = [(a[0] - b[0]) / A, (a[1] - b[1]) / A], v: P = [(c[0] - b[0]) / C, (c[1] - b[1]) / C], turn = Math.PI - Math.acos(clamp(u[0] * v[0] + u[1] * v[1], -1, 1)); if (turn < .01) { o.push(b); continue; }
    const r = typeof radius === 'number' ? radius : radius[i - 1], d = Math.min(r * Math.tan(turn / 2), A * (i > 1 ? .48 : .9), C * (i < l.length - 2 ? .48 : .9)), h = d * (1 - 4 / 3 * Math.tan(turn / 4) / Math.tan(turn / 2)), n = Math.ceil(turn / .09) + 2;
    for (let j = 0; j <= n; j++) { const t = j / n, q = 1 - t, k = [q * q * q, 3 * q * q * t, 3 * q * t * t, t * t * t]; o.push([0, 1].map((m) => b[m] + u[m] * (d * k[0] + h * k[1]) + v[m] * (h * k[2] + d * k[3])) as P); }
  }
  return clean([...o, l[l.length - 1]]);
}
/** From the pad, wherever the lean has taken it, to where the fixed part begins. At rest that is a straight line. */
function root(t: Trace): P[] {
  const [a, b] = [t.at, t.from], d = Math.hypot(b[0] - a[0], b[1] - a[1]) / 3, o: P[] = []; for (let i = 0; i < 8; i++) { const s = i / 8, q = 1 - s; o.push([0, 1].map((m) => a[m] * q * q * q + 3 * (a[m] + t.way[m] * d) * q * q * s + 3 * (b[m] - t.way[m] * d) * q * s * s + b[m] * s * s * s) as P); } return o;
}
/** The boxes of the letters, line by line, from the top of a capital to the foot of a letter. */
function letters(e: Element, x: number, y: number) { const r = document.createRange(), f = parseFloat(getComputedStyle(e).fontSize); r.selectNodeContents(e); return [...r.getClientRects()].map((q) => { const m = (q.top + q.bottom) / 2 - y; return { l: q.left - x, r: q.right - x, t: m - f * .37, b: m + f * .37 }; }); }
/** The middle of the line under the email address (.mail a::before in style.css), on whole pixels of the screen as the browser paints it. */
function underline(y: number) { const r = mail.getBoundingClientRect(), d = devicePixelRatio || 1; return Math.round(((r.top + r.bottom) / 2 + parseFloat(getComputedStyle(mail).fontSize) * .62) * d + .06) / d + .5 - y; }

interface Look { tone: string; /** From here on, after a via, the other metal. */ then?: string; cut?: number; via?: boolean; to?: number; round?: number | number[]; quiet?: boolean }
/** Where things stand in the section. */
function measured() {
  const E = end.getBoundingClientRect(), S = show.getBoundingClientRect(), R = (e: Element) => { const r = e.getBoundingClientRect(); return { l: r.left - E.left, r: r.right - E.left, t: r.top - E.top, b: r.bottom - E.top }; };
  const head = letters(end.querySelector('h2')!, E.left, E.top), when = letters(end.querySelector('.when')!, E.left, E.top), address = letters(mail, E.left, E.top); edge = E.left; words = [...head, ...when, ...address]; return { E, S, R, head, address, nav: links.map(R), rule: underline(E.top) };
}
function plan() {
  all = []; point(null); const on = onBoard(); end.classList.toggle('on-board', on); eye = null; if (on) table(); else { phone(); hang(); }
}
/** The board: strips of metal in its plane, all worked out in traces-board.ts. It lies still: only the chip leans, and as every trace begins below it, nothing comes apart. */
function table() {
  const { E, S, nav, rule } = measured(), W = E.width, H = E.height; box = { x: S.left - E.left, y: S.top - E.top, w: S.width, h: S.width * 624 / 1180 }; const L = eye = lens(box.x, box.y, box.w), flat = L.scale * Math.cos(1.02); scale = L.scale;
  // never thinner than two pixels, or it would be a hairline in a small window. Its lighter edge is a little under a third of it
  const half = Math.max(WIDE, 2 / flat) / 2, rim = Math.max(half * .56, .7 / flat), wide = half * 2 / WIDE, vias: P[] = [];
  for (const lane of lay(L, { w: W, h: H, edge, words, links: nav, mail: [mail.getBoundingClientRect().right - E.left, rule] })) {
    const way = lane.way.slice(), last = way[way.length - 1], up = last[0] < way[0][0] ? 1 : -1; if (lane.thin) way.splice(-1, 0, ...[1, .8, .6, .4, .2].map((f): P => [last[0] + 220 * f, last[1]]));
    /** How much of its width a line has: it narrows to the fine line under the email address, and a little on the way up to a link, where the camera shows it wider. */
    const width = (p: P, i: number) => lane.thin ? mix(.5 / (flat * half), 1, clamp((p[0] - last[0]) / 220) ** .7) : lane.neck !== undefined && i > way.length / 2 ? 1 - .4 * clamp((p[1] - lane.neck) / 40) : 1;
    const dots = way.map((p, i): Dot => { const a = way[Math.max(0, i - 1)], b = way[Math.min(way.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), f = width(p, i) * up / l, at = (h: number) => L.to([p[0] + (b[1] - a[1]) * h * f, p[1] + (a[0] - b[0]) * h * f]); return { c: L.to(p), a: at(half), b: at(-half), e: at(half - rim) }; });
    if (lane.cut !== undefined) { const [p, q] = dots.slice(-2); dots[dots.length - 1] = toward(p, q, (lane.cut - p.c[1]) / (q.c[1] - p.c[1])); for (const k of ['a', 'b', 'e'] as const) dots[dots.length - 1][k] = [mix(p[k][0], q[k][0], (lane.cut - p[k][1]) / (q[k][1] - p[k][1])), lane.cut]; }
    const c = [0, 1].map((k) => lane.pad.reduce((n, p) => n + p[k], 0) / 4) as P; all.push({ lane, dots, pad: c, from: c, way: [0, 0], run: [], to: lane.to, at: c, via: lane.via }); if (lane.via) vias.push(last);
  }
  for (const s of [still, lit]) s.setAttribute('viewBox', `${-edge} ${-ABOVE} ${W + 2 * edge} ${H + ABOVE}`); board.style.left = `${-edge}px`; board.style.width = `${W + 2 * edge}px`; still.replaceChildren(); roots.replaceChildren();
  const ring = (p: P, r: number, to = 24) => Array.from({ length: to + 1 }, (_, i) => L.to([p[0] + r * wide * Math.cos(i * Math.PI / 12), p[1] + r * wide * Math.sin(i * Math.PI / 12)])), sum = (d: string[]) => d.join(''), rings = sum(vias.map((p) => path(ring(p, VIA)) + 'z')), metal = sum(all.map((t) => strip(t, 'b'))) + rings, around = sum(all.map((t) => strip(t, 'b', 0, true))) + rings;
  // in dark a glow around it, in light a fine shadow below it (style.css shows one of the two)
  for (const w of [17, 14.2, 11.8, 9.6, 7.6, 5.8, 4.2, 2.8, 1.6]) svg('path', { d: around, class: 'track-halo', style: `stroke-width:${w}` }, still);
  for (const [c, d] of [['track-shade wide', around], ['track-shade', metal], ['track', metal], ['track-edge', sum(all.map((t) => strip(t, 'e'))) + sum(vias.map((p) => path([...ring(p, VIA, 12), ...ring(p, VIA - 9, 12).reverse()]) + 'z'))], ['track-hole', sum(vias.map((p) => path(ring(p, HOLE)) + 'z'))]]) svg('path', { d, class: c }, still);
  pads.replaceChildren(); pads.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`); blink = new Map(); for (const t of all) blink.set(t, svg('path', { d: path(t.lane!.pad) + 'z' }, pads));
}
const toward = (p: Dot, q: Dot, f: number): Dot => { const m = (k: keyof Dot): P => [mix(p[k][0], q[k][0], f), mix(p[k][1], q[k][1], f)]; return { c: m('c'), a: m('a'), b: m('b'), e: m('e') }; };
/** The strip between two sides of a lane. `less`: for the glow or the shadow around it, which ends a little before a word or a button begins. */
function strip(t: Trace, k: 'b' | 'e', first = 0, less = false) {
  let l = t.dots!.slice(first); if (less && t.lane!.thin) l = l.slice(0, -2); if (less && t.lane!.cut !== undefined) { const [p, q] = l.slice(-2); l[l.length - 1] = toward(p, q, Math.max(0, 1 - 6 / Math.hypot(q.c[0] - p.c[0], q.c[1] - p.c[1]))); }
  // always drawn the same way round, left and right of the chip: where a strip and the ring of a via overlap, opposite ones would cut a hole
  const o = [...l.map((q) => q.a), ...l.slice().reverse().map((q) => q[k])]; return path(l[l.length - 1].c[0] > l[0].c[0] ? o.reverse() : o) + 'z';
}
/** Phones: straight out of the pads in the chip's perspective, then level or down the margins. */
function phone() {
  const { E, S, R, head, address, nav, rule } = measured(), W = E.width, H = E.height, talk = R(end.querySelector('.talk')!), top = Math.min(...head.map((q) => q.t)), wide = Math.max(...head.map((q) => q.r)), row = nav[0].t, out: { t: Trace; look: Look; cut: number }[] = [], vias: [P, string][] = [];
  const tall = talk.t > S.top - E.top + S.height * .7; box = { x: S.left - E.left, y: S.top - E.top, w: S.width, h: S.width * (tall ? 588 / TALL : 936 / BROAD) }; const k = scale = box.w / (tall ? TALL / .583 : BROAD), m = box.w / (tall ? TALL : BROAD), on = tall ? ON_TALL : ON_WIDE; onto = (p) => { const q = on(p); return [box.x + q[0] * m, box.y + q[1] * m]; };
  // level runs lie on whole pixels of the page: a thin line there is sharp
  const off = E.top + scrollY, flat = (y: number) => Math.round(y + off) - off, whole = (v: number) => Math.max(1, Math.floor(v + .3)), spot = (s: Side, i: number, t = 0) => onto(s.at(s.pads[i], t));
  /** Where the way out of a pad meets a height or a margin. */
  const meet = (s: Side, i: number, axis: 0 | 1, v: number): P => { const from = spot(s, i)[axis], sign = Math.sign(v - from); let a = 0, b = 5000; for (let n = 0; n < 40; n++) { const c = (a + b) / 2; if ((spot(s, i, c)[axis] - v) * sign < 0) a = c; else b = c; } return spot(s, i, a); };
  const solid = [...words, ...nav], clear = (l: P[], gap: number) => l.every((p, i) => { const q = l[Math.max(0, i - 1)], n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 6) + 1; for (let j = 0; j <= n; j++) { const x = mix(q[0], p[0], j / n), y = mix(q[1], p[1], j / n); if (solid.some((w) => x > w.l - gap && x < w.r + gap && y > w.t - gap && y < w.b + gap)) return false; } return true; });
  const add = (s: Side, i: number, line: P[], look: Look) => {
    const p = spot(s, i), c = line[0], from: P = [mix(p[0], c[0], .55), mix(p[1], c[1], .55)], d = Math.hypot(c[0] - p[0], c[1] - p[1]), stop = line[line.length - 1]; if (d < 8) return; let run = smooth([from, ...line], look.round ?? bend), cut = 0;
    if (look.cut !== undefined) { const y = stop[1]; run = [...run.slice(0, -1), [look.cut, y], stop]; cut = run.length - 2; vias.push([[look.cut, y], look.tone]); } if (look.via) vias.push([stop, look.then ?? look.tone]);
    const t: Trace = { pad: p, from, way: [(c[0] - p[0]) / d, (c[1] - p[1]) / d], run, to: look.to ?? -1, at: p, via: !!look.via }; all.push(t); out.push({ t, look, cut });
  };
  const bend = clamp(78 * k, 16, 60), left = -edge - 40, right = W + edge + 40;

  if (!tall) {
    // ---- held sideways. Upper left: short ones that end at a via, and one to the email address
    const lift = 44 * k, air = clamp(46 * k, 15, 30), step = whole(clamp((top + ABOVE - air - 8) / 5.2, 7, 27 * k + 1)), low = flat(Math.min(top - air, spot(UL, 3)[1] - lift)), own = spot(UL, 2)[1] - lift, near = Math.abs(own - (low + step)) < step * 1.2 ? low + step : own;
    for (const [i, long] of k < .2 ? [[4, 330], [8, 260]] : [[4, 330], [6, 210], [8, 300]]) { const y = flat(spot(UL, i)[1] - 74 * k), c = meet(UL, i, 1, y), stop = Math.max(c[0] - long * k, wide + 22); if (c[0] - stop > 14) add(UL, i, [c, [stop, y]], { tone: i % 4 ? 'copper' : 'gold', via: true }); }
    { const y = flat(near), c = meet(UL, 2, 1, y), stop = Math.max(c[0] - 150 * k, wide + 26); if (c[0] - stop > 14) add(UL, 2, [c, [stop, y]], { tone: 'copper', via: true }); }
    { // level for a moment, down along the other edge of the chip, and level again into the underline
      const y = flat(spot(UL, 0)[1] - 20 * k - 4), c = meet(UL, 0, 1, y), a = spot(LL, 0), b = spot(LL, 0, 400), slope = (b[1] - a[1]) / (a[0] - b[0]), stop = Math.max(...address.map((q) => q.r)) + 1.5; let line: P[] = [];
      for (const rest of [58, 40, 24, 10]) { const x = c[0] - rest * k; line = [c, [x, y], [x - (rule - y) / slope, rule], [stop, rule]]; if (clear([spot(UL, 0), ...line.slice(0, 3)], 12)) break; } add(UL, 0, line, { tone: 'gold', to: 4, round: [bend * .8, bend * .8, bend] });
    }
    // ---- upper right and lower right: out to the edge of the page
    const rise = whole(clamp(24 * k, 6.5, 15)), high = Math.min(spot(UR, 7)[1] - lift, onto([1000, 1000])[1] - 30 * k), fall = whole(Math.min(clamp(28 * k, 5, 17), (spot(LR, 7)[1] - spot(LR, 0)[1]) / 7 * .96)), deep = spot(LR, 7)[1] + 40 * k, brim = W + edge;
    const TO_UR = [0, .5, 0, 0, .66, 0, .34, 0], TO_LR = [0, 0, .56, 0, 0, .74, 0, .4];
    for (let i = 1; i < 8; i += 2) {
      const y = flat(high - (7 - i) * rise), c = meet(UR, i, 1, y), f = brim - c[0] > 90 ? TO_UR[i] : 0; if (y > 5 - ABOVE) add(UR, i, [c, [f ? mix(c[0], brim, f) : right, y]], f ? { tone: i === 4 ? 'copper' : 'gold', via: true } : i % 4 === 2 ? { tone: 'gold', then: 'copper', cut: c[0] + 62 * k } : { tone: i % 4 === 3 ? 'copper' : 'gold' });
      const z = flat(deep - (7 - i) * fall), d = meet(LR, i, 1, z), g = brim - d[0] > 90 ? TO_LR[i] : 0; if (z < H - 6) add(LR, i, [d, [g ? mix(d[0], brim, g) : right, z]], g ? { tone: i === 5 ? 'gold' : 'copper', via: true } : i % 4 === 1 ? { tone: 'copper', then: 'gold', cut: d[0] + 74 * k } : { tone: i % 4 === 0 ? 'gold' : 'copper' });
    }
    // ---- lower left: under the links. The first four lanes belong to them, the last link the highest, so nothing crosses
    const foot = Math.max(...nav.map((q) => q.b)), first = clamp((H - foot) * .1, 8, 12), room = H - foot - first - 4, pitch = whole(clamp(room / 3, 7, Math.max(9, 20.5 * k)));
    for (let i = 0; i < 5; i++) {
      const j = [0, 4, 6, 8, 10][i], aside = !i, y = flat(aside ? (nav[3].t + nav[3].b) / 2 : foot + first + (i - 1) * pitch), c = meet(LL, j, 1, y); if (y < spot(LL, j)[1] + 16 * k) continue; if (aside) { const r = nav[3].r; add(LL, j, c[0] > r + 14 ? [c, [r, y]] : [meet(LL, j, 0, r)], { tone: 'gold', to: 3 }); continue; }
      if (i < 4) { const b = nav[3 - i], x = (b.l + b.r) / 2; if (c[0] < x + 20) continue; add(LL, j, [c, [x, y], [x, b.b]], { tone: 'gold', to: 3 - i, round: [bend, Math.min(14, y - b.b - 2)] }); }
      else add(LL, j, [c, [left, y]], { tone: 'copper', via: false, quiet: true });
    }
  } else {
    // ---- narrow. Down the margins: the outer line to the outer link, the inner one to the inner link, across in the space over the links. The address has a line of its own on the right
    const g = Math.min(edge, 26), soft = 13, aims: [Side, number, number][] = [[LL, 0, -g * .76], [LL, 2, -g * .42], [LR, 0, W + g * .74], [LR, 2, W + g * .4], [LR, 4, W + g * .06]];
    /** Straight into the margin where the words leave room for that, and above the line inside it. Otherwise level over the heading first. */
    const straight = (n: number): boolean => { const [s, i, x] = aims[n], a = meet(s, i, 0, x), inner = n + 1 < 5 && aims[n + 1][0] === s ? n + 1 : -1; return a[1] < rule - 40 && clear([spot(s, i), a], 6) && (inner < 0 || a[1] < (straight(inner) ? meet(s, aims[inner][1], 0, aims[inner][2])[1] : top - 13) - 4); };
    const down = (n: number, rest: P[], to: number, r: number, line: number) => { const [s, i, x] = aims[n], c: P[] = straight(n) ? [meet(s, i, 0, x)] : [meet(s, i, 1, line), [x, line]]; add(s, i, [...c, ...rest], { tone: 'gold', to, round: [...c.map(() => soft), ...rest.map(() => r)] }); };
    for (const [n, to, up] of [[0, 0, 11], [1, 1, 20], [2, 3, 11], [3, 2, 20]]) {
      const x = aims[n][2], b = nav[to], c = (b.l + b.r) / 2, way = x < 0 ? 1 : -1, line = top - (up < 15 ? 22 : 13); if (b.t > row + 10) down(n, [[x, flat((b.t + b.b) / 2)], [way > 0 ? b.l : b.r, flat((b.t + b.b) / 2)]], to, 7, line); else { const y = flat(b.t - up); down(n, [[x, y], [c, y], [c, b.t]], to, 7, line); }
    }
    down(4, [[aims[4][2], rule], [Math.max(...address.map((q) => q.r)) + 1.5, rule]], 4, 7, top - 4);
    // ---- the two upper sides: level, off the page. And short ones at the foot of the chip that end at a via
    for (const [s, x, list, lift] of [[UL, left, [8, 6, 4, 2], 11], [UR, right, [1, 3, 5, 7], 9]] as [Side, number, number[], number][]) list.forEach((i, j) => { const y = flat(spot(s, list[3])[1] - lift - (3 - j) * 10), c = meet(s, i, 1, y), brim = x < 0 ? -edge : W + edge, via = j === (x < 0 ? 1 : 2); if (y > 5 - ABOVE) add(s, i, [c, [via ? mix(c[0], brim, .62) : x, y]], { tone: j % 2 ? 'copper' : 'gold', via }); });
    for (const [s, i, long] of [[LL, 5, 230], [LL, 8, 170], [LR, 6, 260]] as [Side, number, number][]) { const e = spot(s, i, long); if (clear([spot(s, i), e], 9)) add(s, i, [spot(s, i, long * .9), e], { tone: 'copper', via: true }); }
  }
  // ---- draw them
  for (const s of [still, roots, lit]) { if (s !== lit) s.replaceChildren(); s.setAttribute('viewBox', `${-edge} ${-ABOVE} ${W + 2 * edge} ${H + ABOVE}`); } board.style.left = `${-edge}px`; board.style.width = `${W + 2 * edge}px`;
  const defs = svg('defs', {}, still); for (const tone of ['gold', 'copper', 'shade', 'shine']) { const g = svg('linearGradient', { id: `t-${tone}`, gradientUnits: 'userSpaceOnUse', x1: 0, x2: wide + 40, y1: 0, y2: 0 }, defs); for (const [at, c] of [[0, ' low'], [.9, ' low'], [1, '']]) svg('stop', { offset: at, class: tone + c }, g); }
  // in the light theme they are metal on paper: a very fine shadow under all of them, and a thin light along their upper edge
  const relief = (to: Element) => (quiet: string, loud: string, kind: string) => { for (const c of kind === 'shade' ? ['shade wide', 'shade'] : ['shine']) { if (quiet) svg('path', { d: quiet, class: `${c} fade` }, to); if (loud) svg('path', { d: loud, class: c }, to); } }, sum = (quiet: boolean) => out.filter((o) => !!(o.look.quiet && !tall) === quiet).map((o) => path(o.t.run)).join(''), [soft, full] = [sum(true), sum(false)]; relief(still)(soft, full, 'shade');
  // clipped to where they are needed: only this small picture is drawn again when the chip leans
  let l = 1e9, r = -1e9, b = 0, t = 1e9;
  for (const { t: tr, look, cut } of out) { const calmer = look.quiet ? ' fade' : '', first = cut ? tr.run.slice(0, cut + 1) : tr.run; svg('path', { d: path(first), class: `${look.tone}${calmer}` }, still); if (cut) svg('path', { d: path(tr.run.slice(cut)), class: `${look.then}${calmer}` }, still); tr.el = svg('path', { class: look.tone }, roots) as SVGPathElement; for (const p of [tr.pad, tr.from]) { l = Math.min(l, p[0] - 30); r = Math.max(r, p[0] + 30); t = Math.min(t, p[1] - 30); b = Math.max(b, p[1] + 30); } }
  // on whole pixels of the page, or the two pictures would not meet exactly
  const down = E.top + scrollY; l = Math.floor(l + edge) - edge; r = Math.ceil(r + edge) - edge; t = Math.floor(t + down) - down; b = Math.ceil(b + down) - down;
  if (all.length) { roots.setAttribute('viewBox', `${l} ${t} ${r - l} ${b - t}`); Object.assign(roots.style, { left: `${l + edge}px`, top: `${t + ABOVE}px`, width: `${r - l}px`, height: `${b - t}px` }); }
  relief(still)(soft, full, 'shine'); under = [svg('path', { class: 'shade wide' }), svg('path', { class: 'shade' })]; roots.prepend(...under); over = svg('path', { class: 'shine' }, roots);
  // a hole on the same surface: a circle seen at an angle
  for (const [p, tone] of vias) { svg('ellipse', { cx: p[0], cy: p[1], rx: 3.9, ry: 2.6, class: 'shade' }, still); svg('ellipse', { cx: p[0], cy: p[1], rx: 3.9, ry: 2.6, class: `via ${tone}` }, still); }
  // the pads that can light up, in the picture itself: they lean with it
  pads.replaceChildren(); pads.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`); blink = new Map();
  for (const tr of all) { const K = scale * .0148 * (13.4 + ((tr.pad[1] - box.y) / (box.h / 936) - 201) * .0198) / 19.8, [x, y] = tr.pad, u: P = [678 * K, 220 * K], v: P = [-543 * K, 327 * K]; blink.set(tr, svg('path', { d: path([[x + u[0] + v[0], y + u[1] + v[1]], [x + u[0] - v[0], y + u[1] - v[1]], [x - u[0] - v[0], y - u[1] - v[1]], [x - u[0] + v[0], y - u[1] + v[1]]]) + 'z' }, pads)); }
}
/** On phones the first part of every trace hangs on its pad. */
function hang() { let d = ''; for (const t of all) { t.at = leant(t.pad); const p = path([...root(t), t.from]); d += p; t.el!.setAttribute('d', p); } for (const e of [...under, over]) e?.setAttribute('d', d); if (hot) litPath.setAttribute('d', path(line(hot))); }
/** The chip leans: degrees about x and y. */
export function leaning(x: number, y: number) { lean = [x, y]; if (near && !eye) hang(); }

// ---- the pulses
const line = (t: Trace) => t.dots ? t.dots.map((q) => q.c) : [...root(t), ...t.run];
function measure(l: P[]) { const s = [0]; for (let i = 1; i < l.length; i++) s.push(s[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1])); return s; }
function along(l: P[], s: number[], d: number): P { let i = 1; while (i < l.length - 1 && s[i] < d) i++; const f = clamp((d - s[i - 1]) / (s[i] - s[i - 1] || 1)); return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f]; }
const HALF = 84;
function send(t: Trace, bright = false) {
  const l = line(t), s = measure(l), long = s[s.length - 1], c = spare.pop() ?? document.createElement('canvas'), d = Math.min(devicePixelRatio || 1, 2); c.width = c.height = HALF * 2 * d; c.className = 'pulse'; board.append(c);
  pulses.push({ trace: t, s: 0, v: bright ? long / CALL : SPEED * (.8 + Math.random() * .5), tail: (bright ? 76 : 48) * (t.lane ? 1.25 : 1), bright, there: false, c }); blink.get(t)?.animate({ opacity: [0, 1, 0] }, { duration: bright ? 520 : 760, easing: 'ease-out' }); wake();
}
function drop(p: Pulse) { p.c.remove(); spare.push(p.c); pulses = pulses.filter((q) => q !== p); }
function frame(now: number) {
  run = 0; const dt = Math.min(.05, (now - last) / 1000); last = now;
  for (const p of [...pulses]) {
    const l = line(p.trace), s = measure(l), long = s[s.length - 1]; p.s += p.v * dt; if (p.s >= long + p.tail) { drop(p); continue; } if (p.s >= long && p.bright && !p.there) { p.there = true; reach(p.trace); }
    const h = along(l, s, Math.min(p.s, long)), g = p.c.getContext('2d')!, d = p.c.width / (HALF * 2); p.c.style.transform = `translate(${(h[0] + edge - HALF).toFixed(2)}px,${(h[1] + ABOVE - HALF).toFixed(2)}px)`; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, HALF * 2, HALF * 2); g.translate(HALF - h[0], HALF - h[1]); g.lineCap = 'round'; g.lineJoin = 'round';
    // at the end of the trace the light runs into the link and its tail follows; elsewhere it fades towards the end
    const fat = p.trace.lane ? 1.4 : 1, fades = p.trace.to < 0 && !(p.bright && p.trace.via) ? clamp((long - p.s) / 70) : 1, N = 18, far = (p.bright ? 7 : 5) * fat, glow = +named('--pulse-glow');
    // the tail in layers, each from its own start up to the head: they add up to an even fade, without a seam
    for (const [name, width, most] of [['--pulse-halo', far, Math.min(.6, .18 * glow * (p.bright ? 1.5 : 1))], ['--pulse-line', (p.bright ? 2.4 : 1.7) * fat, 1]] as [string, number, number][]) {
      let sum = 0; g.lineWidth = width; for (let i = 0; i < N; i++) { const a = p.s - p.tail * (1 - i / N), f = Math.min(.985, ((i + 1) / N) ** 1.6 * fades * most), more = (f - sum) / (1 - sum); sum = Math.max(sum, f); if (a >= long || more <= 0) continue; const from = clamp(a, 0, long), to = Math.min(p.s, long); g.beginPath(); g.moveTo(...along(l, s, from)); for (let j = 1; j < l.length; j++) if (s[j] > from && s[j] < to) g.lineTo(...l[j]); g.lineTo(...h); g.strokeStyle = faded(name, Math.round(255 * more)); g.stroke(); }
    }
    if (p.s < long) { const r = (p.bright ? 11 : 7.5) * (.8 + .2 * glow) * (fat > 1 ? 1.2 : 1), w = g.createRadialGradient(h[0], h[1], 0, h[0], h[1], r); w.addColorStop(0, faded('--trace-core', Math.round(255 * fades))); w.addColorStop(.2, faded('--trace-core', Math.round(255 * fades))); w.addColorStop(.3, faded('--pulse-line', Math.round(Math.min(255, 190 * (.7 + .3 * glow)) * fades))); w.addColorStop(.55, faded('--pulse-halo', Math.round(122 * (.6 + .4 * glow) * fades))); w.addColorStop(1, faded('--pulse-halo', 0)); g.fillStyle = w; g.beginPath(); g.arc(h[0], h[1], r, 0, 7); g.fill(); }
  }
  if (pulses.length && seen) run = requestAnimationFrame(frame);
}
const wake = () => { if (!run && seen) { last = performance.now(); run = requestAnimationFrame(frame); } };
/** Now and then one more, on a trace that has none. */
function next() { clearTimeout(timer); if (!seen || calm.matches) return; timer = window.setTimeout(() => { const free = all.filter((t) => !pulses.some((p) => p.trace === t)); if (free.length && pulses.length < MOST && !document.hidden) send(free[Math.floor(Math.random() * free.length)]); next(); }, PAUSE[0] + Math.random() ** 1.7 * (PAUSE[1] - PAUSE[0])); }

// ---- the links: a light fills them from where the trace arrives, and stays while the link is pointed at. The last one is the email address, where it runs through the letters and their underline
const goals: HTMLElement[] = [...links, mail], pointed = new Set<Element>(), held = (a: Element) => pointed.has(a) || a.matches(':focus-visible'), dims = new Map<Element, number>(); mail.dataset.text = mail.textContent!;
const dim = (a: HTMLElement, ms: number) => { clearTimeout(dims.get(a)); dims.set(a, window.setTimeout(() => { if (!held(a) && !pulses.some((p) => p.bright && !p.there && goals[p.trace.to] === a)) a.classList.remove('reached'); }, ms)); };
function arrive(k: number) { const a = goals[k]; if (!a) return; a.classList.add('reached'); dim(a, 900); }
/** The end of a trace: its link, or its via. */
function reach(t: Trace) { if (t.to >= 0) arrive(t.to); else if (t.via) flash(t); }
function flash(t: Trace) {
  const [x, y] = line(t).slice(-1)[0], e = document.createElement('i'); e.className = 'spark'; e.style.left = `${x + edge}px`; e.style.top = `${y + ABOVE}px`; if (t.lane) e.style.scale = '1.2 .7'; board.append(e);
  e.animate(calm.matches ? { opacity: [0, 1, 0] } : { opacity: [0, 1, 0], transform: ['scale(.3)', 'scale(1)', 'scale(1.35)'] }, { duration: 520, easing: 'ease-out' }).onfinish = () => e.remove();
}
function call(k: number) { const a = goals[k], t = all.find((q) => q.to === k); if (calm.matches || !t || !seen) { a.classList.add('reached'); dim(a, 900); } else if (!a.classList.contains('reached') && !pulses.some((p) => p.bright && !p.there && p.trace === t)) send(t, true); }
goals.forEach((a, k) => { a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { pointed.add(a); call(k); } }); a.addEventListener('pointerleave', () => { pointed.delete(a); dim(a, 60); }); a.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') call(k); }); a.addEventListener('focus', () => { if (a.matches(':focus-visible')) call(k); }); a.addEventListener('blur', () => dim(a, 60)); });

// ---- the traces themselves: found by where the pointer is, so nothing lies over the page. Words, buttons and links come first
let words: { l: number; r: number; t: number; b: number }[] = [], hot: Trace | null = null, finger = false, from: P = [0, 0]; const lit = svg('svg', { class: 'lit' }), litPath = svg('path', {}, lit); board.append(lit);
function find(X: number, Y: number, near: number): Trace | null {
  const E = end.getBoundingClientRect(); if (!seen || Y < E.top - ABOVE || Y > E.bottom) return null; const x = X - E.left, y = Y - E.top; if (words.some((w) => x > w.l - 1 && x < w.r + 1 && y > w.t - 3 && y < w.b + 3) || [...goals, ...others].some((g) => { const r = g.getBoundingClientRect(); return X >= r.left && X <= r.right && Y >= r.top && Y <= r.bottom; })) return null;
  let best: Trace | null = null; for (const t of all) { const l = line(t); for (let i = 1 + (t.lane?.open ?? 0); i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], dx = b[0] - a[0], dy = b[1] - a[1], f = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)), d = Math.hypot(a[0] + dx * f - x, a[1] + dy * f - y); if (d <= near) { near = d; best = t; } } } return best;
}
function point(t: Trace | null) { if (t === hot) return; hot = t; document.documentElement.classList.toggle('on-trace', !!t); lit.classList.toggle('on', !!t); if (t) litPath.setAttribute('d', t.lane ? strip(t, 'b', t.lane.open) : path(line(t))); }
// The runs go on in the margins of the page, beside the section: so the whole page is asked
const others = document.querySelectorAll<HTMLElement>('.up,.bar'); document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') if (seen || hot) point(e.buttons ? null : find(e.clientX, e.clientY, NEAR.mouse)); }, { passive: true }); document.documentElement.addEventListener('pointerleave', () => point(null)); addEventListener('scroll', () => point(null), { passive: true });
document.addEventListener('pointerdown', (e) => { finger = e.pointerType !== 'mouse'; from = [e.clientX, e.clientY]; });
// Taken before a link gets it, and judged by where the finger came down: a phone may move a tap that lies beside a link onto the link
document.addEventListener('click', (e) => {
  const on = e.target as Element; if (!end.contains(on) && on.closest?.('a,button,summary') || e.button || !e.detail || !finger && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) return; const t = find(...from, finger ? NEAR.touch : NEAR.mouse); if (!t) return; e.preventDefault(); e.stopPropagation();
  if (calm.matches) { blink.get(t)?.animate({ opacity: [0, 1, 0] }, { duration: 520 }); reach(t); } else if (pulses.filter((p) => p.bright).length < FULL) send(t, true);
}, { capture: true });

const again = () => { if (!near) return; const now = [end, show, mail, ...links].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.left, r.top - end.getBoundingClientRect().top].map(Math.round).join(); }).join(';'); if (now === size) return; size = now; pulses.forEach((p) => p.c.remove()); pulses = []; plan(); };
const sizes = new ResizeObserver(again); for (const e of [end, mail, ...links]) sizes.observe(e); document.fonts?.ready.then(again); img.addEventListener('load', again);
new IntersectionObserver((es) => { if (es[es.length - 1].isIntersecting) { near = true; again(); if (!eye) hang(); } }, { rootMargin: '60% 0px' }).observe(end);
new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; if (seen) { wake(); next(); } else { clearTimeout(timer); for (const p of [...pulses]) drop(p); } }, { threshold: .15 }).observe(end);
calm.addEventListener('change', () => { for (const p of [...pulses]) drop(p); next(); });
/** For the checks. */
export const seenNow = () => ({ board: !!eye, scale, box, words, lines: all.map((t) => ({ to: t.to, via: t.via, pad: t.at, line: line(t), way: t.lane?.way, open: t.lane?.open, sides: t.dots?.map((q) => [q.a, q.b]) })), pulses: pulses.map((p) => ({ to: p.trace.to, s: p.s, bright: p.bright })), running: !!run, edge });
