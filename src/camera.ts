// One camera for the whole descent. The die and the cell stack are drawn with the same numbers, so one can turn into the other.

export const FOV = 26 * Math.PI / 180;
const T = Math.tan(FOV / 2);

export interface Camera {
  x: number; y: number; z: number;   // look-at point, um, origin at the lower left corner of the die surface
  scale: number;                     // CSS pixels per um at the look-at point
  tilt: number; turn: number;        // radians; tilt 0 looks straight down
  gap: number;                       // height between neighbouring layers of the whole die, um
  ox: number; oy: number;            // where the look-at point sits, CSS pixels right of and below the centre of the canvas
  vh: number;                        // height of the picture the perspective belongs to, CSS pixels
  tone: number;                      // light and opacity follow scale * tone, so a view can look the same on every screen
}

export const camera = (c: Partial<Camera>): Camera => ({ x: 1000.5, y: 1000.5, z: 0, scale: .4, tilt: 0, turn: 0, gap: 0, ox: 0, oy: 0, vh: 900, tone: 1, ...c });

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
/** 0 before a, 1 after b, eased in between. */
export const ramp = (v: number, a: number, b: number) => smooth((v - a) / (b - a));

const LINEAR = ['z', 'tilt', 'turn', 'gap', 'ox', 'oy'] as const;

/** Part of the way from a to b. Position follows the zoom, so the destination stays in view on the way. */
export function blend(a: Camera, b: Camera, e: number): Camera {
  if (e <= 0) return { ...a };
  if (e >= 1) return { ...b };
  const scale = a.scale * (b.scale / a.scale) ** e, r = b.scale / a.scale;
  const w = Math.abs(r - 1) < .02 ? e : (1 / scale - 1 / a.scale) / (1 / b.scale - 1 / a.scale);
  const c = { ...a, scale, x: mix(a.x, b.x, w), y: mix(a.y, b.y, w), vh: a.vh * (b.vh / a.vh) ** e, tone: a.tone * (b.tone / a.tone) ** e };
  for (const k of LINEAR) c[k] = mix(a[k], b[k], e);
  return c;
}

/** The mean of several views. The outer ones count less. */
export function mean(all: Camera[]): Camera {
  const o = { ...all[0], x: 0, y: 0, z: 0, tilt: 0, turn: 0, gap: 0, ox: 0, oy: 0 }, half = (all.length + 1) / 2, logs = { scale: 0, vh: 0, tone: 0 }; let sum = 0;
  all.forEach((c, i) => { const w = 1 - Math.abs(i + 1 - half) / half; sum += w; for (const k of ['x', 'y', ...LINEAR] as const) o[k] += c[k] * w; for (const k of ['scale', 'vh', 'tone'] as const) logs[k] += Math.log(c[k]) * w; });
  for (const k of ['x', 'y', ...LINEAR] as const) o[k] /= sum; for (const k of ['scale', 'vh', 'tone'] as const) o[k] = Math.exp(logs[k] / sum); return o;
}

export function close(a: Camera, b: Camera) {
  return Math.abs(Math.log(a.scale / b.scale)) < 2e-4 && Math.hypot(a.x - b.x, a.y - b.y) * b.scale < .05 && Math.abs(a.tilt - b.tilt) + Math.abs(a.turn - b.turn) < 2e-4
    && Math.abs(a.gap - b.gap) < .02 && Math.abs(a.z - b.z) * b.scale < .05 && Math.abs(a.ox - b.ox) + Math.abs(a.oy - b.oy) < .05 && Math.abs(a.vh - b.vh) < .1 && Math.abs(a.tone - b.tone) < 1e-3;
}

export interface View { m: Float32Array; eye: [number, number, number]; unit: number }

/** Clip matrix for points given relative to the look-at point, in model units. `perUm`: model units in one um. */
export function view(c: Camera, w: number, h: number, dpr: number, perUm: number): View {
  const H = c.vh * dpr, unit = c.scale * dpr / perUm, d = H / 2 / T / unit, f = 1 / T;
  const ca = Math.cos(c.turn), sa = Math.sin(c.turn), st = Math.sin(c.tilt); let ct = Math.cos(c.tilt); if (Math.abs(ct) < 3e-4) ct = ct < 0 ? -3e-4 : 3e-4;   // never exactly edge on: a plane seen as a line has no inverse
  const r = [[ca, -sa, 0], [ct * sa, ct * ca, st], [-st * sa, -st * ca, ct]];     // rows: right, up, towards the eye
  const near = d * .02, far = d * 8, A = (far + near) / (near - far), B = 2 * far * near / (near - far);
  const sx = 2 * c.ox * dpr / w, sy = -2 * c.oy * dpr / h, m = new Float32Array(16);
  for (let j = 0; j < 3; j++) {
    const back = -r[2][j];
    m[j * 4] = f * H / w * r[0][j] + sx * back; m[j * 4 + 1] = f * H / h * r[1][j] + sy * back; m[j * 4 + 2] = A * r[2][j]; m[j * 4 + 3] = back;
  }
  m[12] = sx * d; m[13] = sy * d; m[14] = -A * d + B; m[15] = d;
  return { m, eye: [r[2][0] * d, r[2][1] * d, r[2][2] * d], unit };
}

/** The line of sight through a CSS pixel: where the eye is and where it looks, um from the look-at point. */
export function ray(c: Camera, w: number, h: number, px: number, py: number): { o: [number, number, number]; d: [number, number, number] } {
  const ca = Math.cos(c.turn), sa = Math.sin(c.turn), ct = Math.cos(c.tilt), st = Math.sin(c.tilt), far = c.vh / 2 / T / c.scale;
  const x = (px - w / 2 - c.ox) / c.scale, y = -(py - h / 2 - c.oy) / c.scale, right = [ca, -sa, 0], up = [ct * sa, ct * ca, st], to = [-st * sa, -st * ca, ct];
  const k = [0, 1, 2] as const; return { o: k.map((i) => to[i] * far) as [number, number, number], d: k.map((i) => right[i] * x + up[i] * y - to[i] * far) as [number, number, number] };
}

/** Largest scale at which a ball of radius r stays inside the frame, however it is turned. */
export const ball = (r: number, vh: number, halfW: number, halfH: number) => { const h = Math.min(halfW, halfH), k = 2 * T / vh; return h / Math.sqrt(1 + (h * k) ** 2) / r; };

/** Inverse of the matrix restricted to the plane at height z: clip (x, y, 1) to (x, y, w) on the plane. Column major 3x3. */
export function onPlane(m: Float32Array, z: number, out = new Float32Array(9), at = 0) {
  const a = m[0], b = m[4], c = m[8] * z + m[12], d = m[1], e = m[5], f = m[9] * z + m[13], g = m[3], h = m[7], i = m[11] * z + m[15];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C);
  out.set([A * k, B * k, C * k, (c * h - b * i) * k, (a * i - c * g) * k, (b * g - a * h) * k, (b * f - c * e) * k, (c * d - a * f) * k, (a * e - b * d) * k], at);
  return out;
}

export function apply(p: Float32Array, x: number, y: number): [number, number] {
  const k = p[2] * x + p[5] * y + p[8];
  return [(p[0] * x + p[3] * y + p[6]) / k, (p[1] * x + p[4] * y + p[7]) / k];
}

/** Largest scale that keeps every corner of a box inside a frame around the look-at point. Sizes in um and CSS pixels. */
export function fit(c: Camera, box: { x: number; y: number; z0: number; z1: number }, halfW: number, halfH: number) {
  const ca = Math.cos(c.turn), sa = Math.sin(c.turn), ct = Math.cos(c.tilt), st = Math.sin(c.tilt); let best = Infinity;
  for (const x of [-box.x, box.x]) for (const y of [-box.y, box.y]) for (const z of [box.z0 - c.z, box.z1 - c.z]) {
    const right = ca * x - sa * y, up = ct * (sa * x + ca * y) + st * z, to = -st * (sa * x + ca * y) + ct * z;
    // screen offset = v * scale / (1 - to / d) with d = vh / 2T / scale
    const s = (v: number, half: number) => { const k = Math.abs(v) + half * to * 2 * T / c.vh; return k > 0 ? half / k : Infinity; };   // k <= 0: far behind, always inside
    best = Math.min(best, s(right, halfW), s(up, halfH));
  }
  return best;
}
