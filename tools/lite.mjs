// Writes data/lite.json: the runways of every airport, a few hundred bytes each. The game opens with this alone and
// fetches an airport's full file only when it is needed (js/main.js need()). Run after building or rebuilding any airport: node tools/lite.mjs
import fs from 'fs';
const out = {}; for (const f of fs.readdirSync('data')) { const m = /^([A-Z]{3})\.json$/.exec(f); if (m) out[m[1]] = { rw: JSON.parse(fs.readFileSync('data/' + f)).rw }; }
fs.writeFileSync('data/lite.json', JSON.stringify(out)); console.log(Object.keys(out).length, 'airports,', fs.statSync('data/lite.json').size, 'bytes');
