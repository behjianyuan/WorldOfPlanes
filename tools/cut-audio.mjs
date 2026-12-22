// Cuts MP3s on frame boundaries (no re-encode). Usage: node tools/cut-audio.mjs <srcDir> <outDir>
import fs from 'node:fs';
const [, , I, O] = process.argv;
const BR = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const cuts = [['cabin_idle', 268933, 18, 34], ['cabin_takeoff', 268933, 114, 138], ['cabin_cruise', 249439, 8, 28], ['cabin_reverse', 249439, 66, 84], ['ext_takeoff', 436511, 47.5, 56.5]];
for (const [n, id, a, b] of cuts) {
  const d = fs.readFileSync(`${I}/${id}.mp3`); let p = 0, t = 0; const out = [];
  if (d.toString('latin1', 0, 3) === 'ID3') p = 10 + ((d[6] << 21) | (d[7] << 14) | (d[8] << 7) | d[9]);
  while (p < d.length - 4) { if (d[p] !== 0xff || (d[p + 1] & 0xe0) !== 0xe0) { p++; continue; } const v = (d[p + 1] >> 3) & 3, mp1 = v === 3, sr = [44100, 48000, 32000][(d[p + 2] >> 2) & 3] / (v === 3 ? 1 : v === 2 ? 2 : 4), br = BR[mp1 ? 1 : 2][d[p + 2] >> 4] * 1000; if (!br || !sr) { p++; continue; } const L = Math.floor((mp1 ? 144 : 72) * br / sr) + ((d[p + 2] >> 1) & 1); if (t >= a && t < b) out.push(d.subarray(p, p + L)); t += (mp1 ? 1152 : 576) / sr; p += L; }
  fs.writeFileSync(`${O}/${n}.mp3`, Buffer.concat(out)); console.log(n, t.toFixed(0) + 's src', (Buffer.concat(out).length / 1024 | 0) + 'KB');
}
