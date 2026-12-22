import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, DirectionalLight, EdgesGeometry, ExtrudeGeometry, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, Path, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Shape, SpotLight, SRGBColorSpace,
  Vector3, WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COLORS } from '../die/viewer';
import type { LayerName } from '../die/format';

interface Data { unit: number; size: number; origin: [number, number]; layers: Partial<Record<LayerName, number[] | number[][][]>>; cells: [string, number, number, number, number][] }

/** One group lifts as a whole: a metal together with the cuts that hang under it. Heights in um, schematic. */
export const GROUPS: { id: LayerName; name: string; what: string; cut?: LayerName }[] = [
  { id: 'comp', name: 'Diffusion', what: 'where the transistors sit' },
  { id: 'poly', name: 'Poly', what: 'the gates' },
  { id: 'm1', name: 'Metal 1', what: 'power rails and cell wiring', cut: 'contact' },
  { id: 'm2', name: 'Metal 2', what: 'vertical routing', cut: 'via1' },
  { id: 'm3', name: 'Metal 3', what: 'horizontal routing', cut: 'via2' },
  { id: 'm4', name: 'Metal 4', what: 'vertical routing and power straps', cut: 'via3' },
  { id: 'm5', name: 'Metal 5', what: 'top metal', cut: 'via4' },
];
const Z: Record<string, [number, number]> = {
  comp: [0, .22], poly: [.3, .62], contact: [.22, 1.25], m1: [1.25, 1.8], via1: [1.8, 2.5], m2: [2.5, 3.05], via2: [3.05, 3.75], m3: [3.75, 4.3],
  via3: [4.3, 5], m4: [5, 5.6], via4: [5.6, 6.4], m5: [6.4, 7.2],
};
const GAP = 3.1;
const ease = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class CellScene {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(26, 1, 1, 400);
  private groups: Group[] = [];
  private key = new SpotLight('#ffefd8', 5200, 0, .62, .75, 2);
  private sky = new DirectionalLight('#dfe8ff', .55);
  private glass: { plate: MeshStandardMaterial; edge: LineBasicMaterial }[] = [];
  private lift = new Float32Array(GROUPS.length);
  private p = 0;
  size = 20;

  private constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.outputColorSpace = SRGBColorSpace; r.toneMapping = NeutralToneMapping; r.toneMappingExposure = 1;
    r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap; r.setClearColor('#000');
  }

  static async load(canvas: HTMLCanvasElement, url: string) {
    const s = new CellScene(canvas), d: Data = await (await fetch(url)).json();
    s.build(d); return s;
  }

  /** A small photo studio: one big soft light above, a long strip on the left, a dim cool one behind. */
  private studio() {
    const room = new Scene(), box = (c: string, k: number, w: number, h: number, p: [number, number, number]) => {
      const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k), side: 2 })); m.position.set(...p); m.lookAt(0, 0, 0); room.add(m);
    };
    room.background = new Color('#0b0d11');
    box('#fff4e6', 2.6, 12, 7, [-6, 7, 9]); box('#ffe2c0', 3.2, 4, 14, [-11, -3, 4]); box('#bcd2ff', 1.9, 12, 4, [9, 8, 3]); box('#ffffff', .7, 18, 4, [2, -12, 2]); box('#dfe6f5', .35, 14, 14, [0, 0, -9]);
    const g = new PMREMGenerator(this.renderer), t = g.fromScene(room, .16).texture; g.dispose();
    return t;
  }

  private build(d: Data) {
    const u = d.unit, half = d.size / 2; this.size = d.size;
    this.scene.environment = this.studio();
    const metal = (id: LayerName, rough = .4, m = .6) => new MeshStandardMaterial({ color: COLORS[id], metalness: m, roughness: rough, envMapIntensity: .3 });
    const mats: Partial<Record<LayerName, MeshStandardMaterial>> = {
      comp: new MeshStandardMaterial({ color: '#a85ea8', metalness: .2, roughness: .5, envMapIntensity: .35 }), poly: new MeshStandardMaterial({ color: '#2f9a22', metalness: .35, roughness: .4, envMapIntensity: .35 }),
      m1: metal('m1'), m2: metal('m2'), m3: metal('m3'), m4: metal('m4', .38), m5: metal('m5', .36),
    };
    const plug = new MeshStandardMaterial({ color: '#c4c8cf', metalness: .5, roughness: .45, envMapIntensity: .5 });   // tungsten

    const base = new Mesh(new BoxGeometry(d.size, d.size, 1.5), new MeshStandardMaterial({ color: '#1a1e25', metalness: .7, roughness: .38 }));
    base.position.z = -.76; base.receiveShadow = true;
    GROUPS.forEach((g, i) => {
      const group = new Group(), [z0, z1] = Z[g.id], b = Math.min(.045, (z1 - z0) * .16);
      const parts: BufferGeometry[] = [];
      for (const rings of (d.layers[g.id] ?? []) as number[][][]) {
        // pull the outline in by the bevel so the finished width is the drawn width
        const ring = (r: number[], into: Shape | Path) => { for (let k = 0; k < r.length; k += 2) into[k ? 'lineTo' : 'moveTo'](r[k] * u - half, r[k + 1] * u - half); return into; };
        const s = ring(rings[0], new Shape()) as Shape; s.holes.push(...rings.slice(1).map((h) => ring(h, new Path()) as Path));
        const e = new ExtrudeGeometry(s, { depth: z1 - z0 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2 });
        e.translate(0, 0, z0 + b); parts.push(e);
      }
      const mesh = new Mesh(mergeGeometries(parts), mats[g.id]); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
      if (i === 0) group.add(base);
      const cut = g.cut && d.layers[g.cut] as number[] | undefined;
      if (g.cut && cut) {
        const [c0, c1] = Z[g.cut], n = cut.length / 4, inst = new InstancedMesh(new BoxGeometry(1, 1, 1), plug, n), m = new Matrix4();
        for (let k = 0; k < n; k++) { const [x, y, w, h] = cut.slice(k * 4, k * 4 + 4).map((v) => v * u); m.makeScale(w, h, c1 - c0 + .02).setPosition(x + w / 2 - half, y + h / 2 - half, (c0 + c1) / 2); inst.setMatrixAt(k, m); }
        inst.castShadow = inst.receiveShadow = true; group.add(inst);
      }
      if (i > 0) {
        // the oxide each layer is buried in, down to the layer below: only its reflections and edges are drawn
        const lo = g.cut ? Z[g.cut][0] : z0 - .06, box = new BoxGeometry(d.size, d.size, z1 - lo), at = (z1 + lo) / 2;
        const plate = new MeshStandardMaterial({ color: '#0a0f14', metalness: 0, roughness: .3, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, envMapIntensity: .3 });
        const edge = new LineBasicMaterial({ color: '#b9cbe0', transparent: true, opacity: 0, depthWrite: false });
        const m = new Mesh(box, plate), l = new LineSegments(new EdgesGeometry(box), edge); m.position.z = l.position.z = at; m.renderOrder = 10 + i; l.renderOrder = 11 + i; group.add(m, l); this.glass.push({ plate, edge });
      }
      this.groups.push(group); this.scene.add(group);
    });
    const k = this.key; k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.bias = -.0006; k.shadow.normalBias = .03; k.shadow.radius = 4; k.shadow.camera.near = 8; k.shadow.camera.far = 110;
    // a weak light from straight above darkens whatever lies close under another wire
    const o = this.sky; o.castShadow = true; o.shadow.mapSize.set(1024, 1024); o.shadow.radius = 9; o.shadow.bias = -.001; o.shadow.normalBias = .04;
    const c = o.shadow.camera; c.left = c.bottom = -11; c.right = c.top = 11; c.near = 1; c.far = 80;
    this.scene.add(k, k.target, o, o.target);
    this.progress(0);
  }

  resize(w: number, h: number, dpr: number) { this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.progress(this.p); }

  /** 0: flat, seen from straight above as in the die viewer. Then it tilts, then opens from the top metal down. */
  progress(p: number) {
    this.p = p;
    const n = GROUPS.length, tilt = ease(p / .2), first = .16, step = (.93 - first) / (n - 1), open: number[] = [];
    for (let i = 1; i < n; i++) open[i] = ease((p - first - (n - 1 - i) * step) / (step * 1.35));
    let z = 0; this.lift[0] = 0;
    for (let i = 1; i < n; i++) { z += open[i] * GAP * (i === 1 ? .85 : 1); this.lift[i] = z; }
    this.groups.forEach((g, i) => { g.position.z = this.lift[i]; });
    const top = Z.m5[1] + z, half = this.size / 2, cam = this.camera, aspect = cam.aspect;
    const el = mix(Math.PI / 2 - .0005, mix(.62, .36, ease((p - .15) / .8)), tilt), az = mix(-Math.PI / 2, -Math.PI / 2 + .5 + p * .34, tilt);
    const dir = new Vector3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)), right = new Vector3(-Math.sin(az), Math.cos(az), 0), up = new Vector3().crossVectors(dir, right);
    // closest distance that keeps every corner of the stack inside the frame
    const ty = Math.tan(cam.fov * Math.PI / 360), my = mix(.98, .92, tilt), mx = aspect < 1 ? mix(.98, .92, tilt) : .8, v = new Vector3(), mid = mix(0, top / 2, tilt); let dist = 0;
    for (const x of [-half, half]) for (const y of [-half, half]) for (const zz of [0, top]) { v.set(x, y, zz - mid); dist = Math.max(dist, Math.abs(v.dot(up)) / ty / my + v.dot(dir), Math.abs(v.dot(right)) / ty / aspect / mx + v.dot(dir)); }
    cam.position.copy(dir).multiplyScalar(dist); cam.position.z += mid;
    cam.up.set(0, tilt < .001 ? 1 : 0, tilt < .001 ? 0 : 1); cam.lookAt(0, 0, mid); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    this.key.position.set(-24 + p * 6, -6, top + 17); this.key.target.position.set(1, 1, mid); this.key.target.updateMatrixWorld();
    this.key.intensity = 5200 * (1 + z * .035);
    this.sky.position.set(1, 2, top + 30); this.sky.target.position.set(0, 0, 0); this.sky.target.updateMatrixWorld();
    this.glass.forEach((g, i) => { const k = open[i + 1]; g.plate.opacity = k * .5; g.edge.opacity = k * .3; });
    this.open = open;
  }
  private open: number[] = [];

  /** Where each layer's name goes: the corner nearest the right edge of the picture, in CSS pixels. */
  labels() {
    const v = new Vector3(), h = this.size / 2, w = this.canvas.clientWidth, H = this.canvas.clientHeight;
    return GROUPS.map((g, i) => {
      const z = (Z[g.id][0] + Z[g.id][1]) / 2 + this.lift[i]; let best = { x: -1e9, y: 0 };
      for (const [a, b] of [[h, h], [h, -h], [-h, h], [-h, -h]]) { v.set(a, b, z).project(this.camera); const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * H; if (x > best.x) best = { x, y }; }
      const on = i === 0 ? this.open[1] : this.open[i];
      return { ...g, ...best, on: Math.max(0, Math.min(1, (on - .35) / .5)) };
    });
  }

  render() { this.renderer.render(this.scene, this.camera); }
  dispose() { this.renderer.dispose(); this.renderer.forceContextLoss(); }
}
