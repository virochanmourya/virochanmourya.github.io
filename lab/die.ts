import { COLORS, DieViewer, type Camera } from '../src/die/viewer';
import { Stage, SWITCHES } from '../src/die/stage';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? +q.get(k)! : d;
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const canvas = $<HTMLCanvasElement>('#c');
const v = new DieViewer(canvas, '/data/die.bin', num('mask', innerWidth < 700 ? 2048 : 4096));
const fit = () => v.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
fit();
const home = (): Camera => ({ x: 1000.5, y: 1000.5, scale: Math.min(innerWidth, innerHeight * .92) / 2050, tilt: 0, turn: 0, gap: 0 });
v.camera = { x: num('x', 1000.5), y: num('y', 1000.5), scale: num('s', home().scale), tilt: num('tilt', 0), turn: num('turn', 0), gap: num('gap', 0) };
v.light = { x: num('lx', -.7), y: num('ly', .9), z: num('lz', 1.15) };
const st = new Stage(v);
for (const l of (q.get('off') ?? '').split(',')) if (SWITCHES.some((s) => s.id === l)) st.set(l as never, false);
addEventListener('resize', () => { fit(); st.wake(); });
if (q.has('bare')) document.body.classList.add('bare');
v.spot = num('spot', 0);
if (q.has('glow')) v.glow = num('glow', 1.35);

const layers = $('.layers');
for (const s of [...SWITCHES].reverse()) {
  const b = document.createElement('button'); b.style.setProperty('--c', COLORS[s.id]); b.innerHTML = `<i></i>${s.name}`; b.setAttribute('aria-pressed', 'true');
  b.onclick = () => { st.set(s.id, !st.isOn(s.id)); b.setAttribute('aria-pressed', String(st.isOn(s.id))); };
  b.setAttribute('aria-pressed', String(st.isOn(s.id))); layers.append(b);
}
const spots: [string, () => void][] = [
  ['Whole chip', () => st.fly(home())],
  ['Digital core', () => st.box([440, 440, 1561, 1561], 1.05)],
  ['Pad ring', () => st.box([395, 1600, 760, 1985], 1.1)],
  ['Fuse ID bank', () => st.box([565.5, 442, 1338.4, 504], 1.12)],
  ['5 V VPP section', () => st.box([517.8, 26, 865.2, 376], 1.15)],
  ['Down to the wires', () => st.fly({ x: 696.3, y: 994.2, scale: 26, tilt: 0, turn: 0, gap: 0 }, 3.4)],
  ['Pull apart', () => st.fly({ x: 1000, y: 1000, scale: home().scale * .92, tilt: 1.08, turn: .7, gap: 260 }, 2.4)],
];
for (const [n, f] of spots) { const b = document.createElement('button'); b.textContent = n; b.onclick = f; $('.spots').append(b); }
$('#build').onclick = () => { for (const b of layers.children) b.setAttribute('aria-pressed', 'true'); st.assemble(home()); };
st.onlayer = (id) => { const s = $('.say'); if (id) s.textContent = SWITCHES.find((x) => x.id === id)!.name; s.style.opacity = id ? '1' : '0'; };
st.bind(canvas, () => true);

const bar = $('.bar span'), rule = $('.bar i');
st.onframe = () => {
  const px = v.camera.scale; let um = 1000; for (const u of [.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) if (u * px >= 60) { um = u; break; }
  bar.textContent = um >= 1000 ? `${um / 1000} mm` : `${um} µm`; rule.style.width = `${um * px}px`;
};
const tip = $('.name'); let hover = 0;
canvas.addEventListener('pointermove', (e) => {
  clearTimeout(hover); tip.style.opacity = '0'; if (e.buttons || v.camera.scale < 6 || v.camera.gap) return;
  hover = window.setTimeout(async () => { const p = v.unproject(e.clientX, e.clientY), r = await v.pick(p.x, p.y); if (r.name) { tip.textContent = r.name; tip.style.transform = `translate(${e.clientX + 14}px,${e.clientY + 14}px)`; tip.style.opacity = '1'; } }, 120);
});
v.onerror = (m) => console.error(m);
canvas.addEventListener('webglcontextlost', () => { document.title = 'context lost'; });
st.wake();
const idle = () => { (window as any).settled = v.ready && !(st as any).running; requestAnimationFrame(idle); }; idle();
Object.assign(window, { v, st });
