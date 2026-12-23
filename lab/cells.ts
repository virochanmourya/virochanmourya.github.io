// Test page: the cell stack alone. ?open=0..1 ?turn ?tilt ?only=0..6
import { cells } from '../src/poses';
import { World } from '../src/world';
const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? +q.get(k)! : d, canvas = document.querySelector('canvas')!;
const w = new World(canvas, '/', innerWidth < 700), fit = () => { w.resize(innerWidth, innerHeight); }; fit(); addEventListener('resize', fit);
await w.loadRest('/'); const s = w.stack!; Object.assign(w.cell, { alpha: 1, rise: 1, slab: 1, open: num('open', .8), only: num('only', -1), dieDim: 0 }); s.rise = s.alpha = s.slab = 1; s.spread(w.cell.open);
let turn = num('turn', .8); w.goal = () => cells({ w: innerWidth, h: innerHeight }, s.centre, 1, w.openNow, turn, num('tilt', 1.12)); w.jump();
canvas.onpointermove = (e) => { if (e.buttons) { turn += e.movementX * .008; w.follow(); } };
const idle = () => { (window as any).settled = w.die.ready && !w.running; requestAnimationFrame(idle); }; idle(); Object.assign(window, { w, s });
