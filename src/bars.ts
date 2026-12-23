// The slew chart plays once, when it comes into view: the first bar grows to 374, then each fix takes over from the bar above and shrinks to what it left.
export function bars() {
  const table = document.querySelector<HTMLElement>('.bars'); if (!table || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rows = [...table.querySelectorAll<HTMLElement>('td')].map((td) => { const bar = td.querySelector('i')!, text = td.lastChild as Text; return { td, bar, text, whole: text.data, n: +bar.style.getPropertyValue('--v') }; });
  const at = rows.map((_, i) => (i ? rows[i - 1].n : 0)), TIME = [900, 1300, 500], REST = 280;
  const put = (i: number, v: number) => { rows[i].bar.style.setProperty('--v', v.toFixed(2)); rows[i].text.data = rows[i].whole.replace(/^\d+/, String(Math.round(v))); }, hide = (i: number, on: boolean) => { rows[i].td.style.opacity = on ? '0' : ''; };
  // screen readers get the final numbers at once
  rows.forEach((r) => r.td.setAttribute('aria-label', r.whole));
  const watch = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting)) return; watch.disconnect(); let i = 0, t0 = 0;
    const step = (now: number) => {
      t0 ||= now; const k = Math.min(1, Math.max(0, (now - t0) / TIME[i])), e = k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2; hide(i, false); put(i, at[i] + (rows[i].n - at[i]) * e);
      if (k === 1) { put(i, rows[i].n); if (++i === rows.length) return; t0 = now + REST; }
      requestAnimationFrame(step);
    }; requestAnimationFrame(step);
  }, { threshold: .6 });
  // already in view or passed when the page opens: leave it as it is
  if (table.getBoundingClientRect().top > innerHeight) { rows.forEach((_, i) => hide(i, true)); watch.observe(table); }
}
