// The processor at work: four recorded programs, one after the other, drawn cycle by cycle. What happens when comes from the RTL (runs.ts), how it looks is in scene.ts.
import { glide, moves } from '../glass';
import { RUNS, type Block, type Wire } from './runs';
import { COLOURS, REST, Scene, working } from './scene';
import { NS, SIGNALS, Wave } from './wave';
import { theme } from '../theme';
import { Fit } from './fit';

/** A program begins a little before its first cycle and stays a little after its last. In cycles. */
const LEAD = .45, TAIL = .75;

export function pipeline() {
  const fig = document.querySelector<HTMLElement>('.pipe')!, $ = <T extends Element>(s: string) => fig.querySelector<T>(s)!, pick = $<HTMLElement>('.pick'), title = $<HTMLElement>('.title'), code = $<HTMLElement>('.code'), step = $<HTMLElement>('.step'), count = $<HTMLElement>('.count'), prev = $<HTMLButtonElement>('.prev'), next = $<HTMLButtonElement>('.next'), play = $<HTMLButtonElement>('.play'), canvas = $<HTMLCanvasElement>('canvas'), speeds = [...fig.querySelectorAll<HTMLButtonElement>('[data-pace]')];
  const level = $<HTMLElement>('.level'), calm = matchMedia('(prefers-reduced-motion: reduce)'), svgs = [...fig.querySelectorAll<SVGSVGElement>('.chip > svg')]; let scenes: Scene[] = [], scene: Scene | null = null;
  let more = false, busy = 0, hurry = false; let run = 0, t = -LEAD, pace = .9, playing = !calm.matches, only = false, seen = false, frame = 0, last = 0, goal: number | null = null, asked: Block | null = null, held = false, shown = '', names: string[] = []; const tabs: HTMLElement[] = [];
  const N = () => RUNS[run].cycles.length, cycle = () => Math.max(0, Math.min(N() - 1, Math.floor(t)));
  /** Whether the program stands still, for whatever reason: the button, a step, or a block that was asked about. What moves and what the button says both come from here. */
  const still = () => !playing || asked !== null;

  /** "[2]" becomes the small numbered dot of that instruction. */
  function marked(s: string) { return s.split(/(\[\d\])/).filter(Boolean).map((p) => { if (!/^\[\d\]$/.test(p)) return document.createTextNode(p); const n = document.createElement('i'); n.textContent = p[1]; n.style.background = `var(${COLOURS[+p[1] - 1]})`; return n; }); }
  function open(i: number, at = -LEAD) {
    run = i; t = at; goal = null; shown = ''; const R = RUNS[run]; names = R.code.map((c) => c.split(' ')[0].toLowerCase()); title.textContent = R.title;
    code.replaceChildren(...R.code.map((s, k) => { const li = document.createElement('li'); li.append(...marked(`[${k + 1}]`), ...marked(s)); return li; }));
    for (const svg of svgs) { svg.querySelectorAll('[data-rv] .n').forEach((e, k) => { e.textContent = R.regs[k] ?? ''; e.parentElement!.classList.toggle('none', !R.regs[k]); }); svg.querySelectorAll('[data-mv]').forEach((e, k) => { e.classList.toggle('none', R.cycles[0].m[k] === undefined); e.querySelector('.n')!.textContent = svg.classList[0].startsWith('tall') || svg.dataset.small !== undefined ? `w${k}` : `word ${k}`; }); }
    chart(); for (const b of tabs) { const k = +b.dataset.run!; b.setAttribute('aria-pressed', String(only ? k === run : k < 0)); b.classList.toggle('current', k === run); } pills.mark(tabs[only ? run + 1 : 0]); pills.trail(only ? null : tabs[run + 1]);
  }

  // ---- the waveform and under it the timing chart: a row for each signal and each instruction, a column for each cycle. A column is one button
  /** The rows above the instructions: the time, the clock, two signals and the numbers of the cycles. */
  const TOP = 5; let wave!: Wave; const rate = $<HTMLElement>('.rate'), tag = $<HTMLElement>('.which');
  const time = $<HTMLElement>('.time'), STAGE = ['IF', 'ID', 'EX', 'MEM', 'WB']; let cols: HTMLButtonElement[] = [], cells: [HTMLElement, number][] = [];
  function chart() {
    const R = RUNS[run], grid = document.createElement('div'), put = <T extends HTMLElement>(e: T, c: string, row: string, col: string) => { e.className = c; e.style.gridArea = `${row}/${col}`; e.style.gridRowEnd ||= 'auto'; grid.append(e); return e; }, el = (n: string) => document.createElement(n);
    grid.className = 'grid'; grid.style.setProperty('--n', String(R.cycles.length)); wave = new Wave(R); cells = []; ['Time', 'clk', SIGNALS[wave.used[0]] ?? '', SIGNALS[wave.used[1]] ?? '', 'Cycle'].forEach((s, k) => { put(el('span'), 'corner', String(k + 1), '1').textContent = s; }); for (let k = R.code.length; k < 5; k++) put(el('span'), 'corner', String(k + TOP + 1), '1'); put(wave.el, 'wave', '2', '2'); wave.el.style.gridArea = '2/2/span 3/-1';
    cols = R.cycles.map((c, k) => { const b = document.createElement('button'), n = el('span'); b.type = 'button'; n.textContent = String(k + 1); const ns = el('i'); ns.textContent = k ? String(k * NS) : '0 ns'; b.append(ns, n); b.onclick = () => to(k); b.setAttribute('aria-label', `Cycle ${k + 1}, from ${k * NS} to ${(k + 1) * NS} ns: ` + (c.s.map((q, z) => q > 0 ? `${names[q - 1]} ${q} in ${STAGE[z]}${c.x?.includes(q) ? ', dropped' : c.h?.includes(z) ? ', stalled' : ''}` : '').filter(Boolean).join('; ') || 'empty') + SIGNALS.map((s, z) => c.v[z] === '1' ? `; ${s} high` : '').join('')); put(b, 'at', '1', String(k + 2)); b.style.gridRowEnd = '-1'; return b; });
    R.code.forEach((s, k) => { const e = put(el('span'), 'row', String(k + TOP + 1), '1'), m = el('span'), rest = el('span'), w = s.split(' '); m.textContent = w[0]; rest.className = 'rest'; rest.append(...marked(w.length > 1 ? '\u00a0' + w.slice(1).join(' ') : '')); e.append(...marked(`[${k + 1}]`), m, rest); });
    R.cycles.forEach((c, k) => {
      c.s.forEach((q, z) => { if (q <= 0) return; const e = put(el('b'), `s${c.x?.includes(q) ? ' lost' : c.h?.includes(z) ? ' wait' : ''}`, String(q + TOP), String(k + 2)); e.textContent = STAGE[z]; e.style.setProperty('--c', `var(${COLOURS[q - 1]})`); e.setAttribute('aria-hidden', 'true'); cells.push([e, k]); });
      for (const [w, z] of [['ex', 3], ['mem', 4]] as const) if (c.w[w]) { const e = put(el('i'), `way ${w}`, String(c.s[z] + TOP), String(k + 2)); e.style.gridRowEnd = String(c.s[2] + TOP + 1); e.style.setProperty('--c', `var(${COLOURS[c.s[z] - 1]})`); cells.push([e, k]); }
    });
    time.replaceChildren(grid); time.scrollLeft = 0; look(-1);
  }
  /** The mouse is over a cycle: its column is marked by itself, through waveform and chart. In the diagram the blocks and wires that work in it get a firm line. */
  let over = -1; function look(k: number) {
    if (k === over) return; over = k; const c = RUNS[run].cycles[k], on: string[] = c ? [...working(c), ...Object.keys(c.w)] : []; tag.textContent = c ? `Cycle ${k + 1}` : ''; tag.classList.toggle('on', !!c);
    for (const svg of svgs) for (const e of svg.querySelectorAll<SVGElement>('[data-b],[data-w]')) e.classList.toggle('over', on.includes(e.dataset.b ?? e.dataset.w!));
  }
  time.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') look(cols.indexOf((e.target as Element).closest<HTMLButtonElement>('.at')!)); }); time.addEventListener('pointerleave', () => look(-1));
  /** How long a cycle takes in the chip and how long here. */
  const slower = () => `100 MHz, ${NS} ns per cycle.` + (calm.matches ? '' : ` Shown ${Math.round(pace / (NS * 1e-9) / 1e6)} million times slower.`);
  /** What has happened so far is in the chart. Where it is wider than its box, the box follows, unless someone is moving it. */
  function follow(i: number, k: number) {
    for (const [e, q] of cells) e.classList.toggle('on', q <= i); cols.forEach((b, q) => { b.tabIndex = q === k ? 0 : -1; if (q === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    const b = cols[k], first = cols[0].offsetLeft, room = time.clientWidth - first; if (time.scrollWidth > time.clientWidth + 1 && performance.now() > busy) time.scrollTo({ left: Math.max(0, b.offsetLeft - first - (room - b.offsetWidth) * .6), behavior: calm.matches || !seen ? 'auto' : 'smooth' });
  }
  for (const e of ['pointerdown', 'touchstart', 'wheel']) time.addEventListener(e, () => { busy = performance.now() + 4000; }, { passive: true });
  function to(k: number) { release(); playing = false; if (calm.matches) t = k + REST; else { goal = k + REST; hurry = true; } shown = ''; wake(); }
  time.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1, Home: -99, End: 99 }[e.key]; if (!d || e.altKey || e.ctrlKey || e.metaKey) return; e.preventDefault(); busy = 0; const k = Math.max(0, Math.min(N() - 1, cols.indexOf(document.activeElement as HTMLButtonElement) + d)); to(k); cols[k].tabIndex = 0; cols[k].focus({ preventScroll: true }); });

  /** The words and numbers. They change once per cycle, or when something is pressed. */
  function words() {
    const R = RUNS[run], n = N(), i = Math.floor(t), k = cycle(), c = R.cycles[k], quick = !still() && pace < 2, id = [run, i, still(), asked, quick, goal !== null].join(); if (id === shown) return; shown = id;
    play.textContent = still() ? 'Play' : 'Pause'; { const s = slower(); if (rate.textContent !== s) rate.textContent = s; } prev.disabled = k === 0; count.textContent = `Cycle ${k + 1} of ${n}`; step.setAttribute('aria-live', still() ? 'polite' : 'off'); fig.classList.toggle('asked', asked !== null);
    step.replaceChildren(...marked(asked ? c.b[asked] : quick ? R.about : c.t)); for (const s of speeds) s.setAttribute('aria-pressed', String(+s.dataset.pace! === pace));
    // registers and memory as the cycle begins; after the last cycle, with its own write
    const live = i >= 0 && i < n, regs = i < 0 ? R.regs.map(() => '') : i < n ? c.r : c.r.map((v, q) => c.w.wb?.startsWith(R.regs[q] + ' = ') ? c.w.wb.split(' = ')[1] : v), acc = i < 0 ? 0 : c.a, put = (e: Element, v: string) => { if (e.textContent !== v) e.textContent = v; };
    for (const svg of svgs) {
      svg.querySelectorAll('[data-rv]').forEach((e, q) => { put(e.querySelector('.v')!, regs[q] || (R.regs[q] ? '–' : '')); e.classList.toggle('on', live && k > 0 && regs[q] !== R.cycles[k - 1].r[q]); });
      svg.querySelectorAll('[data-mv]').forEach((e, q) => { const v = (i < 0 ? R.cycles[0] : c).m[q]; put(e.querySelector('.v')!, v === undefined ? '' : String(v)); e.classList.toggle('on', live && k > 0 && v !== R.cycles[k - 1].m[q]); });
      put(svg.querySelector('[data-acc]')!, R.id === 'mac' ? String(acc) : ''); put(svg.querySelector('[data-op]')!, live ? svg.classList[0].startsWith('tall') ? (c.o ?? '').replace(' half', '') : c.o ?? '' : '');
      svg.querySelectorAll<SVGElement>('[data-d]').forEach((e) => { const v = c.d[e.dataset.d as keyof typeof c.d]; put(e, v === undefined || !live ? '' : e.dataset.d === 'p' ? `product ${v}` : String(v)); });
      svg.querySelectorAll<SVGElement>('[data-l]').forEach((e) => { e.dataset.t ??= e.textContent!; const w = e.dataset.l as Wire, v = live ? c.w[w] : undefined; e.classList.toggle('on', v !== undefined); if (!e.hasAttribute('transform')) put(e, v === undefined ? e.dataset.t : w === 'pc' ? `branch target: ${R.code[+v.match(/\d/)![0] - 1]}` : e.dataset.t ? `${e.dataset.t}: ${v}` : v); });
      svg.querySelectorAll<SVGElement>('[data-b]').forEach((e) => { e.classList.toggle('asked', e.dataset.b === asked); e.setAttribute('aria-label', c.b[e.dataset.b as Block].replace(/[[\]]/g, '')); });
    }
    follow(i, k); [...code.children].forEach((li, q) => { const been = R.cycles.slice(0, k + 1).some((x) => x.s.includes(q + 1)), here = live && c.s.includes(q + 1), lost = R.cycles.slice(0, i < n ? k : n).some((x) => x.x?.includes(q + 1)); li.classList.toggle('in', here && !lost); li.classList.toggle('gone', been && lost); });
  }
  function paint() {
    words(); wave.draw(t); const was = scene; scene = scenes.find((s) => s.resize()) ?? null; if (!scene) return; if (scene !== was) canvas.style.aspectRatio = '';
    canvas.style.opacity = String(calm.matches ? 1 : Math.min(1, (t + LEAD) / .3, (N() + TAIL - t) / .3)); scene.draw(RUNS[run], t, names);
  }
  /** Where a pause comes to rest: a moment of the cycle when all that it does can be seen. */
  const rest = () => { const i = Math.floor(t), u = t - i; return i < 0 ? REST : i >= N() ? t : u <= REST ? i + REST : u < .8 || i === N() - 1 ? t : i + 1 + REST; };
  function tick(now: number) {
    frame = 0; const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
    if (goal !== null) { const far = Math.abs(goal - t), v = hurry ? dt * Math.max(2.5, far * 6) : dt / Math.min(pace, .9) * Math.max(1, far * 1.6); t = goal > t ? Math.min(goal, t + v) : Math.max(goal, t - v); if (t === goal) goal = null; }
    else if (!still()) { t += dt / pace; if (t >= N() + TAIL) open(only ? run : (run + 1) % RUNS.length); }
    moves(); paint(); go();
  }
  /** Asks for the next picture, while there is something to move and it is in view. */
  function go() { if (!frame && seen && (goal !== null || !still())) frame = requestAnimationFrame(tick); }
  function wake() { if (!frame) last = performance.now(); paint(); go(); }
  function halt() { if (calm.matches) t = cycle() + REST; else goal = rest(); }
  const release = () => { asked = null; held = false; hurry = false; };
  function by(d: number) {
    release(); const moving = playing; playing = false; let k = Math.floor(goal ?? t) + d; if (moving && d > 0 && t < Math.floor(t) + REST) k = Math.floor(t);
    if (k >= N()) { open(only ? run : (run + 1) % RUNS.length); k = 0; } k = Math.max(0, k); if (calm.matches) t = k + REST; else goal = k + REST; wake();
  }
  /** Choosing a program or Play brings the whole panel into the window, once: one glide that any scrolling ends. */
  const fit = new Fit(fig, canvas.parentElement!, pick, time), show = () => { if (fit.on && !fit.seen) scrollTo({ top: fit.top, behavior: calm.matches ? 'instant' : 'smooth' }); };
  const choose = (i: number) => { only = i >= 0; release(); if (i >= 0 || calm.matches) open(Math.max(0, i), calm.matches ? REST : -LEAD); else open(run, t); if (!calm.matches) playing = true; wake(); };
  function ask(b: Block | null, keep = false) { if (b === asked && keep === held) return; const first = asked === null; asked = b; held = keep && b !== null; if (b && first && playing) halt(); else if (!b && playing) goal = null; shown = ''; wake(); }

  for (const [i, name] of [[-1, 'All four'], ...RUNS.map((r, i) => [i, r.name])] as [number, string][]) { const b = document.createElement('button'), s = document.createElement('span'); b.type = 'button'; b.dataset.run = String(i); s.textContent = name; b.append(s); b.onclick = () => { choose(i); show(); }; pick.insertBefore(b, level); tabs.push(b); }
  const pills = glide(pick, tabs);
  for (const b of level.querySelectorAll('button')) b.onclick = () => { more = b.dataset.level === '1'; fig.classList.toggle('detailed', more); for (const o of level.querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b)); if (!more && asked === 'hz') release(); fit.now(); shown = ''; wake(); };
  play.onclick = () => { const on = still(); release(); playing = on; if (on) { goal = null; show(); } else halt(); shown = ''; wake(); };
  prev.onclick = () => by(-1); next.onclick = () => by(1);
  for (const s of speeds) s.onclick = () => { pace = +s.dataset.pace!; release(); playing = true; goal = null; shown = ''; wake(); };
  $<HTMLElement>('.player').addEventListener('keydown', (e) => { if (e.altKey || e.ctrlKey || e.metaKey || e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); by(e.key === 'ArrowLeft' ? -1 : 1); });

  // a block: the mouse asks while it is over it, a tap or Enter until the next one. One tab stop, the arrows go from block to block
  for (const svg of svgs) {
    const all = [...svg.querySelectorAll<SVGElement>('[data-b]')], at = (e: Event) => (e.target as Element).closest<SVGElement>('[data-b]')?.dataset.b as Block | undefined;
    all.forEach((e, i) => { e.setAttribute('tabindex', i ? '-1' : '0'); e.setAttribute('role', 'button'); });
    svg.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !held) ask(at(e) ?? null); }); svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !held) ask(null); });
    svg.addEventListener('click', (e) => { const b = at(e) ?? null, mouse = (e as PointerEvent).pointerType === 'mouse'; if (held && b === asked) ask(mouse ? b : null); else ask(b, b !== null); });
    svg.addEventListener('keydown', (e) => { const i = all.indexOf(e.target as SVGElement); if (i < 0) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const b = all[i].dataset.b as Block; ask(held && b === asked ? null : b, true); } else if (e.key === 'Escape') ask(null); else if (/^Arrow/.test(e.key)) { e.preventDefault(); const to = all[(i + (/Left|Up/.test(e.key) ? all.length - 1 : 1)) % all.length]; all[i].setAttribute('tabindex', '-1'); to.setAttribute('tabindex', '0'); to.focus(); if (held) ask(to.dataset.b as Block, true); } });
  }
  document.addEventListener('click', (e) => { if (held && !(e.target as Element).closest?.('.pipe,.theme')) ask(null); });

  scenes = svgs.map((s) => new Scene(s, canvas)); const still0 = () => { fig.classList.toggle('calm', calm.matches); if (calm.matches) { playing = false; goal = null; t = cycle() + REST; } };
  still0(); calm.addEventListener('change', () => { still0(); wake(); }); open(0, calm.matches ? REST : -LEAD); paint(); document.fonts?.ready.then(() => { fit.now(); scenes.forEach((s) => s.fresh()); paint(); }); theme.onset(() => { scenes.forEach((s) => s.fresh(true)); paint(); });
  fit.now(); addEventListener('resize', () => fit.now()); new ResizeObserver(() => { if (seen) wake(); else paint(); }).observe(canvas.parentElement!);
  // out of sight it stops, and goes on from there
  const inView = new Set<Element>(), eye = new IntersectionObserver((L) => { for (const e of L) if (e.isIntersecting) inView.add(e.target); else inView.delete(e.target); const was = seen; seen = inView.size > 0; if (seen && !was) wake(); else if (!seen) { cancelAnimationFrame(frame); frame = 0; } });
  eye.observe(canvas.parentElement!); eye.observe(time);
  if (import.meta.env.DEV) Object.assign(window, { player: { get at() { return { run, t, playing, asked, goal, running: frame !== 0, only }; }, get seen() { return scene!.seen; }, get wave() { return wave; }, get scene() { return scene!; }, set(r: number, v: number) { playing = false; release(); if (r !== run) open(r); goal = null; t = v; paint(); } } });
}
