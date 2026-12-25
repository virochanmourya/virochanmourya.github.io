// The processor on one screen: on laptops and monitors everything from the program tabs to the last row of the chart stands in the window below the menu.
// Nothing here knows a screen size. What is not the diagram has its height from style.css (.fit), the diagram gets the rest. Where that would make it too small to
// read, the upright drawing stands beside the chart (.beside). Phones have their own layout and are left alone.

/** The page is laid out for a laptop: the opposite of the phone rules in style.css. */
const wide = matchMedia('(min-width:900px) and (min-height:561px) and (min-aspect-ratio:9/10)');
/** The smallest scale of the wide drawing (under it the labels touch the wires; the same for simple and detailed, so that the switch does not move everything), the smallest text on screen, the room the chart wants beside the drawing, and the space under the menu and at the bottom. In CSS pixels. */
const LEAST = .88, TEXT = 12, CHART = 770, OVER = 8, UNDER = 8;

export class Fit {
  private bar = document.querySelector<HTMLElement>('.bar')!; private texts = new Map<SVGTextElement, number>(); private was = '';
  constructor(private fig: HTMLElement, private chip: HTMLElement, private first: HTMLElement, private last: HTMLElement) {
    // the button that leads up would lie on the last cycles of the chart
    new IntersectionObserver((L) => document.documentElement.classList.toggle('charting', L[L.length - 1].isIntersecting), { rootMargin: '-86% 0px 0px 0px' }).observe(last);
  }
  get on() { return wide.matches; }
  /** Where the panel's top belongs, on the page. */
  get top() { return this.first.getBoundingClientRect().top + scrollY - this.bar.offsetHeight - OVER; }
  /** All of it is in the window. */
  get seen() { return this.first.getBoundingClientRect().top >= this.bar.offsetHeight - 2 && this.last.getBoundingClientRect().bottom <= innerHeight + 2; }
  /** To be called when the window, the letters or the kind of drawing has changed. */
  now() {
    const { fig, chip } = this, svg = (n: string) => chip.querySelector<SVGSVGElement>(`.${n}${fig.classList.contains('detailed') ? '-more' : ''}`)!; fig.classList.toggle('fit', this.on);
    if (!this.on) { if (this.was) { fig.classList.remove('beside'); chip.style.width = ''; this.write(null, 1); this.was = ''; } return; }
    const free = innerHeight - this.bar.offsetHeight - OVER - UNDER, W = fig.clientWidth, key = [free, W, fig.classList.contains('detailed'), document.fonts?.status].join(); if (key === this.was) return; this.was = key;
    fig.classList.remove('beside'); chip.style.width = ''; let pic = svg('wide'), v = pic.viewBox.baseVal; const rest = this.last.getBoundingClientRect().bottom - this.first.getBoundingClientRect().top - chip.offsetHeight; let k = Math.min(W / v.width, (free - rest) / v.height);
    if (k < LEAST && k < W / v.width - .01 && W > CHART + 330) { fig.classList.add('beside'); pic = svg('tall'); v = pic.viewBox.baseVal; k = Math.min((free - (chip.getBoundingClientRect().top - this.first.getBoundingClientRect().top)) / v.height, (W - CHART - 32) / v.width, 1.5); }
    k = Math.max(k, .6); chip.style.width = `${(k * v.width).toFixed(1)}px`; this.write(pic, k);
  }
  /** No text of the drawing is smaller than that on the screen. */
  private write(pic: SVGSVGElement | null, k: number) {
    // too narrow for "word 0" in letters of that size
    for (const s of this.chip.querySelectorAll<SVGSVGElement>('svg[class^=wide]')) { const small = pic !== null && k < 1; if (small) s.dataset.small = ''; else delete s.dataset.small; s.querySelectorAll('[data-mv] .n').forEach((e, i) => { e.textContent = small ? `w${i}` : `word ${i}`; }); }
    for (const e of this.chip.querySelectorAll<SVGTextElement>('text')) { let s = this.texts.get(e); if (s === undefined) { e.style.fontSize = ''; this.texts.set(e, s = parseFloat(getComputedStyle(e).fontSize)); } const small = pic !== null && pic.contains(e) && s * k < TEXT; e.style.fontSize = small ? `${(TEXT / k).toFixed(2)}px` : ''; }
  }
}
