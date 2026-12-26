// The circuit board, lit like its render: the diffuse light and its shadows were worked out beforehand from the same studio lights
// (tools/pcb/bake.cpp), and the reflections of those lights are worked out here for every pixel.
import { boardDusk } from '../theme/scene';

export const VS = `#version 300 es
layout(location=0) in vec4 aP; layout(location=1) in vec4 aN; layout(location=2) in vec4 aL; layout(location=3) in vec2 aU; layout(location=4) in vec4 aS;
uniform mat4 uVP; uniform vec4 uBox; uniform float uMax; uniform vec4 uPal[2 * 96]; uniform float uLift;
invariant gl_Position; out vec3 vP, vN, vL; out vec4 vS; out vec2 vU; out float vO, vF; flat out vec3 vC; flat out vec2 vM;
void main(){
  int m = int(aP.w * 65535. + .5); vec4 c = uPal[m * 2]; vC = c.rgb; vM = vec2(c.a, uPal[m * 2 + 1].x);
  vP = uBox.xyz + aP.xyz * uBox.w; vec2 q = clamp(aN.xy, -1., 1.); vec3 n = vec3(q.x, 1. - abs(q.x) - abs(q.y), q.y); if (n.y < 0.) n.xz = (1. - abs(q.yx)) * vec2(q.x < 0. ? -1. : 1., q.y < 0. ? -1. : 1.);
  vN = normalize(n); vO = aL.a; vF = aN.w; vL = aL.rgb * aL.rgb * uMax; vU = aU; vS = aS; gl_Position = uVP * vec4(vP + vN * uLift, 1.);
}`;

/** The loose wires run out of the picture and fade there: at both sides, at a line above, and below only when the board is turned. Multiplies what is drawn. In here and not as a mask in the page, which costs Firefox a copy of the picture in every frame. */
export const EDGE_VS = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;
export const EDGE = `#version 300 es
precision highp float; uniform vec2 uSize; uniform vec4 uFade; out vec4 o; void main(){ vec2 p = gl_FragCoord.xy; o = vec4(clamp(min(p.x, uSize.x - p.x) / uFade.x, 0., 1.) * clamp((uSize.y - p.y) / uFade.y, 0., 1.) * mix(1., clamp(p.y / uFade.z, 0., 1.), uFade.w)); }`;

/** The smaller surface, spread over the canvas. */
export const WIDE = `#version 300 es
precision highp float; uniform vec2 uSize; uniform sampler2D uT; out vec4 o; void main(){ o = texture(uT, gl_FragCoord.xy / uSize); }`;

/** Depth alone, first: what lies behind is then never lit. */
export const DEPTH = `#version 300 es
precision lowp float; out vec4 o; void main(){ o = vec4(0.); }`;

/** Whether a point belongs to the chosen part. Its faces lie on the sides of its box, and a pixel at their very edge just outside: so there is room for about one pixel, and never more than .3 mm, for faces seen almost from the side. The solder of its feet is a little wider than the box, and the print on it lies a hair above. */
const OWN = `float own(vec3 p){ vec3 s = min(.02 + fwidth(p) * .75, .3); s.xz += .45 * step(p.y, 1.95); vec3 d = step(uPickA.xyz - s, p) * step(p, uPickB.xyz + s + vec3(0., .05, 0.)); return d.x * d.y * d.z; }`;
/** The chosen part alone, as a flat shape: the light along its outline is found with it. */
export const SHAPE = `#version 300 es
precision highp float; in vec3 vP; uniform vec4 uPickA, uPickB; out vec4 o; ${OWN} void main(){ if (own(vP) < .5) discard; o = vec4(1.); }`;

export interface Lamp { p: number[]; u: number[]; v: number[]; d: number[]; l: number[]; size: number[]; disk: number; spread: number }
const f = (v: number) => { const s = v.toPrecision(9); return /[.e]/.test(s) ? s : s + '.'; }, v3 = (v: number[]) => `vec3(${v.map(f).join(', ')})`;
/** The lamps never move, so they are written into the program, one after the other. Loops over lists of them kept a small GPU busy with looking things up. */
export const FS = (kind: 'flat' | 'top' | 'bottom' | 'print' | 'glass', lamps: Lamp[]) => `#version 300 es
precision highp float; in vec3 vP, vN, vL; in vec4 vS; in vec2 vU; in float vO, vF; flat in vec3 vC; flat in vec2 vM; out vec4 o;
uniform vec3 uEye; uniform vec4 uPlan, uPickA, uPickB; uniform vec2 uReach; uniform vec4 uTone; uniform float uMax;
uniform vec4 uFit, uPale; uniform vec3 uFill, uKeyC; uniform float uMute;       // on a pale ground: light from everywhere, and what the other parts fade towards while one is picked
uniform sampler2D uPic, uGroove, uShade, uRoom, uTab, uSeen, uShape; uniform vec3 uRim; ${lamps.map((_, i) => `float see${i};`).join(' ')} uniform vec2 uAir;       // brightest of the room, mean light on the board
/** The studio around it, in four grades of softness, log coded. */
vec3 around(vec3 d, float rough){
  vec2 u = vec2(atan(d.z, d.x) / 6.2831853 + .5, acos(clamp(d.y, -1., 1.)) / 3.14159265); float g = clamp(rough < .12 ? rough / .12 : rough < .3 ? 1. + (rough - .12) / .18 : 2. + (rough - .3) / .3, 0., 3.), a = floor(g); u.y = clamp(u.y, .008, .992);
  vec3 k = mix(textureLod(uRoom, vec2(u.x, (u.y + a) / 4.), 0.).rgb, textureLod(uRoom, vec2(u.x, (u.y + min(a + 1., 3.)) / 4.), 0.).rgb, g - a); return (exp2(k * log2(1. + uAir.x * 64.)) - 1.) / 64.;
}
/** One point of a lamp, seen in the surface: the share that keeps the colour of the metal, and the white share at a flat angle. */
vec2 point(vec3 L, vec3 D, float k0, float k1, vec3 N, vec3 V, float a2, float nv, float gv){
  float d2 = dot(L, L); L *= inversesqrt(d2); float nl = dot(N, L), c = -dot(L, D); if (nl <= 0. || c <= .02) return vec2(0.);
  float at = k0 > 0. ? max(k0 - k1 * sqrt(max(1. - c * c, 0.)) / c, 0.) : 1.; vec3 H = normalize(L + V); float nh = dot(N, H), q = nh * nh * (a2 - 1.) + 1., w = 1. - max(dot(V, H), 0.), w2 = w * w;
  float e = a2 / (q * q * (nl * gv + nv * sqrt(nl * nl * (1. - a2) + a2))) * nl * c * at / d2; return vec2(e, e * w2 * w2 * w);
}
float edge(float a, float w){ a *= 1.2 / w; return .5 + .5 * a / sqrt(1. + a * a); }                      // a soft step
/** The lights as they look in a surface of this roughness: rectangles with softened borders, at their real place. */
vec3 mirrored(vec3 P, vec3 R, float rough){
  vec3 s = vec3(0.); float cone = .012 + rough * rough * 1.15;
  ${lamps.map((l, i) => { const [w, h] = l.size, wide = l.spread > 3, D = v3(l.d), at = v3(l.p), U = v3(l.u), V = v3(l.v); return `{ float c = -dot(R, ${D}), away = dot(P - ${at}, ${D}), t = away / c; if (see${i} > 0. && c >= .02 && t >= 0.) {
    vec3 q = P + R * t - ${at}; vec2 a = vec2(dot(q, ${U}), dot(q, ${V})), w = vec2(cone * t) / vec2(1., max(c, .25)); float cov = ${l.disk > .5 ? `edge(${f(w / 2)} - length(a), w.x) * min(1., ${f(w * w / 4)} / (w.x * w.x * .6 + ${f(w * w / 4 * .4)}))` : `(edge(${f(w / 2)} - a.x, w.x) - edge(${f(-w / 2)} - a.x, w.x)) * (edge(${f(h / 2)} - a.y, w.y) - edge(${f(-h / 2)} - a.y, w.y))`};
    ${wide ? '' : `vec3 near = normalize(${at} + ${U} * clamp(a.x, ${f(-w / 2)}, ${f(w / 2)}) + ${V} * clamp(a.y, ${f(-h / 2)}, ${f(h / 2)}) - P); float cn = max(-dot(near, ${D}), .02), ta = sqrt(max(1. - cn * cn, 0.)) / cn; cov *= max(${f(Math.tan(l.spread / 2))} - ta, 0.) * ${f(1 / (Math.tan(l.spread / 2) - l.spread / 2))};`}
    s += ${v3(l.l)} * (cov * see${i}); } }`; }).join('\n  ')}
  return s;
}
/** The same lights in a rougher surface, added up from points on each of them (GGX). */
vec3 sheen(vec3 P, vec3 N, vec3 V, vec3 F0, float rough){
  float a = max(rough * rough, .02), a2 = a * a, nv = max(dot(N, V), .02), gv = sqrt(nv * nv * (1. - a2) + a2); vec3 s = vec3(0.);
  ${lamps.map((l, i) => {
    const X = i < 3 ? 2 : kind === 'top' ? 6 : 3, Y = i < 3 ? 2 : 1, area = l.size[0] * l.size[1] * (l.disk > .5 ? .785 : 1), wide = l.spread > 3, T = Math.tan(l.spread / 2), k = 1 / (T - Math.atan(T)), pts: string[] = [];
    for (let x = 0; x < X; x++) for (let y = 0; y < Y; y++) { const g = l.disk > .5 ? .84 : 1, hx = ((x + .5) / X - .5) * g * l.size[0], hy = ((y + .5) / Y - .5) * g * l.size[1]; pts.push(v3(l.p.map((q, j) => q + l.u[j] * hx + l.v[j] * hy))); }
    return `if (see${i} >= .01) { vec2 sum = vec2(0.); ${pts.map((q) => `sum += point(${q} - P, ${v3(l.d)}, ${wide ? '0., 1.' : `${f(T * k)}, ${f(k)}`}, N, V, a2, nv, gv);`).join(' ')} s += ${v3(l.l.map((q) => q * area / (X * Y) * .5 / 3.14159))} * see${i} * (F0 * sum.x + (1. - F0) * sum.y); }`;
  }).join('\n  ')}
  return s;
}
/** Blender's own view transform of the render (AgX, high contrast), as a table: tools/pcb/tone.py. */
vec3 agx(vec3 c){ vec3 k = clamp((log2(max(c, 1e-6)) + 11.) / 17., 0., 1.) * 31.; float b = min(floor(k.b), 30.); vec2 u = vec2(k.r + .5, k.g + .5) / vec2(1024., 32.); return mix(textureLod(uTab, u + vec2(b / 32., 0.), 0.).rgb, textureLod(uTab, u + vec2((b + 1.) / 32., 0.), 0.).rgb, k.b - b); }
${OWN}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 N = normalize(vN), P = vP * .001, V = normalize(uEye - P), base = vC, E = vL; float rough = vM.x, metal = vM.y, a = 1.; vec4 sn = vS; float open = vO, spec = .04;
  ${kind === 'flat' || kind === 'print' ? 'if (dot(N, V) < 0. && vM.y > .5) N = -N;' : ''}
  ${kind === 'top' ? `vec2 u = vP.xz * uPlan.xz + uPlan.yw; base = pow(texture(uPic, u).rgb, vec3(2.2)); base = mix(base, vec3(dot(base, vec3(.33))), .10); base = mix(base, vec3(dot(base, vec3(.33))), uMute); vec3 g = texture(uGroove, u).xyz * 2. - 1.; N = normalize(vec3(g.x * .9, 1., -g.y * .9)); rough = uFit.x; metal = 0.; spec = uFit.y; sn = vec4(texture(uSeen, vP.xz / vec2(130., 100.)).rgb, 1.); vec3 s = texture(uShade, vP.xz / vec2(130., 100.)).rgb; E = s * s * uMax; open = clamp(dot(E, vec3(.33)) / (uAir.y * .8), .12, 1.);` : ''}
  ${kind === 'bottom' ? 'vec2 u = vP.xz * uPlan.xz + uPlan.yw; vec4 t = texture(uPic, u); base = pow(t.rgb, vec3(2.2)); metal = clamp(t.a * 2. - 1., 0., 1.) * .3; rough = .38; E = mix(vec3(uAir.y * .8), E, .3); open = max(open, .6);' : ''}
  ${kind === 'print' ? 'vec4 t = texture(uPic, vU); base = pow(t.rgb, vec3(2.2)); a = t.a; if (a < .01) discard;' : ''}
  ${kind === 'glass' ? 'a = .16; base = vec3(.9); spec = .09; rough = .12; metal = 0.;' : ''}
  ${['sn.w', 'vF', 'sn.z', 'sn.x', 'sn.y'].slice(0, lamps.length).map((q, i) => `see${i} = ${q};`).join(' ')}
  float nv = clamp(dot(N, V), .001, 1.); vec3 F0 = mix(vec3(spec), base, metal), F = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - nv, 5.), R = reflect(-V, N);
  // what else there is to mirror: a faint room above, the lit board below
  vec3 room = mix(vec3(.40, .19, .10) * uAir.y * .3183 * uFit.z, around(R, rough), smoothstep(-.10, .10, N.y < -.5 ? 1. : R.y));
  // no lamp stands under the board in the render: a soft one is added there, so the soldered side can be read. Only what looks down gets any of it
  ${kind === 'top' ? '' : `if (N.y < 0.) { float below = smoothstep(.0, .5, -N.y); room += below * vec3(.52, .50, .48) * (.12 + .88 * smoothstep(-.2, .9, dot(R, vec3(-.31, -.80, .51)))) * smoothstep(-.1, .3, -V.y); open = mix(open, 1., below * .7); }`}
  vec3 c = base * (1. - metal) * (E * uKeyC + uFill * uAir.y * mix(.35, 1., open)) * .3183 + ((rough > .22 ? sheen(P, N, V, F0, rough) : mirrored(P, R, rough) * F) + room * F * mix(.25, 1., open));
  ${kind === 'glass' ? 'a = clamp(a + dot(F, vec3(.33)) * 1.2, 0., 1.);' : ''}
    c += uFit.w * F;
  ${kind === 'top' ? '' : `vec3 out_ = max(abs(vP - vec3(65., 10., 50.)) - vec3(65., 60., 50.), 0.); a *= 1. - smoothstep(uReach.x, uReach.y, length(out_));`}      // the leads end in the dark
  c = agx(c * uTone.x); float g_ = dot(c, vec3(.3, .6, .1)); c = clamp(g_ + (c - g_) * uTone.z, 0., 1.);
  // the part that was asked about stands out a little
  if (uPale.a > 0. && uPickA.w > 0.) { vec3 d = step(uPickA.xyz, vP) * step(vP, uPickB.xyz); float in_ = d.x * d.y * d.z; c = mix(c * mix(1., .85, uPickA.w), c * mix(1., 1.10, uPickA.w), in_); c = mix(c, mix(mix(c, vec3(dot(c, vec3(.3, .6, .1))), .35), uPale.rgb, .44), uPale.a * uPickA.w * (1. - in_ * step(1.75, vP.y))); }      // in the light theme the others lose their colour
  // in the dark theme they lose half of it and go down towards the black page (uPickB.w). The part keeps its own, a little brighter, less so where it is nearly white, and nothing gets fully white that was not. Never the board under it, but its own solder
  if (uPale.a == 0. && uPickB.w > 0.) {
    float in_ = ${kind === 'top' || kind === 'bottom' ? '0.' : 'own(vP) * uPickA.w'}, off = max(uPickB.w - in_, 0.), m = max(c.r, max(c.g, c.b));
    c = mix(c, vec3(dot(c, vec3(.3, .6, .1))), ${f(boardDusk[0])} * off) * mix(1., ${f(boardDusk[1])}, off);
    ${kind === 'top' || kind === 'bottom' ? '' : `if (in_ > 0.) {
      c *= min(1. + ${f(boardDusk[2])} * in_ * (1. - m * m * m), max(1., .98 / max(m, .01)));
      // a thin soft light along the outline, more from above: how much of the near surroundings is not the part
      if (uRim.x > 0.) { float r = 0.; ${Array.from({ length: 12 }, (_, i) => { const a = (i + .5) / 12 * 2 * Math.PI, y = Math.sin(a), k = i % 2 ? 1 : .55; return `r += ${f((.62 + .38 * y) / 12 * 2)} * (1. - textureLod(uShape, (gl_FragCoord.xy + vec2(${f(Math.cos(a) * k)}, ${f(y * k)}) * uRim.x) * uRim.yz, 0.).r);`; }).join(' ')} c += (1. - c) * vec3(.80, .86, .95) * min(r, 1.) * ${f(boardDusk[3])} * in_; }
    }`}
  }
  o = vec4((c + (hash(gl_FragCoord.xy) - .5) / 255.) * a, a);
}`;
