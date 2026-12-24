// The sun and moon button. Without a choice the page follows the device, also while it is open. A press chooses the other theme and remembers it,
// unless that is what the device has anyway: then it is back to following. The first theme is set by the script in the head of index.html.
import { theme } from '.';
const device = matchMedia('(prefers-color-scheme: light)'), calm = matchMedia('(prefers-reduced-motion: reduce)'), button = document.querySelector<HTMLButtonElement>('.theme')!;
type Choice = 'light' | 'dark' | null;
// where storage is blocked the choice holds until the page is closed
let choice: Choice = null; try { const v = localStorage.getItem('theme'); if (v === 'light' || v === 'dark') choice = v; } catch { /* blocked */ }
const remember = (c: Choice) => { choice = c; try { if (c) localStorage.setItem('theme', c); else localStorage.removeItem('theme'); } catch { /* blocked */ } };
const label = () => button.setAttribute('aria-label', `Switch to the ${theme.light ? 'dark' : 'light'} theme`);

/** The browser keeps a picture of the page as it was and fades it out over the new one, which is live all the time: nothing stops, reloads or moves. */
function show(light: boolean) {
  if (light === theme.light) return; const change = () => { theme.set(light); label(); };
  if (calm.matches || document.hidden || !document.startViewTransition) change(); else { const t = document.startViewTransition(change); for (const p of [t.ready, t.finished]) p.catch(() => {}); }
}
const follow = () => { const c = device.matches ? 'light' : 'dark'; if (choice === c) remember(null); show((choice ?? c) === 'light'); };
button.addEventListener('click', () => { const next = theme.light ? 'dark' : 'light'; remember((next === 'light') === device.matches ? null : next); show(next === 'light'); });
device.addEventListener('change', follow); follow(); label(); pictures();
// another tab of this page has chosen
addEventListener('storage', (e: StorageEvent) => { if (e.key !== 'theme' && e.key !== null) return; choice = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null; follow(); });
