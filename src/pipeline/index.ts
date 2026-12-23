// Plays four recorded programs on the pipeline diagram, one clock cycle at a time. What is where comes from the RTL (runs.ts).
import { gloss } from '../gloss';
import { RUNS } from './runs';

const NS = 'http://www.w3.org/2000/svg', PACE = 2600, COLOURS = ['#7fb2ff', '#ffb454', '#8fdc7a', '#f08fc0', '#e9e07a'];
// where a token stands in each stage, where it comes in and where it leaves; the MAC's row of 72 bits
const LAYOUT = {
  wide: { at: [[135, 80], [375, 80], [615, 80], [855, 80], [1095, 80]], from: [135, 40], to: [1095, 40], r: 12, bits: [383, 267.5, 176 / 72, 5] },
  tall: { at: [[173, 19], [173, 77], [173, 143], [173, 209], [173, 267]], from: [173, 2], to: [173, 284], r: 10.5, bits: [260, 142, 80 / 72, 4] },
} as const;

export function pipeline() {
  const fig = document.querySelector<HTMLElement>('.pipe')!, $ = <T extends Element>(s: string) => fig.querySelector<T>(s)!, pick = $<HTMLElement>('.pick'), code = $<HTMLElement>('.code'), step = $<HTMLElement>('.step'), count = $<HTMLElement>('.count'), prev = $<HTMLButtonElement>('.prev'), next = $<HTMLButtonElement>('.next'), play = $<HTMLButtonElement>('.play');
  let run = 0, cycle = -1, timer = 0, playing = false;
  const make = (n: string, a: Record<string, string | number>, to: Element) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, String(a[k])); to.append(e); return e; };
  const views = (['wide', 'tall'] as const).map((k) => { const svg = $<SVGElement>(`.${k}`); return { ...LAYOUT[k], wires: [...svg.querySelectorAll<SVGElement>('[data-w]')], bitsAt: svg.querySelector('.bits')!, layer: svg.querySelector('.tokens')!, tokens: [] as SVGElement[], gaps: [] as SVGElement[], cells: [] as SVGElement[] }; });

  function build() {
    code.replaceChildren(...RUNS[run].code.map((t, i) => { const li = document.createElement('li'), n = document.createElement('i'); n.textContent = String(i + 1); n.style.background = COLOURS[i]; li.append(n, ...marked(t)); return li; }));
    for (const v of views) {
      v.layer.replaceChildren(); const put = (n: string, c: string, colour = '') => { const g = make('g', { class: c, opacity: 1 }, v.layer) as SVGElement; make('circle', { r: v.r, ...(colour && { fill: colour }) }, g); if (n) make('text', { y: 4.6 }, g).textContent = n; g.style.opacity = '0'; g.style.transform = `translate(${v.from[0]}px,${v.from[1]}px)`; return g; };
      v.gaps = v.at.map((p) => { const g = put('', 'gap'); g.style.transform = `translate(${p[0]}px,${p[1]}px)`; return g; }); v.tokens = RUNS[run].code.map((_, i) => put(String(i + 1), 'token', COLOURS[i]));
      v.bitsAt.replaceChildren(); v.cells = []; if (RUNS[run].id === 'mac') for (let b = 0; b < 8; b++) v.cells.push(make('rect', { x: v.bits[0] + (71 - b) * v.bits[2], y: v.bits[1], width: v.bits[2] * .8, height: v.bits[3], opacity: 0 }, v.bitsAt) as SVGElement);
    }
    for (const b of pick.children) b.setAttribute('aria-pressed', String(+(b as HTMLElement).dataset.run! === run));
  }
  /** "[2]" becomes the small numbered dot of that instruction. */
  function marked(t: string) { return t.split(/(\[\d\])/).filter(Boolean).map((p) => { if (!/^\[\d\]$/.test(p)) return document.createTextNode(p); const n = document.createElement('i'); n.textContent = p[1]; n.style.background = COLOURS[+p[1] - 1]; return n; }); }

  function show() {
    const R = RUNS[run], c = R.cycles[cycle], N = R.cycles.length; fig.classList.toggle('playing', !!c); prev.disabled = cycle <= 0; next.disabled = cycle >= N - 1; play.textContent = playing ? 'Pause' : cycle >= N - 1 ? 'Play again' : 'Play'; count.textContent = `Cycle ${Math.max(0, cycle + 1)} of ${N}`; step.setAttribute('aria-live', playing ? 'off' : 'polite');
    if (!c) { for (const v of views) for (const w of v.wires) w.classList.remove('on'); return; } step.replaceChildren(...marked(c.t));
    const on = new Set((c.w ?? '').split(' ')), by: Record<string, number> = { if: c.s[0], ex: c.s[3], mem: c.s[4], wb: c.s[4], ma: c.s[2], mb: c.s[2], md: c.s[2], mr: c.s[2], st: c.s[2], ld: c.s[3] };
    for (const v of views) {
      v.tokens.forEach((g, i) => { const s = c.s.indexOf(i + 1), came = R.cycles.slice(0, cycle).some((q) => q.s.includes(i + 1)), last = R.cycles.slice(0, cycle).reverse().find((q) => q.s.includes(i + 1))?.s.indexOf(i + 1) ?? -1, p = s >= 0 ? v.at[s] : !came ? v.from : last === 4 ? v.to : v.at[last]; g.style.opacity = s >= 0 ? '1' : '0'; g.style.transform = `translate(${p[0]}px,${p[1]}px)`; g.classList.toggle('held', s >= 0 && !!c.h?.includes(s)); });
      v.gaps.forEach((g, i) => { g.style.opacity = c.s[i] < 0 ? '1' : '0'; }); v.cells.forEach((b, i) => b.setAttribute('opacity', String((c.a ?? 0) >> i & 1)));
      for (const w of v.wires) { const k = w.dataset.w!; w.classList.toggle('on', on.has(k)); if (on.has(k) && by[k] > 0) w.style.setProperty('--by', COLOURS[by[k] - 1]); }
    }
    [...code.children].forEach((li, i) => { const seen = R.cycles.slice(0, cycle).some((q) => q.s.includes(i + 1)), here = c.s.includes(i + 1), done = R.cycles.slice(0, cycle + 1).some((q) => q.s[4] === i + 1); li.classList.toggle('in', here); li.classList.toggle('gone', seen && !here && !done); });
  }
  const halt = () => { clearTimeout(timer); playing = false; };
  const tick = () => { if (cycle >= RUNS[run].cycles.length - 1) { halt(); show(); return; } cycle++; if (cycle >= RUNS[run].cycles.length - 1) playing = false; show(); if (playing) timer = window.setTimeout(tick, PACE); };
  const by = (d: number) => { halt(); cycle = Math.min(RUNS[run].cycles.length - 1, Math.max(0, cycle + d)); show(); };
  RUNS.forEach((r, i) => { const b = document.createElement('button'), t = document.createElement('span'); b.type = 'button'; b.dataset.run = String(i); t.textContent = r.name; b.append(t); gloss(t, b); b.onclick = () => { const go = playing; halt(); run = i; cycle = -1; build(); playing = go; if (go) tick(); else { cycle = 0; show(); } }; pick.append(b); });
  play.onclick = () => { if (playing) { halt(); show(); return; } if (cycle >= RUNS[run].cycles.length - 1) { cycle = -1; build(); } playing = true; tick(); };
  prev.onclick = () => by(-1); next.onclick = () => by(1);
  $<HTMLElement>('.player').addEventListener('keydown', (e) => { if (e.altKey || e.ctrlKey || e.metaKey || e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); by(e.key === 'ArrowLeft' ? -1 : 1); });
  // out of sight it waits
  new IntersectionObserver(([e]) => { if (!e.isIntersecting && playing) { halt(); show(); } }).observe(fig); build(); show();
}
