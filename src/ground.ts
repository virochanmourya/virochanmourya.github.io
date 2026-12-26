// The pale ground of the light theme behind the chip and the cells. Bright behind the model, and at every border exactly the colour of the page.
import { GROUND } from './theme/scene';

const v = (c: number[]) => `vec3(${c.map((x) => x.toFixed(5)).join(', ')})`;
const FS = `#version 300 es
precision highp float; uniform vec4 uAt; uniform float uLift; out vec4 o;       // the middle of the light and the size of the picture
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 p = gl_FragCoord.xy / uAt.zw, d = mix((uAt.xy - p) / uAt.xy, (p - uAt.xy) / (1. - uAt.xy), step(uAt.xy, p)); d = 1. - d * d; d *= d; float k = d.x * d.y;
  o = vec4(mix(${v(GROUND.edge)}, ${v(GROUND.mid)}, k * (1.7 - .7 * k) * uLift) + (hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 91.7) - 1.) / 255., 1.);
}`;
const VS = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;
export class Ground {
  private p: WebGLProgram; private at: WebGLUniformLocation | null; private lift: WebGLUniformLocation | null; private none: WebGLVertexArrayObject;
  constructor(private gl: WebGL2RenderingContext) { const p = this.p = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) { const q = gl.createShader(t)!; gl.shaderSource(q, s); gl.compileShader(q); gl.attachShader(p, q); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error([...gl.getAttachedShaders(p)!].map((s) => gl.getShaderInfoLog(s)).join()); this.at = gl.getUniformLocation(p, 'uAt'); this.lift = gl.getUniformLocation(p, 'uLift'); this.none = gl.createVertexArray()!; }
  /** `x`, `y`: where the model stands in the picture, 0 to 1 from the lower left. `lift`: how much brighter it is behind it. */
  draw(x: number, y: number, W: number, H: number, lift = 1) { const gl = this.gl, c = (q: number) => Math.min(.75, Math.max(.25, q)); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.useProgram(this.p); gl.uniform4f(this.at, c(x), c(y), W, H); gl.uniform1f(this.lift, lift); gl.bindVertexArray(this.none); gl.drawArrays(gl.TRIANGLES, 0, 3); }
}
