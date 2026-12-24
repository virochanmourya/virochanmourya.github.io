// The waveform over the timing chart, in the same columns: the clock, and the control signals that the program uses. The levels come from the recording (runs.ts).
// A cycle begins at a rising edge, where the chart has its lines, the registers pulse and the capsules cross them. It is drawn as far as the time has come.
import type { Run } from './runs';

/** 100 MHz. */
export const NS = 10;
export const SIGNALS = ['stall', 'forward', 'flush', 'MAC busy'];
/** Heights in CSS pixels, the same as the rows of the grid in style.css. A program uses two signals at most, and the room is always there: the page does not jump from one to the next. */
const CLK = 26, ROW = 20, ROOM = 2;
const SVG = 'http://www.w3.org/2000/svg', clamp = (v: number) => Math.max(0, Math.min(1, v));

export class Wave {
  readonly el = document.createElement('div'); readonly used: number[]; private svg = document.createElementNS(SVG, 'svg'); private dot = document.createElement('div'); private n: number;
  constructor(run: Run) {
    const n = this.n = run.cycles.length, H = CLK + ROOM * ROW, wipe = document.createElement('div'); this.used = SIGNALS.map((_, k) => k).filter((k) => run.cycles.some((c) => c.v[k] === '1'));
    this.svg.setAttribute('viewBox', `0 0 ${n} ${H}`); this.svg.setAttribute('preserveAspectRatio', 'none');
    const path = (d: string, name: string) => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); p.setAttribute('class', name); this.svg.append(p); };
    let d = 'M0 21'; for (let k = 0; k < n; k++) d += `V5H${k + .5}V21H${k + 1}`; path(d + 'V5', 'clk');
    this.used.forEach((k, row) => { const top = CLK + row * ROW, hi = top + 5, lo = top + 16; let d = `M0 ${lo}`, fill = ''; run.cycles.forEach((c, i) => { const on = c.v[k] === '1'; d += `V${on ? hi : lo}H${i + 1}`; if (on) fill += `M${i} ${lo}V${hi}H${i + 1}V${lo}z`; }); const name = `sig s${k}`; path(fill, name + ' fill'); path(d + `V${lo}`, name); });
    this.el.className = 'wave'; this.el.setAttribute('aria-hidden', 'true'); wipe.className = 'wipe'; wipe.append(this.svg); this.dot.className = 'point'; this.dot.append(document.createElement('i')); this.el.append(wipe, this.dot);
  }
  /** `t` in cycles, like the scene. The window over the picture moves and the picture moves back: only two transforms, nothing is painted again. */
  draw(t: number) {
    const p = clamp(t / this.n), wipe = this.svg.parentElement!, back = ((1 - p) * 100).toFixed(4); wipe.style.transform = `translateX(-${back}%)`; this.svg.style.transform = `translateX(${back}%)`;
    // the point runs along the clock: high for the first half of a cycle, low for the second
    const i = Math.floor(t), u = t - i, y = t < 0 || t >= this.n + .5 ? t < 0 ? 21 : 5 : u < .5 ? 21 - 16 * clamp(u / .03) : 5 + 16 * clamp((u - .5) / .03); this.dot.style.transform = `translate(${(p * 100).toFixed(4)}%,${y.toFixed(2)}px)`; this.dot.style.opacity = String(clamp((t + .3) / .2) * clamp((this.n + .7 - t) / .2));
  }
}
