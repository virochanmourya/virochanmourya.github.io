// All geometry is drawn as exact area coverage: a fragment asks how much of its own footprint the rectangle covers.
// Coverage adds up, so shared edges leave no seam and nothing needs multisampling.

export const RECT_VS = `#version 300 es
layout(location=0) in uvec4 aRect;
uniform mat4 uVP; uniform vec2 uOrigin; uniform float uZ; uniform float uGrow;
out vec2 vP; flat out vec4 vR;
void main(){
  vec4 r = vec4(aRect);
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vP = mix(r.xy - uGrow, r.zw + uGrow, c);
  vR = r;
  gl_Position = uVP * vec4(vP + uOrigin, uZ, 1.0);
}`;

export const RECT_FS = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vR; out vec4 o;
void main(){
  vec2 f = fwidth(vP);
  vec2 c = clamp((min(vP + .5*f, vR.zw) - max(vP - .5*f, vR.xy)) / f, 0., 1.);
  o = vec4(c.x * c.y);
}`;

export const SLANT_VS = `#version 300 es
layout(location=0) in vec4 aP; layout(location=1) in vec4 aQ;
uniform mat4 uVP; uniform vec2 uOrigin; uniform float uZ; uniform float uGrow;
out vec2 vP; flat out vec4 vA; flat out vec4 vB;
void main(){
  vec4 a = aP + uOrigin.xyxy, b = aQ + uOrigin.xyxy;
  vec2 lo = min(min(a.xy, a.zw), min(b.xy, b.zw)) - uGrow, hi = max(max(a.xy, a.zw), max(b.xy, b.zw)) + uGrow;
  vP = mix(lo, hi, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  vA = a; vB = b;
  gl_Position = uVP * vec4(vP, uZ, 1.0);
}`;

export const SLANT_FS = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vA; flat in vec4 vB; out vec4 o;
float edge(vec2 a, vec2 b, float s, float w){ vec2 d = b - a; float l = length(d); return l < .5 ? 1. : clamp(s * (d.x*(vP.y-a.y) - d.y*(vP.x-a.x)) / l / w + .5, 0., 1.); }
void main(){
  float w = max(fwidth(vP.x), fwidth(vP.y));
  vec2 d1 = vB.xy - vA.xy, d2 = vB.zw - vA.zw;
  float s = sign(d1.x*d2.y - d1.y*d2.x);
  o = vec4(edge(vA.xy, vA.zw, s, w) * edge(vA.zw, vB.xy, s, w) * edge(vB.xy, vB.zw, s, w) * edge(vB.zw, vA.xy, s, w));
}`;

export const FULL_VS = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

/** The silicon under the layers: one flat face at a time, with the same exact coverage as the rectangles, so faces meet without a seam. */
export const SLAB_VS = `#version 300 es
uniform mat4 uVP; uniform vec3 uP, uU, uV; uniform vec2 uLen; uniform float uGrow; out vec2 vP; out vec3 vW;
void main(){ vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); vP = mix(vec2(-uGrow), uLen + uGrow, c); vW = uP + uU * vP.x + uV * vP.y; gl_Position = uVP * vec4(vW, 1.); }`;
export const SLAB_FS = `#version 300 es
precision highp float; in vec2 vP; in vec3 vW; uniform vec2 uLen; uniform vec3 uN, uEye, uRight, uUp, uTo; uniform float uLit, uSize; out vec4 o;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 f = fwidth(vP), c = clamp((min(vP + .5*f, uLen) - max(vP - .5*f, 0.)) / f, 0., 1.); float cov = c.x * c.y;
  // ground silicon: grey, a broad soft shine from a lamp above the left shoulder, and brighter where it is seen at a flat angle
  vec3 V = normalize(uEye - vW), L = normalize(uRight * -.42 + uUp * .62 + uTo * .66), H = normalize(L + V);
  float nl = max(dot(uN, L), 0.), nh = max(dot(uN, H), 0.), nv = max(dot(uN, V), 0.), across = dot(vW, uRight * -.5 + uUp * .7) / uSize;
  vec3 col = vec3(.150, .163, .185) * (.52 + .9 * nl * (1. + .55 * across)) + vec3(.16, .175, .2) * pow(nh, 14.) + vec3(.11, .125, .15) * pow(1. - nv, 4.);
  // the sawn edge catches a thin line of light
  vec2 e = min(vP, uLen - vP) / max(f, 1e-6); col += vec3(.10, .11, .125) * (1. - smoothstep(.0, 1.6, min(e.x, e.y))) * (.4 + nl);
  o = vec4((col * uLit + (hash(gl_FragCoord.xy) - .5) / 255.) * cov, cov);
}`;

/** 'below': the pulled-apart layers seen from underneath, so the lowest is the nearest. */
export type Mode = 'far' | 'near' | 'both' | 'apart' | 'below';

// layer index, channel in the far masks (or null for cuts), colour group
const FAR_AT: (string | null)[] = ['', 'A.g', 'A.b', null, 'B.r', null, 'B.g', null, 'B.b', null, 'B.a', null, 'C.r', 'A.a'];
const NEAR_AT = (i: number) => `N${i >> 2}.${'rgba'[i & 3]}`;

/**
 * Far away the layers come from full-die masks, close in from polygons drawn this frame. Both give one coverage value
 * per layer, so everything after that is shared: stacking order, light, colours, layer switches.
 * Each layer is read three times: here, a little towards the light (edges), and further away and blurred (shade below).
 *
 * The code is written out layer by layer, one program per situation: loops over arrays are slow on small GPUs.
 */
export function composeShader(mode: Mode): string {
  const far = mode === 'far' || mode === 'both', near = mode === 'near' || mode === 'both', apart = mode === 'apart' || mode === 'below', order = Array.from({ length: 14 }, (_, i) => mode === 'below' ? 13 - i : i);
  const cov = (i: number, k: 0 | 1 | 2) => {
    const f = FAR_AT[i] ? `f${k}${FAR_AT[i]}` : '0.', n = `n${k}${NEAR_AT(i)}`;
    return i === 0 ? '0.' : mode === 'both' ? `mix(${f}, ${n}, uNear)` : near ? n : f;
  };
  const layer = (i: number) => {
    if (i === 0 || (!near && FAR_AT[i] === null)) return '';
    const flare = i === 13 ? '.5 * gloss' : i < 4 ? '.2 * gloss' : [4, 5, 8, 9, 12].includes(i) ? 'flareH' : 'flareV';
    const y = i / 13, body = `mix(${(.34 + .46 * y).toFixed(3)} * mix(1., ${(.9 + .5 * y).toFixed(3)}, uLocal), 1.15, uPart)`;
    const ring = i === 13 ? '1.' : i >= 6 ? 'mix(mix(.3, .2, uPart), 1., inCore)' : 'mix(mix(1., .45, uPart), 1., inCore)';
    const dim = i === 13 ? '.72' : 'mix(mix(.5, .8, uPart), 1., inCore)';
    const read = apart
      ? `vec3 w = uInv[${i}] * vec3(ndc, 1.); vec2 u = (w.xy / w.z + uCentre) / uSize; float in01 = inside(u); if (in01 > 0.) { light(u, ndc);
         float c = texture(uFar${FAR_AT[i]![0]}, u).${FAR_AT[i]![2]} * in01, e = texture(uFar${FAR_AT[i]![0]}, u + dir * uPxUnits / uSize * uLift).${FAR_AT[i]![2]} * in01, k = 0.;`
      : `float c = ${cov(i, 0)}, e = ${cov(i, 1)}, k = ${i < 2 ? '0.' : cov(i, 2)};`;
    // where a layer neither covers, borders nor shades the pixel it changes nothing, so its light is not worked out
    return `if (uAlpha[${i}] > .001) { ${read} if (c + e + k > .002) {
      float al = uAlpha[${i}] * ${ring}, edge = c - e, fl = ${flare} * mix(1., .32, uLocal), a = mix(c, 1. - (1. - c) * (1. - c), uPart) * al, dim = ${dim};
      float shade = 1. - al * (.6 * max(-edge, 0.) + .5 * k * (1. - c)); rgb *= shade;${apart ? ' thru *= shade * (1. - a);' : ''}
      vec3 col = uColor[${i}] * (${body} * (.3 + .95 * fall) + 1.25 * fl * fall) + vec3(1., .96, .9) * fl * fall * .12;
      ${i < 13 ? 'col = mix(mix(vec3(dot(col, vec3(.3, .55, .15))) * vec3(.86, .97, 1.12), col, .22), col, inCore);' : ''}
      rgb = mix(rgb, col * dim, a) + mix(uColor[${i}], vec3(1.), .25) * max(edge, 0.) * al * dim * fall * (.28 + 1.1 * fl); } }${apart ? ' }' : ''}`;
  };
  return `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uFarA, uFarB, uFarC, uNear0, uNear1, uNear2, uNear3;
uniform mat3 uInv[14];           // screen to layer plane, one per layer because each sits at its own height
uniform vec2 uRes, uCentre; uniform float uSize, uNear, uPxUnits, uLift, uCast, uLocal, uRich, uFocusOn, uGlow, uPart, uQuiet, uSpot;
uniform vec3 uColor[14]; uniform float uAlpha[14];
uniform vec3 uLight, uEye;
uniform vec4 uCore, uFocus, uHole, uFrame; uniform vec2 uAt; uniform float uRound;
out vec4 o;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float inside(vec2 u){ vec2 a = step(0., u) * step(u, vec2(1.)); return a.x * a.y; }
vec2 dir; float fall, flareH, flareV, gloss, inCore;
/** Light at one point of one layer. A wire is a tiny ridge: it flares where the half vector is square to it, so the two routing directions light up apart. */
void light(vec2 q, vec2 ndc){
  vec3 P = vec3(mix(q * 2. - 1., (ndc * uFrame.xy + uFrame.zw) * .85, uLocal), 0.);
  vec3 Lv = uLight - P; float d2 = dot(Lv, Lv); Lv /= sqrt(d2);
  vec3 H = normalize(Lv + normalize(uEye - P)); vec2 h = H.xy / H.z; h *= h;
  dir = normalize(Lv.xy + 1e-5); fall = 1. / (.55 + d2 * .42); fall *= pow((.55 + uLight.z * uLight.z * .42) * fall, uSpot);
  vec3 f = exp(-vec3(h.x * 30. + h.y * 2.2, h.y * 30. + h.x * 2.2, (h.x + h.y) * 11.));
  flareH = f.x; flareV = f.y; gloss = f.z;
  // the pad ring is solid metal on every layer: from afar it is kept thinner and darker than the core
  inCore = max(1. - uQuiet, smoothstep(-.006, .006, min(min(q.x - uCore.x, uCore.z - q.x), min(q.y - uCore.y, uCore.w - q.y))));
}
void main(){
  vec2 at = gl_FragCoord.xy - uAt, s = at / uRes, ndc = s * 2. - 1.;
  float away = length(at - uRes * .5) - uRound, alpha = 1.;                // the loupe: a disc with a thin metal rim and a soft shadow around it
  if (uRound > 0.) { if (away > 22.) discard; alpha = clamp(.5 - away, 0., 1.); }
  vec3 g = uInv[4] * vec3(ndc, 1.);
  vec2 q0 = (g.xy / g.z + uCentre) / uSize;               // 0..1 on the die
  vec3 rgb = vec3(0.);
  float cut = 1., thru = 1.;
  ${apart ? '' : `vec2 rim = min(q0, 1. - q0) / max(fwidth(q0), 1e-9); cut = clamp(min(rim.x, rim.y) + .5, 0., 1.);
  light(q0, ndc);`}
  ${far ? `vec2 off = dir * uPxUnits / uSize, qa = q0 + off * uLift, qb = q0 + off * uCast;
  vec4 f0A = texture(uFarA, q0), f1A = texture(uFarA, qa), f2A = texture(uFarA, qb, 1.5);
  vec4 f0B = texture(uFarB, q0), f1B = texture(uFarB, qa), f2B = texture(uFarB, qb, 1.5);
  vec4 f0C = texture(uFarC, q0), f1C = texture(uFarC, qa), f2C = texture(uFarC, qb, 1.5);` : ''}
  ${near ? `vec2 sa = s + dir * uLift / uRes, sb = s + dir * uCast / uRes; float lod = log2(max(uCast * .55, 1.));
  ${[0, 1, 2, 3].map((t) => `vec4 n0N${t} = texture(uNear${t}, s), n1N${t} = texture(uNear${t}, sa), n2N${t} = uRich > 0. ? textureLod(uNear${t}, sb, lod) * uRich : vec4(0.);`).join('\n  ')}` : ''}
  ${order.map(layer).join('\n  ')}
  if (uFocusOn > 0.) {
    vec2 d = max(uFocus.xy - q0, q0 - uFocus.zw), h = max(uHole.xy - q0, q0 - uHole.zw); float e = max(d.x, d.y); if (uHole.z > 0.) e = max(e, -max(h.x, h.y));
    rgb *= mix(1.12, .3, smoothstep(-.0015, .0015, e)) * uFocusOn + 1. - uFocusOn;
  }
  rgb *= uGlow * cut;
  float m = max(rgb.r, max(rgb.g, rgb.b)); rgb *= m > .75 ? (.75 + (1. - exp(-(m - .75) * 2.2)) * .25) / m : 1.;   // roll off highlights, keep the hue
  rgb += (hash(gl_FragCoord.xy) - .5) / 255.;
  if (uRound > 0.) {
    float rim = clamp(1.6 - abs(away + 1.6), 0., 1.), up = .55 + .45 * normalize(at - uRes * .5 + 1e-4).y;
    rgb *= mix(.35, 1., smoothstep(0., 16., -away)); rgb = mix(rgb, vec3(.82, .84, .87) * up, rim);
    o = vec4(rgb * alpha, max(alpha, .6 * exp(-max(away, 0.) * .16) * step(0., away)));
  } else o = vec4(rgb, ${apart ? '1. - thru' : 'cut'});     // what is left open shows the silicon
}`;
}
