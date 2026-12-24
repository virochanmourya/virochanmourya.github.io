/** On a fast screen a GPU that needs a little longer than one refresh gives an uneven picture: 7 ms, then 14, then 21. Drawing at every second refresh is then the smoother way.
 *  Starts only after pictures did come late, and ends as soon as the GPU is done within one refresh again. On a 60 Hz screen it never starts, and not while the page scrolls: the browser then needs every refresh for itself. */
let scrolled = -1e4; addEventListener('scroll', () => { scrolled = performance.now(); }, { passive: true });
/** Two models in view while the page scrolls (the cells leave, the board comes): if pictures come late they take turns. The page itself still moves at every refresh. */
const turn = { at: -1, by: null as Pace | null, waits: null as Pace | null, until: 0 };
/** Only Firefox needs fewer pixels while a model moves fast (`less` in world.ts and board/view.ts): it puts the page together anew at every refresh, which takes a third of the time there is. */
export const TIGHT = CSS.supports('-moz-appearance', 'none');
export class Pace {
  /** Refreshes left out, and pictures made: for the tests. */
  left = 0; made = 0; half = false;
  private gaps: number[] = []; private seen = 0; private last = 0; private late: number[] = []; private quick = 0; private need = 40; private since = 0; private sync: WebGLSync | null = null; private of: WebGL2RenderingContext | null = null;
  constructor(private gl: () => WebGL2RenderingContext) {}
  /** Three late pictures within the last 0.7 s. */
  get strained() { return this.late.length > 2; }
  /** Called at every refresh. False: leave this one out. */
  due(now: number): boolean {
    const gap = now - this.seen, wait = now - this.last; this.seen = now; if (gap > 200) { this.late.length = this.gaps.length = 0; this.quick = 0; this.need = 24; this.last = now; return true; }
    if (gap > 2) { this.gaps.push(gap); if (this.gaps.length > 48) this.gaps.shift(); }
    const beat = this.gaps.length < 12 ? 17 : [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 3], fast = beat < 11;
    if (now - scrolled < 200) {
      this.half = false; if (this.strained) turn.until = now + 1500;
      if (now < turn.until && turn.by && turn.by !== this && turn.at === now || now < turn.until && turn.by === this && turn.waits && turn.waits !== this && now - turn.waits.seen < 40) { if (turn.by !== this) turn.waits = this; else turn.waits = null; this.left++; return false; }
      turn.at = now; turn.by = this; if (turn.waits === this) turn.waits = null;
    }
    else if (this.half && fast && wait < beat * 1.5) {
      this.quick = this.done() ? this.quick + 1 : Math.max(0, this.quick - 4); if (this.quick <= this.need) { this.left++; return false; }
      this.half = false; this.late.length = 0; this.since = now;
    } else if (!this.half && fast && this.strained) { this.half = true; this.quick = 0; this.need = now - this.since < 3000 ? Math.min(160, this.need * 2) : 40; }
    if (wait > Math.max(17.2, beat * 1.4) && wait < 100) this.late.push(now); while (this.late.length && now - this.late[0] > 700) this.late.shift();
    this.last = now; return true;
  }
  /** Called after each picture. */
  drawn() { this.made++; if (!this.half) return; const gl = this.gl(); if (this.of !== gl) { this.of = gl; this.sync = null; } if (this.sync) gl.deleteSync(this.sync); this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
  private done() { const gl = this.gl(); return !!this.sync && this.of === gl && gl.getSyncParameter(this.sync, gl.SYNC_STATUS) === gl.SIGNALED; }
}
