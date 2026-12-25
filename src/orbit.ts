// Turning a model by hand, in every direction and without an end: a turn around the chip's upright axis, and a tilt that runs
// past the top and the bottom like any other angle. It is kept apart from the planned view, so it can always go back to it.
import { clamp, mix, smooth, type Camera } from './camera';

const FULL = 2 * Math.PI, SPEED = .0062;                    // radians per CSS pixel
/** How quickly a turn runs out after the hand has let go, per second. */
const SLOWS = 5.5;
/** Seconds in which a model steps back to where it fits at every angle, when a hand begins to turn it. */
export const EASE = .5;
/** What is being turned: the chip and its cells, or the circuit board. */
export interface Turned { cam: Camera; busy: boolean; follow: (rate?: number) => void; wake: () => void }
interface Page { world: Turned; still: () => boolean; frame: () => { w: number; h: number }; fade: () => void; changed: () => void }

export function turned({ world, still, frame, fade, changed }: Page) {
  const at = { turn: 0, tilt: 0, x: 0, y: 0 }, spin = { turn: 0, tilt: 0 };
  let side = 1, back: (typeof at & { t: number; room: number }) | null = null, held = false, last = 0;
  /** 0: the planned size, 1: the one that fits at every angle. It changes once when a turn begins and once on the way back, never with the angle. */
  let room = 0, wide = false, was = 0, t = 1;
  const off = () => wide || Math.abs(at.turn) + Math.abs(at.tilt) > .02 || Math.abs(at.x) + Math.abs(at.y) > 2;
  /** Whole turns do not show, so they are dropped: the way back is never longer than half a turn. */
  const unwind = () => { for (const k of ['turn', 'tilt'] as const) { const n = Math.round(at[k] / FULL) * FULL; if (n) { at[k] -= n; world.cam = { ...world.cam, [k]: world.cam[k] - n }; } } };
  const o = {
    at, SPEED, from: 0,
    get off() { return off() && !back; },
    /** In somebody's hand. */
    get held() { return held; },
    /** Where a turn that runs on by itself will come to rest. */
    get rests() { return { turn: at.turn + spin.turn / SLOWS * +!held, tilt: at.tilt + spin.tilt / SLOWS * +!held }; },
    /** The planned view, turned. `all`: the largest size that fits at every angle. */
    on(c: Camera, all: number): Camera {
      if (!at.turn && !at.tilt && !at.x && !at.y && !room) return c;
      return { ...c, turn: c.turn + at.turn, tilt: c.tilt + at.tilt, ox: c.ox + at.x, oy: c.oy + at.y, scale: mix(c.scale, Math.min(c.scale, all), room) };
    },
    /** A hand takes hold. Upside down, left and right change places, so the near side always goes with the hand. */
    grab(tilt: number) { held = true; back = null; world.busy = false; spin.turn = spin.tilt = 0; side = Math.sin(tilt) < -.001 ? -1 : 1; last = 0; o.from = scrollY; },
    turn(dx: number, dy: number, rate = 24) {
      const now = performance.now(), dt = last ? clamp((now - last) / 1000, .004, .1) : 0, a = dx * SPEED * side, b = -dy * SPEED; last = now; back = null; o.from = scrollY;
      at.turn += a; at.tilt += b; if (dt) { const k = 1 - Math.exp(-dt * 22); spin.turn = mix(spin.turn, a / dt, k); spin.tilt = mix(spin.tilt, b / dt, k); } if (!wide && off()) { wide = true; was = room; t = still() ? 1 : 0; if (t) room = 1; } changed(); world.follow(rate);
    },
    pan(dx: number, dy: number) { const { w, h } = frame(); back = null; o.from = scrollY; at.x = clamp(at.x + dx, -w * .25, w * .25); at.y = clamp(at.y + dy, -h * .25, h * .25); world.follow(24); },
    /** Let go: it runs on a little, unless the hand had stopped. */
    drop(moved: boolean) { held = false; if (!moved || still() || performance.now() - last > 60) { spin.turn = spin.tilt = 0; return; } const v = Math.hypot(spin.turn, spin.tilt), k = v > 9 ? 9 / v : 1; spin.turn *= k; spin.tilt *= k; world.busy = true; world.wake(); },
    /** Back to the planned view. */
    release() {
      if (back || held && !still() && o.from === scrollY || !at.turn && !at.tilt && !at.x && !at.y && !wide) return; spin.turn = spin.tilt = 0; unwind(); o.from = scrollY;
      wide = false; if (still()) { room = 0; Object.assign(at, { turn: 0, tilt: 0, x: 0, y: 0 }); changed(); fade(); return; }
      back = { ...at, t: 0, room }; world.busy = true; world.follow(12);
    },
    /** Something else moves it from here on, by setting `at`. */
    yield() { held = wide = false; room = 0; back = null; spin.turn = spin.tilt = 0; world.busy = false; unwind(); o.from = scrollY; },
    /** Gone at once: nobody sees it. */
    clear() { back = null; held = wide = false; room = 0; spin.turn = spin.tilt = 0; Object.assign(at, { turn: 0, tilt: 0, x: 0, y: 0 }); world.busy = false; changed(); },
    /** The tilt slider takes over the tilt, the turn stays. */
    level() { if (at.tilt) { unwind(); at.tilt = 0; } },
    step(dt: number) {
      if (back) {
        back.t += dt / clamp(.55 + Math.hypot(back.turn, back.tilt) * .16, .55, 1.3); const k = 1 - smooth(back.t); for (const n of ['turn', 'tilt', 'x', 'y'] as const) at[n] = back[n] * k; room = back.room * k;
        if (back.t >= 1) { back = null; world.busy = false; } changed(); return;
      }
      const eases = wide && t < 1; if (eases) { t = Math.min(1, t + dt / EASE); room = mix(was, 1, smooth(t)); changed(); }
      if (held || !spin.turn && !spin.tilt) { world.busy = eases; return; }
      at.turn += spin.turn * dt; at.tilt += spin.tilt * dt; const k = Math.exp(-dt * SLOWS); spin.turn *= k; spin.tilt *= k; if (Math.hypot(spin.turn, spin.tilt) < .02) { spin.turn = spin.tilt = 0; world.busy = eases; } changed();
    },
  };
  return o;
}
