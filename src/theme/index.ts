// Which theme is on, for everything that is drawn and not styled. The page's colours are in page.css, those of the scenes in scene.ts, the button in button.ts.
/** Gives every picture its file for the theme that is on. From the script in the head of index.html. */
declare global { function pictures(): void }
const root = document.documentElement, names = new Map<string, string>(), dressed: (() => void)[] = [];

/** Phones, either way up, and windows as narrow as one. The same in the head of index.html. */
export const phone = matchMedia('(max-width:899px) and (min-height:561px),(max-aspect-ratio:9/10),(max-height:560px) and (pointer:coarse)');

export const theme = {
  /** 0: dark, 1: light. The renderers mix their two sets by it. */
  day: +root.classList.contains('light'),
  get light() { return this.day > .5; },
  /** The light theme beside a phone: its chip and cells are a little richer in colour and firmer at the edges. The class says the same to style.css. */
  get crisp() { return this.light && !phone.matches; },
  /** Whether the page moves the one shared way: the chip clear of the text, the words that stay in place, the shade that flows in over the metal. The light theme always does, the dark one on phones. Only the dark laptop has its own. The class says the same to style.css. */
  get flow() { return this.light || phone.matches; },
  /** To be called before anything is measured, when the window has changed. */
  fit() { root.classList.toggle('flow', this.flow); root.classList.toggle('crisp', this.crisp); },
  /** Changes over at once: the page, then everything that is drawn. The fade between the two pictures is made in button.ts. */
  set(light: boolean) {
    this.day = +light; names.clear(); root.classList.toggle('light', light); this.fit();
    for (const [name, value] of [['theme-color', named('--page')], ['color-scheme', light ? 'light' : 'dark']]) document.querySelector<HTMLMetaElement>(`meta[name=${name}]`)!.content = value;
    pictures(); for (const f of dressed) f();
  },
  /** Something that has to be drawn again in the colours of the new theme. */
  onset(f: () => void) { dressed.push(f); },
};
/** A colour of page.css by its name, for a canvas. */
export const named = (n: string) => { let c = names.get(n); if (c === undefined) names.set(n, c = getComputedStyle(root).getPropertyValue(n).trim()); return c; };
/** The same with an opacity, 0 to 255. */
export const faded = (n: string, a: number) => { const c = named(n); return (c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c.slice(0, 7)) + a.toString(16).padStart(2, '0'); };
phone.addEventListener('change', () => theme.fit());
