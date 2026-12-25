// Flight model: point-mass aerodynamics with fly-by-wire control laws, ground handling,
// solid "invisible walls" and water. Nothing ever breaks: the aircraft bounces, falls and settles intact.
import { G0, KT, FT, D2R, clamp, lerp, wrap, sstep } from './geo.js';
import { wheelbase } from './fleet.js';
export const atmos = h => { const T = h < 11000 ? 288.15 - .0065 * h : 216.65, p = h < 11000 ? 101325 * (T / 288.15) ** 5.2559 : 22632 * Math.exp(-(h - 11000) / 6341.6), r = p / (287.05 * T); return { r, s: r / 1.225, a: Math.sqrt(401.87 * T), T }; };
export const ias = (V, h) => V * Math.sqrt(atmos(h).s) , tas = (I, h) => I / Math.sqrt(atmos(h).s);
export const FLAPS = [{ cl: 0, cd: 0, v: 0, max: 1.4 }, { cl: .28, cd: .006, v: .2, max: 1.75 }, { cl: .62, cd: .016, v: .42, max: 2.1 }, { cl: .82, cd: .032, v: .68, max: 2.35 }, { cl: 1.08, cd: .062, v: 1, max: 2.65 }];
export const flapNames = s => (s.name.startsWith('Boeing') ? ['UP', '1', '5', '15', '30'] : ['0', '1', '2', '3', 'FULL']);
const CLA = 5.3, CL0 = .2;
export const landingRun = (s, m) => s.ldr * lerp(.55, 1, clamp(m / s.mlw, .4, 1.4));
export function takeoffRun(s, m) { const V = s.vr * KT * Math.sqrt(m / s.mtow) * 1.06, a = s.T * s.eng * .86 / m - .35; return V * V / (2 * a) + 330; }

/** How thrust changes with Mach number. A supersonic jet's intakes gain from ram pressure where a fan engine fades. */
export const lapse = (s, M) => Math.max(.35, 1 - .55 * M + .2 * M * M, s.sst ? .75 + .36 * M * M : 0);
export class Flight {
  constructor(spec, env) { this.s = spec; this.env = env; this.k = spec.k || 1 / (Math.PI * (spec.span ** 2 / spec.S) * .82); this.cd0 = spec.L > 50 ? .0158 : .0205; this.wb = wheelbase(spec);
    Object.assign(this, { x: 0, y: 0, z: 0, V: 0, gam: 0, chi: 0, psi: 0, th: 0, ph: 0, al: 0, n1: 0, thr: 0, flap: 0, gear: 1, gearPos: 1, brake: 0, park: 1, spoiler: 0, rev: 0, engOn: 0, mass: spec.mtow * .8, fuel: 5000, mode: 'ground', t: 0, steer: 0, vy: 0, nz: 1, sx: 0, sy: 0, rough: 0, trimV: 0 }); this.events = []; this.ctl = { x: 0, y: 0, yaw: 0, brake: 0 }; this.ap = null; this.g = { h: 0, w: 0 }; this.air = 0; this.ra = 0; }
  static KEYS = ['x', 'y', 'z', 'V', 'gam', 'chi', 'psi', 'th', 'ph', 'al', 'n1', 'thr', 'flap', 'gear', 'gearPos', 'brake', 'park', 'spoiler', 'rev', 'engOn', 'mass', 'fuel', 'mode', 't', 'steer', 'vy', 'air', 'td', 'fvx', 'fvz', 'fvy', 'restT', 'arm'];
  save() { const o = {}; for (const k of Flight.KEYS) o[k] = this[k]; return o; }
  load(o) { for (const k of Flight.KEYS) this[k] = o[k]; this.ctl = { x: 0, y: 0, yaw: 0, brake: 0 }; this.events.length = 0; }
  ev(type, d = {}) { this.events.push({ type, ...d }); }
  get vr() { return this.s.vr * Math.sqrt(this.mass / this.s.mtow); } get vref() { return this.s.vref * Math.sqrt(this.mass / this.s.mlw); }
  get ias() { return ias(this.V, this.y) / KT; } get mach() { return this.V / atmos(this.y).a; }
  get ground() { return this.mode === 'ground'; }
  thrustAt(n, h = this.y, V = this.V) { const A = atmos(h), M = V / A.a; return this.s.T * this.s.eng * n * A.s ** .8 * lapse(this.s, M); }
  dragAt(cl) { const F = FLAPS[this.s.delta ? 0 : this.flap], M = this.mach, q = .5 * atmos(this.y).r * this.V ** 2, w = M > this.s.mach + .01 ? 20 * (M - this.s.mach - .01) ** 2 : 0; return q * this.s.S * (this.cd0 + this.k * cl * cl + F.cd + this.gearPos * .017 + this.spoiler * .045 + w); }
  /** Lift coefficient needed for steady flight at the current speed. */
  get clReq() { return this.mass * G0 / Math.max(1, .5 * atmos(this.y).r * this.V ** 2 * this.s.S); }
  get stallV() { return Math.sqrt(2 * this.mass * G0 / (atmos(this.y).r * this.s.S * FLAPS[this.s.delta ? 0 : this.flap].max)); }
  step(dt) {
    this.t += dt; const c = this.ctl, tgt = this.engOn ? .05 + .95 * (this.rev && this.mode === 'ground' ? .75 * this.rev : this.thr ** 1.15) : 0;
    this.n1 += clamp((tgt - this.n1) / 1.6, -.22, .2) * dt; this.gearPos += clamp(this.gear - this.gearPos, -dt * .16, dt * .16); this.fuel = Math.max(0, this.fuel - this.thrustAt(this.n1) * 1.65e-5 * dt); this.mass -= this.fuel > 0 ? this.thrustAt(this.n1) * 1.65e-5 * dt : 0; if (this.fuel <= 0) this.engOn = 0;
    this.env.surface(this.x, this.z, this.g); this.ra = this.y - this.g.h;
    if (this.mode === 'ground') this.stepGround(dt, c); else if (this.mode === 'air') this.stepAir(dt, c); else this.stepLoose(dt);
    if (this.mode === 'ground' || this.mode === 'air') this.collide();
  }
  stepGround(dt, c) {
    const s = this.s, q = .5 * atmos(this.y).r * this.V * Math.abs(this.V), F = FLAPS[this.s.delta ? 0 : this.flap], cl = CL0 + F.cl + CLA * this.th - this.spoiler * .75, L = Math.max(0, q * s.S * cl), W = this.mass * G0, D = Math.abs(this.dragAt(cl)), load = Math.max(0, W - L);
    let T = this.thrustAt(this.n1) * (this.rev ? -.38 : 1); const pv = this.env.paved ? this.env.paved(this.x, this.z) : 1; this.rough = pv ? 0 : clamp(Math.abs(this.V) / 25, 0, 1);
    const vtd = (this.vref - 5) * KT, amax = vtd * vtd / (2 * Math.max(500, (landingRun(s, this.mass) - 720) * 1.11)); // brakes sized so the real-world landing distance is what you get
    const bk = Math.max(this.brake, c.brake, this.park ? 1 : 0), roll = (pv ? .013 : .07) * load, base = this.V > 3 ? D - Math.min(0, T) + roll : 0, bmax = Math.max(0, this.mass * amax * (pv ? 1 : .6) - base), fr = roll + Math.max(bk * bmax, clamp(this.mass * (c.decel || 0) - base, 0, bmax)); // c.decel: autobrake, tops up drag and reverse thrust to the wanted deceleration
    let F0 = T - Math.sign(this.V) * D; if (Math.abs(this.V) < .25 && Math.abs(F0) < fr) this.V = 0; else { const v0 = this.V; this.V += (F0 - (Math.sign(this.V) || Math.sign(F0)) * fr) / this.mass * dt; if (v0 && Math.sign(v0) !== Math.sign(this.V) && Math.abs(F0) < fr) this.V = 0; }
    const v = Math.abs(this.V), dMax = Math.min(72 * D2R, Math.atan(this.wb * 1.7 / Math.max(1, v * v))); const want = clamp(c.steer ?? (c.x + c.yaw), -1, 1) * (c.steer != null ? 1 : Math.min(dMax, 58 * D2R) / dMax) * dMax; this.steer += clamp(want - this.steer, -dt * .7, dt * .7);
    this.psi = wrap(this.psi + this.V * Math.tan(this.steer) / this.wb * dt); this.chi = this.psi; this.ph += -this.ph * Math.min(1, dt * 3);
    const lim = (s.strike || 11 * D2R), auth = clamp((this.ias - this.vr * .8) / (this.vr * .18), 0, 1), up = clamp(c.y, -1, 1); const rt = up > .02 && auth > 0 ? up * 3 * D2R * auth : -2.2 * D2R; this.th = clamp(this.th + rt * dt, 0, lim); this.al = this.th; this.gam = 0; this.nz = 1;
    const nx = this.x + Math.sin(this.psi) * this.V * dt, nz = this.z - Math.cos(this.psi) * this.V * dt; this.x = nx; this.z = nz; this.env.surface(nx, nz, this.g);
    if (this.g.w && this.ra < 3) { this.y = Math.max(this.y, this.g.h); return this.enterWater(); }
    const dy = this.g.h - this.y; if (dy > .22 * Math.max(v * dt, .02) + .02 && v > 1 && dy > .03) { if (dy > 1.2 || dy / Math.max(v * dt, .01) > .3) return this.wall(-Math.sin(this.psi), Math.cos(this.psi), 'hill'); this.y += Math.min(dy, .3 * v * dt + .02); } else if (dy < -.6 && v > 40) { this.mode = 'air'; this.gam = -.01; } else this.y = Math.max(this.g.h, this.y - 3 * dt - v * .25 * dt);
    this.vy = 0; this.air = 0;
    if (L * Math.cos(this.ph) + this.thrustAt(this.n1) * Math.sin(this.th) > W && !this.spoiler && this.th > .01) { this.mode = 'air'; this.gam = .001; this.al = this.th; this.ev('liftoff', { ias: this.ias }); }
    if (this.brake || c.brake) if (v > 1 && this.park === 1 && c.brake) this.park = 0;
  }
  stepAir(dt, c) {
    this.air += dt; const s = this.s, A = atmos(this.y), V = Math.max(this.V, 25), q = .5 * A.r * V * V, F = FLAPS[this.s.delta ? 0 : this.flap], W = this.mass * G0, clr = CL0 + F.cl - this.spoiler * .25;
    let gd, pT, pr; if (this.ap?.active) { gd = clamp((this.ap.gamT - this.gam) * (this.ap.tight ? 1.5 : .7), -.16 * G0 / V, (this.ap.tight ? .35 : .18) * G0 / V); pT = this.ap.bankT; pr = (this.ap.tight ? 8 : 5) * D2R; this.ph += clamp((pT - this.ph) * 1.4, -pr, pr) * dt; }
    else { gd = c.y * (c.y > 0 ? .55 : .4) * G0 / V; const mg = V / this.stallV; /* fly-by-wire limits: about 20 degrees up, 15 down, and never slower than a safe margin */ if (gd > 0) gd *= clamp((21 * D2R - this.gam) / (8 * D2R), 0, 1) * clamp((mg - 1.13) / .14, 0, 1); else gd *= clamp((this.gam + 17 * D2R) / (6 * D2R), 0, 1); if (mg < 1.13) gd -= (1.13 - mg) * 1.2 * G0 / V; const lim = 38 * D2R; let p = c.x * (s.L > 50 ? 13 : 17) * D2R; if (Math.abs(c.x) < .03) p = Math.abs(this.ph) < 3 * D2R ? -this.ph : Math.abs(this.ph) > 33 * D2R ? -Math.sign(this.ph) * 4 * D2R : 0; this.sx += (p - this.sx) * Math.min(1, dt * 4); this.ph = clamp(this.ph + this.sx * dt, -lim, lim); if (this.ra < 25 && Math.abs(c.x) < .03) this.ph -= this.ph * dt * .6; }
    const nzR = (Math.cos(this.gam) + V * gd / G0) / Math.max(.5, Math.cos(this.ph)), T = this.thrustAt(this.n1), amax = (F.max - clr) / CLA; const aT = clamp((nzR * W / (q * s.S) - clr) / (CLA + T / (q * s.S)), -.08, amax); this.stall = aT >= amax - .003; this.al += (aT - this.al) * Math.min(1, dt / .35);
    const cl = clr + CLA * this.al, L = q * s.S * cl, D = this.dragAt(cl), ge = this.ra < s.span * .5 ? 1 + .06 * (1 - this.ra / (s.span * .5)) : 1; this.nz = L / W;
    this.V = Math.max(15, this.V + ((T * Math.cos(this.al) - D) / this.mass - G0 * Math.sin(this.gam)) * dt); this.gam = clamp(this.gam + ((L * ge * Math.cos(this.ph) + T * Math.sin(this.al)) / (this.mass * V) - G0 * Math.cos(this.gam) / V) * dt, -1, .6); this.chi = wrap(this.chi + (L * Math.sin(this.ph) / (this.mass * V * Math.cos(this.gam)) + c.yaw * .03) * dt);
    this.psi = this.chi; this.th = this.gam + this.al; const h = this.V * Math.cos(this.gam); this.vy = this.V * Math.sin(this.gam); const g0 = this.g.h; this.x += Math.sin(this.chi) * h * dt; this.z -= Math.cos(this.chi) * h * dt; this.y += this.vy * dt;
    this.env.surface(this.x, this.z, this.g); if (this.y <= this.g.h) {
      const rate = (this.g.h - g0) / dt, slope = rate / Math.max(h, 1); if (this.g.w) { this.y = this.g.h; return this.enterWater(); }
      const vn = this.vy - Math.max(0, rate); if (slope > .1 && vn < -7) return this.wall(-Math.sin(this.chi), Math.cos(this.chi), 'hill');
      this.y = this.g.h; const fpm = this.vy / FT * 60; this.td = { fpm, ias: this.ias, x: this.x, z: this.z, bank: this.ph / D2R, pitch: this.th / D2R, t: this.t }; this.ev('touchdown', this.td);
      if (this.gearPos < .5 || vn < -13) { this.mode = 'loose'; this.fvx = Math.sin(this.chi) * h * .75; this.fvz = -Math.cos(this.chi) * h * .75; this.fvy = clamp(-vn * .25, 1, 6); this.ev('hit', { kind: 'ground' }); return; }
      if (vn < -3.6) { this.gam = -this.gam * .28; this.y += .05; this.vy = this.V * Math.sin(this.gam); } else { this.mode = 'ground'; this.V = h; this.th = Math.max(0, this.th); if (this.arm !== 0) this.spoiler = 1; } }
  }
  collide() { const e = this.env; if (!e.hit) return; const s = this.s, sp = Math.sin(this.psi), cp = Math.cos(this.psi), f = this.wb + 4, b = -(s.L * .47), yb = this.y + 1.5; const pts = this._p ||= [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const put = (p, a, r, h) => { p[0] = this.x + sp * a + cp * r; p[1] = yb + h; p[2] = this.z - cp * a + sp * r; }; put(pts[0], f, 0, 1 + f * Math.sin(this.th)); put(pts[1], 2, 0, 1.5); put(pts[2], -s.span * .18, s.span * .49, 3 - s.span * .49 * Math.sin(this.ph)); put(pts[3], -s.span * .18, -s.span * .49, 3 + s.span * .49 * Math.sin(this.ph)); put(pts[4], b, 0, 4);
    for (let i = 0; i < 5; i++) { const h = e.hit(...pts[i], this.mode === 'ground'); if (h) { const back = Math.sign(this.V) || 1; this.x += h.nx * (h.pen + 1); this.z += h.nz * (h.pen + 1); return this.wall(h.nx, h.nz, h.kind, h.name); } }
    // rising ground just ahead of the nose is a wall too
    if (this.mode === 'air' && this.ra < 400) { const o = this._o ||= {}; e.surface(pts[0][0], pts[0][2], o); if (!o.w && o.h > pts[0][1] + 2 && o.h > this.g.h + 6) this.wall(-sp, cp, 'hill'); } }
  wall(nx, nz, kind, name) { // hit an invisible barrier: rebound a little, then drop
    const h = this.V * Math.cos(this.gam), v = Math.abs(h); this.ev('hit', { kind, name, v }); this.thr = 0; this.rev = 0; if (this.ap) this.ap.drop?.();
    if (this.mode === 'ground' && v < 12) { this.V = -this.V * .25; this.x += nx * .8; this.z += nz * .8; return; }
    const r = clamp(v * .13, 3, 14); this.fvx = nx * r; this.fvz = nz * r; this.fvy = 0; this.V = 0; this.mode = 'loose'; this.restT = 0; }
  stepLoose(dt) { // falling after a hit, or floating
    const o = this.g; if (this.mode === 'water') { this.restT += dt; const sp = Math.exp(-dt * .55); this.fvx *= sp; this.fvz *= sp; this.V = Math.hypot(this.fvx, this.fvz); const deep = this.s.fh * (.35 + .4 * sstep(this.restT / 14)) + 1, by = o.h - deep * sstep(this.restT / 3.5) + Math.sin(this.t * 1.1) * .18; this.y += (by - this.y) * Math.min(1, dt * 2.2); this.th += ((-.035 + Math.sin(this.t * .8) * .012 - .05 * sstep(1 - this.restT / 2.5) * Math.min(1, this.V / 20)) - this.th) * Math.min(1, dt * 1.5); this.ph += (Math.sin(this.t * .6) * .02 - this.ph) * Math.min(1, dt); const nx = this.x + this.fvx * dt, nz = this.z + this.fvz * dt; this.env.surface(nx, nz, o); if (o.w) { this.x = nx; this.z = nz; } else { this.fvx = this.fvz = 0; this.env.surface(this.x, this.z, o); } this.engOn = 0; this.vy = 0; return; }
    this.fvy -= G0 * dt * (1 - Math.min(1, (this.fvy / 75) ** 2)); this.fvx *= 1 - .05 * dt; this.fvz *= 1 - .05 * dt; const nx = this.x + this.fvx * dt, nz = this.z + this.fvz * dt; const o2 = this._o2 ||= {}; this.env.surface(nx, nz, o2); if (o2.h < this.y + 2) { this.x = nx; this.z = nz; } else { this.fvx *= -.3; this.fvz *= -.3; } this.y += this.fvy * dt; this.vy = this.fvy; this.env.surface(this.x, this.z, o); const hi = this.y - o.h;
    const pt = hi > 12 ? clamp(this.fvy * .009, -.32, .1) : 0; this.th += (pt - this.th) * Math.min(1, dt * (hi > 12 ? .8 : 2.5)); this.ph += ((hi > 25 ? Math.sin(this.t * .7) * .18 : 0) - this.ph) * Math.min(1, dt * 1.6); this.gam = 0;
    if (this.y <= o.h) { this.y = o.h; if (o.w) return this.enterWater(); if (this.fvy < -5) { this.ev('thud', { v: -this.fvy }); this.fvy = Math.min(5, -this.fvy * .16); } else this.fvy = 0; const k = Math.exp(-dt * 1.2); this.fvx *= k; this.fvz *= k; if (Math.hypot(this.fvx, this.fvz) < .6 && Math.abs(this.fvy) < .5 && Math.abs(this.th) < .02) { this.mode = 'ground'; this.V = 0; this.th = 0; this.gear = 1; this.gearPos = 1; this.park = 1; this.ev('settled'); } }
    this.V = Math.hypot(this.fvx, this.fvz); }
  enterWater() { const v = Math.abs(this.V) || Math.hypot(this.fvx || 0, this.fvz || 0); if (this.mode !== 'loose') { this.fvx = Math.sin(this.chi) * this.V * .8; this.fvz = -Math.cos(this.chi) * this.V * .8; } this.mode = 'water'; this.restT = 0; this.thr = 0; this.rev = 0; if (this.ap) this.ap.drop?.(); this.ev('splash', { v }); }
}
