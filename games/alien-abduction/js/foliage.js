// Plants: corn, grass, trees, pines, cacti, rocks and scrub. All instanced; the saucer's downwash bends them.
import * as THREE from 'three';
import { SEE, SEE_CUT, Builder, xf, canvas, toTex, rng, U, patch, TAU, lerp, fbm, noise3, paintPBR } from './util.js';
import { M } from './models.js';
import { meshSDF, ell, cap } from './creatures.js';

export const FLAT = { tex: null, rect: new THREE.Vector4(0, 0, 1, 1), on: { value: 0 } };
export const wind = { value: 1 };

const WIND = `
uniform float uTime,uDown,uWind; uniform vec3 uUfo;
vec3 blow(vec3 wp, vec3 base, float h, float soft){
  float a=sin(uTime*1.3+base.x*.21+base.z*.17)*.5+sin(uTime*2.7+base.x*.9+base.z*.6)*.22;
  vec2 o=vec2(.55,.3)*a*uWind*h*h*soft*.03;
  vec2 d=base.xz-uUfo.xz; float l=length(d)+.001; float under=clamp(1.-(uUfo.y-base.y-4.)/26.,0.,1.);
  float k=uDown*under*exp(-l*l/110.); o+=d/l*k*(.8+.35*sin(uTime*13.-l*1.6+base.x*3.))*h*soft*.42;
  float dy=dot(o,o)/(h*2.+.2); return wp+vec3(o.x,-min(dy,h*.9),o.y);
}`;
const PROJ = (body) => `vec4 wP_=vec4(transformed,1.); vec3 iB_=vec3(0.);
#ifdef USE_INSTANCING
 wP_=instanceMatrix*wP_; iB_=(modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz;
#endif
 wP_=modelMatrix*wP_; ${body}
 vec4 mvPosition=viewMatrix*wP_; gl_Position=projectionMatrix*mvPosition;`;
const WPOS = ['#include <worldpos_vertex>', 'vec4 worldPosition=wP_;'];
const UW = () => ({ uTime: U.uTime, uDown: U.uDown, uUfo: U.uUfo, uWind: wind });

function strip(P, N, I, C, base, yaw, len, w, rise, droop, seg, c0, c1) { // a curved leaf
  const o = P.length / 3, cs = Math.cos(yaw), sn = Math.sin(yaw);
  for (let i = 0; i <= seg; i++) { const t = i / seg, r = len * t, y = base + rise * t - droop * t * t, ww = w * Math.sin(Math.PI * (.12 + t * .88)) * .5 + .004; for (const s of [-1, 1]) { P.push(cs * r - sn * ww * s, y + Math.abs(s) * ww * .35, sn * r + cs * ww * s); N.push(-cs * .4 + -sn * s * .35, .8, -sn * .4 + cs * s * .35); const k = t; C.push(lerp(c0[0], c1[0], k), lerp(c0[1], c1[1], k), lerp(c0[2], c1[2], k)); } if (i) { const a = o + i * 2; I.push(a - 2, a - 1, a, a - 1, a + 1, a); } }
}
function geo(P, N, I, C) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g; }
function cornGeo(hi) {
  const P = [], N = [], I = [], C = [], r = rng(5), H = 2.55, st = hi ? 5 : 3, sg = hi ? 4 : 1;
  for (let j = 0; j <= sg; j++) for (let i = 0; i <= st; i++) { const a = i / st * TAU, t = j / sg, rr = lerp(.026, .011, t); P.push(Math.cos(a) * rr, t * H, Math.sin(a) * rr); N.push(Math.cos(a), 0, Math.sin(a)); C.push(.24 + .1 * t, .3 + .12 * t, .08); if (j && i) { const k = P.length / 3 - 1, w = st + 1; I.push(k - w - 1, k - 1, k, k - w - 1, k, k - w); } }
  const n = hi ? 10 : 5; for (let i = 0; i < n; i++) { const t = i / n, y = .35 + t * 1.85; strip(P, N, I, C, y, i * 2.6 + r() * .5, lerp(.95, .6, t) * (.85 + r() * .3), hi ? .1 : .15, .62, .95 + r() * .3, hi ? 5 : 2, [.13, .24, .05], t < .25 ? [.5, .4, .16] : [.32, .42, .1]); }
  for (let i = 0; i < (hi ? 7 : 2); i++) strip(P, N, I, C, H - .1, i * 1.7, .24, hi ? .018 : .05, .42, .16, 2, [.6, .47, .2], [.75, .6, .3]);
  if (hi) { const e = new THREE.CapsuleGeometry(.045, .2, 4, 8); e.applyMatrix4(xf(.08, 1.2, 0, 0, 0, -.35)); const o = P.length / 3; P.push(...e.attributes.position.array); N.push(...e.attributes.normal.array); for (let i = 0; i < e.attributes.position.count; i++) C.push(.42, .5, .16); for (const q of e.index.array) I.push(q + o); }
  return geo(P, N, I, C);
}
export function makeCorn(field, hf, dens = 1) {
  const g = new THREE.Group(), hi = cornGeo(true), lo = cornGeo(false), r = rng(11), CH = 22, { x: cx, z: cz, s } = field;
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .75 }), { ...UW(), uFlat: { get value() { return FLAT.tex; } }, uRect: { value: FLAT.rect }, uPat: FLAT.on, uBeamCol: U.uBeamCol },
    [['#include <common>', '#include <common>\n' + WIND + 'uniform sampler2D uFlat; uniform vec4 uRect; varying float vAO; varying vec3 vFl;'],
      ['#include <project_vertex>', PROJ(`vec4 fl_=texture2D(uFlat,(iB_.xz-uRect.xy)/uRect.zw); float h_=max(wP_.y-iB_.y,0.); vAO=clamp(h_*.42,0.08,1.); vFl=fl_.rgb;
        float an_=fl_.r*1.47, di_=fl_.g*6.28318+(fract(iB_.x*7.3+iB_.z*3.1)-.5)*.5; vec2 D_=vec2(cos(di_),sin(di_)); vec3 rel_=wP_.xyz-iB_; float al_=dot(rel_.xz,D_); vec2 pe_=rel_.xz-D_*al_;
        float na_=al_*cos(an_)+h_*sin(an_); float ny_=h_*cos(an_)-al_*sin(an_)*.25; wP_.xyz=iB_+vec3(D_.x*na_+pe_.x,max(ny_,.03+fract(iB_.x*3.7)*.1),D_.y*na_+pe_.y); wP_.xyz=blow(wP_.xyz,iB_,h_*(1.-fl_.r),1.);`)], WPOS],
    [['#include <common>', '#include <common>\nvarying float vAO; varying vec3 vFl; uniform float uPat; uniform vec3 uBeamCol;'], ['#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=mix(vAO*vAO,1.,vFl.r)*mix(vec3(1.),vec3(1.9,1.7,1.25),vFl.r);'],
      ['#include <opaque_fragment>', 'outgoingLight+=uBeamCol*vFl.b*uPat*(1.-vFl.r)*smoothstep(.7,1.,vAO)*.13;\n#include <opaque_fragment>']], 'corn');
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), n = Math.ceil(s / CH);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const L = [], x0 = cx - s / 2 + a * CH, z0 = cz - s / 2 + b * CH;
    for (let x = x0; x < Math.min(x0 + CH, cx + s / 2); x += .82) for (let z = z0; z < Math.min(z0 + CH, cz + s / 2); z += .46 / dens) L.push([x + r.r(-.1, .1), z + r.r(-.12, .12)]);
    for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; }
    const mk = geo => { const im = new THREE.InstancedMesh(geo, mat, L.length); L.forEach(([x, z], i) => { e.set(r.r(-.06, .06), r() * TAU, r.r(-.06, .06)); const k = r.r(.86, 1.14); im.setMatrixAt(i, m4.compose(v.set(x, hf(x, z) - .03, z), q.setFromEuler(e), sc.set(k, k * r.r(.92, 1.08), k))); }); im.receiveShadow = true; im.castShadow = false; im.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + CH / 2, hf(x0 + CH / 2, z0 + CH / 2) + 1, z0 + CH / 2), CH * .85); g.add(im); return im; };
    const H = mk(hi), l = mk(lo); (g.userData.chunks ||= []).push({ hi: H, lo: l, x: x0 + CH / 2, z: z0 + CH / 2, n: L.length });
  }
  g.userData.lod = (p, near) => { for (const c of g.userData.chunks) { const d = Math.hypot(p.x - c.x, p.z - c.z), h = d < near; c.hi.visible = h; c.lo.visible = !h; c.lo.count = Math.floor(c.n * (d > 170 ? .45 : d > 110 ? .7 : 1)); } };
  return g;
}

// Grass carpet that follows the camera; wraps in the vertex shader.
export function makeGrass(n, size, cfg, hTex, splat, W) {
  const P = [], N = [], I = [], C = [], r = rng(3);
  for (let b = 0; b < 6; b++) { const a = r() * TAU, ox = r.r(-.16, .16), oz = r.r(-.16, .16), h = r.r(.6, 1), lean = r.r(.1, .4), w = .017, o = P.length / 3, cx = Math.cos(a), sx = Math.sin(a); for (const [t, k] of [[0, 1], [.5, .8], [1, 0]]) for (const s of k ? [-1, 1] : [0]) { P.push(ox + cx * lean * t * t * h - sx * w * k * s, t * h, oz + sx * lean * t * t * h + cx * w * k * s); N.push(cx * .25, 1, sx * .25); const q = .3 + t * .7; C.push(q, q, q * .9); } I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4); }
  const g = new THREE.InstancedBufferGeometry(), s = geo(P, N, I, C); g.index = s.index; Object.assign(g.attributes, s.attributes); const off = new Float32Array(n * 4); for (let i = 0; i < n; i++) off.set([r() * size, r() * size, r(), r()], i * 4); g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = n;
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .9 }), { ...UW(), uFoc: { value: new THREE.Vector2() }, uH: { value: hTex }, uSp: { value: splat }, uCa: { value: new THREE.Color(cfg.a) }, uCb: { value: new THREE.Color(cfg.b) }, uF1: { value: new THREE.Color(cfg.f1 || '#e9c23a') }, uF2: { value: new THREE.Color(cfg.f2 || '#c65a8a') }, uFl: { value: cfg.fl ?? .12 }, uGS: { value: new THREE.Vector4(size, W, cfg.h, cfg.d) } },
    [['#include <common>', '#include <common>\n' + WIND + 'attribute vec4 aOff; uniform vec2 uFoc; uniform sampler2D uH,uSp; uniform vec4 uGS; uniform vec3 uCa,uCb,uF1,uF2; uniform float uFl; varying vec3 vGC; float gh(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}'],
      ['#include <project_vertex>', `vec2 w2=mod(aOff.xy-uFoc,uGS.x)-uGS.x*.5+uFoc; vec2 cl=floor(w2/3.1); vec2 suv=w2/uGS.y+.5; vec4 sp=texture2D(uSp,vec2(suv.x,1.-suv.y)); float pr=max(max(sp.r,sp.g),sp.b); float ed=length(w2-uFoc)/(uGS.x*.5);
       float cv=gh(cl+3.); float keep=step(aOff.z,uGS.w*(.55+.6*cv))*step(pr,.3+aOff.w*.25)*(1.-smoothstep(.72,1.,ed)); float sc=keep*uGS.z*(.55+aOff.w*.9)*(.7+.6*cv);
       float ya=aOff.z*157.; mat2 R=mat2(cos(ya),-sin(ya),sin(ya),cos(ya)); vec3 lp=transformed; lp.xz=R*lp.xz*(.8+.4*aOff.w)*max(sc*1.6,.0); lp.y*=sc; vec3 iB_=vec3(w2.x,texture2D(uH,suv).r-.02,w2.y); vec4 wP_=vec4(iB_+lp,1.); wP_.xyz=blow(wP_.xyz,iB_,lp.y,2.2); if(keep<.01)wP_.y-=50.; vGC=mix(uCa,uCb,clamp(cv*.6+aOff.w*.5,0.,1.)); { float fh=gh(aOff.xy*3.7+7.), fk=gh(cl+21.); vec3 fc=fk<.33?uF1:fk<.66?uF2:vec3(1.,.95,.8); vGC=mix(vGC,fc*1.3,step(1.-uFl*step(.5,fk+.2),fh)*smoothstep(.72,.95,position.y)); } vec4 mvPosition=viewMatrix*wP_; gl_Position=projectionMatrix*mvPosition;`], WPOS],
    [['#include <common>', '#include <common>\nvarying vec3 vGC;'], ['#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=vGC;']], 'grass');
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; m.userData.focus = null;
  const u = mat.onBeforeCompile; mat.onBeforeCompile = s => { u(s); m.userData.u = s.uniforms; }; return m;
}

function leafTex(kind) {
  const c = canvas(512), x = c.getContext('2d'), r = rng(kind === 'pine' ? 8 : 4);
  if (kind === 'pine') { // a bough: stem, side twigs, needles
    x.lineCap = 'round'; const needles = (ax, ay, bx, by, len) => { const n = Math.hypot(bx - ax, by - ay) / 3.4, a = Math.atan2(by - ay, bx - ax); x.strokeStyle = '#3a2a1c'; x.lineWidth = 4; x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke(); for (let i = 0; i < n; i++) { const t = i / n, X = lerp(ax, bx, t), Y = lerp(ay, by, t), l = len * (1 - t * .45) * r.r(.8, 1.15), g = r.r(50, 130); x.strokeStyle = `rgb(${g * .5},${g},${g * .6})`; x.lineWidth = r.r(2.4, 4); for (const s of [-1, 1]) { const q = a + s * r.r(.55, .95); x.beginPath(); x.moveTo(X, Y); x.lineTo(X + Math.cos(q) * l, Y + Math.sin(q) * l); x.stroke(); } } };
    needles(256, 512, 256, 26, 34); for (let y = 455, k = 0; y > 70; y -= 34, k++) for (const s of [-1, 1]) { const L = 205 * Math.min(1, (y + 40) / 330) * r.r(.85, 1.05), a = -.62 + r.r(-.08, .08); needles(256, y + s * 7, 256 + s * Math.cos(a) * L, y + Math.sin(a) * L, 25); }
  }
  else for (let i = 0; i < 150; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 215, X = 256 + Math.cos(a) * d, Y = 256 + Math.sin(a) * d, s = r.r(16, 34), g = r.r(70, 150); x.save(); x.translate(X, Y); x.rotate(r() * TAU); x.fillStyle = `rgb(${g * r.r(.55, .95)},${g},${g * .32})`; x.beginPath(); x.moveTo(0, -s); x.quadraticCurveTo(s * .75, -s * .2, 0, s); x.quadraticCurveTo(-s * .75, -s * .2, 0, -s); x.fill(); x.strokeStyle = 'rgba(20,35,8,.5)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, -s); x.lineTo(0, s); x.stroke(); x.restore(); }
  const t = toTex(c, { repeat: false }); return t;
}
function cards(list) { // [matrix, w, h, normalCentre]
  const P = [], N = [], T = [], I = [], C = [], v = new THREE.Vector3(), n = new THREE.Vector3(); for (const [m, w, h, c, ao] of list) { const o = P.length / 3; for (const [a, b] of [[-.5, 0], [.5, 0], [-.5, 1], [.5, 1]]) { v.set(a * w, b * h, 0).applyMatrix4(m); P.push(v.x, v.y, v.z); n.copy(v).sub(c); n.y += .4; n.normalize(); N.push(n.x, n.y, n.z); T.push(a + .5, b); C.push(ao, ao, ao); } I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  const g = geo(P, N, I, C); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); return g;
}
function oak(seed, dep = 3) {
  const r = rng(seed), b = new Builder(M), L = [], cc = new THREE.Vector3(0, 6.2, 0);
  const br = (p, d, l, w, k) => { const q = p.clone().addScaledVector(d, l); b.rod('wood', p.toArray(), q.toArray(), w, 0x5b4a3a, k > 2 ? 9 : 5, w * .68); if (k === 0) { const far = dep < 3; for (let i = 0; i < 6; i++) { const w = far ? 1.7 : 1.1, c = q.clone().add(new THREE.Vector3(r.r(-w, w), r.r(-1.5, .8), r.r(-w, w))), s = (far ? 1.45 : 1) * r.r(1.6, 2.6), rad = c.distanceTo(cc) / 4.2; L.push([xf(c.x, c.y - s / 2, c.z, r.r(-.7, .7), r() * TAU, r.r(-.7, .7)), s, s, cc, lerp(.45, 1.05, Math.min(1, rad))]); } return; } const n = k > 2 ? 4 : 3; for (let i = 0; i < n; i++) { const a = i / n * TAU + r() * 1.2, e = d.clone().multiplyScalar(.75).add(new THREE.Vector3(Math.cos(a), r.r(.15, .75), Math.sin(a)).multiplyScalar(.74)).normalize(); br(q, e, l * r.r(.62, .8), w * .62, k - 1); } };
  br(new THREE.Vector3(0, -.3, 0), new THREE.Vector3(r.r(-.08, .08), 1, r.r(-.08, .08)).normalize(), dep < 3 ? 3.2 : 2.6, .34, dep); return { wood: b.build().children[0].geometry, leaf: cards(L), h: 10 };
}
function pine(seed) {
  const r = rng(seed), b = new Builder(M), L = [], H = 12.5; b.rod('wood', [0, -.3, 0], [0, H, 0], .27, 0x5b4636, 10, .03);
  for (let y = 1.7, k = 0; y < H - .3; y += .45, k++) { const t = (y - 1.7) / (H - 1.7), n = Math.round(lerp(12, 6, t)), len = lerp(3.4, .55, Math.pow(t, .85)) * r.r(.88, 1.1); for (let i = 0; i < n; i++) { const a = i / n * TAU + k * .7 + r.r(-.2, .2), dr = lerp(1.95, 1.05, t) + r.r(-.1, .1); L.push([new THREE.Matrix4().multiplyMatrices(xf(0, y, 0, 0, a, 0), xf(0, 0, .05, dr, 0, 0)), len * .95, len, new THREE.Vector3(0, y - 1.4, 0), lerp(.55, 1, t)]); } }
  return { wood: b.build().children[0].geometry, leaf: cards(L), h: 12.5 };
}
let TM;
export function treeMats(snow) {
  TM ||= {}; const f = k => TM[k + snow] ||= patch(new THREE.MeshStandardMaterial({ map: TM['t' + k] ||= leafTex(k), vertexColors: true, side: THREE.DoubleSide, alphaTest: .4, roughness: .8 }), { ...UW(), uSee: SEE }, [['#include <common>', '#include <common>\n' + WIND + 'varying float vUp;'], ['#include <project_vertex>', PROJ('float h_=max(wP_.y-iB_.y,0.); wP_.xyz=blow(wP_.xyz,iB_,h_,.22); vUp=uv.y;')], WPOS],
    [['#include <common>', '#include <common>\nvarying float vUp; uniform vec4 uSee;'], ['#include <color_fragment>', '#include <color_fragment>\n' + SEE_CUT + (snow ? 'float sn=smoothstep(.10,.2,diffuseColor.g+vUp*.06)*(gl_FrontFacing?1.:.25)*.8; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.70,.82)*vColor.r,sn);' : '')], ['#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);']], 'leaf' + k + snow);
  return f;
}
export function plant(kind, spots, snow, cast = true) { // spots: [x,y,z,scale,yaw]
  const g = new THREE.Group(), V = kind === 'oak' ? (cast ? [oak(3), oak(19), oak(41)] : [oak(3, 2), oak(19, 2)]) : [pine(2), pine(9)], leaf = treeMats(snow)(kind), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  V.forEach((v, k) => { const S = spots.filter((_, i) => i % V.length === k); for (const [ge, ma] of [[v.wood, M.wood], [v.leaf, leaf]]) { const im = new THREE.InstancedMesh(ge, ma, S.length); S.forEach((s, i) => im.setMatrixAt(i, m4.compose(new THREE.Vector3(s[0], s[1], s[2]), q.setFromEuler(e.set(0, s[4], 0)), new THREE.Vector3(s[3], s[3] * (1 + ((i * 37) % 10) * .02), s[3])))); im.castShadow = cast; im.receiveShadow = cast; im.frustumCulled = false; g.add(im); } });
  return g;
}
export function scatter(geo, mat, spots, cast = true) { const im = new THREE.InstancedMesh(geo, mat, spots.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); spots.forEach((s, i) => im.setMatrixAt(i, m4.compose(new THREE.Vector3(s[0], s[1], s[2]), q.setFromEuler(e.set(s[5] || 0, s[4], 0)), new THREE.Vector3(s[3], s[3] * (s[6] || 1), s[3])))); im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false; return im; }
export const cactusGeo = () => { const P = [cap([0, -.2, 0], [0, 3.6, 0], .3, .24, 'a', '#4d6b3c', .05), cap([0, 1.5, 0], [.85, 1.6, 0], .19, .19, 'a', '#4d6b3c', .1), cap([.85, 1.6, 0], [.9, 2.9, 0], .2, .16, 'a', '#4d6b3c', .1), cap([0, 1.1, 0], [-.7, 1.15, .1], .17, .17, 'a', '#4d6b3c', .1), cap([-.7, 1.15, .1], [-.74, 2.1, .1], .18, .14, 'a', '#4d6b3c', .1)]; return meshSDF(P, .05, { paint: (x, y, z, c) => { const ax = x > .55 ? .88 : x < -.45 ? -.72 : 0, a = Math.atan2(z, x - ax), k = .55 + .45 * Math.abs(Math.sin(a * 7)); return c.map(v => v * k * (.9 + .2 * noise3(x * 9, y * 9, z * 9))); } }); };
export const rockGeo = s => meshSDF([ell([0, .3, 0], [.9, .6, .75], 'a', '#ffffff', .2), ell([.4, .2, .3], [.6, .45, .5], 'a', '#ffffff', .2)], .085, { disp: (x, y, z) => (noise3(x * 2.4 + s, y * 2.4, z * 2.4) - .5) * .5 + (noise3(x * 8 + s, y * 8, z * 8) - .5) * .1, pad: .3, paint: (x, y, z) => { const k = .55 + .5 * noise3(x * 5 + s, y * 9, z * 5); return [k, k, k]; } });
export const bushGeo = () => { const r = rng(7), P = [], N = [], I = [], C = []; for (let i = 0; i < 34; i++) strip(P, N, I, C, 0, r() * TAU, r.r(.3, .75), .03, r.r(.5, 1.1), r.r(.2, .5), 3, [.25, .25, .2], [.62, .66, .5]); return geo(P, N, I, C); };
export const bushMat = c => patch(new THREE.MeshStandardMaterial({ vertexColors: true, color: c, side: THREE.DoubleSide, roughness: .9 }), UW(), [['#include <common>', '#include <common>\n' + WIND], ['#include <project_vertex>', PROJ('float h_=max(wP_.y-iB_.y,0.); wP_.xyz=blow(wP_.xyz,iB_,h_,1.2);')], WPOS], [], 'bush');
