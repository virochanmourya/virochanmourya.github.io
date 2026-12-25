// The soft shadow of a flat box on the ground under it. Worked out, not sampled: a box blurred three times: tight where it touches, then wider and wider, away from the key light.
import { SHADOW } from './theme/scene';

const VS = `#version 300 es
uniform mat4 uVP; uniform vec4 uBox; uniform vec3 uAt; uniform float uReach; out vec2 vP;
void main(){ // a frame of eight triangles: under the box itself nothing is drawn
  int k = gl_VertexID / 2; bool outer = (gl_VertexID & 1) == 1; vec2 c = vec2((k + 1 & 2) / 2, (k & 2) / 2) * 2. - 1.; vP = c * (uBox.xy + (outer ? uReach : -.006 * uReach));     // a little under its edge, or the ground shines through there
  if (uBox.z > .5) vP = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (uBox.xy + uReach);      // something that stands a little above the ground: under it too
  gl_Position = uVP * vec4(uAt.xy + vP, uAt.z, 1.); if (uBox.w > .5) gl_Position = uVP * vec4(uAt.x + vP.x, uAt.y, uAt.z + vP.y, 1.); }`;
const FS = `#version 300 es
precision highp float; in vec2 vP; uniform vec4 uBox, uC; uniform vec2 uDark, uOff; uniform float uReach; uniform vec2 uFoot; out vec4 o;
vec2 side(vec2 p, float s){ vec2 a = (p + uBox.xy) / s, b = (p - uBox.xy) / s; return .5 * (a / sqrt(1. + a * a) - b / sqrt(1. + b * b)); }
void main(){
  vec2 n = side(vP - uOff * .10, uReach * .030), c = side(vP - uOff * .45, uReach * .13), w = side(vP - uOff * 1.15, uReach * .27), e = smoothstep(vec2(uReach), vec2(uReach * .2), max(abs(vP) - uBox.xy, 0.));
  float light = (1. - uDark.x * n.x * n.y) * (1. - .72 * uDark.x * c.x * c.y) * (1. - uDark.y * w.x * w.y), a = (1. - pow(light, 1. / 2.2)) * e.x * e.y * uC.a * (uFoot.y > 0. ? clamp((gl_FragCoord.y - uFoot.x) / uFoot.y, 0., 1.) : 1.);
  a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5) - .5) / 255. * step(.002, a); o = vec4(uC.rgb * a, a);
}`;

export class Shadow {
  private p: WebGLProgram; private u: Record<string, WebGLUniformLocation | null> = {}; private none: WebGLVertexArrayObject;
  constructor(private gl: WebGL2RenderingContext) {
    const p = this.p = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) { const q = gl.createShader(t)!; gl.shaderSource(q, s); gl.compileShader(q); gl.attachShader(p, q); } gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error([...gl.getAttachedShaders(p)!].map((s) => gl.getShaderInfoLog(s)).join()); this.none = gl.createVertexArray()!;
    for (const n of ['uVP', 'uBox', 'uAt', 'uReach', 'uC', 'uDark', 'uOff', 'uFoot']) this.u[n] = gl.getUniformLocation(p, n);
  }
  /** `half`: half the size of the box. `at`: the middle of its underside. `off`: where the wide part leans to, away from the lamp. `flat`: the ground lies in x and z, not in x and y, and the box stands above it. `foot`: where it has faded out towards the lower border of the picture, and over how many pixels. Blending is left on, premultiplied. */
  draw(vp: Float32Array, half: [number, number], at: [number, number, number], reach: number, off: [number, number], strength: number, flat = false, foot = [0, 0]) {
    const { near, wide, colour } = SHADOW; if (strength < .004) return; const gl = this.gl, u = this.u; gl.useProgram(this.p); gl.bindVertexArray(this.none); gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform4f(u.uBox, half[0], half[1], +flat, +flat); gl.uniform2f(u.uFoot, foot[0], foot[1]); gl.uniform3f(u.uAt, ...at);
    gl.uniform1f(u.uReach, reach); gl.uniform4f(u.uC, ...colour, strength); gl.uniform2f(u.uDark, near, wide); gl.uniform2f(u.uOff, ...off); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLE_STRIP, 0, flat ? 4 : 10);
  }
}
