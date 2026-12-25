// Converts raw OSM extracts into the compact files the game loads.
// Usage: node tools/build-data.mjs <cacheDir> <outDir>
// Output coordinates are decimetres (x east, z south) from the airport / city centre.
import fs from 'node:fs';
import path from 'node:path';
import { AIRPORTS, NEXT, CITIES, kxOf } from './places.mjs';
const [, , IN, OUT] = process.argv;
const KY = 110574;
const load = n => { try { return JSON.parse(fs.readFileSync(path.join(IN, n + '.json'))).elements; } catch { return null; } };
const hyp = Math.hypot, r1 = v => Math.round(v * 10);
const proj = c => p => [(p.lon - c.lon) * kxOf(c.lat), -(p.lat - c.lat) * KY];
const key = p => Math.round(p[0] * 20) + ',' + Math.round(p[1] * 20);
const area = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const inside = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
function segNear(a, b, x, z) { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz || 1e-9; const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)); const px = a[0] + dx * t, pz = a[1] + dz * t; return { t, px, pz, d: hyp(x - px, z - pz) }; }
function polyNear(P, x, z) { let b = { d: 1e9 }; for (let i = 0; i < P.length; i++) { const s = segNear(P[i], P[(i + 1) % P.length], x, z); if (s.d < b.d) b = s; } return b; }
const strip = P => (P.length > 1 && key(P[0]) === key(P.at(-1)) ? P.slice(0, -1) : P);
function simplify(P, tol) { if (P.length < 4) return P; const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]]; while (st.length) { const [a, b] = st.pop(); let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const d = segNear(P[a], P[b], P[i][0], P[i][1]).d; if (d > m) { m = d; k = i; } } if (m > tol) { keep[k] = 1; st.push([a, k], [k, b]); } } return P.filter((_, i) => keep[i]); }
function rings(e, pr) { // outer rings of a way or multipolygon
  if (e.type === 'way') return e.geometry ? [strip(e.geometry.map(pr))] : [];
  const parts = (e.members || []).filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => m.geometry.map(pr)); const out = [];
  while (parts.length) { let c = parts.shift(), go = true; while (go && key(c[0]) !== key(c.at(-1))) { go = false; for (let i = 0; i < parts.length; i++) { const q = parts[i]; if (key(q[0]) === key(c.at(-1))) c = c.concat(q.slice(1)); else if (key(q.at(-1)) === key(c.at(-1))) c = c.concat(q.slice(0, -1).reverse()); else continue; parts.splice(i, 1); go = true; break; } } if (c.length > 3) out.push(strip(c)); }
  return out;
}
function obb(P) { let best = null; for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length], a = Math.atan2(q[1] - P[i][1], q[0] - P[i][0]), c = Math.cos(a), s = Math.sin(a); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of P) { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); } const A = (x1 - x0) * (y1 - y0); if (!best || A < best.A) { const u = (x0 + x1) / 2, v = (y0 + y1) / 2; best = { A, x: u * c - v * s, z: u * s + v * c, w: x1 - x0, l: y1 - y0, a }; } } return best; }
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
function bheight(t, A, b, dense) {
  if (num(t.height)) return num(t.height); if (num(t['building:levels'])) return num(t['building:levels']) * 3.4 + 1.5;
  const h = hash(b.x, b.z); if (/apartment|hotel|office/.test(t.building)) return 25 + h * 45;
  if (/house|terrace|residential|detached|semi|bungalow/.test(t.building) || A < 260) return 5 + h * 4;
  if (/industrial|warehouse|hangar|retail/.test(t.building)) return 9 + h * 5;
  return dense && A > 500 && A < 3500 ? 10 + h * h * 60 : 7 + h * 8;
}
const boxes = (els, pr, max, dense) => { const L = []; for (const e of els || []) for (const P of rings(e, pr)) { if (P.length < 3) continue; const A = Math.abs(area(P)); if (A < 60) continue; const b = obb(P), h = bheight(e.tags, A, b, dense), f = Math.sqrt(Math.min(1, A / b.A)); L.push({ s: A * h, v: [r1(b.x), r1(b.z), r1(b.w * f), r1(b.l * f), Math.round(b.a * 100), Math.round(h)], x: b.x, z: b.z }); } return L.sort((a, b) => b.s - a.s).slice(0, max); };

const ONLY = process.argv[4]?.split(','); // optional: rebuild just these airports, e.g. PKG,RDN
for (const [iata, A] of Object.entries({ ...AIRPORTS, ...NEXT })) {
  if (ONLY && !ONLY.includes(iata)) continue;
  const els = load('ap_' + iata); if (!els) { console.log('missing', iata); continue; }
  const pr = proj(A), of = k => els.filter(e => e.tags.aeroway === k);
  // --- runways ---
  const rw = {}, disp = [];
  for (const e of of('runway')) { if (!e.geometry) continue; const P = e.geometry.map(pr); if (e.tags.runway === 'displaced threshold') { disp.push(P); continue; } const L = hyp(P[0][0] - P.at(-1)[0], P[0][1] - P.at(-1)[1]); if (!e.tags.ref || L < 300) continue; const o = rw[e.tags.ref]; if (!o) rw[e.tags.ref] = { L, P, w: num(e.tags.width) || 45 }; else { let best = [0]; const Q = [o.P[0], o.P.at(-1), P[0], P.at(-1)]; for (const a of Q) for (const b of Q) { const d = hyp(a[0] - b[0], a[1] - b[1]); if (d > best[0]) best = [d, a, b]; } o.L = best[0]; o.P = [best[1], best[2]]; o.w = Math.max(o.w, num(e.tags.width)); } }
  for (const k in rw) if (rw[k].L < 600 || A.skip?.includes(k)) delete rw[k]; /* skip: a neighbouring airfield's runway caught in the same area */ // stubs and leftovers mapped as runways (Don Mueang 10/28, 415 m); the shortest real strip here is 732 m
  const runways = Object.entries(rw).map(([ref, r]) => {
    let a = r.P[0], b = r.P.at(-1); const [n1, n2] = ref.split('/'); let brg = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI + 360) % 360; const want = parseInt(n1) * 10;
    if (Math.abs(((brg - want + 540) % 360) - 180) > 90) [a, b] = [b, a];
    const d = [0, 0]; for (const D of disp) for (const [k, E] of [[0, a], [1, b]]) if (Math.min(hyp(D[0][0] - E[0], D[0][1] - E[1]), hyp(D.at(-1)[0] - E[0], D.at(-1)[1] - E[1])) < 8) d[k] = hyp(D[0][0] - D.at(-1)[0], D[0][1] - D.at(-1)[1]);
    const u = [(b[0] - a[0]) / r.L, (b[1] - a[1]) / r.L]; // include displaced sections in the paved strip
    a = [a[0] - u[0] * d[0], a[1] - u[1] * d[0]]; b = [b[0] + u[0] * d[1], b[1] + u[1] * d[1]];
    return { ids: [n1, n2], a, b, w: Math.round(r.w), d };
  });
  // --- taxi graph ---
  const nodes = [], idx = new Map(), edges = [];
  const nid = p => { const k = key(p); if (!idx.has(k)) { idx.set(k, nodes.length); nodes.push(p); } return idx.get(k); };
  const names = [''], nameId = n => { let i = names.indexOf(n || ''); if (i < 0) i = names.push(n) - 1; return i; };
  const dfW = ['MKZ', 'IPH', 'AOR'].includes(iata) ? 18 : 23;
  const addWay = (P, type, w, ref) => { for (let i = 1; i < P.length; i++) { const a = nid(P[i - 1]), b = nid(P[i]); if (a !== b) edges.push([a, b, type, w, nameId(ref)]); } };
  for (const e of [...of('taxiway'), ...of('taxilane')]) if (e.geometry && e.type === 'way') addWay(e.geometry.map(pr), 0, Math.min(40, num(e.tags.width) || dfW), e.tags.ref);
  const parkW = of('parking_position').filter(e => e.type === 'way' && e.geometry).map(e => ({ P: e.geometry.map(pr), t: e.tags }));
  for (const p of parkW) addWay(p.P, 1, 0, '');
  for (const e of of('runway')) if (e.geometry && e.tags.ref && rw[e.tags.ref]) addWay(e.geometry.map(pr), 2, 0, '');
  const splitNear = (x, z, maxD, filt) => { let b = null; edges.forEach((e, i) => { if (filt && !filt(e)) return; const s = segNear(nodes[e[0]], nodes[e[1]], x, z); if (s.d < maxD && (!b || s.d < b.d)) b = { ...s, i }; }); if (!b) return -1; const e = edges[b.i], n = nid([b.px, b.pz]); if (n !== e[0] && n !== e[1]) { edges[b.i] = [e[0], n, e[2], e[3], e[4]]; edges.push([n, e[1], e[2], e[3], e[4]]); } return n; };
  // --- terminals, aprons ---
  const terms = [], aprons = [], hangars = [];
  for (const e of of('terminal')) for (const P of rings(e, pr)) if (Math.abs(area(P)) > 250) terms.push({ n: e.tags['name:en'] || e.tags.name || '', P: simplify(P, .5), h: num(e.tags.height) || (num(e.tags['building:levels']) ? num(e.tags['building:levels']) * 6 : 0) });
  for (const e of of('apron')) for (const P of rings(e, pr)) if (P.length > 2) aprons.push(simplify(P, .4));
  for (const e of of('hangar')) for (const P of rings(e, pr)) hangars.push({ P: simplify(P, .5), h: 18 });
  // --- stands ---
  const deg = new Array(nodes.length).fill(0); for (const e of edges) { deg[e[0]]++; deg[e[1]]++; }
  const tdist = p => Math.min(1e9, ...terms.map(t => (inside(t.P, ...p) ? 0 : polyNear(t.P, ...p).d)));
  const labels = [...of('parking_position').filter(e => e.type === 'node'), ...of('gate').filter(e => e.type === 'node')].map(e => ({ g: e.tags.aeroway === 'gate', p: pr(e), n: e.tags.ref || e.tags.name || '' }));
  let stands = [];
  for (const { P, t } of parkW) {
    const a = nid(P[0]), b = nid(P.at(-1)); let end = null; if (deg[a] === 1 && deg[b] > 1) end = 0; else if (deg[b] === 1 && deg[a] > 1) end = 1; else end = tdist(P[0]) < tdist(P.at(-1)) ? 0 : 1; if (deg[a] > 1 && deg[b] > 1 && tdist(P[end ? P.length - 1 : 0]) > 90) continue;
    const Q = end ? P : [...P].reverse(), e = Q.at(-1); let k = Q.length - 2; while (k > 0 && hyp(e[0] - Q[k][0], e[1] - Q[k][1]) < 6) k--;
    stands.push({ p: e, h: Math.atan2(e[0] - Q[k][0], -(e[1] - Q[k][1])), n: t.ref || t.name || '', node: end ? b : a });
  }
  const wallHead = (x, z) => { let b = { d: 1e9 }; for (const t of terms) { const s = polyNear(t.P, x, z); if (s.d < b.d) b = s; } return b.d < 1e9 ? Math.atan2(b.px - x, -(b.pz - z)) : 0; };
  for (const l of labels.filter(l => !l.g)) {
    let near = null; for (const s of stands) { const d = hyp(s.p[0] - l.p[0], s.p[1] - l.p[1]); if (d < 45 && (!near || d < near.d) && !s.n) near = { d, s }; } if (near) { near.s.n = l.n; continue; }
    if (stands.some(s => hyp(s.p[0] - l.p[0], s.p[1] - l.p[1]) < 20)) continue;
    const k = idx.get(key(l.p)); let h = wallHead(...l.p); if (k !== undefined) { const e = edges.find(e => e[0] === k || e[1] === k); if (e && deg[k] === 1) { const o = nodes[e[0] === k ? e[1] : e[0]]; h = Math.atan2(l.p[0] - o[0], -(l.p[1] - o[1])); } }
    stands.push({ p: l.p, h, n: l.n, node: k ?? -1 });
  }
  const bridges = of('jet_bridge').filter(e => e.geometry).map(e => { let P = e.geometry.map(pr); if (tdist(P[0]) > tdist(P.at(-1))) P.reverse(); return P; });
  if (stands.filter(s => tdist(s.p) < 80).length < Math.min(3, bridges.length)) for (const P of bridges) {
    const e = P.at(-1); let best = null; for (const t of terms) { const s = polyNear(t.P, ...e); if (!best || s.d < best.d) best = s; } if (!best) continue;
    const h = Math.atan2(best.px - e[0], -(best.pz - e[1])), p = [e[0] + Math.cos(h) * 4 + Math.sin(h) * 1, e[1] + Math.sin(h) * 4 - Math.cos(h) * 1]; if (stands.some(s => hyp(s.p[0] - p[0], s.p[1] - p[1]) < 18)) continue; stands.push({ p, h, n: '', node: -1 });
  }
  // no stands mapped at all: park on the real apron, nose to the terminal
  if (stands.every(s => runways.some(r => segNear(r.a, r.b, ...s.p).d <= 90))) stands = [];
  let rwGap = 90; if (!stands.length) for (const gap of [92, 44]) { // island strips have aprons right beside the runway
    if (stands.length) break; rwGap = gap - 2; const C = []; for (const P of aprons) { const xs = P.map(p => p[0]), zs = P.map(p => p[1]); for (let x = Math.min(...xs); x < Math.max(...xs); x += 4) for (let z = Math.min(...zs); z < Math.max(...zs); z += 4) { if (!inside(P, x, z) || runways.some(r => segNear(r.a, r.b, x, z).d < gap)) continue; const t = tdist([x, z]), e = polyNear(P, x, z).d; if (t > 22 && t < 160) C.push({ x, z, s: Math.abs(t - 38) + Math.max(0, 20 - e) * 3 }); } }
    C.sort((a, b) => a.s - b.s); for (const c of C) { if (stands.length >= 6 || c.s > 90) break; if (stands.every(s => hyp(s.p[0] - c.x, s.p[1] - c.z) > 42)) stands.push({ p: [c.x, c.z], h: wallHead(c.x, c.z), n: '', node: -1 }); }
    stands.sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]).forEach((s, i) => (s.n = String(i + 1)));
  }
  for (const s of stands) if (!s.n) { let b = null; for (const l of labels) { const d = hyp(l.p[0] - s.p[0], l.p[1] - s.p[1]); if (d < 60 && (!b || d < b.d) && !stands.some(o => o.n === l.n)) b = { d, l }; } if (b) s.n = b.l.n; }
  { const seen = new Set(); let k = 1; stands = stands.filter(s => runways.every(r => segNear(r.a, r.b, ...s.p).d > rwGap)); for (const s of stands) { if (!s.n) { while (seen.has('R' + k) || stands.some(o => o.n === 'R' + k)) k++; s.n = 'R' + k; } let n = s.n, j = 2; while (seen.has(n)) n = s.n + '-' + j++; s.n = n; seen.add(n); } }
  for (const s of stands) { if (s.node >= 0 && edges.some(e => (e[0] === s.node || e[1] === s.node))) continue; // connect with a straight lead-in
    const bx = -Math.sin(s.h), bz = Math.cos(s.h); let hit = null; for (const e of edges) { if (e[2] !== 0) continue; const a = nodes[e[0]], b = nodes[e[1]], dx = b[0] - a[0], dz = b[1] - a[1], D = bx * -dz + dx * bz; if (Math.abs(D) < 1e-6) continue; const ox = a[0] - s.p[0], oz = a[1] - s.p[1], t = (ox * -dz + dx * oz) / D, u = (bx * oz - bz * ox) / D; if (t > 35 && t < 400 && u >= 0 && u <= 1 && (!hit || t < hit)) hit = t; }
    const n = nid(s.p); s.node = n; const j = hit ? splitNear(s.p[0] + bx * hit, s.p[1] + bz * hit, 3, e => e[2] === 0) : splitNear(...s.p, 700, e => e[2] === 0); if (j >= 0 && j !== n) edges.push([n, j, 1, 0, 0]); }
  // bridge tiny gaps between taxi network components (mapping glitches)
  const comp = () => { const c = nodes.map((_, i) => i), f = i => { while (c[i] !== i) i = c[i] = c[c[i]]; return i; }; for (const e of edges) c[f(e[0])] = f(e[1]); return nodes.map((_, i) => f(i)); };
  { /* a stand drawn with its own short line that touches no taxiway (Toronto): join the line's far end to the nearest taxiway */ const c0 = comp(), has0 = new Set(edges.filter(e => e[2] === 0).map(e => c0[e[0]])); for (const s of stands) { if (has0.has(c0[s.node])) continue; let q = s.node, far = 0; nodes.forEach((p, i) => { if (c0[i] !== c0[s.node]) return; const d = hyp(p[0] - s.p[0], p[1] - s.p[1]); if (d > far) { far = d; q = i; } }); const j = splitNear(...nodes[q], 700, e => e[2] === 0); if (j >= 0 && j !== q) edges.push([q, j, 1, 0, 0]); } }
  for (let it = 0; it < 80; it++) { const c = comp(), cnt = {}; c.forEach(v => (cnt[v] = (cnt[v] || 0) + 1)); const main = +Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0]; let best = null; nodes.forEach((p, i) => { if (c[i] === main) return; for (const e of edges) { if (c[e[0]] !== main || e[2] === 1) continue; const s = segNear(nodes[e[0]], nodes[e[1]], ...p); if (s.d < 120 && (!best || s.d < best.d)) best = { d: s.d, i, x: s.px, z: s.pz, e }; } }); if (!best) break; const j = splitNear(best.x, best.z, 1, e => e === best.e); if (j < 0) break; edges.push([best.i, j, 0, dfW, 0]); }
  for (const s of stands) { s.c = Math.min(99, ...stands.filter(o => o !== s).map(o => hyp(o.p[0] - s.p[0], o.p[1] - s.p[1])), Math.max(30, tdist(s.p) + 25)); s.t = tdist(s.p) < (A.tgap || 60) ? 1 : 0; /* tgap: airports whose gates stand further off the building */ }
  const holds = of('holding_position').filter(e => e.type === 'node' && /runway|ILS/i.test(e.tags['holding_position:type'] || 'runway')).map(pr);
  // --- control tower ---
  const tw = els.filter(e => (e.tags.aeroway === 'tower' || (e.tags.man_made === 'tower' && /control|ATC|traffic/i.test(JSON.stringify(e.tags))))).map(e => { const P = e.type === 'node' ? [pr(e)] : e.geometry.map(pr); return [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length, num(e.tags.height)]; });
  const towers = []; for (const t of tw) { const o = towers.find(o => hyp(o[0] - t[0], o[1] - t[1]) < 60); if (o) o[2] = Math.max(o[2], t[2]); else towers.push(t); }
  // --- surrounding buildings (skip terminals / hangars already exported) ---
  const bl = boxes(load('bl_' + iata), pr, iata === 'KUL' ? 1300 : 2200, false).filter(b => !terms.some(t => inside(t.P, b.x, b.z)) && !hangars.some(t => inside(t.P, b.x, b.z)) && !towers.some(t => hyp(t[0] - b.x, t[1] - b.z) < 25) && runways.every(r => segNear(r.a, r.b, b.x, b.z).d > 80)).map(b => b.v);
  // --- water mask: exact shoreline, so runway ends that meet the sea really do ---
  const wt = load('wt_' + iata) || [], coast = [], lakes = [];
  for (const e of wt) { if (e.tags?.natural === 'coastline' && e.geometry) coast.push(e.geometry.map(pr)); else for (const P of rings(e, pr)) if (Math.abs(area(P)) > 900 && P.length > 2) lakes.push(simplify(P, 3)); }
  const R = A.r + 4500, cell = 30, N = Math.ceil(2 * R / cell); let mask = null;
  if (coast.length || lakes.length) {
    const segs = []; for (const C of coast) for (let i = 1; i < C.length; i++) segs.push([C[i - 1], C[i]]);
    const g = new Map(), B = 600; segs.forEach(s => { for (let i = Math.floor(Math.min(s[0][0], s[1][0]) / B); i <= Math.floor(Math.max(s[0][0], s[1][0]) / B); i++) for (let j = Math.floor(Math.min(s[0][1], s[1][1]) / B); j <= Math.floor(Math.max(s[0][1], s[1][1]) / B); j++) { const k = i + ',' + j; (g.get(k) || g.set(k, []).get(k)).push(s); } });
    const cells = new Uint8Array(N * N); const LB = lakes.map(P => ({ P, x0: Math.min(...P.map(p => p[0])), x1: Math.max(...P.map(p => p[0])), z0: Math.min(...P.map(p => p[1])), z1: Math.max(...P.map(p => p[1])) }));
    const side = (x, z) => { let b = null; const bi = Math.floor(x / B), bj = Math.floor(z / B); for (let q = 0; q < 40; q++) { if (b && b.d < (q - 1) * B) break; for (let i = -q; i <= q; i++) for (let j = -q; j <= q; j++) { if (Math.max(Math.abs(i), Math.abs(j)) !== q) continue; for (const s of g.get((bi + i) + ',' + (bj + j)) || []) { const n = segNear(s[0], s[1], x, z), dx = s[1][0] - s[0][0], dz = s[1][1] - s[0][1], cr = (dx * (z - s[0][1]) - dz * (x - s[0][0])) / (hyp(dx, dz) || 1); if (!b || n.d < b.d - 1e-6 || (n.d < b.d + 1e-6 && Math.abs(cr) > Math.abs(b.cr))) b = { d: n.d, cr }; } } } return b && b.cr > 0; };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = -R + (i + .5) * cell, z = -R + (j + .5) * cell; let w = segs.length && side(x, z) ? 1 : 0; if (!w) for (const l of LB) if (x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1 && inside(l.P, x, z)) { w = 2; break; } cells[j * N + i] = w; }
    // taxiways and runways on bridges or causeways over the sea (Macau) stand on land, not water
    for (const [ea, eb, , ew] of edges) { const p = nodes[ea], q = nodes[eb], rad = (ew || 23) / 2 + 24, c = v => Math.max(0, Math.min(N - 1, Math.floor((v + R) / cell))); for (let j = c(Math.min(p[1], q[1]) - rad); j <= c(Math.max(p[1], q[1]) + rad); j++) for (let i = c(Math.min(p[0], q[0]) - rad); i <= c(Math.max(p[0], q[0]) + rad); i++) if (cells[j * N + i] && segNear(p, q, -R + (i + .5) * cell, -R + (j + .5) * cell).d < rad) cells[j * N + i] = 0; }
    const rle = []; let v = cells[0], n = 0; for (const c of cells) { if (c === v) n++; else { rle.push(v, n); v = c; n = 1; } } rle.push(v, n); mask = { n: N, c: cell, r: R, d: rle };
  }
  const flat = P => P.flatMap(p => [r1(p[0]), r1(p[1])]);
  const out = { iata, lat: A.lat, lon: A.lon,
    rw: runways.map(r => ({ ids: r.ids, a: r.a.map(r1), b: r.b.map(r1), w: r.w, d: r.d.map(Math.round) })),
    nodes: flat(nodes), edges: edges.flat(), names, stands: stands.map(s => [s.n, r1(s.p[0]), r1(s.p[1]), Math.round(s.h * 1000), s.node, Math.round(s.c), s.t]),
    aprons: aprons.map(flat), terms: terms.map(t => ({ n: t.n, h: t.h, p: flat(t.P) })), hangars: hangars.map(t => ({ h: t.h, p: flat(t.P) })), bridges: bridges.map(flat), towers: towers.map(t => [r1(t[0]), r1(t[1]), Math.round(t[2])]), holds: flat(holds), bl: bl.flat(), lakes: lakes.filter(P => Math.abs(area(P)) > 1500).map(flat), mask };
  const js = JSON.stringify(out); fs.writeFileSync(path.join(OUT, iata + '.json'), js);
  const c = comp(), mainOf = c[idx.get(key(runways[0] ? rw[Object.keys(rw)[0]].P[0] : nodes[0]))];
  console.log(iata, (js.length / 1024 | 0) + 'KB', runways.map(r => r.ids.join('/') + ' ' + Math.round(hyp(r.a[0] - r.b[0], r.a[1] - r.b[1])) + 'x' + r.w + (r.d[0] || r.d[1] ? ' disp ' + r.d.map(Math.round) : '')).join('; '), 'stands', stands.length, 'reach', stands.filter(s => c[s.node] === mainOf).length, 'contact', stands.filter(s => s.t).length, 'terms', terms.length, 'towers', towers.length, 'lakes', lakes.length, 'sea', mask ? (mask.d.reduce((s, v, i, d) => s + (i % 2 && d[i - 1] === 1 ? v : 0), 0) / (mask.n ** 2) * 100 | 0) + '%' : '-');
}
if (ONLY) process.exit(0);
const city = {};
for (const [k, c] of Object.entries(CITIES)) { const e = load('ct_' + k); if (!e) { console.log('missing city', k); continue; } const b = boxes(e, proj(c), k === 'KualaLumpur' ? 6000 : k === 'Singapore' || k === 'GeorgeTown' ? 3500 : 2200, true); city[k] = { lat: c.lat, lon: c.lon, b: b.flatMap(v => v.v) }; }
fs.writeFileSync(path.join(OUT, 'cities.json'), JSON.stringify(city)); console.log('cities', Object.entries(city).map(([k, v]) => k + ':' + v.b.length / 6).join(' '));
