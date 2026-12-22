import { CellScene } from '../src/cells/scene';
const canvas = document.querySelector('canvas')!, s = await CellScene.load(canvas, '/data/cells.json');
const tags = s.labels().map((l) => { const t = document.createElement('div'); t.className = 'tag'; t.innerHTML = `${l.name}<small>${l.what}</small>`; document.body.append(t); return t; });
const still = new URLSearchParams(location.search).get('p');
let cur = still ? +still : 0, on = false, frames = 0;
const want = () => still ? +still : scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
const draw = () => {
  const w = want(); cur += (w - cur) * .14; if (Math.abs(w - cur) < 1e-4) cur = w;
  // normal resolution while moving, a sharp frame at rest
  const ratio = Math.min(2, cur === w ? Math.max(1.5, devicePixelRatio) : Math.max(1, devicePixelRatio * .8)); if (ratio !== s.renderer.getPixelRatio()) s.resize(innerWidth, innerHeight, ratio);
  s.progress(cur); s.render(); frames++;
  s.labels().forEach((l, i) => { const t = tags[i], x = Math.min(l.x, innerWidth - t.offsetWidth - 12); t.style.transform = `translate(${x}px,${l.y - 12}px)`; t.style.opacity = String(l.on); });
  if (cur !== w) requestAnimationFrame(draw); else on = false;
  (window as any).settled = cur === w && frames > 0;
};
const wake = () => { if (!on) { on = true; requestAnimationFrame(draw); } };
const fit = () => { s.resize(innerWidth, innerHeight, 1.5); wake(); };
addEventListener('scroll', wake, { passive: true }); addEventListener('resize', fit); fit(); setTimeout(wake, 60); setTimeout(wake, 200);
Object.assign(window, { s, wake });
