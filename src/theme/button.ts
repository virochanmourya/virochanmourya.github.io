// The sun and moon button. The page is light until dark is chosen here, whatever the device is set to, and the choice is remembered.
// The first theme is set by the script in the head of index.html.
import { theme } from '.';
const calm = matchMedia('(prefers-reduced-motion: reduce)'), button = document.querySelector<HTMLButtonElement>('.theme')!;
const label = () => button.setAttribute('aria-label', `Switch to the ${theme.light ? 'dark' : 'light'} theme`);

/** The browser keeps a picture of the page as it was and fades it out over the new one, which is live all the time: nothing stops, reloads or moves. */
function show(light: boolean) {
  if (light === theme.light) return; const change = () => { theme.set(light); label(); };
  if (calm.matches || document.hidden || !document.startViewTransition) change(); else { const t = document.startViewTransition(change); for (const p of [t.ready, t.finished]) p.catch(() => {}); }
}
button.addEventListener('click', () => { const next = theme.light ? 'dark' : 'light'; try { localStorage.setItem('theme', next); } catch { /* blocked: it holds until the page is closed */ } show(next === 'light'); });
label(); pictures();
// another tab of this page has chosen
addEventListener('storage', (e: StorageEvent) => { if (e.key === 'theme' || e.key === null) show(e.newValue !== 'dark'); });
