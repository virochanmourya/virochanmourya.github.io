// One finger on a model, the same on all three: sideways turns it, up and down belongs to the page. The Rotate button gives it the finger in every direction.

/** Up to 55 degrees either side of horizontal is sideways. */
const STEEP = Math.tan(55 * Math.PI / 180);
/** What a finger that has moved this far wants. Once it is said it holds until the finger lifts. Empty: too short to tell. */
export const wants = (dx: number, dy: number): '' | 'turn' | 'page' => Math.hypot(dx, dy) < 6 ? '' : Math.abs(dy) <= Math.abs(dx) * STEEP ? 'turn' : 'page';

/** Keeps the browser from taking a touch that belongs to the model. It asks before the page may start to scroll, afterwards it is too late. */
export function guard(c: HTMLCanvasElement, ours: (e: TouchEvent) => boolean) {
  for (const n of ['touchstart', 'touchmove'] as const) c.addEventListener(n, (e) => { if (e.cancelable && (e.touches.length > 1 || ours(e))) e.preventDefault(); }, { passive: false });
}

/** The Rotate button. It goes off again at the next tap on it, at a touch beside the model, and when the page moves, so nobody gets stuck.
 *  `keep`: controls that belong to turning and leave it on. */
export function rotor(button: HTMLElement, keep: string, model: () => HTMLCanvasElement | null, over: (x: number, y: number) => boolean, changed: (on: boolean) => void = () => {}) {
  let on = false, from = 0; const set = (to: boolean) => { if (to === on) return; on = to; from = scrollY; button.setAttribute('aria-pressed', String(on)); changed(on); };
  button.addEventListener('click', () => set(!on));
  document.addEventListener('pointerdown', (e) => { if (!on || !e.isPrimary) return; const t = e.target as Element; if (t === model() ? !over(e.clientX, e.clientY) : !t.closest?.(keep)) set(false); }, true);
  addEventListener('scroll', () => { if (on && Math.abs(scrollY - from) > 40) set(false); }, { passive: true });
  return { get on() { return on; }, off: () => set(false) };
}
