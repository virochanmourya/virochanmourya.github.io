// The colours and lights of the three scenes, for both themes. Dark is what the page always looked like: with `day` at 0 every mix below gives exactly that.
import { theme } from '.';

type RGB = [number, number, number];
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as RGB;
const both = <T extends number | number[]>(dark: T, light: T) => () => {
  const d = theme.day; return (typeof dark === 'number' ? dark * (1 - d) + (light as number) * d : (dark as number[]).map((v, i) => v * (1 - d) + (light as number[])[i] * d)) as T;
};

/** What stands behind the chip and the cells: the page. The same value as --page in page.css. */
export const ground = both<RGB>([0, 0, 0], hex('#e6e8ea'));
/** The contact shadow on it: colour, then how dark the close and the wide part are. */
export const SHADOW: RGB = hex('#141a21');
export const shadow = both<[number, number]>([0, 0], [.62, .34]);

/** The photo studio around the cells: softboxes, and the air between them from below and from above. `k` below 0 is a black flag: it takes that share of what is there away. x right, y away from the camera, z up. */
export interface Studio { lamps: { at: RGB; w: number; h: number; c: RGB; k: number; fade?: number }[]; air: [RGB, RGB] }
export const NIGHT: Studio = { air: [[.012, .013, .017], [.03, .033, .04]], lamps: [
  // what the top faces mirror: three tall panels with dark gaps, so a flat strap shows bands of light that slide as it turns
  { at: [-15, 34, 20], w: 13, h: 34, c: [1, .955, .89], k: 3.5, fade: .55 },
  { at: [5, 36, 20], w: 12, h: 34, c: [1, .985, .96], k: 2.5, fade: .6 },
  { at: [24, 32, 20], w: 12, h: 34, c: [.8, .89, 1], k: 1.5, fade: .5 },
  { at: [-35, 3, 8], w: 9, h: 44, c: [1, .93, .82], k: 6.5 },                    // tall strip on the left: the bright line on every bevel
  { at: [35, -3, 12], w: 6, h: 34, c: [.78, .88, 1], k: 3.4 },                   // thinner, cooler strip on the right
  { at: [-6, -10, 38], w: 34, h: 12, c: [1, 1, 1], k: 1.1 },                     // overhead bank
  { at: [-27, -21, -17], w: 32, h: 22, c: [1, .9, .78], k: .95, fade: .5 },      // low cards: they light the side walls
  { at: [28, -22, -20], w: 22, h: 18, c: [.7, .82, 1], k: .3, fade: .5 },
] };
/** Bright: pale walls, wide panels, and a dark flag behind them, without which bright metal has no edges. */
export const DAY: Studio = { air: [[.115, .12, .128], [.17, .175, .182]], lamps: [
  { at: [0, 36, 18], w: 80, h: 46, c: [1, 1, 1], k: -.7 },
  { at: [-16, 34, 20], w: 14, h: 36, c: [1, .985, .955], k: 3.6, fade: .5 },
  { at: [5, 36, 20], w: 12, h: 36, c: [1, 1, .99], k: 2.9, fade: .55 },
  { at: [25, 32, 20], w: 13, h: 36, c: [.92, .965, 1], k: 2, fade: .5 },
  { at: [-35, 3, 8], w: 11, h: 46, c: [1, .975, .94], k: 7 },
  { at: [35, -3, 12], w: 8, h: 38, c: [.92, .965, 1], k: 4.2 },
  { at: [-6, -10, 38], w: 38, h: 16, c: [1, 1, 1], k: 1.5 },
  { at: [-27, -21, -17], w: 32, h: 22, c: [1, .975, .94], k: 1.25, fade: .5 },
  { at: [28, -22, -20], w: 22, h: 18, c: [.92, .965, 1], k: .55, fade: .5 },
] };
/** Light on the cells that comes from everywhere, the strength of the lamp, how dark its shadows are, how dark it gets between two wires. */
export const cellLight = both<[number, number, number, number]>([.035, 1.55, 1, 1], [.075, 1.7, .8, .85]);
/** The fine frame around a layer, and how strong it is when nothing points at it. */
export const cellFrame = both<[number, number, number, number]>([.8, .86, .93, .13], [.2, .24, .29, .22]);
/** Around a picked layer, in its colour: how much, and how bright that colour is. A light in the dark, a deep tint on a pale ground. */
export const cellGlow = both<[number, number]>([.34, 1], [.62, .42]);
/** The colour of each layer's metal in the cells. On a pale ground metal 4 is a little less red: next to white it would look orange, and orange means a fault. */
export const metals = both<number[]>(...([['#b56bbd', '#45a837', '#7ba2f0', '#aed764', '#5cc9c4', '#dca45a', '#f3df98'], ['#b266bb', '#3fa032', '#6f99ee', '#a3cf55', '#4cc0bb', '#d6aa52', '#f0da8c']].map((l) => l.flatMap((c) => hex(c).map((v) => v ** 2.2)))) as [number[], number[]]);

/** The board. Exposure, contrast, saturation, fitted to its render (tools/pcb/fit.mjs). */
export const boardTone = both<number[]>([1.25, 1, .91, 0], [1.75, 1, .96, 0]);
/** Roughness and shine of the solder mask, how much of the room it mirrors, and light mirrored from everywhere. */
export const boardFit = both<number[]>([.34, .04, .6, 0], [.3, .05, 1.5, .035]);
export const boardFill = both(0, .55);
/** What the parts that were not asked about fade towards, and whether they do. */
export const boardPale = both<[number, number, number, number]>([0, 0, 0, 0], [...hex('#e6e8ea'), 1] as [number, number, number, number]);
