// Text links: a soft light that runs through the letters and their underline and follows the pointer. No box, and nothing moves.
// The light is a gradient cut to the shape of the text (style.css, .gloss). Here is only where it stands and how strong it is.
const calm = matchMedia('(prefers-reduced-motion:reduce)');
interface Light { x: number; want: number; on: number; to: number; width: number }
const lights = new Map<HTMLElement, Light>(); let run = 0, last = 0;

function step(now: number) {
  const dt = Math.min(.05, (now - last) / 1000); last = now; run = 0; let busy = false;
  for (const [e, l] of lights) {
    l.x += (l.want - l.x) * (1 - Math.exp(-dt * 11)); l.on += (l.to - l.on) * (1 - Math.exp(-dt * (l.to ? 9 : 5)));
    if (!l.to && l.on < .01) { lights.delete(e); e.classList.remove('lit'); e.style.removeProperty('--gx'); e.style.removeProperty('--on'); continue; }
    if (Math.abs(l.want - l.x) > .3 || Math.abs(l.to - l.on) > .004) busy = true;
    e.style.setProperty('--gx', `${l.x.toFixed(1)}px`); e.style.setProperty('--on', l.on.toFixed(3));
  }
  if (busy) go();
}
const go = () => { if (!run) { if (!lights.size) return; if (performance.now() - last > 60) last = performance.now(); run = requestAnimationFrame(step); } };

/** The light comes in from the side the pointer came from, or runs along the whole text when it is reached by keyboard. */
function light(e: HTMLElement, at: number | null) {
  const width = e.offsetWidth, l = lights.get(e) ?? { x: 0, want: 0, on: 0, to: 1, width }; if (!lights.has(e)) { l.x = at === null || at < width / 2 ? -50 : width + 50; lights.set(e, l); e.classList.add('lit'); }
  l.width = width; l.to = 1; l.want = at ?? width * .62; if (calm.matches) { l.x = l.want; l.on = 1; } go();
}
const out = (e: HTMLElement) => { const l = lights.get(e); if (!l) return; l.to = 0; l.want = l.want < l.width / 2 ? -50 : l.width + 50; if (calm.matches) l.on = 0; go(); };

/** `text`: what lights up. `area`: what the pointer has to be on, if that is more than the text. */
export function gloss(text: HTMLElement, area: HTMLElement = text, colour = '') {
  text.classList.add('gloss'); if (colour) text.style.setProperty('--tint', colour);
  const at = (e: PointerEvent) => { if (e.pointerType !== 'touch') light(text, e.clientX - text.getBoundingClientRect().left); };
  area.addEventListener('pointerenter', at); area.addEventListener('pointermove', at, { passive: true });
  area.addEventListener('pointerleave', () => { if (!area.matches(':focus-visible')) out(text); });
  area.addEventListener('focus', () => { if (area.matches(':focus-visible')) light(text, null); }); area.addEventListener('blur', () => out(text));
}
for (const a of document.querySelectorAll<HTMLElement>('.links a,.numbers a,.photo figcaption a')) gloss(a);
