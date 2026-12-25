// Checks a layout of the board in Contact. Only in development builds, for every window size that is tried: nothing here reaches the published page.
import { gapTo, PITCH, type Box, type Lens, type Line, type P, type Page } from './traces-board';
import { grid } from './traces-plan';

const side = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), cross = (a: P, b: P, c: P, d: P) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
const box = (l: P[]) => [Math.min(...l.map((p) => p[0])), Math.max(...l.map((p) => p[0])), Math.min(...l.map((p) => p[1])), Math.max(...l.map((p) => p[1]))];
/** The least distance between two lines, and 0 where they cross. */
function apart(a: P[], b: P[]) {
  const A = box(a), B = box(b); if (A[0] > B[1] + 40 || B[0] > A[1] + 40 || A[2] > B[3] + 40 || B[2] > A[3] + 40) return 40; let d = 40;
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) { if (cross(a[i - 1], a[i], b[j - 1], b[j])) return 0; d = Math.min(d, gapTo(a[i - 1], a[i], b[j - 1]), gapTo(a[i - 1], a[i], b[j]), gapTo(b[j - 1], b[j], a[i - 1]), gapTo(b[j - 1], b[j], a[i])); } return d;
}
const inside = ([x, y]: P, q: Box, more = 0) => x > q.l - more && x < q.r + more && y > q.t - more && y < q.b + more;

export interface Found { flaws: string[]; /** The least distance between two lines of one layer, in pixels. */ least: number; /** And of any line to a word or a link it does not belong to. */ words: number; sides: Record<string, number>; few: boolean; /** Goals without a line, which is only allowed where the chip is small. */ left: number[] }
/** `words`: the letters and the links, `lines` and `again`: the same layout, worked out twice. */
export function check(lines: Line[], again: Line[], few: boolean, page: Page, words: Box[], L: Lens): Found {
  const flaws: string[] = [], say = (...x: unknown[]) => flaws.push(x.join(' ')), name = (l: Line) => `${lines.indexOf(l)} (group ${l.group})`; let least = 40, near = 1e4; const step = grid(L); const sides: Record<string, number> = {};
  if (JSON.stringify(lines.map((l) => l.run)) !== JSON.stringify(again.map((l) => l.run))) say('not the same when it is worked out again');
  lines.forEach((a, i) => {
    if (a.side) { const k = `${a.side.u > 0 ? 'far' : 'near'} ${a.side.x < 0 ? 'left' : 'right'}`; sides[k] = (sides[k] ?? 0) + 1; }
    // nothing crosses or touches on one layer, vias included
    for (let j = i + 1; j < lines.length; j++) { const b = lines[j]; if (b.layer !== a.layer) continue; const d = apart(a.run, b.run); least = Math.min(least, d); if (d === 0) say('crossing', name(a), name(b)); else if (d < 2.6) say('touching', name(a), name(b), d.toFixed(1)); }
    for (const p of [...a.via ? [a.run[a.run.length - 1]] : []]) for (const b of lines) if (b !== a && b.layer === a.layer) for (let q = 1; q < b.run.length; q++) if (gapTo(b.run[q - 1], b.run[q], p) < 3.2) { say('a via touches', name(a), name(b)); break; }
    // a line ends at a via, at its goal or in nothing
    const last = a.light[a.light.length - 1][1]; if (a.side && a.to < 0 && !a.via && last > .04) say('a loose end', name(a), last.toFixed(2));
    // eight directions, one or two bends, three for the links in the narrowest windows
    let bends = 0, was: number | null = null; for (let q = 1; q < a.way.length; q++) { const x = a.way[q][0] - a.way[q - 1][0], y = a.way[q][1] - a.way[q - 1][1]; if (Math.hypot(x, y) < 3 * step) continue; const k = Math.atan2(y, x) / (Math.PI / 4), w = Math.round(k); if (Math.abs(k - w) > .002) say('not one of the eight directions', name(a), k.toFixed(3)); if (was !== null && w !== was) bends++; was = w; } if (a.side && bends > (a.to >= 0 && a.to < 4 ? 3 : 2)) say('too many bends', name(a), bends);
    // the words, the links and the button back to the top
    for (let q = 1; q < a.run.length; q++) { const [m, n] = [a.run[q - 1], a.run[q]], t = Math.ceil(Math.hypot(n[0] - m[0], n[1] - m[1]) / 3) + 1; for (let k = 0; k <= t; k++) {
      const p: P = [m[0] + (n[0] - m[0]) * k / t, m[1] + (n[1] - m[1]) * k / t], quiet = page.shut.findIndex((z, z0) => inside(p, z, -1) && !(z0 < page.shut.length - 1 && a.to >= 0)); if (quiet >= 0) { say(quiet === page.shut.length - 1 ? 'behind the button back to the top' : 'in the text area', name(a), p.map(Math.round)); q = 1e4; break; }
      if (a.to < 4) for (const w of words) { if (a.to >= 0 && page.links[a.to] === w) { if (inside(p, w, -.6)) say('in its button', name(a)); continue; } near = Math.min(near, Math.hypot(Math.max(w.l - p[0], 0, p[0] - w.r), Math.max(w.t - p[1], 0, p[1] - w.b))); }
      else if (words.some((w) => inside(p, w))) { say('the line to the address touches a word', p.map(Math.round)); q = 1e4; break; }
    } }
  });
  const left = [0, 1, 2, 3, 4].filter((k) => !lines.some((l) => l.to === k)); if (!few) for (const k of left) say('no line to goal', k); for (const k of [0, 1, 2, 3, 4]) if (lines.filter((l) => l.to === k).length > 1) say('two lines to goal', k);
  // the lines of a group: the same distance all the way
  for (const g of new Set(lines.map((l) => l.group))) { const l = lines.filter((q) => q.group === g && q.side); for (let i = 1; i < l.length; i++) { const d = [l[i - 1], l[i]].map(({ way, open, side }) => { const p = way[open]; return side!.u * p[1] - side!.x * p[0]; }), e = Math.abs(d[1] - d[0]) * Math.SQRT1_2 / step; if (l[i].pin === undefined && Math.abs(e - PITCH) > .01) say('uneven group', g, e.toFixed(2)); } }
  const rings = lines.filter((l) => !l.side && l.run.length > 3); for (const l of lines) if (l.joined) { const p = l.run[l.run.length - 1], d = Math.min(...rings.flatMap((r) => r.run.slice(1).map((q, i) => gapTo(r.run[i], q, p)))); if (d > .5) say('joined, but beside the ring', name(l), d.toFixed(1)); }
  // every line that leaves the chip has a pad of its own, and its lead really meets it. After its last turn a group has one pitch
  const seen = new Set<string>(); for (const l of lines) if (l.pin !== undefined && l.side) {
    const k = [l.side.x, l.side.u, l.pin].join(); if (seen.has(k)) say('two lines at one pad', k); seen.add(k); if (!l.lead || !l.pad) { say('no lead', name(l)); continue; } const j = l.lead.joint, near = j ? Math.min(...l.run.slice(1).map((q, i) => gapTo(l.run[i], q, j))) : 0, [a, b] = [l.lead.chip[0], l.lead.chip[1]];
    if (near > .2) say('the lead misses its line', name(l), near.toFixed(1)); const mid = [0, 1].map((i) => l.pad!.reduce((n, p) => n + p[i], 0) / 4) as P; if (Math.abs(side(mid, a, b)) / Math.hypot(b[0] - a[0], b[1] - a[1]) > 1) say('the lead is not in the middle of its pad', name(l));
    if (l.side.u > 0 && j) { const off = Math.abs(side(a, b, j)) / Math.hypot(b[0] - a[0], b[1] - a[1]); if (off > 1) say('not in line with its pad', name(l), off.toFixed(1)); }
    // without a joint the line has to lie on the board straight below its pad, in micrometres, from below the package on
    if (!j) for (const q of l.way.slice(0, l.open + 1)) { const at = (l.side.u * q[1] - l.side.x * q[0]) * Math.SQRT1_2 + 1000.5, off = Math.min(...l.side.pads.map((p, i) => i === l.pin ? Math.abs(p - at) : 1e4)); if (off > .5) say('not below its pad', name(l), off.toFixed(1)); }
  }
  return { flaws, least, words: near, sides, few, left };
}
