// The colours and lights of the three scenes, for both themes. Dark is what the page always looked like: with `day` at 0 every mix below gives exactly that.
import { theme } from '.';

type RGB = [number, number, number];
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as RGB;
const both = <T extends number | number[]>(dark: T, light: T) => () => {
  const d = theme.day; return (typeof dark === 'number' ? dark * (1 - d) + (light as number) * d : (dark as number[]).map((v, i) => v * (1 - d) + (light as number[])[i] * d)) as T;
};

/** A colour as an amount of light. All lighting of the light theme is worked out with these and turned into sRGB once, at the very end (SRGB). */
const lin = (c: string) => hex(c).map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)) as RGB;
const vec = (c: number[]) => `vec3(${c.map((v) => v.toFixed(5)).join(', ')})`;
export const SRGB = `vec3 srgb(vec3 c){ c = clamp(c, 0., 1.); return mix(1.055 * pow(c, vec3(1. / 2.4)) - .055, c * 12.92, vec3(lessThanEqual(c, vec3(.0031308)))); }`;

/** The studio of the light theme, the same for chip, cells and board. It stands still while the things in it turn, so it is given as the camera sees it: right, up, towards the camera. */
const unit = (v: number[]) => { const l = Math.hypot(...v); return v.map((q) => q / l) as RGB; };
export const RIG = {
  /** A large soft key light, slightly warm, from the upper left. */
  key: unit([-.52, .70, .46]), warm: [1, .957, .89] as RGB,
  /** A weak cool fill from the right. */
  fill: unit([.80, .28, .52]), cool: [.88, .945, 1] as RGB,
};
/** A direction of the studio on the ground of something seen at this turn and tilt: x, y, up. */
export const placed = ([r, u, t]: RGB, turn: number, tilt: number): RGB => { const ca = Math.cos(turn), sa = Math.sin(turn), ct = Math.cos(tilt), st = Math.sin(tilt); return [ca * r + ct * sa * u - st * sa * t, -sa * r + ct * ca * u - st * ca * t, st * u + ct * t]; };
/** Where the shadow of something of height 1 falls, away from the key light. */
export const cast = (turn: number, tilt: number): [number, number] => { const [x, y, z] = placed(RIG.key, turn, tilt), k = -1 / Math.max(z, .55); return [x * k, y * k]; };

/** The ground: lighter behind the model, deeper at the edges, where it meets the page (--page in page.css). */
export const GROUND = { mid: hex('#f7f5f1'), edge: hex('#e6e2db') };
/** The contact shadow, warm. How much light is missing right at the edge, and in the wide soft part. */
export const SHADOW = { colour: hex('#2a2018'), near: .94, wide: .62 };

/** The chip in the light theme: dark graphite, the soft reflection of the key light in it, its bright edge. In linear light. */
export const CHIP = {
  bed: vec(lin('#333232')), sheen: vec([.112, .107, .099]), edge: vec([.40, .385, .355]), side: vec(lin('#343335')), under: vec(lin('#77757a')), white: vec([1, .965, .91]),
};
/** Layer colours of the chip in the light theme. Metal 4 is copper and metal 5 pale gold, as in the cells. */
export const chipColour = { nwell: '#b0697c', comp: '#b86cba', poly: '#3c9a30', contact: '#d9d7d2', m1: '#5585e6', via1: '#e4e6ee', m2: '#96c248', via2: '#ecefdc', m3: '#3dada8', via3: '#dcefec', m4: '#c67f52', via4: '#f3e2c4', m5: '#f0d79a', pad: '#d3d1cc' };
export const chipLinear = Object.fromEntries(Object.entries(chipColour).map(([k, v]) => [k, lin(v)])) as Record<keyof typeof chipColour, RGB>;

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
/** The studio of the light theme as the cells mirror it: the large warm key panel upper left, tall panels behind with a dark flag between them, a weak cool fill on the right. */
export const DAY: Studio = { air: [[.075, .072, .068], [.150, .146, .140]], lamps: [
  { at: [0, 36, 18], w: 80, h: 46, c: [1, 1, 1], k: -.62 },
  { at: [-19, 29, 24], w: 24, h: 36, c: RIG.warm, k: 6.4, fade: .5 },
  { at: [5, 36, 22], w: 14, h: 36, c: [1, .975, .935], k: 4.4, fade: .55 },
  { at: [24, 33, 20], w: 10, h: 36, c: RIG.cool, k: 1.2, fade: .5 },
  { at: [-35, 4, 12], w: 14, h: 46, c: RIG.warm, k: 6.2 },
  { at: [35, -3, 10], w: 7, h: 34, c: RIG.cool, k: 2 },
  { at: [-12, -6, 38], w: 34, h: 18, c: RIG.warm, k: 2 },
  { at: [-27, -21, -17], w: 30, h: 20, c: RIG.warm, k: 1.0, fade: .5 },
  { at: [28, -22, -20], w: 22, h: 18, c: RIG.cool, k: .35, fade: .5 },
] };
/** Light on the cells that comes from everywhere, the strength of the lamp, how dark its shadows are, how dark it gets between two wires. */
export const cellLight = both<[number, number, number, number]>([.035, 1.55, 1, 1], [.06, 1.45, .8, .85]);
/** The fine frame around a layer, and how strong it is when nothing points at it. */
export const cellFrame = both<[number, number, number, number]>([.8, .86, .93, .13], [.24, .21, .17, .22]);
/** Around a picked layer, in its colour: how much, and how bright that colour is. A light in the dark, a deep tint on a pale ground. */
export const cellGlow = both<[number, number]>([.34, 1], [.62, .42]);
/** The colour of each layer's metal in the cells. In the light theme metal 4 is copper and metal 5 pale gold, polished a little brighter than the rest. */
export const metals = both<number[]>(...([['#b56bbd', '#45a837', '#7ba2f0', '#aed764', '#5cc9c4', '#dca45a', '#f3df98'], ['#ad64b3', '#3f9a33', '#6a92e2', '#9cc552', '#4ab5b0', '#c47850', '#fbdd98']].map((l, day) => l.flatMap((c, i) => day ? lin(c).map((v) => v * (i === 6 ? 1.38 : 1)) : hex(c).map((v) => v ** 2.2)))) as [number[], number[]]);

/** The board. Exposure, contrast, saturation, fitted to its render (tools/pcb/fit.mjs). */
export const boardTone = both<number[]>([1.25, 1, .91, 0], [1.62, 1, .95, 0]);
/** Roughness and shine of the solder mask, how much of the room it mirrors, and light mirrored from everywhere. */
export const boardFit = both<number[]>([.34, .04, .6, 0], [.3, .05, 1.5, .035]);
/** The key light as it is baked into the board, tinted like the other scenes, and light from everywhere. */
export const boardKey = both<RGB>([1, 1, 1], RIG.warm);
export const boardFill = both<RGB>([0, 0, 0], [.40, .415, .43]);
/** How much of its colour the bare board loses, and how much green and red parts lose. */
export const boardMute = both<[number, number]>([0, 0], [.40, .40]);
/** What the parts that were not asked about fade towards, and whether they do. */
export const boardPale = both<[number, number, number, number]>([0, 0, 0, 0], [...hex('#ece8e1'), 1] as [number, number, number, number]);
