import { defineConfig } from 'vite';

// The lab pages are prototypes. They are built only with `vite build --mode lab`, to measure sizes.
export default defineConfig(({ mode }) => ({
  build: mode === 'lab'
    ? { outDir: '.work/lab', emptyOutDir: true, rolldownOptions: { input: ['lab/die.html', 'lab/cells.html', 'lab/type.html'] } }
    : { target: 'es2022' },
}));
