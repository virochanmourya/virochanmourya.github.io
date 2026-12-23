// The photo studio the cell stack stands in: softboxes and cards painted into a cube map, one sharpness per mip level.
// The studio turns with the camera, so dragging feels like turning the object on a table under fixed lights.

/** Half the width of the room, um. Reflections are looked up as if the lights hung at this distance, not at infinity. */
export const ROOM = 36;

type V = [number, number, number];
interface Lamp { at: V; w: number; h: number; c: V; k: number; fade?: number }

// x right, y away from the camera, z up
const LAMPS: Lamp[] = [
  // what the top faces mirror: three tall panels with dark gaps, so a flat strap shows bands of light that slide as it turns
  { at: [-15, 34, 20], w: 13, h: 34, c: [1, .955, .89], k: 3.5, fade: .55 },
  { at: [5, 36, 20], w: 12, h: 34, c: [1, .985, .96], k: 2.5, fade: .6 },
  { at: [24, 32, 20], w: 12, h: 34, c: [.8, .89, 1], k: 1.5, fade: .5 },
  { at: [-35, 3, 8], w: 9, h: 44, c: [1, .93, .82], k: 6.5 },                    // tall strip on the left: the bright line on every bevel
  { at: [35, -3, 12], w: 6, h: 34, c: [.78, .88, 1], k: 3.4 },                   // thinner, cooler strip on the right
  { at: [-6, -10, 38], w: 34, h: 12, c: [1, 1, 1], k: 1.1 },                     // overhead bank
  { at: [-27, -21, -17], w: 32, h: 22, c: [1, .9, .78], k: .95, fade: .5 },      // low cards: they light the side walls
  { at: [28, -22, -20], w: 22, h: 18, c: [.7, .82, 1], k: .3, fade: .5 },
];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const soft = (d: number, s: number) => { const t = Math.max(0, Math.min(1, .5 - d / (2 * s))); return t * t * (3 - 2 * t); };

export function studio(gl: WebGL2RenderingContext, size = 128) {
  const lamps = LAMPS.map((l) => { const n = unit(l.at.map((v) => -v) as V), u = unit(cross([0, 0, 1], n)), v = cross(n, u); return { ...l, n, u, v, plane: dot(l.at, n) }; });
  const tex = gl.createTexture()!, faces: ((a: number, b: number) => V)[] = [
    (a, b) => [1, -b, -a], (a, b) => [-1, -b, a], (a, b) => [a, 1, b], (a, b) => [a, -1, -b], (a, b) => [a, -b, 1], (a, b) => [-a, -b, -1]];
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
  const levels = Math.log2(size) + 1; gl.texStorage2D(gl.TEXTURE_CUBE_MAP, levels, gl.RGBA16F, size, size);
  for (let m = 0; m < levels; m++) {
    const n = size >> m, blur = .012 * 2 ** m + .008, px = new Float32Array(n * n * 4);
    faces.forEach((f, k) => {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const d = unit(f((x + .5) / n * 2 - 1, (y + .5) / n * 2 - 1)), i = (y * n + x) * 4, up = d[2] * .5 + .5;
        let r = .012 + .03 * up * up, g = .013 + .033 * up * up, b = .017 + .04 * up * up;
        for (const l of lamps) {
          const facing = dot(d, l.n); if (facing > -.02) continue;
          const t = l.plane / facing, h: V = [d[0] * t - l.at[0], d[1] * t - l.at[1], d[2] * t - l.at[2]], a = dot(h, l.u), c = dot(h, l.v), s = blur * t * 1.6;
          const e = soft(Math.abs(a) - l.w / 2, s) * soft(Math.abs(c) - l.h / 2, s); if (!e) continue;
          const q = e * l.k * Math.min(1, (l.w / (l.w + s)) * (l.h / (l.h + s)) * 1.05) * (1 - (l.fade ?? .15) * (.5 - c / l.h));
          r += q * l.c[0]; g += q * l.c[1]; b += q * l.c[2];
        }
        px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 1;
      }
      gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + k, m, 0, 0, n, n, gl.RGBA, gl.FLOAT, px);
    });
  }
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}
