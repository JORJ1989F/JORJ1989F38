// Animals and people: smooth-blended volumes turned into meshes (surface nets), skinned to bones.
import * as THREE from 'three';
import { clamp, lerp, noise3, noise2, U, MOON, patch, TAU } from './util.js';

const hex = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const cap = (a, b, r1, r2, bone, col, k = .05) => ({ t: 0, a, b, r1, r2, bone, cs: col, col: hex(col), k });
const ell = (c, r, bone, col, k = .05) => ({ t: 1, c, r, bone, cs: col, col: hex(col), k });
const rbox = (c, r, rad, bone, col, k = .03) => ({ t: 2, c, r, rad, bone, cs: col, col: hex(col), k });
const mir = p => { const q = { ...p }; for (const f of ['a', 'b', 'c']) if (q[f]) q[f] = [-q[f][0], q[f][1], q[f][2]]; if (typeof q.bone === 'string') q.bone = q.bone.replace(/L$/, 'R'); return q; };
const both = (...ps) => ps.flatMap(p => [p, mir(p)]), cut = p => ({ ...p, sub: 1 }), as = (m, ...ps) => ps.map(p => ({ ...p, m })), shaggy = (a, f, ...ps) => ps.map(p => ({ ...p, nz: [a, f] }));
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

function dist(p, x, y, z) {
  if (p.t === 0) {
    const [ax, ay, az] = p.a, bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az, px = x - ax, py = y - ay, pz = z - az;
    const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
    return len3(px - bx * h, py - by * h, pz - bz * h) - (p.r1 + (p.r2 - p.r1) * h);
  }
  const dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2];
  if (p.t === 1) {
    const [a, b, c] = p.r, k0 = len3(dx / a, dy / b, dz / c), k1 = len3(dx / (a * a), dy / (b * b), dz / (c * c));
    return k1 < 1e-6 ? -Math.min(a, b, c) : k0 * (k0 - 1) / k1;
  }
  const qx = Math.abs(dx) - p.r[0] + p.rad, qy = Math.abs(dy) - p.r[1] + p.rad, qz = Math.abs(dz) - p.r[2] + p.rad;
  return len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - p.rad;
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
  for (const p of prims) { const c = p.t === 0 ? [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2, (p.a[2] + p.b[2]) / 2] : p.c; p.o = c; p.br = p.t === 0 ? len3(p.a[0] - c[0], p.a[1] - c[1], p.a[2] - c[2]) + Math.max(p.r1, p.r2) : len3(...p.r); }
  const add0 = prims.filter(p => !p.sub && !p.top), subs = prims.filter(p => p.sub), tops = prims.filter(p => p.top), all = prims.filter(p => !p.sub), one = (d, p, x, y, z) => { const k = p.k, o = p.o, X = x - o[0], Y = y - o[1], Z = z - o[2], lim = d + k + p.br + (p.nz ? p.nz[0] : 0); if (lim > 0 && X * X + Y * Y + Z * Z > lim * lim) return d; let e = dist(p, x, y, z); if (p.nz && e < .05) e += (noise3(x * p.nz[1], y * p.nz[1] * .55, z * p.nz[1]) - .5) * 2 * p.nz[0]; const h = Math.max(k - Math.abs(d - e), 0) / k; return Math.min(d, e) - h * h * k * .25; };
  const field = (x, y, z, add = add0) => { // far solids are skipped by a cheap round-ball test first
    let d = 1e3; for (let i = 0; i < add.length; i++) d = one(d, add[i], x, y, z);
    for (let i = 0; i < subs.length; i++) { const p = subs[i], o = p.o, X = x - o[0], Y = y - o[1], Z = z - o[2], q = p.br + p.k + .02; if (X * X + Y * Y + Z * Z > q * q) continue; const e = -dist(p, x, y, z), k = p.k, h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.max(d, e) + h * h * k * .25; }
    for (let i = 0; i < tops.length; i++) d = one(d, tops[i], x, y, z);
    return disp ? d + disp(x, y, z) : d;
  };
  const [nx, ny, nz] = n, V = new Float32Array(nx * ny * nz);
  const lists = new Map(), near = new Map(); { const Q = 4, sl = cell * Q, reach = sl * .87 * 1.25 + cell + (opt.pad || 0) * .5; for (let K = 0; K < nz; K += Q) for (let J = 0; J < ny; J += Q) for (let A = 0; A < nx; A += Q) { const cd = field(lo[0] + (A + 1.5) * cell, lo[1] + (J + 1.5) * cell, lo[2] + (K + 1.5) * cell), skip = Math.abs(cd) > reach, R = sl * .87, cx = lo[0] + (A + 1.5) * cell, cy = lo[1] + (J + 1.5) * cell, cz = lo[2] + (K + 1.5) * cell, L = skip ? add0 : add0.filter(p => len3(cx - p.o[0], cy - p.o[1], cz - p.o[2]) - p.br - R < Math.abs(cd) + R + p.k + .012 + (p.nz ? p.nz[0] : 0)), k1 = Math.min(nz, K + Q), j1 = Math.min(ny, J + Q), a1 = Math.min(nx, A + Q); for (let k = K; k < k1; k++) for (let j = J; j < j1; j++) for (let a = A, i = A + j * nx + k * nx * ny; a < a1; a++, i++) V[i] = skip ? cd : field(lo[0] + a * cell, lo[1] + j * cell, lo[2] + k * cell, L); if (!skip) lists.set(A / Q + (J / Q) * 512 + (K / Q) * 262144, L); } }
  const look = (x, y, z) => { const a = clamp(Math.round((x - lo[0]) / cell), 0, nx - 1), j = clamp(Math.round((y - lo[1]) / cell), 0, ny - 1), k = clamp(Math.round((z - lo[2]) / cell), 0, nz - 1); return V[a + j * nx + k * nx * ny]; };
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
  const N = pos.length / 3, nor = new Float32Array(N * 3), col = new Float32Array(N * 3), cls = new Float32Array(N), e = cell * .5;
  const bones = opt.bones, bi = bones && Object.fromEntries(bones.map((b, i) => [b.name, i])), si = bones && new Uint16Array(N * 4), sw = bones && new Float32Array(N * 4), SB = [], bd = bones && new Float32Array(bones.length);
  for (let i = 0; i < N; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const bA = Math.floor((x - lo[0]) / cell / 4), bJ = Math.floor((y - lo[1]) / cell / 4), bK = Math.floor((z - lo[2]) / cell / 4), key = bA + bJ * 512 + bK * 262144, FL = lists.get(key) || add0; let NL = near.get(key); if (!NL) { const cx = lo[0] + (bA * 4 + 1.5) * cell, cy = lo[1] + (bJ * 4 + 1.5) * cell, cz = lo[2] + (bK * 4 + 1.5) * cell, R = cell * 3.5; near.set(key, NL = all.filter(p => len3(cx - p.o[0], cy - p.o[1], cz - p.o[2]) - p.br - R < R + .13)); if (!NL.length) NL = all; }
    const f1 = field(x + e, y - e, z - e, FL), f2 = field(x - e, y - e, z + e, FL), f3 = field(x - e, y + e, z - e, FL), f4 = field(x + e, y + e, z + e, FL); let gx = f1 - f2 - f3 + f4, gy = -f1 - f2 + f3 + f4, gz = -f1 + f2 - f3 + f4; const l = 1 / (len3(gx, gy, gz) || 1);
    gx *= l; gy *= l; gz *= l; nor.set([gx, gy, gz], i * 3);
    let best = 0, bdv = 1e9, second = 1e9, si2 = 0; if (bones) bd.fill(9);
    for (let q = 0; q < NL.length; q++) { const p = NL[q], d = dist(p, x, y, z) - (p.pri || 0); if (d < bdv) { second = bdv; si2 = best; bdv = d; best = q; } else if (d < second) { second = d; si2 = q; } if (bones) { const b = bi[p.bone]; if (d < bd[b]) bd[b] = d; } }
    let c = NL[best].col; const w = clamp(.5 - (second - bdv) / (cell * 1.2)) ; c = [0, 1, 2].map(t => lerp(c[t], NL[si2].col[t], w));
    if (opt.paint) c = opt.paint(x, y, z, c, NL[best], gx, gy, gz) || c; cls[i] = NL[best].m ?? 6;
    if (opt.ao) { let o = 0; for (const h of opt.ao) o += clamp(look(x + gx * h, y + gy * h, z + gz * h) / h); o = lerp(.34, 1, Math.pow(o / opt.ao.length, .8)); c = [c[0] * o, c[1] * o * .99, c[2] * o * .985]; }
    col.set(c, i * 3);
    if (bones) {
      const o = [0, 0, 0, 0].map(() => { let m = 0, v = 1e8; for (let q = 0; q < bd.length; q++) if (bd[q] < v) { v = bd[q]; m = q; } SB[m] = bd[m]; bd[m] = 1e9; return m; }); for (const q of o) bd[q] = Math.min(SB[q], 50); const s = opt.soft || .035; let t = 0; const ws = o.map(b => { const w = Math.exp(-(bd[b] - bd[o[0]]) / s); t += w; return w; });
      for (let q = 0; q < 4; q++) { si[i * 4 + q] = o[q] ?? 0; sw[i * 4 + q] = (ws[q] ?? 0) / t; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); if (bones) g.setAttribute('aM', new THREE.BufferAttribute(cls, 1));
  if (bones) { g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); }
  g.setIndex(tri); g.computeBoundingSphere(); return g;
}

function join(L) { // several meshes into one
  L = L.filter(g => g.attributes.position.count); const o = new THREE.BufferGeometry(), n = L.reduce((a, g) => a + g.attributes.position.count, 0); for (const k in L[0].attributes) { const A0 = L[0].attributes[k], A = new A0.array.constructor(n * A0.itemSize); let q = 0; for (const g of L) { A.set(g.attributes[k].array, q); q += g.attributes[k].array.length; } o.setAttribute(k, new THREE.BufferAttribute(A, A0.itemSize)); }
  const I = []; let q = 0; for (const g of L) { for (const i of g.index.array) I.push(i + q); q += g.attributes.position.count; } o.setIndex(I); o.computeBoundingSphere(); return o;
}

// Surface kinds: 0 skin, 1 cloth, 2 denim, 3 leather and hoof, 4 fur, 5 hair, 6 plain, 7 wool, 8 visitor skin
// ---------- four-legged animals ----------
function quad(o) {
  const { L, H, W, leg, col, legCol = col, neck, head, muzzle } = o, zf = L * .42, zb = -L * .42, by = H;
  const hz = zf + neck[1], hy = by + neck[0], P = [
    cap([0, by, zb * .8], [0, by + (o.slope || 0), zf * .85], W, W * .96, 'body', col, .12),
    ell([0, by - W * .28, -L * .03], [W * .96, W * (o.belly || 1), L * .42], 'body', col, .1),
    cap([0, by + W * .25, zf * .9], [0, hy, hz], neck[2], neck[3], 'neck', col, .12),
    cap([0, hy + .01, hz], [0, hy + head[0], hz + head[1]], head[2], head[3], 'head', col, .06),
  ];
  P.push(...both(ell([W * .5, by - W * .12, zf * .8], [W * .5, W * .82, L * .13], 'body', col, .1), ell([W * .48, by + W * .02, zb * .8], [W * .54, W * .9, L * .15], 'body', col, .1)));
  if (muzzle) P.push(ell([0, hy + head[0] + (muzzle[4] || 0), hz + head[1] + muzzle[3] * .3], [muzzle[0], muzzle[1], muzzle[2]], 'head', muzzle[5], .03));
  const nr = o.nostril; if (nr) P.push(...both({ ...ell([nr[0], hy + head[0] + nr[1], hz + head[1] + nr[2] - nr[3] * .5], [nr[3] * .8, nr[3], nr[3]], 'head', '#1a0d0c', .008), pri: .012 }, cut(ell([nr[0], hy + head[0] + nr[1], hz + head[1] + nr[2] + nr[3] * .45], [nr[3] * .5, nr[3] * .75, nr[3] * .9], 'head', '#1a0d0c', .008))));
  const x = W * .56, kn = leg[2] ?? .48;
  for (const [s, z, r, bend] of [['F', zf * .82, leg[0], .02], ['B', zb * .86, leg[0] * 1.25, -L * .05]]) {
    const top = [x, by - W * .1, z], k = [x * 1.02, by * kn, z + bend], f = [x * 1.02, .07, z + bend * .5];
    P.push(...both(cap(top, k, r, leg[1] * 1.12, s + 'L', col, .08), ell(k, [leg[1] * 1.16, leg[1] * 1.5, leg[1] * 1.3], s + 'L', col, .03), cap(k, f, leg[1] * .92, leg[1] * .72, s + 'kL', legCol, .03), ell([f[0], .1, f[2]], [leg[1] * .92, leg[1] * .9, leg[1] * 1.02], s + 'kL', legCol, .02), { ...cap([f[0], .055, f[2] + leg[1] * .1], [f[0], .02, f[2] + leg[1] * .42], leg[1] * .82, leg[1] * .98, s + 'kL', o.hoof || '#1c1512', .01), m: o.hoof && o.hoof === legCol ? 4 : 3 }));
  }
  const e = o.eye, ed = o.lid || col; P.push(...both(ell([e[0] - e[3] * .45, hy + e[1] + e[3] * .72, hz + e[2] - e[3] * .1], [e[3] * .98, e[3] * .5, e[3] * 1.45], 'head', ed, .01), ell([e[0] - e[3] * .55, hy + e[1] - e[3] * .75, hz + e[2] - e[3] * .1], [e[3] * .9, e[3] * .42, e[3] * 1.3], 'head', ed, .01), { ...ell([e[0], hy + e[1], hz + e[2]], [e[3] * .9, e[3] * .9, e[3] * .9], 'head', '#0d0806', .004), pri: .004 }));
  const r = o.ear; if (r && r[4] - r[1] < .02) { const A = [r[0], hy + r[1], hz + r[2]], Z = [r[3], hy + r[4], hz + r[5]], c = [0, 1, 2].map(i => (A[i] + Z[i]) / 2), hl = (Z[0] - A[0]) / 2 + r[7] * .6; P.push(...both(ell(c, [hl, r[6] * 1.5, r[6] * .62], 'head', r[8] || col, .02), ell([c[0] + hl * .25, c[1] - r[6] * .3, c[2]], [hl * .75, r[6] * 1.45, r[6] * .55], 'head', r[8] || col, .015), cut(ell([c[0] + hl * .12, c[1] + r[6] * .1, c[2] + r[6] * .6], [hl * .72, r[6] * .95, r[6] * .42], 'head', col, .01)))); } else if (r) P.push(...both(cap([r[0], hy + r[1], hz + r[2]], [r[3], hy + r[4], hz + r[5]], r[6], r[7], 'head', r[8] || col, .02)));
  const t = o.tail; if (t) { P.push(cap([0, by + W * .55, zb - W * .62], [0, by + t[0] * .5, zb - W * .7 - t[1] * .7], t[2], t[2] * .8, 'tail', col, .04), cap([0, by + t[0] * .5, zb - W * .7 - t[1] * .7], [0, by + t[0], zb - W * .7 - t[1]], t[2] * .8, t[3], 'tail', t[4] || col, .03)); }
  if (o.extra) P.push(...o.extra({ hy, hz, by, zb, zf, x }));
  const B = [{ name: 'root', p: [0, by, 0] }, { name: 'body', par: 'root', p: [0, by, 0] }, { name: 'neck', par: 'body', p: [0, by + W * .2, zf * .9] }, { name: 'head', par: 'neck', p: [0, hy, hz] }, { name: 'tail', par: 'body', p: [0, by + W * .5, zb - W * .6] }];
  for (const [s, z, bend] of [['F', zf * .82, .02], ['B', zb * .86, -L * .05]]) for (const d of ['L', 'R']) { const m = d === 'L' ? 1 : -1; B.push({ name: s + d, par: 'body', p: [m * x, by - W * .1, z] }, { name: s + 'k' + d, par: s + d, p: [m * x, by * kn, z + bend] }); }
  const fur = o.wool ? 7 : 4; for (const p of P) p.m ??= p.cs === muzzle?.[5] ? 3 : fur; return { prims: P, bones: B, quad: true, eyes: { at: [e[0] + e[3] * .1, hy + e[1], hz + e[2]], r: [e[3] * .96, e[3] * .96, e[3] * .96], c: o.iris || '#1c0f08' } };
}
// ---------- people ----------
function human(o) {
  const s = o.skin || '#c98f6c', sh = o.shirt, pt = o.pants, bt = o.boots || '#241a14', w = o.wide || 1, bl = Math.max(0, w - 1), lip = '#' + new THREE.Color(s).lerp(new THREE.Color('#7a2422'), o.long ? .62 : .46).getHexString(), P = [
    ell([0, .97, -.01], [.158 * w, .11, .112 * w], 'hips', pt, .06), ell([0, .93, -.045], [.135 * w, .1, .085 * w], 'hips', pt, .05), ell([0, 1.12, .004 + bl * .1], [.142 * w, .13, .1 * w], 'spine', sh, .06), ell([0, 1.3, 0], [.158 * w, .14, .106 * w], 'spine', sh, .07), ell([0, 1.02, .002 + bl * .06], [.152 * w, .045, .112 * w], 'spine', sh, .02),
    cap([-.13 * w, 1.41, -.012], [.13 * w, 1.41, -.012], .056, .056, 'spine', sh, .06), ...both(cap([.035, 1.478, -.014], [.12 * w, 1.43, -.014], .036, .042, 'spine', sh, .04)), ell([0, 1.474, -.004], [.0665, .03, .0665], 'spine', sh, .03), ell([0, 1.43, .034], [.075, .05, .05], 'spine', sh, .04),
    ...both(ell([.198 * w, 1.388, -.004], [.06, .072, .06], 'armL', sh, .04), cap([.2 * w, 1.38, 0], [.268 * w, 1.13, -.01], .053, .045, 'armL', sh, .05), cap([.268 * w, 1.13, -.01], [.28 * w, .92, .045], .042, .034, 'foreL', o.sleeve || sh, .03), ell([.2805 * w, .912, .047], [.036, .014, .036], 'foreL', o.sleeve || sh, .008)),
    ...both(cap([.086 * w, .93, 0], [.1, .53, .018], .086 * w, .063, 'legL', pt, .045), ell([.1, .52, .026], [.058, .06, .055], 'shinL', pt, .03), cap([.1, .52, .012], [.1, .13, -.012], .058, .05, 'shinL', pt, .03), ell([.1, .1, -.008], [.056, .026, .062], 'shinL', pt, .012), cap([.1, .075, -.025], [.104, .05, .1], .045, .038, 'shinL', bt, .02), ell([.105, .045, .125], [.043, .03, .045], 'shinL', bt, .015), rbox([.103, .012, .045], [.047, .013, .118], .012, 'shinL', '#0d0b0a', .006)),
  ];
  // head
  const HD = [cap([0, 1.42, -.012], [0, 1.58, .0], .054, .05, 'head', s, .035), ell([0, 1.715, .003], [.077, .094, .099], 'head', s, .03), ell([0, 1.668, .04], [.0565, .084, .067], 'head', s, .03), ell([0, 1.622, .038], [.047 * (o.long ? .92 : 1.05), .033, .053], 'head', s, .03), ell([0, 1.5935, .0775], [.0185, .0145, .0165], 'head', s, .025), cap([-.036, 1.7235, .0955], [.036, 1.7235, .0955], .0105, .0105, 'head', s, .02),
    cap([0, 1.714, .1025], [0, 1.6785, .1225], .0066, .0088, 'head', s, .014), ell([0, 1.671, .1245], [.0102, .0088, .0098], 'head', s, .008), ...both(ell([.039, 1.674, .076], [.02, .015, .02], 'head', s, .026), ell([.0108, 1.668, .1155], [.0066, .0066, .009], 'head', s, .006), cut(ell([.0062, 1.6618, .1205], [.0036, .003, .0055], 'head', s, .003)), cut(ell([.0325, 1.7005, .1135], [.0168, .0092, .0135], 'head', s, .008)),
      { ...cap([.0175, 1.7055, .0975], [.0325, 1.7112, .1022], .0042, .005, 'head', s, .006), top: 1 }, { ...cap([.0325, 1.7112, .1022], [.0495, 1.7035, .0905], .005, .0038, 'head', s, .006), top: 1 }, { ...cap([.018, 1.695, .0975], [.0325, 1.6905, .1002], .0033, .0038, 'head', s, .006), top: 1 }, { ...cap([.0325, 1.6905, .1002], [.0485, 1.6968, .0905], .0038, .0033, 'head', s, .006), top: 1 },
      { ...cap([.0035, 1.6404, .1078], [.022, 1.6364, .0993], .0042, .002, 'head', lip, .003), pri: .0016 }, { ...cap([.003, 1.6318, .1067], [.0205, 1.6345, .0993], .0048, .0023, 'head', lip, .003), pri: .0016 }, ell([.0815, 1.69, -.004], [.0085, .031, .0185], 'head', s, .009), ell([.0835, 1.664, .002], [.0075, .009, .009], 'head', s, .006), cut(ell([.0915, 1.694, .001], [.0065, .019, .0105], 'head', s, .005))),
    cut(cap([-.0225, 1.6364, .1065], [.0225, 1.6364, .1065], .0011, .0011, 'head', s, .002))]; HD.forEach(p => { p.part = 'head'; });
  // hands: palm, four fingers with a bend, thumb
  const hx = .282 * w, HN = both(cap([.279 * w, .93, .043], [hx, .885, .055], .025, .022, 'foreL', s, .02), ell([hx, .848, .064], [.0135, .042, .034], 'foreL', s, .016), ...[0, 1, 2, 3].flatMap(i => { const z = .0405 + i * .0158, l = [.86, 1, 1.05, .95][i], m = [hx - .003, .815 - .032 * l, z + .004]; return [cap([hx + .001, .82, z], m, .0088, .0082, 'foreL', s, .005), cap(m, [hx - .014, .815 - .062 * l, z + .008], .0081, .0068, 'foreL', s, .004)]; }), cap([hx - .006, .866, .088], [hx - .014, .836, .11], .0108, .0098, 'foreL', s, .012), cap([hx - .014, .836, .11], [hx - .02, .808, .118], .0096, .008, 'foreL', s, .005)); HN.forEach(p => { p.part = p.bone.endsWith('L') ? 'hL' : 'hR'; }); P.push(...HD, ...HN);
  const hr0 = P.length; if (o.hair) P.push(...shaggy(.0045, 70, ell([0, 1.75, -.02], [.0905, .0815, .1], 'head', o.hair, .01), ell([0, 1.715, -.045], [.086, .085, .072], 'head', o.hair, .015)), ...(o.hat ? [] : shaggy(.006, 60, cap([-.045, 1.792, .052], [.04, 1.802, .056], .024, .027, 'head', o.hair, .02), cap([.02, 1.806, .015], [.06, 1.785, .045], .027, .02, 'head', o.hair, .02))), ...(o.long ? shaggy(.007, 46, cap([0, 1.7, -.06], [0, 1.46, -.085], .078, .05, 'head', o.hair, .03), ...both(cap([.076, 1.75, .01], [.088, 1.62, .008], .021, .021, 'head', o.hair, .02), cap([.088, 1.62, .008], [.078, 1.47, .0], .021, .014, 'head', o.hair, .02))) : both(cap([.079, 1.735, .012], [.0815, 1.70, .012], .0085, .006, 'head', o.hair, .008)))); for (let i = hr0; i < P.length; i++) { P[i].m = 5; P[i].pri = .003; }
  if (o.hat === 'brim') P.push(ell([0, 1.775, .01], [.2, .016, .215], 'head', o.hatC, .012), cap([0, 1.79, .005], [0, 1.86, 0], .1, .085, 'head', o.hatC, .015));
  if (o.hat === 'cap') P.push(ell([0, 1.77, .01], [.1, .07, .108], 'head', o.hatC, .01), ell([0, 1.755, .13], [.075, .012, .075], 'head', o.hatC, .01));
  if (o.hat === 'police') P.push(cap([0, 1.775, .01], [0, 1.8, .01], .1, .11, 'head', o.hatC, .01), ell([0, 1.835, .015], [.145, .03, .145], 'head', o.hatC, .015), ell([0, 1.77, .115], [.08, .01, .06], 'head', '#050505', .006), ell([0, 1.815, .12], [.018, .022, .012], 'head', '#e8c45a', .004));
  if (o.hat === 'beanie') P.push(ell([0, 1.755, .005], [.104, .095, .114], 'head', o.hatC, .01), ell([0, 1.86, 0], [.035, .035, .035], 'head', '#eeeeee', .01));
  if (o.hat === 'bucket') P.push(ell([0, 1.765, .01], [.17, .022, .18], 'head', o.hatC, .015), cap([0, 1.78, .005], [0, 1.83, 0], .105, .09, 'head', o.hatC, .015));
  if (o.hat === 'hard') P.push(ell([0, 1.775, 0], [.115, .1, .13], 'head', o.hatC, .01), ell([0, 1.76, .02], [.135, .012, .16], 'head', o.hatC, .008));
  if (o.hat === 'helmet') P.push({ ...ell([0, 1.71, -.005], [.135, .15, .15], 'head', o.hatC, .01), pri: .01 }, { ...ell([0, 1.7, .075], [.1, .055, .085], 'head', '#0a1014', .01), pri: .03 });
  if (o.hat === 'nightcap') P.push(cap([0, 1.79, 0], [0, 1.9, -.05], .1, .06, 'head', o.hatC, .02), cap([0, 1.9, -.05], [.1, 1.86, -.17], .055, .022, 'head', o.hatC, .03), ell([.115, 1.82, -.19], [.036, .036, .036], 'head', '#ffffff', .01), cap([-.07, 1.775, .02], [.07, 1.775, .02], .05, .05, 'head', '#ffffff', .03));
  if (o.hat === 'beret') P.push(ell([.03, 1.8, 0], [.13, .04, .13], 'head', o.hatC, .02));
  if (o.tie) P.push({ ...cap([0, 1.452, .064], [0, 1.15, .1], .014, .024, 'spine', o.tie, .004), pri: .012 }, { ...cap([0, 1.46, .038], [0, 1.24, .086], .04, .02, 'spine', '#dedbd2', .004), pri: .004 });
  if (o.gown) P.push(cap([0, 1.0, 0], [0, .42, 0], .17, .27, 'hips', o.gown, .04));
  if (o.beard) P.push(...as(5, ...shaggy(.005, 85, { ...ell([0, 1.602, .055], [.056, .036, .062], 'head', o.beard, .012), pri: .002 }, ...both({ ...cap([.002, 1.6515, .1115], [.027, 1.641, .0985], .0062, .0045, 'head', o.beard, .004), pri: .006 }, { ...cap([.058, 1.625, .032], [.075, 1.685, .012], .016, .008, 'head', o.beard, .012), pri: .002 }))));
  if (o.straps) P.push(...both({ ...cap([.082, 1.452, .045], [.082, 1.26, .094], .017, .017, 'spine', pt, .006), pri: .006 }), { ...rbox([0, 1.17, .088 * w], [.098, .115, .026], .02, 'spine', pt, .012), pri: .006 }, { ...rbox([0, 1.2, .108 * w], [.05, .045, .012], .008, 'spine', pt, .003), pri: .008 });
  if (o.apron) P.push({ ...rbox([0, 1.0, .1], [.13, .2, .04], .03, 'hips', o.apron, .02), pri: .008 });
  if (o.pack) P.push(rbox([0, 1.27, -.2], [.15, .2, .09], .06, 'spine', o.pack, .02), cap([-.14, 1.5, -.2], [.14, 1.5, -.2], .06, .06, 'spine', '#c9b98a', .015));
  if (o.belt) P.push({ ...ell([0, 1.03, 0], [.162 * w, .021, .12 * w], 'hips', o.belt, .005), pri: .008 }, { ...ell([.07, 1.36, .108 * w], [.02, .024, .012], 'spine', '#e8c45a', .004), pri: .01 });
  if (o.skirt) P.push(cap([0, .98, 0], [0, .72, 0], .16, .23, 'hips', o.skirt, .03));
  if (o.extra) P.push(...o.extra);
  for (const p of P) { if (p.bone === 'head' && !p.part) p.part = 'head'; p.m ??= p.cs === s || p.cs === lip ? 0 : p.cs === bt || p.cs === '#0d0b0a' || p.cs === o.belt ? 3 : p.cs === pt && !o.dress ? 2 : p.cs === '#e8c45a' || p.cs === o.hatC && o.hat !== 'nightcap' && o.hat !== 'beanie' ? 6 : 1; if (o.furry) p.m = p.part === 'head' && p.cs === s ? 0 : 4; }
  const B = [{ name: 'root', p: [0, .96, 0] }, { name: 'hips', par: 'root', p: [0, .96, 0] }, { name: 'spine', par: 'hips', p: [0, 1.05, 0] }, { name: 'head', par: 'spine', p: [0, 1.5, 0] }];
  for (const [d, m] of [['L', 1], ['R', -1]]) B.push({ name: 'arm' + d, par: 'spine', p: [m * .2 * w, 1.4, 0] }, { name: 'fore' + d, par: 'arm' + d, p: [m * .27 * w, 1.13, -.01] }, { name: 'leg' + d, par: 'hips', p: [m * .09 * w, .93, 0] }, { name: 'shin' + d, par: 'leg' + d, p: [m * .1, .52, .015] });
  return { prims: P, bones: B, human: true, parts: 1, face: o.hat === 'helmet' ? null : { hair: o.hat === 'nightcap' ? '#5a4230' : o.hair || o.beard || '#3a2a1c', beard: o.beard, skin: s, iris: o.iris || ['#4a2f1a', '#5a6a4a', '#48637a'][(s.charCodeAt(2) + sh.charCodeAt(3)) % 3] } };
}
// Wet eyes, brows, blinking lids and an open mouth. Versions: 0 calm, 1 frightened, 2 blinking.
let faceM; function gather(h) { const G = []; return { add(g, c, x = 0, y = 0, z = 0, R = .07) { g = g.index ? g.toNonIndexed() : g; g.translate(x - h[0], y - h[1], z - h[2]); const n = g.attributes.position.count, C = new Float32Array(n * 3), k = typeof c === 'function' ? null : hex(c), P = g.attributes.position; for (let i = 0; i < n; i++) C.set(k || c(P.getX(i) + h[0] - x, P.getY(i) + h[1] - y, P.getZ(i) + h[2] - z), i * 3); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('aR', new THREE.BufferAttribute(new Float32Array(n).fill(R), 1)); G.push(g); }, done() { const n = G.reduce((a, g) => a + g.attributes.position.count, 0), o = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color', 'aR']) { const A = new Float32Array(n * (k === 'aR' ? 1 : 3)); let q = 0; for (const g of G) { A.set(g.attributes[k].array, q); q += g.attributes[k].array.length; } o.setAttribute(k, new THREE.BufferAttribute(A, k === 'aR' ? 1 : 3)); } return o; } }; }
const eyeball = (r, iris, ir) => { const I = hex(iris), W = hex('#d9d2c6'), g = new THREE.SphereGeometry(r, 28, 20); g.rotateX(Math.PI / 2); return [g, (x, y, z) => { const d = Math.hypot(x, y) / r; if (z < 0) return W; if (d < ir * .42) return [.004, .003, .003]; if (d < ir) return I.map(v => v * (.45 + .8 * (d / ir)) * (d > ir * .88 ? .35 : 1)); return W.map((v, i) => v * (i ? 1 - Math.max(0, d - .6) * .5 : 1)); }]; };
function faceGeo(f, h, v) {
  const G = gather(h), open = v === 1, up = open ? .006 : 0, brow = (m) => { const c = new THREE.CatmullRomCurve3([[m * .0125, 1.7272 + up * 1.4, .1092], [m * .025, 1.7288 + up * 1.4, .1085], [m * .038, 1.7292 + up, .1015], [m * .052, 1.722 + up * .4, .0875]].map(q => new THREE.Vector3(...q))), g = new THREE.TubeGeometry(c, 14, .0046, 6), P = g.attributes.position; for (let i = 0; i <= 14; i++) { const o = c.getPoint(i / 14), k = [.75, 1, 1, .95, .85][Math.min(4, Math.floor(i / 3))] * (1 - Math.pow(i / 14, 3) * .75); for (let j = 0; j <= 6; j++) { const q = i * 7 + j; P.setXYZ(q, lerp(o.x, P.getX(q), k), lerp(o.y, P.getY(q), k * .85), lerp(o.z, P.getZ(q), k * .6)); } } g.computeVertexNormals(); return g; };
  for (const m of [-1, 1]) { if (v < 2) { const [g, c] = eyeball(open ? .0142 : .0134, f.iris, .47); g.rotateY(m * .06); G.add(g, c, m * .0325, 1.7005, .0905); } else { const g = new THREE.SphereGeometry(.0146, 20, 14); G.add(g, f.skin, m * .0325, 1.7, .0905, .6); } G.add(brow(m), f.hair, 0, 0, 0, .7); }
  if (!open) G.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-.0225, 1.6362, .0985], [-.011, 1.6366, .1078], [0, 1.6361, .1108], [.011, 1.6366, .1078], [.0225, 1.6362, .0985]].map(q => new THREE.Vector3(...q))), 18, .0011, 5), '#2a0d0b', 0, 0, 0, .8);
  if (open) { const e = new THREE.SphereGeometry(1, 20, 14); e.scale(.0135, .017, .0085); G.add(e, '#1a0706', 0, 1.63, .1015, .4); const t = new THREE.SphereGeometry(1, 16, 8); t.scale(.0105, .0032, .006); G.add(t, '#cfc8b8', 0, 1.6405, .106, .2); } return G.done();
}
// Shiny eyes laid over an animal's or a visitor's own.
function eyeGeo(e, h) { const G = gather(h); for (const m of [-1, 1]) for (const q of e.list || [e]) { const g = new THREE.SphereGeometry(1, 30, 22); g.scale(...q.r); if (q.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(q.rot[0], q.rot[1] * m, q.rot[2] * m))); G.add(g, q.c, m * q.at[0], q.at[1], q.at[2]); } return G.done(); }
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
  for (const p of P) p.m ??= p.cs === s ? 8 : p.cs === u ? 1 : 3; return { prims: P, bones: B, human: true, hy };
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
  P.push(...both(cap([.02, .835, .035], [.088 * b, .825, .012], .0085, .008, 'spine', u, .014)));
  let EY; if (o.eyes) { const q = (o.es || 1) * H; EY = { r: [.0545 * q, .0305 * q, .03 * q], at: [.0655 * H, hy + .004 * q, .1045 * H], rot: [0, .62, .52], c: o.eyes }; P.push(...both({ ...ell([.05 * H, hy - .008 * q, .112 * H], [.036 * q, .025 * q, .024 * q], 'head', o.eyes, .008), pri: .014, ov: 1 }, { ...ell([.05 * H + .032 * q, hy + .018 * q, .112 * H - .024 * q], [.033 * q, .028 * q, .034 * q], 'head', o.eyes, .008), pri: .014, ov: 1 })); P.push({ ...ell([0, hy - .108 * H, .1 * H], [.021 * H, .0032, .012], 'head', o.lip || '#4a3e3a', .003), pri: .004 }); }
  if (o.visor) P.push({ ...ell([0, hy + .01, .075 * H], [.1 * H, .06 * H, .085 * H], 'head', o.visor, .008), pri: .014 });
  if (o.ears) P.push(...both(cap([.1 * H, hy + .02, 0], [.21 * H, hy + .03, 0], .03, .009, 'head', s, .02)), cap([0, hy - .01, .11 * H], [0, hy - .02, .24 * H], .03, .01, 'head', s, .02));
  if (o.belt) P.push({ ...ell([0, .6, 0], [.1 * b, .022, .08 * b], 'hips', o.belt, .006), pri: .008 });
  const B = [{ name: 'root', p: [0, .5, 0] }, { name: 'hips', par: 'root', p: [0, .5, 0] }, { name: 'spine', par: 'hips', p: [0, .58, 0] }, { name: 'head', par: 'spine', p: [0, .86, 0] }];
  for (const [d, m] of [['L', 1], ['R', -1]]) B.push({ name: 'arm' + d, par: 'spine', p: [m * .1 * b, .8, 0] }, { name: 'fore' + d, par: 'arm' + d, p: [m * .155 * b, .8 - .25 * a, .01] }, { name: 'leg' + d, par: 'hips', p: [m * .045 * b, .5, 0] }, { name: 'shin' + d, par: 'leg' + d, p: [m * .055 * b, .27, .01] });
  for (const p of P) p.m ??= p.cs === s || p.cs === o.lip || p.cs === '#4a3e3a' ? 8 : p.cs === o.eyes || p.cs === o.visor ? 6 : p.cs === o.belt || p.cs === o.boot ? 3 : u === s ? 8 : 1; return { prims: P, bones: B, human: true, hy, eyes: EY && !/#ff/.test(o.eyes) ? EY : null };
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
const lerpC = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const W3 = hex('#efe9dd'), BK = hex('#171310');

const antler = (hy, hz, s = 1, c = '#8d7355') => both(
  cap([.045 * s, hy + .1 * s, hz - .02], [.17 * s, hy + .34 * s, hz - .12 * s], .017 * s, .014 * s, 'head', c, .012), cap([.17 * s, hy + .34 * s, hz - .12 * s], [.2 * s, hy + .56 * s, hz + .04 * s], .014 * s, .007 * s, 'head', c, .012),
  cap([.12 * s, hy + .24 * s, hz - .08 * s], [.13 * s, hy + .4 * s, hz + .06 * s], .012 * s, .006 * s, 'head', c, .01), cap([.185 * s, hy + .44 * s, hz - .05 * s], [.29 * s, hy + .55 * s, hz - .08 * s], .011 * s, .006 * s, 'head', c, .01));

const DEF = {
  cow: { cell: .026, s: 1.15, m: () => quad({ L: 1.62, H: 1.08, W: .37, belly: 1.12, leg: [.135, .062], col: '#efe9dd', legCol: '#d9d0c2', neck: [.2, .36, .26, .19], head: [-.17, .36, .118, .092], muzzle: [.098, .082, .088, .1, -.012, '#b98a80'], nostril: [.045, .012, .085, .018], eye: [.112, .004, .13, .023], ear: [.115, .085, .015, .285, .075, -.02, .03, .034, '#2a211c'], tail: [-.62, .1, .035, .05, '#2a211c'],
      extra: ({ hy, hz, zb, by, zf }) => [ell([0, hy + .035, hz + .04], [.118, .112, .125], 'head', '#efe9dd', .06), ...both(ell([.07, hy - .085, hz + .1], [.045, .085, .11], 'head', '#efe9dd', .06)), ell([0, hy + .135, hz + .0], [.075, .035, .055], 'head', '#efe9dd', .03), cut(cap([-.09, hy - .2, hz + .44], [.09, hy - .2, hz + .44], .008, .008, 'head', '#6a4a44', .01)), ...as(3, ...both(cap([.085, hy + .115, hz], [.16, hy + .16, hz + .01], .025, .019, 'head', '#d8c7a0', .012), cap([.16, hy + .16, hz + .01], [.185, hy + .24, hz + .05], .019, .007, 'head', '#d8c7a0', .008))), cap([0, by + .26, zb * .95], [0, by + .3, zf * .3], .1, .09, 'body', '#efe9dd', .1), ...both(ell([.2, by + .23, zb * .72], [.09, .06, .1], 'body', '#efe9dd', .1)), ell([0, by - .26, zf * .9], [.15, .2, .16], 'body', '#efe9dd', .12), ...as(0, ell([0, .66, zb * .55], [.17, .13, .19], 'body', '#d79a90', .05)), ...both(cap([.07, .58, zb * .55 + .06], [.07, .51, zb * .55 + .06], .022, .017, 'body', '#c98078', .01), cap([.07, .58, zb * .55 - .07], [.07, .51, zb * .55 - .07], .022, .017, 'body', '#c98078', .01))] }),
    paint: (x, y, z, c, p) => { if (p.col[1] < p.col[0] * .8 || p.col[0] < .4 || p.bone.includes('k')) return c; if (p.bone === 'head' && Math.abs(x) < .04 && z > .9) return W3; const n = noise3(x * 1.9 + 5, y * 1.9 + 2, z * 1.9 + 9) + .12 * noise3(x * 9, y * 9, z * 9); return lerpC(tint(W3, .82 + .1 * noise3(x * 30, y * 30, z * 30)), BK, clamp((n - .545) * 40 + .5)); } },
  prize: { from: 'cow', paint: (x, y, z, c, p) => p.col[1] < p.col[0] * .8 ? c : hex(noise3(x * 1.9 + 5, y * 1.9 + 2, z * 1.9 + 9) > .55 ? '#c07a10' : '#ffce4a'), metal: .85, rough: .32 },
  horse: { cell: .027, s: 1.12, m: () => quad({ L: 1.7, H: 1.22, W: .32, leg: [.13, .055, .5], col: '#6b3d22', legCol: '#2a1912', neck: [.62, .32, .23, .13], head: [-.26, .4, .125, .082], muzzle: [.075, .075, .08, .06, 0, '#2b1c17'], nostril: [.034, .015, .1, .016], eye: [.1, -.03, .1, .022], ear: [.055, .1, -.03, .075, .24, -.02, .032, .012], tail: [-.72, .22, .05, .07, '#160f0c'],
      extra: ({ hy, hz, by, zf }) => [...as(5, ...shaggy(.012, 30, cap([0, hy + .1, hz - .075], [0, by + .4, zf * .86], .036, .045, 'neck', '#160f0c', .03), cap([.03, hy + .03, hz - .06], [.075, by + .3, zf * .95], .03, .035, 'neck', '#160f0c', .03))), cap([0, hy + .14, hz], [0, hy + .02, hz + .1], .035, .015, 'head', '#160f0c', .02)] }), paint: furP(.25, 9) },
  pig: { cell: .02, s: 1.1, m: () => quad({ L: 1.02, H: .56, W: .27, belly: 1.05, leg: [.1, .05, .42], col: '#dd9a8c', neck: [.04, .2, .24, .19], head: [-.06, .24, .17, .1], muzzle: [.07, .066, .05, .1, 0, '#c9796d'], nostril: [.026, .01, .072, .014], eye: [.115, .05, .15, .018], ear: [.1, .14, .02, .15, .23, .1, .045, .018], tail: [.1, .08, .018, .014] }), paint: (x, y, z, c) => noise3(x * 3 + 3, y * 3, z * 3) > .72 ? tint(c, .45) : tint(c, .9 + .15 * noise3(x * 30, y * 30, z * 30)) },
  sheep: { cell: .022, s: 1.1, m: () => quad({ wool: 1, iris: '#6a4a1c', L: .98, H: .72, W: .3, belly: 1.05, leg: [.1, .04, .42], col: '#e9e1d0', legCol: '#26201c', neck: [.17, .2, .2, .12], head: [-.12, .22, .095, .062], muzzle: [.056, .05, .06, .02, 0, '#26201c'], eye: [.07, 0, .1, .016], ear: [.07, .03, .02, .18, 0, .01, .026, .018, '#26201c'], tail: [-.16, .06, .05, .045],
      extra: ({ hy, hz }) => [cap([0, hy + .01, hz + .05], [0, hy - .12, hz + .23], .09, .06, 'head', '#26201c', .02)] }), paint: (x, y, z, c, p) => p.col[0] > .5 ? tint(W3, .62 + .5 * noise3(x * 16, y * 16, z * 16)) : c, disp: (x, y, z) => y > .4 && z < .62 ? -.045 * Math.abs(noise3(x * 13, y * 13, z * 13) - .5) * 2 - .012 * noise3(x * 34, y * 34, z * 34) + .014 : 0 },
  dog: { cell: .015, s: 1.1, m: () => quad({ L: .74, H: .5, W: .118, leg: [.055, .027, .5], col: '#26211f', legCol: '#e4dccd', hoof: '#e4dccd', neck: [.2, .12, .1, .075], head: [-.05, .2, .085, .042], muzzle: [.03, .025, .03, .1, .012, '#0b0909'], eye: [.055, .02, .09, .013], ear: [.05, .07, 0, .065, .16, .0, .026, .01], tail: [.16, .2, .035, .02, '#e4dccd'] }), paint: (x, y, z, c, p) => p.col[0] < .03 ? c : z > .3 && Math.abs(x) < .035 + (y < .55 ? .06 : 0) ? hex('#e4dccd') : tint(c, .8 + .4 * noise3(x * 40, y * 20, z * 40)) },
  deer: { cell: .02, s: 1.15, m: () => quad({ L: 1.16, H: .92, W: .2, leg: [.09, .032, .5], col: '#8a5f3c', legCol: '#6e4a30', neck: [.42, .22, .125, .078], head: [-.1, .25, .082, .048], muzzle: [.034, .03, .03, .06, .005, '#0f0b0a'], eye: [.066, .012, .09, .018], ear: [.05, .05, -.02, .19, .14, -.05, .032, .014], tail: [-.02, .08, .04, .025, '#f1ece2'], extra: ({ hy, hz }) => antler(hy, hz, 1.05) }), paint: (x, y, z, c, p, nx, ny) => p.col[0] < .05 ? c : ny < -.55 && p.bone === 'body' ? hex('#e8dcc6') : p.bone === 'body' && ny > .1 && noise3(x * 13, y * 13, z * 13) > .8 ? hex('#d9bf99') : tint(c, .8 + .35 * noise3(x * 25, y * 12, z * 25)) },
  jackalope: { cell: .013, s: 1.5, m: () => quad({ L: .4, H: .24, W: .115, belly: 1.1, leg: [.055, .024, .4], col: '#a98a63', hoof: '#cbb490', neck: [.12, .05, .075, .065], head: [-.02, .09, .068, .042], muzzle: [.03, .026, .026, .03, 0, '#d9c7a6'], eye: [.05, .015, .05, .014], ear: [.03, .05, -.02, .055, .29, -.08, .024, .015], tail: [.04, .03, .04, .035, '#f4efe6'], extra: ({ hy, hz }) => antler(hy, hz + .02, .55, '#6d5338') }), paint: furP(.4, 40) },
  chicken: { cell: .013, s: 1.35, m: () => { const c = '#e8ddc8', P = [ell([0, .27, -.01], [.105, .11, .16], 'body', c, .04), cap([0, .32, -.12], [0, .45, -.23], .06, .035, 'body', '#6d3f22', .03), cap([0, .34, .1], [0, .46, .14], .06, .042, 'neck', c, .03), ell([0, .49, .15], [.04, .045, .048], 'head', c, .02), cap([0, .485, .19], [0, .475, .23], .016, .004, 'head', '#e0a030', .006), ell([0, .545, .155], [.009, .028, .04], 'head', '#c41f1a', .006), ell([0, .445, .19], [.01, .026, .014], 'head', '#c41f1a', .006), ...both({ ...ell([.036, .497, .17], [.009, .009, .009], 'head', '#050404', .003), pri: .006 }, ell([.1, .28, -.02], [.03, .075, .12], 'wingL', '#c9a988', .02), cap([.05, .19, 0], [.05, .03, .01], .02, .011, 'FL', '#d99a35', .01), cap([.05, .02, -.02], [.05, .015, .07], .01, .008, 'FL', '#d99a35', .006))]; return { prims: P, bird: true, bones: [{ name: 'root', p: [0, .27, 0] }, { name: 'body', par: 'root', p: [0, .27, 0] }, { name: 'neck', par: 'body', p: [0, .34, .1] }, { name: 'head', par: 'neck', p: [0, .47, .14] }, { name: 'wingL', par: 'body', p: [.09, .34, .03] }, { name: 'wingR', par: 'body', p: [-.09, .34, .03] }, { name: 'FL', par: 'body', p: [.05, .2, 0] }, { name: 'FR', par: 'body', p: [-.05, .2, 0] }] }; }, paint: furP(.35, 60) },
  farmer: { cell: .019, s: 1.12, m: () => human({ shirt: '#a33226', pants: '#2f4a72', straps: 1, hat: 'brim', hatC: '#c8a35c', beard: '#8a8378', wide: 1.12 }), pat: 'plaid' },
  waitress: { cell: .019, s: 1.08, m: () => human({ skin: '#8a5a3e', shirt: '#5fb7b0', pants: '#8a5a3e', skirt: '#5fb7b0', apron: '#f2eee6', hair: '#1d130f', long: 1, boots: '#f2eee6', sleeve: '#8a5a3e', wide: .92 }) },
  tourist: { cell: .019, s: 1.1, m: () => human({ skin: '#e0a98a', shirt: '#e08a2a', pants: '#b9a582', hair: '#5d3a1e', sleeve: '#e0a98a', hat: 'cap', hatC: '#1e6f8f', wide: 1.15 }), pat: 'floral' },
  trucker: { cell: .019, s: 1.14, m: () => human({ skin: '#c4886a', shirt: '#33383a', pants: '#27364e', hat: 'cap', hatC: '#b0261e', beard: '#33231a', wide: 1.25 }) },
  camper: { cell: .019, s: 1.1, m: () => human({ skin: '#d8a07f', shirt: '#c7472c', pants: '#46503a', hat: 'beanie', hatC: '#e0b23a', pack: '#2f6b5e', boots: '#5a3b22' }), pat: 'hoops' },
  cop: { cell: .019, s: 1.14, m: () => human({ skin: '#b77e5c', shirt: '#1f2c45', pants: '#151d2e', hat: 'police', hatC: '#141c2d', belt: '#0b0b0c', boots: '#0b0b0c', wide: 1.1 }) },
  bigfoot: { cell: .024, s: 1.5, m: () => human({ skin: '#7a5840', shirt: '#5e4029', pants: '#5e4029', boots: '#4a3020', hair: '#4a301b', beard: '#5a3d26', wide: 1.35, furry: 1 }), paint: furP(.4, 20), disp: (x, y, z) => -.035 * noise3(x * 22, y * 7, z * 22) },
  man: { cell: .019, s: 1.1, m: () => human({ skin: '#d2a07e', shirt: '#5a4632', pants: '#3a4454', hair: '#2c1f16', wide: 1.05 }) },
  woman: { cell: .019, s: 1.05, m: () => human({ skin: '#c98d6d', shirt: '#7a2f45', pants: '#2c3140', hair: '#6b3a1c', long: 1, wide: .92, boots: '#3a1a22' }) },
  suit: { cell: .019, s: 1.1, m: () => human({ skin: '#b98465', shirt: '#23272f', pants: '#23272f', dress: 1, hair: '#1a1512', tie: '#a3271f', boots: '#0b0b0c' }) },
  soldier: { cell: .019, s: 1.12, m: () => human({ skin: '#b8825e', shirt: '#4c5a34', pants: '#4c5a34', hat: 'beret', hatC: '#5a1f1c', belt: '#23210f', boots: '#15120d', wide: 1.08 }), pat: 'camo' },
  guard: { cell: .019, s: 1.12, m: () => human({ skin: '#c08a68', shirt: '#6d7f94', pants: '#1c2230', hat: 'police', hatC: '#1c2230', belt: '#0b0b0c', boots: '#0b0b0c', wide: 1.1 }) },
  sleeper: { cell: .019, s: 1.1, m: () => human({ skin: '#dba685', shirt: '#6f93c9', pants: '#6f93c9', boots: '#dba685', hat: 'nightcap', hatC: '#6f93c9', wide: 1.06, dress: 1 }), pat: 'stripe' },
  sleeperw: { cell: .019, s: 1.05, m: () => human({ skin: '#a8714f', shirt: '#e6a3b4', pants: '#a8714f', gown: '#e6a3b4', boots: '#f2c94c', hair: '#17100c', long: 1, wide: .92, dress: 1 }), pat: 'floral' },
  angler: { cell: .019, s: 1.1, m: () => human({ skin: '#cf9875', shirt: '#e8b41f', pants: '#e8b41f', hat: 'bucket', hatC: '#e8b41f', beard: '#c9c2b4', boots: '#23382c', wide: 1.18 }) },
  forester: { cell: .019, s: 1.12, m: () => human({ skin: '#c98f6c', shirt: '#e0641e', pants: '#3c3a33', hat: 'hard', hatC: '#f1c21b', beard: '#4a2e1a', boots: '#3b2616', wide: 1.14 }), pat: 'hiviz' },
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
const PAT = { // cloth patterns, drawn sharp in the picture instead of on the corners of the mesh
  plaid: 'vec2 u=abs(vON.x)>abs(vON.z)?q.zy:q.xy; vec2 a=fract(u*9.5); float b=(step(.5,a.x)+step(.5,a.y))*.5; c*=mix(1.25,.2,b); float ln=step(abs(a.x-.25),.022)+step(abs(a.y-.25),.022); c=mix(c,vec3(.42,.36,.22),min(ln,1.)*.45);',
  camo: 'float m1=n3(q*vec3(13.,10.,13.)+3.), m2=n3(q*vec3(16.,11.,16.)+19.); c=mix(c,vec3(.115,.095,.06),step(.56,m1)); c=mix(c,vec3(.03,.032,.026),step(.63,m2)); c=mix(c,vec3(.24,.225,.15),step(.66,n3(q*15.+41.)));',
  stripe: 'float sq=abs(vON.x)>abs(vON.z)?q.z:q.x; c=mix(c,vec3(.74,.73,.70),smoothstep(.0,.25,sin(sq*170.))*.85);',
  floral: 'vec2 u=(abs(vON.x)>abs(vON.z)?q.zy:q.xy)*15.; vec2 g=floor(u),f=fract(u)-.5; vec2 o=vec2(h31(vec3(g,1.)),h31(vec3(g,5.)))*.4-.2; f-=o; float an=atan(f.y,f.x), R=length(f); float pe=smoothstep(.02,-.02,R-.24-.09*cos(an*5.+h31(vec3(g,9.))*6.)); c=mix(c,vec3(.82,.72,.42),pe*step(.35,h31(vec3(g,3.)))); c=mix(c,vec3(.55,.12,.05),smoothstep(.07,.05,R)*step(.35,h31(vec3(g,3.))));',
  hoops: 'c*=mix(1.,.62,smoothstep(-.1,.2,sin(q.y*95.)));',
  hiviz: 'c=mix(c,vec3(.82,.85,.72),step(abs(q.y-1.22),.024)+step(abs(abs(q.x)-.1),.022)*step(1.2,q.y));',
};
function skinMat(rough, metal = 0, pat = '') {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough ?? .8, metalness: metal, envMapIntensity: metal ? 2 : .8 });
  return patch(m, { uBeamCol: U.uBeamCol, uMoonC: U.uMoonC }, [['#include <common>', '#include <common>\nattribute float aM; varying vec3 vBP,vON; varying float vM;'], ['#include <begin_vertex>', '#include <begin_vertex>\nvBP=position; vON=normal; vM=aM;']],
    [['#include <common>', `#include <common>
varying vec3 vBP,vON; varying float vM; uniform vec3 uMoonC; float hgt=0.,rg=${(rough ?? .8).toFixed(3)},sss=0.,shn=0.;
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
vec3 bumpy(vec3 p,vec3 n,float h){ vec3 sx=dFdx(p),sy=dFdy(p),r1=cross(sy,n),r2=cross(n,sx); float dt=dot(sx,r1); float hx=dFdx(h),hy=dFdy(h); hx*=step(abs(hx),1.15*length(sx)); hy*=step(abs(hy),1.15*length(sy)); vec3 g=sign(dt)*(hx*r1+hy*r2); return normalize(abs(dt)*n-g); }`],
      ['#include <color_fragment>', metal ? `#include <color_fragment>
{ vec3 q=vBP; float sc=n3(q*vec3(30.,9.,30.)), sp=n3(q*260.); diffuseColor.rgb*=.8+.3*sc; rg=${(rough ?? .4).toFixed(3)}+.22*sc*sc+.06*sp; hgt=sp*.00025; }` : `#include <color_fragment>
{ vec3 q=vBP, c=diffuseColor.rgb; float M=floor(vM+.5), px=length(fwidth(q)); float fine=smoothstep(.006,.0012,px), midd=smoothstep(.03,.006,px);
 if(M<.5){ float p=n3(q*520.), b=n3(q*44.), v=n3(q*17.); c*=.93+.09*p*fine+.10*(b-.5); c=mix(c,c*vec3(1.12,.88,.84),smoothstep(.42,.75,v)*.5); c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.84); hgt=(p*.00022+n3(q*190.)*.0003)*fine; rg=.47+.16*p*fine+.1*b; sss=1.; }
 else if(M<1.5||(M<2.5&&M>1.5)){ bool dn=M>1.5; float yj=exp(-pow((q.y-1.13)*13.,2.))+exp(-pow((q.y-1.03)*17.,2.))+exp(-pow((q.y-.52)*12.,2.))+exp(-pow((q.y-.89)*14.,2.))+exp(-pow((q.y-.14)*15.,2.)); vec3 fq=q*vec3(10.,25.,10.); fq.y+=q.x*9.+n3(q*7.)*2.; float f1=1.-abs(n3(fq)*2.-1.), f2=1.-abs(n3(q*vec3(7.,9.,7.)+n3(q*5.)*1.6+31.)*2.-1.); hgt=(f1*f1*.0065*min(yj,1.)+f2*f2*.0052)*midd; c*=.80+.16*f2+.10*f1*min(yj,1.);
   ${pat && PAT[pat] ? `if(!dn){ ${PAT[pat]} }` : ''}
   vec2 wv=(abs(vON.x)>abs(vON.z)?q.zy:q.xy)*(dn?2100.:2500.); float wf=smoothstep(.0013,.0004,px); float we=dn?sin(wv.x+wv.y):sin(wv.x)*sin(wv.y); c*=1.+we*.15*wf; hgt+=we*.00006*wf; c*=.94+.1*n3(q*300.)*fine; rg=.93;
   if(dn){ float fd=smoothstep(.25,.95,n3(q*vec3(9.,5.,9.)+7.)*.5+smoothstep(.0,.07,q.z)*.45*exp(-pow((q.y-.62)*3.2,2.))+f2*.18); c=mix(vec3(dot(c,vec3(.3,.5,.2))),c,.62); c=mix(c,c*1.7+.012,fd*.55); float sm=smoothstep(.0045,.002,abs(q.z+.002))*step(.02,abs(q.x)); c*=1.-sm*.35*fine; } shn=.35; }
 else if(M<3.5){ float g=n3(q*170.), k=1.-abs(n3(q*vec3(30.,55.,30.))*2.-1.); c*=.8+.3*g*fine; hgt=(k*k*.0009+g*.00025)*midd; rg=.40+.2*g; }
 else if(M<4.5){ vec3 sq=q+vec3(n3(q*9.),n3(q*9.+5.),0.)*.05; float s1=n3(sq*vec3(330.,330.,46.)), s2=n3(sq*vec3(120.,95.,24.)+7.), cl=n3(q*21.); float sh=mix(.5,s1,fine)*.55+s2*.45*midd+.2*(1.-midd); c*=.66+.52*sh+.18*(cl-.5); hgt=(s1*.0011*fine+s2*.0030*midd); rg=.74+.16*s1; shn=.75; }
 else if(M<5.5){ float s1=n3(q*vec3(430.,26.,430.)), s2=n3(q*vec3(120.,14.,120.)+3.); float sh=mix(.5,s1,fine)*.55+s2*.45; c*=.5+.95*sh; hgt=(s1*.0008*fine+s2*.0022*midd); rg=.46+.22*s1; shn=.5; }
 else if(M<6.5){ float g=n3(q*240.); c*=.95+.08*g*fine; rg=.5; }
 else if(M<7.5){ float a=1.-abs(n3(q*58.+n3(q*31.)*2.5)*2.-1.), b=1.-abs(n3(q*128.)*2.-1.); float w=a*a*.7+b*.3; c*=.60+.52*w; c=mix(c,c*vec3(1.05,.98,.86),n3(q*7.)); hgt=(a*a*.0042+b*.0009*fine)*midd; rg=.97; shn=.5; }
 else { float p=n3(q*430.), v=1.-abs(n3(q*vec3(24.,17.,24.)+n3(q*11.)*2.)*2.-1.), w=1.-abs(n3(q*vec3(16.,70.,16.))*2.-1.), mo=n3(q*13.); c*=.78+.3*mo+.08*p*fine; c=mix(c,c*vec3(.66,.74,.92),smoothstep(.93,.99,v)*.28*midd); hgt=(w*w*.00035+p*.00022)*midd; rg=.34+.2*p*fine+.14*mo; sss=1.4; }
 diffuseColor.rgb=c; }`],
      ['#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(rg,.06,1.);'],
      ['#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bumpy(-vViewPosition,normal,hgt);'],
      ['#include <opaque_fragment>', `{ vec3 mv=normalize((viewMatrix*vec4(${MOON.x.toFixed(4)},${MOON.y.toFixed(4)},${MOON.z.toFixed(4)},0.)).xyz), vd=normalize(vViewPosition); float tl=dot(normal,mv), fr=pow(1.-max(dot(vd,normal),0.),3.5); outgoingLight+=diffuseColor.rgb*sss*(vec3(.40,.12,.07)*exp(-pow(tl*3.4-.25,2.))*.11*uMoonC+vec3(.05,.014,.010)); outgoingLight+=(diffuseColor.rgb*.7+.03)*fr*shn*(uMoonC*.16*max(0.,.6-.4*dot(vd,mv))+vec3(.05,.06,.08)); }
#include <opaque_fragment>`]], 'skin' + (rough ?? '') + metal + pat);
}
const mats = {}, matFor = d => { const k = [d.metal ? d.rough : '', d.metal || 0, d.pat || ''].join(); return mats[k] ||= skinMat(d.metal ? d.rough : undefined, d.metal || 0, d.pat || ''); };
export function buildCreature(kind) {
  if (cache[kind]) return cache[kind];
  const d = DEF[kind], src = d.from ? DEF[d.from] : d, m = src.m(); if (m.bird) for (const p of m.prims) p.m ??= p.r1 && p.bone[0] === 'F' || p.cs === '#e0a030' ? 3 : p.cs === '#c41f1a' ? 0 : 4; const o = { bones: m.bones, paint: d.paint, disp: src.disp, pad: src.disp ? .06 : .03 }, H = m.bones.find(b => b.name === 'head')?.p, AO = m.quad ? [.05, .12] : [.03, .075];
  let hi; if (m.parts) { const by = k => m.prims.filter(p => (p.part || '') === k), L = [['', src.cell * .8], ['head', .0058], ['hL', .0062], ['hR', .0062]]; hi = join(L.map(([k, c]) => [by(k), c]).filter(q => q[0].length).map(([P, c]) => meshSDF(P, c, { ...o, pad: .03, ao: AO }))); }
  else if (m.quad) { const hd = m.prims.filter(p => p.bone === 'head' || p.bone === 'neck'), bd = m.prims.filter(p => p.bone !== 'head'); hi = join([meshSDF(bd, src.cell * .82, { ...o, ao: AO }), meshSDF(hd.filter(p => p.bone === 'head'), src.cell * .45, { ...o, ao: [.02, .06] })]); }
  else if (m.hy && kind !== 'brain') { const P = m.eyes && !d.metal ? m.prims.filter(p => !p.ov) : m.prims; hi = join([meshSDF(P.filter(p => p.bone !== 'head'), src.cell * .62, { ...o, ao: AO }), meshSDF(P.filter(p => p.bone === 'head'), src.cell * .5, { ...o, ao: AO })]); }
  else hi = meshSDF(m.prims, src.cell * (m.human ? .7 : 1), { ...o, ao: AO });
  const out = cache[kind] = { hi, mid: m.parts || m.quad ? meshSDF(m.prims, src.cell * 1.15, { ...o, ao: AO }) : null, lo: meshSDF(m.prims, src.cell * 2.1, o), bones: m.bones, s: src.s * (d.scale || 1), hy: m.hy, mat: matFor(d), quad: m.quad, human: m.human, bird: m.bird, face: m.face && H ? [0, 1, 2].map(k => faceGeo(m.face, H, k)) : m.eyes && H && !d.metal ? [eyeGeo(m.eyes, H)] : null }; for (const g of [out.hi, out.mid, out.lo, ...(out.face || [])]) if (g) g.userData.keep = 1; out.mat.userData.keep = 1; return out;
}
export function makeCreature(kind) {
  const c = buildCreature(kind), g = new THREE.Group(), by = {}, bones = [];
  for (const b of c.bones) { const n = new THREE.Bone(); n.name = b.name; const p = b.par && c.bones.find(q => q.name === b.par).p; n.position.set(b.p[0] - (p ? p[0] : 0), b.p[1] - (p ? p[1] : 0), b.p[2] - (p ? p[2] : 0)); by[b.name] = n; bones.push(n); if (b.par) by[b.par].add(n); }
  c.inv ||= c.bones.map(b => new THREE.Matrix4().makeTranslation(-b.p[0], -b.p[1], -b.p[2]));
  const sk = new THREE.Skeleton(bones, c.inv), sp = new THREE.Sphere(c.hi.boundingSphere.center.clone(), c.hi.boundingSphere.radius * 1.25);
  const mk = geo => { const m = new THREE.SkinnedMesh(geo, c.mat); m.bind(sk, new THREE.Matrix4()); m.boundingSphere = sp.clone(); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  g.add(bones[0]); const hi = mk(c.hi), mid = c.mid ? mk(c.mid) : null, lo = mk(c.lo); lo.visible = false; if (mid) mid.visible = false; g.scale.setScalar(c.s);
  let F = null; if (c.face && by.head) { if (!faceM) { faceM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .07, envMapIntensity: 1.7 }), {}, [['#include <common>', '#include <common>\nattribute float aR; varying float vR;'], ['#include <begin_vertex>', '#include <begin_vertex>\nvR=aR;']], [['#include <common>', '#include <common>\nvarying float vR;'], ['#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=vR;'], ['#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif(vR>.3) material.specularColor*=.25;']], 'face'); faceM.userData.keep = 1; } F = c.face.map((q, i) => { const m = new THREE.Mesh(q, faceM); m.visible = !i; m.userData.eye = 1; by.head.add(m); return m; }); } const talks = F?.length === 3; let bl = 1 + Math.random() * 4;
  const rest = by.root.position.y; let ph = Math.random() * 9;
  g.userData = { hi, lo, bones: by, kind,
    lod(d) { const f = d > 38, n = !mid || d < 13; hi.visible = !f && n; if (mid) mid.visible = !f && !n; lo.visible = f; if (F) { g.userData.far = f; if (f) for (const q of F) q.visible = false; else if (!talks) F[0].visible = true; } },
    // mode: stand | graze | walk | run | float | lookup | aim | work
    anim(mode, speed, dt, t) {
      if (talks && !g.userData.far) { const o = g.userData.gasp ?? (mode === 'float' || mode === 'run'); bl -= dt; if (bl < 0) bl = 2 + Math.random() * 4.5; const sh = bl < .11 && !o; F[0].visible = !o && !sh; F[1].visible = !!o; F[2].visible = sh; }
      const B = by, R = (b, x, y = 0, z = 0, k = 9) => { if (!b) return; const e = 1 - Math.exp(-k * dt); b.rotation.x += (x - b.rotation.x) * e; b.rotation.y += (y - b.rotation.y) * e; b.rotation.z += (z - b.rotation.z) * e; };
      const run = mode === 'run', mv = mode === 'walk' || run; ph += dt * (mv ? Math.max(2, speed * (c.human ? 3.6 : c.bird ? 9 : 3.2) / (run ? 1.5 : 1)) : 1.4);
      const S = Math.sin(ph), C = Math.cos(ph), fl = mode === 'float', a = mv ? (run ? .85 : .42) : 0, ft = t * 5 + ph;
      if (c.quad) {
        if (fl) { for (const [n, o] of [['FL', 0], ['FR', 1.7], ['BL', 3], ['BR', 4.4]]) { R(B[n], Math.sin(ft + o) * .8, 0, 0, 12); R(B[n[0] + 'k' + n[1]], .5 + .4 * Math.sin(ft * 1.3 + o), 0, 0, 12); } R(B.neck, -.25 + .25 * Math.sin(ft * .6)); R(B.head, .2 * Math.sin(ft * .8), .3 * Math.sin(ft * .5)); R(B.tail, .9, .5 * Math.sin(ft)); }
        else if (run) { R(B.FL, S * a, 0, 0, 30); R(B.FR, Math.sin(ph + .6) * a, 0, 0, 30); R(B.BL, -S * a, 0, 0, 30); R(B.BR, -Math.sin(ph + .6) * a, 0, 0, 30); for (const [n, s] of [['Fk', C], ['Bk', -C]]) { R(B[n + 'L'], Math.max(0, s) * .9, 0, 0, 30); R(B[n + 'R'], Math.max(0, s) * .9, 0, 0, 30); } R(B.body, S * .07, 0, 0, 20); R(B.neck, -.05 + S * .1); R(B.head, .05); R(B.tail, -.7); }
        else { /* a four-beat walk: hind, then the fore on the same side, then the other side */ const q = ph * .82; for (const [n, o] of [['BL', 0], ['FL', .25], ['BR', .5], ['FR', .75]]) { const p = q - o * TAU, w = a * .82; R(B[n], Math.sin(p) * w, 0, 0, 20); R(B[n[0] + 'k' + n[1]], Math.max(0, Math.cos(p)) * w * 1.25, 0, 0, 20); } R(B.body, 0, mv ? Math.sin(q) * .025 : 0, mv ? Math.sin(q + .5) * .03 : .008 * Math.sin(t * .5 + ph * .1), 8); const gz = mode === 'graze', lk = mode === 'lookup'; R(B.neck, gz ? 1.05 : lk ? -.5 : mv ? .06 + .07 * Math.sin(ph * 1.64) : .05 * Math.sin(ph * .4), 0, 0, mv ? 9 : 2.5); R(B.head, gz ? .15 + .06 * Math.sin(t * 7) : lk ? -.45 : 0, gz ? 0 : .18 * Math.sin(t * .4 + ph * .1), 0, 2.5); R(B.tail, .1, .35 * Math.sin(t * 2.2 + ph * .1), 0, 6); }
        B.root.position.y = rest + (run ? Math.abs(C) * .07 : mv ? Math.abs(C) * .015 : 0);
      } else if (c.human) {
        if (mode === 'sit') { R(B.legL, -1.45, 0, .08); R(B.legR, -1.45, 0, -.08); R(B.shinL, 1.35); R(B.shinR, 1.35); R(B.armL, -.75, 0, .12); R(B.armR, -.75, 0, -.12); R(B.foreL, -.5); R(B.foreR, -.5); R(B.spine, .08); R(B.head, .05, .4 * Math.sin(t * .4 + ph * .05), 0, 4); B.root.position.y = rest - .42; return; }
        if (fl) { R(B.armL, .3 * Math.sin(ft), 0, 1.5 + .7 * Math.sin(ft * 1.2), 12); R(B.armR, .3 * Math.cos(ft), 0, -1.5 - .7 * Math.cos(ft * 1.1), 12); R(B.foreL, -.6 + .4 * Math.sin(ft)); R(B.foreR, -.6 + .4 * Math.cos(ft)); R(B.legL, Math.sin(ft) * .7, 0, .1, 12); R(B.legR, -Math.sin(ft) * .7, 0, -.1, 12); R(B.shinL, .6 + .4 * Math.cos(ft)); R(B.shinR, .6 - .4 * Math.cos(ft)); R(B.spine, -.25); R(B.head, -.3, .3 * Math.sin(ft * .4)); }
        else { const id = mv ? 0 : 1, sw = Math.sin(t * .37 + ph * .07), br = Math.sin(t * 1.55 + ph * .2); R(B.legL, S * a - id * .03, 0, id * (.035 + sw * .03), 24); R(B.legR, -S * a + id * .05 * Math.max(0, sw), 0, id * (-.035 + sw * .03), 24); R(B.shinL, Math.max(0, C) * a * 1.5 + (mv ? .08 : .03), 0, 0, 24); R(B.shinR, Math.max(0, -C) * a * 1.5 + (mv ? .08 : .03 + .1 * Math.max(0, sw)), 0, 0, 24); R(B.hips, 0, mv ? S * a * .16 : 0, mv ? C * a * .07 : -sw * .035, 14); const lk = mode === 'lookup', am = mode === 'aim', ca = mode === 'call';
          R(B.armL, am ? -1.75 : lk ? -.3 : -S * a * .8 + id * .02 * br, 0, am ? -.35 : lk ? .5 : .06 + id * .012 * br, 14); R(B.armR, am ? -1.6 : ca ? -.9 : lk ? -2.4 : S * a, 0, am ? .3 : ca ? -.15 : -.06, 14); R(B.foreL, am ? -.35 : run ? -1.3 : -.2 - (mv ? Math.max(0, S) * .32 : 0), 0, 0, 14); R(B.foreR, am ? -.6 : ca ? -2 : lk ? -.6 : run ? -1.3 : -.2 - (mv ? Math.max(0, -S) * .32 : 0), 0, 0, 14); R(B.spine, am ? -.35 : run ? .22 : lk ? -.1 : .025 + id * .012 * br, mv && !am ? -S * a * .3 : 0, id && !am ? sw * .04 : 0, 12); R(B.head, am ? -.35 : lk ? -.55 : 0, mv ? S * a * .16 : lk ? .06 * Math.sin(t * .9) : .34 * Math.sin(t * .5 + ph * .05) * Math.sin(t * .23), 0, 5); }
        B.root.position.y = rest + (mv ? Math.abs(C) * (run ? .05 : .02) : 0);
      } else if (c.bird) { const w = run || fl ? 1.3 : 0; R(B.wingL, 0, 0, w * (.6 + .6 * Math.sin(t * 34)), 40); R(B.wingR, 0, 0, -w * (.6 + .6 * Math.sin(t * 34)), 40); R(B.FL, fl ? Math.sin(ft) * .8 : S * a * 1.1, 0, 0, 30); R(B.FR, fl ? -Math.sin(ft) * .8 : -S * a * 1.1, 0, 0, 30); const pk = mode === 'graze' && Math.sin(t * 3 + ph) > .1; R(B.neck, pk ? 1.5 : mv ? .2 + .25 * S : 0, 0, 0, 16); R(B.body, pk ? .4 : 0, 0, 0, 12); }
    } };
  return g;
}
export { cap, ell, rbox, both, cut };
