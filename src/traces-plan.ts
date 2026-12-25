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
/** Where the chip is really small, in a zoomed window or on a phone held sideways, only some of the pads: the lines stay as fine as they are, so there must be fewer. */
const FEW: Record<keyof typeof SIDES, Pads> = {
  nearLeft: { past: [], vdd: [7], vss: [10] }, farLeft: { side: [3, 4], past: [6], vdd: [0], vss: [8] },
  farRight: { along: [4, 5], past: [2], vdd: [7], vss: [0] }, nearRight: { side: [2, 3], past: [5], vdd: [7], vss: [0] },
};
/** And there on the near left side, beside the links: one pad for each ring, and one more between them. */
const spare = (used: Set<number>): Partial<Pads> => { const free = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].filter((i) => !used.has(i) && !used.has(i - 1) && !used.has(i + 1)), vss = [10, 1].filter((i) => free.includes(i)).slice(0, 1), vdd = free.includes(7) ? [7] : []; return { vss, vdd, past: free.filter((i) => [...vss, ...vdd].every((k) => Math.abs(k - i) > 1)).filter((_, i) => i % 3 === 1) }; };
/** The near left side where the chip is small: the links need other pads there, and the rest is given out anew. The supply pads stay supply pads: 1 and 10 are ground, 7 is 3.3 V. */
function rest(p: Pads, used: Set<number>): Pads {
  if (used.has(0) && ![...p.along!, ...p.past, ...p.vdd, ...p.vss].some((i) => used.has(i))) return p;
  const free = Array.from({ length: 11 }, (_, i) => i).filter((i) => !used.has(i)), last = Math.max(...used), vdd = p.vdd.filter((i) => free.includes(i)), vss = [10, 1].filter((i) => free.includes(i)).slice(0, 2 - vdd.length), open = free.filter((i) => !vdd.includes(i) && !vss.includes(i)), along = open.filter((i) => i > last).slice(-2);
  return { along, vdd, vss, past: open.filter((i) => !along.includes(i)) };
}

/** Two rings around the package, as the supply of a chip has them, on a light grid of straps, and lines that start at the pads. */
function wired(r: Router, few: boolean) {
  const inner = r.brim + (few ? 5 : 11), outer = inner + (few ? 5 : 9), wide = few ? .5 : 1, past = outer + (few ? 5 : 6), bay = 24, /** As the nearest pads allow: 103 um. */ gap = Math.min(7, Math.floor(103 / r.step)), L = [0, -1], U = [0, 1], { nearLeft } = SIDES;
  const lay = (s: Side, pins: number[] | undefined, b: Omit<Bus, 'pins' | 'tone'>): boolean => !pins?.length || r.bus(s, { pins, tone: 1, ...b }, gap) || !!b.need && r.bus(s, { pins, tone: 1, ...b, need: undefined }, gap);
  /** A short line: to its ring or past both, or as far as there is room. */
  const short = (s: Side, i: number, stop: number, ends = 'o') => { if (!lay(s, [i], { ways: [0], ends, stop, fade: [900, 1600] }) && import.meta.env.DEV) console.warn('no room at a pad', s.x, s.u, i); };
  // the four links take the pads in the middle of the near left side, the address the first pad that can turn at its height
  const links = (p: number, ways: number[], lead?: number[], n = 4) => r.bus(nearLeft, { pins: [p, p + 1, p + 2, p + 3].slice(0, n), ways, lead, ends: 'llll'.slice(0, n), fade: [900, 2900], tone: 1 }, gap);
  // in the narrowest windows even the last pads lie too high for a straight way below the links: there the four step down together first
  const steps = [6, 10, 14, 18, 22, 28], low = (n: number) => [3, 4, 2, 5, 6, 7, 1].find((p) => links(p, L, undefined, n)) ?? (steps.some((down) => links(11 - n, [0, 1, 0, -1], [3, down, 3], n)) ? 11 - n : -1);
  let n = few ? Math.min(4, r.page.low) : 4, four = low(n); while (few && four < 0 && n > 1) four = low(--n); // a small window may have no room for all of them: a link whose line does not fit has none
  const mail = [0, 1, 2, 3, 4, 5, 6].find((p) => (four < 0 || p < four) && r.bus(nearLeft, { pins: [p], ways: L, ends: 'm', fade: [500, 1700], tone: 1 }, gap)) ?? -1; if (!few && (four < 0 || mail < 0) && import.meta.env.DEV) console.warn('no line to a goal', four, mail);
  const used = new Set([mail, ...four < 0 ? [] : [0, 1, 2, 3].slice(0, n).map((i) => four + i)]);
  for (const [name, s] of Object.entries(SIDES) as [keyof typeof SIDES, Side][]) {
    const p = few ? { ...FEW[name], ...s === nearLeft ? spare(used) : {} } : s === nearLeft ? rest(PADS[name], used) : PADS[name], far = s.u > 0, ends = '---';
    const groups: [number[] | undefined, Omit<Bus, 'pins' | 'tone'>][] = [[p.side, { ways: L, ends, lead: [far ? 24 : 30], most: 70, need: far ? 100 : undefined, fade: far ? [900 * wide, 3400 * wide] : [500, 1500] }], [p.row, { ways: L, ends: 'ooo', lead: [24], most: 70, row: 10, fade: [500, 1600] }], [p.along, { ways: U, ends, lead: [30], most: 70, fade: [700 * wide, 1700 * wide] }]];
    const all = (l: [number[] | undefined, number, string][]) => { for (const [list, stop, ends] of l) for (const i of list ?? []) short(s, i, stop, ends); };
    all([[p.vdd, outer, 'j'], [p.vss, inner, 'j']]); // these have to reach their ring: the groups go around them
    for (const [pins, b] of groups) if (!lay(s, pins, b)) for (const i of pins!) short(s, i, past);
    all([[p.past, past, 'o']]);
  }
  r.ring('inner', inner, 12, 2, 1); r.ring('outer', outer, 16, 2, 1);
  for (const across of [false, true]) for (let i = -9; i <= 9; i++) r.strap(across, i * bay, i % 2 ? inner : outer, [350 * wide, 1500 * wide], 3, across ? 2 : 3);
}

/** The step of the grid in micrometres: coarser where the chip is small, or level lines would run into each other. */
export const grid = (L: Lens) => Math.max(12.8, 2 / L.scale);
/** Whether a ring runs into the words, or out of the page. */
const cut = (lines: Line[], { field, shut }: Page) => lines.some((l) => l.ring && l.run.some(([x, y]) => x < field.l || x > field.r || y > field.b || shut.some((q) => x > q.l && x < q.r && y > q.t && y < q.b)));
/** All lines: every pad where there is room for that, else some of them and closer rings. */
export function lay(L: Lens, page: Page): { lines: Line[]; few: boolean } {
  for (const few of [false, true]) { if (!few && L.scale < .088) continue; const r = router(L, page, grid(L)); wired(r, few); if (few || !cut(r.lines, page)) return { lines: r.lines, few }; } return { lines: [], few: true };
}
