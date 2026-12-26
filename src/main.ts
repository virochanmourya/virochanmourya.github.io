import { blend, clamp, mean, mix, ramp, smooth, type Camera } from './camera';
import { CellStack, GROUPS } from './cells/stack';
import { type Box } from './die/viewer';
import type { LayerName } from './die/format';
import { cellText, padAt, padText, place, placeAt, PLACES, type Place } from './places';
import { cells, cellsBall, narrow, opening, region, sheet, STILLS, upright, whole, wholeBall, type Look } from './poses';
import { turned } from './orbit';
import { guard, rotor, wants } from './touch';
import { board } from './board';
import { bars } from './bars';
import { pipeline } from './pipeline';
import { moves } from './glass';
import { gloss } from './gloss';
import { flight, spy } from './nav';
import { keeping, kept as turnedPage } from './keep';
import { phone, theme } from './theme';
import './theme/button';
import './skills';
import './contact';
import { seenNow } from './traces';
import { LIGHT, reduced, SWITCHES, World } from './world';
import { HAZE } from './theme/scene';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const root = document.documentElement, canvas = $<HTMLCanvasElement>('#view'), stage = $('.stage'), base = import.meta.env.BASE_URL;
const about = $('#die .words');
const flat = () => { if (!root.classList.contains('flat')) keeping(() => { root.classList.add('flat'); root.classList.remove('is-live', 'away'); pictures(); }); };

function start() {
  let world: World;
  // a software renderer would crawl: photographs are the better page there
  try { const probe = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); if (!probe) return flat(); probe.getExtension('WEBGL_lose_context')?.loseContext(); world = new World(canvas, base, Math.min(screen.width, screen.height, innerWidth) < 700); } catch { return flat(); }
  // Phones take the graphics memory away from a page in the background. The page waits as it is, and builds the picture again when it gets it back.
  let gone = 0, losses = 0;
  canvas.addEventListener('webglcontextlost', (e) => {
    clearTimeout(gone); if (++losses > 4 || !root.classList.contains('is-live')) { world.sleep(true); flat(); return; }
    e.preventDefault(); root.classList.add('away'); pictures(); if (mode !== 'scroll') leave(true); clockOff(); world.stopAssembly(); lost = true; world.sleep(true);
    const wait = () => { gone = window.setTimeout(() => { if (document.hidden) wait(); else flat(); }, 6000); }; wait();
  });
  canvas.addEventListener('webglcontextrestored', () => { clearTimeout(gone); lost = false; try { world.revive(); } catch (e) { console.warn(e); flat(); return; } chrome(); world.sleep(false); });
  world.die.onerror = () => { world.sleep(true); flat(); };

  // ------------------------------------------------------------------ state
  const size = { w: 1, h: 1 }, look: Look = { tilt: .56, turn: .42, gap: 0 }, LOOK = { ...look };
  type Mode = 'scroll' | 'flown' | 'explore';
  let moused = false, mode: Mode = 'scroll', user: Camera | null = null, here: Place | null = null, pad: ReturnType<typeof padAt> = null, flownAt = 0, scene = '';
  let marks = { die: 1, dive: 2, cells: 3, end: 4 }, y = 0;
  const stackView = { turn: .56, from: 0, hand: false };
  const still = () => reduced.matches;
  /** Whether the last thing used was the keyboard: only then does focus move along. */
  let keys = false; addEventListener('keydown', () => { keys = true; }, true); addEventListener('pointerdown', () => { keys = false; }, true);

  const measure = () => {
    const top = (e: Element) => e.getBoundingClientRect().top + scrollY, c = $('#cells');
    theme.fit(); size.w = stage.clientWidth; size.h = stage.clientHeight; world.resize(size.w, size.h);
    marks = { die: top($('#die')), dive: top($('.dive')) - innerHeight * (narrow(size) ? .3 : .45), cells: top(c), end: top(c) + c.offsetHeight - innerHeight };
    if (mode !== 'scroll') { user = aim(); flownAt = scrollY; } scrolled(); world.jump();
  };
  /** The view that was flown to or zoomed into, for the screen as it is now. */
  let aim: () => Camera = () => user!; turnedPage.then = () => { if (mode !== 'scroll') flownAt = scrollY; measure(); };

  // ------------------------------------------------------------------ the scroll camera
  /** Through the cell scene, 0 to .7. The stack is open at .56, and the rest is time to play with it. */
  const through = (at = y) => .7 * clamp((at - marks.cells) / Math.max(1, marks.end - marks.cells));
  const centre = (): [number, number] => world.stack?.centre ?? [696.3, 994.2];
  /** While a hand pulls, the camera steps back only a little, so the handle stays under the hand. It settles after letting go. */
  let held: number | null = null;
  /** Once it is open, and while it leaves the screen, the stack keeps turning and tips towards the viewer. 0 to 1, then to 2. */
  const after = (at = y) => (still() ? 0 : clamp((at - mix(marks.cells, marks.end, .74)) / Math.max(1, (marks.end - marks.cells) * .26)) + clamp((at - marks.end) / size.h));
  const cellCam = (c: number, open = world.openNow, at = y) => {
    const a = after(at);
    const rise = still() ? 1 : ramp(c, 0, .1);
    return cells(size, centre(), rise, held === null ? open : mix(held, open, .4), stackView.turn + (still() ? 0 : c * .5) + a * .5, 1 + .16 * smooth(held ?? open) - a * .16);
  };
  const gripY = (cam: Camera, top: number) => { let high = 1e9; for (const a of [-10.2, 10.2]) for (const b of [-10.2, 10.2]) high = Math.min(high, world.stack!.project(cam, size.w, size.h, a, b, top).y); return high - 46; };
  /** Between arriving at the chip and diving into it, scrolling turns it and tips it over, towards the angle of the dive. */
  const drift = (t: number): Look => ({ tilt: look.tilt + Math.max(0, .96 - look.tilt) * clamp(t), turn: look.turn + .46 * clamp(t), gap: look.gap });
  const scrollCam = (y: number, open?: number): Camera => {
    if (y >= marks.cells) return cellCam(through(y), open, y);
    if (y >= marks.dive) { const t = (y - marks.dive) / (marks.cells - marks.dive); return still() ? cellCam(0, open) : blend(whole(size, { ...drift(1), gap: look.gap * (1 - ramp(t, 0, .2)) }), cellCam(0, open), mix(t, smooth(t), .75)); }
    if (y >= marks.die || still() && y > marks.die * .5) return whole(size, still() ? look : drift((y - marks.die) / (marks.dive - marks.die)));
    return still() ? opening(size) : blend(opening(size), whole(size, look), smooth(y / marks.die));
  };
  /** What a hand has turned, on top of the planned view. */
  const orbit = turned({ world, still, frame: () => size, fade: () => go(), changed: () => { tilt.value = String(clamp(tiltNow(), 0, 1.25)); } });
  /** How far scrolling has tipped the chip by now, 0 to 1. */
  const tipped = () => mode === 'scroll' && scene === 'die' && !still() ? clamp((y - marks.die) / (marks.dive - marks.die)) : 0;
  const tiltNow = () => { const t = (drift(tipped()).tilt + orbit.at.tilt) % (2 * Math.PI); return t > Math.PI ? t - 2 * Math.PI : t < -Math.PI ? t + 2 * Math.PI : t; };
  // at its planned angle the model fills its place. Turned by hand it takes the size that fits at every angle, so it does not breathe
  const room = (open = world.openNow) => (mode !== 'scroll' || scene === 'open' ? Infinity : scene === 'cells' ? cellsBall(size, held === null ? open : mix(held, open, .4)) : wholeBall(size, look.gap));
  let soft = 0; const flying = () => (soft ? mean([-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => scrollCam(y + k / 4 * soft))) : scrollCam(y));
  world.goal = () => { const c = orbit.on(user ?? flying(), room()); return flight.zoom === 1 ? c : { ...c, scale: c.scale * flight.zoom }; };
  /** Is the model seen from the side its labels belong to? */
  const front = () => Math.cos(world.cam.tilt) > .12, upstanding = () => Math.cos(world.cam.tilt) > -.05 && Math.sin(world.cam.tilt) > .3;
  flight.view = (at) => scrollCam(at, ramp(through(at), .14, .56));
  // a link was pressed: whatever was open closes, and from here the camera keeps up with the page
  flight.fold = () => { stackView.hand = false; if (scene !== 'cells') return; isolate(-1); world.cell.open = stackView.from; gripValue(); world.follow(9); };
  flight.end = () => { world.rush = false; world.wake(); };
  flight.snap = (to) => !asleep && world.die.ready && world.copy(to);
  flight.leapt = () => { if (mode !== 'scroll') leave(true); orbit.clear(); clockOff(); world.stopAssembly(); Object.assign(look, LOOK); world.lens.on = 0; scrolled(); if (!asleep) { world.arrive(); world.paint(); } };
  flight.begin = (leap) => { world.rush = true; if (leap) return; if (mode !== 'scroll') leave(true); orbit.release(); clockOff(); world.stopAssembly(); if (asleep) world.jump(); };
  flight.moved = () => { scrolled(); world.follow(28); };
  let asleep = false, lost = false;

  let shown = '';
  const setScene = () => {
    const s = y < marks.die * .5 ? 'open' : y < marks.dive + (marks.cells - marks.dive) * (still() ? .5 : .28) ? 'die' : y < marks.cells - innerHeight * .06 ? 'dive' : 'cells';
    if (s === scene) return; const was = scene; scene = s;
    for (const k of ['open', 'die', 'dive', 'cells']) root.classList.toggle(`at-${k}`, k === s);
    canvas.setAttribute('aria-label', { open: 'My chip, live. Arrow keys move the lens, Enter flies in.', die: 'The whole chip. Arrow keys rotate it.', dive: 'Flying down into the core.', cells: 'Twenty by twenty micrometres of the core. Arrow keys rotate it.' }[s]!);
    if (s !== 'die' && s !== 'dive') { clockOff(); }
    if (was && still()) { stage.classList.add('fading'); setTimeout(() => { world.jump(); stage.classList.remove('fading'); }, 170); }
    isolate(-1); tip(null); hintFor(s); help(false); spinner.off(); tellTurn(); chrome();
  };
  // ---- the words change hands: what is there goes first, then the new ones come in, while the camera is still on its way. Both ways, and however fast it is clicked
  const OUT = 170, card = $('.place'); let turnOver = 0, telling = false;
  function tellPlace(write: (() => void) | null) {
    if (!write && !telling) return; telling = !!write; clearTimeout(turnOver); card.classList.remove('on'); if (write) root.classList.add('telling');
    turnOver = window.setTimeout(() => { if (write) { write(); card.hidden = false; void card.offsetWidth; card.classList.add('on'); } else { card.hidden = true; root.classList.remove('telling'); } }, OUT);
  }
  /** Which controls are up. */
  function chrome() {
    const exploring = mode === 'explore', panel = exploring || mode === 'scroll' && scene === 'die';
    $('#panel').hidden = !panel; $('.topbar').hidden = !exploring; $('.stack-ui').hidden = !(scene === 'cells' && world.stack && mode !== 'explore');
    if (mode !== 'scroll' || scene !== 'die') results(false); root.classList.toggle('exploring', exploring); if (exploring) spinner.off(); root.classList.toggle('flown', world.hazy = mode === 'flown'); if (mode !== 'flown') tellPlace(null);
    const names = panel + '' + mode + scene; if (names !== shown) { shown = names; syncPanel(); }
  }
  // ---- on a phone the sign-off results are a sheet over the controls, and the chip moves up above it. Elsewhere the table stands beside the chip
  const numbers = $('.numbers'), signoff = $('#signoff'); let openedAt = 0;
  function results(on: boolean) {
    if (on && !narrow(size) || on === root.classList.contains('signing')) return; root.classList.toggle('signing', on); signoff.setAttribute('aria-expanded', String(on)); numbers.style.translate = ''; sheet.h = on ? numbers.offsetHeight : 0; openedAt = scrollY;
    if (on) { clockOff(); world.stopAssembly(); help(false); hush(); if (keys) $('.shut').focus({ preventScroll: true }); } else if (keys && numbers.contains(document.activeElement)) signoff.focus({ preventScroll: true });
    world.fly(5); go();
  }
  signoff.onclick = () => results(true); $('.shut').onclick = () => results(false);
  { // the sheet follows a finger down, and closes when it is let go far enough
    let from = 0, by = 0, on = false; const end = () => { if (!on) return; on = false; numbers.classList.remove('held'); if (by > 60) results(false); else numbers.style.translate = ''; };
    numbers.addEventListener('touchstart', (e) => { if (!root.classList.contains('signing')) return; from = e.touches[0].clientY; by = 0; on = true; }, { passive: true });
    numbers.addEventListener('touchmove', (e) => { if (!on) return; if (e.cancelable) e.preventDefault(); by = Math.max(0, e.touches[0].clientY - from); numbers.classList.add('held'); numbers.style.translate = `0 ${by}px`; }, { passive: false });
    numbers.addEventListener('touchend', end); numbers.addEventListener('touchcancel', end);
  }
  const scrolled = () => {
    moves();
    y = flight.on ? flight.y : scrollY;
    if (root.classList.contains('signing') && (Math.abs(y - openedAt) > 40 || !narrow(size))) results(false);
    setScene();
    // scrolling on takes you out of wherever you had flown to
    if (mode !== 'scroll' && Math.abs(y - flownAt) > (mode === 'explore' ? 90 : 50)) leave(true);
    if (mode === 'scroll') { world.rate = Math.max(world.rate, 10); if (Math.abs(y - orbit.from) > 40) orbit.release(); }
    const c = through(), k = world.cell;
    k.alpha = y >= marks.cells - 2 ? 1 : still() && y > marks.dive ? 1 : 0; k.rise = still() ? 1 : ramp(c, .004, .1); k.slab = still() ? 1 : ramp(c, .1, .18);
    k.dieDim = mode !== 'scroll' ? 1 : still() ? (k.alpha ? 0 : 1) : y < marks.cells ? 1 : mix(mix(1, .16, ramp(c, 0, .07)), 0, ramp(c, .07, .13));
    // scrolling opens the stack, on top of whatever a hand has done to it
    const auto = still() ? 1 : ramp(c, .14, .56); if (auto <= 0) { k.open = 0; stackView.hand = false; } else if (auto !== stackView.from) k.open = clamp(k.open + auto - stackView.from); if (auto >= 1 && !stackView.hand) k.open = 1; stackView.from = auto; gripValue();
    // on a dark laptop the text sits on a dark side while it passes over the metal (--on). Everywhere else (theme.flow) the metal fills the window, see dusk() below (--n). All of it is always worked out, and style.css takes what it needs: nothing is left over after a change of theme
    const over = y < marks.cells ? ramp(y, marks.dive, mix(marks.dive, marks.cells, .22)) : 1 - ramp(c, .1, .2); const sh = $('.shade').style; const far = marks.cells - marks.dive, down = (y - marks.dive) / far; sh.setProperty('--on', over.toFixed(3));
    // there the words about the chip are only there while the chip stands clear of them
    const seen = narrow(size) ? ramp(y / marks.die, .8, .97) : 1 - ramp(down, .04, .1); about.style.setProperty('--seen', seen.toFixed(3)); about.classList.toggle('gone', seen < .02);
    dusk();
    const left = stage.getBoundingClientRect().bottom, off = left < 0, woke = asleep && !off; asleep = off; world.left = left; world.sleep(off || lost); if (woke) world.arrive(); world.wake();
  };
  addEventListener('scroll', () => { if (!flight.on) scrolled(); }, { passive: true });

  // ---- over the metal the page turns navy in light and black in dark, with the menu and the buttons: 0 to 1 with the scrolling, and back as the stack comes out. A jump is spread over a few pictures
  const evening = document.querySelectorAll<HTMLElement>('.bar,.theme,.shade,#cells .intro,.hold,.stage .scale,.hint,.up'), tinted = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!, PAGE = [244, 244, 242], NAVY = [10, 20, 38], DAWN = [47, 85, 144]; let night = -1, eased = 0, words = -1, letters = [-1, -1], ticked = 0, nightly = 0, flownInside = false;
  /** How far the scrolling alone has got: the navy, and the words about the cells. */
  const evenings = (): [number, number] => { if (still()) return [0, y > marks.dive ? 1 : 0]; const d = (y - marks.dive) / (marks.cells - marks.dive); return [y < marks.cells ? ramp(d, .36, .56) : 1 - ramp(through(), .025, .14), ramp(d, .5, .64)]; };
  /** `fresh`: as if the page had just been opened here, with nothing kept from before. For a change of theme. */
  function dusk(fresh = false) {
    if (fresh) { night = words = -1; letters = [-1, -1]; }
    cancelAnimationFrame(nightly); nightly = 0; const [way, say] = evenings(), far = theme.flow ? way : 0;
    // whoever had flown to a part and scrolls on into this scene: the card goes first, then the evening comes
    if (mode === 'flown' && far > 0 && !flownInside) { flownInside = true; leave(true); return; }
    const busy = root.classList.contains('telling'), to = mode !== 'scroll' || busy ? 0 : far, now = performance.now(), step = night < 0 ? 1 : Math.min(40, Math.max(8, now - ticked)) / 200, near = (a: number, b: number) => a < 0 ? b : a + clamp(b - a, -step, step); ticked = now;
    // the letters turn where pale and dark read equally well on the ground, and never rest half way, where neither does. On a phone the words lie on a darker ground than the menu
    const n = near(night, to), w = near(words, say), k = n * n * (3 - 2 * n), pale = [.625, narrow(size) ? .6 : .63].map((q) => k > q ? 1 : 0), t = pale.map((q, i) => letters[i] < 0 || step === 1 ? q : letters[i] + clamp(q - letters[i], -step * 1.7, step * 1.7)), turning = t.some((q, i) => q !== letters[i]);
    if (n !== night || w !== words || turning) {
      night = n; words = w; eased = k; letters = t;
      for (const e of evening) { e.style.setProperty('--n', k.toFixed(3)); e.style.setProperty('--t', t[e.matches('.intro') ? 1 : 0].toFixed(3)); } $('#cells .intro').style.setProperty('--say', w.toFixed(3)); $('#cells .intro').classList.toggle('mute', w < .5);
      root.classList.toggle('dusk', n > 0);
    }
    const colour = theme.light ? '#' + PAGE.map((q, i) => Math.round(mix(q, mix(DAWN[i], NAVY[i], eased), eased)).toString(16).padStart(2, '0')).join('') : ''; if (colour && tinted.content !== colour) tinted.content = colour;
    spy.cells = to > .5; if (night !== to || words !== say || letters.some((q, i) => q !== pale[i]) || busy && far > 0) nightly = requestAnimationFrame(() => dusk());
  }

  // ------------------------------------------------------------------ flying in and out
  const flyTo = (p: Place, at?: { x: number; y: number }) => {
    here = p; let make: () => Camera, title = p.name, text = p.text; const beside = () => mode !== 'explore' && (scene === 'open' || !narrow(size));
    world.stopAssembly(); clockOff(); orbit.release();
    if (p.id === 'core' && at) make = () => region(size, p.box, beside(), { x: at.x, y: at.y, scale: narrow(size) ? 5 : 7.5, tilt: .72, turn: .5 });
    else if (p.id === 'ring') {
      const q = pad = (at && padAt(at.x, at.y)) ?? padAt(781, 1800)!, cx = (q[2] + q[4]) / 2, cy = (q[3] + q[5]) / 2, r = 190; make = () => region(size, [cx - r, cy - r, cx + r, cy + r], beside(), { tilt: .5, turn: cy < 420 ? .25 : -.3 });
      const [name, what] = padText(q); text = `This one is ${name === 'Break cell' ? 'a break cell' : `${name} (${what.replace('Pad: ', '')})`}. ${p.text}`;
    } else make = () => region(size, p.box, beside(), { tilt: p.tilt ?? .5, turn: p.id === 'fuse' ? .12 : .3 });
    const cam = make(); aim = make;
    for (const s of SWITCHES) world.setLayer(s.id, !(p.off ?? []).includes(s.id));
    if (mode !== 'explore') { mode = 'flown'; flownAt = scrollY; flownInside = evenings()[0] > 0; }
    // the light comes along, until the pointer takes it over
    hoverAt.on = false; world.led = null; world.light = cam.scale < 3 ? { x: cam.x / 1000.5 - 1 - .05, y: cam.y / 1000.5 - 1 + .08, z: p.off ? 1 : .7 } : { x: -.15, y: .2, z: .85 }; world.ring = !!p.off;
    user = cam; world.fly(); go(); look.gap = mode === 'explore' ? 0 : look.gap; if (mode === 'explore') { look.tilt = cam.tilt; look.turn = cam.turn; }
    const row = document.createElement('div'); row.className = 'row';
    const button = (t: string, f: () => void, c = '') => { const b = document.createElement('button'); b.textContent = t; b.className = c; b.onclick = f; row.append(b); return b; };
    button('Back', () => leave(), 'pad');
    button('Look around here', () => explore(true));
    if (p.off) {
      const lids = document.createElement('div'); lids.className = 'lids'; lids.setAttribute('role', 'group'); lids.setAttribute('aria-label', 'Metals over the pads'); row.append(lids);
      for (const id of p.off) { const b = document.createElement('button'); b.innerHTML = `<i aria-hidden="true"></i>${SWITCHES.find((s) => s.id === id)!.name}`; b.style.setProperty('--c', `var(--l-${id})`); b.setAttribute('aria-pressed', 'false'); b.onclick = () => { world.setLayer(id, !world.hasLayer(id)); b.setAttribute('aria-pressed', String(world.hasLayer(id))); syncPanel(); }; lids.append(b); }
    }
    hush(); tip(null); chrome(); dusk(); if (mode === 'flown') tellPlace(() => { $('.place h2').textContent = title; $('.place p').textContent = text; $('.place .row').replaceWith(row); });
  };
  const go = () => { if (still()) { stage.classList.add('fading'); setTimeout(() => { world.jump(); stage.classList.remove('fading'); }, 170); } };
  const leave = (scrolling = false) => {
    if (mode === 'scroll') return; const was = mode; mode = 'scroll'; user = null; here = null; world.ring = false; world.stopAssembly(); for (const s of SWITCHES) world.setLayer(s.id, true);
    orbit.release(); Object.assign(look, LOOK); if (was === 'explore' && history.state?.explore) history.back(); if (was === 'explore') hint('');
    world.fly(scrolling ? 7 : 3.8); go(); tip(null); chrome(); scrolled(); if (!scrolling && keys) canvas.focus({ preventScroll: true });
  };
  let fitted = 1;
  const explore = (stay = false) => {
    if (mode === 'explore') return; world.stopAssembly();
    if (stay && user) { look.tilt = user.tilt; look.turn = user.turn; look.gap = 0; } else { if (mode !== 'scroll' || scene !== 'die') Object.assign(look, LOOK); user = whole(size, look, true); for (const s of SWITCHES) world.setLayer(s.id, true); }
    aim = () => { const w = whole(size, look, true), k = w.scale / fitted; fitted = w.scale; return { ...user!, ox: w.ox, oy: w.oy, vh: w.vh, scale: user!.scale * k }; }; fitted = whole(size, look, true).scale;
    mode = 'explore'; flownAt = scrollY; world.fly(); go(); history.pushState({ explore: true }, ''); hush(); chrome(); if (keys) $('#done').focus({ preventScroll: true });
    hint(matchMedia('(pointer:coarse)').matches ? 'Pinch to zoom, two fingers to move' : 'Scroll to zoom, Shift + drag to move', 4200);
  };
  addEventListener('popstate', () => { if (mode === 'explore') leave(); });
  for (const b of document.querySelectorAll<HTMLElement>('[data-explore]')) b.onclick = () => explore();
  $('#done').onclick = () => leave();

  // ------------------------------------------------------------------ layers, tilt, pull apart
  const tilt = $<HTMLInputElement>('#tilt'), gap = $<HTMLInputElement>('#gap'), layerButtons = new Map<LayerName, HTMLButtonElement>();
  for (const s of [...SWITCHES].reverse()) {
    const b = document.createElement('button'); b.style.setProperty('--c', `var(--l-${s.id})`); b.innerHTML = `<i aria-hidden="true"></i><span>${s.name}</span>`; gloss(b.lastElementChild as HTMLElement, b, `var(--l-${s.id})`);
    const lit = (on: boolean) => () => { if (on && !world.hasLayer(s.id)) return; world.lit = on ? s.id : null; world.wake(); }; b.onpointerenter = (e) => { if (e.pointerType !== 'touch') lit(true)(); }; b.onpointerleave = lit(false); b.onfocus = () => { if (b.matches(':focus-visible')) lit(true)(); }; b.onblur = lit(false);
    b.onclick = () => { world.stopAssembly(); world.setLayer(s.id, !world.hasLayer(s.id)); syncPanel(); }; layerButtons.set(s.id, b); $('.layers').append(b);
  }
  function syncPanel() { for (const [id, b] of layerButtons) b.setAttribute('aria-pressed', String(world.hasLayer(id))); tilt.value = String(look.tilt); gap.value = String(look.gap); $('#clock').setAttribute('aria-pressed', String(world.clockOn)); }
  const relook = () => {
    if (mode === 'explore' && user) {
      const was = user.gap; user = { ...user, tilt: look.tilt, turn: look.turn, gap: look.gap };
      if (was !== look.gap && user.scale < whole(size, { ...look, gap: 0 }, true).scale * 1.6) { const w = whole(size, look, true); user = { ...w }; }
    }
    world.follow(13);
  };
  tilt.oninput = () => { orbit.level(); const v = +tilt.value, t = Math.min(tipped(), .9); look.tilt = v < .96 ? (v - .96 * t) / (1 - t) : v; relook(); };
  gap.oninput = () => { look.gap = +gap.value; if (look.gap > 8 && tiltNow() < .7 && tiltNow() > -Math.PI / 2) { orbit.level(); look.tilt = 1.02; tilt.value = '1.02'; } if (look.gap) clockOff(); relook(); };
  const say = (t: string, small = '') => { const e = $('.say'); if (t) e.innerHTML = `${t}${small ? `<small>${small}</small>` : ''}`; e.classList.toggle('on', !!t); root.classList.toggle('saying', !!t); };
  $('#build').onclick = () => {
    clockOff(); orbit.release(); look.gap = 0; look.tilt = Math.max(look.tilt, 1.0); syncPanel(); relook(); if (mode === 'explore') user = whole(size, look, true); world.fly(4.5);
    world.assemble((id) => { say(id ? SWITCHES.find((s) => s.id === id)!.name : ''); if (!id) { look.tilt = LOOK.tilt; relook(); if (mode === 'explore') user = whole(size, look, true); world.fly(2.6); } syncPanel(); });
  };
  function clockOff() { if (world.clockOn) { world.playClock(false); say(''); syncPanel(); } }
  $('#clock').onclick = () => {
    if (!world.clock) return; const on = !world.clockOn; world.stopAssembly(); if (on && !front()) orbit.release(); look.gap = 0; relook(); world.playClock(on); syncPanel(); if (!on) say('');
  };
  let nsText = ''; const h = () => world.clock!.head;
  world.onclock = (ns) => { if (ns === null) return; const t = `${ns.toFixed(1)} ns<small>The clock edge, 1.6 billion times slower. ${h().buffers} buffers, 3,420 flip-flops, arrival times from the sign-off extraction, typical corner.</small>`; if (t !== nsText) { nsText = t; const e = $('.say'); e.innerHTML = t; e.classList.add('on'); root.classList.add('saying'); } };

  // ------------------------------------------------------------------ small words
  let hintTimer = 0, touched = { open: false, die: false, cells: false } as Record<string, boolean>;
  const coarse = () => matchMedia('(pointer:coarse)').matches;
  function hint(t: string, ms = 0) { const e = $('#hint'); clearTimeout(hintTimer); if (t) e.textContent = t; e.classList.toggle('on', !!t); if (t && ms) hintTimer = window.setTimeout(() => e.classList.remove('on'), ms); }
  const hush = () => { touched[scene] = true; hint(''); };
  function hintFor(s: string) { if (s === 'open' && !touched.open && world.die.ready) hint(coarse() ? 'Drag to see under the metal. Tap to fly in.' : 'Move to see under the metal. Click to fly in.'); else hint(''); }
  const tipBox = $('.tip');
  function tip(t: [string, string] | null, x = 0, yy = 0) {
    tipBox.classList.toggle('on', !!t); if (!t) return; tipBox.innerHTML = `<b></b>`; tipBox.firstElementChild!.textContent = t[0]; tipBox.append(t[1]);
    const w = tipBox.offsetWidth, hh = tipBox.offsetHeight; tipBox.style.transform = `translate(${Math.round(x + 18 + w > size.w - 8 ? x - w - 14 : x + 18)}px,${Math.round(clamp(yy + 16, 8, size.h - hh - 8))}px)`;
  }

  // ------------------------------------------------------------------ pins on the opening
  const pins = PLACES.filter((p) => p.id !== 'vpp').map((p) => { const b = document.createElement('button'); b.textContent = p.name; b.onclick = () => flyTo(p, p.id === 'core' ? { x: p.pin[0], y: p.pin[1] } : undefined); b.onpointerenter = () => { world.lens.on = 0; }; $('.pins').append(b); return { p, b }; });
  const lensName = $('.lens-name'); let lensCell = '', lensPicked = 0;
  // ---- where the lens must not be: the whole menu strip, the name and its text, every button, label and note on the opening screen
  const SHADOW = 24, bar = $('.bar'), kept = [...document.querySelectorAll<HTMLElement>('#top .who>*,#top .cap,#hint,.scale,.hold button,#help')], ink = document.createRange(); let taken: { l: number; t: number; r: number; b: number }[] = [], takenAt = -1;
  function areas() {
    const now = performance.now(); if (now === takenAt) return taken; takenAt = now; const s = stage.getBoundingClientRect(); taken = [{ l: -1e4, t: -1e4, r: 1e4, b: bar.getBoundingClientRect().bottom - s.top }];
    for (const e of kept.concat(pins.filter(({ b }) => b.classList.contains('on')).map(({ b }) => b))) { if (e.id === 'hint' && !e.classList.contains('on') || e.id === 'reset' && !e.classList.contains('on')) continue; if (e.matches('.who>:not(button)')) ink.selectNodeContents(e); const q = (e.matches('.who>:not(button)') ? ink : e).getBoundingClientRect();     // text can be wider than its box
      if (q.width && q.height) taken.push({ l: q.left - s.left, t: q.top - s.top, r: q.right - s.left, b: q.bottom - s.top }); }
    return taken;
  }
  /** Distance to the nearest of them. */
  const clearOf = (x: number, yy: number) => { let d = 1e9; for (const a of areas()) d = Math.min(d, Math.hypot(Math.max(a.l - x, 0, x - a.r), Math.max(a.t - yy, 0, yy - a.b))); return d; };
  world.lensRoom = (x, yy) => clearOf(x, yy) - SHADOW;
  world.lensWorth = (x, yy) => { const q = world.die.unproject(x, yy); return q.x >= 0 && q.y >= 0 && q.x <= 2001 && q.y <= 2001 && world.die.busyAt(q.x, q.y); };
  world.lensDeep = (x, yy) => { const q = world.die.unproject(x, yy); return Math.min(q.x, q.y, 2001 - q.x, 2001 - q.y) < 392; };

  // ------------------------------------------------------------------ the cell stack
  const list = $('.names'), names = [...GROUPS.keys()].reverse().map((i) => {
    const g = GROUPS[i], li = document.createElement('li'), b = document.createElement('button'); b.innerHTML = `<i aria-hidden="true"></i><span>${g.name}</span><small>${g.what}</small>`; gloss(b.children[1] as HTMLElement, b, `var(--l-${g.id})`); b.style.setProperty('--c', `var(--l-${g.id})`); b.setAttribute('aria-pressed', 'false');
    b.onclick = () => isolate(world.cell.only === i ? -1 : i); b.onpointerenter = () => { glow(i); }; b.onpointerleave = () => { glow(-1); }; b.onfocus = () => { if (b.matches(':focus-visible')) glow(i); }; b.onblur = () => { glow(-1); }; li.append(b); list.append(li); return { i, li, b };
  });
  const grip = $('.grip'), note = $('.layer-note'), now = $('.now'), LAST = -2; let named = -1;
  /** The large line: the layer that is coming free, top to bottom, or the one that was picked. */
  const tell = () => {
    const o = world.openNow, n = GROUPS.length, i = scene !== 'cells' ? -1 : world.cell.only >= 0 ? world.cell.only : o < .03 || still() ? -1 : o > .985 ? LAST : n - 1 - Math.min(n - 1, Math.floor((o - .03) / .955 * n));
    if (i === named) return; named = i; root.classList.toggle('naming', i !== -1); if (i === -1) return;
    now.firstElementChild!.textContent = i === LAST ? 'Seven layers' : GROUPS[i].name; now.lastElementChild!.textContent = i === LAST ? 'Pick one to see it alone' : GROUPS[i].what; now.style.setProperty('--c', i === LAST ? 'var(--alu)' : `var(--l-${GROUPS[i].id})`);
  };
  const glow = (i: number) => { if (world.stack && world.stack.hover !== i) { world.stack.hover = i; for (const n of names) n.li.classList.toggle('hot', n.i === i); world.wake(); } };
  function isolate(i: number) {
    world.cell.only = i; for (const n of names) { n.b.setAttribute('aria-pressed', String(n.i === i)); n.li.classList.toggle('off', i >= 0 && n.i !== i); }
    if (i >= 0 && world.stack) { note.innerHTML = `${GROUPS[i].name}: ${GROUPS[i].what}.`; if (world.cell.open < .3 && i > 0) pull(.55); } note.classList.toggle('on', i >= 0); world.wake();
  }
  const gripValue = () => { const v = Math.round(world.cell.open * 100); grip.setAttribute('aria-valuenow', String(v)); grip.setAttribute('aria-valuetext', v < 2 ? 'closed' : `${v} percent apart`); };
  const pull = (v: number) => { world.cell.open = clamp(v); stackView.hand = true; gripValue(); world.follow(14); touched.cells = true; };
  {
    let off = 0; const spun = (open: number) => orbit.on(cellCam(through(), open), room(open));
    const drop = () => { if (held !== null) { held = null; world.fly(4.5); } };
    grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); held = world.openNow; off = e.clientY - gripY(spun(world.openNow), CellStack.height(held)); });
    grip.addEventListener('pointermove', (e) => { if (held === null || !grip.hasPointerCapture(e.pointerId)) return;
      // how far apart puts the handle exactly here
      let lo = 0, hi = 1; for (let i = 0; i < 14; i++) { const o = (lo + hi) / 2; if (gripY(spun(o), CellStack.height(o)) > e.clientY - off) lo = o; else hi = o; } pull((lo + hi) / 2);
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) grip.addEventListener(n, drop);
    grip.addEventListener('keydown', (e) => { const d = ({ ArrowUp: .08, ArrowRight: .08, ArrowDown: -.08, ArrowLeft: -.08, Home: -1, End: 1 } as Record<string, number>)[e.key]; if (d) { e.preventDefault(); pull(world.cell.open + d); } });
    grip.onclick = (e) => { if (e.detail === 0) pull(world.cell.open > .5 ? 0 : 1); };
  }

  // ------------------------------------------------------------------ pointer, touch, wheel, keys
  const at = (e: { clientX: number; clientY: number }) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const pts = new Map<number, { x: number; y: number }>(); let down = { x: 0, y: 0, t: 0, moved: false }, spread = 0, bearing = 0, driftFrom = 0, lastTouch = -1e9, picking = 0, hoverAt = { x: 0, y: 0, on: false };
  const lit = (x: number, yy: number) => { const p = world.die.unproject(x, yy); if (world.cam.scale < 3) world.light = { x: clamp(p.x / 1000.5 - 1, -1.6, 1.6), y: clamp(p.y / 1000.5 - 1, -1.6, 1.6), z: scene === 'open' ? .62 : .9 }; else { const H = world.cam.vh / 2; world.light = { x: (x - size.w / 2 - world.cam.ox) / H * .85, y: -(yy - size.h / 2 - world.cam.oy) / H * .85, z: .85 }; } };
  const playing = () => mode === 'scroll' && scene === 'open';

  /** Slide the chip under the camera while zoomed in, never past its edge. In a scene, slide the model a little. */
  const move = (dx: number, dy: number) => {
    if (!user) { orbit.pan(dx, dy); return; }
    const c = world.cam, ca = Math.cos(c.turn), sa = Math.sin(c.turn), t = Math.cos(c.tilt), up = Math.sign(t || 1) / Math.max(Math.abs(t), .3), k = 1 / user.scale;
    user = { ...user, x: clamp(user.x - (dx * ca - dy * sa * up) * k, 0, 2001), y: clamp(user.y + (dx * sa + dy * ca * up) * k, 0, 2001) }; world.follow(18);
  };
  const zoom = (f: number, px: number, py: number) => {
    if (!user) return; const min = whole(size, { ...look, gap: 0 }, true).scale * .8, s = clamp(user.scale * f, min, 90), c = world.cam, p = Math.cos(c.tilt) > .3 ? world.die.unproject(px, py) : c, q = c.scale / user.scale; f = s / user.scale;
    user = { ...user, scale: s, x: clamp(user.x + (p.x - c.x) * q * (1 - 1 / f), 0, 2001), y: clamp(user.y + (p.y - c.y) * q * (1 - 1 / f), 0, 2001) }; if (s > 3 && user.gap) { user.gap = look.gap = 0; syncPanel(); } world.follow(14); tip(null); clearTimeout(picking); if (hoverAt.on) picking = window.setTimeout(() => { if (hoverAt.on) hover(hoverAt, false); }, 420);
  };

  const hover = (p: { x: number; y: number }, touch: boolean) => {
    if (scene === 'cells' && mode === 'scroll') { const i = world.stack ? world.stack.pick(world.cam, size.w, size.h, p.x, p.y) : -1; if (!touch) { glow(i); canvas.classList.toggle('over', i >= 0); } return; }
    if (!front()) { tip(null); world.focusOn = 0; world.lens.on = 0; canvas.classList.remove('over'); world.light = { ...LIGHT }; return; }
    lit(p.x, p.y); world.led = mode === 'flown' && !touch ? { x: p.x, y: p.y } : null;
    if (playing()) { const rise = touch ? Math.min(world.lens.r * .95, p.y - 40) : 0; Object.assign(world.lens, { x: p.x, y: p.y - Math.max(0, rise), on: 1 }); if (!touch) { moused = true; canvas.classList.toggle('over', world.lensFits(p.x, p.y)); } lastTouch = performance.now(); world.wake(); return; }
    world.wake(); clearTimeout(picking); if (touch) return;
    const q = world.die.unproject(p.x, p.y), r = placeAt(q.x, q.y);
    if (world.clockOn || world.assembling || world.cam.gap > 2) { tip(null); return; }
    if (world.cam.scale > 5) { tip(null); picking = window.setTimeout(async () => { const f = await world.die.pick(q.x, q.y), t = f.name ? cellText(f.name) : null, pad = padAt(q.x, q.y); const say = t ?? (pad && (r?.id === 'ring' || r?.id === 'vpp') ? padText(pad) : r?.id === 'fuse' ? ['eFuse ID bank', '24 fuses'] as [string, string] : null); if (hoverAt.on) tip(say, p.x, p.y); }, 70); return; }
    const pad = r && (r.id === 'ring' || r.id === 'vpp') ? padAt(q.x, q.y) : null;
    tip(r ? (pad ? padText(pad) : [r.name, r.text.split('. ')[0].replace(/\.$/, '') + '.']) : null, p.x, p.y);
    if (mode === 'scroll' && r) { world.die.focus = { box: r.box, hole: r.hole, amount: world.die.focus?.amount ?? 0 }; world.focusOn = .55; } else world.focusOn = 0;
  };
  const unhover = (e?: PointerEvent) => { hoverAt.on = false; if (playing() && e?.pointerType === 'mouse') world.lens.on = 0; clearTimeout(picking); tip(null); world.focusOn = 0; glow(-1); if (playing()) driftFrom = performance.now() + 1200; world.wake(); };
  canvas.addEventListener('pointerleave', unhover);
  document.addEventListener('pointerleave', unhover);
  $('.scenes').addEventListener('pointerover', (e) => { if ((e.target as Element).closest('h1,h2,p,a,button,table') && e.pointerType === 'mouse') { world.lens.on = 0; tip(null); world.focusOn = 0; world.wake(); } });

  /** Two fingers, read once per frame: each reports its moves on its own, and half a pair looks like a twist. */
  let pairing = 0, centre2 = { x: 0, y: 0 };
  function pair() {
    pairing = 0; if (pts.size !== 2) return;
    const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dx = m.x - centre2.x, dy = m.y - centre2.y;
    let t = ang - bearing; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; const twist = Math.abs(t) < .4 ? -t / orbit.SPEED : 0;
    if (spread && mode === 'explore') { zoom(d / spread, m.x, m.y); move(dx, dy); if (twist) orbit.turn(twist, 0); }
    else if (spread) {
      // two fingers either turn the model or pinch it: what they do first decides
      two.spread += d - spread; two.move += Math.hypot(dx, dy) + Math.abs(twist) * .5;
      if (!way && Math.max(Math.abs(two.spread), two.move) > 10) way = Math.abs(two.spread) > two.move * .8 ? 'pinch' : 'turn';
      if (way === 'turn') { orbit.turn(dx + twist, dy); toldTurn(); hush(); world.lens.on = 0; } else if (way === 'pinch') { if (scene === 'cells' && mode === 'scroll') pull(world.cell.open + (d - spread) / (size.h * .3)); else explore(mode === 'flown'); }
    }
    spread = d; bearing = ang; centre2 = m;
  }

  /** One finger: sideways turns, up and down is the page's. The first move decides. */
  const lean = (q: { x: number; y: number }) => { if (pts.size === 1 && !way && !playing() && mode !== 'explore') way = wants(q.x - down.x, q.y - down.y); };
  canvas.addEventListener('pointerdown', (e) => {
    const p = at(e); pts.set(e.pointerId, p); if (pts.size === 1) down = { ...p, t: performance.now(), moved: false }; else down.moved = true; spread = 0;
    if (e.pointerType === 'mouse' || mode === 'explore' || pts.size > 1) canvas.setPointerCapture(e.pointerId);
    if (pts.size === 1) { slide = e.pointerType === 'mouse' && (e.shiftKey || e.button === 2); way = e.pointerType !== 'mouse' && spinner.on ? 'turn' : ''; orbit.grab(world.cam.tilt); canvas.classList.toggle('sliding', slide); }
    two = { spread: 0, move: 0 }; help(false); if (root.classList.contains('signing')) { results(false); down.moved = true; }
    if (pts.size === 2) { way = ''; orbit.grab(world.cam.tilt); pair(); }
    if (pts.size === 1 && e.pointerType !== 'mouse') hover(p, true);
  });
  canvas.addEventListener('pointermove', (e) => {
    const q = at(e), p = pts.get(e.pointerId); hoverAt = { ...q, on: true };
    if (!p) { if (e.pointerType === 'mouse') hover(q, false); return; }
    const dx = q.x - p.x, dy = q.y - p.y; pts.set(e.pointerId, q); if (e.pointerType !== 'mouse') lean(q); if (Math.hypot(q.x - down.x, q.y - down.y) > (e.pointerType === 'mouse' ? 4 : 9)) down.moved = true; if (!down.moved) return;
    if (pts.size === 2) { pairing ||= requestAnimationFrame(pair); return; }
    if (playing() && e.pointerType !== 'mouse') { hush(); hover(q, true); return; }
    if (way === 'page') return;
    root.classList.add('dragging'); tip(null); world.focusOn = 0; world.lens.on = 0; hush();
    if (slide) move(dx, dy); else { orbit.turn(dx, dy); toldTurn(); }
  });
  const up = (e: PointerEvent) => {
    const had = pts.delete(e.pointerId), p = at(e); spread = 0; if (!pts.size) { root.classList.remove('dragging'); canvas.classList.remove('sliding'); if (had) orbit.drop(down.moved && !slide && e.type !== 'pointercancel'); } if (e.pointerType !== 'mouse') { driftFrom = performance.now() + 1600; hoverAt.on = false; world.wake(); }
    if (!had || e.type === 'pointercancel' || down.moved || performance.now() - down.t > 600 || e.button > 0) return;
    if (scene === 'cells' && mode === 'scroll') { const i = world.stack ? world.stack.pick(world.cam, size.w, size.h, p.x, p.y) : -1; isolate(i < 0 || world.cell.only === i ? -1 : i); return; }
    // where the lens is hidden, a click means the link or label next to it and never the chip
    if (playing() && (e.pointerType === 'mouse' ? !world.lensFits(p.x, p.y) : clearOf(p.x, p.y) <= 0)) return;
    if (!front()) return; const q = world.die.unproject(p.x, p.y), r = placeAt(q.x, q.y); if (world.clockOn || world.cam.gap > 2) return;
    if (mode === 'scroll') { if (r) flyTo(r, q); }
    else if (user) { if (mode === 'explore' && performance.now() - lastTap < 350) zoom(2.4, p.x, p.y); else if (mode === 'flown' && r && (r !== here || r.id === 'ring' && padAt(q.x, q.y) && padAt(q.x, q.y) !== pad)) flyTo(r, q); else if (mode === 'flown' && r) { user = { ...user, x: q.x, y: q.y, scale: clamp(user.scale * 2.2, 0, 60) }; world.fly(5); } lastTap = performance.now(); }
  };
  let lastTap = 0;
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('contextmenu', (e) => { if (mode === 'explore' || e.ctrlKey || down.moved) e.preventDefault(); });
  // the middle button turns the model: no auto-scroll and no paste, over the model only
  let pasted = -1e9; for (const n of ['mousedown', 'mouseup', 'auxclick'] as const) canvas.addEventListener(n, (e) => { if (e.button === 1) { e.preventDefault(); pasted = e.timeStamp; } });
  document.addEventListener('paste', (e) => { if (e.timeStamp - pasted < 400) e.preventDefault(); }, true);
  // two fingers belong to the model, one finger up or down to the page
  guard(canvas, (e) => { if (e.type === 'touchmove') lean(at(e.touches[0])); return !!way && way !== 'page'; });
  canvas.addEventListener('wheel', (e) => { if (mode !== 'explore') return; e.preventDefault(); const p = at(e); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0018) * (e.deltaMode ? 24 : 1)), p.x, p.y); }, { passive: false });
  $('#in').onclick = () => zoom(1.9, size.w / 2 + world.cam.ox, size.h / 2 + world.cam.oy); $('#out').onclick = () => zoom(1 / 1.9, size.w / 2 + world.cam.ox, size.h / 2 + world.cam.oy);
  canvas.addEventListener('keydown', (e) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; let used = true;
    if (playing()) { if (d) { const L = world.lens; hover({ x: clamp((L.on ? L.x : size.w * .66) + d[0] * 44, 0, size.w), y: clamp((L.on ? L.y : size.h * .5) + d[1] * 44, 0, size.h) }, false); } else if (e.key === 'Enter') { const q = world.die.unproject(world.lens.x, world.lens.y), r = placeAt(q.x, q.y); if (r) flyTo(r, q); else flyTo(PLACES[0], { x: PLACES[0].pin[0], y: PLACES[0].pin[1] }); } else used = false; }
    else if (d && e.shiftKey) move(-d[0] * size.w * .08, -d[1] * size.h * .08); else if (d) { orbit.grab(world.cam.tilt); orbit.turn(d[0] * 28, d[1] * 24, 11); orbit.drop(false); toldTurn(); } else if (mode === 'scroll') used = false; else if (e.key === '+' || e.key === '=') $('#in').click(); else if (e.key === '-') $('#out').click(); else used = false;
    if (used) { e.preventDefault(); hush(); }
  });
  // ------------------------------------------------------------------ reset, help, and the one hint about turning
  const resetButton = $('#reset'), helpButton = $('#help'), helpBox = $('#how'); let two = { spread: 0, move: 0 }, slide = false, way: '' | 'turn' | 'pinch' | 'page' = '', tellTimer = 0, told = false; const TURN = coarse() ? 'Drag sideways to rotate, or tap Rotate' : 'Drag to rotate';
  /** Whether a finger is on the model: within its outline and 16 px around it, or near its middle, where it may stand edge on. */
  const onModel = (x: number, yy: number) => {
    const p = at({ clientX: x, clientY: yy }), c = world.cam, s = scene === 'cells' ? world.stack : null, out: { x: number; y: number }[] = [];
    if (Math.hypot(p.x - size.w / 2 - c.ox, p.y - size.h / 2 - c.oy) < (s ? 10 : 1000.5) * c.scale * .8) return true;
    for (const i of [0, 1]) for (const j of [0, 1]) if (s) for (const z of [0, s.top()]) out.push(s.project(c, size.w, size.h, i * 20 - 10, j * 20 - 10, z)); else for (const l of ['m1', 'm5'] as const) out.push(world.die.project(i * 2001, j * 2001, l));
    for (let a = 0; a < 24; a++) { const X = Math.cos(a * Math.PI / 12), Y = Math.sin(a * Math.PI / 12); if (X * p.x + Y * p.y > 16 + Math.max(...out.map((q) => X * q.x + Y * q.y))) return false; }
    return true;
  };
  const spinner = rotor($('#turns'), '.hold,.grip', () => canvas, onModel, (on) => { if (on) toldTurn(); });
  resetButton.onclick = () => { if (mode === 'explore') { Object.assign(look, LOOK); user = whole(size, look, true); syncPanel(); world.fly(5); } else if (scene === 'die' && look.tilt !== LOOK.tilt) { look.tilt = LOOK.tilt; world.fly(5); } orbit.release(); if (keys) canvas.focus({ preventScroll: true }); };
  function help(on: boolean) { if (on) hint(''); helpBox.hidden = !on; helpButton.setAttribute('aria-expanded', String(on)); }
  helpButton.onclick = () => help(!!helpBox.hidden);
  addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest?.('.hold')) help(false); });
  function toldTurn() { told = true; clearTimeout(tellTimer); if ($('#hint').textContent === TURN) hint(''); }
  /** Said once, at the first model that stands still. */
  function tellTurn() { clearTimeout(tellTimer); if (told || mode !== 'scroll' || scene !== 'die' && scene !== 'cells') return; tellTimer = window.setTimeout(() => { if (told || flight.on || root.classList.contains('signing') || mode !== 'scroll' || !(scene === 'die' || scene === 'cells' && world.stack && world.stack.rise > .9)) return tellTurn(); told = true; hint(TURN, coarse() ? 6000 : 4500); }, 900); }
  window.addEventListener('keydown', (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (!helpBox.hidden) { help(false); helpButton.focus(); return; } if (root.classList.contains('signing')) { results(false); return; } if (mode !== 'scroll') leave(); else if (world.cell.only >= 0) isolate(-1); });

  // ------------------------------------------------------------------ every frame
  const t0 = performance.now();
  world.onframe = (dt) => {
    orbit.step(dt); world.lazy = false; soft += (flight.soft - soft) * (1 - Math.exp(-dt * 12)); if (soft < .5 && !flight.soft) soft = 0;
    if (!playing() || !world.die.ready) { if (world.lens.on && !playing()) world.lens.on = 0; if (scene !== 'open' && !hoverAt.on) world.light = { ...LIGHT }; return; }
    // nobody has touched it yet: the lens wanders by itself
    const now = performance.now(), idle = !hoverAt.on && now - Math.max(lastTouch, driftFrom - 1200) > 1500 && now > driftFrom;
    world.lazy = idle && !moused && !still() && !orbit.off && !flight.on && y < 4;
    if (idle && !moused && !still() && !orbit.off) {
      const t = (now - t0) / 1000, u = upright(size), cx = size.w * (u ? .52 : .7), cy = size.h * (u ? .6 : .55);
      Object.assign(world.lens, { x: cx + Math.sin(t * .31) * size.w * (u ? .24 : .15), y: cy + Math.sin(t * .47 + 1) * size.h * (u ? .1 : .2), on: world.lens.on || (now - liveAt > 900 ? 1 : 0) }); lit(world.lens.x, world.lens.y);
      if (now - liveAt < (coarse() ? 20000 : 45000) || touched.open) world.wake();
    }
  };
  let liveAt = Infinity;
  const pinned = (b: HTMLElement, x: number, yy: number) => { b.style.transform = `translate(${x.toFixed(1)}px,${yy.toFixed(1)}px)`; };
  const rule = $('.scale i'), rulerText = $('.scale span'); let ruler = '';
  for (const e of document.querySelectorAll<HTMLElement>('h1,.role,.who nav a:not(.pad),.bar a')) e.dataset.glow = e.textContent!;      // the words that lie on the metal then (style.css, [data-glow])
  /** The side veil of the light theme comes and goes with the haze in the picture. Where the dark theme has none, on a phone once the opening is gone, there is none. */
  const mist = $('.mist'); let misty = -1, veiled = 1, holed = '';
  world.drawn = () => {
    moves(); if (mode === 'flown') veiled = +(scene === 'open' || !phone.matches); if (misty !== (misty = world.die.haze * veiled)) mist.style.opacity = misty.toFixed(3);
    // a soft thin patch in it where the cursor is
    const thin = theme.light && misty > 0 ? world.die.clear * HAZE.thin : 0, a = world.ledAt, hole = thin ? `radial-gradient(circle ${Math.round(size.h * .55)}px at ${a.x.toFixed(1)}px ${a.y.toFixed(1)}px,${[1, .89, .61, .32, .11, 0].map((q, i) => `rgb(0 0 0/${(1 - thin * q).toFixed(3)}) ${i * 20}%`)})` : ''; if (hole !== holed) mist.style.maskImage = holed = hole;
    const c = world.cam, die = world.die, s = world.stack;
    // pins: only where they do not run into the text
    const show = playing() && die.ready && y < size.h * .25 && front(); let who: DOMRect | null = null;
    for (const { p, b } of pins) { const q = die.project(...p.pin); who ??= $('.who').getBoundingClientRect(); const free = q.x > 8 && q.x < size.w - 130 && q.y > (narrow(size) ? 20 : 70) && q.y < size.h - 90 && !(q.x < who.right + 24 && q.y < who.bottom + 24); b.classList.toggle('on', show && free); if (show) pinned(b, q.x - 12, q.y - 19); }
    const L = world.lensNow, named = playing() && L.on > .5 && L.t > 0 && world.lensFits(L.x, L.y) && world.lens.on > 0;
    if (named) {
      // its name stands below it, or above it, or nowhere
const place = () => { const w = lensName.offsetWidth, h = lensName.offsetHeight, x = clamp(L.x - w / 2, 8, size.w - w - 8), free = (at: number) => at > 8 && at + h < size.h - 8 && !areas().some((a) => x < a.r + 6 && x + w > a.l - 6 && at < a.b + 6 && at + h > a.t - 6), R = world.die.lens!.r, at = [L.y + R + 12, L.y - R - 12 - h].find(free); lensName.classList.toggle('on', !!lensCell && at !== undefined); if (at !== undefined) pinned(lensName, x, at); }; place(); const now = performance.now();
      if (now - lensPicked > 90) { lensPicked = now; const q = die.unproject(L.x, L.y), pad = padAt(q.x, q.y), r = placeAt(q.x, q.y); void die.pick(q.x, q.y).then((f) => { const t = (f.name && cellText(f.name)) ?? (pad && r?.id !== 'core' && r?.id !== 'fuse' ? padText(pad) : r ? [r.name, ''] as [string, string] : null), k = t ? t.join('|') + (L.deep > .5) : ''; if (k !== lensCell) { lensCell = k; lensName.innerHTML = '<b></b>'; lensName.firstElementChild!.textContent = t?.[0] ?? ''; lensName.append(t?.[1] ?? ''); if (L.deep > .5 && t) { const s = document.createElement('small'); s.textContent = 'each step is one layer deeper'; lensName.append(s); } if (lensName.classList.contains('on')) place(); } }); }
    }
    else lensName.classList.remove('on');
    // the ruler is true at the point the camera looks at
    if (c.scale) { let um = 1000; for (const q of [.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) if (q * c.scale >= (theme.flow && narrow(size) ? 34 : 62)) { um = q; break; } const w = Math.round(um * c.scale), t = um >= 1000 ? `${um / 1000} mm` : `${um} µm`; if (ruler !== t + w) { ruler = t + w; rulerText.textContent = t; rule.style.width = `${w}px`; } }
    tell();
    const away = orbit.off || mode === 'explore' && !!user && (user.scale > whole(size, look, true).scale * 1.05 || Math.abs(user.x - 1000.5) + Math.abs(user.y - 1000.5) > 20) || scene === 'die' && mode === 'scroll' && Math.abs(look.tilt - LOOK.tilt) > .02 && !world.assembling; if (away !== resetButton.classList.contains('on')) resetButton.classList.toggle('on', away);
    if (scene === 'cells' && s && mode === 'scroll') {
      const n = narrow(size), grown = s.rise > .9 && s.alpha > .9, level = upstanding(); $('.stack-ui').classList.toggle('off', !grown); $('.stack-ui').classList.toggle('turned', !level);
      const g = s.project(c, size.w, size.h, 0, 0, s.top()); pinned(grip, g.x, Math.max(n ? 122 : 56, gripY(c, s.top()))); grip.classList.toggle('on', grown && level && world.cell.only < 0);
      if (!n) {
        // names sit right of the model, each level with the middle of its layer, never closer than their own size
        const rows = names.map(({ i, li }) => { const z = (s.level(i, 0) + s.level(i)) / 2; let x = -1e9; for (const a of [-10.2, 10.2]) for (const b of [-10.2, 10.2]) x = Math.max(x, s.project(c, size.w, size.h, a, b, z).x); return { li, x, y: s.project(c, size.w, size.h, 0, 0, z).y }; }), step = size.h <= 560 ? Math.min(44, (size.h - 70) / 7) : size.w >= 2200 ? 58 : 50, wish = rows.map((r) => r.y); const right = Math.max(...rows.map((r) => r.x)) + 14, x = Math.min(right, size.w - (size.h <= 560 ? 124 : size.w >= 2200 ? 320 : 252));
        for (let k = 1; k < rows.length; k++) rows[k].y = Math.max(rows[k].y, rows[k - 1].y + step); const sag = rows.reduce((s, r, k) => s + r.y - wish[k], 0) / rows.length; for (const r of rows) r.y -= sag; const over = rows[rows.length - 1].y - (size.h <= 560 ? size.h - 26 : size.h - 90); if (over > 0) { rows[rows.length - 1].y -= over; for (let k = rows.length - 2; k >= 0; k--) rows[k].y = Math.min(rows[k].y, rows[k + 1].y - step); }
        for (const r of rows) pinned(r.li, x, r.y - 19);
      }
    }
  };

  // ------------------------------------------------------------------ go live
  world.die.onready = () => {
    // same view as the photograph under it, so the change does not show
    world.jump(); requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.add('is-live'); root.classList.remove('away'); liveAt = performance.now(); hintFor(scene); chrome(); world.wake(); }));
    world.loadRest(base).then(() => { chrome(); scrolled(); }).catch((e) => { if (!world.die.gl.isContextLost()) throw e; });
  };
  // the other theme: the same moment, drawn again
  theme.onset(() => { if (root.classList.contains('flat')) return; scrolled(); dusk(true); if (!world.die.ready) return; if (still()) world.jump(); else world.follow(7); world.paint(); });
  Object.assign(world.light, LIGHT); Object.assign(world.die.light, LIGHT);
  // where the shade's solid part ends on a phone: under the words, also when their letters arrive late
  new ResizeObserver(() => $('.shade').style.setProperty('--foot-y', `${$('#cells .intro').offsetHeight - 6}px`)).observe($('#cells .intro'), { box: 'border-box' });
  new ResizeObserver(measure).observe(stage); reduced.addEventListener('change', measure); syncPanel(); measure();
  if (import.meta.env.DEV) Object.assign(window, { world, traces: seenNow, page: { PLACES, flyTo, explore, leave, place, isolate, pull, look, orbit, state: () => ({ mode, scene, y, marks }), remeasure: measure, STILLS }, CellStack });
}
start(); board(base); pipeline(); bars();
export type { Box };
