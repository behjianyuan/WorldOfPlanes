// Surroundings of an airport (roads, railways, car parks, forest, oil palm, fuel tanks, pylons) from an Overpass export.
// Usage: node tools/build-extras.mjs <overpass.json> <IATA>   -> data/x/<IATA>.json
// The Overpass query is in tools/extras.overpassql (set the bounding box around the airport first).
// Output coordinates are whole metres (x east, z south) from the airport reference point.
import fs from 'node:fs';
import { AIRPORTS, NEXT } from './places.mjs';
const [, , IN, ID] = process.argv, A = { ...AIRPORTS, ...NEXT }[ID], KX = 111320 * Math.cos(4 * Math.PI / 180), KY = 110574, hyp = Math.hypot;
const els = JSON.parse(fs.readFileSync(IN)).elements, pr = p => [(p.lon - A.lon) * KX, -(p.lat - A.lat) * KY], num = v => (isFinite(parseFloat(v)) ? parseFloat(v) : 0);
const segD = (a, b, p) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l)); return hyp(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };
function simplify(P, tol) { if (P.length < 3) return P; const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]]; while (st.length) { const [a, b] = st.pop(); let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const d = segD(P[a], P[b], P[i]); if (d > m) { m = d; k = i; } } if (m > tol) { keep[k] = 1; st.push([a, k], [k, b]); } } return P.filter((_, i) => keep[i]); }
const key = p => Math.round(p[0] * 4) + ',' + Math.round(p[1] * 4), flat = P => P.flatMap(p => [Math.round(p[0]), Math.round(p[1])]), len = P => P.reduce((s, p, i) => s + (i ? hyp(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0);
const area = P => Math.abs(P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
function rings(e) { if (e.type === 'way') return e.geometry ? [e.geometry.map(pr)] : []; const parts = (e.members || []).filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => m.geometry.map(pr)), out = []; while (parts.length) { let c = parts.shift(), go = true; while (go && key(c[0]) !== key(c.at(-1))) { go = false; for (let i = 0; i < parts.length; i++) { const q = parts[i]; if (key(q[0]) === key(c.at(-1))) c = c.concat(q.slice(1)); else if (key(q.at(-1)) === key(c.at(-1))) c = c.concat(q.slice(0, -1).reverse()); else continue; parts.splice(i, 1); go = true; break; } } if (c.length > 3) out.push(c); } return out; }
const poly = (e, tol, min) => rings(e).map(P => simplify(P, tol)).map(P => (key(P[0]) === key(P.at(-1)) ? P.slice(0, -1) : P)).filter(P => P.length > 2 && area(P) >= min);

// class: 0 motorway/trunk, 1 primary/secondary, 2 tertiary/unclassified/links, 3 residential, 4 service, 5 race track
const CLS = { motorway: 0, trunk: 0, primary: 1, secondary: 1, tertiary: 2, unclassified: 2, motorway_link: 2, trunk_link: 2, primary_link: 2, secondary_link: 2, residential: 3, service: 4, raceway: 5 }, W = [11, 8.5, 6.5, 5.5, 5, 14];
let ways = [];
for (const e of els) { const t = e.tags || {}, c = CLS[t.highway]; if (c === undefined || !e.geometry || t.tunnel || t.area === 'yes' || /parking_aisle|driveway|alley/.test(t.service || '')) continue; const P = e.geometry.map(pr), one = t.oneway === 'yes' || t.highway === 'motorway' || t.junction === 'roundabout'; if (c === 3 && hyp(...P[0]) > 6500) continue;
  ways.push({ c, one, w: Math.round((num(t.lanes) && c < 4 ? Math.min(5, num(t.lanes)) * 3.6 + 1 : W[c]) * 2) / 2, P }); }
// chain through roads into long runs, so traffic can drive along them
for (let go = true; go;) { go = false; const at = new Map(); for (const w of ways) if (w.c < 3 && !w.dead) for (const k of [key(w.P[0]), key(w.P.at(-1))]) at.set(k, (at.get(k) || []).concat(w));
  for (const w of ways) { if (w.c > 2 || w.dead) continue; const k = key(w.P.at(-1)), n = (at.get(k) || []).filter(q => q !== w && !q.dead && q.c === w.c && q.one === w.one && q.w === w.w); if (n.length !== 1 || (at.get(k) || []).length > 2 || len(w.P) > 9000) continue; const q = n[0], fwd = key(q.P[0]) === k; if (!fwd && w.one) continue; w.P = w.P.concat((fwd ? q.P : [...q.P].reverse()).slice(1)); q.dead = true; go = true; } }
const roads = ways.filter(w => !w.dead).map(w => [w.c, w.w, w.one ? 1 : 0, ...flat(simplify(w.P, w.c < 3 ? 1.2 : 2.5))]);
// people mover: monorail ways joined end to end; each point is x, z, level (-1 in a tunnel, 1 on a viaduct, 0 on the ground)
const apm = []; { const W = els.filter(e => e.tags?.railway === 'monorail' && e.geometry).map(e => e.geometry.map(p => [...pr(p), e.tags.tunnel ? -1 : e.tags.bridge ? 1 : 0]));
  while (W.length) { let c = W.shift(); for (let go = true; go;) { go = false; for (let i = 0; i < W.length; i++) { const q = W[i]; if (key(q[0]) === key(c.at(-1))) c = c.concat(q.slice(1)); else if (key(q.at(-1)) === key(c.at(-1))) c = c.concat([...q].reverse().slice(1)); else if (key(q.at(-1)) === key(c[0])) c = q.concat(c.slice(1)); else if (key(q[0]) === key(c[0])) c = [...q].reverse().concat(c.slice(1)); else continue; W.splice(i, 1); go = true; break; } } if (len(c) > 400) apm.push(c.flatMap(p => [Math.round(p[0]), Math.round(p[1]), p[2]])); } }
const rail = els.filter(e => e.tags?.railway && e.tags.railway !== 'monorail' && e.geometry && !e.tags.tunnel).map(e => flat(simplify(e.geometry.map(pr), 1.5)));
const P = f => els.filter(e => f(e.tags || {})), polys = (f, tol, min) => P(f).flatMap(e => poly(e, tol, min)).map(flat);
const out = { roads, rail, apm,
  park: polys(t => t.amenity === 'parking' && !/multi|underground|roof/.test(t.parking || '') && !t.building, 2, 250),
  palm: polys(t => t.landuse === 'orchard' || t.landuse === 'plantation', 6, 4000), wood: polys(t => t.landuse === 'forest' || t.natural === 'wood' || t.natural === 'scrub', 5, 1500),
  tanks: P(t => t.man_made === 'storage_tank').filter(e => e.geometry).map(e => { const Q = e.geometry.map(pr), x = Q.reduce((s, p) => s + p[0], 0) / Q.length, z = Q.reduce((s, p) => s + p[1], 0) / Q.length; return [Math.round(x), Math.round(z), Math.round(Math.max(3, ...Q.map(p => hyp(p[0] - x, p[1] - z)))), Math.round(num(e.tags.height) || 14)]; }),
  stands: polys(t => t.building === 'grandstand', 1.5, 200), pylons: P(t => t.power === 'line').filter(e => e.geometry).map(e => flat(e.geometry.map(pr))) };
fs.mkdirSync('data/x', { recursive: true }); const s = JSON.stringify(out); fs.writeFileSync(`data/x/${ID}.json`, s);
console.log(ID, (s.length / 1024 | 0) + ' KB', Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(', '), 'road km by class', [0, 1, 2, 3, 4, 5].map(c => Math.round(ways.filter(w => !w.dead && w.c === c).reduce((s, w) => s + len(w.P), 0) / 1000)).join('/'));
const ar = k => { let a = 0; for (const p of out[k]) { const Q = []; for (let i = 0; i < p.length; i += 2) Q.push([p[i], p[i + 1]]); a += area(Q); } return (a / 1e6).toFixed(1); }; console.log('km2 palm', ar('palm'), 'wood', ar('wood'), 'park', ar('park'));
