// Shared world state: solid things, shader uniforms, surface queries.
import * as THREE from 'three';
import { inPoly } from './airport.js';
import { segNear } from './geo.js';
const C = 400;
export class World {
  constructor() { this.h = new Map(); this.uniforms = { uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uOrigin: { value: new THREE.Vector3() } }; this.softGround = false; }
  put(o, r) { for (let i = Math.floor((o.x - r) / C); i <= Math.floor((o.x + r) / C); i++) for (let k = Math.floor((o.z - r) / C); k <= Math.floor((o.z + r) / C); k++) { const q = i + ',' + k; (this.h.get(q) || this.h.set(q, []).get(q)).push(o); } return o; }
  addBox(x, z, hw, hl, a, y0, y1, kind, name) { return this.put({ t: 0, x, z, hw, hl, c: Math.cos(a), s: Math.sin(a), y0: y0 - 5, y1, kind, name }, Math.hypot(hw, hl)); }
  addCyl(x, z, r, y0, y1, kind, name) { return this.put({ t: 1, x, z, r, y0, y1, kind, name }, r); }
  addPoly(p, b, y0, y1, kind, name) { return this.put({ t: 2, x: b.x, z: b.z, p, y0: y0 - 5, y1, kind, name }, Math.hypot(b.w, b.l) / 2); }
  hit(x, y, z, ground) { if (ground && this.softGround) return null; const L = this.h.get(Math.floor(x / C) + ',' + Math.floor(z / C)); if (!L) return null;
    for (const o of L) { if (y < o.y0 || y > o.y1) continue; const dx = x - o.x, dz = z - o.z;
      if (o.t === 1) { const d = Math.hypot(dx, dz); if (d < o.r) return { nx: dx / (d || 1), nz: dz / (d || 1), pen: o.r - d, kind: o.kind, name: o.name }; }
      else if (o.t === 0) { const u = dx * o.c + dz * o.s, v = -dx * o.s + dz * o.c, pu = o.hw - Math.abs(u), pv = o.hl - Math.abs(v); if (pu > 0 && pv > 0) { const a = pu < pv ? [Math.sign(u) || 1, 0] : [0, Math.sign(v) || 1]; return { nx: a[0] * o.c - a[1] * o.s, nz: a[0] * o.s + a[1] * o.c, pen: Math.min(pu, pv), kind: o.kind, name: o.name }; } }
      else if (inPoly(o.p, x, z)) { let b = { d: 1e9 }; for (let i = 0; i < o.p.length; i++) { const q = segNear(...o.p[i], ...o.p[(i + 1) % o.p.length], x, z); if (q.d < b.d) b = q; } return { nx: (b.x - x) / (b.d || 1), nz: (b.z - z) / (b.d || 1), pen: b.d, kind: o.kind, name: o.name }; } }
    return null; }
}
