// The board under the chip in Contact, for everything that is not a phone: the camera that sees it, and the router that lays lines on it. What is to be routed stands in traces-plan.ts.
// The router works in the plane of the board, on a fixed grid that lies square to the chip, in eight directions. It lays groups of parallel lines, one group after the other: each looks for the first place where all of its
// lines can turn and go on, clear of the package, of the lines that are there already and of the words on the page. So a group follows the outline of the one before it, like contour lines. Nothing here is random.
import { clamp, FOV, smooth } from './camera';

export type P = [number, number];
/** Phones held upright keep a layout of their own (traces.ts). The same condition stands at the pictures in index.html and in style.css. */
const upright = matchMedia('(max-width:899px) and (min-height:561px) and (orientation:portrait),(max-aspect-ratio:9/10)');
export const onBoard = () => !upright.matches;

/** The camera of the picture (portfolio tools: stills_board.mjs): pixels in a micrometre, its tilt, where the middle of the chip stands in the picture, and its distance in micrometres. */
const SIZE = 1180, SCALE = .292, TILT = 1.02, AT: P = [SIZE / 2 + 20, 624 / 2 - 82], AWAY = 900 / 2 / Math.tan(FOV / 2) / SCALE, ct = Math.cos(TILT), st = Math.sin(TILT);
/** Half the chip, how thick it is, the middle of its pads and half their size, in micrometres. */
const HALF = 1000.5, THICK = 100, PAD = 938, PADS = 30, Q = Math.SQRT1_2;

/** The gold frame around the die, on top of the chip: half its side, and half the width of the gold. */
export const FRAME = 576, GOLD = 10;
/** It, as the camera sees it, closed. */
export const frame = (L: Lens) => ([[0, 1], [1, 0], [0, -1], [-1, 0], [0, 1]] as P[]).map(([x, y]) => L.to([x * FRAME / Q, y * FRAME / Q], 0));
export interface Lens { to: (p: P, z?: number) => P; back: (p: P) => P; scale: number; middle: P }
/** From the board to the section and back: X to the right, U away from the eye, micrometres from the middle of the chip. `x`, `y`, `w`: where the picture stands. */
export function lens(x: number, y: number, w: number): Lens {
  const m = w / SIZE, s = SCALE * m, cx = x + AT[0] * m, cy = y + AT[1] * m;
  return { scale: s, middle: [cx, cy], to: ([X, U], z = -THICK) => { const k = s / (1 + (st * U - ct * z) / AWAY); return [cx + X * k, cy - (ct * U + st * z) * k]; },
    back: ([a, b]) => { const q = (cy - b) / s, U = (q * (1 + ct * THICK / AWAY) + st * THICK) / (ct - q * st / AWAY); return [(a - cx) / s * (1 + (st * U + ct * THICK) / AWAY), U]; } };
}

/** One side of the chip, which stands on its corner: left or right, far or near. A place on it is [a, o] in steps of the grid: along the edge from its middle towards the far or near corner, and out from the middle of the chip. */
export interface Side { x: 1 | -1; u: 1 | -1; pads: number[] }
const even = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 489.5 + i * 146);
/** The pads of every side, by their distance from the left or the right corner (src/die/pads.json). */
export const SIDES: Record<'farLeft' | 'farRight' | 'nearRight' | 'nearLeft', Side> = {
  farLeft: { x: -1, u: 1, pads: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => 476.5 + i * 131) }, farRight: { x: 1, u: 1, pads: even },
  nearRight: { x: 1, u: -1, pads: even }, nearLeft: { x: -1, u: -1, pads: [452.5, 588.5, 691.5, 794.5, 930.5, 1033.5, 1136.5, 1239.5, 1342.5, 1445.5, 1548.5] },
};

/** Eight headings, counted from straight out of the side: -1 has turned towards the left or right corner, which is level on the screen, 1 towards the far or near corner, which is upright. -2 and 2 run along the edge. */
const WAYS: P[] = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]], way = (k: number) => WAYS[k & 7], normal = (k: number): P => [way(k)[1], -way(k)[0]];
/** The lines of a group lie this many steps apart: 5 along the grid, 7 across it, which is 4.95. */
const apart = (k: number) => k & 1 ? 7 : 5;
export const PITCH = 5;
/** The radius of a via, in micrometres. */
export const HOLE = 13;
/** Where two tracks meet. A track is a heading and its place across it. */
const meet = (k: number, v: number, l: number, w: number): P => { const [a, b] = normal(k), [c, d] = normal(l), det = a * d - b * c; return [(v * d - b * w) / det, (a * w - v * c) / det]; };
/** From a stretch of a line to a point. */
export const gapTo = (a: P, b: P, p: P) => { const x = b[0] - a[0], y = b[1] - a[1], f = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)); return Math.hypot(a[0] + x * f - p[0], a[1] + y * f - p[1]); };
const dot = (p: P, n: P) => p[0] * n[0] + p[1] * n[1];

export interface Box { l: number; r: number; t: number; b: number }
/** What the router has to know of the page, in pixels of the section. */
export interface Page {
  /** Nothing is drawn outside. */ field: Box; /** Kept empty: the words with the links, in one piece or in several, and last the button back to the top where it stands at the end of the page. */ shut: Box[]; links: Box[]; /** So many of the last links stand in the lowest row: only these can be reached from below. */ low: number;
  /** The right end of the email address, on the line under it. */ mail: P;
  /** The nearest height at which a level line fills whole pixels of the screen, the same for one that runs down, and how far pixels are apart. */ snap: (y: number) => number; across: (x: number) => number; unit: number;
}
/** A group of lines. */
export interface Bus {
  /** The pads the lines belong to, counted from the left or right corner: every line starts below its pad. The lines close up to the pitch of the group where they turn. */ pins: number[];
  /** Vias of lines without a turn: this many steps out from the package, whatever hides its foot. */ stop?: number;
  /** The headings one after the other. The first is 0, straight out. */ ways: number[];
  /** Steps it goes on before each turn, at least. */ lead?: number[]; /** And at most, before the first one: further out the group would be gone before it turns. */ most?: number;
  /** How every line ends, from the first to the last: `-` fades out, `o` ends at a via, `j` at a ring it is joined to, `m` at the email address, `l` at a link (the first lines of a group: the last link lies nearest). */ ends: string;
  /** Steps from the last turn to the row of vias. */ row?: number;
  /** Micrometres from the package: from here to there a line fades. */ fade: P;
  /** How bright: 1 stands in front, 3 lies far back. */ tone: 1 | 2 | 3; layer?: number;
  /** How far a line that fades out has to be free after the last turn, in steps, so that the group stays together. */ need?: number;
}
export interface Line {
  /** The line on the page, bends rounded, from below the package to its end, and its places on the board. */ run: P[]; way: P[]; /** From this point on the package does not hide it. */ open: number;
  /** How bright it is along the way: pairs of a place in pixels and 0 to 1. */ light: P[]; tone: 1 | 2 | 3; layer: number; /** The corners of the pad it belongs to, on top of the chip. */ pad: P[] | null;
  /** The short piece on the chip from the pad to the line: over the edge and, on the two near sides, down the wall. And the place on the board where it meets the line, which does not lean with the chip: null where the package hides it. */ lead?: { chip: P[]; joint: P | null }; pin?: number;
  /** The link it ends at: 0 to 3, 4 the email address, -1 none. */ to: number; via: boolean; /** Joined to the ring its via lies on. */ joined?: boolean; /** It is a ring. */ ring?: 'inner' | 'outer'; group: number; side: Side | null; /** Vias on the way, where a strap meets a ring. */ dots?: P[];
}

const REACH = 620, N = 2 * REACH + 1;
/** Steps between the groups of two sides, where they meet around a corner. */
const MEET = 10;
/** The corner under a link in pixels, and how long a line takes to fade before something that is in its way, in micrometres. */
const TURN = 9, SOFT = 620;
export type Router = ReturnType<typeof router>;

/** `step`: the grid, in micrometres. */
export function router(L: Lens, page: Page, step: number) {
  const H = Math.round(HALF / step), taken = [new Uint8Array(N * N)], own = new Map(Object.values(SIDES).map((s) => [s, new Uint8Array(N * N)])), lines: Line[] = []; let groups = 0;
  /** Over the two far edges one sees the board only from here on: the top of the chip hides its foot. */
  const g = 1 + THICK / (AWAY * ct), brim = Math.ceil((HALF * (g - 1) + AWAY * st * (g - 1) * Q) / step);
  /** A line runs straight below its pad, also where the package hides that: on the two far sides it comes out from behind it a little further along. */
  const track = (s: Side, pin: number) => (s.pads[pin] - HALF) / step;
  const board = (s: Side, [a, o]: P): P => [s.x * Q * (o - a) * step, s.u * Q * (o + a) * step];
  /** Its place in the one table of what is taken. */
  const cell = (s: Side, [a, o]: P) => { const x = s.x * (o - a), u = s.u * (o + a), i = Math.round((x + u) / 2) + REACH, j = Math.round((u - x) / 2) + REACH; return i < 0 || j < 0 || i >= N || j >= N ? -1 : i * N + j; };
  /** Micrometres to the package. */
  const far = ([X, U]: P) => { const a = Math.max(0, Math.abs(X + U) * Q - HALF), b = Math.max(0, Math.abs(U - X) * Q - HALF); return Math.hypot(a, b); };
  const within = ([x, y]: P, q: Box) => x > q.l && x < q.r && y > q.t && y < q.b;
  /** `mail`: the line to the address, the only one that goes in between the words. */
  const barred = (s: Side, p: P, layer: number, mail: boolean) => { const c = cell(s, p); if (c < 0 || taken[layer]?.[c] || !layer && own.get(s)![c]) return true; const q = L.to(board(s, p)); return !within(q, page.field) || !mail && page.shut.some((b) => within(q, b)); };
  /** How many steps are free from here. */
  const free = (s: Side, [a, o]: P, k: number, layer: number, mail = false, most = 600) => { const [x, y] = way(k); for (let t = 1; t <= most; t++) if (barred(s, [a + x * t, o + y * t], layer, mail)) return t - 1; return most; };
  /** Nothing on the same layer may come closer to these places than `gap` steps. */
  const take = (s: Side, l: P[], gap: number, table: Uint8Array) => {
    const r = Math.ceil(gap) - 1; for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) || 1;
      for (let t = 0; t <= n; t += 2) { const c = cell(s, [a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]); if (c < 0) continue; const i0 = Math.floor(c / N), j0 = c % N; for (let x = Math.max(-r, -i0); x <= Math.min(r, N - 1 - i0); x++) { const w = Math.floor(Math.sqrt(r * r - x * x)); table.fill(1, (i0 + x) * N + Math.max(0, j0 - w), (i0 + x) * N + Math.min(N - 1, j0 + w) + 1); } } }
  };
  /** Corners become arcs, all with the same radius. */
  const round = (l: P[], radius: number): P[] => {
    const o: P[] = [l[0]]; for (let i = 1; i < l.length - 1; i++) {
      const [a, b, c] = [l[i - 1], l[i], l[i + 1]], A = Math.hypot(a[0] - b[0], a[1] - b[1]), C = Math.hypot(c[0] - b[0], c[1] - b[1]), u: P = [(b[0] - a[0]) / A, (b[1] - a[1]) / A], v: P = [(c[0] - b[0]) / C, (c[1] - b[1]) / C], turn = Math.atan2(u[0] * v[1] - u[1] * v[0], dot(u, v)); if (Math.abs(turn) < .01) continue;
      const d = Math.min(radius * Math.tan(Math.abs(turn) / 2), A * .48, C * .48), r = d / Math.tan(Math.abs(turn) / 2), e = Math.sign(turn), m: P = [b[0] - u[0] * d - u[1] * r * e, b[1] - u[1] * d + u[0] * r * e], from = Math.atan2(b[1] - u[1] * d - m[1], b[0] - u[0] * d - m[0]);
      for (let j = 0; j <= 7; j++) { const f = from + turn * j / 7; o.push([m[0] + r * Math.cos(f), m[1] + r * Math.sin(f)]); }
    }
    o.push(l[l.length - 1]); return o;
  };

  /** How bright the places of a line are, seventeen of them evenly along it. */
  const lit = (run: P[], bright: (h: P) => number) => { const len = [0]; for (let q = 1; q < run.length; q++) len.push(len[q - 1] + Math.hypot(run[q][0] - run[q - 1][0], run[q][1] - run[q - 1][1])); const o: P[] = []; for (let q = 0, z = 1; q <= 16; q++) { const at = len[len.length - 1] * q / 16; while (z < len.length - 1 && len[z] < at) z++; const f = clamp((at - len[z - 1]) / (len[z] - len[z - 1] || 1)); o.push([at, bright(L.back([run[z - 1][0] + (run[z][0] - run[z - 1][0]) * f, run[z - 1][1] + (run[z][1] - run[z - 1][1]) * f]))]); } return o; };
  /** Lays one group, or nothing and says so. `gap`: how clear the next groups have to stay of it. */
  function bus(s: Side, b: Bus, gap = 11): boolean {
    const { ways, ends, layer = 0, pins } = b, n = pins.length, on = [...Array(n).keys()], out = s.u > 0 ? H + brim : H, k0 = ways[0];
    const starts = on.map((i): P => [track(s, pins[i]), out]), /** The tracks of every line, one a heading. */ tracks = starts.map((p) => [dot(p, normal(k0))]); let from = starts;
    /** Lines to the links run below all of them, never between the words. */
    const under = Math.max(...page.links.map((q) => q.b)) + 6;
    /** The email address lies at a height of its own: only one place to turn will do. */
    const m = ends.indexOf('m'), rule = m < 0 ? 0 : L.back(page.mail)[1] * s.u / (Q * step);
    /** How far a line has to go to its goal. */
    const want = (i: number, p: P) => { const e = ends[i], x = e === 'm' ? page.mail[0] : e === 'l' ? (page.links[page.links.length - 1 - i].l + page.links[page.links.length - 1 - i].r) / 2 : null; return x === null ? e === '-' && b.need || 16 : Math.floor((L.back([x, L.to(board(s, p))[1]])[0] * s.x / (Q * step) - (p[1] - p[0])) / 2) - 2; };
    for (let j = 1; j < ways.length; j++) {
      const [k, l] = [ways[j - 1], ways[j]], inner = l < k ? 0 : n - 1, last = j === ways.length - 1, before = on.map((i) => free(s, from[i], k, layer)); let done = false;
      for (let t = b.lead?.[j - 1] ?? 4; t <= Math.min(before[inner], j === 1 && b.most || 1e4) && !done; t++) {
        const c = from[inner], w = way(k), v = m >= 0 && last ? Math.round(rule) - m * apart(l) : dot([c[0] + w[0] * t, c[1] + w[1] * t], normal(l)) - inner * apart(l), to = on.map((i) => meet(k, tracks[i][j - 1], l, v + i * apart(l))), long = on.map((i) => dot([to[i][0] - from[i][0], to[i][1] - from[i][1]], w) / dot(w, w));
        if (long.some((d, i) => d < 2 || d > before[i])) { if (m >= 0 && last) return false; continue; }
        if (on.some((i) => { const d = last ? want(i, to[i]) : 6; return d < 1 || last && ends[i] === 'l' && L.to(board(s, to[i]))[1] < under || free(s, to[i], l, layer, i === m, d) < d; })) { if (m >= 0 && last) return false; continue; }
        done = true; from = to; on.forEach((i) => tracks[i].push(v + i * apart(l)));
      }
      if (!done) return false;
    }
    /** How far it is free from the last turn on. */
    const room = on.map((i) => free(s, from[i], ways[ways.length - 1], layer, i === m));
    // level runs lie on whole pixels of the screen, the same number apart in all of the group
    ways.forEach((k, j) => {
      if ((k & 7) !== 7) return; const y = on.map((i) => L.to(board(s, meet(k, tracks[i][j], 2, 0)))[1]), by = n > 1 ? Math.sign(y[n - 1] - y[0]) * Math.max(Math.ceil(3 / page.unit), Math.round(Math.abs(y[n - 1] - y[0]) / (n - 1) / page.unit)) * page.unit : 0, first = m >= 0 ? page.mail[1] - m * by : page.snap((y[0] + y[n - 1]) / 2 - by * (n - 1) / 2);
      on.forEach((i) => { tracks[i][j] = s.u * L.back([0, first + i * by])[1] / (Q * step); });
    });
    const turn = on.map((i) => ways.slice(1).map((k, j) => meet(ways[j], tracks[i][j], k, tracks[i][j + 1]))), k = ways[ways.length - 1], d = way(k), begin = on.map((i): P => [starts[i][0], H - 6]);
    const start = on.map((i) => turn[i][turn[i].length - 1] ?? starts[i]);
    /** The row of vias is square to the chip: all of them lie equally far out. */
    const holes = on.filter((i) => ends[i] === 'o' || ends[i] === 'j'), row = holes.length ? Math.min(b.stop !== undefined ? H + b.stop : Math.max(...holes.map((i) => start[i][1])) + (b.row ?? 12), ...holes.map((i) => start[i][1] + (room[i] - 3) * (d[1] || 1))) : 0;
    const id = groups++, laid: P[][] = [];
    for (const i of on) {
      const e = ends[i], p = start[i], { fade } = b; let to = -1, via = false, stop: P, rise: P[] = [], hard = false;
      if (e === 'm') { to = 4; stop = [0, 0]; const X = L.back([page.mail[0], page.mail[1]])[0] * s.x / (Q * step), c = tracks[i][tracks[i].length - 1]; stop = [(c - X) / 2, (c + X) / 2]; }
      else if (e === 'l') {
        to = page.links.length - 1 - i; const q = page.links[to], x = page.across((q.l + q.r) / 2), y = L.to(board(s, p))[1], r = Math.min(TURN, y - q.b - 2), c = tracks[i][tracks[i].length - 1], X = L.back([x + r, y])[0] * s.x / (Q * step); stop = [(c - X) / 2, (c + X) / 2];
        for (let j = 1; j <= 8; j++) { const f = j / 8 * Math.PI / 2; rise.push([x + r - r * Math.sin(f), y - r + r * Math.cos(f)]); } rise.push([x, q.b]);
      } else if (e === 'o' || e === 'j') { via = true; const t = (row - p[1]) / (d[1] || 1); if (t < 3) continue; stop = [p[0] + d[0] * t, row]; }
      else { let t = 4; while (t < room[i] && far(board(s, [p[0] + d[0] * t, p[1] + d[1] * t])) < fade[1]) t++; hard = t >= room[i]; t = Math.min(t, room[i]); if (t < 6) continue; stop = [p[0] + d[0] * t, p[1] + d[1] * t]; }
      const all = [begin[i], ...turn[i], stop], w = round(all, 4).map((q) => board(s, q)); w.splice(1, 0, board(s, [tracks[i][0], out])); const run = [...w.map((q) => L.to(q)), ...rise];
      laid.push([[tracks[i][0], H + 1], ...all.slice(1)]); const end = w[w.length - 1], light = lit(run, (c) => { const dim = 1 - smooth((far(c) - fade[0]) / (fade[1] - fade[0])); return to >= 0 ? 1 : via ? .4 + .6 * dim : dim * (hard ? smooth(Math.hypot(c[0] - end[0], c[1] - end[1]) / SOFT) : 1); });
      const pin = s.pads[pins[i]], corner = (a: number, o: number): P => [s.x * Q * (o + HALF - a), s.u * Q * (o - HALF + a)];
      const lead = { chip: [L.to(corner(pin, PAD + PADS - 6), 0), L.to(corner(pin, HALF), 0), ...s.u < 0 ? [L.to(corner(pin, HALF))] : []], joint: s.u > 0 ? null : L.to(board(s, [tracks[i][0], out + 1])) };
      lines.push({ joined: e === 'j', lead, pin: pins[i], run, way: w, open: 1, light, tone: b.tone, layer, pad: [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([x, y]) => L.to(corner(pin + x * PADS, PAD + y * PADS), 0)), to, via, group: id, side: s });
    }
    for (const l of laid) { take(s, l, Math.min(gap, MEET), taken[layer]); if (gap > MEET) take(s, l, gap, own.get(s)!); } return true;
  }
  const F = SIDES.farLeft;
  /** A closed line around the package, `out` steps from it, with corners cut at 45 degrees. */
  function ring(name: 'inner' | 'outer', out: number, cut: number, tone: 1 | 2 | 3, layer: number) {
    const r = H + out, c = r - cut, way = round([[0, r], [c, r], [r, c], [r, -c], [c, -r], [-c, -r], [-r, -c], [-r, c], [-c, r], [0, r]], 3).map((q) => board(F, q)), run = way.map((q) => L.to(q));
    lines.push({ ring: name, run, way, open: 0, light: [[0, 1], [1e5, 1]], tone, layer, pad: null, to: -1, via: false, group: groups++, side: null });
  }
  /** A straight line square to the chip that passes below it, `v` steps beside its middle, and fades out at both ends. A via where it meets the ring that lies `ring` steps out. Beside a line that starts at a pad it would look like a second one: there it only begins where that one has turned away. */
  function strap(across: boolean, v: number, ring: number, fade: P, tone: 1 | 2 | 3, layer: number) {
    const at = (t: number): P => across ? [t, v] : [v, t], ends = [-1, 1].map((e) => { const k = across ? e > 0 ? 2 : 6 : e > 0 ? 0 : 4; let t = free(F, at(0), k, layer); while (t > 0 && far(board(F, at(e * t))) > fade[1]) t--; return e * t; }); if (Math.min(-ends[0], ends[1]) < 1 || ends[1] - ends[0] < 24) return;
    const r = H + ring, flat = (p: P): P => { const x = p[0] * F.x, u = p[1] * F.u, a = (u - x) * Q / step, o = (u + x) * Q / step; return across ? [a, o] : [o, a]; }, begin = [0, 0];
    for (const l of lines) if (l.pin !== undefined) for (let i = 1; i < l.way.length; i++) { const [a, b] = [flat(l.way[i - 1]), flat(l.way[i])], d = Math.abs(a[1] - v); if (Math.abs(a[1] - b[1]) > .5 || Math.abs(a[0] - b[0]) < 4 || d < .4 || d > 3.7) continue; const k = b[0] > 0 ? 1 : 0; begin[k] = Math.max(begin[k], Math.abs(b[0])); }
    const id = groups++, halves: P[] = begin[0] || begin[1] ? [[-begin[0], ends[0]], [begin[1], ends[1]]] : [[ends[0], ends[1]]];
    halves.forEach(([from, to], j) => {
      if (Math.abs(to) - Math.abs(from) < 24 && halves.length > 1) return; const way = [board(F, at(from)), board(F, at(to))], run = way.map((q) => L.to(q)), cut = halves.length > 1 && from !== 0, tips = halves.length > 1 ? [way[1]] : way;
      const dim = (c: P) => (1 - smooth((far(c) - fade[0]) / (fade[1] - fade[0]))) * smooth(Math.min(...tips.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1]))) / SOFT) * (cut ? smooth(Math.hypot(way[0][0] - c[0], way[0][1] - c[1]) / (SOFT / 3)) : 1);
      lines.push({ run, way, open: 0, light: lit(run, dim), tone, layer, pad: null, to: -1, via: false, group: id, side: null, dots: Math.abs(v) < r - 20 ? [-r, r].filter((t) => (halves.length < 2 || (j ? t > 0 : t < 0)) && Math.abs(t) > Math.abs(from === ends[0] ? 0 : from) && t > ends[0] && t < ends[1] && !lines.some((l) => l.side && l.way.some((q, i) => i && gapTo(l.way[i - 1], q, board(F, at(t))) < 3.4 * step))).map((t) => L.to(board(F, at(t)))) : [] });
    });
  }
  return { bus, ring, strap, lines, step, /** The sides are this many steps long. */ long: 2 * H, brim, scale: L.scale, /** The height of the line under the email address, in steps from the left corner. */ rule: -L.back(page.mail)[1] / (Q * step), page };
}
