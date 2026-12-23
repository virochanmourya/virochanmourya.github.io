// The parts of the chip a visitor can fly to, and what is under any point of it.
import type { Box } from './die/viewer';
import type { LayerName } from './die/format';
import list from './die/pads.json';

export interface Place { id: string; name: string; text: string; box: Box; hole?: Box; pin: [number, number]; off?: LayerName[]; tilt?: number }

export const PLACES: Place[] = [
  { id: 'core', name: 'Digital core', text: '34,875 standard cells at 20 MHz. They find the fault, talk to the next pole by radio and meter the energy.', box: [425, 425, 1576, 1576], pin: [1040, 1240] },
  { id: 'ring', name: 'Pad ring', text: '36 pads carry the signals and the 3.3 V supply. Metal 3 to 5 cover it like a lid, so I start with them off.', box: [70, 70, 1931, 1931], hole: [425, 425, 1576, 1576], pin: [560, 1760], off: ['m3', 'm4', 'm5'] },
  { id: 'fuse', name: 'eFuse ID bank', text: '24 fuses in my own layout. They are read at reset to give each pole its number. Programming them is not verified.', box: [565.5, 442, 1338.4, 504], pin: [960, 473], tilt: .55 },
  { id: 'vpp', name: '5 V VPP section', text: 'Programming a fuse needs 5 V. Two break cells cut the ring here, so 5 V never reaches the 3.3 V pads.', box: [518, 26, 865.2, 376], pin: [691, 200], off: ['m3', 'm4', 'm5'] },
];
export const place = (id: string) => PLACES.find((p) => p.id === id)!;

type Pad = [signal: string, direction: string, x0: number, y0: number, x1: number, y1: number];
export const PADS = list as unknown as Pad[];
const inside = (b: readonly number[], x: number, y: number, by = 0) => x >= b[0] - by && x <= b[2] + by && y >= b[1] - by && y <= b[3] + by;
export const padAt = (x: number, y: number) => PADS.find((p) => inside(p.slice(2) as number[], x, y, 12)) ?? null;
const WAY: Record<string, string> = { in: 'input', out: 'output, 16 mA', power: 'supply', ground: 'ground', analog: 'fuse supply', 'ring break': 'break cell' };
export const padText = (p: Pad): [string, string] => p[1] === 'ring break' ? ['Break cell', 'cuts the ring supplies'] : [p[0].replace(' = VDD 3.3 V', ', 3.3 V').replace(' = VSS 0 V', ', 0 V').replace(' = programming supply', ''), `Pad: ${WAY[p[1]]}`];

export function placeAt(x: number, y: number): Place | null {
  for (const id of ['fuse', 'vpp', 'core', 'ring']) { const p = place(id); if (inside(p.box, x, y) && !(p.hole && inside(p.hole, x, y))) return p; }
  return inside([0, 0, 2001, 2001], x, y) ? place('ring') : null;
}

const KIND: [RegExp, string][] = [[/^dff/, 'flip-flop'], [/^lat/, 'latch'], [/^clkbuf/, 'clock buffer'], [/^clkinv/, 'clock inverter'], [/^buf/, 'buffer'], [/^inv/, 'inverter'], [/^fill(cap)?/, 'filler'], [/^filltie|^endcap/, 'tap or end cap'],
  [/^antenna/, 'antenna diode'], [/^add/, 'adder'], [/^mux/, 'multiplexer'], [/^x(n)?or/, 'exclusive or'], [/^(nand|nor|and|or|aoi|oai|ao|oa)/, 'logic gate'], [/^tie/, 'tie cell'], [/^icgt/, 'clock gate']];
export const cellText = (n: string): [string, string] | null => {
  if (n.startsWith('io_') || n.startsWith('efuse') || n === 'sealring') return null;
  return [n, KIND.find(([r]) => r.test(n))?.[1] ?? 'standard cell'];
};
