// Turning a model by hand, in every direction and without an end: a turn around the chip's upright axis, and a tilt that runs
// past the top and the bottom like any other angle. It is kept apart from the planned view, so it can always go back to it.
import { clamp, mix, smooth, type Camera } from './camera';

const FULL = 2 * Math.PI, SPEED = .0062;                    // radians per CSS pixel
/** What is being turned: the chip and its cells, or the circuit board. */
export interface Turned { cam: Camera; busy: boolean; follow: (rate?: number) => void; wake: () => void }
interface Page { world: Turned; still: () => boolean; frame: () => { w: number; h: number }; fade: () => void; changed: () => void }

export function turned({ world, still, frame, fade, changed }: Page) {
  const at = { turn: 0, tilt: 0, x: 0, y: 0 }, spin = { turn: 0, tilt: 0 };
  let side = 1, back: (typeof at & { t: number; to: typeof at }) | null = null, held = false, last = 0;
  const off = () => Math.abs(at.turn) + Math.abs(at.tilt) > .02 || Math.abs(at.x) + Math.abs(at.y) > 2;
  /** Whole turns do not show, so they are dropped: the way back is never longer than half a turn. */
  const unwind = () => { for (const k of ['turn', 'tilt'] as const) { const n = Math.round(at[k] / FULL) * FULL; if (n) { at[k] -= n; world.cam = { ...world.cam, [k]: world.cam[k] - n }; } } };
  const o = {
    at, SPEED, from: 0,
    get off() { return off() && (!back || !!back.to.turn || !!back.to.tilt); },
    /** Moving by itself towards a place. */
    get going() { return !!back; },
    /** The planned view, turned. `room`: the largest size that fits at every angle. */
    on(c: Camera, room: number): Camera {
      if (!at.turn && !at.tilt && !at.x && !at.y) return c;
      const k = smooth(Math.hypot(at.turn, at.tilt) / .6);
      return { ...c, turn: c.turn + at.turn, tilt: c.tilt + at.tilt, ox: c.ox + at.x, oy: c.oy + at.y, scale: mix(c.scale, Math.min(c.scale, room), k) };
    },
    /** A hand takes hold. Upside down, left and right change places, so the near side always goes with the hand. */
    grab(tilt: number) { held = true; back = null; world.busy = false; spin.turn = spin.tilt = 0; side = Math.sin(tilt) < -.001 ? -1 : 1; last = 0; o.from = scrollY; },
    turn(dx: number, dy: number, rate = 24) {
      const now = performance.now(), dt = last ? clamp((now - last) / 1000, .004, .1) : 0, a = dx * SPEED * side, b = -dy * SPEED; last = now; back = null; o.from = scrollY;
      at.turn += a; at.tilt += b; if (dt) { const k = 1 - Math.exp(-dt * 22); spin.turn = mix(spin.turn, a / dt, k); spin.tilt = mix(spin.tilt, b / dt, k); } changed(); world.follow(rate);
    },
    pan(dx: number, dy: number) { const { w, h } = frame(); back = null; o.from = scrollY; at.x = clamp(at.x + dx, -w * .25, w * .25); at.y = clamp(at.y + dy, -h * .25, h * .25); world.follow(24); },
    /** Let go: it runs on a little, unless the hand had stopped. */
    drop(moved: boolean) { held = false; if (!moved || still() || performance.now() - last > 60) { spin.turn = spin.tilt = 0; return; } const v = Math.hypot(spin.turn, spin.tilt), k = v > 9 ? 9 / v : 1; spin.turn *= k; spin.tilt *= k; world.busy = true; world.wake(); },
    /** Back to the planned view. */
    release() {
      if (back || held && !still() && o.from === scrollY || !at.turn && !at.tilt && !at.x && !at.y) return; spin.turn = spin.tilt = 0; unwind(); o.from = scrollY;
      if (still()) { Object.assign(at, { turn: 0, tilt: 0, x: 0, y: 0 }); changed(); fade(); return; }
      back = { ...at, t: 0, to: { turn: 0, tilt: 0, x: 0, y: 0 } }; world.busy = true; world.follow(12);
    },
    /** Turns to a given offset by the shorter way, from any angle. */
    face(turn: number, tilt: number) {
      held = false; spin.turn = spin.tilt = 0; back = null; unwind(); o.from = scrollY; const near = (v: number, a: number) => v + Math.round((a - v) / FULL) * FULL, to = { turn: near(turn, at.turn), tilt: near(tilt, at.tilt), x: 0, y: 0 };
      if (still()) { Object.assign(at, to); changed(); fade(); return; }
      back = { ...at, t: 0, to }; world.busy = true; world.follow(12);
    },
    /** Gone at once: nobody sees it. */
    clear() { back = null; held = false; spin.turn = spin.tilt = 0; Object.assign(at, { turn: 0, tilt: 0, x: 0, y: 0 }); world.busy = false; changed(); },
    /** The tilt slider takes over the tilt, the turn stays. */
    level() { if (at.tilt) { unwind(); at.tilt = 0; } },
    step(dt: number) {
      if (back) {
        const z = back.to; back.t += dt / clamp(.55 + Math.hypot(back.turn - z.turn, back.tilt - z.tilt) * .16, .55, 1.3); const k = 1 - smooth(back.t); for (const n of ['turn', 'tilt', 'x', 'y'] as const) at[n] = z[n] + (back[n] - z[n]) * k;
        if (back.t >= 1) { back = null; world.busy = false; } changed(); return;
      }
      if (held || !spin.turn && !spin.tilt) { if (!back) world.busy = false; return; }
      at.turn += spin.turn * dt; at.tilt += spin.tilt * dt; const k = Math.exp(-dt * 5.5); spin.turn *= k; spin.tilt *= k; if (Math.hypot(spin.turn, spin.tilt) < .02) { spin.turn = spin.tilt = 0; world.busy = false; } changed();
    },
  };
  return o;
}
