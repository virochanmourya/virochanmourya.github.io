// Links inside the page. They scroll in 1.2 seconds at most, or at once with reduced motion. The wheel, a touch or a key stops them.
const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion:reduce)'), main = document.querySelector('main')!;
let run = 0;
const stop = () => { cancelAnimationFrame(run); run = 0; };
for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(e, stop, { passive: true });

/** The cell scene starts empty, so its link goes on to where the model stands. */
const goal = (e: HTMLElement) => {
  const inside = e.id === 'cells' && root.classList.contains('is-live') && !calm.matches ? (e.offsetHeight - innerHeight) * .22 : 0;
  return Math.min(e.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(e).scrollMarginTop) || 0) + inside, root.scrollHeight - innerHeight);
};

addEventListener('click', (ev: MouseEvent) => {
  const a = (ev.target as Element).closest?.<HTMLAnchorElement>('a[href^="#"]'), to = a && document.getElementById(a.hash.slice(1));
  if (!to || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
  ev.preventDefault(); stop();
  if (location.hash !== a.hash) history.pushState(null, '', a.hash);
  const from = scrollY, way = goal(to) - from, ms = calm.matches ? 0 : Math.min(1200, 450 + Math.abs(way) * .15), t0 = performance.now();
  const step = () => {
    const t = ms ? Math.min(1, (performance.now() - t0) / ms) : 1, k = t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    scrollTo({ top: from + way * k, behavior: 'instant' }); run = t < 1 ? requestAnimationFrame(step) : 0;
  };
  step(); to.tabIndex = -1; to.focus({ preventScroll: true });
});

const place = () => { root.classList.toggle('at-work', main.getBoundingClientRect().top < 60); };
addEventListener('scroll', place, { passive: true }); place();
export {};
