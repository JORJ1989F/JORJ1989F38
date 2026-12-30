// Shared helpers: maths, noise, painted textures, and a builder that merges static geometry by material.
import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const TAU = Math.PI * 2;
export const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.pick = a => a[Math.floor(f() * a.length)];
  return f;
}

const h2 = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
export function noise2(x, y, per = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = per ? n => ((n % per) + per) % per : n => n;
  const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  return lerp(lerp(h2(x0, y0), h2(x1, y0), u), lerp(h2(x0, y1), h2(x1, y1), u), v);
}
export function fbm(x, y, oct = 4, per = 0) {
  let s = 0, a = .5, t = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x, y, per); t += a; x *= 2; y *= 2; per *= 2; a *= .5; }
  return s / t;
}
export const noise3 = (x, y, z) => { const i = Math.floor(z), f = z - i, k = f * f * (3 - 2 * f); return lerp(noise2(x + i * 17.3, y + i * 9.1), noise2(x + (i + 1) * 17.3, y + (i + 1) * 9.1), k); };

// ---------- textures ----------
export function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export let ANISO = 8;
export const setAniso = a => { ANISO = a; };
export function toTex(c, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO; return t;
}
// Paint per pixel. fn(u,v,px,py) returns [r,g,b,height,rough]; gives colour, normal and roughness maps together.
export function paintPBR(size, fn, strength = 2, sizeY = size) {
  const c = canvas(size, sizeY), n = canvas(size, sizeY), r = canvas(size, sizeY);
  const cx = c.getContext('2d'), nx = n.getContext('2d'), rx = r.getContext('2d');
  const ci = cx.createImageData(size, sizeY), ni = nx.createImageData(size, sizeY), ri = rx.createImageData(size, sizeY);
  const H = new Float32Array(size * sizeY);
  for (let y = 0, i = 0; y < sizeY; y++) for (let x = 0; x < size; x++, i++) {
    const p = fn(x / size, y / sizeY, x, y), k = i * 4;
    ci.data[k] = p[0]; ci.data[k + 1] = p[1]; ci.data[k + 2] = p[2]; ci.data[k + 3] = 255; H[i] = p[3];
    const q = p[4] * 255; ri.data[k] = 255; ri.data[k + 1] = q; ri.data[k + 2] = (p[5] ?? 0) * 255; ri.data[k + 3] = 255;
  }
  for (let y = 0, i = 0; y < sizeY; y++) for (let x = 0; x < size; x++, i++) {
    const xl = y * size + (x + size - 1) % size, xr = y * size + (x + 1) % size, yu = ((y + sizeY - 1) % sizeY) * size + x, yd = ((y + 1) % sizeY) * size + x;
    let dx = (H[xl] - H[xr]) * strength * size / 256, dy = (H[yd] - H[yu]) * strength * size / 256;
    const l = 1 / Math.hypot(dx, dy, 1), k = i * 4;
    ni.data[k] = (dx * l * .5 + .5) * 255; ni.data[k + 1] = (dy * l * .5 + .5) * 255; ni.data[k + 2] = (l * .5 + .5) * 255; ni.data[k + 3] = 255;
  }
  cx.putImageData(ci, 0, 0); nx.putImageData(ni, 0, 0); rx.putImageData(ri, 0, 0);
  return { map: toTex(c), normalMap: toTex(n, { srgb: false }), roughnessMap: toTex(r, { srgb: false }) };
}

// ---------- shared shader uniforms ----------
export const MOON = new THREE.Vector3(-.46, .52, -.72).normalize();
export const U = {
  uTime: { value: 0 }, uSkyT: { value: 0 }, uUfo: { value: new THREE.Vector3(0, 60, 0) }, uDown: { value: 0 }, uBeam: { value: 0 },
  uBeamCol: { value: new THREE.Color(.45, 1, .6) }, uBlack: { value: new THREE.Vector4(0, 0, 1, 0) }, uDawn: { value: 0 }, uFlash: { value: 0 }, uMoonC: { value: new THREE.Color(0, 0, 0) }, uOver: { value: 0 }, uVeil: { value: 0 }, uPxA: { value: .002 }
};
export const SEE = { value: new THREE.Vector4(0, 0, 1, 0) }; // things between camera and ship thin out
export const SEE_CUT = '{ float sd=length(vFogRel); float sk=smoothstep(.87,.94,dot(vFogRel/sd,uSee.xyz))*step(sd,uSee.w); vec3 sq=floor((vFogRel+cameraPosition)*9.); if(fract(sin(dot(sq,vec3(12.98,78.23,37.72)))*43758.5)<sk) discard; }\n';
// Height fog that glows toward the moon, replacing three's flat fog everywhere.
export function installFog() {
  const C = THREE.ShaderChunk, m = `vec3(${MOON.x.toFixed(4)},${MOON.y.toFixed(4)},${MOON.z.toFixed(4)})`;
  C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogRel;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\n vFogRel = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogRel;
  vec3 skyFog(vec3 c, vec3 rel){
    float d=length(rel); vec3 dir=rel/max(d,.001); float b=.045;
    float ty=b*rel.y; float hInt=abs(ty)>.001?(1.-exp(-ty))/ty:1.;
    float amt=fogDensity*exp(-b*max(cameraPosition.y,-8.))*hInt*d*2.05 + fogDensity*d*.23;
    float f=1.-exp(-amt); float g=pow(max(dot(dir,${m}),0.),5.);
    vec3 fc=fogColor*(1.+g*2.2);
    return mix(c,fc,clamp(f,0.,1.));
  }
#endif`;
  C.fog_fragment = `#ifdef USE_FOG\n gl_FragColor.rgb = skyFog(gl_FragColor.rgb, vFogRel);\n#endif`;
}
// Gives graphics memory back. Shapes marked keep are shared and stay.
const own = new Set(); export const share = m => { for (const k in m) own.add(m[k]); };
export function release(o, mats = true) { if (!o) return; o.traverse(n => { n.skeleton?.dispose(); if (n.isLight) n.dispose?.(); if (n.isInstancedMesh) n.dispose(); if (n.geometry && !n.geometry.userData.keep && !n.isSprite) n.geometry.dispose(); if (mats && n.material) for (const m of [n.material].flat()) if (!own.has(m) && !m.userData.keep) m.dispose(); }); o.removeFromParent(); }
export const keep = o => { o.traverse(n => { if (n.geometry) n.geometry.userData.keep = 1; }); return o; };
export function patch(mat, uniforms, vert, frag, key) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    for (const [a, b] of vert || []) { if (!s.vertexShader.includes(a)) console.warn('patch miss', a); s.vertexShader = s.vertexShader.replace(a, b); }
    for (const [a, b] of frag || []) { if (!s.fragmentShader.includes(a)) console.warn('patch miss', a); s.fragmentShader = s.fragmentShader.replace(a, b); }
  };
  mat.customProgramCacheKey = () => key; return mat;
}
export const GLSL_NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}
`;

// ---------- merged geometry builder ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
export function xf(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}
export class Builder {
  constructor(mats) { this.mats = mats; this.b = {}; this.stack = [new THREE.Matrix4()]; }
  push(m) { this.stack.push(this.stack.at(-1).clone().multiply(m)); return this; }
  pop() { this.stack.pop(); return this; }
  at(m, fn) { this.push(m); fn(this); this.pop(); return this; }
  // uv: number = world-scaled box projection (tiles per metre); null = keep the geometry's own UVs
  add(key, geo, m, color = 0xffffff, uv = null) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    const p = g.attributes.position, n = g.attributes.normal, c = new THREE.Color(color);
    const cnt = p.count, U2 = new Float32Array(cnt * 2), col = new Float32Array(cnt * 3);
    const vc = g.attributes.color;
    for (let i = 0; i < cnt; i++) {
      if (uv != null) {
        const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)), x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        if (ax > ay && ax > az) { U2[i * 2] = z * uv; U2[i * 2 + 1] = y * uv; }
        else if (ay > az && ay > .9) { U2[i * 2] = x * uv; U2[i * 2 + 1] = z * uv; }
        else { U2[i * 2] = x * uv; U2[i * 2 + 1] = (ay > .3 ? Math.hypot(y, z) * Math.sign(z || 1) : y) * uv; }
      } else if (g.attributes.uv) { U2[i * 2] = g.attributes.uv.getX(i); U2[i * 2 + 1] = g.attributes.uv.getY(i); }
      col[i * 3] = c.r * (vc ? vc.getX(i) : 1); col[i * 3 + 1] = c.g * (vc ? vc.getY(i) : 1); col[i * 3 + 2] = c.b * (vc ? vc.getZ(i) : 1);
    }
    g.applyMatrix4(this.stack.at(-1));
    (this.b[key] ||= []).push({ p: g.attributes.position.array, n: g.attributes.normal.array, u: U2, c: col });
    return this;
  }
  box(key, w, h, d, x, y, z, color, uv = null, ry = 0, rx = 0, rz = 0) { return this.add(key, new THREE.BoxGeometry(w, h, d), xf(x, y, z, rx, ry, rz), color, uv); }
  cyl(key, r1, r2, h, x, y, z, color, seg = 16, rx = 0, rz = 0, uv = null, ry = 0) { return this.add(key, new THREE.CylinderGeometry(r1, r2, h, seg), xf(x, y, z, rx, ry, rz), color, uv); }
  rod(key, a, b, r, color, seg = 8, r2 = r) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), l = d.length();
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const m = new THREE.Matrix4().compose(A.add(B).multiplyScalar(.5), _q.clone(), new THREE.Vector3(1, 1, 1));
    return this.add(key, new THREE.CylinderGeometry(r2, r, l, seg), m, color);
  }
  build(shadow = true) {
    const grp = new THREE.Group();
    for (const k in this.b) {
      const L = this.b[k]; let n = 0; for (const g of L) n += g.p.length / 3;
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3), V = new Float32Array(n * 2), C = new Float32Array(n * 3); let o = 0;
      for (const g of L) { P.set(g.p, o * 3); N.set(g.n, o * 3); V.set(g.u, o * 2); C.set(g.c, o * 3); o += g.p.length / 3; }
      const G = new THREE.BufferGeometry();
      G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      G.setAttribute('uv', new THREE.BufferAttribute(V, 2)); G.setAttribute('color', new THREE.BufferAttribute(C, 3));
      const mat = this.mats[k]; if (!mat) throw new Error('no material ' + k);
      const me = new THREE.Mesh(G, mat); me.name = k;
      me.castShadow = shadow && !mat.userData.noShadow; me.receiveShadow = !mat.userData.noShadow; grp.add(me);
    }
    return grp;
  }
}
// Side profile [[z,y],...] extruded across x with a bevel: used for vehicle bodies.
export function extrude(pts, width, bevel = .05, seg = 3) {
  const sh = pts instanceof THREE.Shape ? pts : new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: seg, curveSegments: 14 });
  g.translate(0, 0, -(width / 2 - bevel)); g.rotateY(-Math.PI / 2); return g; // shape x -> +z
}
