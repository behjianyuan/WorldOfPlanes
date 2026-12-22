// Every airport, every runway end: taxi from the farthest usable stand and end up lined up.  node tests/taxi.mjs [KUL,PEN]
import fs from 'node:fs';
import { loadPort, surface, PORTS, wrap } from '../js/geo.js';
import { FLEET } from '../js/fleet.js';
import { Flight } from '../js/sim.js';
import { TaxiNet, PathFollower, lineUp } from '../js/taxi.js';
let n = 0, bad = 0;
for (const id of process.argv[2]?.split(',') || Object.keys(PORTS)) {
  const P = loadPort(id, JSON.parse(fs.readFileSync(new URL(`../data/${id}.json`, import.meta.url)))), net = new TaxiNet(P), env = { surface: (x, z, o) => surface([P], x, z, 5, o), paved: () => 1, terrainAhead: () => 0 };
  for (const E of P.ends) for (const k of ['A320', 'B789', 'B779']) {
    const st = P.stands[(P.stands.length * .6) | 0], r = net.toRunway(st, E); if (!r) { console.log(id, E.id, 'NO ROUTE'); bad++; continue; }
    const f = new Flight(FLEET[k], env); f.mass = FLEET[k].mlw; f.fuel = 1e5; f.engOn = 1; const i = Math.max(0, r.edges.findIndex(e => e.t !== 1)), R = lineUp(net.poly(r), E, f, i).slice(i), fol = new PathFollower(R, { stop: true });
    f.psi = fol.point(0)[2]; f.x = R[0][0] - Math.sin(f.psi) * f.wb; f.z = R[0][1] + Math.cos(f.psi) * f.wb; f.y = P.y; f.park = 0; let t = 0, off = 0; const dt = 1 / 30;
    while (!fol.done && t < 2400) { fol.update(f); f.ctl.steer = fol.steer / 1.25; f.thr = f.V < fol.v ? .22 : 0; f.ctl.brake = f.V > fol.v + .5 ? .5 : 0; f.step(dt); t += dt; off = Math.max(off, fol.off); }
    const c = Math.abs((f.x - E.sx) * Math.cos(E.h) + (f.z - E.sz) * Math.sin(E.h)), a = (f.x - E.sx) * Math.sin(E.h) - (f.z - E.sz) * Math.cos(E.h), h = Math.abs(wrap(f.psi - E.h)) * 57.3, ok = fol.done && c < 4 && h < 6 && f.mode === 'ground'; n++; if (!ok) bad++;
    if (!ok || process.env.V) console.log(id, E.id, k, ok ? 'ok' : 'FAIL', `${(t / 60).toFixed(1)}min route ${fol.total | 0}m off ${off.toFixed(0)}m cross ${c.toFixed(1)} hdg ${h.toFixed(0)} runway used ${a | 0}/${E.len | 0} ${f.mode}`);
  }
}
console.log(`${n - bad}/${n} lined up`); process.exitCode = bad ? 1 : 0;
