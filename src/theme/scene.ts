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
  /** A large soft key light, all but white, from the upper left. */
  key: unit([-.52, .70, .46]), warm: [1, .988, .965] as RGB,
  /** A weak cool fill from the right. */
  fill: unit([.80, .28, .52]), cool: [.90, .955, 1] as RGB,
};
/** A direction of the studio on the ground of something seen at this turn and tilt: x, y, up. */
export const placed = ([r, u, t]: RGB, turn: number, tilt: number): RGB => { const ca = Math.cos(turn), sa = Math.sin(turn), ct = Math.cos(tilt), st = Math.sin(tilt); return [ca * r + ct * sa * u - st * sa * t, -sa * r + ct * ca * u - st * ca * t, st * u + ct * t]; };
/** Where the shadow of something of height 1 falls, away from the key light. */
export const cast = (turn: number, tilt: number): [number, number] => { const [x, y, z] = placed(RIG.key, turn, tilt), k = -1 / Math.max(z, .55); return [x * k, y * k]; };

/** The ground: lighter behind the model, deeper at the edges, where it meets the page (--page in page.css). */
export const GROUND = { mid: hex('#ffffff'), edge: hex('#f4f4f2') };
/** The contact shadow, neutral. How much light is missing right at the edge, and in the wide soft part. */
export const SHADOW = { colour: hex('#10141b'), near: .92, wide: .50 };

/** The chip in the light theme: the deep blue-black silicon and the colours of the dark one, lit evenly as on a white table. `sheen` and `edge`: the soft box mirrored in its top, the bright line along its border. Side and underside in linear light, the rest as the screen has it, like the dark one. */
export const CHIP = {
  bed: vec([.040, .054, .084]), sheen: vec([.150, .185, .245]), edge: vec([.50, .56, .64]), side: vec(lin('#1d2531')), brim: vec([.42, .47, .54]), under: vec(lin('#6d757f')), white: vec([1, .985, .95]),
};
/** What makes the wires a little crisper on a pale ground (theme.crisp): more colour, more contrast, more light, and less of the white that lies over them where the light falls. Only the wires: package, ground and shadow stay as they are. The first pictures (open-desk) are made with it. */
export const CRISP = { colour: .07, contrast: .04, light: .03, haze: .32 };
/** Flown to a part of the chip, the light theme shows as much of the metal as the dark one does, and the page where that one is black. The page's colour. `shine`: how bright the metal is that the dark theme's light is read off, fitted to how clearly its wires stand out from place to place. `much`: how much of the haze there is, 1 would be as much as the dark theme has black. `side`: what is left of the silicon body beside the metal. Metal comes out of black more clearly than out of white, so around the cursor there is less haze (`clear`, 0 to 1) and a thinner side veil (`thin`), and moving it uncovers as much as in dark. */
export const HAZE = { page: vec([.957, .957, .949]), shine: .60, much: .80, side: .16, clear: .50, thin: .12 };
/** Layer colours of the chip in the light theme. Metal 4 is a golden orange and metal 5 a paler gold, as in the cells. */
export const chipColour = { nwell: '#b0697c', comp: '#bd74bd', poly: '#2e9521', contact: '#d7dbe0', m1: '#5b8def', via1: '#dfe6f5', m2: '#9fd14a', via2: '#eef5d8', m3: '#3fb5b0', via3: '#d8f2f0', m4: '#f0a030', via4: '#f7e6c0', m5: '#f3e3a2', pad: '#ccd2d9' };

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
/** The studio of the light theme as the cells mirror it: the large key panel upper left, tall panels behind with a dark flag between them, a weak fill on the right. */
export const DAY: Studio = { air: [[.075, .072, .068], [.150, .146, .140]], lamps: [
  { at: [0, 36, 18], w: 80, h: 46, c: [1, 1, 1], k: -.62 },
  { at: [-19, 29, 24], w: 24, h: 36, c: RIG.warm, k: 6.4, fade: .5 },
  { at: [5, 36, 22], w: 14, h: 36, c: [1, .975, .935], k: 4.4, fade: .55 },
  { at: [24, 33, 20], w: 10, h: 36, c: RIG.cool, k: 1.2, fade: .5 },
  { at: [-35, 4, 12], w: 14, h: 46, c: RIG.warm, k: 6.2 },
  { at: [35, -3, 10], w: 7, h: 34, c: RIG.cool, k: 2 },
  { at: [-12, -6, 38], w: 34, h: 18, c: RIG.warm, k: 2 },
  { at: [-27, -21, -17], w: 30, h: 20, c: RIG.warm, k: 2.3, fade: .4 },
  { at: [28, -22, -20], w: 22, h: 18, c: RIG.cool, k: 1.15, fade: .4 },
] };
/** Light on the cells that comes from everywhere, the strength of the lamp, how dark its shadows are, how dark it gets between two wires. */
export const cellLight = both<[number, number, number, number]>([.035, 1.55, 1, 1], [.14, 1.85, .62, .55]);
/** The fine frame around a layer, and how strong it is when nothing points at it. */
export const cellFrame = both<[number, number, number, number]>([.8, .86, .93, .13], [.17, .19, .23, .22]);
/** The crisp light theme. At rest: more colour, more contrast, darker walls. Pointed at: a layer gets so much more of its own colour, that much deeper, a dark line along its edges, and the others go that far towards the page. Gold made deeper turns brown, so metal 5 gets lighter instead, and stays yellow. */
export const CELLS = { colour: .06, contrast: .03, wall: .04, hot: .28, deep: .06, edge: .36, back: .14, gold: 1.32, page: vec([.957, .957, .949]) };
/** Around a picked layer, in its colour: how much, and how bright that colour is. A light in the dark, a deep tint on a pale ground. */
export const cellGlow = both<[number, number]>([.34, 1], [.62, .42]);
/** The colours below for the crisp light theme: a touch richer, and metal 5 a soft gold that stands out from the page. */
const RICH = ['#b860be', '#3ba42c', '#6494f6', '#a0d84c', '#3cc1ba', '#ef9626', '#ffdc70'].flatMap((c, i) => lin(c).map((v) => v * (i === 6 ? 1.65 : i === 5 ? 1.15 : 1)));
export const metals = () => theme.crisp ? RICH : plain();
/** The colour of each layer's metal in the cells. In the light theme metal 4 is copper and metal 5 pale gold, polished a little brighter than the rest. */
const plain = both<number[]>(...([['#b56bbd', '#45a837', '#7ba2f0', '#aed764', '#5cc9c4', '#dca45a', '#f3df98'], ['#b765be', '#3fa531', '#6c9af5', '#a4d855', '#46c2bc', '#ee9a2b', '#ffe9a0']].map((l, day) => l.flatMap((c, i) => day ? lin(c).map((v) => v * (i === 6 ? 1.75 : i === 5 ? 1.15 : 1)) : hex(c).map((v) => v ** 2.2)))) as [number[], number[]]);

/** The board. Exposure, contrast, saturation, fitted to its render (tools/pcb/fit.mjs). */
export const boardTone = both<number[]>([1.25, 1, .91, 0], [1.72, 1, .93, 0]);
/** Roughness and shine of the solder mask, how much of the room it mirrors, and light mirrored from everywhere. */
export const boardFit = both<number[]>([.34, .04, .6, 0], [.36, .03, .3, .004]);
/** The key light as it is baked into the board, tinted like the other scenes, and light from everywhere. */
export const boardKey = both<RGB>([1, 1, 1], RIG.warm);
export const boardFill = both<RGB>([0, 0, 0], [.40, .405, .41]);
/** How much of its colour the bare board loses, and how much green and red parts lose. */
export const boardMute = both<[number, number]>([0, 0], [.0, .12]);
/** What the parts that were not asked about fade towards, and whether they do. */
export const boardPale = both<[number, number, number, number]>([0, 0, 0, 0], [...hex('#f2f3f3'), 1] as [number, number, number, number]);
/** The same in the dark theme, where they go down towards the black page: how much of their colour they lose, how bright they stay, how much brighter the chosen part gets, and how strong the thin light along its outline is, without which its black parts would sink into the black around them. */
export const boardDusk = [.5, .31, .19, .55];
