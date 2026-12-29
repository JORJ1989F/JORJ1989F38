// Beam, particles, tracers, lightning and the final image pass.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { U, GLSL_NOISE, TAU, rng } from './util.js';

export class Beam {
  constructor(scene) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true); g.translate(0, -.5, 0); this.u = { uTime: U.uTime, uC: U.uBeamCol, uK: { value: 0 }, uTop: { value: 1.2 }, uBot: { value: 3 }, uH: { value: 10 } };
    const mk = (inner) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: inner ? THREE.BackSide : THREE.FrontSide, blending: THREE.AdditiveBlending,
      vertexShader: 'uniform float uTop,uBot,uH; varying vec3 vN,vV,vP; varying float vT; void main(){ float t=-position.y; vT=t; float r=mix(uTop,uBot,pow(t,.85)); vec3 p=vec3(position.x*r,-t*uH,position.z*r); vP=p; vec4 mv=modelViewMatrix*vec4(p,1.); vV=-mv.xyz; vN=normalMatrix*vec3(position.x,(uBot-uTop)/uH,position.z); gl_Position=projectionMatrix*mv; }',
      fragmentShader: GLSL_NOISE + `uniform float uTime,uK,uH; uniform vec3 uC; varying vec3 vN,vV,vP; varying float vT; void main(){ float f=abs(dot(normalize(vN),normalize(vV))); float a=atan(vP.x,vP.z); float body=pow(f,1.6);
        float n=fb(vec2(a*2.5+sin(uTime*.3)*2.,vP.y*.35+uTime*1.6)); float ring=pow(.5+.5*sin(vP.y*2.1-uTime*9.),10.); float sh=pow(.5+.5*sin(a*14.+n*5.+uTime*1.2),3.);
        float al=body*(.13+.2*n+.17*ring+.10*sh)*mix(1.5,.62,vT)*smoothstep(1.,.93,vT); al+=smoothstep(.10,.0,vT)*.6*body; gl_FragColor=vec4(mix(uC,vec3(1.),.18*ring+.25*smoothstep(.2,0.,vT))*al*uK*.8,al); }` })); m.frustumCulled = false; m.renderOrder = 8; scene.add(m); return m; };
    this.m = [mk(true), mk(false)];
    const n = 520, P = new Float32Array(n * 3), r = rng(2); for (let i = 0; i < n * 3; i++) P[i] = r(); const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(P, 3)); this.pu = { ...this.u, uPx: { value: 1000 } };
    const p = this.p = new THREE.Points(pg, new THREE.ShaderMaterial({ uniforms: this.pu, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'uniform float uTime,uTop,uBot,uH,uPx; varying float vA; void main(){ float t=fract(position.x-uTime*(.16+.3*position.z)); float r=mix(uTop,uBot,t)*sqrt(position.y)*.95; float a=position.z*60.+uTime*(1.2+position.y*2.)+t*3.; vec4 v=modelViewMatrix*vec4(cos(a)*r,-t*uH,sin(a)*r,1.); gl_Position=projectionMatrix*v; gl_PointSize=max(1.5,(.05+.06*position.z)*uPx/-v.z); vA=smoothstep(0.,.15,t)*smoothstep(1.,.8,t);}', fragmentShader: 'uniform vec3 uC; uniform float uK; varying float vA; void main(){ float a=smoothstep(.5,0.,length(gl_PointCoord-.5))*vA*uK; gl_FragColor=vec4((uC+.35)*a*2.4,a);}' })); p.frustumCulled = false; p.renderOrder = 9; scene.add(p);
    const s = this.spot = new THREE.SpotLight(0xffffff, 0, 90, .3, .5, 0); s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.camera.near = 1.2; s.shadow.bias = -.002; scene.add(s, s.target);
    this.under = new THREE.PointLight(0xffffff, 0, 30, 1.1); scene.add(this.under);
  }
  set(x, y, z, h, top, bot, k, dt) { for (const m of [...this.m, this.p]) { m.position.set(x, y, z); m.visible = k > .01; } this.u.uK.value = k; this.u.uTop.value = top; this.u.uBot.value = bot; this.u.uH.value = h; const s = this.spot; s.color.copy(U.uBeamCol.value).lerp(new THREE.Color(1, 1, 1), .28); s.position.set(x, y + .2, z); s.target.position.set(x, y - h, z); s.angle = Math.min(1.1, Math.atan2(bot * 1.18, h)); s.intensity = k * 5.2 * (this.dim || 1); s.castShadow = k > .05 && this.shadows !== false; this.under.color.copy(U.uBeamCol.value).lerp(new THREE.Color(1, .75, .5), .5 * (1 - k)); this.under.position.set(x, y - 3.4, z); }
}

export class Particles {
  constructor(scene, n = 1600) {
    this.n = n; this.i = 0; this.sets = [true, false].map(add => { const g = new THREE.BufferGeometry(), P = new Float32Array(n * 3).fill(-999), C = new Float32Array(n * 4), S = new Float32Array(n); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4)); g.setAttribute('aS', new THREE.BufferAttribute(S, 1));
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uPx: { value: 1000 } }, vertexShader: 'attribute vec4 aC; attribute float aS; uniform float uPx; varying vec4 vC; varying float vR; void main(){vC=aC; vR=position.x*7.; vec4 v=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*v; gl_PointSize=clamp(aS*uPx/-v.z,1.,900.);}', fragmentShader: GLSL_NOISE + `varying vec4 vC; varying float vR; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p); ${add ? 'float a=smoothstep(.5,0.,d); a*=a;' : 'float a=smoothstep(.5,.12,d+.22*(fb(gl_PointCoord*4.+vR)-.5));'} gl_FragColor=vec4(vC.rgb${add ? '*a*vC.a' : ''},a*vC.a);}` });
      const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = add ? 7 : 6; scene.add(p); return { P, C, S, g, m, L: Array.from({ length: n }, () => null), i: 0 }; });
  }
  emit(add, x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a = 1, grav = 0, drag = 0) { const S = this.sets[add ? 0 : 1]; S.L[S.i] = { x, y, z, vx, vy, vz, t: 0, life, s0, s1, r, g, b, a, grav, drag }; S.i = (S.i + 1) % this.n; }
  burst(add, x, y, z, n, sp, life, s0, s1, r, g, b, a = 1, grav = 0, drag = 1, up = 0) { for (let i = 0; i < n; i++) { const u = Math.random() * 2 - 1, t = Math.random() * TAU, q = Math.sqrt(1 - u * u), v = sp * (.3 + Math.random() * .7); this.emit(add, x, y, z, Math.cos(t) * q * v, u * v + up, Math.sin(t) * q * v, life * (.5 + Math.random() * .7), s0, s1, r, g, b, a, grav, drag); } }
  update(dt, px) { for (const S of this.sets) { S.m.uniforms.uPx.value = px; for (let i = 0; i < this.n; i++) { const p = S.L[i]; if (!p) continue; p.t += dt; if (p.t > p.life) { S.L[i] = null; S.S[i] = 0; S.C[i * 4 + 3] = 0; S.P[i * 3 + 1] = -999; continue; } const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const t = p.t / p.life; S.P[i * 3] = p.x; S.P[i * 3 + 1] = p.y; S.P[i * 3 + 2] = p.z; S.S[i] = p.s0 + (p.s1 - p.s0) * Math.sqrt(t); S.C[i * 4] = p.r; S.C[i * 4 + 1] = p.g; S.C[i * 4 + 2] = p.b; S.C[i * 4 + 3] = p.a * (1 - t) * Math.min(1, t * 12); } for (const k of ['position', 'aC', 'aS']) S.g.attributes[k].needsUpdate = true; } }
  clear() { for (const S of this.sets) { S.L.fill(null); S.P.fill(-999); S.C.fill(0); } }
}
export class Segs { // glowing line segments: tracers, lightning
  constructor(scene, n = 420) { this.n = n; const g = new THREE.CylinderGeometry(1, 1, 1, 6); this.m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }), n); this.m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.m.frustumCulled = false; this.k = 0; scene.add(this.m); this.q = new THREE.Quaternion(); this.up = new THREE.Vector3(0, 1, 0); this.live = []; }
  seg(a, b, w, r, g, bl) { if (this.k >= this.n) return; const d = b.clone().sub(a), l = d.length() || .01; this.q.setFromUnitVectors(this.up, d.divideScalar(l)); this.m.setMatrixAt(this.k, new THREE.Matrix4().compose(a.clone().lerp(b, .5), this.q, new THREE.Vector3(w, l, w))); this.m.instanceColor.setXYZ(this.k++, r, g, bl); }
  bolt(a, b, w, amp, r, g, bl, n = 9) { let p = a.clone(); for (let i = 1; i <= n; i++) { const t = i / n, q = a.clone().lerp(b, t); if (i < n) q.add(new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(amp)); this.seg(p, q, w, r, g, bl); p = q; } }
  tracer(a, b, sp = 130, col = [6, 4, 1.4]) { this.live.push({ a: a.clone(), b: b.clone(), t: 0, d: a.distanceTo(b) / sp, col }); }
  begin(dt) { this.k = 0; this.live = this.live.filter(l => (l.t += dt) < l.d + .02); for (const l of this.live) { const t = Math.min(1, l.t / l.d), s = Math.max(0, t - .12); this.seg(l.a.clone().lerp(l.b, s), l.a.clone().lerp(l.b, t), .035, ...l.col); } }
  end() { this.m.count = this.k; this.m.instanceMatrix.needsUpdate = true; this.m.instanceColor.needsUpdate = true; }
}

export class Post {
  constructor(renderer, scene, camera) {
    this.r = renderer; this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 }); this.c = new EffectComposer(renderer, this.rt); this.c.setPixelRatio(1); this.rp = new RenderPass(scene, camera); this.c.addPass(this.rp); this.bloom = new UnrealBloomPass(new THREE.Vector2(16, 16), .34, .62, 1.05); { const m = this.bloom.materialHighPassFilter, t = 'vec4 texel = texture2D( tDiffuse, vUv );'; if (!m.fragmentShader.includes(t)) console.warn('bloom patch'); m.fragmentShader = m.fragmentShader.replace(t, 'vec4 texel = min( texture2D( tDiffuse, vUv ), vec4( 5. ) );'); } this.c.addPass(this.bloom);
    this.f = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uT: U.uTime, uExp: { value: 1.42 }, uAsp: { value: 1.7 }, uHurt: { value: 0 }, uWarp: { value: 0 }, uCloak: { value: 0 }, uPulse: { value: new THREE.Vector3(.5, .5, 9) }, uRes: { value: new THREE.Vector2() }, uFade: { value: 0 }, uGrain: { value: 1 } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uT,uExp,uAsp,uHurt,uWarp,uCloak,uFade,uGrain; uniform vec3 uPulse; uniform vec2 uRes;
      float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      vec3 aces(vec3 x){ mat3 a=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777), b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x=a*x; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081); return clamp(b*x,0.,1.);}
      void main(){ vec2 uv=vUv, c=uv-.5; float r2=dot(c,c); vec2 d=(uv-uPulse.xy)*vec2(uAsp,1.); float l=length(d), w=exp(-pow((l-uPulse.z)*14.,2.))*step(uPulse.z,1.6); uv-=d/max(l,.001)*w*.035; 
      vec3 col; float ca=.0009+r2*.0022+uHurt*.004+w*.006+uWarp*.01; col.r=texture2D(tDiffuse,uv+c*ca).r; col.g=texture2D(tDiffuse,uv).g; col.b=texture2D(tDiffuse,uv-c*ca).b;
      if(uWarp>.001){vec3 s=vec3(0.); for(int i=0;i<10;i++){s+=texture2D(tDiffuse,mix(uv,vec2(.5,.62),float(i)*.022*uWarp)).rgb;} col=mix(col,s/10.,min(1.,uWarp*2.));}
      col*=uExp; col=min(col,vec3(60.)); float lum=dot(col,vec3(.2126,.7152,.0722)); col=mix(vec3(lum),col,1.12-uCloak*.55); col*=mix(vec3(1.),vec3(.72,.95,1.12),uCloak); col=aces(col); col*=1.-r2*.85; col=mix(col,vec3(.75,.06,.02),uHurt*smoothstep(.12,.55,r2)*.8);
      col=pow(col,vec3(.4545)); col=mix(col,col*col*(3.-2.*col),.12); col+=(h(gl_FragCoord.xy+fract(uT)*91.)-.5)*.028*uGrain*(1.-min(lum,1.)*.6); col*=1.-uFade; gl_FragColor=vec4(col,1.); }` }); this.c.addPass(this.f); this.u = this.f.uniforms;
  }
  size(w, h) { this.r.setPixelRatio(1); this.r.setSize(w, h, false); this.c.setSize(w, h); this.u.uAsp.value = w / h; this.u.uRes.value.set(w, h); }
  samples(n) { for (const t of [this.c.renderTarget1, this.c.renderTarget2]) { if (t.samples !== n) { t.samples = n; t.dispose(); } } }
  render(scene, camera) { this.rp.scene = scene; this.rp.camera = camera; this.c.render(); }
}
