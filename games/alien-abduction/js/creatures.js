// Animals and people: smooth-blended volumes turned into meshes (surface nets), skinned to bones.
import * as THREE from 'three';
import { clamp, lerp, noise3, noise2, U, patch, TAU } from './util.js';

const hex = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const cap = (a, b, r1, r2, bone, col, k = .05) => ({ t: 0, a, b, r1, r2, bone, col: hex(col), k });
const ell = (c, r, bone, col, k = .05) => ({ t: 1, c, r, bone, col: hex(col), k });
const rbox = (c, r, rad, bone, col, k = .03) => ({ t: 2, c, r, rad, bone, col: hex(col), k });
const mir = p => { const q = { ...p }; for (const f of ['a', 'b', 'c']) if (q[f]) q[f] = [-q[f][0], q[f][1], q[f][2]]; if (typeof q.bone === 'string') q.bone = q.bone.replace(/L$/, 'R'); return q; };
const both = (...ps) => ps.flatMap(p => [p, mir(p)]);

function dist(p, x, y, z) {
  if (p.t === 0) {
    const [ax, ay, az] = p.a, bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az, px = x - ax, py = y - ay, pz = z - az;
    const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
    return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (p.r1 + (p.r2 - p.r1) * h);
  }
  const dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2];
  if (p.t === 1) {
    const [a, b, c] = p.r, k0 = Math.hypot(dx / a, dy / b, dz / c), k1 = Math.hypot(dx / (a * a), dy / (b * b), dz / (c * c));
    return k1 < 1e-6 ? -Math.min(a, b, c) : k0 * (k0 - 1) / k1;
  }
  const qx = Math.abs(dx) - p.r[0] + p.rad, qy = Math.abs(dy) - p.r[1] + p.rad, qz = Math.abs(dz) - p.r[2] + p.rad;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - p.rad;
}
export function meshSDF(prims, cell, opt = {}) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of prims) {
    const pts = p.t === 0 ? [[p.a, p.r1], [p.b, p.r2]] : [[p.c, 0]];
    for (const [q, r] of pts) for (let i = 0; i < 3; i++) { const e = p.t === 0 ? r : p.r[i]; lo[i] = Math.min(lo[i], q[i] - e); hi[i] = Math.max(hi[i], q[i] + e); }
    p.R = p.t === 0 ? 0 : Math.max(...p.r);
  }
  const pad = cell * 2.5 + (opt.pad || .03), n = [0, 0, 0];
  for (let i = 0; i < 3; i++) { lo[i] -= pad; hi[i] += pad; n[i] = Math.ceil((hi[i] - lo[i]) / cell) + 1; }
  const disp = opt.disp;
  const field = (x, y, z) => {
    let d = 1e3;
    for (const p of prims) { const e = dist(p, x, y, z), k = p.k, h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k * .25; }
    return disp ? d + disp(x, y, z) : d;
  };
  const [nx, ny, nz] = n, V = new Float32Array(nx * ny * nz);
  for (let k = 0, i = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let a = 0; a < nx; a++, i++) V[i] = field(lo[0] + a * cell, lo[1] + j * cell, lo[2] + k * cell);
  const idx = new Int32Array(nx * ny * nz).fill(-1), pos = [], tri = [], sy = nx, sz = nx * ny, off = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let a = 0; a < nx - 1; a++) {
    const i = a + j * sy + k * sz; let m = 0; for (let c = 0; c < 8; c++) if (V[i + off[c]] < 0) m |= 1 << c;
    if (m === 0 || m === 255) continue;
    let sx = 0, sY = 0, sZ = 0, ct = 0;
    for (const [p, q] of E) {
      const A = (m >> p) & 1, B = (m >> q) & 1; if (A === B) continue;
      const va = V[i + off[p]], vb = V[i + off[q]], t = va / (va - vb);
      sx += lerp(p & 1, q & 1, t); sY += lerp((p >> 1) & 1, (q >> 1) & 1, t); sZ += lerp((p >> 2) & 1, (q >> 2) & 1, t); ct++;
    }
    idx[i] = pos.length / 3; pos.push(lo[0] + (a + sx / ct) * cell, lo[1] + (j + sY / ct) * cell, lo[2] + (k + sZ / ct) * cell);
    const quad = (o, u, v) => { const s = V[i] < 0, t = V[i + o] < 0; if (s === t) return; const A = idx[i], B = idx[i - u], C = idx[i - u - v], D = idx[i - v]; if (A < 0 || B < 0 || C < 0 || D < 0) return; s ? tri.push(A, B, C, A, C, D) : tri.push(A, C, B, A, D, C); };
    if (j && k) quad(1, sy, sz); if (a && k) quad(sy, sz, 1); if (a && j) quad(sz, 1, sy);
  }
  const N = pos.length / 3, nor = new Float32Array(N * 3), col = new Float32Array(N * 3), e = cell * .5;
  const bones = opt.bones, bi = bones && Object.fromEntries(bones.map((b, i) => [b.name, i])), si = bones && new Uint16Array(N * 4), sw = bones && new Float32Array(N * 4), bd = bones && new Float32Array(bones.length);
  for (let i = 0; i < N; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let gx = field(x + e, y, z) - field(x - e, y, z), gy = field(x, y + e, z) - field(x, y - e, z), gz = field(x, y, z + e) - field(x, y, z - e); const l = 1 / (Math.hypot(gx, gy, gz) || 1);
    gx *= l; gy *= l; gz *= l; nor.set([gx, gy, gz], i * 3);
    let best = 0, bdv = 1e9, second = 1e9, si2 = 0; if (bones) bd.fill(1e9);
    prims.forEach((p, q) => { const d = dist(p, x, y, z) - (p.pri || 0); if (d < bdv) { second = bdv; si2 = best; bdv = d; best = q; } else if (d < second) { second = d; si2 = q; } if (bones) { const b = bi[p.bone]; if (d < bd[b]) bd[b] = d; } });
    let c = prims[best].col; const w = clamp(.5 - (second - bdv) / (cell * 1.2)) ; c = [0, 1, 2].map(t => lerp(c[t], prims[si2].col[t], w));
    if (opt.paint) c = opt.paint(x, y, z, c, prims[best], gx, gy, gz) || c;
    col.set(c, i * 3);
    if (bones) {
      const o = [...bd.keys()].sort((p, q) => bd[p] - bd[q]).slice(0, 4), s = opt.soft || .035; let t = 0; const ws = o.map(b => { const w = Math.exp(-(bd[b] - bd[o[0]]) / s); t += w; return w; });
      for (let q = 0; q < 4; q++) { si[i * 4 + q] = o[q] ?? 0; sw[i * 4 + q] = (ws[q] ?? 0) / t; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (bones) { g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); }
  g.setIndex(tri); g.computeBoundingSphere(); return g;
}

// ---------- four-legged animals ----------
function quad(o) {
  const { L, H, W, leg, col, legCol = col, neck, head, muzzle } = o, zf = L * .42, zb = -L * .42, by = H;
  const hz = zf + neck[1], hy = by + neck[0], P = [
    cap([0, by, zb * .8], [0, by + (o.slope || 0), zf * .85], W, W * .96, 'body', col, .12),
    ell([0, by - W * .28, -L * .03], [W * .96, W * (o.belly || 1), L * .42], 'body', col, .1),
    cap([0, by + W * .25, zf * .9], [0, hy, hz], neck[2], neck[3], 'neck', col, .12),
    cap([0, hy + .01, hz], [0, hy + head[0], hz + head[1]], head[2], head[3], 'head', col, .06),
  ];
  if (muzzle) P.push(ell([0, hy + head[0] + (muzzle[4] || 0), hz + head[1] + muzzle[3] * .3], [muzzle[0], muzzle[1], muzzle[2]], 'head', muzzle[5], .03));
  const nr = o.nostril; if (nr) P.push(...both({ ...ell([nr[0], hy + head[0] + nr[1], hz + head[1] + nr[2]], [nr[3], nr[3], nr[3]], 'head', '#1a0d0c', .008), pri: .012 }));
  const x = W * .56, kn = leg[2] ?? .48;
  for (const [s, z, r, bend] of [['F', zf * .82, leg[0], .02], ['B', zb * .86, leg[0] * 1.25, -L * .05]]) {
    const top = [x, by - W * .1, z], k = [x * 1.02, by * kn, z + bend], f = [x * 1.02, .07, z + bend * .5];
    P.push(...both(cap(top, k, r, leg[1] * 1.25, s + 'L', col, .08), cap(k, f, leg[1] * 1.1, leg[1] * .85, s + 'kL', legCol, .03), ell([f[0], .045, f[2] + leg[1] * .25], [leg[1] * 1.15, .05, leg[1] * 1.35], s + 'kL', o.hoof || '#1c1512', .012)));
  }
  const e = o.eye; P.push(...both({ ...ell([e[0], hy + e[1], hz + e[2]], [e[3], e[3], e[3]], 'head', '#050404', .006), pri: .012 }));
  const r = o.ear; if (r) P.push(...both(cap([r[0], hy + r[1], hz + r[2]], [r[3], hy + r[4], hz + r[5]], r[6], r[7], 'head', r[8] || col, .02)));
  const t = o.tail; if (t) { P.push(cap([0, by + W * .55, zb - W * .62], [0, by + t[0] * .5, zb - W * .7 - t[1] * .7], t[2], t[2] * .8, 'tail', col, .04), cap([0, by + t[0] * .5, zb - W * .7 - t[1] * .7], [0, by + t[0], zb - W * .7 - t[1]], t[2] * .8, t[3], 'tail', t[4] || col, .03)); }
  if (o.extra) P.push(...o.extra({ hy, hz, by, zb, zf, x }));
  const B = [{ name: 'root', p: [0, by, 0] }, { name: 'body', par: 'root', p: [0, by, 0] }, { name: 'neck', par: 'body', p: [0, by + W * .2, zf * .9] }, { name: 'head', par: 'neck', p: [0, hy, hz] }, { name: 'tail', par: 'body', p: [0, by + W * .5, zb - W * .6] }];
  for (const [s, z, bend] of [['F', zf * .82, .02], ['B', zb * .86, -L * .05]]) for (const d of ['L', 'R']) { const m = d === 'L' ? 1 : -1; B.push({ name: s + d, par: 'body', p: [m * x, by - W * .1, z] }, { name: s + 'k' + d, par: s + d, p: [m * x, by * kn, z + bend] }); }
  return { prims: P, bones: B, quad: true };
}
// ---------- people ----------
function human(o) {
  const s = o.skin || '#c98f6c', sh = o.shirt, pt = o.pants, bt = o.boots || '#241a14', w = o.wide || 1, P = [
    ell([0, .96, 0], [.165 * w, .13, .125 * w], 'hips', pt, .06), cap([0, 1.05, 0], [0, 1.36, .0], .145 * w, .165 * w, 'spine', sh, .06),
    ell([0, 1.4, 0], [.2 * w, .1, .11 * w], 'spine', sh, .06), cap([0, 1.46, 0], [0, 1.56, .015], .056, .055, 'head', s, .03),
    ell([0, 1.69, .02], [.088, .118, .105], 'head', s, .03), ell([0, 1.625, .05], [.06, .05, .062], 'head', s, .03), ell([0, 1.675, .125], [.016, .026, .022], 'head', s, .012),
    ...both(ell([.09, 1.68, .015], [.014, .032, .022], 'head', s, .01), { ...ell([.034, 1.705, .108], [.013, .012, .012], 'head', '#0a0808', .004), pri: .008 }),
    ...both(cap([.2 * w, 1.4, 0], [.27 * w, 1.13, -.01], .062, .05, 'armL', sh, .05), cap([.27 * w, 1.13, -.01], [.28 * w, .9, .05], .046, .036, 'foreL', o.sleeve || sh, .03), ell([.282 * w, .84, .065], [.032, .055, .04], 'foreL', s, .02)),
    ...both(cap([.09 * w, .94, 0], [.1, .52, .015], .092 * w, .066, 'legL', pt, .04), cap([.1, .52, .015], [.1, .12, -.01], .062, .048, 'shinL', pt, .03), cap([.1, .06, -.02], [.105, .045, .12], .052, .045, 'shinL', bt, .015)),
  ];
  if (o.hair) P.push(ell([0, 1.748, -.022], [.106, .102, .112], 'head', o.hair, .012), ...(o.hat ? [] : [{ ...cap([-.055, 1.8, .06], [.05, 1.812, .064], .032, .036, 'head', o.hair, .02), pri: .006 }, { ...cap([.02, 1.815, .02], [.07, 1.79, .06], .036, .026, 'head', o.hair, .02), pri: .006 }]), ...(o.long ? [cap([0, 1.7, -.07], [0, 1.44, -.085], .088, .058, 'head', o.hair, .03), ...both({ ...cap([.088, 1.745, .02], [.1, 1.54, .0], .034, .026, 'head', o.hair, .02), pri: .006 })] : both(cap([.09, 1.74, .0], [.092, 1.69, -.005], .018, .012, 'head', o.hair, .01))));
  if (o.hat === 'brim') P.push(ell([0, 1.775, .01], [.2, .016, .215], 'head', o.hatC, .012), cap([0, 1.79, .005], [0, 1.86, 0], .1, .085, 'head', o.hatC, .015));
  if (o.hat === 'cap') P.push(ell([0, 1.77, .01], [.1, .07, .108], 'head', o.hatC, .01), ell([0, 1.755, .13], [.075, .012, .075], 'head', o.hatC, .01));
  if (o.hat === 'police') P.push(cap([0, 1.775, .01], [0, 1.8, .01], .1, .11, 'head', o.hatC, .01), ell([0, 1.835, .015], [.145, .03, .145], 'head', o.hatC, .015), ell([0, 1.77, .115], [.08, .01, .06], 'head', '#050505', .006), ell([0, 1.815, .12], [.018, .022, .012], 'head', '#e8c45a', .004));
  if (o.hat === 'beanie') P.push(ell([0, 1.755, .005], [.104, .095, .114], 'head', o.hatC, .01), ell([0, 1.86, 0], [.035, .035, .035], 'head', '#eeeeee', .01));
  if (o.hat === 'bucket') P.push(ell([0, 1.765, .01], [.17, .022, .18], 'head', o.hatC, .015), cap([0, 1.78, .005], [0, 1.83, 0], .105, .09, 'head', o.hatC, .015));
  if (o.hat === 'hard') P.push(ell([0, 1.775, 0], [.115, .1, .13], 'head', o.hatC, .01), ell([0, 1.76, .02], [.135, .012, .16], 'head', o.hatC, .008));
  if (o.hat === 'helmet') P.push({ ...ell([0, 1.71, -.005], [.135, .15, .15], 'head', o.hatC, .01), pri: .01 }, { ...ell([0, 1.7, .075], [.1, .055, .085], 'head', '#0a1014', .01), pri: .03 });
  if (o.hat === 'nightcap') P.push(cap([0, 1.79, 0], [0, 1.9, -.05], .1, .06, 'head', o.hatC, .02), cap([0, 1.9, -.05], [.1, 1.86, -.17], .055, .022, 'head', o.hatC, .03), ell([.115, 1.82, -.19], [.036, .036, .036], 'head', '#ffffff', .01), cap([-.07, 1.775, .02], [.07, 1.775, .02], .05, .05, 'head', '#ffffff', .03));
  if (o.hat === 'beret') P.push(ell([.03, 1.8, 0], [.13, .04, .13], 'head', o.hatC, .02));
  if (o.tie) P.push({ ...cap([0, 1.42, .1], [0, 1.16, .15], .016, .03, 'spine', o.tie, .006), pri: .012 }, { ...cap([0, 1.44, .09], [0, 1.2, .135], .045, .012, 'spine', '#f2f0ea', .006), pri: .006 });
  if (o.gown) P.push(cap([0, 1.0, 0], [0, .42, 0], .17, .27, 'hips', o.gown, .04));
  if (o.beard) P.push(ell([0, 1.61, .055], [.07, .06, .065], 'head', o.beard, .02));
  if (o.straps) P.push(...both({ ...cap([.09, 1.44, .06], [.09, 1.12, .135], .022, .022, 'spine', pt, .008), pri: .01 }), { ...rbox([0, 1.2, .13], [.1, .1, .03], .02, 'spine', pt, .02), pri: .01 });
  if (o.apron) P.push({ ...rbox([0, 1.0, .1], [.13, .2, .04], .03, 'hips', o.apron, .02), pri: .008 });
  if (o.pack) P.push(rbox([0, 1.27, -.2], [.15, .2, .09], .06, 'spine', o.pack, .02), cap([-.14, 1.5, -.2], [.14, 1.5, -.2], .06, .06, 'spine', '#c9b98a', .015));
  if (o.belt) P.push({ ...ell([0, 1.03, 0], [.172 * w, .022, .14 * w], 'hips', o.belt, .005), pri: .01 }, { ...ell([.07, 1.36, .15], [.02, .024, .012], 'spine', '#e8c45a', .004), pri: .01 });
  if (o.skirt) P.push(cap([0, .98, 0], [0, .72, 0], .16, .23, 'hips', o.skirt, .03));
  if (o.extra) P.push(...o.extra);
  const B = [{ name: 'root', p: [0, .96, 0] }, { name: 'hips', par: 'root', p: [0, .96, 0] }, { name: 'spine', par: 'hips', p: [0, 1.05, 0] }, { name: 'head', par: 'spine', p: [0, 1.5, 0] }];
  for (const [d, m] of [['L', 1], ['R', -1]]) B.push({ name: 'arm' + d, par: 'spine', p: [m * .2 * w, 1.4, 0] }, { name: 'fore' + d, par: 'arm' + d, p: [m * .27 * w, 1.13, -.01] }, { name: 'leg' + d, par: 'hips', p: [m * .09 * w, .93, 0] }, { name: 'shin' + d, par: 'leg' + d, p: [m * .1, .52, .015] });
  return { prims: P, bones: B, human: true, face: o.hat === 'helmet' ? null : { hair: o.hat === 'nightcap' ? '#5a4230' : o.hair || o.beard || '#3a2a1c', beard: o.beard } };
}
// Eyes, brows and a mouth, so faces read in close-up. Two versions: calm and open-mouthed.
let faceM; function faceGeo(f, h, open) {
  const G = [], add = (g, c, x = 0, y = 0, z = 0) => { g = g.index ? g.toNonIndexed() : g; g.translate(x - h[0], y - h[1], z - h[2]); const n = g.attributes.position.count, C = new Float32Array(n * 3), k = hex(c); for (let i = 0; i < n; i++) C.set(k, i * 3); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); G.push(g); }, tube = (p, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map(q => new THREE.Vector3(...q))), 14, r, 8);
  for (const m of [-1, 1]) { add(new THREE.SphereGeometry(open ? .0185 : .0165, 16, 12), '#f1ece0', m * .034, 1.705, .108); add(new THREE.SphereGeometry(.0088, 14, 10), '#2a1a10', m * .0335, 1.705, .1195 + (open ? .002 : 0)); add(tube([[m * .017, 1.733 + (open ? .012 : 0), .116], [m * .036, 1.741 + (open ? .012 : 0), .113], [m * .057, 1.733 + (open ? .008 : 0), .098]], .0056), f.hair); }
  const z = f.beard ? .121 : .113; if (open) { const e = new THREE.SphereGeometry(1, 18, 14); e.scale(.016, .02, .008); add(e, '#2a0c0a', 0, 1.614, z); } else add(tube([[-.026, 1.622, z - .008], [0, 1.617, z], [.026, 1.622, z - .008]], .0046), '#7c3a30');
  const n = G.reduce((a, g) => a + g.attributes.position.count, 0), o = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) { const A = new Float32Array(n * 3); let q = 0; for (const g of G) { A.set(g.attributes[k].array, q); q += g.attributes[k].array.length; } o.setAttribute(k, new THREE.BufferAttribute(A, 3)); } return o;
}
// A cartoon spacefarer: huge head, noodle limbs, three fingers.
function alien(o) {
  const w = o.w, s = o.skin, u = o.suit, T = o.tall || 0, hy = 1.05 + T, P = [
    ell([0, .58, 0], [.13 * w, .17, .115 * w], 'spine', u, .05), ell([0, .45, 0], [.12 * w, .09, .11 * w], 'hips', u, .05), { ...ell([0, .5, 0], [.128 * w, .02, .118 * w], 'hips', o.trim, .006), pri: .008 }, { ...ell([.05, .64, .105 * w], [.03, .03, .02], 'spine', o.trim, .005), pri: .008 },
    cap([0, .7, 0], [0, .86 + T + (o.neck || 0), .0], .036, .038, 'head', s, .04), { ...ell([0, .735, 0], [.07, .025, .065], 'spine', o.trim, .01), pri: .006 },
    ell([0, hy + .03, -.02], [.25, .225, .23], 'head', s, .06), ell([0, hy - .1, .05], [.14 * (o.jaw || 1), .11, .125], 'head', s, .07),
    ...both(cap([.12 * w, .68, 0], [.22 * w + .02, .52, .02], .042, .032, 'armL', u, .04), cap([.22 * w + .02, .52, .02], [.25 * w + .04, .36, .05], .03, .024, 'foreL', u, .02), ell([.255 * w + .04, .33, .055], [.034, .034, .026], 'foreL', s, .015),
      ...[-1, 0, 1].map(i => cap([.255 * w + .04 + i * .018, .32, .06], [.258 * w + .04 + i * .032, .235, .07 + (i ? 0 : .012)], .014, .013, 'foreL', s, .01))),
    ...both(cap([.07 * w, .42, 0], [.085 * w, .24, .01], .058, .042, 'legL', u, .03), cap([.085 * w, .24, .01], [.085 * w, .07, 0], .04, .034, 'shinL', u, .02), ell([.09 * w, .035, .045], [.05, .035, .09], 'shinL', o.trim, .012)),
  ];
  if (o.ant) P.push(...both(cap([.08, hy + .22, -.02], [.16, hy + .4, .02], .016, .011, 'head', s, .02), ell([.165, hy + .42, .025], [.036, .036, .036], 'head', '#ffd34a', .01)));
  const B = [{ name: 'root', p: [0, .42, 0] }, { name: 'hips', par: 'root', p: [0, .42, 0] }, { name: 'spine', par: 'hips', p: [0, .5, 0] }, { name: 'head', par: 'spine', p: [0, .76, 0] }];
  for (const [d, m] of [['L', 1], ['R', -1]]) B.push({ name: 'arm' + d, par: 'spine', p: [m * .12 * w, .68, 0] }, { name: 'fore' + d, par: 'arm' + d, p: [m * (.22 * w + .02), .52, .02] }, { name: 'leg' + d, par: 'hips', p: [m * .07 * w, .42, 0] }, { name: 'shin' + d, par: 'leg' + d, p: [m * .085 * w, .24, .01] });
  return { prims: P, bones: B, human: true, hy };
}
// The visitors people describe: slim body, long arms, an odd head.
function being(o) {
  const s = o.skin, u = o.suit || s, b = o.build || 1, H = o.head || 1, a = o.arm || 1, hy = 1.06, yh = .8 - .47 * a, P = [
    ell([0, .7, 0], [.1 * b, .15, .072 * b], 'spine', u, .05), ell([0, .54, 0], [.086 * b, .075, .068 * b], 'hips', u, .05), cap([0, .82, 0], [0, .93, .005], .026 * b, .03 * b, 'head', o.neck || s, .035),
    ell([0, hy + .03 * H, -.015], [.132 * H, .14 * H, .145 * H], 'head', o.cap || s, .05), ell([0, hy - .075 * H, .04 * H], [.062 * H * (o.jaw || 1), .075 * H, .068 * H], 'head', o.cap || s, .06),
    ...both(cap([.1 * b, .8, 0], [.155 * b, .8 - .25 * a, .01], .025 * b, .021 * b, 'armL', u, .03), cap([.155 * b, .8 - .25 * a, .01], [.17 * b, yh, .04], .02 * b, .015 * b, 'foreL', u, .02)),
    ...both(cap([.045 * b, .5, 0], [.055 * b, .27, .01], .038 * b, .029 * b, 'legL', u, .03), cap([.055 * b, .27, .01], [.055 * b, .06, 0], .027 * b, .021 * b, 'shinL', u, .02), ell([.057 * b, .03, .035], [.032 * b, .028, .072], 'shinL', o.boot || u, .015)),
  ];
  if (o.claw) P.push(...both(cap([.17 * b, yh, .04], [.215 * b, yh - .11, .06], .017, .009, 'foreL', s, .012), cap([.17 * b, yh, .04], [.135 * b, yh - .11, .06], .017, .009, 'foreL', s, .012)));
  else P.push(...both(ell([.172 * b, yh - .02, .045], [.022, .028, .016], 'foreL', s, .015), ...[-1, 0, 1].map(i => cap([.172 * b + i * .013, yh - .035, .046], [.174 * b + i * .022, yh - .125, .062], .0105, .0095, 'foreL', s, .008))));
  if (o.eyes) { const q = (o.es || 1) * H; P.push(...both({ ...ell([.05 * H, hy - .008 * q, .112 * H], [.036 * q, .025 * q, .024 * q], 'head', o.eyes, .008), pri: .014 }, { ...ell([.05 * H + .032 * q, hy + .018 * q, .112 * H - .024 * q], [.033 * q, .028 * q, .034 * q], 'head', o.eyes, .008), pri: .014 })); P.push({ ...ell([0, hy - .108 * H, .1 * H], [.024 * H, .0045, .014], 'head', o.lip || '#3a302e', .004), pri: .009 }); }
  if (o.visor) P.push({ ...ell([0, hy + .01, .075 * H], [.1 * H, .06 * H, .085 * H], 'head', o.visor, .008), pri: .014 });
  if (o.ears) P.push(...both(cap([.1 * H, hy + .02, 0], [.21 * H, hy + .03, 0], .03, .009, 'head', s, .02)), cap([0, hy - .01, .11 * H], [0, hy - .02, .24 * H], .03, .01, 'head', s, .02));
  if (o.belt) P.push({ ...ell([0, .6, 0], [.1 * b, .022, .08 * b], 'hips', o.belt, .006), pri: .008 });
  const B = [{ name: 'root', p: [0, .5, 0] }, { name: 'hips', par: 'root', p: [0, .5, 0] }, { name: 'spine', par: 'hips', p: [0, .58, 0] }, { name: 'head', par: 'spine', p: [0, .86, 0] }];
  for (const [d, m] of [['L', 1], ['R', -1]]) B.push({ name: 'arm' + d, par: 'spine', p: [m * .1 * b, .8, 0] }, { name: 'fore' + d, par: 'arm' + d, p: [m * .155 * b, .8 - .25 * a, .01] }, { name: 'leg' + d, par: 'hips', p: [m * .045 * b, .5, 0] }, { name: 'shin' + d, par: 'leg' + d, p: [m * .055 * b, .27, .01] });
  return { prims: P, bones: B, human: true, hy };
}
function robot() {
  const c = '#8d979c', d = '#4a5358', P = [rbox([0, .72, 0], [.15, .17, .1], .02, 'spine', c, .01), rbox([0, .5, 0], [.11, .05, .08], .015, 'hips', d, .01), cap([0, .88, 0], [0, .95, 0], .035, .035, 'head', d, .01), rbox([0, 1.05, 0], [.12, .1, .11], .03, 'head', c, .01), { ...rbox([0, 1.07, .1], [.085, .022, .02], .008, 'head', '#ffb030', .004), pri: .012 }, cap([0, 1.14, 0], [0, 1.24, 0], .008, .008, 'head', d, .005), ell([0, 1.25, 0], [.018, .018, .018], 'head', '#ff5a30', .005), { ...rbox([0, .76, .095], [.08, .05, .012], .006, 'spine', '#2f8f88', .004), pri: .01 },
    ...both(cap([.17, .82, 0], [.2, .6, .01], .034, .03, 'armL', d, .01), cap([.2, .6, .01], [.2, .4, .05], .03, .036, 'foreL', c, .01), cap([.2, .38, .06], [.235, .29, .08], .014, .01, 'foreL', d, .008), cap([.2, .38, .06], [.165, .29, .08], .014, .01, 'foreL', d, .008)), ...both(cap([.07, .48, 0], [.075, .27, .01], .04, .036, 'legL', d, .01), cap([.075, .27, .01], [.075, .08, 0], .038, .044, 'shinL', c, .01), rbox([.078, .035, .03], [.05, .035, .09], .012, 'shinL', d, .008))];
  const B = [{ name: 'root', p: [0, .5, 0] }, { name: 'hips', par: 'root', p: [0, .5, 0] }, { name: 'spine', par: 'hips', p: [0, .56, 0] }, { name: 'head', par: 'spine', p: [0, .9, 0] }];
  for (const [e, m] of [['L', 1], ['R', -1]]) B.push({ name: 'arm' + e, par: 'spine', p: [m * .17, .82, 0] }, { name: 'fore' + e, par: 'arm' + e, p: [m * .2, .6, .01] }, { name: 'leg' + e, par: 'hips', p: [m * .07, .48, 0] }, { name: 'shin' + e, par: 'leg' + e, p: [m * .075, .27, .01] });
  return { prims: P, bones: B, human: true, hy: 1.05 };
}
const tint = (c, k) => c.map(v => v * k);
const furP = (amt, f) => (x, y, z, c) => tint(c, 1 - amt * .5 + amt * noise3(x * f, y * f * .5, z * f));
const W3 = hex('#efe9dd'), BK = hex('#171310');

const antler = (hy, hz, s = 1, c = '#8d7355') => both(
  cap([.045 * s, hy + .1 * s, hz - .02], [.17 * s, hy + .34 * s, hz - .12 * s], .017 * s, .014 * s, 'head', c, .012), cap([.17 * s, hy + .34 * s, hz - .12 * s], [.2 * s, hy + .56 * s, hz + .04 * s], .014 * s, .007 * s, 'head', c, .012),
  cap([.12 * s, hy + .24 * s, hz - .08 * s], [.13 * s, hy + .4 * s, hz + .06 * s], .012 * s, .006 * s, 'head', c, .01), cap([.185 * s, hy + .44 * s, hz - .05 * s], [.29 * s, hy + .55 * s, hz - .08 * s], .011 * s, .006 * s, 'head', c, .01));

const DEF = {
  cow: { cell: .026, s: 1.15, m: () => quad({ L: 1.62, H: 1.08, W: .37, belly: 1.12, leg: [.135, .062], col: '#efe9dd', legCol: '#d9d0c2', neck: [.2, .36, .26, .19], head: [-.16, .4, .165, .115], muzzle: [.125, .1, .1, .1, -.01, '#c98d84'], nostril: [.05, .005, .125, .02], eye: [.142, -.02, .13, .027], ear: [.13, .1, -.02, .34, .05, -.05, .045, .032, '#2a211c'], tail: [-.62, .1, .035, .05, '#2a211c'],
      extra: ({ hy, hz, zb }) => [...both(cap([.09, hy + .13, hz], [.2, hy + .25, hz + .03], .032, .012, 'head', '#d8c7a0', .015)), ell([0, .66, zb * .55], [.17, .13, .19], 'body', '#d79a90', .05), ...both(cap([.07, .58, zb * .55 + .06], [.07, .51, zb * .55 + .06], .022, .017, 'body', '#c98078', .01), cap([.07, .58, zb * .55 - .07], [.07, .51, zb * .55 - .07], .022, .017, 'body', '#c98078', .01))] }),
    paint: (x, y, z, c, p) => { if (p.col[1] < p.col[0] * .8 || p.col[0] < .4 || p.bone.includes('k')) return c; if (p.bone === 'head' && Math.abs(x) < .045 && z > .9) return W3; const n = noise3(x * 1.9 + 5, y * 1.9 + 2, z * 1.9 + 9) + .12 * noise3(x * 9, y * 9, z * 9); return n > .56 ? BK : tint(W3, .9 + .12 * noise3(x * 30, y * 30, z * 30)); } },
  prize: { from: 'cow', paint: (x, y, z, c, p) => p.col[1] < p.col[0] * .8 ? c : hex(noise3(x * 1.9 + 5, y * 1.9 + 2, z * 1.9 + 9) > .55 ? '#c07a10' : '#ffce4a'), metal: .85, rough: .32 },
  horse: { cell: .027, s: 1.12, m: () => quad({ L: 1.7, H: 1.22, W: .32, leg: [.13, .055, .5], col: '#6b3d22', legCol: '#2a1912', neck: [.62, .32, .23, .13], head: [-.26, .4, .125, .082], muzzle: [.075, .075, .08, .06, 0, '#2b1c17'], nostril: [.034, .015, .1, .016], eye: [.1, -.03, .1, .022], ear: [.055, .1, -.03, .075, .24, -.02, .032, .012], tail: [-.72, .22, .05, .07, '#160f0c'],
      extra: ({ hy, hz, by, zf }) => [cap([0, hy + .15, hz - .06], [0, by + .42, zf * .75], .045, .06, 'neck', '#160f0c', .03), cap([0, hy + .14, hz], [0, hy + .02, hz + .1], .035, .015, 'head', '#160f0c', .02)] }), paint: furP(.25, 9) },
  pig: { cell: .02, s: 1.1, m: () => quad({ L: 1.02, H: .56, W: .27, belly: 1.05, leg: [.1, .05, .42], col: '#dd9a8c', neck: [.04, .2, .24, .19], head: [-.06, .24, .17, .1], muzzle: [.07, .066, .05, .1, 0, '#c9796d'], nostril: [.026, .01, .072, .014], eye: [.115, .05, .15, .018], ear: [.1, .14, .02, .15, .23, .1, .045, .018], tail: [.1, .08, .018, .014] }), paint: (x, y, z, c) => noise3(x * 3 + 3, y * 3, z * 3) > .72 ? tint(c, .45) : tint(c, .9 + .15 * noise3(x * 30, y * 30, z * 30)) },
  sheep: { cell: .022, s: 1.1, m: () => quad({ L: .98, H: .72, W: .3, belly: 1.05, leg: [.1, .04, .42], col: '#e9e1d0', legCol: '#26201c', neck: [.17, .2, .2, .12], head: [-.12, .22, .095, .062], muzzle: [.056, .05, .06, .02, 0, '#26201c'], eye: [.07, 0, .1, .016], ear: [.07, .03, .02, .18, 0, .01, .026, .018, '#26201c'], tail: [-.16, .06, .05, .045],
      extra: ({ hy, hz }) => [cap([0, hy + .01, hz + .05], [0, hy - .12, hz + .23], .09, .06, 'head', '#26201c', .02)] }), paint: (x, y, z, c, p) => p.col[0] > .5 ? tint(W3, .62 + .5 * noise3(x * 16, y * 16, z * 16)) : c, disp: (x, y, z) => y > .4 && z < .62 ? -.05 * Math.abs(noise3(x * 11, y * 11, z * 11) - .5) * 2 + .012 : 0 },
  dog: { cell: .015, s: 1.1, m: () => quad({ L: .74, H: .5, W: .135, leg: [.062, .03, .5], col: '#26211f', legCol: '#e4dccd', hoof: '#e4dccd', neck: [.2, .12, .1, .075], head: [-.05, .2, .085, .042], muzzle: [.03, .025, .03, .1, .012, '#0b0909'], eye: [.055, .02, .09, .013], ear: [.05, .07, 0, .065, .16, .0, .026, .01], tail: [.16, .2, .035, .02, '#e4dccd'] }), paint: (x, y, z, c, p) => p.col[0] < .03 ? c : z > .3 && Math.abs(x) < .035 + (y < .55 ? .06 : 0) ? hex('#e4dccd') : tint(c, .8 + .4 * noise3(x * 40, y * 20, z * 40)) },
  deer: { cell: .02, s: 1.15, m: () => quad({ L: 1.16, H: .92, W: .2, leg: [.09, .032, .5], col: '#8a5f3c', legCol: '#6e4a30', neck: [.42, .22, .125, .078], head: [-.1, .25, .082, .048], muzzle: [.034, .03, .03, .06, .005, '#0f0b0a'], eye: [.066, .012, .09, .018], ear: [.05, .05, -.02, .19, .14, -.05, .032, .014], tail: [-.02, .08, .04, .025, '#f1ece2'], extra: ({ hy, hz }) => antler(hy, hz, 1.05) }), paint: (x, y, z, c, p, nx, ny) => p.col[0] < .05 ? c : ny < -.55 && p.bone === 'body' ? hex('#e8dcc6') : p.bone === 'body' && ny > .1 && noise3(x * 13, y * 13, z * 13) > .8 ? hex('#d9bf99') : tint(c, .8 + .35 * noise3(x * 25, y * 12, z * 25)) },
  jackalope: { cell: .013, s: 1.5, m: () => quad({ L: .4, H: .24, W: .115, belly: 1.1, leg: [.055, .024, .4], col: '#a98a63', hoof: '#cbb490', neck: [.12, .05, .075, .065], head: [-.02, .09, .068, .042], muzzle: [.03, .026, .026, .03, 0, '#d9c7a6'], eye: [.05, .015, .05, .014], ear: [.03, .05, -.02, .055, .29, -.08, .024, .015], tail: [.04, .03, .04, .035, '#f4efe6'], extra: ({ hy, hz }) => antler(hy, hz + .02, .55, '#6d5338') }), paint: furP(.4, 40) },
  chicken: { cell: .013, s: 1.35, m: () => { const c = '#e8ddc8', P = [ell([0, .27, -.01], [.105, .11, .16], 'body', c, .04), cap([0, .32, -.12], [0, .45, -.23], .06, .035, 'body', '#6d3f22', .03), cap([0, .34, .1], [0, .46, .14], .06, .042, 'neck', c, .03), ell([0, .49, .15], [.04, .045, .048], 'head', c, .02), cap([0, .485, .19], [0, .475, .23], .016, .004, 'head', '#e0a030', .006), ell([0, .545, .155], [.009, .028, .04], 'head', '#c41f1a', .006), ell([0, .445, .19], [.01, .026, .014], 'head', '#c41f1a', .006), ...both({ ...ell([.036, .497, .17], [.009, .009, .009], 'head', '#050404', .003), pri: .006 }, ell([.1, .28, -.02], [.03, .075, .12], 'wingL', '#c9a988', .02), cap([.05, .19, 0], [.05, .03, .01], .02, .011, 'FL', '#d99a35', .01), cap([.05, .02, -.02], [.05, .015, .07], .01, .008, 'FL', '#d99a35', .006))]; return { prims: P, bird: true, bones: [{ name: 'root', p: [0, .27, 0] }, { name: 'body', par: 'root', p: [0, .27, 0] }, { name: 'neck', par: 'body', p: [0, .34, .1] }, { name: 'head', par: 'neck', p: [0, .47, .14] }, { name: 'wingL', par: 'body', p: [.09, .34, .03] }, { name: 'wingR', par: 'body', p: [-.09, .34, .03] }, { name: 'FL', par: 'body', p: [.05, .2, 0] }, { name: 'FR', par: 'body', p: [-.05, .2, 0] }] }; }, paint: furP(.35, 60) },
  farmer: { cell: .019, s: 1.12, m: () => human({ shirt: '#a33226', pants: '#2f4a72', straps: 1, hat: 'brim', hatC: '#c8a35c', beard: '#8a8378', wide: 1.12 }), paint: (x, y, z, c, p) => p.col[0] > .3 && p.col[1] < .06 ? ((Math.floor(x * 26 + 50) + Math.floor(y * 26)) % 2 ? tint(c, .45) : c) : tint(c, .85 + .25 * noise3(x * 40, y * 40, z * 40)) },
  waitress: { cell: .019, s: 1.08, m: () => human({ skin: '#8a5a3e', shirt: '#5fb7b0', pants: '#8a5a3e', skirt: '#5fb7b0', apron: '#f2eee6', hair: '#1d130f', long: 1, boots: '#f2eee6', sleeve: '#8a5a3e', wide: .92 }) },
  tourist: { cell: .019, s: 1.1, m: () => human({ skin: '#e0a98a', shirt: '#e08a2a', pants: '#b9a582', hair: '#5d3a1e', sleeve: '#e0a98a', hat: 'cap', hatC: '#1e6f8f', wide: 1.15 }), paint: (x, y, z, c, p) => p.bone === 'spine' || p.bone.startsWith('arm') ? (noise3(x * 14, y * 14, z * 14) > .62 ? hex('#fff3c8') : c) : c },
  trucker: { cell: .019, s: 1.14, m: () => human({ skin: '#c4886a', shirt: '#33383a', pants: '#27364e', hat: 'cap', hatC: '#b0261e', beard: '#33231a', wide: 1.25 }) },
  camper: { cell: .019, s: 1.1, m: () => human({ skin: '#d8a07f', shirt: '#c7472c', pants: '#46503a', hat: 'beanie', hatC: '#e0b23a', pack: '#2f6b5e', boots: '#5a3b22' }), paint: (x, y, z, c, p) => p.bone === 'spine' && p.col[0] > .4 && Math.sin(y * 70) > .3 ? tint(c, .82) : c },
  cop: { cell: .019, s: 1.14, m: () => human({ skin: '#b77e5c', shirt: '#1f2c45', pants: '#151d2e', hat: 'police', hatC: '#141c2d', belt: '#0b0b0c', boots: '#0b0b0c', wide: 1.1 }) },
  bigfoot: { cell: .024, s: 1.5, m: () => human({ skin: '#6b4a35', shirt: '#3f2818', pants: '#3f2818', boots: '#3a2417', hair: '#35200f', beard: '#3f2818', wide: 1.35 }), paint: furP(.7, 34), disp: (x, y, z) => -.035 * noise3(x * 22, y * 7, z * 22) },
  man: { cell: .019, s: 1.1, m: () => human({ skin: '#d2a07e', shirt: '#5a4632', pants: '#3a4454', hair: '#2c1f16', wide: 1.05 }) },
  woman: { cell: .019, s: 1.05, m: () => human({ skin: '#c98d6d', shirt: '#7a2f45', pants: '#2c3140', hair: '#6b3a1c', long: 1, wide: .92, boots: '#3a1a22' }) },
  suit: { cell: .019, s: 1.1, m: () => human({ skin: '#b98465', shirt: '#23272f', pants: '#23272f', hair: '#1a1512', tie: '#a3271f', boots: '#0b0b0c' }) },
  soldier: { cell: .019, s: 1.12, m: () => human({ skin: '#b8825e', shirt: '#4c5a34', pants: '#4c5a34', hat: 'beret', hatC: '#5a1f1c', belt: '#23210f', boots: '#15120d', wide: 1.08 }), paint: (x, y, z, c, p) => p.col[1] > p.col[0] && noise3(x * 11, y * 11, z * 11) > .56 ? tint(c, .5) : c },
  guard: { cell: .019, s: 1.12, m: () => human({ skin: '#c08a68', shirt: '#6d7f94', pants: '#1c2230', hat: 'police', hatC: '#1c2230', belt: '#0b0b0c', boots: '#0b0b0c', wide: 1.1 }) },
  sleeper: { cell: .019, s: 1.1, m: () => human({ skin: '#dba685', shirt: '#6f93c9', pants: '#6f93c9', boots: '#dba685', hat: 'nightcap', hatC: '#6f93c9', wide: 1.06 }), paint: (x, y, z, c, p) => p.col[2] > p.col[0] * 1.6 && Math.sin((p.bone === 'head' ? y : x) * 95) > .1 ? hex('#f4f2ec') : c },
  sleeperw: { cell: .019, s: 1.05, m: () => human({ skin: '#a8714f', shirt: '#e6a3b4', pants: '#a8714f', gown: '#e6a3b4', boots: '#f2c94c', hair: '#17100c', long: 1, wide: .92 }), paint: (x, y, z, c, p) => p.col[0] > .6 && p.col[2] > .3 && noise3(x * 26, y * 26, z * 26) > .72 ? hex('#ffffff') : c },
  angler: { cell: .019, s: 1.1, m: () => human({ skin: '#cf9875', shirt: '#e8b41f', pants: '#e8b41f', hat: 'bucket', hatC: '#e8b41f', beard: '#c9c2b4', boots: '#23382c', wide: 1.18 }) },
  forester: { cell: .019, s: 1.12, m: () => human({ skin: '#c98f6c', shirt: '#e0641e', pants: '#3c3a33', hat: 'hard', hatC: '#f1c21b', beard: '#4a2e1a', boots: '#3b2616', wide: 1.14 }), paint: (x, y, z, c, p) => p.bone === 'spine' && p.col[0] > .5 && Math.abs(y - 1.22) < .03 ? hex('#f3f5da') : c },
  rider: { cell: .019, s: 1.1, m: () => human({ skin: '#c98f6c', shirt: '#17181b', pants: '#1f2740', hat: 'helmet', hatC: '#c22a1e', boots: '#0b0b0c' }) },
  calf: { from: 'cow', scale: .62, paint: (x, y, z, c, p) => DEF.cow.paint(x + 3.1, y, z + 1.7, c, p, 0, 0, 0) },
  crewA: { cell: .0135, s: 1, m: () => alien({ skin: '#7fbf6a', suit: '#d9dde0', trim: '#e0641e', w: 1 }), paint: furP(.12, 30) },
  crewB: { cell: .0135, s: 1, m: () => alien({ skin: '#8fa9c4', suit: '#e2a92c', trim: '#23323c', w: 1.5, jaw: 1.35, neck: .04 }), paint: furP(.12, 30) },
  crewC: { cell: .0135, s: 1, m: () => alien({ skin: '#c58ad0', suit: '#2f7f7a', trim: '#f3ead7', w: .86, tall: .1, ant: 1 }), paint: (x, y, z, c, p) => p.bone === 'head' && noise3(x * 20, y * 20, z * 20) > .7 ? tint(c, .72) : c },
  grey: { cell: .0125, s: .98, m: () => being({ skin: '#a3aca6', eyes: '#050608', head: 1.16, build: .88, arm: 1.08 }), paint: (x, y, z, c, p) => c[0] < .02 ? c : tint(c, .82 + .28 * noise3(x * 16, y * 16, z * 16)) },
  shade: { cell: .0135, s: 1.72, m: () => being({ skin: '#24242c', suit: '#15161b', eyes: '#ff2a12', es: .62, head: .84, build: .95, arm: 1.2 }), paint: (x, y, z, c, p) => c[0] > .8 ? tint(c, 1.7) : tint(c, .7 + .5 * noise3(x * 14, y * 14, z * 14)) },
  claw: { cell: .0135, s: 1.42, m: () => being({ skin: '#a09a8c', claw: 1, ears: 1, build: 1.35, head: .9 }), paint: (x, y, z, c) => tint(c, .7 + .34 * (.5 + .5 * Math.sin(y * 150 + 3 * noise3(x * 20, y * 8, z * 20)))) },
  silver: { cell: .0135, s: 1.34, m: () => being({ skin: '#cfd6da', suit: '#c3ccd1', cap: '#c3ccd1', visor: '#0a1016', build: 1.3, head: 1.02, belt: '#3b464c', boot: '#59646a' }), metal: .55, rough: .38 },
  robot: { cell: .0125, s: 1.25, m: robot, metal: .8, rough: .42, paint: (x, y, z, c) => c[0] > .85 ? tint(c, 3) : tint(c, .8 + .3 * noise3(x * 30, y * 30, z * 30)) },
  imp: { cell: .0125, s: 1.05, m: () => being({ skin: '#92ab6c', suit: '#1b1e23', neck: '#1b1e23', eyes: '#0b0d08', es: .8, head: 1.0, build: 1.1, belt: '#8a7a3a' }), paint: furP(.2, 24) },
  pale: { cell: .0135, s: 1.62, m: () => being({ skin: '#eadfce', suit: '#d6d0c2', eyes: '#1f3350', es: .62, head: .84, build: .98, arm: 1.05, belt: '#b89a4a' }), paint: furP(.14, 20) },
  brain: { cell: .02, s: 1, m: () => ({ prims: [ell([0, .5, 0], [.44, .32, .52], 'head', '#b9a3b4', .05), ell([0, .24, -.1], [.12, .16, .14], 'head', '#8d7a90', .08), { ...ell([.0, .46, .5], [.1, .1, .06], 'head', '#e8402a', .01), pri: .02 }], bones: [{ name: 'root', p: [0, .4, 0] }, { name: 'hips', par: 'root', p: [0, .4, 0] }, { name: 'spine', par: 'hips', p: [0, .4, 0] }, { name: 'head', par: 'spine', p: [0, .4, 0] }], human: true, hy: .5 }), disp: (x, y, z) => -.028 * Math.abs(Math.sin((noise3(x * 5, y * 5, z * 5) + noise3(x * 11, y * 11, z * 11) * .4) * 19)) * (z > .42 && Math.abs(x) < .14 ? 0 : 1), paint: (x, y, z, c) => c[0] > .7 && c[1] < .3 ? tint(c, 2.5) : tint(c, .55 + .6 * Math.abs(Math.sin((noise3(x * 5, y * 5, z * 5) + noise3(x * 11, y * 11, z * 11) * .4) * 19))) },
  pilot: { cell: .02, s: 1, m: () => { const c = '#9db8a4', P = [ell([0, .62, 0], [.2, .24, .19], 'head', c, .05), cap([0, .5, .04], [0, .34, .07], .15, .06, 'head', c, .05), cap([0, .34, .0], [0, .22, 0], .035, .04, 'spine', c, .03), ell([0, .1, 0], [.12, .15, .085], 'spine', '#3b4c66', .03), ...both({ ...ell([.088, .56, .155], [.058, .08, .04], 'head', '#020303', .008), pri: .015 }, cap([.11, .19, 0], [.19, .02, .1], .03, .024, 'armL', c, .02), cap([.19, .02, .1], [.1, .03, .26], .022, .016, 'armL', c, .02))]; return { prims: P, bones: [{ name: 'root', p: [0, 0, 0] }, { name: 'spine', par: 'root', p: [0, 0, 0] }, { name: 'head', par: 'spine', p: [0, .3, 0] }, { name: 'armL', par: 'spine', p: [.11, .19, 0] }, { name: 'armR', par: 'spine', p: [-.11, .19, 0] }], human: true }; } },
};
export const CREATURES = Object.keys(DEF);
const cache = {};
function skinMat(rough = .82, metal = 0, fur = .44) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, envMapIntensity: metal ? 2 : 1 });
  return patch(m, { uBeamCol: U.uBeamCol }, [['#include <common>', '#include <common>\nvarying vec3 vBP;'], ['#include <begin_vertex>', '#include <begin_vertex>\nvBP=position;']],
    [['#include <common>', '#include <common>\nvarying vec3 vBP;\nfloat h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}\nfloat n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}'],
      ['#include <color_fragment>', '#include <color_fragment>\nfloat fur=n3(vBP*vec3(150.,60.,150.)); diffuseColor.rgb*=' + (1 - fur / 2).toFixed(3) + '+' + fur.toFixed(3) + '*fur;'],
      ['#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nvec3 fd=vec3(dFdx(fur),dFdy(fur),0.); normal=normalize(normal-fd*' + (fur * .8).toFixed(3) + ');'],
      ['#include <opaque_fragment>', 'float rim=pow(1.-max(dot(normalize(vViewPosition),normal),0.),3.); outgoingLight+=diffuseColor.rgb*rim*vec3(.30,.42,.62)*.55;\n#include <opaque_fragment>']], 'skin' + metal + fur);
}
let baseMat, softMat, sleekMat;
export function buildCreature(kind) {
  if (cache[kind]) return cache[kind];
  const d = DEF[kind], src = d.from ? DEF[d.from] : d, m = src.m(), o = { bones: m.bones, paint: d.paint, disp: src.disp, pad: src.disp ? .06 : .03 };
  baseMat ||= skinMat(); softMat ||= skinMat(.8, 0, .16); sleekMat ||= skinMat(.5, 0, .07); const sleek = ['grey', 'shade', 'claw', 'imp', 'pale', 'brain'].includes(kind);
  const out = cache[kind] = { hi: meshSDF(m.prims, src.cell, o), lo: meshSDF(m.prims, src.cell * 2.1, o), bones: m.bones, s: src.s * (d.scale || 1), hy: m.hy, mat: d.metal ? skinMat(d.rough, d.metal, m.human ? .05 : .44) : sleek ? sleekMat : m.human && kind !== 'bigfoot' ? softMat : baseMat, quad: m.quad, human: m.human, bird: m.bird, face: m.face && [0, 1].map(k => faceGeo(m.face, m.bones.find(b => b.name === 'head').p, k)) }; for (const g of [out.hi, out.lo, ...(out.face || [])]) if (g) g.userData.keep = 1; for (const m of [out.mat, faceM]) if (m) m.userData.keep = 1; return out;
}
export function makeCreature(kind) {
  const c = buildCreature(kind), g = new THREE.Group(), by = {}, bones = [];
  for (const b of c.bones) { const n = new THREE.Bone(); n.name = b.name; const p = b.par && c.bones.find(q => q.name === b.par).p; n.position.set(b.p[0] - (p ? p[0] : 0), b.p[1] - (p ? p[1] : 0), b.p[2] - (p ? p[2] : 0)); by[b.name] = n; bones.push(n); if (b.par) by[b.par].add(n); }
  c.inv ||= c.bones.map(b => new THREE.Matrix4().makeTranslation(-b.p[0], -b.p[1], -b.p[2]));
  const sk = new THREE.Skeleton(bones, c.inv), sp = new THREE.Sphere(c.hi.boundingSphere.center.clone(), c.hi.boundingSphere.radius * 1.25);
  const mk = geo => { const m = new THREE.SkinnedMesh(geo, c.mat); m.bind(sk, new THREE.Matrix4()); m.boundingSphere = sp.clone(); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  g.add(bones[0]); const hi = mk(c.hi), lo = mk(c.lo); lo.visible = false; g.scale.setScalar(c.s);
  let F = null; if (c.face && by.head) { if (!faceM) { faceM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .45 }); faceM.userData.keep = 1; } F = c.face.map((q, i) => { const m = new THREE.Mesh(q, faceM); m.visible = !i; by.head.add(m); return m; }); }
  const rest = by.root.position.y; let ph = Math.random() * 9;
  g.userData = { hi, lo, bones: by, kind,
    lod(d) { const f = d > 34; hi.visible = !f; lo.visible = f; if (F) { g.userData.far = f; if (f) F[0].visible = F[1].visible = false; } },
    // mode: stand | graze | walk | run | float | lookup | aim | work
    anim(mode, speed, dt, t) {
      if (F && !g.userData.far) { const o = g.userData.gasp ?? (mode === 'float' || mode === 'run'); F[0].visible = !o; F[1].visible = !!o; }
      const B = by, R = (b, x, y = 0, z = 0, k = 9) => { if (!b) return; const e = 1 - Math.exp(-k * dt); b.rotation.x += (x - b.rotation.x) * e; b.rotation.y += (y - b.rotation.y) * e; b.rotation.z += (z - b.rotation.z) * e; };
      const run = mode === 'run', mv = mode === 'walk' || run; ph += dt * (mv ? Math.max(2, speed * (c.human ? 3.6 : c.bird ? 9 : 3.2) / (run ? 1.5 : 1)) : 1.4);
      const S = Math.sin(ph), C = Math.cos(ph), fl = mode === 'float', a = mv ? (run ? .85 : .42) : 0, ft = t * 5 + ph;
      if (c.quad) {
        if (fl) { for (const [n, o] of [['FL', 0], ['FR', 1.7], ['BL', 3], ['BR', 4.4]]) { R(B[n], Math.sin(ft + o) * .8, 0, 0, 12); R(B[n[0] + 'k' + n[1]], .5 + .4 * Math.sin(ft * 1.3 + o), 0, 0, 12); } R(B.neck, -.25 + .25 * Math.sin(ft * .6)); R(B.head, .2 * Math.sin(ft * .8), .3 * Math.sin(ft * .5)); R(B.tail, .9, .5 * Math.sin(ft)); }
        else if (run) { R(B.FL, S * a, 0, 0, 30); R(B.FR, Math.sin(ph + .6) * a, 0, 0, 30); R(B.BL, -S * a, 0, 0, 30); R(B.BR, -Math.sin(ph + .6) * a, 0, 0, 30); for (const [n, s] of [['Fk', C], ['Bk', -C]]) { R(B[n + 'L'], Math.max(0, s) * .9, 0, 0, 30); R(B[n + 'R'], Math.max(0, s) * .9, 0, 0, 30); } R(B.body, S * .07, 0, 0, 20); R(B.neck, -.05 + S * .1); R(B.head, .05); R(B.tail, -.7); }
        else { R(B.FL, S * a, 0, 0, 20); R(B.BR, S * a, 0, 0, 20); R(B.FR, -S * a, 0, 0, 20); R(B.BL, -S * a, 0, 0, 20); R(B.FkL, Math.max(0, C) * a, 0, 0, 20); R(B.BkR, Math.max(0, C) * a, 0, 0, 20); R(B.FkR, Math.max(0, -C) * a, 0, 0, 20); R(B.BkL, Math.max(0, -C) * a, 0, 0, 20); R(B.body, 0); const gz = mode === 'graze', lk = mode === 'lookup'; R(B.neck, gz ? 1.05 : lk ? -.5 : .05 * Math.sin(ph * .4), 0, 0, 2.5); R(B.head, gz ? .15 + .06 * Math.sin(t * 7) : lk ? -.45 : 0, gz ? 0 : .18 * Math.sin(t * .4 + ph * .1), 0, 2.5); R(B.tail, .1, .35 * Math.sin(t * 2.2 + ph * .1), 0, 6); }
        B.root.position.y = rest + (run ? Math.abs(C) * .07 : mv ? Math.abs(C) * .015 : 0);
      } else if (c.human) {
        if (mode === 'sit') { R(B.legL, -1.45, 0, .08); R(B.legR, -1.45, 0, -.08); R(B.shinL, 1.35); R(B.shinR, 1.35); R(B.armL, -.75, 0, .12); R(B.armR, -.75, 0, -.12); R(B.foreL, -.5); R(B.foreR, -.5); R(B.spine, .08); R(B.head, .05, .4 * Math.sin(t * .4 + ph * .05), 0, 4); B.root.position.y = rest - .42; return; }
        if (fl) { R(B.armL, .3 * Math.sin(ft), 0, 1.5 + .7 * Math.sin(ft * 1.2), 12); R(B.armR, .3 * Math.cos(ft), 0, -1.5 - .7 * Math.cos(ft * 1.1), 12); R(B.foreL, -.6 + .4 * Math.sin(ft)); R(B.foreR, -.6 + .4 * Math.cos(ft)); R(B.legL, Math.sin(ft) * .7, 0, .1, 12); R(B.legR, -Math.sin(ft) * .7, 0, -.1, 12); R(B.shinL, .6 + .4 * Math.cos(ft)); R(B.shinR, .6 - .4 * Math.cos(ft)); R(B.spine, -.25); R(B.head, -.3, .3 * Math.sin(ft * .4)); }
        else { R(B.legL, S * a, 0, 0, 24); R(B.legR, -S * a, 0, 0, 24); R(B.shinL, Math.max(0, C) * a * 1.5, 0, 0, 24); R(B.shinR, Math.max(0, -C) * a * 1.5, 0, 0, 24); const lk = mode === 'lookup', am = mode === 'aim', ca = mode === 'call';
          R(B.armL, am ? -1.75 : lk ? -.3 : -S * a, 0, am ? -.35 : lk ? .5 : .06, 14); R(B.armR, am ? -1.6 : ca ? -.9 : lk ? -2.4 : S * a, 0, am ? .3 : ca ? -.15 : -.06, 14); R(B.foreL, am ? -.35 : run ? -1.3 : -.18, 0, 0, 14); R(B.foreR, am ? -.6 : ca ? -2 : lk ? -.6 : run ? -1.3 : -.18, 0, 0, 14); R(B.spine, am ? -.35 : run ? .22 : lk ? -.1 : .02); R(B.head, am ? -.35 : lk ? -.55 : 0, mv || lk ? 0 : .3 * Math.sin(t * .5 + ph * .05), 0, 5); }
        B.root.position.y = rest + (mv ? Math.abs(C) * (run ? .05 : .02) : 0);
      } else if (c.bird) { const w = run || fl ? 1.3 : 0; R(B.wingL, 0, 0, w * (.6 + .6 * Math.sin(t * 34)), 40); R(B.wingR, 0, 0, -w * (.6 + .6 * Math.sin(t * 34)), 40); R(B.FL, fl ? Math.sin(ft) * .8 : S * a * 1.1, 0, 0, 30); R(B.FR, fl ? -Math.sin(ft) * .8 : -S * a * 1.1, 0, 0, 30); const pk = mode === 'graze' && Math.sin(t * 3 + ph) > .1; R(B.neck, pk ? 1.5 : mv ? .2 + .25 * S : 0, 0, 0, 16); R(B.body, pk ? .4 : 0, 0, 0, 12); }
    } };
  return g;
}
export { cap, ell, rbox, both };
