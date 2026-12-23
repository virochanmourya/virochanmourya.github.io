// Turning a phone makes the page thousands of pixels longer or shorter. This keeps what was being looked at where it was.
const root = document.documentElement, $ = (s: string) => document.querySelector<HTMLElement>(s)!;
type Spot = { scene: number; f: number } | { block: HTMLElement; f: number } | { end: true };
const top = (e: Element) => e.getBoundingClientRect().top + scrollY, LINE = .35;

/** Where the 3D scenes begin and end, in page pixels. */
const scenes = () => { const c = $('#cells'), t = top(c); return [0, top($('#die')), top($('.dive')), t, t + c.offsetHeight - innerHeight, top($('main'))]; };
function read(): Spot {
  const y = scrollY, s = root.classList.contains('flat') ? [] : scenes();
  for (let i = 0; i + 1 < s.length; i++) if (y < s[i + 1]) return { scene: i, f: (y - s[i]) / Math.max(1, s[i + 1] - s[i]) };
  if (y + innerHeight > root.scrollHeight - 4) return { end: true };   // at the end of the page: stay there
  const at = innerHeight * LINE; let best: HTMLElement | null = null, far = Infinity, tall = Infinity, r: DOMRect;
  for (const e of document.querySelectorAll<HTMLElement>(`${s.length ? 'main' : 'body'} :is(h1,h2,h3,p,figure,table,nav,.player,ol)`)) { r = e.getBoundingClientRect(); if (!r.height) continue; const d = Math.max(r.top - at, at - r.bottom, 0); if (d < far || d === far && r.height < tall) { best = e; far = d; tall = r.height; } }
  r = (best ?? document.body).getBoundingClientRect(); return { block: best ?? document.body, f: (at - r.top) / Math.max(1, r.height) };
}
function go(p: Spot) {
  let y: number; if ('scene' in p) { const s = scenes(); y = s[p.scene] + p.f * (s[p.scene + 1] - s[p.scene]); } else if ('end' in p) y = root.scrollHeight - innerHeight; else { const r = p.block.getBoundingClientRect(); y = r.top + scrollY + Math.max(-1, Math.min(2, p.f)) * r.height - innerHeight * LINE; }
  scrollTo({ top: Math.round(y), behavior: 'instant' });
}

let width = innerWidth, spot: Spot | null = null, held = 0;
export const kept = { /** The page stands where it should again, at its new width. */ then: () => {} };
/** Runs a change of the page's height without losing the place. */
export function keeping(change: () => void) { const p = read(); change(); go(p); }
// reading the place costs a layout, so only once the page has come to rest
let rest = 0; const note = () => { clearTimeout(rest); rest = window.setTimeout(() => { if (innerWidth === width && performance.now() > held) spot = read(); }, 120); };
addEventListener('scroll', note, { passive: true }); addEventListener('load', note);
addEventListener('resize', () => {
  if (innerWidth === width) return;                             // only the address bar came or went: the page has not changed
  width = innerWidth; if (!spot) return; const p = spot, again = () => { if (innerWidth === width) { go(p); kept.then(); } };
  // some phones report the new width before the new height: once more when it has settled, unless a finger is already scrolling
  held = performance.now() + 500; again(); let hands = false; addEventListener('touchstart', () => { hands = true; }, { once: true, passive: true }); setTimeout(() => { if (!hands) again(); }, 320);
});
