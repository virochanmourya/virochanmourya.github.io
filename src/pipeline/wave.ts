// The waveform over the timing chart, in the same columns: the clock, and the control signals that the program uses. The levels come from the recording (runs.ts).
// A cycle begins at a rising edge, where the chart has its lines, the registers pulse and the capsules cross them. It is drawn as far as the time has come.
// Over the calm lines lies the light: a short tail behind the point on the clock, a flash on each rising edge, and the signals in the running cycle, each in its own colour. It is the same
// path again with a soft halo (wide, thin strokes: nothing is blurred), seen through small windows that move, so the light can only be where the recording has a line.
import type { Run } from './runs';

/** 100 MHz. */
export const NS = 10;
export const SIGNALS = ['stall', 'forward', 'flush', 'MAC busy'];
/** Heights in CSS pixels, the same as the rows of the grid in style.css. A program uses two signals at most, and the room is always there: the page does not jump from one to the next. */
const CLK = 26, ROW = 20, ROOM = 2;
/** How far the light on the clock reaches back, in cycles, and how long the last cycle needs to become calm. */
const TAIL = 1.3, CALM = .3;
const SVG = 'http://www.w3.org/2000/svg', clamp = (v: number) => Math.max(0, Math.min(1, v));

interface Pane { el: HTMLElement; till: HTMLElement; svg: SVGSVGElement }
/** Puts a window that is `w` cycles wide at cycle `at`, open for its first `open` part, and the picture behind it where it belongs. */
function show(q: Pane, at: number, w: number, n: number, open: number) { q.el.style.transform = `translateX(${(at / w * 100).toFixed(3)}%)`; q.till.style.transform = `translateX(${((open - 1) * 100).toFixed(3)}%)`; q.svg.style.transform = `translateX(${((-at + (1 - open) * w) / n * 100).toFixed(4)}%)`; }

export class Wave {
  readonly el = document.createElement('div'); readonly used: number[]; private svg = document.createElementNS(SVG, 'svg'); private dot = document.createElement('div'); private n: number; private tail: Pane; private lit: Pane[]; private edge = document.createElement('div');
  constructor(run: Run) {
    const n = this.n = run.cycles.length, H = CLK + ROOM * ROW, wipe = document.createElement('div'); this.used = SIGNALS.map((_, k) => k).filter((k) => run.cycles.some((c) => c.v[k] === '1'));
    const picture = (svg: SVGSVGElement) => { svg.setAttribute('viewBox', `0 0 ${n} ${H}`); svg.setAttribute('preserveAspectRatio', 'none'); return svg; }, path = (d: string, name: string, to = this.svg) => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); p.setAttribute('class', name); to.append(p); };
    const pane = (name: string, w: number): Pane => { const el = document.createElement('div'), till = document.createElement('div'), svg = picture(document.createElementNS(SVG, 'svg')); el.className = name; till.className = 'till'; el.style.width = `${w / n * 100}%`; svg.style.width = `${n / w * 100}%`; till.append(svg); el.append(till); return { el, till, svg }; };
    const glow = (d: string, name: string, to: SVGSVGElement[]) => { for (const svg of to) for (const layer of ['far', 'mid', 'near', 'core']) path(d, `${layer} ${name}`, svg); };
    picture(this.svg); this.tail = pane('tail', TAIL); this.lit = [pane('lit', 1), pane('lit', 1)]; const lamps = this.lit.map((l) => l.svg);
    let d = 'M0 21'; for (let k = 0; k < n; k++) d += `V5H${k + .5}V21H${k + 1}`; path(d + 'V5', 'clk'); glow(d + 'V5', 'beat', [this.tail.svg]);
    this.used.forEach((k, row) => { const top = CLK + row * ROW, hi = top + 5, lo = top + 16; let d = `M0 ${lo}`, fill = ''; run.cycles.forEach((c, i) => { const on = c.v[k] === '1'; d += `V${on ? hi : lo}H${i + 1}`; if (on) fill += `M${i} ${lo}V${hi}H${i + 1}V${lo}z`; }); const name = `sig s${k}`; path(fill, name + ' fill'); path(d + `V${lo}`, name); for (const svg of lamps) path(fill, `bulb c${k}`, svg); glow(d, `c${k}`, lamps); });
    this.el.className = 'wave'; this.el.setAttribute('aria-hidden', 'true'); wipe.className = 'wipe'; wipe.append(this.svg); this.dot.className = 'point'; this.dot.append(document.createElement('i')); this.edge.className = 'edge'; this.edge.append(document.createElement('i')); this.el.append(wipe, ...this.lit.map((l) => l.el), this.tail.el, this.edge, this.dot);
  }
  /** `t` in cycles, like the scene. The window over the picture moves and the picture moves back: only transforms, nothing is painted again. */
  draw(t: number) {
    const p = clamp(t / this.n), wipe = this.svg.parentElement!, back = ((1 - p) * 100).toFixed(4); wipe.style.transform = `translateX(-${back}%)`; this.svg.style.transform = `translateX(${back}%)`;
    // the point runs along the clock: high for the first half of a cycle, low for the second
    const i = Math.floor(t), u = t - i, y = t < 0 || t >= this.n + .5 ? t < 0 ? 21 : 5 : u < .5 ? 21 - 16 * clamp(u / .03) : 5 + 16 * clamp((u - .5) / .03); this.dot.style.transform = `translate(${(p * 100).toFixed(4)}%,${y.toFixed(2)}px)`; const here = clamp((t + .3) / .2) * clamp((this.n + .7 - t) / .2); this.dot.style.opacity = String(here);
    this.tail.el.style.opacity = String(here); show(this.tail, p * this.n - TAIL, TAIL, this.n, 1);
    this.edge.style.transform = `translateX(${(i / this.n * 100).toFixed(4)}%)`; this.edge.style.opacity = String(t >= 0 && i <= this.n ? here * (1 - clamp(u / .26)) ** 2 : 0);
    // the running cycle, as far as it has come, and the one before it, on its way to calm
    const on = t >= 0 && i < this.n; this.lit[0].el.style.opacity = on ? '1' : '0'; this.lit[1].el.style.opacity = String(i > 0 && i <= this.n ? 1 - clamp(u / CALM) : 0); if (on) show(this.lit[0], i, 1, this.n, u); if (i > 0 && i <= this.n) show(this.lit[1], i - 1, 1, this.n, 1);
  }
}
