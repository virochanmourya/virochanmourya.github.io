// The clock tree, drawn over the die: the router's own wires, lit in the order the extracted delays say the edge arrives.
import type { View } from '../camera';
import { gunzip, unpack, type Column } from './columns';

interface Head { nets: number; buffers: number; sinks: number; length_mm: number; first_ps: number; last_ps: number; columns: Column[] }

const WIRE_VS = `#version 300 es
layout(location=0) in vec4 aP; layout(location=1) in vec4 aT;   // ends; arrival at both ends (ps), width, level
uniform mat4 uVP; uniform vec2 uCentre, uRes; uniform float uUnit, uDpr;
out float vT; out float vSide; flat out float vHalf; flat out float vLevel;
void main(){
  vec4 a = uVP * vec4(aP.xy - uCentre, 0., 1.), b = uVP * vec4(aP.zw - uCentre, 0., 1.);
  vec2 pa = a.xy / a.w * uRes, pb = b.xy / b.w * uRes, d = pb - pa; d = length(d) > 1e-3 ? normalize(d) : vec2(1., 0.);
  float side = float(gl_VertexID & 1) * 2. - 1.; bool end = gl_VertexID > 1;
  float least = (aT.w < 1.5 ? 1.5 : aT.w < 2.5 ? 1.2 : aT.w < 3.5 ? .85 : .55) * uDpr;
  vHalf = max(aT.z * uUnit * .5, least); vSide = side * (vHalf + 1.); vLevel = aT.w;
  vec4 p = end ? b : a; vT = end ? aT.y : aT.x;
  p.xy += (vec2(-d.y, d.x) * side * (vHalf + 1.) + d * (end ? vHalf : -vHalf)) * 2. / uRes * p.w;
  gl_Position = p;
}`;
const WIRE_FS = `#version 300 es
precision highp float;
in float vT; in float vSide; flat in float vHalf; flat in float vLevel; uniform float uNow, uOn; out vec4 o;
void main(){
  float a = clamp(vHalf + .5 - abs(vSide), 0., 1.), since = uNow - vT, lit = smoothstep(-6., 6., since), wave = lit * exp(-max(since, 0.) / 130.);
  float rest = vLevel > 3.5 ? .3 : vLevel > 2.5 ? .55 : .8;
  vec3 c = mix(vec3(.62, .74, .86), vec3(1.), wave) * (rest * mix(.35, 1., lit) + 1.5 * wave);
  o = vec4(c * a * uOn, a * uOn * (.35 + .65 * max(lit, .3)));
}`;
const DOT_VS = `#version 300 es
layout(location=0) in vec4 aD; uniform mat4 uVP; uniform vec2 uCentre; uniform float uNow, uDpr, uUnit; out float vG;
void main(){ float since = uNow - aD.w; vG = smoothstep(-6., 6., since) * (.25 + exp(-max(since, 0.) / 160.)); gl_Position = uVP * vec4(aD.yz - uCentre, 0., 1.);
  gl_PointSize = (aD.x > .5 ? (aD.x < 2.5 ? 8. : aD.x < 3.5 ? 5. : 3.) : 2.) * uDpr * (1. + vG * .6) + 1.5; }`;
const DOT_FS = `#version 300 es
precision highp float; in float vG; uniform float uOn; out vec4 o;
void main(){ float r = length(gl_PointCoord - .5) * 2., a = smoothstep(1., .55, r) * min(1., vG) * uOn; o = vec4(vec3(a), a); }`;

/** Shown time runs from just before the edge leaves the pad cell to just after the last flip-flop. */
export class ClockTree {
  readonly head: Head;
  on = 0;                       // fade
  now = 0;                      // ps after the edge at the clk pad
  private wires: WebGLVertexArrayObject; private dots: WebGLVertexArrayObject; private nw: number; private nd: number;
  private pw: WebGLProgram; private pd: WebGLProgram;
  readonly from: number; readonly to: number;

  static async load(gl: WebGL2RenderingContext, url: string) { return new ClockTree(gl, await gunzip(url)); }

  private constructor(private gl: WebGL2RenderingContext, buf: Uint8Array) {
    const { head, cols } = unpack<Head>(buf), g = (n: string) => cols.get(n)!; this.head = head;
    const n = this.nw = g('x0').length, w = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) w.set([g('x0')[i], g('y0')[i], g('x0')[i] + g('dx')[i], g('y0')[i] + g('dy')[i], g('t0')[i], g('t0')[i] + g('dt')[i], g('w')[i], g('level')[i]], i * 8);
    const m = this.nd = g('dot.x').length, d = new Float32Array(m * 4);
    for (let i = 0; i < m; i++) d.set([g('dot.level')[i], g('dot.x')[i], g('dot.y')[i], g('dot.t')[i]], i * 4);
    this.from = g('t0').reduce((a, b) => Math.min(a, b)) - 60; this.to = head.last_ps + 700; this.now = this.to;
    const vao = (data: Float32Array, sizes: number[], step: number) => {
      const v = gl.createVertexArray()!, stride = data.BYTES_PER_ELEMENT * sizes.length * 4; gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      sizes.forEach((s, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, stride, i * 16); gl.vertexAttribDivisor(i, step); }); return v;
    };
    this.wires = vao(w, [4, 4], 1); this.dots = vao(d, [4], 0);
    const prog = (vs: string, fs: string) => {
      const p = gl.createProgram()!;
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); gl.attachShader(p, s); }
      gl.linkProgram(p); return p;
    };
    this.pw = prog(WIRE_VS, WIRE_FS); this.pd = prog(DOT_VS, DOT_FS); gl.bindVertexArray(null);
  }

  draw(v: View, cx: number, cy: number, w: number, h: number, dpr: number) {
    if (this.on < .003) return;
    const gl = this.gl; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.viewport(0, 0, w, h);
    for (const [p, vao, n] of [[this.pw, this.wires, this.nw], [this.pd, this.dots, this.nd]] as const) {
      gl.useProgram(p); gl.bindVertexArray(vao); const u = (k: string) => gl.getUniformLocation(p, k);
      gl.uniformMatrix4fv(u('uVP'), false, v.m); gl.uniform2f(u('uCentre'), cx * 200, cy * 200); gl.uniform2f(u('uRes'), w, h); gl.uniform1f(u('uUnit'), v.unit); gl.uniform1f(u('uDpr'), dpr);
      gl.uniform1f(u('uNow'), this.now); gl.uniform1f(u('uOn'), this.on);
      if (p === this.pw) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); else gl.drawArrays(gl.POINTS, 0, n);
    }
    gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
}
