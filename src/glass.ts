// The highlight behind the section links, the program tabs and the parts of the board: one piece of glass that slides to what is under the pointer,
// and a fainter one that marks what is chosen. The words themselves never move. Other buttons get a simpler shine, in style.css.
export interface Glide { /** Marks the chosen one, or none. */ mark: (e: HTMLElement | null, seconds?: number) => void; /** A still fainter mark, for the one that is running. */ trail: (e: HTMLElement | null, seconds?: number) => void }
/** Firefox: movements beside a model go through numbers of the page, not through its compositor. See --o in style.css. */
export const PAGED = CSS.supports('-moz-appearance', 'none') && 'registerProperty' in CSS;
const SLIDES = PAGED ? ['--gx', '--gy'] : ['transform'];
export function glide(row: HTMLElement, links: HTMLElement[]): Glide {
  row.classList.add('glide'); const make = (c: string) => { const e = document.createElement('i'); e.className = `glass ${c}`; e.setAttribute('aria-hidden', 'true'); row.append(e); return e; };
  const faint = make('trail'), here = make('here'), pill = make('hand'); let gone = 0, hot: HTMLElement | null = null, spot: HTMLElement | null = null, run: HTMLElement | null = null;
  /** Half the space between two neighbours at most, so they are never covered. */
  const reach = () => { let g = 26; for (let i = 1; i < links.length; i++) { const a = links[i - 1].getBoundingClientRect(), b = links[i].getBoundingClientRect(); if (b.width && b.left > a.right - 1) g = Math.min(g, b.left - a.right); } return Math.max(4, g / 2); };
  function put(e: HTMLElement, a: HTMLElement, seconds: number) {
    const b = row.getBoundingClientRect(), r = a.getBoundingClientRect(), t = (a.firstElementChild ?? a).getBoundingClientRect(), pad = reach(), h = Math.min(34, r.height), w = a.firstElementChild ? t : r, k = 'cubic-bezier(.3,.7,.2,1)';
    e.style.transition = e.classList.contains('on') ? `${SLIDES.map((q) => `${q} ${seconds}s ${k},`).join('')}width ${seconds}s ${k},opacity .16s` : 'opacity .16s';
    e.style.width = `${(w.width + pad * 2).toFixed(1)}px`; e.style.height = `${h}px`; const at = [w.left - b.left - pad, r.top - b.top + (r.height - h) / 2].map((q) => `${q.toFixed(1)}px`); if (SLIDES.length > 1) { e.style.setProperty('--gx', at[0]); e.style.setProperty('--gy', at[1]); e.style.transform = 'translate(var(--gx),var(--gy))'; } else e.style.transform = `translate(${at})`; e.classList.add('on');
  }
  const same = () => row.classList.toggle('same', !!spot && spot === hot);

  // ---- under the pointer, or under the keyboard focus
  const show = (a: HTMLElement) => { clearTimeout(gone); hot = a; put(pill, a, .2); same(); row.classList.toggle('ring', a.matches(':focus-visible')); };
  const hide = (ms: number) => { clearTimeout(gone); gone = window.setTimeout(() => { const f = links.find((a) => a.matches(':focus-visible')); if (f) return show(f); hot = null; pill.classList.remove('on'); row.classList.remove('same', 'ring'); }, ms); };
  const shine = (e: PointerEvent) => { const r = (hot ?? e.currentTarget as HTMLElement).getBoundingClientRect(); pill.style.setProperty('--x', `${(e.clientX - r.left + reach()).toFixed(0)}px`); };
  for (const a of links) {
    a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { shine(e); show(a); } });
    a.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(110); });   // long enough to cross the gap to the next one
    a.addEventListener('focus', () => { if (a.matches(':focus-visible')) { pill.style.setProperty('--x', '50%'); show(a); } }); a.addEventListener('blur', () => { if (hot === a) hide(0); });   // not when the pointer has already moved it to another
  }
  row.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && hot) shine(e); }, { passive: true });

  const again = () => { if (run) put(faint, run, 0); if (spot) put(here, spot, 0); if (hot) put(pill, hot, 0); }; new ResizeObserver(again).observe(row); void document.fonts?.ready.then(again);
  const to = (e: HTMLElement, a: HTMLElement | null, seconds: number) => { if (a) put(e, a, seconds); else e.classList.remove('on'); };
  return { mark: (a, seconds = .35) => { if (a === spot) return; spot = a; to(here, a, seconds); same(); }, trail: (a, seconds = .45) => { if (a === run) return; run = a; to(faint, a, seconds); } };
}

/** Something moves: the page or a model. Firefox goes without live blur until it stops (style.css, .moving). */
let calm = 0; export const moves = () => { clearTimeout(calm); document.documentElement.classList.add('moving'); calm = window.setTimeout(() => document.documentElement.classList.remove('moving'), 260); };

// ---- the section menu
const bar = document.querySelector<HTMLElement>('.bar')!, links = [...bar.querySelectorAll('a')], menu = glide(bar, links); let was = false;
export function current(id: string, seconds = .35) {
  const a = links.find((l) => l.hash === `#${id}`) ?? null; if (a && !was) { menu.mark(links[0], 0); void bar.offsetWidth; } was = !!a;
  for (const l of links) if (l === a) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current'); menu.mark(a, seconds);
}

// ---- buttons: the shine follows the pointer
addEventListener('pointermove', (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const b = (e.target as Element).closest?.<HTMLElement>('.who nav a,.end nav a,.line,.pad'); if (!b) return; const r = b.getBoundingClientRect(); b.style.setProperty('--x', `${(e.clientX - r.left).toFixed(0)}px`); }, { passive: true });
