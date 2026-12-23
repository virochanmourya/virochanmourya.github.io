// The section menu's highlight: one piece of glass that slides behind the links, and a fainter one that marks the section you are in.
// The links themselves never move. Buttons elsewhere get a simpler shine, in style.css, that only needs the pointer position.
const bar = document.querySelector<HTMLElement>('.bar')!, links = [...bar.querySelectorAll('a')];
const make = (c: string) => { const e = document.createElement('i'); e.className = `glass ${c}`; e.setAttribute('aria-hidden', 'true'); bar.prepend(e); return e; };
const here = make('here'), pill = make('hand');

/** Half the space between two links at most, so neighbours are never covered. */
const reach = () => { let g = 26; for (let i = 1; i < links.length; i++) { const a = links[i - 1].getBoundingClientRect(), b = links[i].getBoundingClientRect(); if (b.width) g = Math.min(g, b.left - a.right); } return Math.max(4, g / 2); };
function put(e: HTMLElement, a: HTMLElement, seconds: number) {
  const b = bar.getBoundingClientRect(), r = a.getBoundingClientRect(), pad = reach(), h = Math.min(34, r.height), fresh = !e.classList.contains('on');
  if (fresh) { e.style.transition = 'opacity .16s'; } else e.style.transition = `transform ${seconds}s cubic-bezier(.3,.7,.2,1),width ${seconds}s cubic-bezier(.3,.7,.2,1),opacity .16s`;
  e.style.width = `${(r.width + pad * 2).toFixed(1)}px`; e.style.height = `${h}px`; e.style.transform = `translate(${(r.left - b.left - pad).toFixed(1)}px,${(r.top - b.top + (r.height - h) / 2).toFixed(1)}px)`; e.classList.add('on');
}

// ---- under the pointer, or under the keyboard focus
let gone = 0, hot: HTMLElement | null = null;
const show = (a: HTMLElement) => { clearTimeout(gone); hot = a; put(pill, a, .2); bar.classList.toggle('same', a === spot); bar.classList.toggle('ring', a.matches(':focus-visible')); };
const focused = () => links.find((a) => a.matches(':focus-visible')) ?? null;
const hide = (ms: number) => { clearTimeout(gone); gone = window.setTimeout(() => { const f = focused(); if (f) return show(f); hot = null; pill.classList.remove('on'); bar.classList.remove('same', 'ring'); }, ms); };
for (const a of links) {
  a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { shine(e); show(a); } });
  a.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(110); });   // long enough to cross the gap to the next link
  a.addEventListener('focus', () => { if (a.matches(':focus-visible')) { pill.style.setProperty('--x', '50%'); show(a); } }); a.addEventListener('blur', () => hide(0));
}
const shine = (e: PointerEvent) => { const r = (hot ?? e.currentTarget as HTMLElement).getBoundingClientRect(); pill.style.setProperty('--x', `${(e.clientX - r.left + reach()).toFixed(0)}px`); };
bar.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && hot) shine(e); }, { passive: true });

// ---- the section you are in
let spot: HTMLElement | null = null;
export function current(id: string, seconds = .35) {
  const a = links.find((l) => l.hash === `#${id}`) ?? null; if (a === spot) return;
  if (a && !spot) put(here, links[0], 0);
  spot = a; for (const l of links) if (l === a) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
  if (a) { void here.offsetWidth; put(here, a, seconds); } else here.classList.remove('on'); bar.classList.toggle('same', !!a && a === hot);
}
const again = () => { if (spot) put(here, spot, 0); if (hot) put(pill, hot, 0); }; new ResizeObserver(again).observe(bar); void document.fonts?.ready.then(again);

// ---- buttons: the shine follows the pointer
addEventListener('pointermove', (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const b = (e.target as Element).closest?.<HTMLElement>('.who nav a,.end nav a,.line,.pad'); if (!b) return; const r = b.getBoundingClientRect(); b.style.setProperty('--x', `${(e.clientX - r.left).toFixed(0)}px`); }, { passive: true });
