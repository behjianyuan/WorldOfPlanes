// One flat world frame: x = metres east, z = metres south of (4N, 109E). A flat map is only true to scale near one latitude
// (the frame latitude), so the game re-scales x around whichever airports are nearest the plane: see setFrame and main.js reframe().
export const LAT0 = 4, LON0 = 109, KY = 110574; export let KX = 111320 * Math.cos(LAT0 * Math.PI / 180), FRAME = LAT0;
/** Frame latitude for a place. Malaysia, Singapore and Phuket share 4N, as their files were built; further north each half degree has its own. */
export const frameLat = lat => (Math.abs(lat) < 8.5 ? LAT0 : Math.round(lat * 2) / 2);
/** Switches the frame latitude. Returns the factor every world x grows by (z never changes). */
export function setFrame(lat) { const k = 111320 * Math.cos(lat * Math.PI / 180), r = k / KX; KX = k; FRAME = lat; for (const p of Object.values(PORTS)) p.x = toX(p.lon); return r; }
/** The map is flat, so the world is cut open along one line of longitude. LONC is the middle of the map: the cut sits 180 degrees away from it, far from the flight. */
export let LONC = LON0; export function setCentre(lon) { LONC = lon; for (const p of Object.values(PORTS)) p.x = toX(p.lon); }
export const toX = lon => ((((lon - LONC) % 360) + 540) % 360 - 180 + LONC - LON0) * KX, toZ = lat => -(lat - LAT0) * KY, toLon = x => LON0 + x / KX, toLat = z => LAT0 - z / KY;
export const FT = .3048, KT = .514444, NM = 1852, G0 = 9.80665, D2R = Math.PI / 180;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, sstep = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
export const hdgTo = (ax, az, bx, bz) => Math.atan2(bx - ax, -(bz - az));
export function segNear(ax, az, bx, bz, x, z) { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1e-9, t = clamp(((x - ax) * dx + (z - az) * dz) / l, 0, 1), px = ax + dx * t, pz = az + dz * t; return { t, x: px, z: pz, d: Math.hypot(x - px, z - pz) }; }
// Aerodrome reference elevations in feet (AIP).
export const PORTS = {
  KUL: { icao: 'WMKK', name: 'Kuala Lumpur International Airport', city: 'Kuala Lumpur', lat: 2.7456, lon: 101.7072, elev: 69 },
  SIN: { icao: 'WSSS', name: 'Singapore Changi Airport', city: 'Singapore', lat: 1.3592, lon: 103.9894, elev: 22 },
  PEN: { icao: 'WMKP', name: 'Penang International Airport', city: 'Penang', lat: 5.2971, lon: 100.2769, elev: 11 },
  IPH: { icao: 'WMKI', name: 'Sultan Azlan Shah Airport', city: 'Ipoh', lat: 4.5680, lon: 101.0920, elev: 130 },
  AOR: { icao: 'WMKA', name: 'Sultan Abdul Halim Airport', city: 'Alor Setar', lat: 6.1939, lon: 100.4008, elev: 15 },
  LGK: { icao: 'WMKL', name: 'Langkawi International Airport', city: 'Langkawi', lat: 6.3297, lon: 99.7287, elev: 29 },
  KBR: { icao: 'WMKC', name: 'Sultan Ismail Petra Airport', city: 'Kota Bharu', lat: 6.1685, lon: 102.2930, elev: 16 },
  TGG: { icao: 'WMKN', name: 'Sultan Mahmud Airport', city: 'Kuala Terengganu', lat: 5.3826, lon: 103.1030, elev: 21 },
  JHB: { icao: 'WMKJ', name: 'Senai International Airport', city: 'Johor Bahru', lat: 1.6413, lon: 103.6696, elev: 135 },
  MKZ: { icao: 'WMKM', name: 'Melaka International Airport', city: 'Melaka', lat: 2.2656, lon: 102.2528, elev: 35 },
  KCH: { icao: 'WBGG', name: 'Kuching International Airport', city: 'Kuching', lat: 1.4847, lon: 110.3470, elev: 89 },
  BKI: { icao: 'WBKK', name: 'Kota Kinabalu International Airport', city: 'Kota Kinabalu', lat: 5.9372, lon: 116.0512, elev: 10 },
  SZB: { icao: 'WMSA', name: 'Sultan Abdul Aziz Shah Airport', city: 'Subang', lat: 3.1306, lon: 101.5490, elev: 89 },
  PKG: { icao: 'WMPA', name: 'Pangkor Airport', city: 'Pangkor', lat: 4.2447, lon: 100.5533, elev: 19, avoidDep: ['22'] /* rising ground straight ahead */ },
  RDN: { icao: 'WMPR', name: 'Redang Airport', city: 'Redang', lat: 5.7653, lon: 103.0070, elev: 25 },
  KUA: { icao: 'WMKD', name: 'Sultan Ahmad Shah Airport', city: 'Kuantan', lat: 3.7754, lon: 103.2090, elev: 55 },
  SBW: { icao: 'WBGS', name: 'Sibu Airport', city: 'Sibu', lat: 2.2616, lon: 111.9853, elev: 122 },
  BTU: { icao: 'WBGB', name: 'Bintulu Airport', city: 'Bintulu', lat: 3.1239, lon: 113.0200, elev: 74 },
  MYY: { icao: 'WBGR', name: 'Miri International Airport', city: 'Miri', lat: 4.3220, lon: 113.9868, elev: 59 },
  SDK: { icao: 'WBKS', name: 'Sandakan Airport', city: 'Sandakan', lat: 5.9009, lon: 118.0595, elev: 46 },
  LDU: { icao: 'WBKD', name: 'Lahad Datu Airport', city: 'Lahad Datu', lat: 5.0322, lon: 118.3240, elev: 48 },
  HKT: { icao: 'VTSP', name: 'Phuket International Airport', city: 'Phuket', lat: 8.1132, lon: 98.3169, elev: 82 },
  BKK: { icao: 'VTBS', name: 'Suvarnabhumi Airport', city: 'Bangkok', lat: 13.6900, lon: 100.7501, elev: 5 },
  DMK: { icao: 'VTBD', name: 'Don Mueang International Airport', city: 'Bangkok Don Mueang', lat: 13.9126, lon: 100.6068, elev: 9 },
  HKG: { icao: 'VHHH', name: 'Hong Kong International Airport', city: 'Hong Kong', lat: 22.3080, lon: 113.9185, elev: 28 },
  MFM: { icao: 'VMMC', name: 'Macau International Airport', city: 'Macau', lat: 22.1496, lon: 113.5915, elev: 20 },
  SZX: { icao: 'ZGSZ', name: "Shenzhen Bao'an International Airport", city: 'Shenzhen', lat: 22.6393, lon: 113.8107, elev: 13 },
  CAN: { icao: 'ZGGG', name: 'Guangzhou Baiyun International Airport', city: 'Guangzhou', lat: 23.3924, lon: 113.2988, elev: 50 },
  TPE: { icao: 'RCTP', name: 'Taiwan Taoyuan International Airport', city: 'Taipei', lat: 25.0777, lon: 121.2328, elev: 106 },
  OKA: { icao: 'ROAH', name: 'Naha Airport', city: 'Okinawa', lat: 26.1958, lon: 127.6459, elev: 12 },
  SHA: { icao: 'ZSSS', name: 'Shanghai Hongqiao International Airport', city: 'Shanghai Hongqiao', lat: 31.1979, lon: 121.3363, elev: 10 },
  PVG: { icao: 'ZSPD', name: 'Shanghai Pudong International Airport', city: 'Shanghai', lat: 31.1443, lon: 121.8083, elev: 13 },
  ICN: { icao: 'RKSI', name: 'Incheon International Airport', city: 'Seoul', lat: 37.4602, lon: 126.4407, elev: 23 },
  PUS: { icao: 'RKPK', name: 'Gimhae International Airport', city: 'Busan', lat: 35.1795, lon: 128.9382, elev: 6 },
  FUK: { icao: 'RJFF', name: 'Fukuoka Airport', city: 'Fukuoka', lat: 33.5859, lon: 130.4507, elev: 32 },
  KIX: { icao: 'RJBB', name: 'Kansai International Airport', city: 'Osaka', lat: 34.4320, lon: 135.2304, elev: 17 },
  NRT: { icao: 'RJAA', name: 'Narita International Airport', city: 'Tokyo Narita', lat: 35.7647, lon: 140.3863, elev: 135 },
  HND: { icao: 'RJTT', name: 'Tokyo Haneda Airport', city: 'Tokyo Haneda', lat: 35.5494, lon: 139.7798, elev: 21 },
  PEK: { icao: 'ZBAA', name: 'Beijing Capital International Airport', city: 'Beijing Capital', lat: 40.0801, lon: 116.5846, elev: 116 },
  PKX: { icao: 'ZBAD', name: 'Beijing Daxing International Airport', city: 'Beijing Daxing', lat: 39.5098, lon: 116.4105, elev: 98 },
  SYD: { icao: 'YSSY', name: 'Sydney Kingsford Smith Airport', city: 'Sydney', lat: -33.9461, lon: 151.1772, elev: 21 },
  MEL: { icao: 'YMML', name: 'Melbourne Airport', city: 'Melbourne', lat: -37.6733, lon: 144.8433, elev: 434 },
  ADL: { icao: 'YPAD', name: 'Adelaide Airport', city: 'Adelaide', lat: -34.945, lon: 138.5306, elev: 20 },
  PER: { icao: 'YPPH', name: 'Perth Airport', city: 'Perth', lat: -31.9403, lon: 115.9669, elev: 67 },
  OOL: { icao: 'YBCG', name: 'Gold Coast Airport', city: 'Gold Coast', lat: -28.1644, lon: 153.5047, elev: 21 },
  BNE: { icao: 'YBBN', name: 'Brisbane Airport', city: 'Brisbane', lat: -27.3842, lon: 153.1175, elev: 13 },
  AKL: { icao: 'NZAA', name: 'Auckland Airport', city: 'Auckland', lat: -37.0081, lon: 174.7917, elev: 23 },
  CHC: { icao: 'NZCH', name: 'Christchurch Airport', city: 'Christchurch', lat: -43.4894, lon: 172.5322, elev: 123 },
  CTS: { icao: 'RJCC', name: 'New Chitose Airport', city: 'Sapporo', lat: 42.7752, lon: 141.6923, elev: 82 },
  GUM: { icao: 'PGUM', name: 'Antonio B. Won Pat International Airport', city: 'Guam', lat: 13.4834, lon: 144.7960, elev: 298 },
  DOH: { icao: 'OTHH', name: 'Hamad International Airport', city: 'Doha', lat: 25.2731, lon: 51.622, elev: 13 },
  DXB: { icao: 'OMDB', name: 'Dubai International Airport', city: 'Dubai', lat: 25.2532, lon: 55.3657, elev: 62 },
  LHR: { icao: 'EGLL', name: 'London Heathrow Airport', city: 'London', lat: 51.47, lon: -0.4543, elev: 83 },
  CDG: { icao: 'LFPG', name: 'Paris Charles de Gaulle Airport', city: 'Paris', lat: 49.0097, lon: 2.5479, elev: 392 },
  AMS: { icao: 'EHAM', name: 'Amsterdam Airport Schiphol', city: 'Amsterdam', lat: 52.3086, lon: 4.7639, elev: -11 },
  BRU: { icao: 'EBBR', name: 'Brussels Airport', city: 'Brussels', lat: 50.9014, lon: 4.4844, elev: 184 },
  MAN: { icao: 'EGCC', name: 'Manchester Airport', city: 'Manchester', lat: 53.3537, lon: -2.275, elev: 257 },
  JFK: { icao: 'KJFK', name: 'John F. Kennedy International Airport', city: 'New York', lat: 40.6413, lon: -73.7781, elev: 13 },
  LAX: { icao: 'KLAX', name: 'Los Angeles International Airport', city: 'Los Angeles', lat: 33.9416, lon: -118.4085, elev: 128 },
  ORD: { icao: 'KORD', name: "Chicago O'Hare International Airport", city: 'Chicago', lat: 41.9742, lon: -87.9073, elev: 668 },
  YYZ: { icao: 'CYYZ', name: 'Toronto Pearson International Airport', city: 'Toronto', lat: 43.6777, lon: -79.6248, elev: 569 },
};
for (const [k, p] of Object.entries(PORTS)) Object.assign(p, { id: k, x: toX(p.lon), z: toZ(p.lat), y: p.elev * FT });

/** Expands a compact airport file into world-space metres. */
export function loadPort(id, j) {
  const p = PORTS[id], X = v => p.x + v / 10, Z = v => p.z + v / 10, pts = a => { const r = []; for (let i = 0; i < a.length; i += 2) r.push([X(a[i]), Z(a[i + 1])]); return r; };
  const nodes = pts(j.nodes), edges = []; for (let i = 0; i < j.edges.length; i += 5) edges.push({ a: j.edges[i], b: j.edges[i + 1], t: j.edges[i + 2], w: j.edges[i + 3], n: j.names[j.edges[i + 4]] });
  const rw = j.rw.map(r => { const a = [X(r.a[0]), Z(r.a[1])], b = [X(r.b[0]), Z(r.b[1])]; return { ...r, a, b, len: Math.hypot(a[0] - b[0], a[1] - b[1]) }; });
  const ends = []; for (const r of rw) for (const k of [0, 1]) { const s = k ? r.b : r.a, e = k ? r.a : r.b, h = hdgTo(...s, ...e), d = r.d[k]; ends.push({ port: id, id: r.ids[k], r, sx: s[0], sz: s[1], ex: e[0], ez: e[1], h, len: r.len, disp: d, lda: r.len - d, tx: s[0] + Math.sin(h) * d, tz: s[1] - Math.cos(h) * d, w: r.w }); }
  const P = { ...p, rw, ends, nodes, edges, stands: j.stands.map(s => ({ n: s[0], x: X(s[1]), z: Z(s[2]), h: s[3] / 1000, node: s[4], c: s[5], contact: !!s[6] })), aprons: j.aprons.map(pts), terms: j.terms.map(t => ({ ...t, p: pts(t.p) })), hangars: j.hangars.map(t => ({ ...t, p: pts(t.p) })), bridges: j.bridges.map(pts), towers: j.towers.map(t => [X(t[0]), Z(t[1]), t[2]]), holds: pts(j.holds), lakes: j.lakes.map(pts).filter(wide), bl: j.bl, raw: j, lite: !!j.lite };
  // convex hull of everything paved: the levelled aerodrome platform
  const all = [...rw.flatMap(r => [r.a, r.b]), ...P.aprons.flat(), ...P.terms.flatMap(t => t.p), ...nodes].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = L => { const h = []; for (const q of L) { while (h.length > 1 && cr(h.at(-2), h.at(-1), q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  P.hull = [...half(all), ...half([...all].reverse())]; P.R = Math.max(...P.hull.map(q => Math.hypot(q[0] - p.x, q[1] - p.z)));
  if (j.mask) { const m = j.mask, d = new Uint8Array(m.n * m.n); let o = 0; for (let i = 0; i < m.d.length; i += 2) { d.fill(m.d[i], o, o + m.d[i + 1]); o += m.d[i + 1]; } P.mask = { n: m.n, c: m.c, r: m.r, d }; }
  P.paved = (x, z) => rw.some(r => segNear(...r.a, ...r.b, x, z).d < r.w / 2 + 12);
  P.hullDist = (x, z) => { let c = false, d = 1e9; const H = P.hull; for (let i = 0, k = H.length - 1; i < H.length; k = i++) { if ((H[i][1] > z) !== (H[k][1] > z) && x < (H[k][0] - H[i][0]) * (z - H[i][1]) / (H[k][1] - H[i][1]) + H[i][0]) c = !c; d = Math.min(d, segNear(...H[k], ...H[i], x, z).d); } return c ? 0 : d; };
  P.water = (x, z) => { const m = P.mask; if (!m) return -1; const i = Math.floor((x - p.x + m.r) / m.c), k = Math.floor((z - p.z + m.r) / m.c); return i < 0 || k < 0 || i >= m.n || k >= m.n ? -1 : m.d[k * m.n + i]; };
  return P;
}
/** Combines raw elevation with the exact airport platforms and shorelines. Returns {h, w} (w: 1 = water). */
// keep only ponds wide enough for the ground mesh to draw (about 70 m), so nobody ditches into invisible water
function wide(p) { let a = 0, l = 0; for (let i = 0, k = p.length - 1; i < p.length; k = i++) { a += p[k][0] * p[i][1] - p[i][0] * p[k][1]; l += Math.hypot(p[i][0] - p[k][0], p[i][1] - p[k][1]); } return Math.abs(a) / l > 60; }
export function surface(ports, x, z, raw, out) {
  let h = raw, w = raw <= 0 ? 1 : 0;
  for (const P of ports) {
    const dx = x - P.x, dz = z - P.z, far = P.R + 1500; if (Math.abs(dx) > Math.max(far, P.mask?.r || 0) || Math.abs(dz) > Math.max(far, P.mask?.r || 0)) continue;
    const m = P.water(x, z), hd = P.hullDist(x, z), pv = hd < 200 && P.paved(x, z);
    if (pv) { h = P.y; w = 0; break; }
    if (m === 1) { h = 0; w = 1; break; } if (m === 0) w = 0;
    if (hd < 900) h = lerp(P.y, Math.max(raw, 1), sstep((hd - 80) / 800)); else if (m === 0) h = Math.max(raw, 1);
    if (m === 2) { h -= 1.4; w = 1; } break;
  }
  out.h = w && h < .5 ? 0 : h; out.w = w; return out;
}
