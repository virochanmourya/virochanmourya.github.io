# virochanmourya.github.io

My portfolio. The chip on the page is drawn live in the browser from the signed-off GDSII of my
[grid fault isolator ASIC](https://github.com/virochanmourya/grid-fault-isolator-asic): every wire, cell outline and via is real.

## Run it

Needs Node 22 or newer.

```
npm install
npm run dev       # http://localhost:5173
npm run build     # type check, then dist/
```

## How it is made

| Part | Where |
| --- | --- |
| Page logic, scroll camera, pointer, touch and keys | `src/main.ts`, `src/world.ts`, `src/poses.ts` |
| Chip renderer (WebGL2, no engine) | `src/die/` |
| Cell stack with traced reflections | `src/cells/` |
| Data in `public/data/`, packed from GDSII, DEF and SDF | `scripts/` |

- `die.bin` holds the layout: 13.7 million shapes in about 1 MB. The browser unpacks it in a worker.
- `clock.bin` holds the routed clock tree with its arrival times from sign-off.
- `cells.json` holds a 20 × 20 µm piece of the core for the 3D stack. Layer heights there are schematic.

Without WebGL, or without JavaScript, the page shows photographs of the same views. With reduced motion turned on, it shows fixed views.

Fonts: [Anybody](https://github.com/etcetera-type-co/Anybody) and [Public Sans](https://github.com/uswds/public-sans), both under the SIL Open Font License.
