// Circuit-board traces in Contact, from the chip to the email address and the links, and out into the page around it. Where they run is worked out in traces-board.ts: in the plane of the board, seen by the camera of the chip's picture. They lie under that
// picture, so the package and its shadow cover them. Phones have a layout of their own (`phone` here), over their own picture. This file draws both, and moves what runs along them.
// A trace can be clicked: a light runs from the chip to its end, where the link lights up as if it were pointed at, or the via flashes. The link itself is never opened by that.
// The lines are drawn once, on a canvas (SVG on phones); a pulse is one small canvas that is moved, so the page is never drawn again as a whole.
import { clamp, mix } from './camera';
import { faded, named, theme } from './theme';
import { frame as gold, GOLD, HOLE, lens, onBoard, type Lens, type Line, type P, type Page } from './traces-board';
import type { Found } from './traces-check';
import { grid, lay } from './traces-plan';

interface Side { pads: number[]; at: (v: number, t: number) => P }
/** `lane`: on the board. All of it is `run` then, and `from` and `way` are not used. */
interface Trace { lane?: Line; pad: P; /** Where the fixed part begins, and the direction in which it leaves the chip. */ from: P; way: P; run: P[]; /** The link it ends at: 0 to 3 are the buttons, 4 is the email address, -1 is none. */ to: number; el?: SVGPathElement; at: P; /** Ends at a via, which can flash. */ via: boolean; loop?: Loop }
/** A ring on the board or the gold frame on the chip: lights run around it. */
interface Loop { name: 'inner' | 'outer' | 'frame'; s: number[]; /** All of it, softly: drawn once, only its opacity changes. */ glow: HTMLCanvasElement; /** What lies on it, by its place, and what a light does there as it passes. */ meets: [number, () => void][] }
interface Pulse { trace: Trace; s: number; v: number; tail: number; /** Called by a visitor. */ bright: boolean; there: boolean; c: HTMLCanvasElement; /** On the board, where nothing moves: its way, measured once. */ far?: number[]; /** Runs around a loop, and what it still passes. */ loop?: Trace; stops?: [number, () => void][] }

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
/** So much nearer, in pixels, a ring has to be than a trace. */
const TIE = 1;
/** The same on the board, where every light runs to something that can light up: at least three at a time where there is room, at most four. */
const CALM = { most: 4, pause: [180, 620], rest: [700, 1900], tail: 54 };
/** A light around a ring: seconds from the point that was clicked to where the two meet, and around the frame. How often a ring is the next to send one by itself. */
const ROUND = { ring: .95, frame: 1.1, own: .025 };

const end = document.querySelector<HTMLElement>('#contact')!, show = end.querySelector<HTMLElement>('.show')!, card = show.querySelector<HTMLElement>('.lean')!, img = card.querySelector('img')!, mail = end.querySelector<HTMLAnchorElement>('.mail a')!, links = [...end.querySelectorAll<HTMLAnchorElement>('nav a')], calm = matchMedia('(prefers-reduced-motion: reduce)');
const svg = (name: string, a: Record<string, string | number> = {}, to?: Element) => { const e = document.createElementNS(NS, name); for (const k in a) e.setAttribute(k, String(a[k])); to?.append(e); return e; };
const board = document.createElement('div'), field = document.createElement('canvas'), still = svg('svg'), roots = svg('svg'), pads = svg('svg', { class: 'blink', 'aria-hidden': 'true' }); board.className = 'traces'; board.setAttribute('aria-hidden', 'true'); field.className = 'field'; board.append(field, still, roots); end.append(board); card.append(pads);
/** On the board: the leads from the pads to the lines, over the picture of the chip. */
const wires = svg('svg', { class: 'wires', 'aria-hidden': 'true' }), wire = svg('path', {}, wires), warm = svg('path', { class: 'warm' }, wires); show.append(wires);
/** The rings and the frame, and the frame a little brighter while it is pointed at. */
let loops: Trace[] = []; const rim = svg('path', { class: 'rim' });
let all: Trace[] = [], pulses: Pulse[] = [], spare: HTMLCanvasElement[] = [], lean = [0, 0], size = '', seen = false, near = false, run = 0, last = 0, timer = 0, blink = new Map<Trace, Element>(), under: Element[] = [], over: Element | null = null, edge = 0, rise = ABOVE, scale = 1, box = { x: 0, y: 0, w: 1, h: 1 };
let onto = (p: P): P => p;
/** On the board: the eye. */
let eye: Lens | null = null;

const path = (l: P[]) => l.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('');
/** Without the points that lie on each other. */
const clean = (l: P[]) => l.filter((p, i) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > .05);
/** The pad in the picture that leans towards the mouse: the same turn as in contact.ts. */
function leant([x, y]: P): P {
  if (!lean[0] && !lean[1]) return [x, y]; const ox = box.x + box.w * (eye ? .517 : .5), oy = box.y + box.h * (eye ? .369 : .46), a = lean[0] * Math.PI / 180, b = lean[1] * Math.PI / 180, X = x - ox, Y = y - oy, x1 = X * Math.cos(b), z1 = -X * Math.sin(b), y2 = Y * Math.cos(a) - z1 * Math.sin(a), z2 = Y * Math.sin(a) + z1 * Math.cos(a), k = 1500 / (1500 - z2); return [ox + x1 * k, oy + y2 * k];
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
function underline(y: number) { const r = mail.getBoundingClientRect(), d = devicePixelRatio || 1, down = onBoard() ? scrollY : 0; return Math.round(((r.top + r.bottom) / 2 + down + parseFloat(getComputedStyle(mail).fontSize) * .62) * d + .06) / d + .5 - down - y; }

interface Look { tone: string; /** From here on, after a via, the other metal. */ then?: string; cut?: number; via?: boolean; to?: number; round?: number | number[]; quiet?: boolean }
/** Where things stand in the section. */
function measured() {
  const E = end.getBoundingClientRect(), S = show.getBoundingClientRect(), R = (e: Element) => { const r = e.getBoundingClientRect(); return { l: r.left - E.left, r: r.right - E.left, t: r.top - E.top, b: r.bottom - E.top }; };
  const head = letters(end.querySelector('h2')!, E.left, E.top), when = letters(end.querySelector('.when')!, E.left, E.top), address = letters(mail, E.left, E.top); edge = E.left; words = [...head, ...when, ...address]; return { E, S, R, head, address, nav: links.map(R), rule: underline(E.top) };
}
function plan() {
  all = []; point(null); const on = onBoard(); end.classList.toggle('on-board', on); eye = null; if (on) table(); else { for (const a of goals) a.style.removeProperty('--trace-light'); wire.removeAttribute('d'); for (const t of loops) t.loop!.glow.remove(); loops = []; rise = ABOVE; board.style.top = ''; phone(); hang(); }
}
/** The board: fine lines in its plane, all worked out in traces-board.ts. It lies still: only the chip leans, and as every trace begins below it, nothing comes apart. */
function table() {
  const { E, S, nav, rule } = measured(), W = E.width, H = E.height, dpr = devicePixelRatio || 1, off = E.top + scrollY; box = { x: S.left - E.left, y: S.top - E.top, w: S.width, h: S.width * 624 / 1180 }; const L = eye = lens(box.x, box.y, box.w); scale = L.scale;
  /** The middle of a pixel of the screen: a level line lies there with a full core. */
  const pixel = (o: number) => (v: number) => (Math.floor((v + o) * dpr) + .5) / dpr - o, foot = document.documentElement.scrollHeight - innerHeight - off, r = document.querySelector('.up')!.getBoundingClientRect(), up = { l: r.left - E.left - 16, r: 1e4, t: r.top + foot - 14, b: 1e4 }, solid = [...words, ...nav];
  /** The words with the links are one quiet area, from the edge of the page on. */
  const talk = { l: -1e4, r: Math.max(...solid.map((q) => q.r)) + 24, t: Math.min(...solid.map((q) => q.t)) - 30, b: Math.max(...nav.map((q) => q.b)) + 12 };
  rise = ABOVE + (off - ABOVE) - Math.floor(off - ABOVE); // the section begins somewhere between two pixels, the drawing must not, or all lines would be blurred
  const page: Page = { field: { l: 1 - edge, r: W + edge - 1, t: 4 - rise, b: H - 3 }, shut: [talk, up], links: nav, mail: [mail.getBoundingClientRect().right - E.left, rule], snap: pixel(off), across: pixel(edge), unit: 1 / dpr }, lines = lay(L, page);
  if (import.meta.env.DEV) void import('./traces-check').then(({ check }) => { found = check(lines, lay(L, page), page, [...words, ...nav], grid(L)); if (found.flaws.length) console.error('traces:', found.flaws.slice(0, 6)); });
  for (const lane of lines) {
    const c = (lane.pad ? [0, 1].map((k) => lane.pad!.reduce((n, p) => n + p[k], 0) / 4) : lane.run[0]) as P; all.push({ lane, pad: c, from: c, way: [0, 0], run: lane.run, to: lane.to, at: c, via: lane.via });
  }
  for (const t of loops) t.loop!.glow.remove(); const loop = (t: Trace, name: Loop['name']) => { const glow = document.createElement('canvas'); glow.className = 'glow'; if (name === 'frame') card.append(glow); else field.after(glow); t.loop = { name, s: measure(t.run), glow, meets: [] }; loops.push(t); }; loops = []; for (const t of all) if (t.lane!.ring) loop(t, t.lane!.ring);
  { const run = gold(L), a = run[0]; loop({ lane: { run, way: run, open: 0, light: [[0, 1], [1e5, 1]], tone: 1, layer: 9, pad: null, to: -1, via: false, group: -1, side: null }, pad: a, from: a, way: [0, 0], run, to: -1, at: a, via: false }, 'frame'); }
  // the vias of the grid on a ring, and the pads that are joined to it
  for (const { run, loop: o } of loops) if (o!.name !== 'frame') for (const t of all) for (const p of t.lane!.joined ? [t.run[t.run.length - 1]] : t.lane!.dots ?? []) { const [d, away] = place(run, o!.s, p); if (away < .8) o!.meets.push([d, t.lane!.joined ? () => { spark(p); warmth(t, 760); glint(t); } : () => spark(p, true)]); }
  wires.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`); strap();
  board.style.top = `${-rise}px`; board.style.left = `${-edge}px`; board.style.width = `${W + 2 * edge}px`; lit.setAttribute('viewBox', `${-edge} ${-rise} ${W + 2 * edge} ${H + rise}`); still.replaceChildren(); roots.replaceChildren(); draw();
  pads.replaceChildren(); pads.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`); blink = new Map(); for (const t of all) if (t.lane!.pad) blink.set(t, svg('path', { d: path(t.lane!.pad) + 'z' }, pads));
  rim.setAttribute('d', path(gold(L)) + 'z'); rim.setAttribute('stroke-width', `${2.6 * GOLD * scale}`); pads.append(rim);
}
/** The lead of a line: its pad leans with the chip, the line on the board lies still. */
const lead = (t: Trace) => { const l = t.lane?.lead; return l ? path([...l.chip.map(leant), ...l.joint ? [l.joint] : []]) : ''; };
function strap() { wire.setAttribute('d', all.map(lead).join('')); warm.setAttribute('d', hot ? lead(hot) : ''); }
/** How bright a line is, as a gradient: from where to where on the page, and its steps. No line ever turns back, so the direction of its last part can measure all of it. */
function ramp({ run, way, light }: Line): { a: P; b: P; steps: P[] } {
  const p = eye!.to(way[way.length - 2]), q = eye!.to(way[way.length - 1]), d = Math.hypot(q[0] - p[0], q[1] - p[1]), u: P = [(q[0] - p[0]) / d, (q[1] - p[1]) / d], s = measure(run), at = light.map(([l]) => { const [x, y] = along(run, s, l); return (x - q[0]) * u[0] + (y - q[1]) * u[1]; }), from = Math.min(...at), to = Math.max(...at); let last = 0;
  return { a: [q[0] + u[0] * from, q[1] + u[1] * from], b: [q[0] + u[0] * to, q[1] + u[1] * to], steps: light.map(([, v], i) => [last = Math.max(last, clamp((at[i] - from) / (to - from || 1))), v]) };
}
/** From the section to the top left corner of what a moving light is drawn in: the board, or the chip, which leans with all that lies on it. */
const origin = (chip: boolean): P => chip ? [-box.x, -box.y] : [edge, rise];
/** Draws all lines of the board, once: again only when the page changes its size or its theme. */
function draw() {
  const dpr = Math.min(devicePixelRatio || 1, 3), g = field.getContext('2d')!; field.width = Math.round(parseFloat(board.style.width) * dpr); field.height = Math.round((end.offsetHeight + rise) * dpr); field.style.width = `${field.width / dpr}px`; field.style.height = `${field.height / dpr}px`; g.setTransform(dpr, 0, 0, dpr, edge * dpr, rise * dpr); g.lineJoin = 'round';
  const glow = +named('--t-glow'), last = +named('--t-last') || 1, order = [...all].sort((a, b) => b.lane!.layer - a.lane!.layer || b.lane!.tone - a.lane!.tone);
  const strokes = (t: Trace) => { const { a, b, steps } = ramp(t.lane!), way = new Path2D(path(t.run)), even = steps.every(([, v]) => v === steps[0][1]); return (name: string, width: number, much: number) => { const tint = (v: number) => faded(name, Math.round(255 * v ** last * much)), c = g.createLinearGradient(...a, ...b); for (const [at, v] of steps) c.addColorStop(at, tint(v)); g.strokeStyle = even ? tint(steps[0][1]) : c; g.lineWidth = width; g.stroke(way); }; };
  if (glow) for (const t of order) if (t.lane!.tone < 3) { const f = strokes(t); for (const [w, m] of [[6, .35], [4, .5], [2.6, .8]]) f(`--t-${t.lane!.tone}`, w, glow * m); }
  for (const t of order) strokes(t)(`--t-${t.lane!.tone}`, [1.25, 1.1, 1][t.lane!.tone - 1], 1);
  // vias: a hole and a fine ring, circles seen at an angle
  for (const t of order) for (const [x, y] of [...t.via ? [t.run.at(-1)!] : [], ...t.lane!.dots ?? []]) { const r = clamp(HOLE * scale, 2.1, 3.4), ring = new Path2D(); ring.ellipse(x, y, r, r * .58, 0, 0, 7); g.globalCompositeOperation = 'destination-out'; g.fill(ring); g.globalCompositeOperation = 'source-over'; if (t.lane!.joined) { const dot = new Path2D(); dot.ellipse(x, y, r + .3, (r + .3) * .6, 0, 0, 7); g.fillStyle = named('--t-1'); g.fill(dot); continue; } g.lineWidth = 1.1; g.strokeStyle = faded(`--t-${t.lane!.dots ? 2 : t.lane!.tone}`, Math.round(255 * (t.lane!.dots ? 1 : lightAt(t.lane!, x === t.run[0][0] ? 0 : 1e5)))); g.stroke(ring); }
  // the glow of a ring and of the frame, each on a canvas just large enough
  for (const { run, loop: o } of loops) {
    const M = 16, c = o!.glow, [ox, oy] = origin(o!.name === 'frame'), x = Math.floor(Math.min(...run.map((p) => p[0])) + ox - M), y = Math.floor(Math.min(...run.map((p) => p[1])) + oy - M), w = Math.ceil(Math.max(...run.map((p) => p[0])) + ox + M) - x, h = Math.ceil(Math.max(...run.map((p) => p[1])) + oy + M) - y, q = c.getContext('2d')!, way = new Path2D(path(run) + 'z');
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); Object.assign(c.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); q.setTransform(dpr, 0, 0, dpr, (ox - x) * dpr, (oy - y) * dpr); q.lineJoin = 'round'; const much = +named('--t-shine');
    for (const [name, width, v] of [['--t-halo', 22, .03], ['--t-halo', 14, .05], ['--t-halo', 8, .08], ['--t-halo', 4, .12], ['--t-run', 1.4, .3]] as [string, number, number][]) { q.lineWidth = width; q.strokeStyle = faded(name, Math.round(255 * Math.min(1, v * (width > 3 ? much : 1)))); q.stroke(way); }
  }
}
theme.onset(() => { if (eye) draw(); });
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
  field.width = field.height = 0;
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
export function leaning(x: number, y: number) { lean = [x, y]; if (near) if (eye) strap(); else hang(); }

// ---- the pulses
const line = (t: Trace) => t.lane ? t.run : [...root(t), ...t.run];
function measure(l: P[]) { const s = [0]; for (let i = 1; i < l.length; i++) s.push(s[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1])); return s; }
function along(l: P[], s: number[], d: number): P { let i = 1; while (i < l.length - 1 && s[i] < d) i++; const f = clamp((d - s[i - 1]) / (s[i] - s[i - 1] || 1)); return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f]; }
const HALF = 84;
function send(t: Trace, bright = false) {
  const l = line(t), s = measure(l), long = s[s.length - 1], c = spare.pop() ?? document.createElement('canvas'), d = Math.min(devicePixelRatio || 1, 2); c.width = c.height = HALF * 2 * d; c.style.width = c.style.height = ''; c.className = 'pulse'; board.append(c);
  pulses.push({ trace: t, s: 0, v: bright ? long / CALL : SPEED * (.8 + Math.random() * .5), tail: bright ? 76 : t.lane ? CALM.tail : 48, bright, there: false, c }); warmth(t, bright ? 520 : 760); wake();
}
/** The pad of a line lights up, with its lead. */
function warmth(t: Trace, duration: number) { const l = t.lane; if (!l?.pad) { blink.get(t)?.animate({ opacity: [0, 1, 0] }, { duration, easing: 'ease-out' }); return; } const pad = l.pad.map(leant); flare(show, [-box.x, -box.y], [[path(pad) + 'z', 'pad'], [lead(t), '']], [...pad, ...l.lead?.chip.map(leant) ?? [], ...l.lead?.joint ? [l.lead.joint] : []], duration); }
/** And the line itself, from the chip to its ring. */
const glint = (t: Trace) => { const l = t.run.slice(t.lane!.open); flare(board, [edge, rise], [[path(l), '']], l, 760); };
/** A light that comes and goes in one place: a picture of its own, just large enough, of which only the opacity changes. As a part of a large one it would have all of that painted again and again. */
function flare(to: Element, [ox, oy]: P, parts: [string, string][], all: P[], duration: number) {
  const M = 4, x = Math.floor(Math.min(...all.map((p) => p[0])) + ox - M), y = Math.floor(Math.min(...all.map((p) => p[1])) + oy - M), w = Math.ceil(Math.max(...all.map((p) => p[0])) + ox + M) - x, h = Math.ceil(Math.max(...all.map((p) => p[1])) + oy + M) - y, e = svg('svg', { class: 'flare', viewBox: `${x - ox} ${y - oy} ${w} ${h}` }) as SVGSVGElement; Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  for (const [d, kind] of parts) if (d) svg('path', { d, class: kind }, e); to.append(e); e.animate({ opacity: [0, 1, 0] }, { duration, easing: 'ease-out' }).onfinish = () => e.remove();
}
/** Where on a line a point lies, or the place on it that is nearest, and how far that is. */
function place(l: P[], s: number[], [x, y]: P): [number, number] { let d = 0, away = 1e9; for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], dx = b[0] - a[0], dy = b[1] - a[1], f = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)), m = Math.hypot(a[0] + dx * f - x, a[1] + dy * f - y); if (m < away) { away = m; d = s[i - 1] + (s[i] - s[i - 1]) * f; } } return [d, away]; }
/** Lights around a loop, from one place of it: two around a ring, which meet on the other side, one around the frame. All of the loop glows until they are gone. */
function circle(t: Trace, from: number, bright: boolean) {
  const { name, s, meets, glow } = t.loop!, long = s[s.length - 1], ring = name !== 'frame', way = ring ? long / 2 : long, tail = bright ? 76 : CALM.tail, v = bright ? way / (ring ? ROUND.ring : ROUND.frame) : SPEED * (.8 + Math.random() * .5), turn = (d: number) => (d % long + long) % long;
  for (const to of ring ? [1, -1] : [1]) {
    const mids = s.slice(1).map((d, i): [number, P] => [turn((d - from) * to), t.run[i + 1]]).filter(([d]) => d > .05 && d < way - .05).sort((a, b) => a[0] - b[0]).map(([, p]) => p), run = clean([along(t.run, s, from), ...mids, along(t.run, s, turn(from + way * to))]), stops = meets.map(([d, hit]): [number, () => void] => [turn((d - from) * to), hit]).filter(([d]) => to > 0 ? d <= way : d < way && d > 0).sort((a, b) => a[0] - b[0]);
    const c = spare.pop() ?? document.createElement('canvas'); c.width = 0; c.className = 'pulse'; (ring ? board : card).append(c); pulses.push({ trace: { ...t, loop: undefined, run, lane: { ...t.lane!, run } }, s: 0, v, tail, bright, there: false, c, loop: t, stops });
  }
  shine(glow, 1000 * (way + tail) / v + 420, bright ? 1 : .6); wake();
}
/** The glow comes, stays and goes, from however bright it is now. */
function shine(c: HTMLCanvasElement, duration: number, most: number) { const from = +getComputedStyle(c).opacity; for (const a of c.getAnimations()) a.cancel(); c.animate({ opacity: [from, most, most, 0], offset: [0, Math.min(.3, 260 / duration), Math.max(.5, 1 - 620 / duration), 1], easing: 'ease-in-out' }, { duration }); }
/** How bright a line of the board is at a place. */
const lightAt = ({ light }: Line, d: number) => { let i = 1; while (i < light.length - 1 && light[i][0] < d) i++; const [a, b] = [light[i - 1], light[i]]; return mix(a[1], b[1], clamp((d - a[0]) / (b[0] - a[0] || 1))); };
/** On the board: a short soft light, in a canvas just large enough for its tail. */
function glide(p: Pulse, l: P[], s: number[], long: number) {
  const M = 12, dpr = Math.min(devicePixelRatio || 1, 2), [ox, oy] = origin(p.loop?.loop?.name === 'frame'), box = p.tail + 2 * M, a0 = clamp(p.s - p.tail, 0, long), a1 = Math.min(p.s, long), h = along(l, s, a1), part = [along(l, s, a0), ...l.filter((_, i) => s[i] > a0 && s[i] < a1), h], x = Math.floor(Math.min(...part.map((q) => q[0])) + ox - M), y = Math.floor(Math.min(...part.map((q) => q[1])) + oy - M);
  if (p.c.width !== Math.ceil(box * dpr)) { p.c.width = p.c.height = Math.ceil(box * dpr); p.c.style.width = p.c.style.height = `${Math.ceil(box * dpr) / dpr}px`; } p.c.style.transform = `translate(${x}px,${y}px)`;
  // it comes in softly, and is as strong as its line is bright
  const g = p.c.getContext('2d')!, fades = Math.min(1, lightAt(p.trace.lane!, a1) * 1.25) * (p.bright ? 1 : clamp(p.s / 60)), N = 20; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, box + 1, box + 1); g.translate(ox - x, oy - y); g.lineCap = 'butt'; g.lineJoin = 'round';
  for (const [c, width, most] of [['--t-halo', 5, p.bright ? .3 : .2], ['--t-run', p.bright ? 2 : 1.6, 1]] as [string, number, number][]) {
    let sum = 0; g.lineWidth = width; for (let i = 0; i < N; i++) { const a = p.s - p.tail * (1 - i / N), f = Math.min(.985, ((i + 1) / N) ** 1.8 * fades * most), more = (f - sum) / (1 - sum); sum = Math.max(sum, f); if (a >= long || more <= 0) continue; const from = clamp(a, 0, long); g.beginPath(); g.moveTo(...along(l, s, from)); for (let j = 1; j < l.length; j++) if (s[j] > from && s[j] < a1) g.lineTo(...l[j]); g.lineTo(...h); g.strokeStyle = faded(c, Math.round(255 * more)); g.stroke(); }
  }
  if (p.s < long) { const r = p.bright ? 8 : 6, w = g.createRadialGradient(...h, 0, ...h, r); for (const [at, c, v] of [[0, '--t-spark', 1], [.16, '--t-spark', 1], [.32, '--t-run', .7], [.55, '--t-halo', .28], [1, '--t-halo', 0]] as [number, string, number][]) w.addColorStop(at, faded(c, Math.round(255 * v * fades))); g.fillStyle = w; g.beginPath(); g.arc(...h, r, 0, 7); g.fill(); }
}
function drop(p: Pulse) { p.c.remove(); spare.push(p.c); pulses = pulses.filter((q) => q !== p); }
function frame(now: number) {
  run = 0; const dt = Math.min(.05, (now - last) / 1000); last = now;
  for (const p of [...pulses]) {
    const l = line(p.trace), s = p.trace.lane ? p.far ??= measure(l) : measure(l), long = s[s.length - 1]; p.s += p.v * dt; while (p.stops?.length && p.s >= p.stops[0][0]) p.stops.shift()![1](); if (p.s >= long + p.tail) { drop(p); continue; } if (p.s >= long && (p.bright || p.trace.lane) && !p.there) { p.there = true; reach(p.trace, p.bright); }
    if (p.trace.lane) { glide(p, l, s, long); continue; }
    const h = along(l, s, Math.min(p.s, long)), g = p.c.getContext('2d')!, d = p.c.width / (HALF * 2); p.c.style.transform = `translate(${(h[0] + edge - HALF).toFixed(2)}px,${(h[1] + ABOVE - HALF).toFixed(2)}px)`; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, HALF * 2, HALF * 2); g.translate(HALF - h[0], HALF - h[1]); g.lineCap = 'round'; g.lineJoin = 'round';
    // at the end of the trace the light runs into the link and its tail follows; elsewhere it fades towards the end
    const fades = p.trace.to < 0 && !(p.bright && p.trace.via) ? clamp((long - p.s) / 70) : 1, N = 18, far = p.bright ? 7 : 5, glow = +named('--pulse-glow');
    // the tail in layers, each from its own start up to the head: they add up to an even fade, without a seam
    for (const [name, width, most] of [['--pulse-halo', far, Math.min(.6, .18 * glow * (p.bright ? 1.5 : 1))], ['--pulse-line', p.bright ? 2.4 : 1.7, 1]] as [string, number, number][]) {
      let sum = 0; g.lineWidth = width; for (let i = 0; i < N; i++) { const a = p.s - p.tail * (1 - i / N), f = Math.min(.985, ((i + 1) / N) ** 1.6 * fades * most), more = (f - sum) / (1 - sum); sum = Math.max(sum, f); if (a >= long || more <= 0) continue; const from = clamp(a, 0, long), to = Math.min(p.s, long); g.beginPath(); g.moveTo(...along(l, s, from)); for (let j = 1; j < l.length; j++) if (s[j] > from && s[j] < to) g.lineTo(...l[j]); g.lineTo(...h); g.strokeStyle = faded(name, Math.round(255 * more)); g.stroke(); }
    }
    if (p.s < long) { const r = (p.bright ? 11 : 7.5) * (.8 + .2 * glow), w = g.createRadialGradient(h[0], h[1], 0, h[0], h[1], r); w.addColorStop(0, faded('--trace-core', Math.round(255 * fades))); w.addColorStop(.2, faded('--trace-core', Math.round(255 * fades))); w.addColorStop(.3, faded('--pulse-line', Math.round(Math.min(255, 190 * (.7 + .3 * glow)) * fades))); w.addColorStop(.55, faded('--pulse-halo', Math.round(122 * (.6 + .4 * glow) * fades))); w.addColorStop(1, faded('--pulse-halo', 0)); g.fillStyle = w; g.beginPath(); g.arc(h[0], h[1], r, 0, 7); g.fill(); }
  }
  if (pulses.length && seen) run = requestAnimationFrame(frame);
}
const wake = () => { if (!run && seen) { last = performance.now(); run = requestAnimationFrame(frame); } };
/** Now and then one more, on a trace that has none. */
function next() {
  clearTimeout(timer); if (!seen || calm.matches) return; const most = eye ? CALM.most : MOST, pause = !eye ? PAUSE : pulses.length < most - 1 ? CALM.pause : CALM.rest;
  timer = window.setTimeout(() => {
    // a ring needs room for two lights
    const rings = loops.filter((t) => t.loop!.name !== 'frame' && !pulses.some((p) => p.loop === t)); if (eye && !document.hidden && rings.length && pulses.length + 2 <= most && Math.random() < ROUND.own) { const t = rings[Math.floor(Math.random() * rings.length)]; circle(t, Math.random() * t.loop!.s[t.loop!.s.length - 1], false); next(); return; }
    const free = all.filter((t) => !pulses.some((p) => p.trace === t || eye && p.trace.lane!.group === t.lane!.group) && (!eye || t.via || t.to >= 0)); if (free.length && pulses.length < most && !document.hidden) send(free[Math.floor(Math.random() * free.length)]); next(); }, pause[0] + Math.random() ** 1.7 * (pause[1] - pause[0]));
}

// ---- the links: a light fills them from where the trace arrives, and stays while the link is pointed at. The last one is the email address, where it runs through the letters and their underline
const goals: HTMLElement[] = [...links, mail], pointed = new Set<Element>(), held = (a: Element) => pointed.has(a) || a.matches(':focus-visible'), dims = new Map<Element, number>(); mail.dataset.text = mail.textContent!;
const dim = (a: HTMLElement, ms: number) => { clearTimeout(dims.get(a)); dims.set(a, window.setTimeout(() => { if (!held(a) && !pulses.some((p) => p.bright && !p.there && goals[p.trace.to] === a)) a.classList.remove('reached'); }, ms)); };
function arrive(k: number) { const a = goals[k]; if (!a) return; a.classList.add('reached'); dim(a, 900); }
/** The end of a trace: its link, or its via. */
function reach(t: Trace, called = true) { if (t.to >= 0 && called) arrive(t.to); else if (t.to >= 0) touch(t.to); else if (t.via) flash(t); }
/** A light that came by itself: the link only answers with a soft edge, it does not look as if it were pointed at. */
function touch(k: number) { const a = goals[k]; a.classList.add('touched'); setTimeout(() => a.classList.remove('touched'), 420); }
const flash = (t: Trace) => spark(line(t).slice(-1)[0]);
function spark([x, y]: P, small = false) {
  const e = document.createElement('i'); e.className = small ? 'spark small' : 'spark'; e.style.left = `${x + edge}px`; e.style.top = `${y + rise}px`; if (eye) e.classList.add('flat'); board.append(e);
  e.animate(calm.matches ? { opacity: [0, 1, 0] } : { opacity: [0, 1, 0], transform: ['scale(.3)', 'scale(1)', 'scale(1.35)'] }, { duration: 520, easing: 'ease-out' }).onfinish = () => e.remove();
}
function call(k: number) { const a = goals[k], t = all.find((q) => q.to === k); if (calm.matches || !t || !seen) { a.classList.add('reached'); dim(a, 900); } else if (!a.classList.contains('reached') && !pulses.some((p) => p.bright && !p.there && p.trace === t)) send(t, true); }
goals.forEach((a, k) => { a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { pointed.add(a); call(k); } }); a.addEventListener('pointerleave', () => { pointed.delete(a); dim(a, 60); }); a.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') call(k); }); a.addEventListener('focus', () => { if (a.matches(':focus-visible')) call(k); }); a.addEventListener('blur', () => dim(a, 60)); });

// ---- the traces themselves: found by where the pointer is, so nothing lies over the page. Words, buttons and links come first
let words: { l: number; r: number; t: number; b: number }[] = [], hot: Trace | null = null, finger = false, from: P = [0, 0]; const lit = svg('svg', { class: 'lit' }), litLight = svg('linearGradient', { id: 't-lit', gradientUnits: 'userSpaceOnUse' }, svg('defs', {}, lit)), litPath = svg('path', {}, lit); board.append(lit);
/** A loop where it is seen now: the frame leans with the chip. */
const around = (t: Trace) => t.loop!.name === 'frame' ? t.run.map(leant) : t.run;
function find(X: number, Y: number, near: number): Trace | null {
  const E = end.getBoundingClientRect(); if (!seen || Y < E.top - ABOVE || Y > E.bottom) return null; const x = X - E.left, y = Y - E.top; if (words.some((w) => x > w.l - 1 && x < w.r + 1 && y > w.t - 3 && y < w.b + 3) || [...goals, ...others].some((g) => { const r = g.getBoundingClientRect(); return X >= r.left && X <= r.right && Y >= r.top && Y <= r.bottom; })) return null;
  const most = near; let best: Trace | null = null; for (const t of all) { if (t.lane && !t.lane.side) continue; const l = line(t).slice(t.lane?.open ?? 0), d = place(l, measure(l), [x, y])[1]; if (d <= near) { near = d; best = t; } }
  // the rings and the frame only where no trace is as near
  if (best) near -= TIE; for (const t of loops) { const d = place(around(t), t.loop!.s, [x, y])[1]; if (d <= Math.min(near, most)) { near = d; best = t; } } return best;
}
function point(t: Trace | null) { if (t === hot) return; hot = t; warm.setAttribute('d', t ? lead(t) : ''); document.documentElement.classList.toggle('on-trace', !!t); lit.classList.toggle('on', !!t && t.loop?.name !== 'frame'); rim.classList.toggle('on', t?.loop?.name === 'frame'); if (t && t.loop?.name !== 'frame') { litPath.setAttribute('d', path(line(t).slice(t.lane?.open ?? 0))); if (t.lane) { const { a, b, steps } = ramp(t.lane); for (const [k, v] of [['x1', a[0]], ['y1', a[1]], ['x2', b[0]], ['y2', b[1]]] as [string, number][]) litLight.setAttribute(k, `${v}`); litLight.replaceChildren(...steps.map(([at, v]) => svg('stop', { offset: at, 'stop-opacity': v }))); } } }
// The runs go on in the margins of the page, beside the section: so the whole page is asked
const others = document.querySelectorAll<HTMLElement>('.up,.bar'); document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') if (seen || hot) point(e.buttons ? null : find(e.clientX, e.clientY, NEAR.mouse)); }, { passive: true }); document.documentElement.addEventListener('pointerleave', () => point(null)); addEventListener('scroll', () => point(null), { passive: true });
document.addEventListener('pointerdown', (e) => { finger = e.pointerType !== 'mouse'; from = [e.clientX, e.clientY]; });
// Taken before a link gets it, and judged by where the finger came down: a phone may move a tap that lies beside a link onto the link
document.addEventListener('click', (e) => {
  const on = e.target as Element; if (!end.contains(on) && on.closest?.('a,button,summary') || e.button || !e.detail || !finger && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) return; const t = find(...from, finger ? NEAR.touch : NEAR.mouse); if (!t) return; e.preventDefault(); e.stopPropagation();
  if (t.loop) { const E = end.getBoundingClientRect(); if (calm.matches) shine(t.loop.glow, 900, 1); else if (pulses.filter((p) => p.bright).length < FULL) circle(t, place(around(t), t.loop.s, [from[0] - E.left, from[1] - E.top])[0], true); return; }
  if (calm.matches) { blink.get(t)?.animate({ opacity: [0, 1, 0] }, { duration: 520 }); reach(t); } else if (pulses.filter((p) => p.bright).length < FULL) send(t, true);
}, { capture: true });

const again = () => { if (!near) return; const now = [end, show, mail, ...links].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.left, r.top - end.getBoundingClientRect().top].map(Math.round).join(); }).join(';') + (onBoard() ? ((end.getBoundingClientRect().top + scrollY) % 1).toFixed(2) : ''); if (now === size) return; size = now; pulses.forEach((p) => p.c.remove()); pulses = []; plan(); };
const sizes = new ResizeObserver(again); for (const e of [document.body, end, mail, ...links]) sizes.observe(e); document.fonts?.ready.then(again); img.addEventListener('load', again);
new IntersectionObserver((es) => { if (es[es.length - 1].isIntersecting) { near = true; again(); if (!eye) hang(); } }, { rootMargin: '60% 0px' }).observe(end);
new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; if (seen) { wake(); next(); } else { clearTimeout(timer); for (const p of [...pulses]) drop(p); } }, { threshold: .15 }).observe(end);
calm.addEventListener('change', () => { for (const p of [...pulses]) drop(p); next(); });
/** For the checks. */
let found: Found | null = null; export const seenNow = () => ({ board: !!eye, found, scale, box, words, lines: all.map((t) => ({ to: t.to, via: t.via, pad: t.at, line: line(t), way: t.lane?.way, open: t.lane?.open, tone: t.lane?.tone, layer: t.lane?.layer, light: t.lane?.light, group: t.lane?.group, side: t.lane?.side && [t.lane.side.x, t.lane.side.u], pin: t.lane?.pin, joined: t.lane?.joined, lead: t.lane?.lead, dots: t.lane?.dots })), loops: loops.map((t) => ({ name: t.loop!.name, line: around(t), glow: +getComputedStyle(t.loop!.glow).opacity, meets: t.loop!.meets.length, long: t.loop!.s[t.loop!.s.length - 1] })), pulses: pulses.map((p) => ({ to: p.trace.to, s: p.s, bright: p.bright, loop: p.loop?.loop?.name, v: p.v })), running: !!run, edge });
/** Whether a trace lies under something that stands over the page. */
export const crossed = (r: DOMRect) => { if (!eye || !near) return false; const E = end.getBoundingClientRect(); return all.some((t) => t.run.some((b, i) => { if (!i) return false; const a = t.run[i - 1], x = (v: number) => v + E.left, y = (v: number) => v + E.top; return Math.max(x(a[0]), x(b[0])) > r.left - 6 && Math.min(x(a[0]), x(b[0])) < r.right + 6 && Math.max(y(a[1]), y(b[1])) > r.top - 6 && Math.min(y(a[1]), y(b[1])) < r.bottom + 6; })); };
