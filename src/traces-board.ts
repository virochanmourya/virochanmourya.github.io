// The board under the chip in Contact, for everything that is not a phone. Worked out in the plane of the board, in micrometres, and seen by the camera that took the picture of the chip (tools: stills_board.mjs), so chip and traces are one thing.
// The chip is turned by 45 degrees: its diagonal is level on the screen. A trace comes out from under the edge at a right angle, makes one bend of 45 degrees and then runs along that diagonal, which is level too.
// All four sides are the same plan, mirrored: two bundles of four. The inner one is short and ends in a flight of vias (its first line on the front left is the email address), the outer one runs away over the page (on the front left to the four links).
import { clamp, FOV } from './camera';

export type P = [number, number];
/** Phones, either way up, and windows of that size keep a layout of their own (traces.ts). The same two conditions stand at the pictures in index.html. */
const upright = matchMedia('(max-width:899px) and (min-height:561px),(max-aspect-ratio:9/10)'), sideways = matchMedia('(max-height:560px) and (max-width:1000px)');
export const onBoard = () => !upright.matches && !sideways.matches;

/** The camera of the picture: pixels in a micrometre, its tilt, where the middle of the chip stands in the picture, and its distance in micrometres. */
const SIZE = 1180, SCALE = .292, TILT = 1.02, AT: P = [SIZE / 2 + 20, 624 / 2 - 82], AWAY = 900 / 2 / Math.tan(FOV / 2) / SCALE, ct = Math.cos(TILT), st = Math.sin(TILT);
/** Half the chip, how thick it is, the middle of its pads and half their size. */
const HALF = 1000.5, THICK = 100, PAD = 938, PADS = 30, Q = Math.SQRT1_2;
/** The distance between two traces: that of the pads on two of the sides. It is the same everywhere, before and after the bend. Then the width of a trace, the radius of every bend, and of a via and its hole. */
export const PITCH = 146, WIDE = 27, ROUND = 120, VIA = 35, HOLE = 15;
/** How far a line runs level before it ends in a via. The next one in the bundle ends one pitch further on, so the vias climb at 45 degrees like the traces. */
const STUB = 170;

/** One side: left or right, back or front, and the pads its traces belong to, by their distance from the left or the right corner (src/die/pads.json). Two sides have eight at the pitch of the traces. The west has nine, a little closer, and the south eleven at uneven distances:
 *  there the line comes out up to 30 um beside the middle of its pad. */
interface Side { x: 1 | -1; u: 1 | -1; pads: number[]; first: [number, number] }
const even = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 489.5 + i * PITCH), SIDES: Side[] = [
  { x: -1, u: 1, pads: [476.5, 607.5, 738.5, 869.5, 1131.5, 1262.5, 1393.5, 1524.5], first: [454, 1109] },
  { x: 1, u: 1, pads: even, first: [489.5, 1073.5] },
  { x: 1, u: -1, pads: even, first: [489.5, 1073.5] },
  { x: -1, u: -1, pads: [452.5, 588.5, 794.5, 930.5, 1033.5, 1136.5, 1342.5, 1445.5], first: [472.5, 1020.5] },
];
/** A place by its distance along an edge from the outer corner and its distance from the middle of the chip straight out through that edge: right, away from the camera. */
const place = (s: Side, along: number, out: number): P => [s.x * Q * (out + HALF - along), s.u * Q * (out - HALF + along)];

export interface Lens { to: (p: P, z?: number) => P; back: (p: P) => P; scale: number; middle: P }
/** From the board to the section and back. `x`, `y`, `w`: where the picture stands. */
export function lens(x: number, y: number, w: number): Lens {
  const m = w / SIZE, s = SCALE * m, cx = x + AT[0] * m, cy = y + AT[1] * m;
  return { scale: s, middle: [cx, cy], to: ([X, U], z = -THICK) => { const k = s / (1 + (st * U - ct * z) / AWAY); return [cx + X * k, cy - (ct * U + st * z) * k]; },
    back: ([a, b]) => { const q = (cy - b) / s, U = (q * (1 + ct * THICK / AWAY) + st * THICK) / (ct - q * st / AWAY); return [(a - cx) / s * (1 + (st * U + ct * THICK) / AWAY), U]; } };
}

export interface Box { l: number; r: number; t: number; b: number }
export interface Line { /** The middle of the line on the board, bends as arcs, from under the package to its end. */ way: P[]; /** From here on it is not hidden by the package. */ open: number; /** The corners of its pad, on top of the chip. */ pad: P[]; /** The link it ends at: 0 to 3, 4 the email address, -1 none. */ to: number; via: boolean; /** Ends where something flat begins: cut off level at this height of the page, or narrowing to a fine line. */ cut?: number; thin?: boolean; /** On its way up to a link: from this level on. */ neck?: number }

/** A line with its corners rounded, all with the same radius. */
function round(l: P[]): P[] {
  const o: P[] = [l[0]]; for (let i = 1; i < l.length - 1; i++) {
    const [a, b, c] = [l[i - 1], l[i], l[i + 1]], A = Math.hypot(a[0] - b[0], a[1] - b[1]), C = Math.hypot(c[0] - b[0], c[1] - b[1]), u: P = [(b[0] - a[0]) / A, (b[1] - a[1]) / A], v: P = [(c[0] - b[0]) / C, (c[1] - b[1]) / C], turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
    const d = Math.min(ROUND * Math.tan(Math.abs(turn) / 2), A * .9, C * .9), r = d / Math.tan(Math.abs(turn) / 2), side = Math.sign(turn), m: P = [b[0] - u[0] * d - u[1] * r * side, b[1] - u[1] * d + u[0] * r * side], from = Math.atan2(b[1] - u[1] * d - m[1], b[0] - u[0] * d - m[0]), n = 18; for (let j = 0; j <= n; j++) { const f = from + turn * j / n; o.push([m[0] + r * Math.cos(f), m[1] + r * Math.sin(f)]); }
  }
  o.push(l[l.length - 1]); return o;
}

export interface Page { /** The section, and how far the page goes on beside it. */ w: number; h: number; edge: number; words: Box[]; links: Box[]; /** The right end of the email address and the middle of the line under it. */ mail: P }
export function lay(L: Lens, page: Page): Line[] {
  const { links, words, mail, edge } = page, foot = Math.max(...links.map((q) => q.b)), g = 1 + THICK / (AWAY * ct), eye = AWAY * st, right = page.w + edge, all: Line[] = [];
  /** Over the two far edges one sees the board only from here on. */
  const hidden = HALF * (g - 1) + eye * (g - 1) * Q;
  /** The far edges hide the foot of the package. A line there lies where one sees it in line with its pad. */
  const seen = (s: Side, d: number) => { if (s.u < 0) return d; const [X, U] = place(s, d, HALF); return Q * (U * g + eye * (g - 1) + Math.SQRT2 * HALF - Math.abs(X) * g); };
  // the four heights, front and back: how far the level runs of a bundle lie before or behind the middle of the chip
  const front = -L.back(mail)[1], out = front / Q - SIDES[3].first[0], jump = Math.max(4.22 * PITCH, -L.back([0, foot + clamp(62 * L.scale, 13, 16)])[1] - front), rear = Q * ((seen(SIDES[0], SIDES[0].first[0] + 1.5 * PITCH) + seen(SIDES[1], SIDES[1].first[0] + 1.5 * PITCH)) / 2 - 1.5 * PITCH + out + hidden);
  /** The line `i` of a bundle: how far along its edge it leaves, its level, its bend and its pixels in a micrometre there. */
  const line = (s: Side, outer: number, i: number) => { const near = s.first[outer], d = seen(s, near + 1.5 * PITCH) + (i - 1.5) * PITCH, U = (s.u < 0 ? front : rear) + outer * jump + i * PITCH, corner = place(s, d, U / Q - d + HALF), [k, y] = L.to([0, corner[1]]); return { d, U, corner, y, k, um: L.to([1, corner[1]])[0] - k }; };
  /** How far a level run can go from the middle before it meets words on the left, or the edge of the window on the right. */
  const free = (s: Side, { y, k, um }: ReturnType<typeof line>) => (s.x > 0 ? right - 14 - k : k - 26 - Math.max(...words.concat(links).filter((q) => y > q.t - 11 && y < q.b + 11).map((q) => q.r), -edge - 1e4)) / um;
  /** Where the flight of vias of a bundle begins: the same left and right, and closer to the bends where there is less room. */
  const flight = (u: number, outer: number, sides: Side[]) => { const l = SIDES.filter((s) => s.u === u).map((s) => Math.abs(line(s, outer, 0).corner[0])), most = Math.max(...l); return Math.min(most + STUB, ...sides.flatMap((s) => [0, 1, 2, 3].filter((i) => i || u > 0).map((i) => free(s, line(s, outer, i)) - i * PITCH))); };
  for (const s of SIDES) for (const outer of [0, 1]) {
    const pair = SIDES.filter((q) => q.u === s.u), shared = flight(s.u, 0, pair), fits = pair.every((q) => shared + PITCH > Math.abs(line(q, 0, 1).corner[0]) + 60), start = fits ? shared : flight(s.u, 0, [s]), all4 = [0, 1, 2, 3].map((i) => line(s, outer, i)), blocked = s.x < 0 && all4.some((l) => free(s, l) * l.um < l.k + edge);
    all4.forEach(({ d, U, corner, k, um }, i) => {
      const front = s.u < 0, ours = s.x < 0 && front, foot = place(s, d, PAD), pad = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => place(s, s.pads[outer * 4 + i] + a * PADS, PAD + b * PADS)), way: P[] = [foot, corner], tight = Math.abs(corner[0]) + 60; let to = -1, via = false, cut: number | undefined, neck: number | undefined;
      if (ours && !outer && !i) { to = 4; way.push([L.back([mail[0], mail[1]])[0], corner[1]]); }
      else if (ours && outer) { to = 3 - i; const b = links[to], q = L.back([(b.l + b.r) / 2, b.b]), up = U + q[1]; way.push([q[0] + up, corner[1]], [q[0] - 12, q[1] + 12]); cut = b.b; neck = -U; }
      else {
        const flown = outer ? blocked : !front || i > 0, X = flown ? (outer ? flight(s.u, 1, [s]) : start) + i * PITCH : (s.x < 0 ? k + edge + 40 : right + 40 - k) / um;
        // no room for vias: to the edge of the window. There the bend itself may lie outside
        if (X > tight) { way.push([s.x * X, corner[1]]); via = flown; } else if (s.x > 0) way.push([(right + 40 - k) / um, corner[1]]); else return;
        if (way[2][0] * s.x < tight) way.pop();
      }
      const l = round(way); l.splice(1, 0, place(s, d, HALF + (front ? 0 : hidden))); all.push({ way: l, open: 1, pad: pad.map((p) => L.to(p, 0)), to, via, cut, neck, thin: to === 4 });
    });
  }
  return all;
}
