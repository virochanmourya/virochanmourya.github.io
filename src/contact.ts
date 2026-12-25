// The chip beside the contact details. It leans a little towards the mouse, and a soft light goes with it that only the bright metal catches: a mask made from the
// picture itself. Nothing runs while the mouse rests or is elsewhere. Where there is no mouse the light passes over it once; a mouse that comes after all (a laptop with a touch screen) takes over. With reduced motion it is just the picture.
import { clamp } from './camera';
import { leaning } from './traces';
import { onBoard } from './traces-board';

const end = document.querySelector<HTMLElement>('#contact')!, show = end.querySelector<HTMLElement>('.show')!, card = show.querySelector<HTMLElement>('.lean')!, calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Degrees at the very edge (less on the board, which lies still below it), seconds of the one pass, and how quickly it follows. */
const most = () => onBoard() ? 3 : 5, PASS = 2.8, RATE = 5;
const now = { x: 0, y: 0, lx: .5, ly: .4, on: 0 }, goal = { ...now }; let leant = [0, 0], run = 0, last = 0, pass = -1, passed = false;

function frame(t: number) {
  run = 0; const dt = Math.min(.05, (t - last) / 1000), q = 1 - Math.exp(-dt * RATE); last = t; let busy = false;
  if (pass >= 0) { pass += dt / PASS; const p = clamp(pass), e = p * p * (3 - 2 * p); Object.assign(goal, { lx: -.1 + 1.2 * e, ly: .25 + .5 * e, on: Math.sin(Math.PI * p) }); now.lx = goal.lx; now.ly = goal.ly; now.on = goal.on; busy = pass < 1; if (!busy) { pass = -1; goal.on = now.on = 0; } }
  for (const k of ['x', 'y', 'lx', 'ly', 'on'] as const) { const d = goal[k] - now[k]; if (Math.abs(d) > .0015) { now[k] += d * q; busy = true; } else now[k] = goal[k]; }
  if (now.x !== leant[0] || now.y !== leant[1]) { leant = [now.x, now.y]; leaning(-now.y * most(), now.x * most()); }
  card.style.transform = now.x || now.y ? `perspective(1500px) rotateX(${(-now.y * most()).toFixed(3)}deg) rotateY(${(now.x * most()).toFixed(3)}deg)` : ''; card.style.setProperty('--lx', `${(now.lx * 100).toFixed(2)}%`); card.style.setProperty('--ly', `${(now.ly * 100).toFixed(2)}%`); card.style.setProperty('--lit', now.on.toFixed(3));
  if (busy) run = requestAnimationFrame(frame);
}
const wake = () => { if (!run) { last = performance.now(); run = requestAnimationFrame(frame); } };
const rest = () => { goal.x = goal.y = goal.on = 0; wake(); };

end.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || calm.matches) return; passed = true; pass = -1; const r = show.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  Object.assign(goal, { x: clamp(x * 2 - 1, -1, 1), y: clamp(y * 2 - 1, -1, 1), lx: x, ly: y, on: 1 }); if (now.on < .02) { now.lx = x; now.ly = y; } wake();
});
end.addEventListener('pointerleave', rest); calm.addEventListener('change', () => { if (calm.matches) { pass = -1; rest(); } });
// the mask is only asked for when the page comes near
const near = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { near.disconnect(); show.classList.add('near'); } }, { rootMargin: '60% 0px' }); near.observe(show);
if (matchMedia('(hover: none)').matches) { const seen = new IntersectionObserver((es) => { if (passed || calm.matches || !es.some((e) => e.isIntersecting)) return; passed = true; seen.disconnect(); setTimeout(() => { if (goal.on) return; pass = 0; wake(); }, 350); }, { threshold: .75 }); seen.observe(show); }
