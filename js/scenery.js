// Surroundings of an airport, from OpenStreetMap (data/x/<IATA>.json, made by tools/build-extras.mjs):
// roads with moving traffic, railways, car parks with parked cars, forest, oil palm estates, fuel tanks, pylons, grandstands.
// Everything is in metres from the airport reference point (x east, z south) and follows the terrain.
import * as THREE from 'three';
import { mergeGeometries, tint } from './geomutil.js';
import { inPoly } from './airport.js';
import { glowTex } from './aircraft.js';
import { segNear, clamp } from './geo.js';

const pts = a => { const r = []; for (let i = 0; i < a.length; i += 2) r.push([a[i], a[i + 1]]); return r; };
const rnd = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
const col = c => new THREE.Color(c), UP = new THREE.Vector3(0, 1, 0);

/** 10 m grid of ground that must stay clear of trees and parked cars. */
class Mask {
  constructor(R, c = 10) { this.R = R; this.c = c; this.n = Math.ceil(2 * R / c); this.d = new Uint8Array(this.n * this.n); }
  at(x, z) { const i = Math.floor((x + this.R) / this.c), k = Math.floor((z + this.R) / this.c); return i < 0 || k < 0 || i >= this.n || k >= this.n ? 1 : this.d[k * this.n + i]; }
  disc(x, z, r) { const { c, n, R } = this, i0 = Math.max(0, Math.floor((x - r + R) / c)), i1 = Math.min(n - 1, Math.floor((x + r + R) / c)), k1 = Math.min(n - 1, Math.floor((z + r + R) / c)); for (let k = Math.max(0, Math.floor((z - r + R) / c)); k <= k1; k++) this.d.fill(1, k * n + i0, k * n + i1 + 1); }
  line(a, b, r) { const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(this.c, r))); for (let i = 0; i <= m; i++) this.disc(a[0] + (b[0] - a[0]) * i / m, a[1] + (b[1] - a[1]) * i / m, r); }
  poly(Q) { let z0 = 1e9, z1 = -1e9; for (const q of Q) { z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); } for (let z = z0; z <= z1; z += this.c) { const xs = []; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if ((Q[i][1] > z) !== (Q[j][1] > z)) xs.push((Q[j][0] - Q[i][0]) * (z - Q[i][1]) / (Q[j][1] - Q[i][1]) + Q[i][0]); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) this.line([xs[i], z], [xs[i + 1], z], this.c / 2); } }
}
/** Flat coloured strips and patches laid on the ground. Points are [x, y, z]. */
class Ribbon {
  constructor() { this.P = []; this.C = []; }
  tri(a, b, c, k) { if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0) [b, c] = [c, b]; this.P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.C.push(k.r, k.g, k.b); }
  quad(a, b, c, d, k) { this.tri(a, b, c, k); this.tri(a, c, d, k); }
  /** L: centre line of [x, z, y, distance]. off: metres to the left of the direction of travel. dash: [painted, gap] metres. */
  strip(L, w, off, k, dy = 0, dash = null) {
    let pl, pr; const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    for (let i = 0; i < L.length; i++) { const a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = dz / l, nz = -dx / l, p = L[i];
      const l0 = [p[0] + nx * (off + w / 2), p[2] + dy, p[1] + nz * (off + w / 2)], r0 = [p[0] + nx * (off - w / 2), p[2] + dy, p[1] + nz * (off - w / 2)];
      if (i && !dash) this.quad(pl, l0, r0, pr, k);
      else if (i) { const sa = L[i - 1][3], sb = p[3], per = dash[0] + dash[1]; for (let q = Math.floor(sa / per); q * per < sb; q++) { const d0 = Math.max(sa, q * per), d1 = Math.min(sb, q * per + dash[0]); if (d1 > d0) { const t0 = (d0 - sa) / (sb - sa), t1 = (d1 - sa) / (sb - sa); this.quad(mix(pl, l0, t0), mix(pl, l0, t1), mix(pr, r0, t1), mix(pr, r0, t0), k); } } }
      pl = l0; pr = r0; }
  }
  mesh(rough = .95) { const g = new THREE.BufferGeometry(), n = new Float32Array(this.P.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0 })); m.receiveShadow = true; return m; }
}
const box = (w, h, l) => new THREE.BoxGeometry(w, h, l).translate(0, h / 2, 0);
/** Instanced meshes in 2 km squares, so far-away squares are skipped. */
class Field {
  constructor(geo, mat) { this.geo = geo; this.mat = mat; this.cells = new Map(); this.n = 0; }
  add(x, y, z, sx, sy, sz, rot, c) { const k = Math.floor(x / 2000) + ',' + Math.floor(z / 2000); (this.cells.get(k) || this.cells.set(k, []).get(k)).push(x, y, z, sx, sy, sz, rot, c.r, c.g, c.b); this.n++; }
  build(G, out) { const M = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(); for (const [k, a] of this.cells) { const n = a.length / 10, m = new THREE.InstancedMesh(this.geo, this.mat, n); for (let i = 0; i < n; i++) { const o = i * 10; M.compose(new THREE.Vector3(a[o], a[o + 1], a[o + 2]), q.setFromAxisAngle(UP, a[o + 6]), new THREE.Vector3(a[o + 3], a[o + 4], a[o + 5])); m.setMatrixAt(i, M); m.setColorAt(i, c.setRGB(a[o + 7], a[o + 8], a[o + 9])); } m.computeBoundingSphere(); const [i, j] = k.split(',').map(Number); G.add(m); out.push({ m, x: i * 2000 + 1000, z: j * 2000 + 1000 }); } }
}

const ASPH = [col('#414446'), col('#45484a'), col('#484a4c'), col('#55585a'), col('#5c5e5e'), col('#2c2e31')], WHITE = col('#e9e9e2'), CARS = ['#e8e8e4', '#d9dadb', '#bfc3c7', '#8a8f94', '#2c2f33', '#1d1f22', '#a3262a', '#2c4a7c', '#6d6258', '#c7b89a'].map(col);

/** P: airport from geo.js. X: its data/x file. ground(x, z): height at a world position, or null over water. */
export async function buildScenery(P, X, { ground, mobile = false, lights = 0, parked = [] }) {
  const G = new THREE.Group(), idle = () => new Promise(r => setTimeout(r)), loc = p => [p[0] - P.x, p[1] - P.z], flat = (x, z) => P.hullDist(P.x + x, P.z + z) === 0;
  const hy = (x, z, d = P.y) => ground(P.x + x, P.z + z) ?? d;
  // --- ground that stays clear ---
  const mk = new Mask(9000);
  for (const r of P.rw) { const a = loc(r.a), b = loc(r.b), u = [(b[0] - a[0]) / r.len, (b[1] - a[1]) / r.len]; mk.line(a, b, 150); mk.line([a[0] - u[0] * 1500, a[1] - u[1] * 1500], [b[0] + u[0] * 1500, b[1] + u[1] * 1500], 110); }
  for (const e of P.edges) if (e.t < 2) mk.line(loc(P.nodes[e.a]), loc(P.nodes[e.b]), e.w / 2 + 30);
  for (const A of P.aprons) mk.poly(A.map(loc)); for (const t of [...P.terms, ...P.hangars]) { const Q = t.p.map(loc); mk.poly(Q); Q.forEach((q, i) => mk.line(q, Q[(i + 1) % Q.length], 14)); }
  for (const s of P.stands) mk.disc(s.x - P.x, s.z - P.z, 45); for (let i = 0; i < P.bl.length; i += 6) mk.disc(P.bl[i] / 10, P.bl[i + 1] / 10, Math.max(P.bl[i + 2], P.bl[i + 3]) / 20 + 6);
  // --- roads, railways ---
  /** Lays a line on the ground: [x, z, y, distance] every 20 m, or just its corners on the level airport platform. */
  const drape = (p, lift) => { const L = []; let s = 0, y = P.y; for (let i = 0; i < p.length; i++) { if (i) { const a = p[i - 1], b = p[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = flat(...a) && flat(...b) ? 1 : Math.max(1, Math.ceil(l / 20)); for (let j = 1; j <= n; j++) { const x = a[0] + (b[0] - a[0]) * j / n, z = a[1] + (b[1] - a[1]) * j / n; y = hy(x, z, y); L.push([x, z, y + lift, s + l * j / n]); } s += l; } else { y = hy(...p[0], y); L.push([p[0][0], p[0][1], y + lift, 0]); } } return L; };
  const air = new Mask(6000, 20), airside = p => !!air.d[air.n * Math.floor((p[1] + 6000) / 20) + Math.floor((p[0] + 6000) / 20)]; for (const e of P.edges) if (e.t < 2) air.line(loc(P.nodes[e.a]), loc(P.nodes[e.b]), 330); for (const r of P.rw) air.line(loc(r.a), loc(r.b), 330);
  const R = new Ribbon(), lanes = [], lamps = [], svc = [];
  for (const r of X.roads) { const c = r[0], w = r[1], one = r[2], p = pts(r.slice(3)), air = c === 4 && flat(...p[0]), L = drape(p, c === 4 ? .075 : .35), len = L.at(-1)[3];
    for (let i = 1; i < p.length; i++) mk.line(p[i - 1], p[i], w / 2 + (c === 4 ? 2 : 4));
    R.strip(L, w, 0, ASPH[c]); const n = Math.round(w / 3.6);
    if (c === 0 || c === 5 || air) for (const s of [-1, 1]) R.strip(L, .2, s * (w / 2 - .35), WHITE, .05);
    if (c < 3 && one && n > 1) for (let j = 1; j < n; j++) R.strip(L, .18, -w / 2 + j * w / n, WHITE, .05, [3, 9]); else if (c < 3 && !one) R.strip(L, .18, 0, WHITE, .05, [4.5, 7.5]);
    if (c < 3 && len > 200) lanes.push({ L, len, c, one, w, n: Math.max(1, n) }); if (c === 4 && len > 150 && airside(p[0]) && airside(p.at(-1))) svc.push({ L, len });
    if (c < 2 && lights > .4) for (let i = 0; i < L.length; i += 3) lamps.push(L[i][0], L[i][2] + 9, L[i][1]); }
  await idle();
  for (const r of X.rail) { const p = pts(r), L = drape(p, .4); for (let i = 1; i < p.length; i++) mk.line(p[i - 1], p[i], 6); R.strip(L, 5.5, 0, col('#77716a')); for (const s of [-.72, .72]) R.strip(L, .22, s, col('#2f3134'), .12); }
  // --- car parks: surface split into pieces under 45 m so it follows the ground, then rows of parked cars ---
  const cars = new Field(box(1.8, 1.35, 4.3), new THREE.MeshLambertMaterial()), PK = col('#585b5e'); let room = 0; const parks = X.park.map(pts); for (const Q of parks) room += Math.abs(Q.reduce((s, p, i) => { const q = Q[(i + 1) % Q.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2) / 23;
  const fill = Math.min(.62, (mobile ? 1500 : 9000) / Math.max(1, room));
  for (const Q of parks) { let f; try { f = THREE.ShapeUtils.triangulateShape(Q.map(p => new THREE.Vector2(p[0], p[1])), []); } catch { continue; } mk.poly(Q);
    const y = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], put = (a, b, c, d) => { if (d > 0 && Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1])) > 45) { const ab = y(a, b), bc = y(b, c), ca = y(c, a); put(a, ab, ca, d - 1); put(ab, b, bc, d - 1); put(ca, bc, c, d - 1); put(ab, bc, ca, d - 1); } else R.tri(...[a, b, c].map(q => [q[0], hy(...q) + .28, q[1]]), PK); };
    for (const [a, b, c] of f) put(Q[a], Q[b], Q[c], 4);
    let e = 0, el = 0; Q.forEach((q, i) => { const n = Q[(i + 1) % Q.length], l = Math.hypot(n[0] - q[0], n[1] - q[1]); if (l > el) { el = l; e = i; } }); const n = Q[(e + 1) % Q.length], ux = (n[0] - Q[e][0]) / el, uz = (n[1] - Q[e][1]) / el; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const q of Q) { const u = q[0] * ux + q[1] * uz, v = -q[0] * uz + q[1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    for (let v = v0 + 4; v < v1 - 3; v += 17) for (const dv of [0, 5.3]) for (let u = u0 + 3; u < u1 - 2; u += 2.6) { const x = u * ux - (v + dv) * uz, z = u * uz + (v + dv) * ux, h = rnd(x, z); if (h > fill || !inPoly(Q, x, z)) continue; const big = h < fill * .05 ? 1.5 : 1; cars.add(x, hy(x, z) + .3, z, big, big * (1 + h), big, Math.atan2(ux, uz) + Math.PI / 2, CARS[Math.floor(rnd(z, x) * CARS.length)]); } }
  // --- people mover guideway: on pillars where it is a viaduct, out of sight below ground where it is a tunnel ---
  const solid = [], tracks = (X.apm || []).map(a => { const L = []; let s = 0; for (let i = 0; i < a.length; i += 3) { if (i) s += Math.hypot(a[i] - a[i - 3], a[i + 1] - a[i - 2]); L.push([a[i], a[i + 1], P.y + [-7, 1, 7.5][a[i + 2] + 1], s]); } return { L, len: s }; });
  for (const { L } of tracks) { R.strip(L, 3.4, 0, col('#b9bdbd'), -.25); R.strip(L, .7, 0, col('#6d7376'), -.2); for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i], n = Math.ceil((b[3] - a[3]) / 28); for (let j = 0; j < n; j++) { const k = (j + .5) / n, y = a[2] + (b[2] - a[2]) * k - P.y; if (y > 3) solid.push(tint(box(1.6, y - .3, 1.6).translate(a[0] + (b[0] - a[0]) * k, P.y, a[1] + (b[1] - a[1]) * k), '#c9ccca')); } } }
  const road = R.mesh(); G.add(road); await idle();
  // --- fuel tanks, grandstands, pylons ---
  for (const [x, z, r, h] of X.tanks) { const y = hy(x, z); solid.push(tint(new THREE.CylinderGeometry(r, r, h, 20).translate(x, y + h / 2, z), '#e6e6e0'), tint(new THREE.ConeGeometry(r, r * .22, 20).translate(x, y + h + r * .11, z), '#cfd2d0')); mk.disc(x, z, r + 8); }
  for (const a of X.stands) { const Q = pts(a), y = hy(...Q[0]), sh = k => new THREE.Shape(Q.map(p => new THREE.Vector2(p[0], -p[1]))), ex = (h, y0, c) => tint(new THREE.ExtrudeGeometry(sh(), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y0, 0), c); solid.push(ex(15, y, '#c4c8cb'), ex(1.2, y + 19, '#f0efe9')); mk.poly(Q); }
  const wire = []; for (const a of X.pylons) { const Q = pts(a); Q.forEach((q, i) => { const y = hy(...q); solid.push(tint(new THREE.CylinderGeometry(.5, 3.4, 40, 4, 1, true).translate(q[0], y + 20, q[1]), '#a2a8ac'), tint(box(15, .5, .5).rotateY(i ? -Math.atan2(q[1] - Q[i - 1][1], q[0] - Q[i - 1][0]) + Math.PI / 2 : 0).translate(q[0], y + 33, q[1]), '#a2a8ac')); if (i) wire.push(Q[i - 1][0], hy(...Q[i - 1]) + 33, Q[i - 1][1], q[0], y + 33, q[1]); }); }
  if (solid.length) { const m = new THREE.Mesh(mergeGeometries(solid), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, side: THREE.DoubleSide })); m.castShadow = true; G.add(m); }
  if (wire.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); G.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#5d6266', transparent: true, opacity: .6 }))); }
  await idle();
  // --- oil palm estates in rows, and forest; close to the runways only, thinned to a fixed number of trees ---
  const near = mobile ? 2000 : 3200, byRw = (x, z) => P.rw.some(r => segNear(...r.a, ...r.b, P.x + x, P.z + z).d < near), ok = (x, z) => !mk.at(x, z) && byRw(x, z);
  const grove = (list, want, min, plant) => { const Qs = list.map(pts), rows = (Q, s, fn) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of Q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); } const a = rnd(x0, z0) * 1.2, ca = Math.cos(a), sa = Math.sin(a), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = Math.hypot(x1 - x0, z1 - z0) / 2; let odd = 0; for (let u = -r; u <= r; u += s * .87) for (let v = -r + (odd ^= 1) * s / 2; v <= r; v += s) { const x = cx + u * ca - v * sa, z = cz + u * sa + v * ca; if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && ok(x, z) && inPoly(Q, x, z)) fn(x, z); } };
    let n = 0; for (const Q of Qs) rows(Q, 48, () => n++); const s = Math.max(min, Math.sqrt(n * 48 * 48 / want)); for (const Q of Qs) rows(Q, s, (x, z) => { const y = ground(P.x + x, P.z + z); if (y !== null) plant(x, y, z, s); }); return s; };
  const crown = new THREE.ConeGeometry(1, .5, 6, 1, true).translate(0, .78, 0), stem = new THREE.CylinderGeometry(.05, .08, .8, 3, 1, true).translate(0, .4, 0), palmG = mergeGeometries([tint(crown, '#ffffff'), tint(stem, '#b79a78')]);
  const vm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), palms = new Field(palmG, vm), trees = new Field(tint(new THREE.IcosahedronGeometry(1, 0).scale(1, .8, 1).translate(0, .75, 0), '#ffffff'), vm), c = new THREE.Color();
  grove(X.palm, mobile ? 7000 : 52000, 11, (x, y, z, s) => { const h = rnd(x, z); palms.add(x + (h - .5) * 1.5, y - .3, z + (rnd(z, x) - .5) * 1.5, s * .52, 9 + h * 4, s * .52, h * 6, c.setHSL(.3 + h * .03, .5, .055 + rnd(z, x) * .035)); });
  await idle();
  grove(X.wood, mobile ? 2500 : 14000, 9, (x, y, z, s) => { const h = rnd(x, z), k = rnd(z, x); trees.add(x + (h - .5) * s * .6, y - 1, z + (k - .5) * s * .6, s * (.62 + k * .25), 13 + h * 11, s * (.62 + h * .25), h * 6, c.setHSL(.27 + k * .07, .45, .05 + h * .05)); });
  // tree belts beside public roads near the airport, in patches (the airside has only service roads, so it stays open)
  { const rd = new Mask(6000, 20), lim = mobile ? 2500 : 9000; for (const r of X.roads) if (r[0] < 4) for (let i = 5; i < r.length; i += 2) rd.line([r[i - 2], r[i - 1]], [r[i], r[i + 1]], 60);
    const patch = (x, z) => { const i = Math.floor(x / 140), k = Math.floor(z / 140), u = x / 140 - i, v = z / 140 - k; return (rnd(i, k) * (1 - u) + rnd(i + 1, k) * u) * (1 - v) + (rnd(i, k + 1) * (1 - u) + rnd(i + 1, k + 1) * u) * v; }, spots = [];
    for (let x = -6000; x < 6000; x += 13) for (let z = -6000; z < 6000; z += 13) if (rd.at(x, z) && !airside([x, z]) && !mk.at(x, z) && patch(x, z) > .45 && byRw(x, z)) spots.push(x, z);
    for (let i = 0, st = Math.max(1, spots.length / 2 / lim); i < spots.length / 2; i += st) { const x = spots[(i | 0) * 2] + (rnd(i, 1) - .5) * 9, z = spots[(i | 0) * 2 + 1] + (rnd(1, i) - .5) * 9, y = ground(P.x + x, P.z + z), h = rnd(x, z), k = rnd(z, x); if (y !== null) trees.add(x, y - 1, z, 6 + k * 4, 9 + h * 9, 6 + h * 4, h * 6, c.setHSL(.26 + k * .08, .45, .05 + h * .055)); } }
  const chunks = []; for (const f of [cars, palms, trees]) f.build(G, chunks);
  // --- traffic: vehicles drive on the left, a few lorries and buses among the cars ---
  const far = Math.max(1, lanes.reduce((s, l) => s + l.len / [150, 260, 420][l.c], 0) / (mobile ? 450 : 1500)), N = [], gap = (mobile ? [420, 700, 1100] : [150, 260, 420]).map(v => v * (mobile ? Math.max(1, far / 2.8) : far)); /* busy cities: spread the cars out so there are never more than about 1,500 (450 on phones) */ for (const l of lanes) for (let s = rnd(l.len, l.w) * gap[l.c]; s < l.len; s += gap[l.c] * (.5 + rnd(s, l.len))) { const dir = l.one || rnd(s, 3) > .5 ? 1 : -1, lane = l.one ? Math.floor(rnd(s, 7) * l.n) : 0, big = rnd(s, 11) < .12; N.push({ l, s, i: 1, dir, big, off: l.one ? w2(l, lane) : dir * l.w / 4, v: ([27, 20, 14][l.c] + rnd(s, 5) * 6) * (big ? .8 : 1) }); }
  function w2(l, lane) { return l.w / 2 - (lane + .5) * l.w / l.n; }
  const tm = new THREE.InstancedMesh(box(1.85, 1.4, 4.4), new THREE.MeshLambertMaterial(), N.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3(); tm.frustumCulled = false; N.forEach((n, i) => tm.setColorAt(i, n.big ? c.set(i % 3 ? '#e4e6e6' : '#c7482e') : CARS[i % CARS.length])); G.add(tm);
  let beams = null; if (lights > .4) { const mat = (c, s) => new THREE.PointsMaterial({ size: s, sizeAttenuation: false, map: glowTex(), color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N.length * 3), 3)); beams = new THREE.Points(g, mat('#fff3d2', 5)); beams.frustumCulled = false; G.add(beams); const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3)); G.add(new THREE.Points(lg, mat('#ffb46a', 4))); }
  // --- airside life: people mover, vehicles on the service roads, crews turning the parked aircraft round ---
  // A runner is a string of boxes following a line. It goes to and fro (or round a loop), waits a random time at each end, and may stop on the way.
  const run = [], still = [], rr = Math.random, pick = a => a[Math.floor(rr() * a.length)], Y0 = P.y + .1, line = q => { const L = []; let s = 0; q.forEach((p, i) => { if (i) s += Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]); L.push([p[0], p[1], Y0, s]); }); return { L, len: s }; };
  const GSE = { tug: [1.5, 1.4, 2.8, '#e3b21f'], cart: [1.5, 1.6, 2.9, '#9ea5aa'], van: [1.9, 1.9, 4.8, '#f0f0ec'], fuel: [2.5, 3, 9, '#d9dde0'], bus: [2.6, 3, 12, '#e9ebee'], car: [1.8, 1.4, 4.2, '#e9c62a'], cater: [2.5, 4.3, 7.5, '#eef0ee'], belt: [1.8, 1.5, 7, '#e9ebea'], push: [2.6, 1.5, 5.5, '#f2f2ee'], stairs: [2.2, 3.6, 6, '#dfe3e6'] }, train = n => [GSE.tug, ...Array.from({ length: n }, (_, i) => [1.5, 1.6, 2.9, pick(['#9ea5aa', '#c9cdd0', '#5d6a78', '#3f6f9c'])])];
  for (const t of tracks) run.push({ ...t, lo: 20, hi: t.len - 20, s: 20 + rr() * (t.len - 40), dir: rr() < .5 ? 1 : -1, v: 13, wait: rr() * 40, dwell: [18, 70], stop: 0, cars: [0, 1, 2].map(i => [2.7, 3.1, 11.2, i === 1 ? '#dfe3e6' : '#f3f4f2', (i - 1) * 11.6, .25]) });
  for (const l of svc.map(l => [rr(), l]).sort((a, b) => a[0] - b[0]).slice(0, mobile ? 20 : 70).map(a => a[1])) { const k = pick(['van', 'van', 'car', 'fuel', 'bus', 'tug', 'tug', 'push']); run.push({ ...l, lo: 6, hi: l.len - 6, s: 6 + rr() * (l.len - 12), dir: rr() < .5 ? 1 : -1, v: 6 + rr() * 5, wait: rr() * 20, dwell: [3, 45], stop: .02, cars: k === 'tug' ? train(1).map((c, i) => [...c, 0, 0]).slice(0, 1) : [[...GSE[k], 0, 0]] }); }
  for (const a of parked) { const x = a.x - P.x, z = a.z - P.z, f = [Math.sin(a.h), -Math.cos(a.h)], r = [Math.cos(a.h), Math.sin(a.h)], at = (u, v) => [x + f[0] * u + r[0] * v, z + f[1] * u + r[1] * v], L = a.L, put = (k, u, v, rot) => still.push([...GSE[k], ...at(u, v), -a.h + rot]), w = a.fw / 2;
    put('push', L * .5 + 5, 0, 0); put('belt', L * .23, w + 4.2, 1.57); if (rr() < .7) put('belt', -L * .2, w + 4.2, 1.57); if (rr() < .8) put('cater', -L * .36, w + 4.4, 1.57); if (rr() < .7) put('fuel', -L * .03, a.span * .27, .2); if (L > 55 && rr() < .8) put('cater', L * .3, w + 4.4, 1.57);
    const loop = (q, cars, v, dwell) => run.push({ ...line([...q, q[0]].map(p => at(...p))), loop: 1, s: rr() < .5 ? 0 : rr() * 60, dir: 1, v, wait: rr() * 90, dwell, stop: 0, cars });
    loop([[L * .23, w + 10], [L * .5 + 22, w + 10], [L * .5 + 30, w + 16], [L * .5 + 22, w + 22], [-L * .25, w + 22], [-L * .33, w + 16], [-L * .25, w + 10]], train(2 + Math.floor(rr() * 3)).map((c, i) => [...c, -i * 3.5, 0]), 4 + rr() * 2, [25, 110]); // baggage train: aircraft hold, round by the terminal, back again
    if (rr() < .75) loop([[-L * .55, -w - 6], [-L * .62, -a.span * .5 - 14], [L * .1, -a.span * .5 - 22], [L * .5 + 16, -a.span * .5 - 14], [L * .5 + 24, 0], [L * .5 + 40, w + 30], [-L * .7, w + 34], [-L * .72, 0]], [[...GSE[pick(['van', 'van', 'car', 'stairs'])], 0, 0]], 5 + rr() * 3, [40, 160]); } // a van that calls at the tail, then goes right round the aircraft
  const nG = still.length + run.reduce((s, r) => s + r.cars.length, 0), gm = new THREE.InstancedMesh(box(1, 1, 1), new THREE.MeshLambertMaterial(), nG); gm.frustumCulled = false; gm.castShadow = true; G.add(gm);
  { let i = 0; for (const e of still) { M.compose(v3.set(e[4], Y0, e[5]), q.setFromAxisAngle(UP, e[6]), sc.set(e[0], e[1], e[2])); gm.setMatrixAt(i, M); gm.setColorAt(i++, c.set(e[3])); } for (const r of run) for (const k of r.cars) gm.setColorAt(i++, c.set(k[3])); }
  const moveAir = dt => { let i = still.length; for (const r of run) { const lo = r.loop ? 0 : r.lo, hi = r.loop ? r.len : r.hi;
      if (r.wait > 0) r.wait -= dt; else { r.s += r.dir * (r.loop ? r.v : Math.max(1.2, Math.min(r.v, .5 + .3 * Math.min(r.s - lo, hi - r.s)))) * dt; const d = () => r.dwell[0] + rr() * (r.dwell[1] - r.dwell[0]);
        if (r.loop) { if (r.s >= r.len) { r.s -= r.len; r.wait = d(); } } else if (r.s >= hi) { r.s = hi; r.dir = -1; r.wait = d(); } else if (r.s <= lo) { r.s = lo; r.dir = 1; r.wait = d(); } else if (rr() < r.stop * dt) r.wait = 3 + rr() * 12; }
      for (const k of r.cars) { let s = r.s + k[4]; if (r.loop) s = ((s % r.len) + r.len) % r.len; const L = r.L; let j = 1; while (j < L.length - 1 && L[j][3] < s) j++; const a = L[j - 1], b = L[j], t = (s - a[3]) / (b[3] - a[3] || 1), dx = b[0] - a[0], dz = b[1] - a[1];
        M.compose(v3.set(a[0] + dx * t, a[2] + (b[2] - a[2]) * t + k[5], a[1] + dz * t), q.setFromAxisAngle(UP, Math.atan2(dx, dz) + (r.dir < 0 ? Math.PI : 0)), sc.set(k[0], k[1], k[2])); gm.setMatrixAt(i++, M); } }
    gm.instanceMatrix.needsUpdate = true; };
  moveAir(0); if (gm.instanceColor) gm.instanceColor.needsUpdate = true;
  let last = null;
  G.userData = { count: { roads: X.roads.length, parked: cars.n, palms: palms.n, trees: trees.n, moving: N.length, airside: run.length, trains: tracks.length },
    /** cam: camera in world coordinates. t: simulation time in seconds. */
    update(cam, t) { const cx = cam.x - P.x, cz = cam.z - P.z, dt = last === null ? 0 : clamp(t - last, 0, 3); last = t; for (const k of chunks) k.m.visible = Math.hypot(k.x - cx, k.z - cz) < 12000 + cam.y * 2;
      tm.visible = Math.hypot(cx, cz) < 22000; gm.visible = Math.hypot(cx, cz) < 9000; if (gm.visible) moveAir(dt); if (!tm.visible || !N.length) return;
      N.forEach((n, i) => { const L = n.l.L; n.s += n.v * n.dir * dt; if (n.s > n.l.len) { n.s -= n.l.len; n.i = 1; } else if (n.s < 0) { n.s += n.l.len; n.i = L.length - 1; } while (n.i < L.length - 1 && L[n.i][3] < n.s) n.i++; while (n.i > 1 && L[n.i - 1][3] > n.s) n.i--;
        const a = L[n.i - 1], b = L[n.i], k = (n.s - a[3]) / (b[3] - a[3] || 1), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; v3.set(a[0] + dx * k + dz / l * n.off, a[2] + (b[2] - a[2]) * k, a[1] + dz * k - dx / l * n.off);
        M.compose(v3, q.setFromAxisAngle(UP, Math.atan2(dx, dz)), n.big ? sc.set(1.4, 2.4, 2.6) : sc.set(1, 1, 1)); tm.setMatrixAt(i, M); if (beams) beams.geometry.attributes.position.setXYZ(i, v3.x, v3.y + 1, v3.z); });
      tm.instanceMatrix.needsUpdate = true; if (beams) beams.geometry.attributes.position.needsUpdate = true; } };
  return G;
}
