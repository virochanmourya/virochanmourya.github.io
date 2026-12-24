// Where the camera stands in each scene, for any screen size.
import { ball, camera, clamp, fit, mix, type Camera } from './camera';
import { CellStack } from './cells/stack';
import { SILICON, type Box } from './die/viewer';
import { theme } from './theme';

export interface Size { w: number; h: number }
/** Text above, controls below. A phone on its side has text left and controls right, like a desktop. Same limits as in style.css. */
export const narrow = (s: Size) => s.w < 900 && s.h > 560 || s.w < s.h * .9;
const short = (s: Size) => s.h <= 560, huge = (s: Size) => s.w >= 2200;
export const upright = (s: Size) => s.w / s.h < .8;

/** The opening is a photograph with a fixed frame, cropped like `object-fit: cover`. The live die is cropped the same way. */
export const STILLS = {
  wide: { W: 1920, H: 1080, px: .62, py: .5, cam: { x: 760, y: 930, scale: .95, tilt: .9, turn: -.7 } },
  tall: { W: 430, H: 932, px: .5, py: .5, cam: { x: 960, y: 1105, scale: .41, tilt: .82, turn: -.64 } },
};
/** Where the page moves the shared way (theme.flow) nothing covers the chip, so it stands clear of the text: smaller and further to the right. */
const CLEAR = { wide: { ...STILLS.wide, cam: { x: 401, y: 989, scale: .70, tilt: .86, turn: -.62 } }, tall: { ...STILLS.tall, cam: { x: 123, y: 1162, scale: .33, tilt: .8, turn: -.62 } } };
export function opening(s: Size): Camera {
  if (theme.flow) { // the letters take a larger share of a narrow window
    const tall = upright(s), f = tall ? CLEAR.tall : CLEAR.wide, k = Math.max(s.w / f.W, s.h / f.H), more = tall ? 0 : short(s) ? 2.5 : clamp((1920 - s.w) / 554, 0, 1.6);   // the first picture is moved the same way, in index.html
    return camera({ ...f.cam, scale: f.cam.scale * k * (1 - .06 * more), tone: 1 / k, vh: f.H * k, ox: (s.w - f.W * k) * (f.px - .5) + 175 * k * more, oy: (s.h - f.H * k) * (f.py - .5) + 10 * k * more });
  }
  const f = upright(s) ? STILLS.tall : STILLS.wide, k = Math.max(s.w / f.W, s.h / f.H);
  return camera({ ...f.cam, scale: f.cam.scale * k, tone: 1 / k, vh: f.H * k, ox: (s.w - f.W * k) * (f.px - .5), oy: (s.h - f.H * k) * (f.py - .5) });
}

/** The part of the screen that text and controls leave free. */
function free(s: Size, left: number, right: number, top: number, bottom: number) {
  return { ox: (left - right) / 2, oy: (top - bottom) / 2, hw: (s.w - left - right) / 2, hh: (s.h - top - bottom) / 2 };
}
/** On a phone the sign-off results come up over the lower part. This is how high they stand, and the chip makes room. */
export const sheet = { h: 0 };
const dieArea = (s: Size, full: boolean) => narrow(s) ? free(s, 8, 8, full ? 64 : 184, full ? 292 : Math.max(292, sheet.h + 10)) : free(s, full ? 40 : short(s) ? s.w * .37 : huge(s) ? 560 : Math.min(440, s.w * .32), short(s) ? 262 : huge(s) ? 330 : 268, full ? short(s) ? 56 : 76 : short(s) ? 46 : 56, short(s) ? 10 : 40);

export interface Look { tilt: number; turn: number; gap: number }
export function whole(s: Size, look: Look, full = false): Camera {
  const a = dieArea(s, full), c = camera({ ...look, vh: s.h, ox: a.ox, oy: a.oy });
  return { ...c, scale: fit(c, { x: 1000.5, y: 1000.5, z0: -2.6 * look.gap - SILICON, z1: 2.7 * look.gap }, a.hw, a.hh) };
}

/** The whole chip at a size that fits at every angle, for when a hand turns it. */
export const wholeBall = (s: Size, gap: number, full = false) => { const a = dieArea(s, full); return ball(Math.hypot(1000.5, 1000.5, SILICON * .7 + 2.7 * gap), s.h, a.hw, a.hh); };

/** Straight at a region. `beside`: the text on the left stays, so the region sits right of it. */
export function region(s: Size, [x0, y0, x1, y1]: Box, beside: boolean, look: Partial<Camera> = {}): Camera {
  const a = beside ? (narrow(s) ? free(s, 12, 12, s.h * .36, s.h * .26) : free(s, Math.min(560, s.w * .4), 40, 40, 40)) : dieArea(s, true);
  const c = camera({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, tilt: .3, turn: 0, vh: s.h, ox: a.ox, oy: a.oy, ...look });
  return { ...c, scale: look.scale ?? Math.min(90, fit(c, { x: (x1 - x0) / 2, y: (y1 - y0) / 2, z0: 0, z1: 0 }, a.hw, a.hh)) };
}

const cellArea = (s: Size, open: number) => narrow(s) ? free(s, 16, 16, mix(224, 158, clamp(open * 3)), 158) : short(s) ? free(s, s.w * .35, 124, 92, 8) : free(s, huge(s) ? 560 : Math.min(450, s.w * .33), huge(s) ? 340 : 250, 72, 48);
export const cellsBall = (s: Size, open: number) => { const a = cellArea(s, open), top = CellStack.height(open); return ball(Math.hypot(10.3, 10.3, top * .53 + CellStack.BASE * .5), s.h, a.hw, a.hh); };

export function cells(s: Size, centre: [number, number], rise: number, open: number, turn: number, tilt: number): Camera {
  const a = cellArea(s, open), top = CellStack.height(open) * rise;
  const c = camera({ x: centre[0], y: centre[1], z: top * .47, tilt, turn, vh: s.h, ox: a.ox, oy: a.oy });
  return { ...c, scale: fit(c, { x: 10.3, y: 10.3, z0: -CellStack.BASE * clamp(rise), z1: top }, a.hw, a.hh) };
}
