// Which theme is on, for everything that is drawn and not styled. The page's colours are in page.css, those of the scenes in scene.ts.
const root = document.documentElement, names = new Map<string, string>();

export const theme = {
  /** 0: dark, 1: light. The renderers mix their two sets by it. */
  day: +root.classList.contains('light'),
  get light() { return this.day > .5; },
  /** The page without WebGL has pictures for the dark theme only. */
  dark() { root.classList.remove('light'); this.day = 0; names.clear(); },
};
/** A colour of page.css by its name, for a canvas. */
export const named = (n: string) => { let c = names.get(n); if (c === undefined) names.set(n, c = getComputedStyle(root).getPropertyValue(n).trim()); return c; };
/** The same with an opacity, 0 to 255. */
export const faded = (n: string, a: number) => { const c = named(n); return (c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c.slice(0, 7)) + a.toString(16).padStart(2, '0'); };
