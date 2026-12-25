// Procedural airliner builder. Model space: nose toward -Z, up +Y, right +X,
// origin on the ground directly under the main landing gear.
import * as THREE from 'three';
import { mergeGeometries } from './geomutil.js';
import { wheelbase } from './fleet.js';

const { PI, sin, cos, tan, min, max, abs, pow, sqrt } = Math;
const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => min(b, max(a, x));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// ---------- fuselage shape ----------
/* A380: crown and keel lines measured off the side drawing. The nose tip sits low (2.6 m above the keel), the forehead climbs to the upper-deck crown by 12 m, the keel is flat from 6.5 m; at the back the crown barely drops while the belly sweeps up to the tail cone */
function fuse380(s, x) { const W = s.fw / 2, F = s.fh, tl = s.fw * 3.3, a = s.L - tl; let top = F, bot = 0, w = W;
  if (x < 12.2) top = 2.6 + (F - 2.6) * pow(1 - pow(1 - pow(max(0, x) / 12.2, .8), 2), .82); /* the .8 rounds the radome into a bulb instead of a point */
  if (x < 6.5) bot = 2.6 * (1 - pow(1 - pow(1 - max(0, x) / 6.5, 2), .42));
  if (x < 11) w = W * pow(1 - pow(1 - max(0, x) / 11, 2), .39);
  if (x > a) { const t = clamp((x - a) / tl, 0, 1); top = F - 1.43 * pow(t, 2.2); bot = 6.3 * pow(t, 1.45); w = W * (1 - pow(t, 1.6) * .965); }
  return [w, (top - bot) / 2, (top + bot) / 2 - F / 2]; }
/* A380 body is an egg, not an ellipse: fuller below the main deck, narrower over the upper deck. Rings are 41 points round, starting at the keel */
function egg380(g, e = .1) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 + e * cos(i % 41 / 40 * 2 * PI))); g.computeVertexNormals(); return g; }
/* Bodies read off three-view drawings: x metres from the nose -> [top, bottom, half width], heights above the keel line. */
const BODY = {
  /* Beluga: an airliner's nose and cockpit kept low, the cargo bubble climbing over them, and the bubble closing down on to the old tail cone */
  beluga(s, x) { const F = s.fh, W = s.fw / 2, L = s.L, R = s.rise, a = .634 * L, b = .57 * L, c = .673 * L, end = 7 + (F - 10.05) * .3; let top = F, bot = 0, w = W;
    if (x < 2.8) top = 1.1 + 1.9 * pow(1 - pow(1 - x / 2.8, 2), .55); else if (x < 2.8 + R) top = 3 + (F - 3) * pow(1 - pow(1 - (x - 2.8) / R, 2.2), .9);
    if (x < 4) bot = 1.1 * (1 - sqrt(1 - pow(1 - x / 4, 2)));
    if (x < 2.8 + R) w = W * pow(1 - pow(1 - x / (2.8 + R), 2), .6);
    if (x > a) top = F - (F - end) * (1 - pow(1 - (x - a) / (L - a), 1.6)); if (x > b) bot = (end - 2) * (1 - pow(1 - (x - b) / (L - b), 1.4)); if (x > c) w = W * (1 - .96 * pow((x - c) / (L - c), 1.1));
    return [top, bot, w]; },
  /* Antonov freighters: blunt lifting nose with the cockpit on top, flat crown, and a keel that sweeps up to the tail */
  antonov(s, x) { const F = s.fh, W = s.fw / 2, L = s.L, b = .65 * L, c = .72 * L; let top = F, bot = 0, w = W;
    if (x < 8) top = 2.9 + (F - 2.9) * pow(1 - pow(1 - x / 8, 2), .6); if (x < 4.6) bot = 2.9 * (1 - sqrt(1 - pow(1 - x / 4.6, 2))); if (x < 7) w = W * pow(1 - pow(1 - x / 7, 2), .5);
    if (x > b) { const t = (x - b) / (L - b); top = F - .7 * t * t; bot = (F - 2.3) * pow(t, 1.3); } if (x > c) w = W * (1 - .78 * pow((x - c) / (L - c), 1.3));
    return [top, bot, w]; },
  /* Concorde: a 12 m needle of a nose that points slightly down, a slim tube, and a long tail cone ending level with the crown */
  concorde(s, x) { const F = s.fh, W = s.fw / 2, L = s.L, a = 43; let top = F, bot = 0, w = W;
    if (x < 12) { const t = x / 12; top = .75 + (F - .75) * pow(t, .8); w = W * pow(t, .85); } if (x < 6) bot = .75 * pow(1 - x / 6, 2);
    if (x > a) { const t = (x - a) / (L - a); top = F - .6 * pow(t, 1.5); bot = (F - .75) * pow(t, 1.2); w = W * (1 - .97 * pow(t, 1.3)); }
    return [top, bot, w]; },
};
function fuseAt(s, x) { // x: metres from the nose -> half width, half height, centre offset
  if (s.body) { const [top, bot, w] = BODY[s.body](s, clamp(x, 0, s.L)); return [w, (top - bot) / 2, (top + bot) / 2 - s.fh / 2]; }
  if (s.nose === 'a380') return fuse380(s, x);
  const W = s.fw / 2, H = s.fh / 2, nl = s.fw * (s.nose === 'a380' ? 1.35 : s.nose === 'airbus' ? 1.45 : 1.6), tl = s.fw * (s.L > 50 ? 3.3 : 3.1);
  if (x < nl) {
    const t = clamp(x / nl, 0, 1), sharp = s.nose === 'dream' || s.nose === 'mask' ? .56 : s.nose === 'a380' ? .5 : .53, k = pow(1 - pow(1 - t, 2), sharp);
    return [W * k, H * pow(1 - pow(1 - t, 2.05), sharp * 1.06), -H * (s.hump ? -.09 : s.nose === 'a380' ? .3 : .24) * pow(1 - t, 1.9)];
  }
  if (x > s.L - tl) { const t = clamp((x - (s.L - tl)) / tl, 0, 1), k = 1 - pow(t, 1.75) * .955; return [W * (1 - pow(t, 1.6) * .965), H * k, H * .74 * pow(t, 1.65)]; }
  return [W, H, 0];
}
/* a jumbo's nose is not drooped: its tip sits level with the main deck windows, and the top line climbs straight from the tip through the windscreen to the upper deck. An Intercontinental carries that deck back to the wing, a freighter drops it just behind the cockpit */
/* top line of a jumbo's nose, read off side-on photographs: [metres from the nose, height above the body centre line]. It kinks up at the foot of the windscreen (4.7 m), and the cockpit roof domes up behind the top of the glass */
const CROWN = [[0, .29], [1.05, 1.44], [2, 2.15], [3.25, 2.9], [4.67, 3.48], [5.78, 4.12], [6.2, 4.52], [6.75, 4.88], [7.4, 5.02], [8.2, 5.05]];
const humpAt = (s, x) => { if (!s.hump) return 0; let i = 1; while (i < CROWN.length - 1 && CROWN[i][0] < x) i++; const A = CROWN[i - 1], B = CROWN[i], [, h, o] = fuseAt(s, x), top = lerp(A[1], B[1], clamp((x - A[0]) / (B[0] - A[0]), 0, 1)) * s.hump / 1.75; return clamp(top - o - h, 0, s.hump) * (1 - smooth((x - s.L * (s.cargo ? .175 : .335)) / (s.L * (s.cargo ? .115 : .125)))); };
/* upper right quarter of the section at x: f (0 at the widest point, 1 on the crown) -> [half width, height above the body centre line]. Under a hump the main body is wrapped together with a narrower upper lobe, the sides leaning in between the two, and the skin above the main deck is shared out evenly so the paint is not pulled */
function upperAt(s, x) {
  const [w, h, o] = fuseAt(s, x), hu = humpAt(s, x); if (hu < 1e-3) return f => [w * cos(f * PI / 2), o + h * sin(f * PI / 2)];
  const r = min(w, h) * (1 - .37 * pow(hu / s.hump, .8)), us = (h - r) / (h - r + hu), N = 48, n0 = 12, T = [];
  for (let i = 0, a = 0; i <= N; i++) { const q = i / N * PI / 2, up = sin(q), g = smooth((up - us) / .5 + .5), X = lerp(w, r, g) * cos(q), Y = lerp(h * up, h + hu - r + r * up, g); if (i) a += Math.hypot(X - T[i - 1][0], Y - T[i - 1][1]); T.push([X, Y, a]); }
  const mix = (i, k) => [lerp(T[i][0], T[i + 1][0], k), o + lerp(T[i][1], T[i + 1][1], k)];
  return f => { if (f * N < n0) { const i = Math.floor(f * N); return mix(i, f * N - i); } const a = lerp(T[n0][2], T[N][2], (f * N - n0) / (N - n0)); let i = n0; while (i < N - 1 && T[i + 1][2] < a) i++; return mix(i, clamp((a - T[i][2]) / (T[i + 1][2] - T[i][2] || 1), 0, 1)); };
}
/* how far round from the side (-1 keel, 0 widest point, 1 crown) a given height above the keel sits at x: lets paint follow a level line along a body that changes size */
const level = (s, x, h) => { const [, hh, o] = fuseAt(s, x); return Math.asin(clamp((h - s.fh / 2 - o) / hh, -1, 1)) / (PI / 2); };
const rowAt = (s, x, y) => { const U = upperAt(s, x); let a = 0, b = 1; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (U(m)[1] < y) a = m; else b = m; } return a; }; /* how far up the quarter (0..1) the skin reaches height y */
function buildFuselage(s, yc, z0) {
  const NR = 40, xs = []; const nn = s.hump ? 44 : 22; for (let i = 0; i <= nn; i++) xs.push(s.fw * 1.6 * pow(i / nn, 1.8)); const mid = s.body ? 30 : 14, a = s.fw * 1.6, tl = s.fw * 3.3, b = s.L - tl; for (let i = 1; i <= mid; i++) xs.push(lerp(a, b, i / mid)); for (let i = 1; i <= 20; i++) xs.push(b + tl * i / 20);
  const P = [], U = [], I = [];
  xs.forEach((x, i) => { const [w, h, o] = fuseAt(s, x), up = upperAt(s, x); for (let j = 0; j <= NR; j++) { const th = j / NR * 2 * PI; if (cos(th) < -1e-9) { const [X, Y] = up(1 - abs(th - PI) / (PI / 2)); P.push(th < PI ? X : -X, yc + Y, z0 + x); } else P.push(w * sin(th), yc + o - h * cos(th), z0 + x); U.push(x / s.L, 1 - j / NR); } });
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < NR; j++) { const q = i * (NR + 1) + j; I.push(q, q + NR + 1, q + 1, q + 1, q + NR + 1, q + NR + 2); }
  return geo(P, I, U);
}
function geo(P, I, U) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U || new Array(P.length / 3 * 2).fill(0), 2)); g.setIndex(I); g.computeVertexNormals(); return g; }

// makes a closed shell face outwards whichever way its triangles were listed
function outward(g) { const p = g.attributes.position, ix = g.index.array, c = [0, 0, 0]; for (let i = 0; i < p.count; i++) { c[0] += p.getX(i) / p.count; c[1] += p.getY(i) / p.count; c[2] += p.getZ(i) / p.count; } let v = 0; for (let i = 0; i < ix.length; i += 3) { const [A, B, C] = [0, 1, 2].map(k => { const n = ix[i + k]; return [p.getX(n) - c[0], p.getY(n) - c[1], p.getZ(n) - c[2]]; }); v += A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0]); } if (v < 0) { for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } g.computeVertexNormals(); } return g; }

// ---------- lifting surfaces ----------
const mkFoil = N => { const up = [], lo = []; for (let i = 0; i <= N; i++) { const x = .5 - .5 * cos(PI * i / N), y = 5 * (.2969 * sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4); up.push([x, y * 1.05]); lo.push([x, -y * .8]); } return [...up.reverse(), ...lo.slice(1)]; }, FOIL = mkFoil(9), FOIL2 = mkFoil(18); /* FOIL2: finer, for very large wings where the coarse leading edge shows */
// sections: {x,y,z (leading edge), c chord, t thickness ratio, a cant angle of the local "up" (0 = flat wing)}
function loft(sec, uvf, F = FOIL) {
  const n = F.length, P = [], U = [], I = [];
  for (const q of sec) for (const [fx, fy] of F) { const h = fy * q.t * q.c; const X = q.x - sin(q.a || 0) * h, Y = q.y + cos(q.a || 0) * h, Z = q.z + fx * q.c; P.push(X, Y, Z); const u = uvf ? uvf(X, Y, Z) : [fx, 0]; U.push(...u); }
  for (let i = 0; i < sec.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; I.push(a, b, a + n, b, b + n, a + n); }
  const e = (sec.length - 1) * n; for (let j = 1; j < n - 1; j++) I.push(e, e + j, e + j + 1);
  return outward(geo(P, I, U));
}
const mirrorX = g => { const m = g.clone(), p = m.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i)); const ix = m.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } m.computeVertexNormals(); return m; };

/* A380 wing from the plan and front drawings: straight 37.7 degree leading edge with a curved root fillet, trailing-edge kink at 12.6 m, and a gull bend (steep inboard, flattening toward the tip). Rows: span station, leading edge and trailing edge in metres aft of the centre-line leading edge, thickness ratio */
function wing380(s, yw, zLE) {
  const h = s.span / 2, y1 = h - .17, T = [[0, 0, 21.3, .128], ...[3.4, 3.8, 4.2, 4.6, 5, 5.5, 6, 6.5].map(y => [y, .7725 * y - 1.83 * pow((6.5 - y) / 3.1, 1.6), 21.3 + .19 * y, .128]), [12.6, 9.73, 23.7, .115], [26.4, 20.4, 28.9, .1], [y1, 30.47, 34.4, .095]], Y = y => yw + .1314 * abs(y) - .00146 * y * y;
  const at = y => { let i = 0; while (i < T.length - 2 && T[i + 1][0] < y) i++; const A = T[i], B = T[i + 1], t = (y - A[0]) / (B[0] - A[0]), l = lerp(A[1], B[1], t); return { x: y, y: Y(y), z: zLE + l, c: lerp(A[2], B[2], t) - l, t: lerp(A[3], B[3], t) }; };
  const sec = [...T.slice(0, 9).map(r => r[0]), 8.2, 10.4, 12.6, 16, 19.5, 23, 26.4, 29.8, 33.2, 36.5, y1].map(at), q = sec.at(-1), lets = [1, -1].map(d => [{ ...q, z: q.z + q.c * .2, c: q.c * .8, a: d * PI / 2 }, { x: q.x + .15, y: q.y + d * 1.2, z: q.z + q.c * .72, c: q.c * .3, t: .05, a: d * PI / 2 }]);
  return { sec, lets, at, h, kinkY: 12.6, root: 21.3, le: y => at(abs(y)).z, y1, Y }; }
/* A380 belly fairing: a long flat-bottomed canoe from ahead of the wing to behind it, a little below the keel and wider than the hull where the wing joins */
function belly380(s, yc, z0) { const N = 44, M = 32, P = [], I = [], yk = yc - s.fh / 2;
  for (let i = 0; i <= N; i++) { const t = .5 - .5 * cos(PI * i / N), f = sqrt(max(0, 1 - pow(abs(2 * t - 1), 2.6))), a = (s.fw / 2 + .78) * pow(f, .55), b = 1.9 * pow(f, .5), yy = yk + lerp(.6, 1.6, smooth(t * 5)), e = lerp(1, .77, smooth(t * 3.5)), pw = v => Math.sign(v) * pow(abs(v), e); /* round where it grows out of the hull, boxier under the wing */ for (let j = 0; j <= M; j++) { const th = j / M * 2 * PI; P.push(a * pw(sin(th)), yy - b * pw(cos(th)), z0 + lerp(15.8, 47.8, t)); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const q = i * (M + 1) + j; I.push(q, q + M + 1, q + 1, q + 1, q + M + 1, q + M + 2); }
  return outward(geo(P, I)); }
/* wing straight from the rows in the fleet table */
function wingTab(s, yw, zLE) { const T = s.wing, at = y => { y = abs(y); let i = 0; while (i < T.length - 2 && T[i + 1][0] < y) i++; const A = T[i], B = T[i + 1], t = clamp((y - A[0]) / (B[0] - A[0]), 0, 1), r = A.map((a, k) => lerp(a, B[k], t)); return { x: y, y: yw + r[4], z: zLE + r[1], c: r[2], t: r[3] }; }, sec = T.map(r => at(r[0]));
  return { sec, lets: winglets(s, sec.at(-1)), at, h: s.span / 2, kinkY: s.kink, root: T[0][2], le: y => at(y).z, y1: T.at(-1)[0], Y: y => at(y).y }; }
function winglets(s, tipSec) { const lets = [], winglet = { blended: 2.5, split: 2.4, sharklet: 2.4, a330: 1.6, a350: 1.9 }[s.tip];
  const curve = (sgn, H, cant, R, c1, sw, n = 6) => { const r = [{ ...tipSec, a: 0 }]; let x = tipSec.x, y = tipSec.y, z = tipSec.z; const total = H / sin(cant); for (let i = 1; i <= n; i++) { const t = i / n, a = cant * min(1, t * total / R), ds = total / n; x += cos(a) * ds; y += sgn * sin(a) * ds; z += ds * tan(sw); r.push({ x, y, z, c: lerp(tipSec.c, c1, pow(t, .8)), t: .09, a: sgn * a }); } return r; };
  if (s.tip === 'blended') lets.push(curve(1, winglet, 80 * PI / 180, .9, tipSec.c * .36, .55));
  if (s.tip === 'sharklet') lets.push(curve(1, winglet, 78 * PI / 180, 1.0, tipSec.c * .4, .5));
  if (s.tip === 'split') { lets.push(curve(1, winglet, 74 * PI / 180, .6, tipSec.c * .3, .62)); lets.push(curve(-1, 1.15, 52 * PI / 180, .1, tipSec.c * .22, .7, 3)); }
  if (s.tip === 'a330') lets.push(curve(1, winglet, 62 * PI / 180, .3, tipSec.c * .42, .8, 4));
  if (s.tip === 'a350') lets.push(curve(1, winglet, 78 * PI / 180, 2.4, tipSec.c * .2, .75, 8));
  if (s.tip === 'fence') { const q = tipSec; for (const d of [1, -1]) lets.push([{ ...q, z: q.z + q.c * .2, c: q.c * .8, a: d * PI / 2 }, { x: q.x + .15, y: q.y + d * 1.2, z: q.z + q.c * .72, c: q.c * .3, t: .05, a: d * PI / 2 }]); }
  return lets; }
function wingSections(s, yw, zLE) {
  if (s.nose === 'a380') return wing380(s, yw, zLE); if (s.wing) return wingTab(s, yw, zLE);
  const big = s.L > 50, h = s.span / 2, sweep = (s.nose === 'a380' ? 33.5 : s.hump ? 37 : big ? (s.nose === 'airbus' ? 30 : 32.5) : 25.5) * PI / 180, dih = (big ? 6.5 : 5.5) * PI / 180;
  const y1 = h - { blended: .9, split: .8, sharklet: .85, a330: .9, a350: 1.3, fence: .15, raked: 0, fold: 0 }[s.tip];
  const root = s.S * 2 / s.span * (big ? 1.52 : 1.6), kinkY = h * (big ? .36 : .34), tipc = root * (big ? .165 : .2), le = y => zLE + abs(y) * tan(sweep), Y = y => yw + abs(y) * tan(dih) + (big ? pow(y / h, 2) * h * .035 : 0);
  const teK = le(0) + root * 1.0, kc = max(root * .5, teK + kinkY * .06 - le(kinkY));
  const S = [[0, root * 1.03, .135], [s.fw * .47, root * .93, .13], [kinkY, kc, .112]];
  for (const t of [.45, .72, 1]) { const y = lerp(kinkY, y1, t); S.push([y, lerp(kc, tipc, t), .1]); }
  const at = y => { let i = 0; while (i < S.length - 2 && S[i + 1][0] < y) i++; const t = (y - S[i][0]) / (S[i + 1][0] - S[i][0]); return { x: y, y: Y(y), z: le(y), c: lerp(S[i][1], S[i + 1][1], t), t: lerp(S[i][2], S[i + 1][2], t) }; };
  const sec = S.map(([y, c, t]) => ({ x: y, y: Y(y), z: le(y), c, t }));
  if (s.tip === 'raked' || s.tip === 'fold') { const l = sec.pop(); const bz = l.z - tan(sweep) * h * .1; sec.push({ x: h * .9, y: Y(h * .9), z: bz, c: tipc * 1.35, t: .1 }, { x: h * .965, y: Y(h * .965), z: bz + h * .065 * tan(48 * PI / 180), c: tipc * .8, t: .09 }, { x: h, y: Y(h), z: bz + h * .1 * tan(54 * PI / 180), c: tipc * .22, t: .08 }); }
  const lets = winglets(s, sec.at(-1));
  return { sec, lets, at, h, kinkY, root, le, y1, Y };
}

// ---------- livery painting ----------
const CW = 4096, CH = 1024;
function fuseTexture(s, key, low) {
  const cv = document.createElement('canvas'), K = low ? .5 : 1; cv.width = CW * K; cv.height = CH * K; const g = cv.getContext('2d'); g.scale(K, K);
  const px = CW / s.L, circ = PI * (s.fw + s.fh) / 2, py = CH / circ;
  const L = LIV[key];
  // side(fn): draws once for each side with x = metres from nose, y = arc metres above mid-line. text() reads correctly on both.
  const side = fn => { for (const left of [true, false]) { g.save(); g.translate(0, left ? CH * .75 : CH * .25); g.scale(px, left ? -py : py); g.beginPath(); g.rect(-2, -circ / 4 - .02, s.L + 4, circ / 2 + .04); g.clip(); // canvas top to bottom: belly, right, crown, left, belly
      g.transform(1, 0, 0, 1, 0, 0); fn({ g, left, text(str, x, y, h, font, color, w) { g.save(); g.translate(x, y); g.scale(1, -1); if (!left) { g.scale(1, -1); g.scale(-1, 1); g.scale(1, 1); g.scale(1, -1); } g.scale(h / 100, h / 100); g.font = font.replace('$', '100'); g.fillStyle = color; g.textBaseline = 'alphabetic'; const m = g.measureText(str).width; const k = w ? w / (m * h / 100) : 1; g.scale(k, 1); g.fillText(str, left ? 0 : -m, 0); g.restore(); return m * h / 100 * k; } }); g.restore(); } };
  const env = { g, s, side, px, py, circ, all(c) { g.fillStyle = c; g.fillRect(0, 0, CW, CH); }, belly(c, y) { side(({ g }) => { g.fillStyle = c; g.fillRect(0, -circ / 4 - 1, s.L, circ / 4 + 1 + y); }); }, poly(g, pts, c) { g.fillStyle = c; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); } };
  L.fuse(env);
  // panel lines, doors, windows
  g.strokeStyle = 'rgba(40,50,60,.10)'; g.lineWidth = 1; for (let x = s.fw * 1.4; x < s.L - s.fw; x += s.L > 50 ? 5.2 : 3.4) { g.beginPath(); g.moveTo(x * px, 0); g.lineTo(x * px, CH); g.stroke(); }
  const A38 = s.nose === 'a380', updoors = A38 && [.291, .562, .687], decks = A38 ? [-.33, 2.36] : s.hump ? [.47] : [s.fh * .1], x0 = s.win ? s.win[0] : A38 ? 7.9 : s.fw * 1.5, x1 = s.win ? s.win[1] : A38 ? 53.1 : s.L - s.fw * 2.35;
  const doors = s.doors || (s.body ? [.1] : 0) || s.cargo ? s.doors || (s.body ? [.1] : [.128]) : A38 ? [.088, .228, .455, .625, .749] : s.hump ? [.128, .32, .47, .64, .83] : s.L > 50 ? [.095, .27, .56, .79] : s.L > 43 ? [.115, .33, .62, .84] : [.125, .855];
  side(({ g, left }) => {
    if (s.hump) { /* a jumbo's rows are set by height, so they stay straight along the nose and up the leaning side of the upper deck */
      const row = (x, y) => rowAt(s, x, y) * circ / 4, win = (x, y) => { const a = row(x, y - .2), b = row(x, y + .2); g.beginPath(); g.roundRect(x - .13, a, .26, b - a, .09); g.fill(); }; g.fillStyle = '#1b2430';
      if (!s.cargo) for (let x = 1.9; x < x1; x += .533) if (!doors.some(d => abs(d * s.L - x) < .85)) win(x, .47);
      for (let x = s.cargo ? 11.4 : 10.6; x < (s.cargo ? 12.6 : 28.4); x += .533) if (s.cargo || (abs(x - 16.35) > .9 && (x < 25.6 || x > 27.3))) win(x, 3.45);
      if (!s.cargo) { g.strokeStyle = L.dark ? 'rgba(220,225,230,.7)' : 'rgba(60,70,85,.75)'; g.lineWidth = .045; const a = row(16.35, 2.75), b = row(16.35, 4.5); g.beginPath(); g.roundRect(15.85, a, 1.0, b - a, .18); g.stroke(); }
    } else if (!s.cargo) decks.forEach((dy, k) => {
      const xa = k ? (A38 ? 13.2 : x0 + 1.5) : x0, xb = k ? (A38 ? 54.3 : x1 - 3) : x1, dr = k && updoors || doors; g.fillStyle = '#1b2430';
      for (let x = xa; x < xb; x += .533) { if (dr.some(d => abs(d * s.L - x) < .85)) continue; g.beginPath(); g.roundRect(x - .12, dy - .18, .24, .36, .1); g.fill(); }
    });
    g.strokeStyle = L.dark ? 'rgba(220,225,230,.7)' : 'rgba(60,70,85,.75)'; g.lineWidth = .045;
    doors.forEach(d => { const x = d * s.L; g.beginPath(); g.roundRect(x - .5, decks[0] - 1.05, 1.0, 1.9, .18); g.stroke(); g.fillStyle = '#1b2430'; g.fillRect(x - .09, decks[0] + .1, .18, .3); });
    if (updoors) updoors.forEach(d => { g.beginPath(); g.roundRect(d * s.L - .45, decks[1] - .95, .9, 1.75, .18); g.stroke(); });
    if (s.cargo && s.hump) { g.lineWidth = .07; if (left) { g.beginPath(); g.roundRect(s.L * .63, -.9, 3.4, 3.1, .15); g.stroke(); } g.beginPath(); g.moveTo(5.6, -s.fh * .6); g.lineTo(5.6, 2.3); g.stroke(); g.lineWidth = .045; } /* side cargo door on the left, and the seam of the nose door */
    if (s.L < 50) for (const ex of [.44, .465]) { g.beginPath(); g.roundRect(ex * s.L - .27, decks[0] - .5, .54, .95, .1); g.stroke(); }
    g.strokeStyle = 'rgba(60,70,85,.35)'; for (const c of [.24, .7]) { g.strokeRect(c * s.L, -s.fh * .42, s.L > 50 ? 2.7 : 1.4, s.L > 50 ? 1.7 : 1.1); }
  });
  cockpit(env, low); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = low ? 2 : 8; t.wrapT = THREE.RepeatWrapping; return t;
}
function cockpit({ g, s }) {
  // window corners as (x metres from nose, angle from top in degrees) so they sit on the real curved nose
  const f = s.fw / 3.76, k = s.nose, u = (x, a) => [x / s.L * CW, (.5 - a / 360) * CH], ur = (x, a) => [x / s.L * CW, (.5 + a / 360) * CH];
  const sets = {
    boeing: [[[1.28, 3], [2.02, 3], [2.2, 30], [1.5, 45]], [[1.54, 47], [2.25, 32], [2.72, 47], [1.98, 64]], [[2.02, 65], [2.77, 48.5], [3.08, 55], [2.5, 71]]],
    airbus: [[[1.2, 3], [1.92, 3], [2.08, 31], [1.42, 46]], [[1.46, 48], [2.13, 33], [2.6, 46], [1.9, 63]], [[1.94, 64.5], [2.66, 47.5], [3.02, 52], [2.9, 66], [2.4, 71]]],
    dream: [[[1.2, 2], [2.05, 2], [2.35, 36], [1.5, 50]], [[1.55, 52], [2.42, 38], [3.15, 56], [2.35, 69]]],
    mask: [[[1.15, 2], [1.98, 2], [2.12, 28], [1.35, 40]], [[1.38, 42], [2.17, 30], [2.6, 45], [1.78, 57]], [[1.82, 58.5], [2.66, 46.5], [3.1, 56], [2.45, 70]]],
    a380: [[[1.35, 3], [1.95, 3], [2.05, 26], [1.45, 38]], [[1.48, 40], [2.1, 28], [2.42, 40], [1.75, 55]], [[1.79, 56.5], [2.47, 41.5], [2.78, 48], [2.3, 62]]],
    antonov: [[[5.6, 3], [6.5, 3], [6.9, 22], [5.9, 27]], [[5.95, 29], [6.95, 24], [7.4, 42], [6.4, 47]], [[6.45, 49], [7.45, 44], [7.8, 56], [7, 60]]],
    concorde: [[[6.3, 4], [7.3, 4], [7.5, 38], [6.5, 46]], [[6.6, 48], [7.6, 40], [7.95, 60], [7.15, 68]]],
    jumbo: 0,
  }[s.cock || k] || (() => { /* a jumbo's glass is a level band, sill 3.54 m and top 4.1 m above the body centre line, from the nose top line round to the side: one big pane each side of the centre post, then two side panes */
    const H = (x, y) => [x, 90 * (1 - rowAt(s, x, y))], C = x => [x, 2];
    return [[C(4.72), C(5.74), H(5.98, 4.1), H(5.5, 3.54), H(5.25, 3.54), H(5.0, 3.54)], [H(5.57, 3.54), H(6.06, 4.1), H(6.28, 4.1), H(6.07, 3.54)], [H(6.14, 3.54), H(6.35, 4.1), H(6.68, 4.1), H(6.68, 3.52)]]; })();
  const sc = s.cs || (k === 'jumbo') ? s.cs || 1 : k === 'a380' ? f * .6 : s.L > 50 ? f * .84 : f, draw = (P, pad) => { for (const m of [u, ur]) { g.beginPath(); P.forEach(([x, a], i) => { const q = m(x * sc, a); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fill(); if (pad) { g.lineWidth = pad; g.stroke(); } } };
  if (k === 'mask') { g.fillStyle = g.strokeStyle = '#0c0e12'; g.lineJoin = 'round'; for (const P of sets) draw(P, 14); } else { g.strokeStyle = 'rgba(70,78,88,.8)'; g.fillStyle = '#111820'; for (const P of sets) draw(P, 4); }
  g.fillStyle = '#0f1a26'; for (const P of sets) draw(P, 0);
}
function tipTexture() { const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#f7f8fa'; g.fillRect(0, 0, 256, 512); g.save(); g.translate(120, 210); g.scale(1.25, 1); wau(g, 0, 0, 58, RED, NAVY); g.restore(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function stripeTexture(c) { const cv = document.createElement('canvas'); cv.width = 8; cv.height = 64; const g = cv.getContext('2d'); [0, 26, 34, 42, 50].forEach((y, i) => { g.fillStyle = c[i % 2]; g.fillRect(0, y, 8, 64); }); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; } /* winglet bands across the span */
function tailTexture(key) { const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const g = cv.getContext('2d'); for (const m of [0, 1]) { g.save(); g.beginPath(); g.rect(m * 512, 0, 512, 512); g.clip(); g.translate(m * 512, 0); LIV[key].tail(g, m); g.restore(); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
// Tail canvas: 512x512 per side. x grows toward the back of the fin, y grows downward. m=1 is the mirrored (right) side; use fx() for text.
const readable = (g, m, x, y, fn) => { g.save(); g.translate(x, y); if (m) g.scale(-1, 1); fn(); g.restore(); };

function wau(g, cx, cy, r, c1, c2, sx = 1) { // moon-kite logo, head pointing forward; r = half height
  g.save(); g.translate(cx, cy); g.scale(r / 52 * sx, r / 52); const P = (c, d) => { g.fillStyle = c; g.fill(new Path2D(d)); };
  P(c1, 'M-70-1C-56-7-50-20-41-31C-28-46-10-52 10-52H58V-47H16C5-44 2-28 4-1Z M58-33H32C20-32 15-18 19-1H38C36-14 37-26 45-28H58Z');
  P(c2, 'M-62 1H4C2 28 5 44 16 47H58V52H10C-20 52-46 32-51 9C-54 5-57 2-62 1Z M19 1H38C38 16 40 27 48 28H58V33H34C24 32 19 20 19 1Z'); g.restore();
}
const ribbon = (g, x0, y0, x1, y1, bend, w0, w1, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(x0, y0); g.bezierCurveTo(lerp(x0, x1, .35), y0 + bend, lerp(x0, x1, .7), y1 + bend * .5, x1, y1); g.lineTo(x1, y1 - w1); g.bezierCurveTo(lerp(x0, x1, .7), y1 + bend * .5 - lerp(w0, w1, .65) * 1.3, lerp(x0, x1, .35), y0 + bend - lerp(w0, w1, .35) * 1.3, x0, y0 - w0); g.fill(); };
function flag(g, x, y, h) { const w = h * 1.9, st = h / 14; for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? '#cc0001' : '#fff'; g.fillRect(x, y + i * st, w, st * 1.05); } g.fillStyle = '#010066'; g.fillRect(x, y + h * .43, w * .5, h * .57); g.fillStyle = '#fc0'; g.beginPath(); g.arc(x + w * .24, y + h * .72, h * .17, 0, 7); g.fill(); g.fillStyle = '#010066'; g.beginPath(); g.arc(x + w * .28, y + h * .72, h * .14, 0, 7); g.fill(); }
const SANS = '$px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
const titles = (e, str, x, y, h, col, font = '700 ' + SANS, w) => e.side(({ text }) => text(str, x, y, h, font, col, w));
const NAVY = '#15275e', RED = '#c8102e';
// Cathay-style brush stroke, about 2 units tall: thin tip at the top, sharp point toward +x, tail sweeping down to the other side
const brushwing = (g, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(-.45, -1.05); g.bezierCurveTo(-.05, -.8, .5, -.4, 1, .05); g.bezierCurveTo(.45, .12, -.05, .4, -.5, .8); g.bezierCurveTo(.1, .4, .2, -.35, -.45, -1.05); g.fill(); };
// two styled words side by side, in reading order on both sides of the aircraft; returns the total width
const pair = (t, left, x, y, h, gap, a, b) => { const wa = t(a[0], x, y, h, a[1], 'transparent'), wb = t(b[0], x, y, h, b[1], 'transparent'); t(a[0], left ? x : x + wb + gap, y, h, a[1], a[2]); t(b[0], left ? x + wa + gap : x, y, h, b[1], b[2]); return wa + wb + gap; };
export const LIV = {
  mh: { eng: '#f3f4f6', tip: '#f5f6f8', belly: '#e6e8ec', tipLogo: 1,
    fuse(e) { const { s } = e, L = s.L, f = s.fh, BLUE = '#1c35a0', RD = '#d8202c', Y = '#ffde17'; e.all('#f7f8fa');
      e.side(({ g, text, left }) => {
        // red and white stripes start thin beside the wing and widen down to the rear belly; blue fills the space above them
        const edge = k => { const a = [L * (.475 - .012 * k), f * (.3 - .1 * k)], b = [L * (.875 - .052 * k), -f * .84]; return [a, [lerp(a[0], b[0], .4), f * (.22 - .14 * k)], [lerp(a[0], b[0], .74), -f * (.2 + .12 * k)], b]; };
        const E0 = edge(0); g.fillStyle = BLUE; g.beginPath(); g.moveTo(L * .5, f * .84); g.quadraticCurveTo(L * .49, f * .5, ...E0[0]); g.bezierCurveTo(...E0[1], ...E0[2], ...E0[3]); g.lineTo(L * .93, -f * .84); g.bezierCurveTo(L * .9, -f * .3, L * .865, f * .15, L * .8, f * .84); g.fill();
        for (let k = 0; k < 3; k++) { const a = edge(k), b = edge(k + .55); g.fillStyle = RD; g.beginPath(); g.moveTo(...a[0]); g.bezierCurveTo(...a[1], ...a[2], ...a[3]); g.lineTo(...b[3]); g.bezierCurveTo(...b[2], ...b[1], a[0][0], a[0][1] - .06); g.fill(); }
        g.fillStyle = RD; g.beginPath(); g.moveTo(L * .19, -f * .1); g.bezierCurveTo(L * .23, -f * .36, L * .3, -f * .34, L * .36, -f * .12); g.bezierCurveTo(L * .3, -f * .42, L * .23, -f * .4, L * .19, -f * .1); g.fill();
        // crescent stays to the left of the star on both sides
        const d = left ? 1 : -1, cx = L * .762, cy = f * .1, r = f * .25; g.fillStyle = Y; g.beginPath(); g.arc(cx - d * r * .45, cy, r, 0, 7); g.arc(cx - d * r * .2, cy, r * .86, 0, 7, true); g.fill('evenodd'); g.fillStyle = BLUE; g.beginPath(); g.arc(cx - d * r * .16, cy, r * .85, 0, 7); g.fill();
        g.fillStyle = Y; g.beginPath(); for (let i = 0; i < 28; i++) { const q = i % 2 ? r * .36 : r * .76, a = i / 28 * 2 * PI; g[i ? 'lineTo' : 'moveTo'](cx + d * r * .72 + cos(a) * q, cy + sin(a) * q); } g.fill();
        const h = s.hump ? 1.45 : f * .36, tx = L * (s.hump ? .142 : .165), wd = pair(text, left, tx, s.hump ? 1.08 : f * .235, h, h * .06, ['malaysia', 'italic 800 ' + SANS, NAVY], ['airlines', 'italic 400 ' + SANS, NAVY]); if (s.hump) flag(g, tx + wd + .5, 1.2, .8); else flag(g, L * .135, f * .27, f * .13); }); }, /* on a jumbo the titles sit between the two window rows */
    tail(g) { g.fillStyle = '#f7f8fa'; g.fillRect(0, 0, 512, 512); wau(g, 288, 225, 92, RED, NAVY); } },
  bungaraya: { eng: '#d5121e', tip: '#d5121e', belly: '#d9dce1',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f6f6f7');
      e.side(({ g, text, left }) => {
        const q = g.createLinearGradient(0, 0, L * .72, 0); q.addColorStop(0, '#c90d18'); q.addColorStop(.3, '#e2202a'); q.addColorStop(.75, '#d5121e'); q.addColorStop(1, '#c20f1a'); g.fillStyle = q;
        g.beginPath(); g.moveTo(0, -f); g.lineTo(0, f * 1.6); g.lineTo(L * .66, f * 1.6); for (let i = 0; i <= 14; i++) { const t = i / 14; g.lineTo(L * (.66 - .1 * t) + sin(i * 2.4) * 1.5, f * (.8 - 1.45 * t)); } g.lineTo(L * .3, -f * .62); g.quadraticCurveTo(L * .16, -f * .72, 0, -f); g.fill();
        const y0 = g.createLinearGradient(L * .24, 0, L * .5, 0); y0.addColorStop(0, 'rgba(255,196,40,0)'); y0.addColorStop(.35, 'rgba(255,190,40,.95)'); y0.addColorStop(.75, 'rgba(255,170,40,.7)'); y0.addColorStop(1, 'rgba(255,140,40,0)'); g.fillStyle = y0; g.fillRect(L * .24, f * .1, L * .26, f * .42);
        for (const [a, b, c, d, k, w, col] of [[.045, -.12, .3, .42, .5, .13, '#ffc530'], [.07, -.34, .33, .02, .42, .1, '#ffe9b0'], [.1, .5, .36, -.42, -.35, .12, '#ffb52a'], [.15, .62, .4, -.2, -.4, .06, '#fff3d6'], [.05, .12, .24, -.5, .1, .07, '#fff'], [.3, -.42, .56, .08, .3, .07, '#ffb52a'], [.34, -.5, .6, -.1, .25, .04, '#fff3d6']]) ribbon(g, L * a, f * b, L * c, f * d, f * k, f * w * .3, f * w, col);
        const hib = (cx, cy, r, rot) => { g.save(); g.translate(cx, cy); g.rotate(rot); for (let i = 0; i < 5; i++) { g.save(); g.rotate(i * 2 * PI / 5); const k = g.createRadialGradient(0, 0, r * .05, 0, 0, r); k.addColorStop(0, '#7d0610'); k.addColorStop(.4, '#c90f1b'); k.addColorStop(1, '#e8323a'); g.fillStyle = k; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-r * .75, r * .3, -r * .65, r * .95, -r * .22, r * .93); g.quadraticCurveTo(-r * .1, r * 1.05, 0, r * .94); g.quadraticCurveTo(r * .14, r * 1.06, r * .25, r * .92); g.bezierCurveTo(r * .68, r * .9, r * .72, r * .3, 0, 0); g.fill(); g.strokeStyle = 'rgba(110,5,14,.55)'; g.lineWidth = r * .03; for (const v of [-.25, 0, .25]) { g.beginPath(); g.moveTo(0, r * .1); g.quadraticCurveTo(v * r * .6, r * .5, v * r, r * .82); g.stroke(); } g.restore(); } g.strokeStyle = '#ffd34a'; g.lineWidth = r * .07; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(r * .35, r * .3, r * .75, r * .32); g.stroke(); g.fillStyle = '#ffd34a'; for (let i = 0; i < 7; i++) { g.beginPath(); g.arc(r * (.5 + i * .045), r * (.33 + (i % 2) * .09 - .05), r * .045, 0, 7); g.fill(); } g.restore(); };
        hib(L * .605, f * .12, f * .5, .3); hib(L * .72, f * .2, f * .43, 1.1); hib(L * .655, -f * .22, f * .3, 2); hib(L * .775, -f * .02, f * .24, .6); hib(L * .1, f * .42, f * .3, .5);
        const h = s.hump ? 1.6 : f * .42; text('malaysia', L * (s.hump ? .15 : .275), s.hump ? 1.05 : f * .2, h, '800 ' + SANS, NAVY); text('An experience redefined', L * .455, f * .22, f * .17, 'italic 500 $px "Segoe Script", "Brush Script MT", cursive', '#fff'); if (s.hump) flag(g, L * .262, 1.2, .8); else flag(g, L * .155, f * .24, f * .15);
      }); },
    tail(g) { g.fillStyle = '#f6f6f7'; g.fillRect(0, 0, 512, 512); wau(g, 288, 225, 92, RED, '#1b2f86'); } },
  mh380: { eng: '#f7f8fa', tip: '#1f4388', belly: '#e9ebee',
    fuse(e) { const { s } = e, L = s.L, f = s.fh, N = '#14204f', B = '#2f86dc'; e.all('#f7f8fa');
      // outlines traced in side-view units (nose 120, tail 1910, crown 595, belly 815) and wrapped onto the round hull
      const P = (x, y) => { const k = clamp((x - 1300) / 312, 0, 1.6), c = 705 - 22 * k, h = 110 - 48 * min(k, 1.3); return [L * (x - 120) / 1790, f * Math.asin(clamp((c - y) / h, -1, 1)) / 2]; };
      const shape = (g, c, start, ...segs) => { g.fillStyle = c; g.beginPath(); g.moveTo(...P(...start)); let q = start; for (const v of segs) { if (v.length === 2) { for (let t = 1; t <= 8; t++) g.lineTo(...P(lerp(q[0], v[0], t / 8), lerp(q[1], v[1], t / 8))); q = v; } else { const [a, b, d] = [v.slice(0, 2), v.slice(2, 4), v.slice(4)]; for (let t = 1; t <= 24; t++) { const u = t / 24, w = 1 - u; g.lineTo(...P(...[0, 1].map(n => w * w * w * q[n] + 3 * w * w * u * a[n] + 3 * w * u * u * b[n] + u * u * u * d[n]))); } q = d; } } g.fill(); };
      e.side(({ g, text, left }) => {
        shape(g, N, [895, 594], [940, 655, 1000, 694, 1245, 695], [1225, 700, 1210, 706, 1198, 713], [1280, 716, 1330, 712, 1390, 700], [1460, 684, 1540, 676, 1612, 674], [1612, 667], [1470, 666, 1360, 676, 1260, 669], [1200, 655, 1170, 630, 1150, 594]);
        shape(g, B, [1292, 762], [1350, 704, 1470, 682, 1612, 675], [1612, 682], [1490, 692, 1400, 724, 1322, 790]);
        shape(g, N, [1308, 814], [1400, 730, 1490, 698, 1612, 685], [1612, 692], [1520, 708, 1470, 760, 1425, 814]);
        shape(g, B, [1036, 594], [1085, 640, 1130, 668, 1212, 677], [1160, 660, 1120, 632, 1088, 594]);
        for (const [a, b, d, w] of [[974, 1100, 1240, 9], [1089, 1130, 1225, 6]]) shape(g, '#eef1f5', [a, 594], [a + 45, 645, b, a < 1000 ? 676 : 664, d, a < 1000 ? 684 : 675], [b + 10, a < 1000 ? 670 : 656, a + 55, 638, a + w, 594]);
        shape(g, '#eef1f5', [1322, 790], [1400, 724, 1490, 692, 1612, 682], [1612, 685], [1490, 697, 1405, 730, 1332, 794]);
        pair(text, left, L * .163, f * .0, f * .285, f * .015, ['malaysia', 'italic 800 ' + SANS, NAVY], ['airlines', 'italic 400 ' + SANS, NAVY]); flag(g, L * .122, f * .04, f * .09); }); },
    nac(g) { // swooshes on both flanks of each engine: v runs front to back, e runs belly (-1) to top (1)
      for (const side of [1, -1]) { const p = (v, e) => [(.5 - side * .25 + side * e * .25) * 1024, (1 - v) * 512], band = (c, a, b) => { g.fillStyle = c; g.beginPath(); [a, b].forEach((q, k) => { for (let t = 0; t <= 16; t++) { const u = (k ? 16 - t : t) / 16, w = 1 - u; g.lineTo(...p(w * w * q[0] + 2 * w * u * q[2] + u * u * q[4], w * w * q[1] + 2 * w * u * q[3] + u * u * q[5])); } }); g.fill(); };
        band('#14204f', [0, -.5, .35, .45, 1, .72], [0, -.56, .35, .38, 1, .64]); band('#14204f', [0, -.8, .35, .3, 1, .56], [.22, -1, .5, 0, 1, .2]); band('#2f86dc', [.27, -1, .55, -.05, 1, .12], [.62, -1, .8, -.5, 1, -.36]); } },
    tail(g) { g.fillStyle = '#f7f8fa'; g.fillRect(0, 0, 512, 512); wau(g, 318, 250, 105, '#1b3274', '#1b3274', .81); } },
  boeing: { eng: '#f2f4f7', tip: '#0a3f94', belly: '#cfd5dc',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f4f6f9'); e.side(({ g, text }) => { ribbon(g, L * .02, -f * .35, L, f * .5, -f * .7, f * .1, f * 1.1, '#0a3f94'); ribbon(g, L * .02, -f * .28, L, f * .72, -f * .66, .05, f * .12, '#5aa7de'); text('BOEING', L * .16, s.hump ? 1.05 : f * .24, s.hump ? 1.5 : f * .32, 'italic 800 ' + SANS, '#0a3f94'); }); },
    tail(g, m) { g.fillStyle = '#0a3f94'; g.fillRect(0, 0, 512, 512); g.strokeStyle = '#5aa7de'; g.lineWidth = 16; g.beginPath(); g.arc(120, 620, 420, -1.5, -.2); g.stroke(); } },
  max: { eng: '#f2f4f7', tip: '#e2521d', belly: '#cfd5dc',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f6f7f9'); e.side(({ g, text, left }) => { ribbon(g, L * .3, -f * .8, L, f * .55, -f * .2, .1, f * 1.1, '#0b4ea2'); ribbon(g, L * .3, -f * .62, L, f * .78, -f * .2, .06, f * .14, '#e2521d'); pair(text, left, L * .15, f * .24, f * .33, .5, [s.short, 'italic 800 ' + SANS, '#0b4ea2'], ['MAX', 'italic 400 ' + SANS, '#e2521d']); }); },
    tail(g, m) { g.fillStyle = '#0b4ea2'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#e2521d'; g.beginPath(); g.moveTo(0, 470); g.quadraticCurveTo(300, 400, 512, 120); g.lineTo(512, 170); g.quadraticCurveTo(320, 440, 0, 512); g.fill(); readable(g, m, 300, 270, () => { g.fillStyle = '#fff'; g.font = 'italic 800 84px "Segoe UI",Arial'; g.textAlign = 'center'; g.fillText('MAX', 0, 0); }); } },
  b777x: { eng: '#f2f4f7', tip: '#0d2c6c', belly: '#cfd5dc',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f6f7f9'); e.side(({ g, text }) => { g.fillStyle = '#0d2c6c'; g.beginPath(); g.moveTo(L * .52, -f); g.bezierCurveTo(L * .64, -f * .2, L * .74, f * .5, L * .8, f); g.lineTo(L, f); g.lineTo(L, -f); g.fill(); g.fillStyle = '#3f9bd8'; g.beginPath(); g.moveTo(L * .49, -f); g.bezierCurveTo(L * .61, -f * .2, L * .71, f * .5, L * .77, f); g.lineTo(L * .785, f); g.bezierCurveTo(L * .725, f * .5, L * .625, -f * .2, L * .505, -f); g.fill(); text('777X', L * .16, f * .24, f * .42, 'italic 900 ' + SANS, '#0d2c6c'); text('BOEING', L * .335, f * .26, f * .24, 'italic 700 ' + SANS, '#0a3f94'); }); },
    tail(g, m) { g.fillStyle = '#0d2c6c'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#3f9bd8'; g.beginPath(); g.moveTo(60, 512); g.lineTo(420, 0); g.lineTo(450, 0); g.lineTo(100, 512); g.fill(); readable(g, m, 330, 300, () => { g.fillStyle = '#fff'; g.font = 'italic 900 110px "Segoe UI",Arial'; g.textAlign = 'center'; g.fillText('777X', 0, 0); }); } },
  b787: { eng: '#f2f4f7', tip: '#0a4b9f', belly: '#cfd5dc',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f6f8fa'); e.side(({ g, text, left }) => { ribbon(g, 0, -f * .2, L, f * .5, -f * .75, f * .35, f * 1.2, '#0a4b9f'); ribbon(g, 0, f * .0, L, f * .75, -f * .75, f * .16, f * .2, '#3aa3dc'); ribbon(g, 0, f * .08, L, f * .85, -f * .75, f * .05, f * .07, '#a5d8f2'); pair(text, left, L * .17, f * .24, f * .32, .7, ['787', 'italic 900 ' + SANS, '#0a4b9f'], ['DREAMLINER', '500 ' + SANS, '#0a4b9f']); }); },
    tail(g, m) { const q = g.createLinearGradient(0, 512, 512, 0); q.addColorStop(0, '#3aa3dc'); q.addColorStop(.45, '#0a4b9f'); q.addColorStop(1, '#072f6b'); g.fillStyle = q; g.fillRect(0, 0, 512, 512); readable(g, m, 320, 290, () => { g.fillStyle = '#fff'; g.font = 'italic 900 120px "Segoe UI",Arial'; g.textAlign = 'center'; g.fillText('787', 0, 0); }); } },
  airasia: { eng: '#e01b22', tip: '#e01b22', belly: '#c9151c',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#e01b22'); e.side(({ g, text }) => { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, f * .02); g.bezierCurveTo(L * .2, -f * .28, L * .42, -f * .5, L * .6, -f * .82); g.lineTo(0, -f * .82); g.fill(); text('AirAsia', L * .17, f * .22, f * .42, 'italic 800 ' + SANS, '#fff'); text('airasia.com', L * .6, -f * .42, f * .17, '600 ' + SANS, '#fff'); }); },
    tail(g, m) { g.fillStyle = '#e01b22'; g.fillRect(0, 0, 512, 512); g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 30; g.beginPath(); g.arc(120, 560, 420, -1.5, -.2); g.stroke(); readable(g, m, 310, 280, () => { g.fillStyle = '#fff'; g.font = 'italic 800 92px "Segoe UI",Arial'; g.textAlign = 'center'; g.fillText('AirAsia', 0, 0); }); } },
  airbus: { eng: '#f2f4f7', tip: '#0b2a5b', belly: '#cfd5dc',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f6f7f9'); e.side(({ g, text, left }) => { g.fillStyle = '#0b2a5b'; g.beginPath(); g.moveTo(L * .68, -f); g.quadraticCurveTo(L * .76, 0, L * .79, f); g.lineTo(L, f); g.lineTo(L, -f); g.fill(); for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#1d5fa8' : '#0b2a5b'; g.globalAlpha = 1 - i / 18; g.beginPath(); g.arc(L * (.67 - i * .008) + (i % 3) * .3, f * (-.55 + (i * 7 % 10) * .12), f * .07 * (1 - i / 22), 0, 7); g.fill(); } g.globalAlpha = 1; const h = f * (s.body ? .17 : s.nose === 'a380' ? .25 : .32); if (s.body) return void pair(text, left, L * .3, f * .05, f * .13, f * .03, ['BELUGA', '800 ' + SANS, '#0b2a5b'], ['AIRBUS', '800 ' + SANS, '#4a86c8']); text('AIRBUS', L * .3, f * .24, h, '800 ' + SANS, '#0b2a5b'); text(s.short, L * .15, f * .24, h, 'italic 700 ' + SANS, '#1d5fa8'); }); },
    tail(g, m) { const q = g.createLinearGradient(0, 512, 512, 0); q.addColorStop(0, '#1d5fa8'); q.addColorStop(1, '#0b2a5b'); g.fillStyle = q; g.fillRect(0, 0, 512, 512); g.strokeStyle = 'rgba(255,255,255,.25)'; for (let i = 0; i < 6; i++) { g.lineWidth = 12 - i; g.beginPath(); g.arc(330, 270, 40 + i * 34, 0, 7); g.stroke(); } } },
  carbon: { eng: '#f2f4f7', tip: '#1d2126', belly: '#cfd5dc',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f6f7f9'); e.side(({ g, text, left }) => { g.save(); g.beginPath(); g.moveTo(L * .56, -f); g.bezierCurveTo(L * .64, -f * .2, L * .72, f * .3, L * .74, f); g.lineTo(L, f); g.lineTo(L, -f); g.clip(); g.fillStyle = '#1d2126'; g.fillRect(L * .5, -f, L * .5, f * 2); for (let x = L * .5; x < L; x += .7) for (let y = -f; y < f; y += .7) { g.fillStyle = (Math.round(x / .7) + Math.round(y / .7)) % 2 ? '#2c3239' : '#171a1e'; g.fillRect(x, y, .7, .7); } g.restore(); pair(text, left, L * .15, f * .22, f * .4, 0, ['A350', '900 ' + SANS, '#1d2126'], ['-1000', '300 ' + SANS, '#1d2126']); text('AIRBUS', L * .4, f * .25, f * .26, '800 ' + SANS, '#0b2a5b'); }); },
    tail(g, m) { for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) { g.fillStyle = (i + j) % 2 ? '#2c3239' : '#171a1e'; g.fillRect(i * 20, j * 20, 20, 20); } readable(g, m, 320, 290, () => { g.fillStyle = '#fff'; g.font = '900 100px "Segoe UI",Arial'; g.textAlign = 'center'; g.fillText('A350', 0, 0); }); } },
  emirates: { eng: '#f2f3f5', tip: '#f2f3f5', belly: '#dfe2e6',
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f7f6f3'); titles(e, 'Emirates', L * .13, f * .02, f * .27, '#c5a15a', 'bold $px Georgia, "Times New Roman", serif'); e.side(({ text }) => { text('Emirates', L * .4, -f * .52, f * .2, 'bold $px Georgia, serif', '#d71921'); }); },
    tail(g) { g.fillStyle = '#f7f6f3'; g.fillRect(0, 0, 512, 512); const c = ['#00732f', '#fff', '#111', '#d71921']; const wave = (y0, h, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(140, y0 + 60); g.bezierCurveTo(260, y0 - 30, 380, y0 + 70, 512, y0); g.lineTo(512, y0 + h); g.bezierCurveTo(380, y0 + h + 70, 260, y0 + h - 30, 60, y0 + h + 60); g.fill(); }; g.fillStyle = '#d71921'; g.beginPath(); g.moveTo(200, 0); g.bezierCurveTo(290, 160, 190, 330, 60, 512); g.lineTo(0, 512); g.lineTo(0, 0); g.fill(); wave(60, 95, c[0]); wave(155, 95, c[1]); wave(250, 95, c[2]); } },
  cathay80: { eng: '#f4f5f6', tip: '#0a5c40', belly: '#cdd1d5', tipStripe: ['#0a5c40', '#f4f5f6'],
    fuse(e) { const { s } = e, L = s.L, f = s.fh, w = s.fw, G = '#0a5c40', d = s.hump ? .47 : f * .1; e.all('#f6f7f5'); e.belly('#cdd1d5', -f * .4);
      e.side(({ g, text, left }) => { /* one band on the window line, dropping under the cockpit windows to wrap the nose */
        g.fillStyle = G; g.beginPath(); g.moveTo(0, d - f * .16); const top = x => (s.hump ? rowAt(s, x, f / 2 * sin((d + f * .12) / e.circ * 2 * PI)) * e.circ / 4 : d + f * .12); /* under a jumbo's hump the edge is set by height so it stays level */
        g.bezierCurveTo(w * .55, d - f * .02, w * .95, d - f * .01, w * 1.5, top(w * 1.5)); for (let x = w * 1.5 + 1; x < L * .5; x++) g.lineTo(x, top(x)); g.lineTo(L, d + f * .12); g.lineTo(L, d - f * .12); g.lineTo(w * 1.5, d - f * .12); g.bezierCurveTo(w * .95, d - f * .2, w * .5, d - f * .34, 0, d - f * .56); g.fill();
        const h = f * .25; pair(text, left, L * (s.cargo ? .32 : .16), d + f * .2, h, h * 1.1, ['CATHAY', '900 ' + SANS, '#d0202e'], ['PACIFIC', '900 ' + SANS, '#d0202e']);
        const n = (c, k) => { for (let a = 0; a < (k ? 12 : 1); a++) text('80', L * .7 + cos(a * PI / 6) * k, d - f * .26 + sin(a * PI / 6) * k, f * .56, '500 ' + SANS, c); }; n(G, f * .045); n('#f6f7f5', 0); }); },
    nac(g) { g.fillStyle = '#0a5c40'; for (const x of [70, 1024 - 190]) g.fillRect(x, 0, 120, 512); },
    tail(g) { g.fillStyle = '#0a5c40'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#f6f7f5'; for (const y of [150, 290]) g.fillRect(0, y, 512, 66); } },
  cathayart: { eng: '#f5f6f7', tip: '#f1f3f4', belly: '#dfe3e6', /* Cathay Pacific 777-300ER B-KQU, 80th anniversary: an impression of the ink-brush artwork, not a copy */
    fuse(e) { const { s } = e, L = s.L, f = s.fh, T = '#006564', NV = '#16205c', BL = '#2444b0', PU = '#6a3a94', MG = '#b8306e', OR = '#e8602a', AM = '#f2a53a', YE = '#f1d444', PE = '#f2c7a2', G1 = '#2e8b4e', G2 = '#62b04c', G3 = '#1c6238', OL = '#7d8a2e'; e.all('#f8f9f9'); e.belly('#e4e7e9', -f * .52);
      // zones along the body: from, to (share of length), ridge height (share of body height), colours
      const Z = [[.19, .25, -.02, [PU, OL, NV, OR, G1]], [.25, .33, .04, [NV, BL, PE, MG, OL]], [.33, .42, .06, [BL, OR, AM, NV, MG]], [.42, .52, .1, [NV, G1, BL, OR, PU]], [.52, .66, .46, [YE, G2, AM, G1, PE, BL]], [.66, .74, -.06, [BL, NV, PE, PU]], [.74, .82, -.08, [NV, MG, OR, PE, BL, PU]], [.81, .94, 1.5, [G1, G2, G3, AM, G2, OL]]];
      e.side(({ g, text }) => { let n = 1946; const R = () => ((n = n * 16807 % 2147483647) - 1) / 2147483646, pick = a => a[Math.floor(R() * a.length)]; /* fixed seed: the same painting every time, on both sides */
        const dab = (x, y, rx, ry, rot, c, a) => { g.save(); g.translate(x, y); g.rotate(rot); g.globalAlpha = a; g.fillStyle = c; const P = Array.from({ length: 14 }, (_, i) => { const t = i / 14 * 2 * PI, k = .6 + .6 * R(); return [cos(t) * rx * k, sin(t) * ry * k]; }); g.beginPath(); g.moveTo((P[13][0] + P[0][0]) / 2, (P[13][1] + P[0][1]) / 2); P.forEach((p, i) => { const q = P[(i + 1) % 14]; g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }); g.fill(); g.restore(); };
        for (const [a, b, top, C] of Z) { const tall = top > 1, lo = -f * .66, N = Math.round((b - a) * (tall ? 1300 : 700)); for (let i = 0; i < N; i++) { const u = R(), x = L * lerp(a, b, tall ? .5 + (u - .5) * (.55 + .45 * R()) : u), pk = .45 + .55 * abs(sin(x * 1.37 + a * 40)), y = lerp(lo, top * f * (top > 0 ? pk : 2 - pk), tall ? R() : pow(R(), 1.4)), big = R() < .3; dab(x, y, (big ? 1.3 : .5) + R() * 1.2, (big ? .8 : .28) + R() * .6, (R() - .25) * 1.5, pick(C), .5 + R() * .45); } }
        for (let i = 0; i < 90; i++) { const z = pick(Z); g.globalAlpha = .8; g.fillStyle = pick(z[3]); g.beginPath(); g.arc(L * lerp(z[0] - .01, z[1] + .01, R()), lerp(-f * .6, min(z[2], .5) * f + .9, R()), .05 + R() * .13, 0, 7); g.fill(); } g.globalAlpha = 1;
        dab(L * .873, -f * .16, L * .034, f * .21, .05, NV, .96); text('westK', L * .848, -f * .25, f * .19, '800 ' + SANS, '#fff'); text('B-KQU', L * .848, f * .0, f * .06, '700 ' + SANS, '#fff');
        text('80', L * .685, -f * .22, f * .8, '700 ' + SANS, T, L * .11);
        g.save(); g.translate(5.6, -.25); g.scale(-1.15, -1.15); brushwing(g, T); g.restore();
        text('CATHAY PACIFIC', L * .2, f * .25, f * .27, '500 $px Georgia, "Times New Roman", serif', T); }); },
    tail(g) { g.fillStyle = '#006564'; g.fillRect(0, 0, 512, 512); g.translate(280, 265); g.scale(170, 170); brushwing(g, '#fff'); } },
};

const stripe = (g, L, y, h, c) => { g.fillStyle = c; g.fillRect(0, y, L, h); };
Object.assign(LIV, {
  belugaxl: { eng: '#f2f4f7', tip: '#0b2a5b', belly: '#cfd5dc', /* the smiling whale: a long smile running back from the cockpit windows, turning up at the end, and an eye above it */
    fuse(e) { LIV.airbus.fuse(e); const s = e.s, at = (x, h) => level(s, x, h) * e.circ / 4; e.side(({ g, text }) => { const f = s.fh; text('XL', s.L * .36, -f * .02, f * .5, 'italic 800 ' + SANS, 'rgba(120,130,145,.35)');
      g.strokeStyle = '#10182c'; g.lineWidth = .3; g.lineCap = g.lineJoin = 'round'; g.beginPath(); for (let x = 3.3; x <= 12.4; x += .3) g.lineTo(x, at(x, 3.05 + (x > 9.6 ? pow(x - 9.6, 2) * .2 : 0))); g.stroke();
      const ex = 14.4, ey = at(14.4, 5.6); g.fillStyle = '#10182c'; g.beginPath(); g.ellipse(ex, ey, .62, .5, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(ex - .18, ey + .16, .15, 0, 7); g.fill(); }); },
    tail(g, m) { LIV.airbus.tail(g, m); } },
  antonov: { eng: '#f4f5f7', tip: '#f4f5f7', belly: '#dfe3e8', /* white with the blue and yellow cheat line */
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f5f6f8'); e.side(({ g, text }) => { stripe(g, L, f * .1, f * .075, '#1f5fb4'); stripe(g, L, f * .045, f * .04, '#f2c81e'); text('ANTONOV', L * .2, f * .27, f * .2, '800 ' + SANS, '#1f5fb4'); text(s.short.replace('An-', ''), L * .12, f * .27, f * .2, '800 ' + SANS, '#1f5fb4'); }); },
    tail(g, m) { g.fillStyle = '#f5f6f8'; g.fillRect(0, 0, 512, 512); g.save(); g.translate(256, 256); g.rotate(-.5); g.fillStyle = '#1f5fb4'; g.fillRect(-500, -40, 1000, 90); g.fillStyle = '#f2c81e'; g.fillRect(-500, 50, 1000, 60); g.restore(); } },
  ba: { eng: '#f6f7f9', tip: '#f6f7f9', belly: '#f6f7f9', /* British Airways: all white, a red and blue ribbon at the nose, the flag flying on the fin */
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f7f8fa'); e.side(({ g, text }) => { ribbon(g, L * .17, -f * .12, L * .3, f * .02, 0, f * .05, f * .1, '#c8102e'); ribbon(g, L * .165, -f * .2, L * .27, -f * .1, 0, f * .03, f * .08, '#15275e'); text('BRITISH AIRWAYS', L * .32, f * .34, f * .24, '500 ' + SANS, '#15275e'); }); },
    tail(g, m) { g.fillStyle = '#f7f8fa'; g.fillRect(0, 0, 512, 512); const wave = (c, y, h) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(170, y - 90, 340, y + 90, 512, y - 20); g.lineTo(512, y - 20 + h); g.bezierCurveTo(340, y + 90 + h, 170, y - 90 + h, 0, y + h); g.fill(); }; wave('#15275e', 60, 150); wave('#c8102e', 230, 70); wave('#15275e', 330, 190); } },
  af: { eng: '#f6f7f9', tip: '#f6f7f9', belly: '#f6f7f9', /* Air France: white, dark blue titles, blue and red bars up the fin */
    fuse(e) { const { s } = e, L = s.L, f = s.fh; e.all('#f7f8fa'); e.side(({ text }) => text('AIR FRANCE', L * .3, f * .34, f * .25, '700 ' + SANS, '#0f2a6b')); },
    tail(g, m) { g.fillStyle = '#f7f8fa'; g.fillRect(0, 0, 512, 512); g.save(); g.translate(256, 256); g.rotate(-.9); [['#0f2a6b', -150, 70], ['#0f2a6b', -60, 50], ['#0f2a6b', 10, 34], ['#d2202f', 64, 70]].forEach(([c, x, w]) => { g.fillStyle = c; g.fillRect(x, -600, w, 1200); }); g.restore(); } },
});

/* ANA tail: the letters slanted up the fin. dark: white letters on blue (the usual tail), else blue letters on white (Flying Honu) */
const anaTail = dark => (g, m) => { g.fillStyle = dark ? '#1b3f9c' : '#f5f6f8'; g.fillRect(0, 0, 512, 512); if (dark) { g.fillStyle = '#4f86d8'; g.beginPath(); g.moveTo(0, 512); g.lineTo(150, 512); g.lineTo(512, 60); g.lineTo(512, 0); g.lineTo(420, 0); g.fill(); } readable(g, m, 250, 290, () => { g.rotate(m ? .82 : -.82); g.fillStyle = dark ? '#fff' : '#1b3f9c'; g.font = 'italic 900 150px Arial'; g.textAlign = 'center'; g.fillText('ANA', 0, 50); }); };
/* a sea turtle seen from above, head toward the nose: shell r long, with plate lines */
const turtle = (g, x, y, r, c) => { g.fillStyle = c.head; for (const [dx, dy, a, l] of [[-.75, -.75, .9, .75], [.55, -.7, -.7, .5], [-.75, .75, -.9, .75], [.55, .7, .7, .5]]) { g.beginPath(); g.ellipse(x + dx * r, y + dy * r, r * l, r * .2, a, 0, 7); g.fill(); } g.beginPath(); g.ellipse(x - r * 1.25, y, r * .42, r * .3, 0, 0, 7); g.fill();
  g.fillStyle = c.shell; g.strokeStyle = c.dark; g.lineWidth = r * .07; g.beginPath(); g.ellipse(x, y, r, r * .72, 0, 0, 7); g.fill(); g.stroke(); g.strokeStyle = c.line; g.lineWidth = r * .05; g.fillStyle = c.plate; g.beginPath(); g.ellipse(x, y, r * .5, r * .34, 0, 0, 7); g.fill(); g.stroke(); for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * PI + .39; g.beginPath(); g.moveTo(x + cos(a) * r * .5, y + sin(a) * r * .34); g.lineTo(x + cos(a) * r * .95, y + sin(a) * r * .68); g.stroke(); } };
/* ANA "Flying Honu" A380: the nose is the head of a big turtle whose shell covers the forward upper body, with two more swimming behind */
const honu = c => ({ eng: '#f4f5f7', tip: '#f4f5f7', belly: '#e8eaee',
  fuse(e) { const { s } = e, L = s.L, q = e.circ / 4; e.all('#f5f6f8'); e.side(({ g, text }) => {
    g.fillStyle = c.head; g.beginPath(); g.moveTo(0, -q); g.lineTo(0, q); g.lineTo(9.5, q); g.quadraticCurveTo(11, 0, 8.5, -1.5); g.quadraticCurveTo(4, -2.2, 1.2, -1.4); g.lineTo(0, -q); g.fill(); /* head */
    g.fillStyle = c.shell; g.strokeStyle = c.dark; g.lineWidth = .28; g.beginPath(); g.moveTo(9.3, q); g.quadraticCurveTo(10.8, .2, 9.2, -1.2); g.quadraticCurveTo(17, -2.6, 25, -.6); g.quadraticCurveTo(27.5, 2, 26, q); g.fill(); g.stroke(); /* shell */
    g.strokeStyle = c.line; g.lineWidth = .16; for (const [a, b, w, h] of [[13, 1.2, 2.2, 1.5], [18, 1.5, 2.4, 1.7], [22.6, 1.3, 1.9, 1.4], [15.5, 4, 2.2, 1.2], [20.5, 4.1, 2.2, 1.2]]) { g.fillStyle = c.plate; g.beginPath(); g.ellipse(a, b, w, h, 0, 0, 7); g.fill(); g.stroke(); }
    g.fillStyle = c.shell; g.strokeStyle = c.dark; g.lineWidth = .2; g.beginPath(); g.moveTo(10.5, -1.5); g.quadraticCurveTo(17, -2.4, 24.5, -4.6); g.quadraticCurveTo(18, -5, 11.5, -2.8); g.closePath(); g.fill(); g.stroke(); /* front flipper swept back along the belly */
    g.strokeStyle = c.dark; g.lineWidth = .3; g.lineCap = 'round'; g.beginPath(); g.moveTo(1, -1.2); g.quadraticCurveTo(5, -2.6, 9.6, -1.7); g.stroke(); /* smile */
    g.fillStyle = c.dark; g.beginPath(); g.ellipse(5.2, 1.5, .7, .6, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(5, 1.7, .2, 0, 7); g.fill();
    turtle(g, L * .58, 1.6, 4.2, c); turtle(g, L * .74, 1, 2.3, c);
    text('ANA', L * .8, 3.6, 1, 'italic 900 ' + SANS, '#1b3f9c'); }); },
  tail: anaTail(false) });
const stars = (g, pts, c = '#fff') => { g.fillStyle = c; for (const [x, y, r] of pts) { g.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * PI, k = i % 2 ? r * .35 : r; g.lineTo(x + cos(a) * k, y + sin(a) * k); } g.fill(); } };
Object.assign(LIV, {
  honu1: honu({ head: '#9fd0ee', shell: '#2f7fc4', plate: '#5fa3dc', line: '#c8e6f7', dark: '#17325e' }), honu2: honu({ head: '#a6dfcb', shell: '#1f9a7a', plate: '#4dbb9c', line: '#d2f2e7', dark: '#0f4a3c' }), honu3: honu({ head: '#f9c28a', shell: '#ee7f2d', plate: '#f6a35c', line: '#fde6cc', dark: '#7a3410' }),
  /* ANA's blue-and-white robot scheme on the 787-9: blue nose cap and collar, upright blue panels behind the cockpit, fine panel lines aft. ponytail: the film title and the robot's face are left off (not ours to copy) */
  anar2: { eng: '#eef0f3', tip: '#eef0f3', belly: '#e2e5ea',
    fuse(e) { const { s } = e, L = s.L, q = e.circ / 4, B = '#1b3f9c'; e.all('#eef0f3'); e.side(({ g, text }) => { g.fillStyle = B; g.fillRect(0, -q, 1.3, 2 * q); g.fillRect(4.6, -q, .7, 2 * q); g.fillRect(9.6, -q, .5, 2 * q); for (let x = 5.7; x < 9.4; x += 1.25) g.fillRect(x, .5, .75, q); g.fillRect(5.6, -2.6, 3.4, .5); g.fillRect(5.6, -1.6, 1.2, .5);
      g.strokeStyle = 'rgba(40,60,110,.55)'; g.lineWidth = .07; g.strokeRect(11, -2.6, 9, 1.6); g.strokeRect(12, -2.2, 6, .8); g.fillStyle = B; for (let x = 21; x < 24; x += .5) g.fillRect(x, -2.4, .28, 1.2);
      text('ANA', L * .8, 1.9, 1, 'italic 900 ' + SANS, B); }); },
    tail: anaTail(true) },
  /* China Airlines A321neo special: sky blue fading to pink at the nose, stars, a bunch of balloons, plum blossom on the fin. ponytail: the cartoon characters themselves are left off (not ours to copy) */
  cipoke: { eng: '#f2f4f7', tip: '#f2f4f7', belly: '#9fb0dc',
    fuse(e) { const { s, g: G0 } = e, L = s.L, q = e.circ / 4; e.all('#93a8d9'); e.side(({ g, text }) => { const gr = g.createLinearGradient(0, 0, L * .45, 0); gr.addColorStop(0, '#ec8fa6'); gr.addColorStop(1, 'rgba(236,143,166,0)'); g.fillStyle = gr; for (let i = 0; i < 16; i++) { g.globalAlpha = .16; g.fillRect(0, -q, L * .45, q - .9 + i * .16); } g.globalAlpha = 1; /* pink fades up into the blue instead of stopping at a line */
      g.fillStyle = 'rgba(255,255,255,.92)'; for (const [x, y, r] of [[L * .34, -.6, 1.5], [L * .38, -.9, 1.1], [L * .56, -.3, 1.7], [L * .61, -.8, 1.2], [L * .8, -.7, 1.3]]) { g.beginPath(); g.ellipse(x, y, r * 1.5, r * .7, 0, 0, 7); g.fill(); }
      for (const [x, y, r, c] of [[5.4, 1, .75, '#e23b3b'], [6.5, 1.5, .8, '#f6c931'], [6.3, .2, .75, '#6fa5e6'], [7.5, .7, .7, '#3fb58a'], [5.6, -.1, .6, '#f08a3c']]) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.arc(x - r * .3, y + r * .3, r * .22, 0, 7); g.fill(); }
      stars(g, [[3.4, 1.8, .3], [9.5, 2, .35], [12, -1.2, .3], [L * .47, 2, .35], [L * .52, 1, .22], [L * .7, 1.9, .35], [L * .88, .8, .3], [L * .93, 1.9, .22], [2.2, -.8, .25]]);
      text('CHINA AIRLINES', L * .3, 1.35, .62, '600 ' + SANS, '#fff'); }); },
    tail(g, m) { g.fillStyle = '#f4f5f7'; g.fillRect(0, 0, 512, 512); g.save(); g.translate(250, 290); g.rotate(-.3); for (let i = 0; i < 5; i++) { g.rotate(2 * PI / 5); const q = g.createRadialGradient(0, -40, 10, 0, -95, 100); q.addColorStop(0, '#d9486e'); q.addColorStop(1, '#f6b9c8'); g.fillStyle = q; g.beginPath(); g.ellipse(0, -95, 72, 88, 0, 0, 7); g.fill(); } g.strokeStyle = '#8c1d3c'; g.lineWidth = 4; for (let i = 0; i < 12; i++) { g.rotate(PI / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -70); g.stroke(); g.fillStyle = '#8c1d3c'; g.beginPath(); g.arc(0, -72, 6, 0, 7); g.fill(); } g.restore(); } },
});

// ---------- assembly ----------
const texCache = new Map();
const cached = (k, f) => { if (!texCache.has(k)) texCache.set(k, f()); return texCache.get(k); };
let fanTex;
function fanTexture() { if (fanTex) return fanTex; const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 256, 256); g.translate(128, 128); for (let i = 0; i < 20; i++) { g.rotate(2 * PI / 20); const q = g.createLinearGradient(0, 0, 26, 0); q.addColorStop(0, '#2a2f36'); q.addColorStop(1, '#9aa3ad'); g.fillStyle = q; g.beginPath(); g.moveTo(3, -30); g.quadraticCurveTo(26, -80, 20, -124); g.lineTo(6, -126); g.quadraticCurveTo(4, -70, -4, -30); g.fill(); } g.fillStyle = '#c9ced4'; g.beginPath(); g.arc(0, 0, 34, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); for (let a = 0; a < 7; a += .2) g.lineTo(cos(a) * a * 4, sin(a) * a * 4); g.stroke(); fanTex = new THREE.CanvasTexture(c); fanTex.colorSpace = THREE.SRGBColorSpace; return fanTex; }

export function buildAircraft(s, livKey, { low = false } = {}) {
  const root = new THREE.Group(), L = LIV[livKey], big = s.L > 50, wb = wheelbase(s), mainX = s.L * (s.mx || (s.L < 45 ? .5 : .505)), z0 = -mainX, D = s.e.d;
  const gearH = s.gh || (s.nose === 'a380') ? s.gh || 2.0 : s.hump ? 1.85 : big ? 2.0 : s.nose === 'boeing' ? 1.05 : 1.45, yc = gearH + s.fh / 2;
  const std = (c, r = .35, m = .1, x = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...x });
  const M = { fuse: new THREE.MeshStandardMaterial({ map: cached(s.name + livKey + low, () => fuseTexture(s, livKey, low)), roughness: .32, metalness: .08 }), wing: std('#b9c0c8', .42, .3), tip: L.tipLogo ? new THREE.MeshStandardMaterial({ map: cached('tiplogo', tipTexture), roughness: .35 }) : L.tipStripe ? new THREE.MeshStandardMaterial({ map: cached('ts' + livKey, () => stripeTexture(L.tipStripe)), roughness: .35 }) : std(L.tip), belly: std(L.belly), eng: std(L.eng), nac: L.nac && new THREE.MeshStandardMaterial({ map: cached('n' + livKey, () => { const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'); g.fillStyle = L.eng; g.fillRect(0, 0, 1024, 512); L.nac(g); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }), roughness: .32, metalness: .08 }), metal: std('#d5dae0', .18, .95), dark: std('#22262b', .6, .4), hot: std('#6d655c', .4, .8), tyre: std('#15171a', .9, 0), strut: std('#c8ccd1', .35, .7), tail: new THREE.MeshStandardMaterial({ map: cached('t' + livKey, () => tailTexture(livKey)), roughness: .32, metalness: .08 }), fan: new THREE.MeshStandardMaterial({ map: fanTexture(), roughness: .4, metalness: .6 }) };
  const bags = {}, sleeve = {}; const put = (m, g, B = bags) => (B[m] ||= []).push(g.index ? g.toNonIndexed() : g);
  const yk = yc - s.fh / 2; put('fuse', outward(s.nose === 'a380' || s.egg ? egg380(buildFuselage(s, yc, z0), s.egg) : buildFuselage(s, yc, z0)));
  // wing + belly fairing
  const yw = s.wing ? yk + s.wy : s.nose === 'a380' ? yc - s.fh * .28 : yc - s.fh * .33, zLE = s.wing ? z0 + s.wz : s.nose === 'a380' ? z0 + 18 : -(s.S * 2 / s.span) * (big ? 1.52 : 1.6) * .66 - (big ? s.fw * .1 : .1), W = wingSections(s, yw, zLE);
  const wg = loft(W.sec, null, s.nose === 'a380' ? FOIL2 : FOIL); put('wing', wg); put('wing', mirrorX(wg)); for (const l of W.lets) { const at = Y => { let i = 1; while (i < l.length - 1 && abs(l[i].y - l[0].y) < abs(Y - l[0].y)) i++; const a = l[i - 1], b = l[i], t = clamp((Y - a.y) / ((b.y - a.y) || 1), 0, 1); return [lerp(a.z, b.z, t), lerp(a.c, b.c, t)]; }, y0 = l[0].y, y1 = l.at(-1).y; const g = loft(l, (X, Y, Z) => { const [z, c] = at(Y); return [clamp((Z - z) / c, 0, 1), clamp((Y - y0) / (y1 - y0), 0, 1)]; }); put('tip', g); put('tip', mirrorX(g)); }
  if (s.nose === 'a380') put('belly', belly380(s, yc, z0)); else if (s.fair) { const f = new THREE.SphereGeometry(1, 24, 14), [a, b, y, z, l] = s.fair; f.scale(a, b, l); f.translate(0, yk + y, z0 + z); put('belly', f); } else if (s.fair !== 0) { const f = new THREE.SphereGeometry(1, 24, 14); f.scale(s.fw * .56, s.fh * .26, W.root * .86); f.translate(0, yc - s.fh * .36, zLE + W.root * .5); put('belly', f); }
  // tailplane + fin
  const L0 = z0 + s.L, th = s.span * (s.nose === 'a380' ? .19 : .2), tc = s.L * (big ? .1 : .115), ty = yc + s.fh * (s.nose === 'a380' ? .2 : .2), tz = L0 - tc * 1.62 - s.fw * .12;
  if (s.tail) { const t = s.tail, y = yk + t.y, z = z0 + t.z, tip = { x: t.th, y: y + t.th * tan(t.dih * PI / 180), z: z + t.th * tan(t.sw * PI / 180), c: t.ct, t: .09 }, g = loft([{ x: 0, y, z, c: t.c, t: .1 }, tip]); put('wing', g); put('wing', mirrorX(g));
    if (s.tfin) { const f = s.tfin, k = tan(f.sw * PI / 180), za = tip.z + (tip.c - f.c) / 2, a = PI / 2, sec = [{ x: tip.x, y: tip.y - f.dn, z: za + f.dn * k * .6, c: f.c * .8, t: .09, a }, { x: tip.x, y: tip.y, z: za, c: f.c, t: .09, a }, { x: tip.x, y: tip.y + f.up, z: za + f.up * k, c: f.ct, t: .08, a }], zb = za + f.up * k + f.ct, e = loft(sec, (X, Y, Z) => [clamp((Z - za) / (zb - za), 0, 1) * .498, clamp((Y - tip.y + f.dn) / (f.up + f.dn), 0, 1)]); put('tail', e); put('tail', mirrorX(e)); } /* fins on the tailplane tips */
  } else if (s.notail) ; else if (s.nose === 'a380') { const g = loft([{ x: 0, y: yc + .55, z: z0 + 56.5, c: 11.2, t: .1 }, { x: th, y: yc + .55 + th * .13, z: z0 + 56.5 + th * tan(43 * PI / 180), c: 2.5, t: .09 }]); put('wing', g); put('wing', mirrorX(g)); } else { const g = loft([{ x: 0, y: ty, z: tz, c: tc * 1.02, t: .1 }, { x: th, y: ty + th * .11, z: tz + th * tan(33 * PI / 180), c: tc * .36, t: .09 }]); put('wing', g); put('wing', mirrorX(g)); }
  if (!s.nofin) { const F = s.fin || {}, y0 = F.y ? yk + F.y : yc + s.fh * .42, fh = s.H - y0, fc = F.c || s.L * (s.nose === 'a380' ? .17 : big ? .125 : .15), sw = tan((F.sw || (s.nose === 'a380' ? 45 : big ? 41 : 37)) * PI / 180), fz = F.z ? z0 + F.z : L0 - fc * 1.38 - s.fw * (s.nose === 'a380' ? .12 : .35), y1 = s.H, tr = F.tr || (s.nose === 'a380' ? .29 : .38);
    const secs = [{ h: -.06, c: fc * 1.12, dz: -.02 * fc }, { h: .0, c: fc, dz: 0 }, { h: 1, c: fc * tr, dz: fh * sw }]; if (s.nose === 'boeing' && !big) secs.unshift({ h: -.1, c: fc * 1.75, dz: -fc * .72 });
    if (s.nose === 'a380') secs.splice(0, 2, ...[[-.1, -2.6], [.045, -1.5], [.1, -.55], [.17, -.1], [.26, 0]].map(([h, o]) => ({ h, dz: h * fh * sw + o, c: fc + (fh * sw + fc * tr - fc) * h - h * fh * sw - o }))); /* curved fillet where the leading edge meets the crown */
    const zA = fz, zB = fz + fh * sw + fc * tr, uv = (X, Y, Z) => [clamp((Z - zA) / (zB - zA), 0, 1) * .498 + (X > 0 ? .501 : 0), clamp((Y - y0) / (y1 - y0), 0, 1)];
    const NV = [], NI = [], NU = [], n = FOIL.length; for (const q of secs) for (const [fx, fy] of FOIL) NV.push([fy * .1 * q.c * 1.05, y0 + q.h * fh, fz + q.dz + fx * q.c]);
    const P = []; const tri = (a, c, b) => { const m = (NV[a][0] + NV[b][0] + NV[c][0]) / 3; for (const k of [a, b, c]) { P.push(...NV[k]); NU.push(...uv(m, NV[k][1], NV[k][2])); NI.push(NI.length); } };
    for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; tri(a, a + n, b); tri(b, a + n, b + n); } const e = (secs.length - 1) * n; for (let j = 1; j < n - 1; j++) tri(e, e + j + 1, e + j); put('tail', geo(P, NI, NU)); }
  // engines
  const fans = [], lathe = (pts, seg = 32) => { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); g.rotateX(PI / 2); return g; };
  const ex = s.e.box ? [] : [s.e.y, s.e.y2, s.e.y3].filter(Boolean), ends = [];
  if (s.e.box) { const [ya, yb, za, zb, dp] = s.e.box; for (const sg of [1, -1]) { const X = sg * (ya + yb) / 2, top = W.at((ya + yb) / 2).y - .1, cy = top - dp / 2, b = new THREE.BoxGeometry(yb - ya, dp, zb - za); b.translate(X, cy, z0 + (za + zb) / 2); put('eng', b); /* two engines side by side in one box under each wing */
      const d = new THREE.BoxGeometry(yb - ya - .16, dp - .16, .1); d.translate(X, cy, z0 + za - .02); put('dark', d); const sp = new THREE.BoxGeometry(.12, dp, 3); sp.translate(X, cy, z0 + za + 1.4); put('eng', sp);
      for (const k of [-1, 1]) { const nx = X + k * (yb - ya) / 4, n = lathe([[.5, 0], [.62, .15], [.6, 1.1]]); n.translate(nx, cy, z0 + zb - .1); put('hot', n); const c = lathe([[.5, .2], [.02, .25]], 16); c.translate(nx, cy, z0 + zb); put('dark', c); ends.push([nx, cy, z0 + zb + 1]); } } }
  for (const y of ex) for (const sg of [1, -1]) {
    const w = W.at(y), R = D / 2, l = s.e.l, ez = w.z - l * (s.e.fwd || (s.nose === 'a380' ? .8 : .5)), ey = max(w.y - R * (s.e.drop || (s.e.flat ? .98 : 1.22)), R * (s.e.flat ? .93 : 1) + .48), X = y * sg;
    const rv = !low && !(s.nose === 'a380' && y === s.e.y2) ? sleeve : bags; /* A380: only the inner engines reverse */ const pl = (g, m, B) => { if (s.e.flat) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) * .88); g.computeVertexNormals(); } g.translate(X, ey, ez); put(m, g, B); };
    pl(lathe([[R * .8, .28], [R * .86, .06], [R * .93, 0], [R * .99, .07], [R * 1.02, .3]].map(([a, b]) => [a, b])), 'metal');
    const cowl = (p, v0) => { const g = lathe(p), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setY(i, v0 + u.getY(i) / 2); return g; }, cm = L.nac ? 'nac' : 'eng';
    pl(cowl([[R * 1.02, .3], [R * 1.1, l * .25], [R * 1.1, l * .45]], 0), cm); pl(cowl([[R * 1.1, l * .45], [R * 1.0, l * .72], [R * .86, l * .82]], .5), cm, rv);
    if (rv === sleeve) { pl(lathe([[R * .9, l * .45], [R * 1.1, l * .45]]), 'dark', sleeve); pl(lathe(Array.from({ length: 13 }, (_, i) => [R * (i % 2 ? .97 : .88), l * (.44 + i * .019)])), 'hot'); } // reverser: this cowl slides aft and uncovers the cascade vanes
    if (s.e.chev) { const N = 18, P = [], I = []; for (let i = 0; i < N; i++) { const a = i / N * 2 * PI, b = (i + 1) / N * 2 * PI, m = (a + b) / 2, r = R * .86; P.push(cos(a) * r, sin(a) * r, l * .82, cos(b) * r, sin(b) * r, l * .82, cos(m) * r * .97, sin(m) * r * .97, l * .82 + R * .22); const k = i * 3; I.push(k, k + 1, k + 2, k, k + 2, k + 1); } pl(geo(P, I), 'eng', rv); }
    pl(lathe([[R * .8, l * .26], [R * .8, .28]]), 'dark'); pl(lathe([[R * .84, l * .8], [R * .62, l * .55]]), 'dark');
    pl(lathe([[R * .62, l * .6], [R * .6, l * .85], [R * .42, l * 1.05]]), 'hot'); pl(lathe([[R * .36, l * .9], [R * .3, l * 1.08], [.02, l * 1.3]], 16), 'hot');
    const fan = new THREE.Mesh(new THREE.CircleGeometry(R * .81, 28), M.fan); fan.rotation.y = PI; const fg = new THREE.Group(); fg.position.set(X, ey, ez + l * .2); fg.add(fan); root.add(fg); fans.push(fan); ends.push([X, ey, ez + l]);
    const py = new THREE.BoxGeometry(R * .28, 1, w.c * .62 + l * .35, 1, 1, 4), p = py.attributes.position; const top = w.y - .03 * w.c, bot = ey + R * .8; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) > 0 ? top + .12 : bot); py.translate(X, 0, w.z + w.c * .12); py.computeVertexNormals(); put('eng', py);
  }
  // flaps (slide aft + droop), spoilers, flap-track fairings
  const flaps = [], spoilers = [], pan = (ya, yb, cf, back, m) => { const A = W.at(ya), B = W.at(yb), out = []; for (const sg of [1, -1]) { const ca = A.c * cf, cb = B.c * cf, za = A.z + A.c * back, zb = B.z + B.c * back; const g0 = loft([{ x: 0, y: 0, z: 0, c: ca, t: .12 }, { x: yb - ya, y: B.y - A.y, z: zb - za, c: cb, t: .12 }]); const g = sg > 0 ? g0 : mirrorX(g0); const me = new THREE.Mesh(g, m); const grp = new THREE.Group(); grp.position.set(sg * ya, A.y, za); grp.add(me); grp.userData = { c: ca, y: A.y, z: za, ax: new THREE.Vector3(sg * (yb - ya), B.y - A.y, zb - za).normalize().multiplyScalar(sg) }; root.add(grp); out.push(grp); } return out; };
  if (!s.delta) flaps.push(...pan(s.fw * .52, W.kinkY * .97, .2, .775, M.wing), ...pan(W.kinkY * 1.03, W.h * .7, .24, .735, M.wing));
  if (!s.delta) spoilers.push(...pan(s.fw * .62, W.kinkY * .94, .1, .66, M.wing), ...pan(W.kinkY * 1.06, W.h * .66, .12, .62, M.wing)); for (const q of spoilers) { q.children[0].scale.y = .25; q.userData.up = true; }
  if (!s.delta) for (const t of big ? [.2, .34, .5, .66] : [.3, .48, .64]) { const w = W.at(W.h * t); for (const sg of [1, -1]) { const g = new THREE.SphereGeometry(1, 10, 8); g.scale(.2 * (big ? 1.5 : 1), .24 * (big ? 1.6 : 1), w.c * .26 + (big ? .8 : .4)); g.translate(sg * w.x, w.y - w.c * .055, w.z + w.c * .86); put('wing', g); } }
  // landing gear
  const gears = [], wheels = [], wheel = (r, w) => { const g = new THREE.CylinderGeometry(r, r, w, 20); g.rotateZ(PI / 2); return g; }, hubG = (r, w) => { const g = new THREE.CylinderGeometry(r * .5, r * .5, w * 1.04, 12); g.rotateZ(PI / 2); return g; };
  const leg = (x, z, top, r, n, axles, side) => { const g = new THREE.Group(); g.position.set(x, top, z); const st = [], ty = [], hb = [], h = top - r; const c = new THREE.CylinderGeometry(r * .26, r * .22, h, 10); c.translate(0, -h / 2, 0); st.push(c); const br = new THREE.CylinderGeometry(r * .13, r * .13, h * .8, 8); br.rotateX(.55); br.translate(0, -h * .4, h * .22); st.push(br); const w = r * .62; axles.forEach(a => { for (const k of n === 2 ? [-1, 1] : [0]) { const q = wheel(r, w); q.translate(k * w * .85, -h, a); ty.push(q); const q2 = hubG(r, w); q2.translate(k * w * .85, -h, a); hb.push(q2); } }); if (axles.length > 1) { const b = new THREE.BoxGeometry(r * .3, r * .35, axles.at(-1) - axles[0]); b.translate(0, -h, 0); st.push(b); }
    g.add(new THREE.Mesh(mergeGeometries(st), M.strut), new THREE.Mesh(mergeGeometries(ty), M.tyre), new THREE.Mesh(mergeGeometries(hb), M.metal)); g.userData = { side, top }; root.add(g); gears.push(g); return g; };
  const r = s.nose === 'a380' ? .7 : big ? .67 : .56, track = s.track || (s.nose === 'a380') ? s.track || 6.2 : s.hump ? 5.5 : big ? 5.3 : s.nose === 'boeing' ? 2.86 : 3.8, nw = W.at(track);
  if (s.axles) for (const q of [1, -1]) leg(track * q, 0, gearH + 1.4, r, 2, Array.from({ length: s.axles }, (_, i) => (i - (s.axles - 1) / 2) * 1.75), q); /* a row of twin wheels along each side of the hull */
  else if (s.gear === 2) for (const q of [1, -1]) leg(track * q, 0, nw.y, r, 2, [0], q);
  else if (s.gear === 2.5) for (const q of [1, -1]) leg(track * q, 0, nw.y, r, 2, [-.95, .95], q);
  else if (s.gear === 3) for (const q of [1, -1]) leg(track * q, 0, nw.y, r, 2, [-1.5, 0, 1.5], q);
  else for (const q of [1, -1]) { leg(track * q, -1.4, nw.y, r, 2, [-.9, .9], q); leg((s.hump ? 1.95 : 2.6) * q, 1.9, gearH + 1, r, 2, s.hump ? [-.75, .75] : [-1.6, 0, 1.6], q); }
  const noseLeg = leg(0, -wb, gearH + .5, big ? .52 : .36, 2, [0], 0);
  // lights
  const lights = {}, glow = (c, x, y, z, sz) => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); q.position.set(x, y, z); q.scale.setScalar(sz); root.add(q); return q; };
  const tp = W.sec.at(-1);
  if (!low) { lights.nav = [glow('#ff2020', -tp.x, tp.y, tp.z, 1.4), glow('#20ff40', tp.x, tp.y, tp.z, 1.4), glow('#ffffff', 0, yc + s.fh * (s.nose === 'a380' ? .29 : .4), L0, 1.2)]; lights.strobe = [glow('#ffffff', -tp.x, tp.y, tp.z + .8, 7), glow('#ffffff', tp.x, tp.y, tp.z + .8, 7)]; lights.beacon = [glow('#ff2010', 0, yc + s.fh * .53, zLE + 4, 3.6), glow('#ff2010', 0, gearH - .15, zLE + 4, 3.6)]; lights.land = [glow('#fff6dd', s.fw * .7, yw + .1, W.at(s.fw * .7).z - .1, 3.2), glow('#fff6dd', -s.fw * .7, yw + .1, W.at(s.fw * .7).z - .1, 3.2)]; }
  for (const [k, l] of Object.entries(bags)) { const m = new THREE.Mesh(mergeGeometries(l), M[k]); m.castShadow = true; m.receiveShadow = !low; root.add(m); }
  const slv = new THREE.Group(); root.add(slv); for (const [k, l] of Object.entries(sleeve)) slv.add(new THREE.Mesh(mergeGeometries(l), M[k]));
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  if (low) for (const q of spoilers) root.remove(q);
  const qx = new THREE.Quaternion(), st = { flap: 0, sp: 0, gear: 1, rev: 0 };
  root.userData = {
    spec: s, eye: s.eye ? new THREE.Vector3(-.5, yk + s.eye[0], z0 + s.eye[1]) : new THREE.Vector3(-s.fw * .14, yc + (s.hump ? 3.85 : s.fh * (s.nose === 'a380' ? .1 : .23)), z0 + (s.hump ? 6.3 : s.fw * .72)), tail: L0, z0, yc, halfSpan: s.span / 2, tailTop: s.H, tipY: tp.y, tipZ: tp.z, engines: ends, wingEye: new THREE.Vector3(-s.fw * .5 - .35, yc + s.fh * .14, zLE + W.root * 1.12),
    strike: Math.atan2(yc - s.fh * .42, L0 * .82), M,
    animate(dt, a) {
      for (const f of fans) f.rotation.z += dt * (4 + a.n1 * 60);
      st.flap += clamp(a.flap - st.flap, -dt * .08, dt * .08); st.sp += clamp(a.spoiler - st.sp, -dt * 1.6, dt * 1.6); st.gear += clamp(a.gear - st.gear, -dt * .16, dt * .16);
      st.rev += clamp((a.rev || 0) - st.rev, -dt * .5, dt * .5); slv.position.z = st.rev * s.e.l * .2;
      for (const f of flaps) { const u = f.userData; f.quaternion.setFromAxisAngle(u.ax, st.flap * .62); f.position.z = u.z + u.c * .62 * min(1, st.flap * 2.2); f.position.y = u.y - u.c * .22 * st.flap; f.visible = st.flap > .01; }
      for (const f of spoilers) { f.visible = st.sp > .02; f.quaternion.setFromAxisAngle(f.userData.ax, -st.sp * .85); f.position.y = f.userData.y + .06 * f.userData.c; }
      for (const g of gears) { const k = smooth(st.gear); g.visible = k > .02; if (g.userData.side) g.rotation.z = -g.userData.side * (1 - k) * 1.45; else g.rotation.x = -(1 - k) * 1.5; g.scale.setScalar(.35 + .65 * k); }
      noseLeg.rotation.y = -(a.steer || 0) * .9;
      if (lights.strobe) { const t = a.time % 1.3; const on = a.lights; lights.strobe.forEach(q => (q.visible = on && (t < .05 || (t > .14 && t < .19)))); lights.beacon.forEach(q => (q.visible = a.n1 > .05 && (a.time % 1.05) < .12)); lights.land.forEach(q => (q.visible = a.land)); }
    }, gearNow: () => st.gear, flapNow: () => st.flap, set(a) { st.flap = a.flap; st.gear = a.gear; st.sp = a.spoiler; st.rev = a.rev || 0; } };
  root.userData.animate(0, { n1: 0, flap: 0, spoiler: 0, gear: 1, time: 0, lights: false, land: false });
  return root;
}
let gt; export function glowTex() { if (gt) return gt; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(.18, 'rgba(255,255,255,.75)'); q.addColorStop(.5, 'rgba(255,255,255,.14)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); return (gt = new THREE.CanvasTexture(c)); }

/** One merged mesh per material for parked traffic. */
export function buildParked(s, liv) { const a = buildAircraft(s, liv, { low: true }); a.updateMatrixWorld(true); const by = new Map(); a.traverse(o => { if (!o.isMesh || !o.visible) return; let p = o, v = true; while (p) { v &&= p.visible; p = p.parent; } if (!v) return; const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld); (by.get(o.material) || by.set(o.material, []).get(o.material)).push(g); }); const G = new THREE.Group(); for (const [m, l] of by) { const q = new THREE.Mesh(mergeGeometries(l), m); q.castShadow = true; G.add(q); } return G; }
