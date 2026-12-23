// The slew chart plays once, when it comes into view: row after row counts up to its own number, and stops there.
export function bars() {
  const table = document.querySelector<HTMLElement>('.bars'); if (!table || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rows = [...table.querySelectorAll<HTMLElement>('td')].map((td) => {
    const bar = td.querySelector('i')!, text = td.lastChild as Text, whole = text.data, n = +bar.style.getPropertyValue('--v'), more = document.createElement('span');
    // what is said about a number stands there only once the number does. It keeps its room, so nothing moves when it appears
    text.data = String(n); more.textContent = whole.replace(/^\d+/, ''); td.append(more); td.setAttribute('aria-label', whole); return { td, bar, text, more, n };
  });
  const TIME = [1100, 550, 550], REST = 200, put = (i: number, v: number) => { const { bar, text, more, n } = rows[i], q = Math.min(n, Math.floor(v + 1e-6)); bar.style.setProperty('--v', Math.min(n, v).toFixed(2)); text.data = String(q); more.style.visibility = q === n ? '' : 'hidden'; }, hide = (i: number, on: boolean) => { rows[i].td.style.opacity = on ? '0' : ''; };
  const watch = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting)) return; watch.disconnect(); let i = 0, t0 = 0;
    const step = (now: number) => {
      t0 ||= now; const k = Math.min(1, Math.max(0, (now - t0) / TIME[i])); hide(i, false); put(i, rows[i].n * (k < 1 ? 1 - (1 - k) ** 3 : 1));
      if (k === 1) { if (++i === rows.length) return; t0 = now + REST; }
      requestAnimationFrame(step);
    }; requestAnimationFrame(step);
  }, { threshold: .6 });
  // already in view or passed when the page opens: leave it as it is
  if (table.getBoundingClientRect().top > innerHeight) { rows.forEach((_, i) => { hide(i, true); put(i, 0); }); watch.observe(table); }
}
