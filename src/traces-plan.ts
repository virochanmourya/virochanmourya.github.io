// What is laid on the board in Contact: which pads of the chip are connected, where their lines turn and how they end. The router (traces-board.ts) finds the places.
import { router, SIDES, type Bus, type Lens, type Line, type Page, type Router, type Side } from './traces-board';

/** What is connected: every pad. Pads are counted from the left or right corner of their side: 9 on the far left, 8 on the far right and the near right, 11 on the near left.
 *  `side`: the group that runs on to the left or right, `along`: the one that runs up or down, `row`: the one that ends at vias in a row. `past`: short lines to a via just past the rings. `vdd`, `vss`: supply pads of the chip, joined to the outer and to the inner ring. */
interface Pads { side?: number[]; along?: number[]; row?: number[]; past: number[]; vdd: number[]; vss: number[] }
const PADS: Record<keyof typeof SIDES, Pads> = {
  nearLeft: { along: [8, 9], past: [1, 2], vdd: [7], vss: [10] },
  farLeft: { side: [2, 3, 4], past: [1, 5, 6, 7], vdd: [0], vss: [8] },
  farRight: { along: [5, 6], row: [1, 2, 3], past: [4], vdd: [7], vss: [0] },
  nearRight: { side: [1, 2], along: [5, 6], past: [3, 4], vdd: [7], vss: [0] },
};
/** The near left side where the chip is small: the links need other pads there, and the rest is given out anew. The supply pads stay supply pads: 1 and 10 are ground, 7 is 3.3 V. */
function rest(p: Pads, used: Set<number>): Pads {
  if (used.has(0) && ![...p.along!, ...p.past, ...p.vdd, ...p.vss].some((i) => used.has(i))) return p;
  const free = Array.from({ length: 11 }, (_, i) => i).filter((i) => !used.has(i)), last = Math.max(...used), vdd = p.vdd.filter((i) => free.includes(i)), vss = [10, 1].filter((i) => free.includes(i)).slice(0, 2 - vdd.length), open = free.filter((i) => !vdd.includes(i) && !vss.includes(i)), along = open.filter((i) => i > last).slice(-2);
  return { along, vdd, vss, past: open.filter((i) => !along.includes(i)) };
}

/** Two rings around the package, as the supply of a chip has them, on a light grid of straps, and lines that start at the pads. */
function wired(r: Router) {
  const inner = r.brim + 11, outer = inner + 9, bay = 24, /** As the nearest pads allow: 103 um. */ gap = Math.min(7, Math.floor(103 / r.step)), L = [0, -1], U = [0, 1], { nearLeft } = SIDES;
  const lay = (s: Side, pins: number[] | undefined, b: Omit<Bus, 'pins' | 'tone'>): boolean => !pins?.length || r.bus(s, { pins, tone: 1, ...b }, gap) || !!b.need && r.bus(s, { pins, tone: 1, ...b, need: undefined }, gap);
  /** A short line: to its ring or past both, or as far as there is room. */
  const short = (s: Side, i: number, stop: number, ends = 'o') => { if (!lay(s, [i], { ways: [0], ends, stop, fade: [900, 1600] }) && import.meta.env.DEV) console.warn('no room at a pad', s.x, s.u, i); };
  // the four links take the pads in the middle of the near left side, the address the first pad that can turn at its height
  const links = (p: number, ways: number[], lead?: number[]) => r.bus(nearLeft, { pins: [p, p + 1, p + 2, p + 3], ways, lead, ends: 'llll', fade: [900, 2900], tone: 1 }, gap);
  // in the narrowest windows even the last pads lie too high for a straight way below the links: there the four step down together first
  const four = [3, 4, 2, 5, 6, 7, 1].find((p) => links(p, L)) ?? ([6, 10, 14, 18, 22, 28].some((down) => links(7, [0, 1, 0, -1], [3, down, 3])) ? 7 : 11);
  const mail = [0, 1, 2, 3, 4, 5, 6].find((p) => p < four && r.bus(nearLeft, { pins: [p], ways: L, ends: 'm', fade: [500, 1700], tone: 1 }, gap)) ?? -1; if ((four > 7 || mail < 0) && import.meta.env.DEV) console.warn('no line to a goal', four, mail);
  const used = new Set([mail, four, four + 1, four + 2, four + 3]);
  for (const [name, s] of Object.entries(SIDES) as [keyof typeof SIDES, Side][]) {
    const p = s === nearLeft ? rest(PADS[name], used) : PADS[name], far = s.u > 0, ends = '---';
    const groups: [number[] | undefined, Omit<Bus, 'pins' | 'tone'>][] = [[p.side, { ways: L, ends, lead: [far ? 24 : 30], most: 70, need: far ? 100 : undefined, fade: far ? [900, 3400] : [500, 1500] }], [p.row, { ways: L, ends: 'ooo', lead: [24], most: 70, row: 10, fade: [500, 1600] }], [p.along, { ways: U, ends, lead: [30], most: 70, fade: [700, 1700] }]];
    const all = (l: [number[] | undefined, number, string][]) => { for (const [list, stop, ends] of l) for (const i of list ?? []) short(s, i, stop, ends); };
    all([[p.vdd, outer, 'j'], [p.vss, inner, 'j']]); // these have to reach their ring: the groups go around them
    for (const [pins, b] of groups) if (!lay(s, pins, b)) for (const i of pins!) short(s, i, outer + 6);
    all([[p.past, outer + 6, 'o']]);
  }
  r.ring('inner', inner, 12, 2, 1); r.ring('outer', outer, 16, 2, 1);
  for (const across of [false, true]) for (let i = -9; i <= 9; i++) r.strap(across, i * bay, i % 2 ? inner : outer, [350, 1500], 3, across ? 2 : 3);
}

/** The step of the grid in micrometres: coarser where the chip is small, or level lines would run into each other. */
export const grid = (L: Lens) => Math.max(12.8, 2 / L.scale);
/** All lines. */
export function lay(L: Lens, page: Page): Line[] { const r = router(L, page, grid(L)); wired(r); return r.lines; }
