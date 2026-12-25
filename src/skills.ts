// Skills, linked to proof. The list in index.html is complete by itself (without a script it is all there is); this makes the map from it: every skill once, the two projects beside
// them, a trace from a skill to the projects that used it, and the line of proof with its link in the project. A trace runs between the rows, turns at 45 degrees and never crosses the other one.
type P = [number, number]; type Id = 'g' | 'c';
const IDS: Id[] = ['g', 'c'], NS = 'http://www.w3.org/2000/svg', section = document.querySelector<HTMLElement>('#skills')!, list = section.querySelector<HTMLDetailsElement>('.all')!, calm = matchMedia('(prefers-reduced-motion: reduce)'), narrow = matchMedia('(max-width:899px) and (min-height:561px),(max-aspect-ratio:9/10)');
/** What the projects are, in a few words. */
const ABOUT: Record<Id, [string, string]> = { g: ['Grid fault isolator ASIC', 'GF180MCU chip, signed off, not fabricated'], c: ['CoreAccel-V', 'RISC-V processor on a Basys 3 board'] };
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name = '', text = '') => { const e = document.createElement(tag); if (name) e.className = name; if (text) e.textContent = text; return e; };

const map = make('div', 'map'), sets = make('div', 'sets'), used = make('div', 'used'), svg = document.createElementNS(NS, 'svg'), port = document.createElementNS(NS, 'svg'), brink = make('i', 'brink'); for (const e of [svg, port, brink]) e.setAttribute('aria-hidden', 'true');
interface Skill { id: string; b: HTMLButtonElement; proof: Partial<Record<Id, HTMLElement>> }
const skills: Skill[] = [];
for (const g of list.querySelectorAll('.proofs')) {
  const set = make('div', 'set'), row = make('div'); set.append(make('h3', '', g.querySelector('h3')!.textContent!), row); sets.append(set);
  for (const li of g.querySelectorAll<HTMLElement>('li')) { const b = make('button', '', li.querySelector('b')!.textContent!), proof: Skill['proof'] = {}; b.type = 'button'; b.tabIndex = -1; for (const s of li.querySelectorAll<HTMLElement>('span')) proof[s.dataset.p as Id] = s; row.append(b); skills.push({ id: li.dataset.s!, b, proof }); }
}
const projects = Object.fromEntries(IDS.map((id) => { const a = make('article'), h = make('h3'), b = make('button', '', ABOUT[id][0]), line = make('p', 'why'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); line.setAttribute('aria-live', 'polite'); h.append(b); a.append(h, make('p', 'about', ABOUT[id][1]), line); used.append(a); return [id, { a, b, line }]; })) as unknown as Record<Id, { a: HTMLElement; b: HTMLButtonElement; line: HTMLElement }>;
used.append(port); map.append(brink, sets, used, svg); list.before(map); list.open = false; skills[0].b.tabIndex = 0;

/** The skill or the project that is chosen. */
let one: Skill | null = null, all: Id | null = null, seen = false;
const words = (s: Skill, id: Id) => { const p = s.proof[id]; return p ? [document.createTextNode(`${p.querySelector('q')!.textContent}. `), p.querySelector('a')!.cloneNode(true)] : []; };
function show(animate: boolean) {
  for (const s of skills) { const on = s === one || (all !== null && !!s.proof[all]); s.b.classList.toggle('is', on); for (const id of IDS) s.b.classList.toggle(id, on && !!s.proof[id] && (all === null || all === id)); s.b.setAttribute('aria-pressed', String(s === one)); }
  for (const id of IDS) { const { a, b, line } = projects[id], on = one ? !!one.proof[id] : all === id; a.classList.toggle('on', on); b.setAttribute('aria-pressed', String(all === id)); line.replaceChildren(...one ? words(one, id) : all === id ? [document.createTextNode(`${skills.filter((s) => s.proof[id]).length} skills. Choose one to see its proof.`)] : []); line.classList.remove('new'); if (animate) { void line.offsetWidth; line.classList.add('new'); } }
  map.classList.toggle('chosen', !!one || !!all); draw(animate);
}
const pick = (s: Skill, animate = true) => { if (s === one) return; one = s; all = null; for (const q of skills) q.b.tabIndex = q === s ? 0 : -1; show(animate && !calm.matches); };

// ---- the traces
const R = 6, path = (l: P[]) => l.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
/** From under a skill along the space below its row to the side, along the side, and into the project. */
function route(s: Skill, id: Id, both: boolean): P[] {
  const M = map.getBoundingClientRect(), b = s.b.getBoundingClientRect(), a = projects[id].a.getBoundingClientRect(), h = projects[id].b.getBoundingClientRect(), k = id === 'g' ? 0 : 1, off = both ? (k ? 2.5 : -2.5) : 0, y = b.bottom - M.top + 7 + off, x = (b.left + b.right) / 2 - M.left, port = (h.top + h.bottom) / 2 - M.top;
  // which of the two turns first, so that they do not cross: seen from below the projects the upper one, seen from above them the lower one
  const mid = (sets.getBoundingClientRect().right + a.left) / 2 - M.left, above = (projects.g.b.getBoundingClientRect().top + 14 - M.top) > y, first = above ? id === 'c' : id === 'g', x1 = both ? x + (k ? -6 : 6) : x, gx = both ? mid + (first ? -5 : 5) : mid, d = port - y, r = Math.min(R, Math.abs(d) / 2), v = Math.sign(d);
  return [[x1, b.bottom - M.top], [x1, y - 3], [x1 + 3, y], [gx - r, y], [gx, y + v * r], [gx, port - v * r], [gx + r, port], [a.left - M.left, port]];
}
const put = (to: SVGSVGElement, name: 'path' | 'circle', id: Id, at: Record<string, string>) => { const e = document.createElementNS(NS, name); e.setAttribute('class', id); for (const k in at) e.setAttribute(k, at[k]); to.append(e); return e; };
/** Lets a path appear, from its start or from its end. It may be a piece of a longer way: `before` lies in front of it, `whole` is the length of all. */
function run(p: SVGPathElement, back: boolean, before = 0, whole = p.getTotalLength()) {
  p.style.strokeDasharray = `${whole} ${whole}`; p.animate({ strokeDashoffset: [back ? before - whole : before + whole, before] }, { duration: 340, easing: 'cubic-bezier(.35,.1,.25,1)' }).onfinish = () => { p.style.strokeDasharray = ''; };
}
function draw(animate: boolean) {
  svg.replaceChildren(); port.replaceChildren(); if (narrow.matches) { halves(animate); return; } watch.disconnect();
  const lines: [P[], Id][] = one ? IDS.filter((id) => one!.proof[id]).map((id) => [route(one!, id, !!one!.proof.g && !!one!.proof.c), id]) : all ? skills.filter((s) => s.proof[all!]).map((s) => [route(s, all!, false), all!]) : [];
  for (const [l, id] of lines) { const p = put(svg, 'path', id, { d: path(l) }) as SVGPathElement; put(svg, 'circle', id, { cx: String(l[0][0]), cy: l[0][1].toFixed(1), r: '2.6' }); if (animate) run(p, all !== null); }
}

// ---- on a phone the projects stay under the menu while the skills pass below them. Nothing is drawn while the page scrolls: every line is two pieces that lie still, each in its own part of the page.
// One in the skills, from the skill to the margin and up behind the panel. One in the panel, from its lower edge up the same margin and into the project. The panel hides the first one, so they always meet at its edge.
/** As wide as before, but whole pixels of the screen, and its edges on them: the same in both pieces. */
const lane = (x: number, w: number) => { const d = devicePixelRatio, n = Math.round(w * d); return (Math.round(x * d - n / 2) + n / 2) / d; };
function halves(animate: boolean) {
  const M = svg.getBoundingClientRect(), U = port.getBoundingClientRect(), H = used.getBoundingClientRect(), w = Math.round(1.6 * devicePixelRatio) / devicePixelRatio, from = one ? [one] : all ? skills.filter((s) => s.proof[all!]) : [], both = !!one?.proof.g && !!one.proof.c; map.style.setProperty('--w', `${w}px`);
  for (const id of one ? IDS.filter((q) => one!.proof[q]) : all ? [all] : []) {
    const k = id === 'g' ? 0 : 1, way = k ? 1 : -1, wall = projects[id].a.getBoundingClientRect()[k ? 'right' : 'left'], x = lane(wall + way * 9, w), h = projects[id].b.getBoundingClientRect(), up = (h.top + h.bottom) / 2 - U.top, foot = H.bottom - U.top;
    const b2: P[] = [[x - U.left, foot], [x - U.left, up + R], [x - U.left - way * R, up], [wall - U.left, up]], p2 = put(port, 'path', id, { d: path(b2) }) as SVGPathElement, n2 = p2.getTotalLength(); let first = 0;
    for (const s of from) {
      const b = s.b.getBoundingClientRect(), y0 = b.bottom - M.top, y = y0 + 7 + (both ? k ? 2.5 : -2.5 : 0), mid = (b.left + b.right) / 2 - M.left, x1 = both ? mid + way * 5 : mid, e = x - M.left;
      const p1 = put(svg, 'path', id, { d: path([[x1, y0], [x1, y - 3], [x1 + way * 3, y], [e - way * R, y], [e, y - R], [e, H.height - 3]]) }) as SVGPathElement, n1 = p1.getTotalLength(); first ||= n1; put(svg, 'circle', id, { cx: x1.toFixed(1), cy: y0.toFixed(1), r: '2.6' });
      if (animate) run(p1, all !== null, 0, n1 + n2);
    }
    if (animate) run(p2, all !== null, first, first + n2);
  }
  // the piece in the panel goes when the last skill it belongs to is behind the panel, and comes back with it
  watch.disconnect(); if (!from.length) { port.classList.remove('gone'); return; }
  watch = passed(Math.round(parseFloat(getComputedStyle(used).top) + H.height - 10), (yes) => port.classList.toggle('gone', yes)); watch.observe(from[from.length - 1].b);
}
/** Tells when something goes up past a line so far below the top of the window, and when it comes back. All that is further down counts as not yet there, so a jump over the whole window is noticed as well. */
function passed(line: number, tell: (yes: boolean) => void) { return new IntersectionObserver((es) => tell(!es[es.length - 1].isIntersecting), { rootMargin: `${-line}px 0px 1000000px 0px` }); }
let watch = passed(0, () => {});
// the shadow of the panel: only while skills pass under it
passed(44, (yes) => map.classList.toggle('stuck', yes)).observe(brink);
/** Room for the longest line, so that nothing jumps from one skill to the next. */
function room() { for (const id of IDS) { const { line } = projects[id], keep = [...line.childNodes]; line.style.setProperty('--room', '0px'); let most = 0; for (const s of skills) if (s.proof[id]) { line.replaceChildren(...words(s, id)); most = Math.max(most, line.offsetHeight); } line.replaceChildren(...keep); line.style.setProperty('--room', `${most}px`); } }

// ---- choosing: the mouse has to rest a moment, so that it can cross other skills on its way to the link
let rest = 0, from: P = [0, 0]; const wait = (s: Skill, e: PointerEvent) => { clearTimeout(rest); from = [e.clientX, e.clientY]; rest = window.setTimeout(() => pick(s), 85); };
for (const s of skills) { s.b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') wait(s, e); }); s.b.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && s !== one && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 7) wait(s, e); }); s.b.addEventListener('pointerleave', () => clearTimeout(rest)); s.b.addEventListener('focus', () => { if (s.b.matches(':focus-visible')) pick(s); }); s.b.onclick = () => { clearTimeout(rest); pick(s); }; }
for (const id of IDS) projects[id].b.onclick = () => { all = all === id ? null : id; one = null; show(!calm.matches); };
// one stop for the Tab key, the arrows go from skill to skill; the next stops are the projects and the links of the proof
sets.addEventListener('keydown', (e) => { const i = skills.findIndex((s) => s.b === document.activeElement), to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: skills.length - 1 }[e.key]; if (i < 0 || to === undefined) return; e.preventDefault(); skills[(to + skills.length) % skills.length].b.focus(); });

// on a phone a new height is no reason: the bar with the address comes and goes while the page scrolls
let width = -1, dots = 0; const again = () => { width = map.offsetWidth; dots = devicePixelRatio; room(); draw(false); }; new ResizeObserver(() => { if (!narrow.matches || map.offsetWidth !== width || devicePixelRatio !== dots) again(); }).observe(map); document.fonts?.ready.then(again); narrow.addEventListener('change', again);
// the first time it comes into view one skill shows how it works
new IntersectionObserver((es) => { const was = seen; seen = es[es.length - 1].isIntersecting; if (seen && !was && !one && !all) pick(skills.find((s) => s.id === 'sta')!); }, { threshold: .35 }).observe(map);
