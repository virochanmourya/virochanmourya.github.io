// The circuit board, lit like its render: the diffuse light and its shadows were worked out beforehand from the same studio lights
// (tools/pcb/bake.cpp), and the reflections of those lights are worked out here for every pixel.
export const VS = `#version 300 es
layout(location=0) in vec4 aP; layout(location=1) in vec4 aN; layout(location=2) in vec4 aL; layout(location=3) in vec2 aU; layout(location=4) in vec4 aS;
uniform mat4 uVP; uniform vec4 uBox; uniform float uMax; uniform vec4 uPal[2 * 96]; uniform float uLift;
invariant gl_Position; out vec3 vP, vN, vL; out vec4 vS; out vec2 vU; out float vO, vF; flat out vec3 vC; flat out vec2 vM;
void main(){
  int m = int(aP.w * 65535. + .5); vec4 c = uPal[m * 2]; vC = c.rgb; vM = vec2(c.a, uPal[m * 2 + 1].x);
  vP = uBox.xyz + aP.xyz * uBox.w; vec2 q = clamp(aN.xy, -1., 1.); vec3 n = vec3(q.x, 1. - abs(q.x) - abs(q.y), q.y); if (n.y < 0.) n.xz = (1. - abs(q.yx)) * vec2(q.x < 0. ? -1. : 1., q.y < 0. ? -1. : 1.);
  vN = normalize(n); vO = aL.a; vF = aN.w; vL = aL.rgb * aL.rgb * uMax; vU = aU; vS = aS; gl_Position = uVP * vec4(vP + vN * uLift, 1.);
}`;

/** Depth alone, first: what lies behind is then never lit. */
export const DEPTH = `#version 300 es
precision lowp float; out vec4 o; void main(){ o = vec4(0.); }`;

export const FS = (kind: 'flat' | 'top' | 'bottom' | 'print' | 'glass') => `#version 300 es
precision highp float; in vec3 vP, vN, vL; in vec4 vS; in vec2 vU; in float vO, vF; flat in vec3 vC; flat in vec2 vM; out vec4 o;
uniform vec3 uEye; uniform vec4 uPlan, uPickA, uPickB; uniform vec3 uLp[6], uLu[6], uLv[6], uLd[6], uLc[6]; uniform vec4 uLs[6]; uniform vec2 uReach; uniform vec4 uTone; uniform float uMax;
uniform vec4 uFit;
uniform sampler2D uPic, uGroove, uShade, uRoom, uTab, uSeen; float see[6]; uniform vec2 uAir;       // brightest of the room, mean light on the board
/** The studio around it, in four grades of softness, log coded. */
vec3 around(vec3 d, float rough){
  vec2 u = vec2(atan(d.z, d.x) / 6.2831853 + .5, acos(clamp(d.y, -1., 1.)) / 3.14159265); float g = clamp(rough < .12 ? rough / .12 : rough < .3 ? 1. + (rough - .12) / .18 : 2. + (rough - .3) / .3, 0., 3.), a = floor(g); u.y = clamp(u.y, .008, .992);
  vec3 k = mix(textureLod(uRoom, vec2(u.x, (u.y + a) / 4.), 0.).rgb, textureLod(uRoom, vec2(u.x, (u.y + min(a + 1., 3.)) / 4.), 0.).rgb, g - a); return (exp2(k * log2(1. + uAir.x * 64.)) - 1.) / 64.;
}
float edge(float a, float w){ a *= 1.2 / w; return .5 + .5 * a / sqrt(1. + a * a); }                      // a soft step
/** The lights as they look in a surface of this roughness: rectangles with softened borders, at their real place. */
vec3 mirrored(vec3 P, vec3 R, float rough){
  vec3 s = vec3(0.); float cone = .012 + rough * rough * 1.15;
  for (int i = 0; i < 6; i++) {
    float c = -dot(R, uLd[i]); if (c < .02) continue; vec3 q = P + R * (dot(P - uLp[i], uLd[i]) / c) - uLp[i]; float t = dot(P - uLp[i], uLd[i]) / c; if (t < 0.) continue;
    vec2 h = uLs[i].xy * .5, a = vec2(dot(q, uLu[i]), dot(q, uLv[i])), w = vec2(cone * t) / vec2(1., max(c, .25));
    vec3 near = normalize(uLp[i] + uLu[i] * clamp(a.x, -h.x, h.x) + uLv[i] * clamp(a.y, -h.y, h.y) - P); float cn = max(-dot(near, uLd[i]), .02), ta = sqrt(max(1. - cn * cn, 0.)) / cn;
    float cov = uLs[i].z > .5 ? edge(h.x - length(a), w.x) * min(1., h.x * h.x / (w.x * w.x * .6 + h.x * h.x * .4)) : (edge(h.x - a.x, w.x) - edge(-h.x - a.x, w.x)) * (edge(h.y - a.y, w.y) - edge(-h.y - a.y, w.y));
    s += uLc[i] * cov * see[i] * (uLs[i].w > 50. ? 1. : max(uLs[i].w - ta, 0.) / (uLs[i].w - atan(uLs[i].w)));
  }
  return s;
}
/** The same lights in a rougher surface, added up from points on each of them (GGX). */
vec3 sheen(vec3 P, vec3 N, vec3 V, vec3 F0, float rough, int fine){
  float a = max(rough * rough, .02), a2 = a * a, nv = max(dot(N, V), .02); vec3 s = vec3(0.);
  for (int i = 0; i < 6; i++) {
    if (see[i] < .01) continue; float area = uLs[i].x * uLs[i].y * (uLs[i].z > .5 ? .785 : 1.); if (area <= 0.) continue; int X = i < 3 ? 2 : fine, Y = i < 3 ? 2 : 1; float k = uLs[i].w > 50. ? 0. : 1. / (uLs[i].w - atan(uLs[i].w));
    for (int x = 0; x < X; x++) for (int y = 0; y < Y; y++) {
      vec2 h = (vec2(float(x), float(y)) + .5) / vec2(X, Y) - .5; if (uLs[i].z > .5) h *= .84; vec3 L = uLp[i] + uLu[i] * h.x * uLs[i].x + uLv[i] * h.y * uLs[i].y - P; float d2 = dot(L, L); L /= sqrt(d2);
      float nl = dot(N, L), c = -dot(L, uLd[i]); if (nl <= 0. || c <= .02) continue; float at = k > 0. ? max(uLs[i].w - sqrt(max(1. - c * c, 0.)) / c, 0.) * k : 1.; vec3 H = normalize(L + V); float nh = dot(N, H), q = nh * nh * (a2 - 1.) + 1., vh = max(dot(V, H), 0.);
      s += uLc[i] * (F0 + (1. - F0) * pow(1. - vh, 5.)) * (a2 / (3.14159 * q * q) * .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2)) * nl * c * at * area * see[i] / (d2 * float(X * Y)));
    }
  }
  return s;
}
/** Blender's own view transform of the render (AgX, high contrast), as a table: tools/pcb/tone.py. */
vec3 agx(vec3 c){ vec3 k = clamp((log2(max(c, 1e-6)) + 11.) / 17., 0., 1.) * 31.; float b = min(floor(k.b), 30.); vec2 u = vec2(k.r + .5, k.g + .5) / vec2(1024., 32.); return mix(textureLod(uTab, u + vec2(b / 32., 0.), 0.).rgb, textureLod(uTab, u + vec2((b + 1.) / 32., 0.), 0.).rgb, k.b - b); }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 N = normalize(vN), P = vP * .001, V = normalize(uEye - P), base = vC, E = vL; float rough = vM.x, metal = vM.y, a = 1.; vec4 sn = vS; float open = vO, spec = .04;
  ${kind === 'flat' || kind === 'print' ? 'if (dot(N, V) < 0. && vM.y > .5) N = -N;' : ''}
  ${kind === 'top' ? `vec2 u = vP.xz * uPlan.xz + uPlan.yw; base = pow(texture(uPic, u).rgb, vec3(2.2)); base = mix(base, vec3(dot(base, vec3(.33))), .10); vec3 g = texture(uGroove, u).xyz * 2. - 1.; N = normalize(vec3(g.x * .9, 1., -g.y * .9)); rough = uFit.x; metal = 0.; spec = uFit.y; sn = vec4(texture(uSeen, vP.xz / vec2(130., 100.)).rgb, 1.); vec3 s = texture(uShade, vP.xz / vec2(130., 100.)).rgb; E = s * s * uMax; open = clamp(dot(E, vec3(.33)) / (uAir.y * .8), .12, 1.);` : ''}
  ${kind === 'bottom' ? 'vec2 u = vP.xz * uPlan.xz + uPlan.yw; vec4 t = texture(uPic, u); base = pow(t.rgb, vec3(2.2)); metal = clamp(t.a * 2. - 1., 0., 1.) * .3; rough = .38; E = mix(vec3(uAir.y * .8), E, .3); open = max(open, .6);' : ''}
  ${kind === 'print' ? 'vec4 t = texture(uPic, vU); base = pow(t.rgb, vec3(2.2)); a = t.a; if (a < .01) discard;' : ''}
  ${kind === 'glass' ? 'a = .16; base = vec3(.9); spec = .09; rough = .12; metal = 0.;' : ''}
  see[0] = sn.w; see[1] = vF; see[2] = sn.z; see[3] = sn.x; see[4] = sn.y; see[5] = 0.;
  float nv = clamp(dot(N, V), .001, 1.); vec3 F0 = mix(vec3(spec), base, metal), F = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - nv, 5.), R = reflect(-V, N);
  // what else there is to mirror: a faint room above, the lit board below
  vec3 room = mix(vec3(.40, .19, .10) * uAir.y * .3183 * uFit.z, around(R, rough), smoothstep(-.10, .10, N.y < -.5 ? 1. : R.y));
  // no lamp stands under the board in the render: a soft one is added there, so the soldered side can be read
  float below = smoothstep(.0, .5, -N.y); room += below * vec3(.52, .50, .48) * (.12 + .88 * smoothstep(-.2, .9, dot(R, vec3(-.31, -.80, .51)))) * smoothstep(-.1, .3, -V.y); open = mix(open, 1., below * .7);
  vec3 c = base * (1. - metal) * E * .3183 + ((rough > .22 ? sheen(P, N, V, F0, rough, ${kind === 'top' ? 6 : 3}) : mirrored(P, R, rough) * F) + room * F * mix(.25, 1., open));
  ${kind === 'glass' ? 'a = clamp(a + dot(F, vec3(.33)) * 1.2, 0., 1.);' : ''}
    c += uFit.w * F;
  vec3 out_ = max(abs(vP - vec3(65., 10., 50.)) - vec3(65., 60., 50.), 0.); a *= 1. - smoothstep(uReach.x, uReach.y, length(out_));      // the leads end in the dark
  c = agx(c * uTone.x); float g_ = dot(c, vec3(.3, .6, .1)); c = clamp(g_ + (c - g_) * uTone.z, 0., 1.);
  // the part that was asked about stands out a little
  if (uPickA.w > 0.) { vec3 d = step(uPickA.xyz, vP) * step(vP, uPickB.xyz); float in_ = d.x * d.y * d.z; c = mix(c * mix(1., .68, uPickA.w), c * mix(1., 1.10, uPickA.w), in_); }
  o = vec4((c + (hash(gl_FragCoord.xy) - .5) / 255.) * a, a);
}`;
