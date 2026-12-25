// Full-flight autopilot: route building, climb/cruise/descent, runway approach, autoland.
import { G0, KT, FT, NM, D2R, clamp, lerp, wrap, hdgTo } from './geo.js';
import { FLAPS, tas, atmos, landingRun, takeoffRun, lapse } from './sim.js';
const climbN = h => .66 + .26 * clamp(h / 9000, 0, 1);
const T3 = Math.tan(3 * D2R);
/** Will this aircraft stop on this runway? */
export function landingCheck(spec, mass, E) { const need = landingRun(spec, mass); return { need, have: E.lda, ok: E.lda >= need, over: Math.max(0, need - E.lda) }; }
export function cruiseAlt(spec, mass, dist, east) { const nm = dist / NM, top = spec.ceil - 6500 * clamp(mass / spec.mtow, .5, 1); let fl = clamp(nm * 165 - 1200, 5000, top); fl = Math.round((fl - (east ? 1000 : 0)) / 2000) * 2000 + (east ? 1000 : 0); return Math.max(5000, Math.min(fl, top)); }
/** Lateral path from a position to a runway threshold. Last point is the threshold. */
export function arrivalPath(px, pz, E, chi = null) { const u = [Math.sin(E.h), -Math.cos(E.h)], out = (d, l = 0) => [E.tx - u[0] * d * NM - u[1] * l * NM, E.tz - u[1] * d * NM + u[0] * l * NM]; const IF = out(15), FAF = out(9.2), rel = [px - E.tx, pz - E.tz], along = -(rel[0] * u[0] + rel[1] * u[1]) / NM, lat = (-rel[0] * u[1] + rel[1] * u[0]) / NM, pts = [], side = Math.sign(lat) || 1;
  const inb = Math.abs(wrap(E.h - hdgTo(px, pz, ...IF))) / D2R; if (inb > 100 || along < 12) { if (along < 3) pts.push(out(clamp(along + 2, -4, 5), side * 6)); pts.push(out(15.5, side * 6)); } pts.push(IF, FAF, [E.tx, E.tz]); return pts; }
const plen = (x, z, P) => { let d = 0; for (const p of P) { d += Math.hypot(p[0] - x, p[1] - z); [x, z] = p; } return d; };
export function pickRunway(P, spec, mass, x, z, chi = null) { let b = null; for (const E of P.ends) { const c = landingCheck(spec, mass, E), pts = arrivalPath(x, z, E); let s = plen(x, z, pts) + c.over * 400 + (P.avoid?.includes(E.id) ? 60000 : 0); if (chi !== null) s += Math.abs(wrap(hdgTo(x, z, ...pts[0]) - chi)) * 4000; if (!b || s < b.s) b = { s, E }; } return b.E; }
/** Short strip: fly with fewer passengers, as airlines do. Returns the heaviest weight that still gets airborne, and whether that works. */
export function lightLoad(s, m, fuel, len) { const min = s.oew * 1.05 + Math.min(fuel, m * .08), room = len - 90, m0 = m; while (m > min && takeoffRun(s, m) > room) m -= s.mtow * .005; m = Math.min(m0, Math.max(m, min)); return { m, ok: takeoffRun(s, m) <= room + 60 }; }
export function pickDeparture(P, spec, mass, x, z, stand, net) { let b = null; const need = takeoffRun(spec, mass); for (const E of P.ends) { const a = E.h, t = hdgTo(E.ex, E.ez, x, z), r = net && stand ? net.toRunway(stand, E) : null; if (net && stand && !r) continue; const s = Math.abs(wrap(t - a)) * 5000 + Math.max(0, need - E.len) * 60 + (r ? r.len * 1.6 : 0) + (P.avoidDep?.includes(E.id) ? 40000 : 0); if (!b || s < b.s) b = { s, E }; } return b.E; }

export class Autopilot {
  constructor(f, env) { this.f = f; this.env = env; this.active = false; this.gamT = 0; this.bankT = 0; this.phase = ''; this.tight = false; }
  drop() { this.active = false; this.dropped = true; }
  /** dep: runway end when still on the ground, else null (diverts from the present position). */
  plan(P, E, dep) { const f = this.f; this.P = P; this.E = E; let x = f.x, z = f.z; this.pts = []; this.dep = dep; if (dep) { const d = 5 * NM; x = dep.ex + Math.sin(dep.h) * d; z = dep.ez - Math.cos(dep.h) * d; this.pts.push([x, z]); } else if (f.mode === 'air') { const d = Math.max(2500, f.V * 12); x += Math.sin(f.chi) * d; z -= Math.cos(f.chi) * d; this.pts.push([x, z]); } this.pts.push(...arrivalPath(x, z, E)); this.from = dep ? [dep.sx, dep.sz] : [f.x, f.z]; this.i = 0; this.total = plen(...this.from, this.pts); this.crz = cruiseAlt(f.s, f.mass, this.total, Math.sin(hdgTo(x, z, P.x, P.z)) > 0) * FT; this.phase = f.mode === 'air' ? 'CLIMB' : 'TAKEOFF'; this.chk = landingCheck(f.s, Math.max(f.s.oew * 1.1, f.mass - this.total * .004 * (f.s.mtow / 79000)), E); this.active = false; this.ls = false; this.gs = false; return this; }
  engage() { this.active = true; this.dropped = false; const f = this.f; this.bankT = f.ph; this.gamT = f.gam; f.sx = 0; }
  get togo() { const f = this.f; let d = 0, x = f.x, z = f.z; for (let k = this.i; k < this.pts.length; k++) { d += Math.hypot(this.pts[k][0] - x, this.pts[k][1] - z); [x, z] = this.pts[k]; } return d; }
  locDev() { const E = this.E, f = this.f, dx = Math.sin(E.h), dz = -Math.cos(E.h), rx = f.x - E.tx, rz = f.z - E.tz; return { along: -(rx * dx + rz * dz), x: -rx * dz + rz * dx }; }
  setThr(need) { const f = this.f, m = f.thrustAt(1); f.thr = clamp(((need / m - .05) / .95), 0, 1) ** (1 / 1.15); }
  update(dt) {
    const f = this.f, s = f.s, E = this.E, V = Math.max(f.V, 40), kt = f.ias, W = f.mass * G0; if (!this.pts) return; const last = this.pts.length - 1;
    // ---- lateral ----
    let L = this.locDev(), a = this.i ? this.pts[this.i - 1] : this.from, b = this.pts[this.i]; const R = V * V / (G0 * Math.tan(24 * D2R));
    if (this.i < last) { const c = this.pts[this.i + 1], t = Math.abs(wrap(hdgTo(...b, ...c) - hdgTo(...a, ...b))), dB = Math.hypot(b[0] - f.x, b[1] - f.z), past = (f.x - b[0]) * (b[0] - a[0]) + (f.z - b[1]) * (b[1] - a[1]) > 0; if (dB < R * Math.tan(Math.min(t, 2.6) / 2) + V * 2.5 || past) { this.i++; a = this.pts[this.i - 1]; b = this.pts[this.i]; } }
    const crs = hdgTo(...a, ...b), xt = (f.x - a[0]) * Math.cos(crs) + (f.z - a[1]) * Math.sin(crs), fin = this.i === last; this.xtk = xt; const icpt = clamp(xt / (V * (fin ? 9 : 14)), -.78, .78); let hT = wrap(crs - icpt); const e = wrap(hT - f.chi); this.hT = hT;
    this.bankT = clamp(e * (fin ? 1.9 : 1.5), -25 * D2R, 25 * D2R) * (f.ra < 120 && f.air < 25 ? .3 : 1); this.tight = fin && f.ra < 400;
    if (this.phase === 'TAKEOFF') { if (f.mode !== 'air') return; if (f.ra > 8) f.gear = f.ra > 30 ? 0 : f.gear; }
    // ---- vertical + speed ----
    const D = this.togo, hE = this.P.y, prof = hE + 15 + (D < 9.4 * NM ? D * T3 : 9.4 * NM * T3 + (D > 12.5 * NM ? (D - 12.5 * NM) * .0485 : 0)), alt = f.y / FT, big = s.L > 50, clean = Math.max(big ? 220 : 210, f.vref + (big ? 72 : 62)); const under = f.y > 0 ? this.env.terrainAhead?.(f) ?? -1e9 : -1e9;
    let vT, altT, mode; const climbing = this.phase === 'TAKEOFF' || this.phase === 'CLIMB';
    if (climbing) { altT = Math.max(this.crz, under + 500); vT = alt > 9900 ? Math.min(s.vmo || (big ? 305 : 290), (tasI(s.mach * .985, f.y))) : 250; vT = Math.max(vT, Math.min(clean, 280)); if (f.ra < 460 && this.phase === 'TAKEOFF') vT = f.vr + 14; else this.phase = 'CLIMB';
      if (prof < f.y + 60 && D < 90 * NM || (D < 14 * NM && !(this.dep && f.air < 60))) this.phase = 'DESCENT'; else if (f.y > altT - 60) this.phase = 'CRUISE'; mode = 'CLB'; }
    if (this.phase === 'CRUISE') { altT = Math.max(this.crz, under + 300); vT = alt > 9900 ? Math.min(s.vmo || (big ? 320 : 300), tasI(s.mach, f.y)) : 250; if (prof < f.y + V * .5) this.phase = 'DESCENT'; else if (f.y < this.crz - 500) this.phase = 'CLIMB'; mode = 'ALT'; }
    if (this.phase === 'DESCENT') { altT = Math.min(prof, Math.max(f.y, this.crz)); vT = alt > 10600 ? Math.min(big ? 300 : 285, tasI(s.mach, f.y)) : 250; if (D < 30 * NM) vT = Math.min(vT, Math.max(clean, 220)); mode = 'PATH'; if (D < 13.5 * NM) this.phase = 'APPROACH'; }
    if (this.phase === 'APPROACH') { altT = prof; const ap = f.vref + 5; vT = D > 11.5 * NM ? Math.min(clean, 220) : D > 9 * NM ? f.vref + 42 : D > 7 * NM ? f.vref + 25 : D > 5 * NM ? f.vref + 14 : ap; if (kt < vT + 14 || D < 6 * NM) f.flap = Math.max(f.flap, D > 11.5 * NM ? 0 : D > 9 * NM ? 1 : D > 7.4 * NM ? 2 : D > 5.4 * NM ? 3 : 4); if (D < 7.4 * NM) f.gear = 1; if (D < 7 * NM) f.arm = 1; mode = 'G/S';
      if (L.along < -900 && f.ra > 12) return this.goAround(); if (f.ra > 60 && f.ra < 170 && D < 1.4 * NM && (Math.abs(L.x) > 55 || Math.abs(wrap(f.chi - E.h)) > .12 || f.y - prof > 45)) return this.goAround(); if (f.ra < (big ? 17 : 12) && f.mode === 'air') this.phase = 'FLARE'; }
    if (this.phase === 'GA') { altT = this.P.y + 1000; vT = Math.max(f.vref + 30, 200); f.gear = 0; f.flap = f.ra > 250 ? 1 : 2; mode = 'G/A'; if (f.y > altT - 100) { const h = f.chi, X = f.x + Math.sin(h) * 3000, Z = f.z - Math.cos(h) * 3000; this.from = [f.x, f.z]; this.pts = [[X, Z], ...arrivalPath(X, Z, E)]; this.i = 0; this.crz = altT + 150; f.flap = 0; this.phase = 'CLIMB'; } }
    if (this.phase === 'FLARE') { const sink = Math.max(1.0, f.ra * .3 + .45); this.gamT = -Math.asin(clamp(sink / V, 0, .06)); f.thr = Math.max(0, f.thr - dt * .5); this.tight = true; this.bankT = clamp(e * 1.4, -4 * D2R, 4 * D2R); this.mode = 'FLARE'; this.vT = f.vref; return; }
    // flap clean-up after take-off
    if (climbing || this.phase === 'CRUISE') { if (f.flap && f.ra > 450) { const vs = [f.vref + 45, f.vref + 25, f.vref + 12, f.vref + 5]; f.flap = kt > vs[0] + 12 ? 0 : kt > vs[1] + 8 ? Math.min(f.flap, 1) : f.flap; } if (f.ra > 40 && f.air > 5) f.gear = 0; }
    this.vT = vT; this.altT = altT; this.mode = mode; const vt = tas(vT * KT, f.y), dv = vt - f.V, Dr = f.dragAt(f.clReq / Math.max(.8, Math.cos(f.ph)));
    if (climbing || this.phase === 'GA') { f.thr = f.ra < 460 || this.phase === 'GA' ? .97 : climbN(f.y); const ex = (f.thrustAt(f.n1) - Dr) / W; let g = ex - clamp(dv * .009, -.05, Math.max(.0, ex * .72)); g = clamp(g, dv > 25 ? .008 : 0, (f.ra < 900 ? 9.5 : 12) * D2R); this.gamT = Math.min(g, clamp((altT - f.y) * .09 / V, -.05, .3)); this.spd(0); return; }
    const g3 = this.phase === 'CRUISE' ? 0 : D < 9.4 * NM ? -T3 : D > 12.5 * NM ? -.0485 : 0; this.gamT = clamp(g3 + (altT - f.y) * (f.ra < 300 ? .09 : .05) / V, this.phase === 'CRUISE' ? -.03 : -.088, this.phase === 'CRUISE' ? .06 : .03); if (under > f.y - 60 && D > 8 * NM) this.gamT = Math.max(this.gamT, .04);
    this.setThr(Dr + W * Math.sin(this.gamT) + f.mass * clamp(dv * .09, -1.2, 1.0)); this.spd(kt > vT + 9 && f.ra > 250 ? 1 : kt < vT + 3 ? 0 : f.spoiler);
  }
  /** Point on the route where the descent passes 10,000 ft (or cruise height, if lower): D metres to go, on leg i. */
  skipPoint() {
    const h = Math.min(10000 * FT, this.crz), D = 12.5 * NM + Math.max(0, h - this.P.y - 15 - 9.4 * NM * T3) / .0485; let left = D, i = this.pts.length - 1;
    for (; ; i--) { const a = i ? this.pts[i - 1] : this.from, b = this.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (left <= l || !i) { const t = Math.min(1, left / l); return { D, i, h, x: lerp(b[0], a[0], t), z: lerp(b[1], a[1], t), hdg: hdgTo(...a, ...b) }; } left -= l; }
  }
  skip() {
    const f = this.f, p = this.skipPoint(); Object.assign(f, { mode: 'air', x: p.x, z: p.z, y: p.h, V: tas(250 * KT, p.h), gam: -.0485, chi: p.hdg, psi: p.hdg, ph: 0, sx: 0, al: .03, th: -.02, vy: 0, n1: .1, thr: 0, flap: 0, gear: 0, gearPos: 0, spoiler: 0, rev: 0, brake: 0, park: 0, engOn: 1, air: 100, td: null });
    this.i = p.i; this.phase = 'DESCENT'; this.engage();
  }
  /** Landing roll: spoilers up, reversers open and spool up, autobrake eases in, idle reverse below 70 kt, stowed by 35 kt. Brakes harder only when the runway is short. Returns runway left (m). */
  rollout() {
    const f = this.f, since = f.t - (f.td?.t ?? 0), rem = this.E.lda + this.locDev().along, need = (f.V ** 2 - 81) / (2 * Math.max(1, rem - 250));
    f.thr = 0; f.spoiler = 1; f.rev = since < 1 ? 0 : f.V > 36 ? 1 : f.V > 18 || f.n1 > .2 ? .1 : 0;
    f.ctl.decel = need > 1.3 ? need : 1.3 * clamp((since - 1.5) / 3, 0, 1); return rem;
  }
  spd(v) { if (this.f.mode === 'air') this.f.spoiler = v; }
  goAround() { this.phase = 'GA'; this.f.thr = 1; this.f.ev('goaround'); this.gamT = .1; this.bankT = 0; }
}
const tasI = (M, h) => { const A = atmos(h); return M * A.a * Math.sqrt(A.s) / KT; };
/** Quick profile integration used for the time and fuel estimate shown before departure. */
export function estimate(spec, mass, dist, taxi = 3000) { const W = mass * G0, crz = cruiseAlt(spec, mass, dist, false) * FT, f = { cd0: spec.L > 50 ? .0158 : .0205, k: spec.k || 1 / (Math.PI * spec.span ** 2 / spec.S * .82) }; let x = 0, h = 0, t = 60, fuel = 0; const desc = h0 => h0 / .0485 + 6 * NM; const V = h => tas(Math.min(h < 3050 ? 250 : spec.vmo || (spec.L > 50 ? 305 : 290), tasI(spec.mach * .985, h)) * KT, h); while (h < crz && x + desc(h) < dist) { const A = atmos(h), v = V(h), q = .5 * A.r * v * v, cl = W / q / spec.S, D = q * spec.S * (f.cd0 + f.k * cl * cl), M = v / A.a, T = spec.T * spec.eng * climbN(h) ** 1.15 * A.s ** .8 * lapse(spec, M), g = clamp((T - D) / W, .004, .28) * .86; h += v * g * 5; x += v * 5; t += 5; fuel += T * 1.65e-5 * 5; } const A = atmos(h), vc = Math.min(spec.mach * A.a, tas((spec.vmo || 320) * KT, h)), cd = Math.max(0, dist - x - desc(h)); t += cd / vc; fuel += cd / vc * W / 17.5 * 1.65e-5; const lo = Math.min(h, 3050); t += (h - lo) / .0485 / (V(Math.max(h, 3100)) * .97) + Math.max(0, lo / .0485 - 20 * NM) / (252 * KT * 1.05) + 23 * NM / (180 * KT); fuel += 900 * (spec.mtow / 79000) ** .8; return { air: t, block: t + taxi / 7.5 + 330, fuel, crz }; }
