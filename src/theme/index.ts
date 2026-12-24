// Which theme is on, for everything that is drawn and not styled. The page's colours are in page.css, those of the scenes in scene.ts, the button in button.ts.
/** Gives every picture its file for the theme that is on. From the script in the head of index.html. */
declare global { function pictures(): void }
const root = document.documentElement, names = new Map<string, string>(), dressed: (() => void)[] = [];

export const theme = {
  /** 0: dark, 1: light. The renderers mix their two sets by it. */
  day: +root.classList.contains('light'),
  get light() { return this.day > .5; },
  /** Changes over at once: the page, then everything that is drawn. The fade between the two pictures is made in button.ts. */
  set(light: boolean) {
    this.day = +light; names.clear(); root.classList.toggle('light', light);
    for (const [name, value] of [['theme-color', named('--page')], ['color-scheme', light ? 'light' : 'dark']]) document.querySelector<HTMLMetaElement>(`meta[name=${name}]`)!.content = value;
    pictures(); for (const f of dressed) f();
  },
  /** Something that has to be drawn again in the colours of the new theme. */
  onset(f: () => void) { dressed.push(f); },
};
/** A colour of page.css by its name, for a canvas. `at`: read there, for a part of the page with colours of its own. */
export const named = (n: string, at: Element = root) => { const k = at === root ? n : n + '@'; let c = names.get(k); if (c === undefined) names.set(k, c = getComputedStyle(at).getPropertyValue(n).trim()); return c; };
const clear = (c: string, a: number) => (c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c.slice(0, 7)) + a.toString(16).padStart(2, '0');
/** The same with an opacity, 0 to 255. */
export const faded = (n: string, a: number, at?: Element) => clear(named(n, at), a);
