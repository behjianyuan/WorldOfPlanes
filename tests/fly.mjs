// Headless full-flight check: node tests/fly.mjs KUL PEN B738 [more triples...]. Optional env: DEP=14L ARR=22 (runway ends), SKIP=1 (jump to 10,000 ft)
import fs from 'node:fs';
import { loadPort, surface, KT, FT, NM, D2R, PORTS, setCentre } from '../js/geo.js';
{ const [a, b] = [PORTS[process.argv[2]], PORTS[process.argv[3]]]; if (a && b) setCentre(Math.round(a.lon + ((b.lon - a.lon + 540) % 360 - 180) / 2)); } // as main.js centre(): the short way round
import { FLEET } from '../js/fleet.js';
import { Flight } from '../js/sim.js';
import { Autopilot, pickRunway, pickDeparture, lightLoad, estimate, landingCheck } from '../js/autopilot.js';
import { TaxiNet, PathFollower, lineUp } from '../js/taxi.js';
const port = k => loadPort(k, JSON.parse(fs.readFileSync(new URL(`../data/${k}.json`, import.meta.url))));
const a = process.argv.slice(2), V = !!process.env.V;
for (let n = 0; n < a.length; n += 3) {
  const A = port(a[n]), B = port(a[n + 1]), s = FLEET[a[n + 2]], ports = [A, B], env = { surface: (x, z, o) => surface(ports, x, z, 5, o), paved: () => 1, terrainAhead: () => 0 }, f = new Flight(s, env), net = new TaxiNet(A);
  f.mass = Math.min(s.mlw * .97, s.mtow * .85); f.fuel = 1e5; f.engOn = 1; const st = A.stands.filter(q => q.contact && q.c >= s.span * .9)[2] || A.stands[0], E = A.ends.find(e => e.id === process.env.DEP) || pickDeparture(A, s, f.mass, B.x, B.z, st, net), r = net.toRunway(st, E), D = B.ends.find(e => e.id === process.env.ARR) || pickRunway(B, s, f.mass, A.x, A.z), est = estimate(s, f.mass, Math.hypot(A.x - B.x, A.z - B.z) * 1.03 + 38000, r.len);
  f.mass = lightLoad(s, f.mass, 3000, E.len).m;
  // taxi
  const pts = net.poly(r); let k = r.edges.findIndex(e => e.t !== 1); k = Math.max(0, k); const P = lineUp(pts, E, f, k).slice(k), fol = new PathFollower(P, { stop: true }); f.psi = fol.point(0)[2]; f.x = P[0][0] - Math.sin(f.psi) * f.wb; f.z = P[0][1] + Math.cos(f.psi) * f.wb; f.y = A.y; f.park = 0; let t = 0, maxOff = 0; const dt = 1 / 30;
  while (!fol.done && t < 2400) { fol.update(f); f.ctl.steer = fol.steer / 1.25; f.thr = f.V < fol.v ? .22 : 0; f.ctl.brake = f.V > fol.v + .5 ? .5 : 0; f.step(dt); t += dt; maxOff = Math.max(maxOff, fol.off); }
  const taxi = t; const cross = Math.abs((f.x - E.sx) * Math.cos(E.h) + (f.z - E.sz) * Math.sin(E.h));
  // take-off from the runway start
  f.x = E.sx + Math.sin(E.h) * 40; f.z = E.sz - Math.cos(E.h) * 40; f.psi = f.chi = E.h; f.V = 0; f.ctl = { x: 0, y: 0, yaw: 0, brake: 0 }; f.flap = 2; const ap = (f.ap = new Autopilot(f, env)); ap.plan(B, D, E); t = 0; const m0 = f.mass; let lift = 0, mx = 0, ph = '', stallT = 0;
  while (t < 14400) { if (f.mode === 'ground' && !f.td) { f.thr = 1; const c = (f.x - E.sx) * Math.cos(E.h) + (f.z - E.sz) * Math.sin(E.h); f.ctl.steer = Math.max(-1, Math.min(1, -c * .05)); f.ctl.y = f.ias > f.vr ? .8 : 0; } else { if (!lift) { lift = Math.hypot(f.x - E.sx, f.z - E.sz); ap.engage(); if (process.env.SKIP) ap.skip(); f.ctl.steer = null; } if (f.mode === 'air') ap.update(dt); else break; }
    f.step(dt); t += dt; mx = Math.max(mx, f.y / FT); if (f.stall) stallT += dt; if (V && (ap.phase !== ph || Math.round(t / dt) % 5400 === 0)) { ph = ap.phase; console.log('  ', (t / 60).toFixed(1), ph, 'alt', f.y / FT | 0, 'ias', f.ias | 0, 'vT', ap.vT | 0, 'thr', f.thr.toFixed(2), 'gam', (f.gam / D2R).toFixed(1), 'pit', (f.th / D2R).toFixed(1), 'togo', (ap.togo / NM).toFixed(1), 'xtk', ap.xtk | 0, 'fl', f.flap); } }
  const L = ap.locDev(), tdz = -L.along; const air = t; f.arm = 1; while (f.V > 9 && t < 14400) { ap.rollout(); f.ctl.x = 0; f.step(dt); t += dt; } const run = -ap.locDev().along;
  console.log(`${a[n]}-${a[n + 1]} ${s.short} ${(m0 / 1000) | 0}t RW${E.id}->${D.id}`, `taxi ${(taxi / 60).toFixed(1)}min off ${maxOff.toFixed(1)}m end ${cross.toFixed(1)}m | roll ${lift | 0}m | FL${(mx / 100) | 0} | air ${(air / 60).toFixed(1)}min est ${(est.air / 60).toFixed(1)} | block ${((air + taxi + 300) / 60).toFixed(0)}min | td ${f.td?.fpm | 0}fpm ${f.td?.ias | 0}kt vref ${f.vref | 0} @${tdz | 0}m x${L.x.toFixed(1)} | roll-out ${(t - air).toFixed(0)}s, ${run | 0}/${D.lda | 0}m rev ${f.rev} ok=${landingCheck(s, f.mass, D).ok} stall ${stallT.toFixed(1)}s burn ${((m0 - f.mass) / 1000).toFixed(1)}t`);
}
