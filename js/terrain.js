// Streaming quadtree terrain: Sentinel-2 cloudless imagery over real elevation (Terrarium tiles).
import * as THREE from 'three';
import { toLon, toLat, toX, toZ, surface, clamp } from './geo.js';
const IMG = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;
const ELV = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const lonT = (x, z) => x / 2 ** z * 360 - 180, latT = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const tx = (lon, z) => (((lon + 180) % 360 + 360) % 360) / 360 * 2 ** z, /* a longitude past 180 wraps round */ ty = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
const SEG = 32, EMAX = 12;

let blankTex; const blank = () => (blankTex ||= (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })());
class Elevation {
  constructor(limit) { this.m = new Map(); this.limit = limit; this.cv = document.createElement('canvas'); this.cv.width = this.cv.height = 256; this.g = this.cv.getContext('2d', { willReadFrequently: true }); this.active = 0; this.q = []; }
  get(z, x, y, prio = 0) { const k = z + '/' + x + '/' + y; let e = this.m.get(k); if (e) { this.m.delete(k); this.m.set(k, e); return e; } e = { k, z, x, y, d: null, prio, p: null }; e.p = new Promise(r => (e.done = r)); this.m.set(k, e); this.q.push(e); this.pump(); if (this.m.size > this.limit) for (const [kk, v] of this.m) { if (this.m.size <= this.limit) break; if (v.d) this.m.delete(kk); } return e; }
  pump() { while (this.active < 8 && this.q.length) { let b = 0; this.q.forEach((e, i) => { if (e.prio > this.q[b].prio) b = i; }); const e = this.q.splice(b, 1)[0]; this.active++; this.load(e).finally(() => { this.active--; e.done(e); this.pump(); }); } }
  async load(e, n = 0) { try { const r = await fetch(ELV(e.z, e.x, e.y)); if (!r.ok) throw 0; const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); this.g.drawImage(b, 0, 0); const p = this.g.getImageData(0, 0, 256, 256).data, d = new Float32Array(65536); for (let i = 0; i < 65536; i++) d[i] = p[i * 4] * 256 + p[i * 4 + 1] + p[i * 4 + 2] / 256 - 32768; e.d = d; } catch { if (n < 2) { await new Promise(r => setTimeout(r, 900)); return this.load(e, n + 1); } e.d = new Float32Array(65536); e.fail = true; this.failed = (this.failed || 0) + 1; } }
  bil(d, fx, fy) { fx = clamp(fx - .5, 0, 254.999); fy = clamp(fy - .5, 0, 254.999); const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, o = j * 256 + i; return (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[o + 256] * (1 - u) + d[o + 257] * u) * v; }
  at(x, z) { const lo = toLon(x), la = toLat(z); for (let q = EMAX; q >= 4; q--) { const X = tx(lo, q), Y = ty(la, q), e = this.m.get(q + '/' + (X | 0) + '/' + (Y | 0)); if (e?.d && !e.fail) return this.bil(e.d, (X % 1) * 256, (Y % 1) * 256); } return null; }
  ensure(x, z, q = EMAX, prio = 1e9) { return this.get(q, tx(toLon(x), q) | 0, ty(toLat(z), q) | 0, prio).p; }
}

export class Terrain {
  constructor(scene, ports, { mobile = false, uniforms }) {
    this.group = new THREE.Group(); scene.add(this.group); this.ports = ports; this.K = mobile ? 1.15 : 1.75; this.maxZ = mobile ? 15 : 16; this.imgMax = 14; this.uniforms = uniforms; this.el = new Elevation(mobile ? 90 : 220);
    this.tiles = new Map(); this.tex = new Map(); this.roots = []; this.jobs = 0; this.maxJobs = mobile ? 8 : 14; this.frame = 0; this.tmp = { h: 0, w: 0 };
    this.index = this.makeIndex();
  }
  makeIndex() { const I = [], n = SEG + 1; for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * n + i; I.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); } const edge = []; for (let i = 0; i <= SEG; i++) edge.push(i); for (let j = 1; j <= SEG; j++) edge.push(j * n + SEG); for (let i = SEG - 1; i >= 0; i--) edge.push(SEG * n + i); for (let j = SEG - 1; j >= 0; j--) edge.push(j * n); this.edge = edge; const o = n * n; for (let k = 0; k < edge.length - 1; k++) { I.push(edge[k], edge[k + 1], o + k, edge[k + 1], o + k + 1, o + k); } return new THREE.BufferAttribute(new Uint16Array(I), 1); }
  /** Ground under a point. h is null-safe: falls back to sea level until elevation arrives. */
  sample(x, z, out = {}) { const r = this.el.at(x, z); out.known = r !== null; return surface(this.ports, x, z, r ?? 1, out); }
  texture(z, x, y) { const k = z + '/' + x + '/' + y; let t = this.tex.get(k); if (!t) { t = { n: 0, k, p: new Promise(res => { const go = n => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { const q = new THREE.Texture(im); q.colorSpace = THREE.SRGBColorSpace; q.anisotropy = 4; q.needsUpdate = true; t.t = q; res(q); }; im.onerror = () => (n < 2 ? setTimeout(() => go(n + 1), 1200) : res(null)); im.src = IMG(z, x, y); }; go(0); }) }; this.tex.set(k, t); } t.n++; return t; }
  drop(t) { if (--t.n <= 0) { t.t?.dispose(); this.tex.delete(t.k); } }
  material(map) { const m = new THREE.MeshLambertMaterial({ map, color: map ? 0xffffff : 0x2f5a2c }); if (!map) m.map = blank(); m.onBeforeCompile = s => { Object.assign(s.uniforms, this.uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aw; varying float vW; varying vec3 vL; varying vec3 vP;uniform vec3 uOrigin;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=aw; vP=(modelMatrix*vec4(position,1.)).xyz; vL=vec3(vP.x+uOrigin.x,vP.y,vP.z+uOrigin.z);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying float vW; varying vec3 vL; varying vec3 vP; uniform float uTime; uniform vec3 uSun,uSunCol,uSky,uDeep;
float h2(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);} float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float dc=length(vP-cameraPosition); diffuseColor.rgb=pow(diffuseColor.rgb,vec3(.92))*1.5; float g0=dot(diffuseColor.rgb,vec3(.33)); diffuseColor.rgb=mix(vec3(g0),diffuseColor.rgb,1.08);
if(vW<.5&&dc<9000.){float a=1.-smoothstep(1500.,9000.,dc);float n=vn(vL.xz*.045)*.6+vn(vL.xz*.17)*.4;diffuseColor.rgb*=mix(1.,.72+.56*n,a); float b=1.-smoothstep(150.,900.,dc);diffuseColor.rgb*=mix(1.,.7+.6*vn(vL.xz*.9),b);}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
float wa=smoothstep(.35,.65,vW); vec3 im=texture2D(map,vMapUv).rgb; wa=max(wa,(1.-smoothstep(2.,5.,vL.y))*smoothstep(.62,.85,im.b/max(im.g,.004))*smoothstep(.95,1.25,im.g/max(im.r,.004))); if(wa>0.){ vec3 V=normalize(cameraPosition-vP); vec2 q=vL.xz; float fd=exp(-dc*.0009),fe=exp(-dc*.00006); vec3 N=normalize(vec3((vn(q*.11+uTime*.5)-vn(q*.11+vec2(7.3)-uTime*.4))*.16*fd+(vn(q*.018+uTime*.12)-.5)*.10*fe,1.,(vn(q*.12-uTime*.45)-vn(q*.12+vec2(3.1)+uTime*.4))*.16*fd+(vn(q*.02-uTime*.1+9.)-.5)*.10*fe)); float fr=.03+.97*pow(1.-max(dot(N,V),0.),5.); vec3 H=normalize(V+uSun); vec3 base=mix(gl_FragColor.rgb,uDeep,.45); vec3 c=mix(base,uSky,clamp(fr,0.,.85)); c+=uSunCol*pow(max(dot(N,H),0.),220.)*1.6; gl_FragColor.rgb=mix(gl_FragColor.rgb,c,wa);} `); }; m.customProgramCacheKey = () => 'terr' + !!map; return m; }
  async build(z, x, y, prio) { const key = z + '/' + x + '/' + y, T = { key, z, x, y, state: 1, used: this.frame }; this.tiles.set(key, T); this.jobs++;
    try {
      const ez = clamp(z - 2, 5, EMAX), ed = z - ez, iz = Math.min(z, this.imgMax), id = z - iz; T.tx = this.texture(iz, x >> id, y >> id); const [e, map] = await Promise.all([this.el.get(ez, x >> ed, y >> ed, prio).p, T.tx.p]); if (!this.tiles.has(key)) { this.drop(T.tx); return; }
      const n = SEG + 1, tot = n * n + this.edge.length, P = new Float32Array(tot * 3), N = new Float32Array(tot * 3), U = new Float32Array(tot * 2), W = new Float32Array(tot), sc = 256 / 2 ** ed, ox = (x % 2 ** ed) * sc, oy = (y % 2 ** ed) * sc, ts = 1 / 2 ** id, ux = (x % 2 ** id) * ts, uy = (y % 2 ** id) * ts;
      const cx = toX(lonT(x + .5, z)), cz = toZ(latT(y + .5, z)), w = toX(lonT(x + 1, z)) - toX(lonT(x, z)), near = this.ports.filter(p => Math.hypot(p.x - cx, p.z - cz) < w + 12000), o = this.tmp; let lo = 1e9, hi = -1e9;
      const zs = []; for (let j = 0; j <= SEG; j++) zs.push(toZ(latT(y + j / SEG, z)) - cz);
      for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) { const k = j * n + i, px = (i / SEG - .5) * w, pz = zs[j]; surface(near, cx + px, cz + pz, this.el.bil(e.d, ox + i / SEG * sc, oy + j / SEG * sc), o); P[k * 3] = px; P[k * 3 + 1] = o.h; P[k * 3 + 2] = pz; W[k] = o.w; U[k * 2] = ux + i / SEG * ts; U[k * 2 + 1] = 1 - (uy + j / SEG * ts); lo = Math.min(lo, o.h); hi = Math.max(hi, o.h); }
      const dx = w / SEG, H = (i, j) => P[(clamp(j, 0, SEG) * n + clamp(i, 0, SEG)) * 3 + 1]; for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) { const k = (j * n + i) * 3, a = H(i - 1, j) - H(i + 1, j), b = H(i, j - 1) - H(i, j + 1), l = Math.hypot(a, 2 * dx, b); N[k] = a / l; N[k + 1] = 2 * dx / l; N[k + 2] = b / l; }
      const sk = Math.max(4, w * .035); this.edge.forEach((k, i) => { const q = n * n + i; for (let c = 0; c < 3; c++) { P[q * 3 + c] = P[k * 3 + c]; N[q * 3 + c] = N[k * 3 + c]; } P[q * 3 + 1] -= sk; U[q * 2] = U[k * 2]; U[q * 2 + 1] = U[k * 2 + 1]; W[q] = W[k]; });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('aw', new THREE.BufferAttribute(W, 1)); g.setIndex(this.index); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (lo + hi) / 2, 0), Math.hypot(w * .71, (hi - lo) / 2 + sk));
      const m = new THREE.Mesh(g, this.material(map)); m.receiveShadow = z >= 14; m.visible = false; m.matrixAutoUpdate = true; Object.assign(T, { mesh: m, cx, cz, hi, state: 2 }); this.group.add(m);
    } finally { this.jobs--; } }
  /** The map frame changed: every tile keeps its place on Earth, so its x grows by r. */
  rescale(r) { for (const T of this.tiles.values()) if (T.mesh) { T.cx *= r; T.mesh.scale.x *= r; } }
  update(cam, origin) { // cam: absolute world position
    this.frame++; const show = new Set(), want = []; const visit = (z, x, y) => {
      const key = z + '/' + x + '/' + y, T = this.tiles.get(key), x0 = toX(lonT(x, z)), x1 = toX(lonT(x + 1, z)), z0 = toZ(latT(y, z)), z1 = toZ(latT(y + 1, z)), dx = Math.max(x0 - cam.x, 0, cam.x - x1), dz = Math.max(z0 - cam.z, 0, cam.z - z1), dy = Math.max(0, cam.y - (T?.hi ?? 0)), d = Math.hypot(dx, dy, dz), s = x1 - x0; if (T) T.used = this.frame; else want.push([d / s + (z > 11 ? 0 : -5 + z * .1), z, x, y]);
      const split = z < this.maxZ && d < s * this.K; if (split) { const ch = [[x * 2, y * 2], [x * 2 + 1, y * 2], [x * 2, y * 2 + 1], [x * 2 + 1, y * 2 + 1]]; const ok = ch.every(([a, b]) => { const c = this.tiles.get((z + 1) + '/' + a + '/' + b); return c?.state === 2; }); if (ok || T?.state !== 2) { let any = true; for (const c of ch) any = visit(z + 1, ...c) && any; if (any) return true; } else { for (const [a, b] of ch) { const k = (z + 1) + '/' + a + '/' + b, c = this.tiles.get(k); if (c) c.used = this.frame; else want.push([d / s, z + 1, a, b]); } } }
      if (T?.state === 2) { show.add(T); return true; } return false; };
    { const z = 6, lo = toLon(cam.x), la = clamp(toLat(cam.z), -70, 70); const n = 2 ** z; for (let x = Math.floor((lo - 11 + 180) / 360 * n); x <= Math.floor((lo + 11 + 180) / 360 * n); x++) for (let y = Math.floor(ty(la + 9, z)); y <= Math.floor(ty(la - 9, z)); y++) visit(z, ((x % n) + n) % n, y); } // the ground within about 1,000 km
    want.sort((a, b) => a[0] - b[0]); this.pending = want.length + this.jobs; for (const [p, z, x, y] of want) { if (this.jobs >= this.maxJobs) break; if (!this.tiles.has(z + '/' + x + '/' + y)) this.build(z, x, y, -p); }
    for (const [k, T] of this.tiles) { if (T.mesh) { T.mesh.visible = show.has(T); T.mesh.position.set(T.cx - origin.x, 0, T.cz - origin.z); } if (T.state === 2 && this.frame - T.used > 240) { this.group.remove(T.mesh); T.mesh.geometry.dispose(); T.mesh.material.dispose(); this.drop(T.tx); this.tiles.delete(k); } }
  }
}
