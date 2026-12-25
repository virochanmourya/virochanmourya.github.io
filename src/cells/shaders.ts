import { SILICON_GLSL } from '../die/shaders';
import { CELLS, CHIP, RIG, SRGB } from '../theme/scene';
import { ROOM } from './studio';
const v3 = (c: number[]) => `vec3(${c.map((v) => v.toFixed(5)).join(', ')})`;

export const SOLID_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec4 aN;
uniform mat4 uVP; uniform vec3 uOff; uniform float uRise, uUp;
centroid out vec3 vP; centroid out vec3 vN;
void main(){ vec3 p = vec3(aP.xy, aP.z * uRise + uUp); vP = p; vN = aN.xyz; gl_Position = uVP * vec4(p + uOff, 1.); }`;

/**
 * Metal is what it reflects. Every point follows its mirror ray: into the next layers if they are in the way (their real
 * outlines are kept as masks), otherwise out to the softboxes. So wires shade and mirror each other, close ones sharply.
 */
/** `base`: for the silicon under the metal. On its own, so that no metal carries its code along. */
export const SOLID_FS = (base: boolean, day = false) => `#version 300 es
precision highp float; precision highp samplerCube;
centroid in vec3 vP; centroid in vec3 vN; out vec4 o;
uniform samplerCube uEnv; uniform sampler2D uUp1, uUp2, uUp3, uDn1, uDn2, uSelf;
uniform vec3 uUpZ, uEye, uF0, uUpC1, uUpC2, uUpC3, uDnC1, uDnC2, uKey;
uniform vec2 uDnZ, uSpan; uniform vec4 uMat;       // roughness, sheen, grain, mirror
uniform mat2 uTurn; uniform float uMid, uFade, uPx, uRich, uBack, uLitUp; uniform vec4 uAir; uniform vec3 uFill; uniform vec3 uCamUp, uCamRight;
${base ? SILICON_GLSL : ''}${day ? '\n' + SRGB + `
uniform vec4 uMood;       // the crisp light theme, how far it is pointed at, how far it steps back for another one, how far it is gold
vec3 mood(vec3 c, float wall){
  if (uMood.x < .5) return c;
  c = mix(vec3(dot(c, vec3(.213, .715, .072))), c, ${(1 + CELLS.colour).toFixed(3)} + ${CELLS.hot.toFixed(3)} * uMood.y) * ${(1 + CELLS.contrast).toFixed(3)} - ${(CELLS.contrast / 2).toFixed(3)};
  if (uMood.w > 0.) { vec3 g = c * ${CELLS.gold.toFixed(3)}; g.r = min(g.r, 1.); g.g = clamp(g.g, g.r * .755, g.r * .85); g.b = min(g.b, g.r * .42); c = mix(c, g, smoothstep(.12, .35, c.r - c.b) * mix(.35, 1., uMood.y)); }      // not the grey posts below it
  c *= 1. - ${CELLS.wall.toFixed(3)} * wall;
  if (uMood.y > 0.) c *= 1. - (${CELLS.deep.toFixed(3)} + ${CELLS.edge.toFixed(3)} * min(1., 5. * wall * (1. - wall))) * uMood.y;      // darkest on the bevels: neither top nor wall
  return mix(clamp(c, 0., 1.), ${CELLS.page}, uMood.z);
}` : ''}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float cov(sampler2D t, vec2 q, float blur){
  vec2 e = clamp((10. - abs(q)) / max(blur, .02) + .5, 0., 1.);
  return textureLod(t, q / 20. + .5, log2(max(blur * 51.2, 1.))).r * e.x * e.y;
}
void main(){
  vec3 P = vP, N = normalize(vN), V = normalize(uEye - P);
  // polished, not perfect: slow waves in the surface and a fine grain, both too shallow to see as shape
  float flat_ = smoothstep(.96, 1., N.z), rough = uMat.x; if (flat_ > 0.) { N = normalize(N + vec3(noise(P.xy * .45 + 3.) - .5, noise(P.yx * .6 + 17.) - .5, 0.) * uMat.z * flat_); rough *= 1. + .5 * (noise(P.xy * 13.) - .5) * flat_; }      // walls have none of it
  float nv = max(dot(N, V), .02);
  vec3 R = reflect(-V, N);
${base ? `  if (N.z < .5) {
    // the cut-out is drawn like the edge of the whole chip: a bright line of layers on top, sawn silicon below, a ground back
    vec3 c; float nl = max(dot(N, normalize(uKey - P)), 0.), climb = dot(R, uCamUp), side_ = dot(R, uCamRight), T = -uSpan.x, down = -P.z, w = fwidth(P.z); vec2 along = abs(N.x) > abs(N.y) ? P.yz : P.xz; vec3 H2 = normalize(normalize(uKey - P) + V); float nh2 = max(dot(N, H2), 0.);
    if (N.z > -.5) { float sheen = smoothstep(-.35, .75, climb) * (.30 + .45 * smoothstep(.9, -.5, side_)) * (.35 + .65 * pow(1. - nv, 2.)) * smoothstep(1.15, .1, down / T) + .05; c = sawn(vec2(along.x * 60., down * 60.), nl, sheen, smoothstep(.1, .02, w));
      float s = T * .16; c = mix(c, stackEdge(clamp(1. - down / s, 0., 1.), s / max(w, 1e-5) / 5.) * (.55 + .6 * nl), smoothstep(-.5, .5, (s - down) / max(w, 1e-5))); }
    else c = ground(P.xy * 100., H2.xy / max(length(H2.xy), 1e-4) * min(1., length(H2.xy) * 3.), pow(nh2, 60.) * .9 + pow(nh2, 9.) * .22 + .2 * smoothstep(.1, .95, climb), 100. * max(fwidth(P.x), fwidth(P.y)), nl);
    ${day ? `// graphite in the same studio as the whole chip, in linear light
    float key = max(dot(N, normalize(uKey - P)), 0.), fill = max(dot(N, uFill), 0.); vec3 light = ${v3(RIG.warm)} * (key * 1.5) + ${v3(RIG.cool)} * (fill * .55) + .30;
    if (N.z > -.5) { float s = T * .16; vec3 rows = stackEdge(clamp(1. - down / s, 0., 1.), s / max(w, 1e-5) / 5.); c = mix(${CHIP.side} * light + light * .035 * smoothstep(1., 0., down / T), rows * rows * light * .8, smoothstep(-.5, .5, (s - down) / max(w, 1e-5))); }
    else c = ${CHIP.under} * light;
    c = mix(srgb(c), ${CELLS.page}, uMood.z);` : ''}
    o = vec4((c + (hash(gl_FragCoord.xy) - .5) / 255.) * uFade, uFade); return;
  }
` : ''}  // the room, looked up from where the ray really hits it
  vec3 Rs = vec3(uTurn * R.xy, R.z), Ps = vec3(uTurn * P.xy, P.z - uMid);
  vec3 far = (sign(Rs) * ${ROOM}. - Ps) / (Rs + sign(Rs) * 1e-4 + 1e-6);
  vec3 seen = textureLod(uEnv, Ps + Rs * min(min(abs(far.x), abs(far.y)), abs(far.z)), rough * 7.).rgb;
  float open = 1.;
  if (R.z > 0.) {
    float k = smoothstep(.0, .12, R.z); vec3 t = max(uUpZ - P.z, 0.) / max(R.z, .06), hit = vec3(
      cov(uUp1, P.xy + R.xy * t.x, .03 + t.x * rough * .55), cov(uUp2, P.xy + R.xy * t.y, .03 + t.y * rough * .55), cov(uUp3, P.xy + R.xy * t.z, .03 + t.z * rough * .55)) * k;
    seen = mix(mix(mix(seen, uUpC3, hit.z), uUpC2, hit.y), uUpC1, hit.x);
  } else {
    vec2 t = max(P.z - uDnZ, 0.) / max(-R.z, .06); vec2 flr = P.xy + R.xy * P.z / max(-R.z, .06);
    vec2 in2 = step(abs(flr), vec2(10.)) * step(0., P.z); seen = mix(seen, vec3(.010, .012, .016), in2.x * in2.y * .92);
    seen = mix(seen, uDnC2, cov(uDn2, P.xy + R.xy * t.y, .04 + t.y * rough * .6));
    seen = mix(seen, uDnC1, cov(uDn1, P.xy + R.xy * t.x, .04 + t.x * rough * .6));
  }
  // between two wires of one layer it is dark, darkest at the foot
  float h = clamp((P.z - uSpan.x) / max(uSpan.y - uSpan.x, .01), 0., 1.), side = 1. - clamp(N.z, 0., 1.), beside = side > .003 ? cov(uSelf, P.xy + normalize(vN.xy + 1e-5) * .42, .28) * side : 0.;
  float nook = mix(1., .18 + .82 * h * h, beside * uAir.w) * mix(1., .55 + .45 * h, side * uAir.w);
  // one warm lamp for the broad, soft part of the shine: it throws the shadows of the wires above
  vec3 L = normalize(uKey - P), H = normalize(L + V); float nl = max(dot(N, L), 0.); vec3 tl = max(uUpZ - P.z, 0.) / max(L.z, .1);
  float lit = .62; if (uRich > 0. && L.z > 0.) lit = mix(lit, (1. - .95 * uAir.z * cov(uUp1, P.xy + L.xy * tl.x, .03 + tl.x * .11)) * (1. - .95 * uAir.z * cov(uUp2, P.xy + L.xy * tl.y, .03 + tl.y * .11)) * (1. - .9 * uAir.z * cov(uUp3, P.xy + L.xy * tl.z, .03 + tl.z * .11)), uRich);
  float a = .30, nh = max(dot(N, H), 0.), dd = nh * nh * (a - 1.) + 1., lobe = a / (dd * dd) * .22;
  // light is also lost straight above, more so the closer the next layer is
  vec3 dz = max(uUpZ - P.z, .05); float roof = 1. - max(N.z, 0.) * clamp(.75 * cov(uUp1, P.xy, .12 + dz.x * .7) / (1. + dz.x * dz.x * .22) + .35 * cov(uUp2, P.xy, .3 + dz.y * .7) / (1. + dz.y * dz.y * .1), 0., .92) * uAir.z;
  vec3 F = uF0 + (1. - uF0) * pow(1. - nv, 5.) * .7;
  vec3 c = seen * F * uMat.w * nook * mix(1., roof, .55) + uF0 * (nl * uMat.y + lobe * nl) * lit * ${day ? v3(RIG.warm) : 'vec3(1., .95, .86)'} * uAir.y * nook * roof + uF0 * uAir.x * roof * nook;
  c += uF0 * uBack * max(-N.z, 0.) * (.5 + .5 * max(dot(N, L), 0.));            // undersides get a soft light of their own
  c = c * (1. + .55 * uLitUp) + uF0 * .16 * uLitUp * nook;
  ${day ? 'c *= 1. + .10 * side;            // walls stay darker than tops\n  ' : ''}float m = max(c.r, max(c.g, c.b)); c *= m > .6 ? (.6 + (1. - exp(-(m - .6) * 1.25)) * .4) / m : 1.;
  c = mix(c, vec3(dot(c, vec3(.33))), clamp((m - 1.6) * .22, 0., ${day ? '.16' : '.55'}));       // the brightest glints lose their colour, as on a photograph
  c = ${day ? 'mood(srgb(c), side)' : 'pow(max(c, 0.), vec3(1. / 2.2))'} + (hash(gl_FragCoord.xy) - .5) / 255.;
  o = vec4(c * uFade, uFade);
}`;

export const LINE_VS = `#version 300 es
layout(location=0) in vec3 aP; uniform mat4 uVP; uniform vec3 uOff; uniform float uRise, uUp;
void main(){ gl_Position = uVP * vec4(vec3(aP.xy, aP.z * uRise + uUp) + uOff, 1.); }`;
export const LINE_FS = `#version 300 es
precision highp float; uniform vec4 uC; out vec4 o; void main(){ o = vec4(uC.rgb * uC.a, uC.a); }`;

export const MASK_VS = `#version 300 es
layout(location=0) in vec2 aP; void main(){ gl_Position = vec4(aP / 10., 0., 1.); }`;
export const MASK_FS = `#version 300 es
precision highp float; out vec4 o; void main(){ o = vec4(1.); }`;

export const SHOW_VS = `#version 300 es
out vec2 vU; void main(){ vU = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(vU * 2. - 1., 0., 1.); }`;
export const SHOW_FS = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uT; uniform float uA, uDeep; uniform vec4 uGlow; uniform vec2 uReach; out vec4 o;
// uGlow: a soft light around the one layer that was picked, in its colour. On a pale ground it is a deep tint instead (uDeep), that covers what is behind. The other layers are nearly gone then, so what is there is that layer
void main(){ o = texture(uT, vU); if (uGlow.a > 0.) { float s = 0., w = 0.; for (int i = 0; i < 28; i++) { float r = sqrt((float(i) + .5) / 28.), a = float(i) * 2.39996, k = exp(-2.2 * r * r); s += k * smoothstep(.35, .95, texture(uT, vU + vec2(cos(a), sin(a)) * r * uReach).a); w += k; } float g = uGlow.a * (s / w); o += vec4(uGlow.rgb * g * (1. - .75 * o.a), uDeep * g * (1. - o.a)); } o *= uA; }`;
/** Only where the cells hide everything behind them: nearest of all in the depth buffer. */
export const HIDE_VS = SHOW_VS.replace('0., 1.); }', '-1., 1.); }');
export const HIDE_FS = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uT; uniform vec2 uPad; out vec4 o;
// uPad: with fewer pixels than the cells have, nothing is hidden right beside an edge
void main(){ float a = texture(uT, vU).a; if (uPad.x > 0.) for (int i = 0; i < 4; i++) a = min(a, texture(uT, vU + uPad * (vec2(i & 1, i >> 1) * 2. - 1.)).a); if (a < .999) discard; o = vec4(0.); }`;
