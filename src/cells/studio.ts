// The photo studio the cell stack stands in: softboxes and cards painted into a cube map, one sharpness per mip level.
// The studio turns with the camera, so dragging feels like turning the object on a table under fixed lights.

import type { Studio } from '../theme/scene';

/** Half the width of the room, um. Reflections are looked up as if the lights hung at this distance, not at infinity. */
export const ROOM = 36;

type V = [number, number, number];

const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const soft = (d: number, s: number) => { const t = Math.max(0, Math.min(1, .5 - d / (2 * s))); return t * t * (3 - 2 * t); };

export function studio(gl: WebGL2RenderingContext, room: Studio, size = 128) {
  const lamps = room.lamps.map((l) => { const n = unit(l.at.map((v) => -v) as V), u = unit(cross([0, 0, 1], n)), v = cross(n, u); return { ...l, n, u, v, plane: dot(l.at, n) }; });
  const tex = gl.createTexture()!, faces: ((a: number, b: number) => V)[] = [
    (a, b) => [1, -b, -a], (a, b) => [-1, -b, a], (a, b) => [a, 1, b], (a, b) => [a, -1, -b], (a, b) => [a, -b, 1], (a, b) => [-a, -b, -1]];
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
  const levels = Math.log2(size) + 1; gl.texStorage2D(gl.TEXTURE_CUBE_MAP, levels, gl.RGBA16F, size, size);
  for (let m = 0; m < levels; m++) {
    const n = size >> m, blur = .012 * 2 ** m + .008, px = new Float32Array(n * n * 4);
    faces.forEach((f, k) => {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const d = unit(f((x + .5) / n * 2 - 1, (y + .5) / n * 2 - 1)), i = (y * n + x) * 4, up = d[2] * .5 + .5;
        const [lo, hi] = room.air; let r = lo[0] + hi[0] * up * up, g = lo[1] + hi[1] * up * up, b = lo[2] + hi[2] * up * up;
        for (const l of lamps) {
          const facing = dot(d, l.n); if (facing > -.02) continue;
          const t = l.plane / facing, h: V = [d[0] * t - l.at[0], d[1] * t - l.at[1], d[2] * t - l.at[2]], a = dot(h, l.u), c = dot(h, l.v), s = blur * t * 1.6;
          const e = soft(Math.abs(a) - l.w / 2, s) * soft(Math.abs(c) - l.h / 2, s); if (!e) continue;
          const q = e * l.k * Math.min(1, (l.w / (l.w + s)) * (l.h / (l.h + s)) * 1.05) * (1 - (l.fade ?? .15) * (.5 - c / l.h));
          if (l.k < 0) { r *= 1 + q; g *= 1 + q; b *= 1 + q; continue; } r += q * l.c[0]; g += q * l.c[1]; b += q * l.c[2];
        }
        px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 1;
      }
      gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + k, m, 0, 0, n, n, gl.RGBA, gl.FLOAT, px);
    });
  }
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}
