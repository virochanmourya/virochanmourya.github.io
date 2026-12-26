import { CHIP, CRISP, HAZE as MIST, RIG, SRGB } from '../theme/scene';
const vec3 = (c: number[]) => `vec3(${c.map((v) => v.toFixed(5)).join(', ')})`;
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
/** What ground and sawn silicon looks like. `u`: place on the face, um. Shared by the chip and by the cut-out under the cells. */
export const SILICON_GLSL = `
float sHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(sHash(i), sHash(i+vec2(1,0)), f.x), mix(sHash(i+vec2(0,1)), sHash(i+vec2(1,1)), f.x), f.y); }
/** The metal stack seen from its edge: a few bright lines with dark oxide between them. h: 0 at the silicon, 1 at the very top. w: pixels per band. */
vec3 stackEdge(float h, float w){
  float n = h * 5., line = smoothstep(.5, .38, abs(fract(n) - .5) * 1.25), k = floor(n);
  vec3 tint = k < 1. ? vec3(.40,.55,.85) : k < 2. ? vec3(.58,.72,.40) : k < 3. ? vec3(.36,.68,.68) : k < 4. ? vec3(.86,.68,.36) : vec3(.93,.84,.58);
  return mix(vec3(.60,.61,.57), mix(vec3(.10,.115,.13), tint, line), smoothstep(1.2, 3., w));       // too thin to tell apart: their average
}
/** Side: dark and smooth, with fine lines along the cut and a few small chips. x along the edge, y down from the top. */
vec3 sawn(vec2 u, float nl, float sheen, float fine){
  float lines = (sNoise(vec2(u.x * .012, u.y * 1.7)) - .5) * .5 + (sNoise(vec2(u.x * .05, u.y * 4.3 + 9.)) - .5) * .5;
  float soft = .5 + .5 * sNoise(vec2(u.x * .004 + 3., u.y * .02));
  return vec3(.040, .045, .054) * (.8 + .7 * nl) + vec3(.46, .505, .57) * sheen * (.55 + .45 * soft) * (1. + lines * 1.5 * fine) + vec3(.012, .013, .015) * lines * fine;
}
/** Back: grey, polished, with the faint arcs the grinding wheel leaves. They light up where they lie square to the lamp. d: across the marks. */
vec3 ground(vec2 u, vec2 half_, float shine, float px, float nl){
  vec2 c = u - vec2(-2300., 3100.); float r = length(c), a = atan(c.y, c.x);
  float m1 = sNoise(vec2(r * .11, a * 9.)), m2 = sNoise(vec2(r * .33 + 40., a * 23.)), marks = (m1 - .5) * smoothstep(9., 3., px) + (m2 - .5) * .8 * smoothstep(3.4, 1.2, px);
  vec2 t = c / r; float across = dot(t, half_), glint = exp(-across * across * 26.);
  return vec3(.185, .197, .215) * (.72 + .6 * nl) * (1. + .22 * marks) + vec3(.42, .455, .50) * (shine * (.6 + .6 * marks) + glint * .26 * (.55 + 1.5 * marks));
}`;
export const SLAB_FS = (light: boolean, pool = false) => pool ? SLAB_POOL : light ? SLAB_LIGHT : `#version 300 es
precision highp float; in vec2 vP; in vec3 vW; uniform vec2 uLen; uniform vec3 uN, uEye, uRight, uUp, uTo; uniform float uLit, uSize, uStack, uSolid; out vec4 o;
${SILICON_GLSL}
void main(){
  vec2 f = fwidth(vP), c = clamp((min(vP + .5*f, uLen) - max(vP - .5*f, 0.)) / f, 0., 1.); float cov = c.x * c.y; if (cov <= 0.) discard;
  vec3 V = normalize(uEye - vW), L = normalize(uRight * -.46 + uUp * .60 + uTo * .66), H = normalize(L + V);
  float nl = max(dot(uN, L), 0.), nh = max(dot(uN, H), 0.), nv = max(dot(uN, V), 0.); vec3 col; vec2 u = vP / 200., px = f / 200., e = min(vP, uLen - vP) / max(f, 1e-6);
  // a long softbox above, mirrored in the smooth faces: bright where the mirrored ray climbs towards it
  vec3 R = reflect(-V, uN); float climb = dot(R, uUp), sideways = dot(R, uRight);
  if (abs(uN.z) < .5) {
    float down = uLen.y / 200. - u.y, sheen = smoothstep(-.35, .75, climb) * (.30 + .45 * smoothstep(.9, -.5, sideways)) * (.35 + .65 * pow(1. - nv, 2.)) * smoothstep(1.15, .1, down / (uLen.y / 200.)) + .05;
    col = sawn(vec2(u.x, down), nl, sheen, smoothstep(5., 1., px.y));
    float T = uStack, w = T / px.y / 5., seam = smoothstep(-.5, .5, (T - down) / max(px.y, 1e-6)); col = mix(col, stackEdge(clamp(1. - down / T, 0., 1.), w) * (.62 + .7 * nl + .25 * smoothstep(0., .8, climb)), seam);
    col += vec3(.16, .175, .20) * (1. - smoothstep(0., 1.1, e.x)) * (.35 + nl) + vec3(.13, .14, .16) * (1. - smoothstep(0., 1., vP.y / max(f.y, 1e-6))) * (.3 + nl);      // the corners, one pixel
  } else {
    float shine = pow(nh, 60.) * .9 + pow(nh, 9.) * .22 + .20 * smoothstep(.1, .95, climb); vec2 h = H.xy / max(length(H.xy), 1e-4) * min(1., length(H.xy) * 3.);
    col = uN.z > 0. ? vec3(.042, .047, .055) + vec3(.10, .11, .13) * shine : ground(u - 1000.5, h, shine, max(px.x, px.y), nl);
    col += vec3(.20, .215, .24) * (1. - smoothstep(0., 1.1, min(e.x, e.y))) * (.35 + .6 * nl);
  }
  o = vec4((col * uLit + (sHash(gl_FragCoord.xy) - .5) / 255.) * cov, cov) * uSolid;
}`;

/** The same body in the studio of the light theme: blue-black, the key light on the side it reaches, the fill on the other, bright edges. In linear light. */
const SLAB_LIGHT = `#version 300 es
precision highp float; in vec2 vP; in vec3 vW; uniform vec2 uLen; uniform vec3 uN, uEye, uRight, uUp, uTo, uKeyAt, uFillAt; uniform float uLit, uSize, uStack, uSolid; out vec4 o;
${SILICON_GLSL}
${SRGB}
void main(){
  vec2 f = fwidth(vP), c = clamp((min(vP + .5*f, uLen) - max(vP - .5*f, 0.)) / f, 0., 1.); float cov = c.x * c.y; if (cov <= 0.) discard;
  vec3 V = normalize(uEye - vW), H = normalize(uKeyAt + V), R = reflect(-V, uN), col; float key = max(dot(uN, uKeyAt), 0.), fill = max(dot(uN, uFillAt), 0.), nv = max(dot(uN, V), 0.); vec2 u = vP / 200., px = f / 200., e = min(vP, uLen - vP) / max(f, 1e-6);
  vec3 light = WARM * (key * 1.5) + COOL * (fill * .55) + .30;
  if (abs(uN.z) < .5) {
    float down = uLen.y / 200. - u.y, T = uStack, w = T / px.y / 5., seam = smoothstep(-.5, .5, (T - down) / max(px.y, 1e-6)), lines = ((sNoise(vec2(u.x * .012, u.y * 1.7)) - .5) + (sNoise(vec2(u.x * .05, u.y * 4.3 + 9.)) - .5)) * smoothstep(5., 1., px.y);
    col = SIDE * light * (1. + .35 * lines) + light * .035 * smoothstep(1., .0, down / (uLen.y / 200.)) + .05 * pow(1. - nv, 4.);
    vec3 rows = stackEdge(clamp(1. - down / T, 0., 1.), w); col = mix(col, rows * rows * light * .8, seam);
    col += EDGE * light * (.55 * (1. - smoothstep(0., 1.1, e.x)) + .22 * (1. - smoothstep(0., 1., vP.y / max(f.y, 1e-6))));
  } else {
    float shine = pow(max(dot(uN, H), 0.), 9.) * .10; vec2 k = u - vec2(-2300., 3100.); float marks = (sNoise(vec2(length(k) * .11, atan(k.y, k.x) * 9.)) - .5) * smoothstep(9., 3., max(px.x, px.y));
    col = (uN.z > 0. ? SIDE * .8 : UNDER * (1. + .3 * marks)) * light + WARM * shine * (1. + marks) + EDGE * light * .5 * (1. - smoothstep(0., 1.1, min(e.x, e.y)));
  }
  o = vec4((srgb(col * uLit) + (sHash(gl_FragCoord.xy) - .5) / 255.) * cov, cov) * uSolid;
}`.replace(/WARM/g, vec3(RIG.warm)).replace(/COOL/g, vec3(RIG.cool)).replace(/SIDE/g, CHIP.side).replace(/UNDER/g, CHIP.under).replace(/EDGE/g, CHIP.edge);

/** The same where someone has flown to: the dark theme shows next to nothing of the body against its black page, so here it all but goes over into the pale one. */
const SLAB_POOL = SLAB_LIGHT.replace('uSolid; out', 'uSolid, uHaze; out').replace('srgb(col * uLit)', `mix(${MIST.page}, srgb(col * uLit), 1. - ${(1 - MIST.side).toFixed(3)} * uHaze)`);

/** 'below': the pulled-apart layers seen from underneath, so the lowest is the nearest. */
export type Mode = 'far' | 'near' | 'both' | 'apart' | 'below' | 'lens';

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
/** A colour as it looks outside the core: nearly grey, a little cold. */
export const DULL = (c: ArrayLike<number>) => { const g = c[0] * .3 + c[1] * .55 + c[2] * .15; return [.86, .97, 1.12].map((k, i) => g * k * .78 + c[i] * .22); };
export const DULL_DAY = (c: ArrayLike<number>) => { const g = c[0] * .3 + c[1] * .55 + c[2] * .15; return [.74, .95, 1.28].map((k, i) => g * k * .50 + c[i] * .14); };
/** Brightness of each layer's metal, for a zoom and a gap. */
export const BODY = (local: number, part: number) => Float32Array.from({ length: 14 }, (_, i) => { const y = i / 13, a = +(.34 + .46 * y).toFixed(3) * (1 + (+(.9 + .5 * y).toFixed(3) - 1) * local); return a + (1.15 - a) * part; });
/** Outside the core: low layers, high layers, brightness. Then how far a flare stands out. */
export const SOFT = (local: number, part: number): [number, number, number, number] => [1 - .55 * part, .3 - .1 * part, .5 + .3 * part, 1 - .68 * local];
/** What is the same all over the picture of a flown view: the light in the middle of the pool, and 1 / how bright the dark theme shows the metal there (`shown` below, with the full flare). `z`: how high the light stands. */
export function POOL(z: number, glow: number, local: number, part: number): [number, number] {
  const top = 1 / (.55 + z * z * .42), m = MIST.shine * glow * (BODY(local, part)[8] * (.3 + .95 * top) + 1.25 * SOFT(local, part)[3] * top);
  return [top, 1 / (m > .75 ? .75 + (1 - Math.exp(-(m - .75) * 2.2)) * .25 : m)];
}
/** In the crisp light theme less white lies over the wires where the light falls (CRISP). */
const HAZE = (crisp: boolean) => crisp ? ` * (1. - ${CRISP.haze.toFixed(3)} * inCore)` : '';
const WHITE = (day: boolean) => day ? CHIP.white : `mix(vec3(${DULL([1, .96, .9]).map((v) => v.toFixed(6)).join(', ')}), vec3(1., .96, .9), inCore)`;
/** `crisp` and `pool` (only by day) are programs of their own and not switches inside one: so phones, and every view nobody has flown to, run exactly the text they always did.
 *  `pool`: flown to a part of the chip. The dark theme shows the metal in a pool of light and lets it sink into the black page. Here it stays fully lit, and sinks into the pale page by the same amount (`seen`). */
export function composeShader(mode: Mode, day = false, crisp = false, pool = false): string {
  const far = mode === 'far' || mode === 'both', lens = mode === 'lens', near = mode === 'near' || mode === 'both' || lens, apart = mode === 'apart' || mode === 'below', order = Array.from({ length: 14 }, (_, i) => mode === 'below' ? 13 - i : i);
  const cov = (i: number, k: 0 | 1 | 2) => {
    const f = FAR_AT[i] ? `f${k}${FAR_AT[i]}` : '0.', n = `n${k}${NEAR_AT(i)}`;
    return i === 0 ? '0.' : near ? n : f;
  };
  const layer = (i: number) => {
    if (i === 0 || (!near && FAR_AT[i] === null)) return '';
    const flare = i === 13 ? '.5 * flareG' : i < 4 ? '.2 * flareG' : [4, 5, 8, 9, 12].includes(i) ? 'flareH' : 'flareV', ring = i === 13 ? '1.' : i >= 6 ? 'ringHigh' : 'ringLow', dim = i === 13 ? '.72' : 'dim';
    const read = apart
      ? `vec3 w = uInv[${i}] * vec3(ndc, 1.); vec2 u = (w.xy / w.z + uCentre) / uSize; float in01 = inside(u); if (in01 > 0.) { light(u, ndc);
         float c = texture(uFar${FAR_AT[i]![0]}, u).${FAR_AT[i]![2]} * in01, e = texture(uFar${FAR_AT[i]![0]}, u + dir * uPxUnits / uSize * uLift).${FAR_AT[i]![2]} * in01, k = 0.;`
      : `float c = ${cov(i, 0)}, e = ${cov(i, 1)}, k = ${i < 2 ? '0.' : cov(i, 2)};${lens && i > 3 ? ` c *= smoothstep(-.004, .004, s.x * 2. - 1. - uStep[${i}]); e *= smoothstep(-.004, .004, sa.x * 2. - 1. - uStep[${i}]); k *= smoothstep(-.05, .05, sb.x * 2. - 1. - uStep[${i}]);` : ''}`;
    // where a layer neither covers, borders nor shades the pixel it changes nothing, so its light is not worked out
    // `t`: what is left of everything below. White light is the same for all layers, so it is carried along as one number (`pale`: greyed with the metal, `plain`), but pulled apart each layer has its own
    return `if (uAlpha[${i}] > .001) { ${read} if (c + e + k > .002) {
      float al = uAlpha[${i}] * ${ring}, edge = c - e, fl = ${flare}, a = ${apart ? 'mix(c, 1. - (1. - c) * (1. - c), uPart)' : 'c'} * al, shade = 1. - al * (.6 * max(-edge, 0.) + .5 * k * (1. - c)), t = shade - shade * a, m = a * ${dim}, on = m * (uBody[${i}] * lamp + fl), rim = max(edge, 0.) * al * ${dim} * (.28 * fall + .88 * fl);
      ${i === 13 ? `rgb = rgb * t + uColor[13] * (on + .75 * rim) + vec3(1., .96, .9) * (m * .096 * fl); pale *= t;` : `rgb = rgb * t + uColor[${i}] * (on * inCore + .75 * rim) + uDull[${i}] * (on - on * inCore); ${apart ? `rgb += ${WHITE(day)} * (m * .096 * fl)${HAZE(crisp)};` : 'pale = pale * t + m * .096 * fl;'}`} plain = plain * t + .25 * rim;${apart ? ' thru *= t;' : ''} } }${apart ? ' }' : ''}`;
  };
  // Each mask is read just before the first layer that needs it, and only if one of its layers is on. Read all together at the top they fill
  // the registers of a small GPU, which then has to run the whole program at half its width.
  const had = new Set<string>(), any = (l: number[]) => l.map((i) => `uAlpha[${i}]`).reduce((x, y) => `max(${x}, ${y})`), fill = (v: string, on: number[], code: string) => `vec4 ${[0, 1, 2].map((k) => v.replace('#', String(k)) + ' = vec4(0.)').join(', ')}; if (${any(on)} > .001) { ${code} }\n  `;
  const farAt = (f: string, k: number) => `texture(uFar${f}, ${['q0', 'qa', 'qb, 1.5'][k]})`, nearAt = (t: number, k: number) => ['texture(uNear#, s)', 'texture(uNear#, sa)', '(uRich > 0. ? textureLod(uNear#, sb, lod) * uRich : vec4(0.))'][k].replace('#', String(t));
  const reads = (i: number) => {
    const t = i >> 2, f = FAR_AT[i]?.[0], key = near ? `N${t}` : f; if (apart || !i || !key || had.has(key)) return ''; had.add(key);
    const four = [0, 1, 2, 3].map((k) => t * 4 + k).filter((k) => k && k < 14);
    if (mode !== 'both') return near ? fill('n#' + key, four, [0, 1, 2].map((k) => `n${k}${key} = ${nearAt(t, k)};`).join(' ')) : fill('f#' + key, FAR_AT.flatMap((q, k) => (q?.[0] === key ? [k] : [])), [0, 1, 2].map((k) => `f${k}${key} = ${farAt(key, k)};`).join(' '));
    // both at once: the four layers of a near mask, faded over from the far ones on the spot
    const from = [...new Set(four.flatMap((k) => (FAR_AT[k] ? [FAR_AT[k]![0]] : [])))], pick = [0, 1, 2, 3].map((c) => { const q = t * 4 + c, w = q ? FAR_AT[q] : null; return w ? `g${w}` : '0.'; }).join(', ');
    return fill('n#' + key, four, [0, 1, 2].map((k) => `{ vec4 ${from.map((q) => `g${q} = ${farAt(q, k)}`).join(', ')}; n${k}${key} = mix(vec4(${pick}), ${nearAt(t, k)}, uNear); }`).join(' '));
  };
  return `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uFarA, uFarB, uFarC, uNear0, uNear1, uNear2, uNear3;
uniform mat3 uInv[14];           // screen to layer plane, one per layer because each sits at its own height
uniform vec2 uRes, uCentre; uniform float uSize, uNear, uPxUnits, uLift, uCast, uLocal, uRich, uFocusOn, uGlow, uPart, uQuiet, uSpot, uBed, uSolid;
uniform vec3 uColor[14], uDull[14]; uniform float uAlpha[14], uBody[14]; uniform vec4 uSoft;      // uBody, uSoft: what depends on the zoom and on the gap, worked out once and not for every pixel
uniform vec3 uLight, uEye;
uniform vec4 uCore, uFocus, uHole, uFrame; uniform vec2 uAt; uniform float uRound, uFade;${lens ? '\nuniform float uStep[14];     // across the lens each layer begins at its own place: a cutaway in steps, lowest layer on the left' : ''}
out vec4 o;${day ? '\nuniform vec4 uKey; uniform vec2 uSide;' : ''}${pool ? `
uniform float uHaze, uClear, uPool, uTop, uMost; float seen;      // uTop: the light in the middle of the pool. uMost: 1 / what shown() gives there (POOL)
/** How bright the dark theme shows metal of a middle layer under this much light, with its soft limit at the top. */
float shown(float fall, float flare){ float m = ${MIST.shine.toFixed(3)} * uGlow * (uBody[8] * (.3 + .95 * fall) + 1.25 * uSoft.w * fall * flare); return m > .75 ? .75 + (1. - exp(-(m - .75) * 2.2)) * .25 : m; }` : ''}${crisp ? `
vec3 crisp(vec3 c, float k){ c = mix(vec3(dot(c, vec3(.213, .715, .072))), c, 1. + ${CRISP.colour.toFixed(3)} * k); return max(((c - .5) * (1. + ${CRISP.contrast.toFixed(3)} * k) + .5) * (1. + ${CRISP.light.toFixed(3)} * k), 0.); }` : ''}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float inside(vec2 u){ vec2 a = step(0., u) * step(u, vec2(1.)); return a.x * a.y; }
vec2 dir; float fall, flareH, flareV, flareG, gloss, inCore, ringLow, ringHigh, dim, lamp;
/** Light at one point of one layer. A wire is a tiny ridge: it flares where the half vector is square to it, so the two routing directions light up apart. */
void light(vec2 q, vec2 ndc){
  vec3 P = vec3(mix(q * 2. - 1., (ndc * uFrame.xy + uFrame.zw) * .85, uLocal), 0.);
  vec3 Lv = uLight - P; float d2 = dot(Lv, Lv); Lv /= sqrt(d2);
  vec3 H = normalize(Lv + normalize(uEye - P)); vec2 h = H.xy / H.z; h *= h;
  dir = normalize(Lv.xy + 1e-5); fall = 1. / (.55 + d2 * .42); ${pool ? 'float far = log2(fall / uTop), dark = fall * exp2(far * uPool); fall *= exp2(far * uSpot);' : 'fall *= pow((.55 + uLight.z * uLight.z * .42) * fall, uSpot);'}
  vec3 f = exp(-vec3(h.x * 30. + h.y * 2.2, h.y * 30. + h.x * 2.2, (h.x + h.y) * 11.));
${pool ? '  seen = mix(1., min(shown(dark, (f.x + f.y) * .5) * uMost, 1.), ' + MIST.much.toFixed(3) + ' * uHaze * (1. - uClear * exp((uLight.z * uLight.z - d2) * 1.2))); fall = mix(fall, uTop, uHaze); f = mix(f, vec3(1.), uHaze);      // lit everywhere as in the middle of the pool\n' : ''}  gloss = f.z; f *= 1.25 * uSoft.w * fall; flareH = f.x; flareV = f.y; flareG = f.z; lamp = ${day ? '.50 + .66 * fall' : '.3 + .95 * fall'};
  // the pad ring is solid metal on every layer: from afar it is kept thinner and darker than the core
  inCore = max(1. - uQuiet, smoothstep(-.006, .006, min(min(q.x - uCore.x, uCore.z - q.x), min(q.y - uCore.y, uCore.w - q.y)))); vec3 g = mix(uSoft.xyz, vec3(1.), inCore); ringLow = g.x; ringHigh = g.y; dim = g.z;
}
void main(){
  vec2 at = gl_FragCoord.xy - uAt, s = at / uRes, ndc = s * 2. - 1.;
  ${lens ? 'float away = length(at - uRes * .5) - uRound; if (away > 22.) discard; float alpha = clamp(.5 - away, 0., 1.);                // the loupe: a disc with a thin metal rim and a soft shadow around it' : ''}
  vec3 g = uInv[4] * vec3(ndc, 1.);
  vec2 q0 = (g.xy / g.z + uCentre) / uSize;               // 0..1 on the die
  vec3 rgb = vec3(0.);
  float cut = 1., thru = 1., pale = 0., plain = 0.;${pool && apart ? ' light(q0, ndc); float all = seen;' : ''}${crisp && apart ? ' inCore = 1.;' : ''}
  ${apart ? '' : `vec2 rim = min(q0, 1. - q0) / max(fwidth(q0), 1e-9); cut = clamp(min(rim.x, rim.y) + .5, 0., 1.); if (min(rim.x, rim.y) < -6.) { o = vec4(0.); return; }      // well beside the die there is nothing
  light(q0, ndc); rgb = ${day ? `${CHIP.bed} * (.6 + .7 * fall + .4 * gloss) * uBed * (1. - inCore)` : 'vec3(.052, .058, .068) * (.35 + .9 * fall + .5 * gloss) * uBed * (1. - inCore)'};          // oxide over silicon, where no metal lies`}
  ${far ? 'vec2 off = dir * uPxUnits / uSize, qa = q0 + off * uLift, qb = q0 + off * uCast;' : ''}
  ${near ? 'vec2 sa = s + dir * uLift / uRes, sb = s + dir * uCast / uRes; float lod = log2(max(uCast * .55, 1.));' : ''}
  ${order.map((i) => reads(i) + layer(i)).join('\n  ')}
  rgb += ${crisp ? '(' : ''}${apart ? '' : `${WHITE(day)} * pale + `}plain${crisp ? ')' + HAZE(crisp) : ''};
  if (uFocusOn > 0.) {
    vec2 d = max(uFocus.xy - q0, q0 - uFocus.zw), h = max(uHole.xy - q0, q0 - uHole.zw); float e = max(d.x, d.y); if (uHole.z > 0.) e = max(e, -max(h.x, h.y));
    rgb *= mix(1.12, .3, smoothstep(-.0015, .0015, e)) * uFocusOn + 1. - uFocusOn;
  }
  ${apart ? '' : `float brim = min(min(q0.x, 1. - q0.x), min(q0.y, 1. - q0.y)) * uSize / 200.; rgb *= 1. - .5 * uBed * smoothstep(24., 21., brim);    // the seal ring is real, but should not frame the chip`}
  ${day ? (apart || lens ? '' : `{ // the key light is a large soft panel: the smooth top mirrors it, brightest at the far left. And a thin bright line along the edge
    vec2 P = q0 * 2. - 1.; vec3 V = normalize(uEye - vec3(P, 0.)); vec2 q = P + V.xy / V.z * -1.5, r = vec2(dot(q, vec2(uKey.x, -uKey.y)), dot(q, uKey.yx)) - uSide; float panel = smoothstep(1.7, .1, length(r * vec2(.8, 1.))), pane = smoothstep(.03, -.03, abs(dot(P, vec2(uKey.x, -uKey.y)) * .92 - dot(P, uKey.yx) * .38 + .98) - .20) + .55 * smoothstep(.02, -.02, abs(dot(P, vec2(uKey.x, -uKey.y)) * .92 - dot(P, uKey.yx) * .38 + .64) - .045);
    rgb += ${CHIP.sheen} * (.16 * panel + .34 * pane) * (1. - uLocal) * (1. - .8 * inCore); rgb += ${CHIP.edge} * (1. - smoothstep(.6, 2., min(rim.x, rim.y))) * (.45 + .55 * panel); }`) : ''}
  rgb *= uGlow${day ? '' : ' * cut'};
  ${day && apart ? 'rgb /= max(1. - thru, 1e-3);' : ''}${crisp ? 'rgb = crisp(rgb, inCore); ' : ''}float m = max(rgb.r, max(rgb.g, rgb.b)); rgb *= m > .75 ? (.75 + (1. - exp(-(m - .75) * 2.2)) * .25) / m : 1.;   // roll off highlights, keep the hue
  ${pool ? `rgb = mix(${MIST.page}, rgb, ${apart ? 'all' : 'seen'}); ` : ''}${day && !lens ? `rgb *= ${apart ? '1. - thru' : 'cut'};` : ''}
  rgb += (hash(gl_FragCoord.xy) - .5) / 255.;
  ${lens ? `{ float rim = clamp(1.6 - abs(away + 1.6), 0., 1.), up = .55 + .45 * normalize(at - uRes * .5 + 1e-4).y;
    rgb *= mix(.35, 1., smoothstep(0., 16., -away)); rgb = mix(rgb, vec3(.82, .84, .87) * up, rim);
    o = vec4(rgb * alpha, max(alpha, .6 * exp(-max(away, 0.) * .16) * step(0., away))) * uFade; }` : `o = vec4(rgb, ${apart ? '1. - thru' : 'cut'}) * uSolid;     // what is left open shows the silicon`}
}`;
}
