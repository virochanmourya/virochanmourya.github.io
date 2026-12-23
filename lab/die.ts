// Test page: the die viewer alone, camera from the address bar. ?x ?y ?s ?tilt ?turn ?gap ?off=m5,m4 ?lens=x,y
import { camera } from '../src/camera';
import { DieViewer } from '../src/die/viewer';
import { World } from '../src/world';
const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? +q.get(k)! : d, canvas = document.querySelector('canvas')!;
const w = new World(canvas, '/', innerWidth < 700), v: DieViewer = w.die;
w.resize(innerWidth, innerHeight); addEventListener('resize', () => w.resize(innerWidth, innerHeight));
const c = camera({ x: num('x', 1000.5), y: num('y', 1000.5), scale: num('s', Math.min(innerWidth, innerHeight * .92) / 2050), tilt: num('tilt', 0), turn: num('turn', 0), gap: num('gap', 0), vh: innerHeight });
w.goal = () => c; w.jump(); for (const l of (q.get('off') ?? '').split(',')) if (l) w.setLayer(l as never, false);
if (q.has('lens')) { const [x, y] = q.get('lens')!.split(',').map(Number); Object.assign(w.lens, { x, y, on: 1 }); }
const idle = () => { (window as any).settled = v.ready && !w.running; requestAnimationFrame(idle); }; idle(); Object.assign(window, { v, w, c });
