// Shared between the worker that unpacks die.bin and the viewer that draws it.

/** Tile side in 5 nm units (128 um). Tile-local coordinates fit 16 bits. */
export const TILE = 25600;
export const GRID = 16;
/** Squares in a tile, so that only what is in view is drawn. A shape belongs to the one its centre lies in. */
export const PARTS = 16;

/** Layers drawn as rectangles, and the square cuts between them, bottom to top. */
export const LAYERS = ['nwell', 'comp', 'poly', 'contact', 'm1', 'via1', 'm2', 'via2', 'm3', 'via3', 'm4', 'via4', 'm5', 'pad'] as const;
export type LayerName = (typeof LAYERS)[number];
export const CUTS: ReadonlySet<LayerName> = new Set(['contact', 'via1', 'via2', 'via3', 'via4']);

export interface DieInfo {
  size: number;                 // die side, 5 nm units
  shapes: number;               // drawn shapes in the whole chip
  slant: Float32Array;          // four corners (x y) per 45 degree shape, die coordinates
  slantLayer: Uint8Array;
}

export interface TileData {
  tile: number;
  cuts: boolean;
  data: Uint16Array;            // x0 y0 x1 y1, tile-local, grouped by layer
  first: Uint32Array;           // start of each layer's group; length LAYERS.length + 1
  part: Uint32Array;            // within a layer's group, start of each of the PARTS squares of the tile; length LAYERS.length * PARTS + 1
  box: Uint16Array;             // what the shapes of a square cover together, x0 y0 x1 y1
}

export type ToWorker =
  | { type: 'load'; url: string }
  | { type: 'tile'; tile: number; cuts: boolean }
  | { type: 'pick'; id: number; x: number; y: number };

export type FromWorker =
  | { type: 'ready'; info: DieInfo }
  | { type: 'tile'; tile: TileData }
  | { type: 'pick'; id: number; name: string | null; box: [number, number, number, number] | null }
  | { type: 'error'; message: string };
