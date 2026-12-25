// Radio calls between the pilot and air traffic control: spoken with the browser's own speech voices, and shown as captions.
const DIG = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'], SIDE = { L: ' left', R: ' right', C: ' centre', '': '' };
/** Radio wording: "runway 14L" is said "runway one four left", flight "372" is said "three seven two". */
const ABC = 'Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu'.split(' ');
export const spoken = t => t.replace(/ via ([A-Z0-9, ]+)/g, (_, v) => ' via ' + v.replace(/[A-Z]/g, c => ABC[c.charCodeAt(0) - 65] + ' ').replace(/\d/g, d => DIG[d] + ' ')).replace(/runway (\d)(\d)([LRC]?)/gi, (_, a, b, s) => `runway ${DIG[a]} ${DIG[b]}${SIDE[s]}`).replace(/\b\d{3}\b/g, n => [...n].map(d => DIG[d]).join(' '));
/** Radio call sign by livery. AirAsia's real call sign is "Red Cap". */
export const CALLSIGN = { mh: 'Malaysian', bungaraya: 'Malaysian', mh380: 'Malaysian', airasia: 'Red Cap', emirates: 'Emirates', cathay80: 'Cathay', cathayart: 'Cathay', boeing: 'Boeing', max: 'Boeing', b777x: 'Boeing', b787: 'Boeing', airbus: 'Airbus', carbon: 'Airbus', belugaxl: 'Beluga', honu1: 'All Nippon', honu2: 'All Nippon', honu3: 'All Nippon', anar2: 'All Nippon', cipoke: 'Dynasty', antonov: 'Antonov', ba: 'Speedbird', af: 'Air France' };
export class Radio {
  /** click(): plays the key-up click. on(): false when sound is muted. show(text): puts up the caption. */
  constructor(click, on, show) { Object.assign(this, { click, on, show }); this.run = 0; this.busy = false; this.wait = []; }
  stop() { this.run++; this.busy = false; this.wait = []; globalThis.speechSynthesis?.cancel(); }
  /** Like say(), but waits its turn if a call is still being spoken (autopilot plays the calls one after another). */
  queue(lines, station, done) { if (this.busy) this.wait.push([lines, station, done]); else this.say(lines, station, done); }
  /** lines: [['me' | 'atc', text], ...] said one after another; station is the controller's name; done() runs after the last one. */
  say(lines, station, done) { const id = ++this.run, S = globalThis.speechSynthesis, next = i => { if (id !== this.run) return; if (i >= lines.length) { this.busy = false; done?.(); if (!this.busy && this.wait.length) this.say(...this.wait.shift()); return; } const [who, text] = lines[i]; let over = false; const end = () => { if (over) return; over = true; setTimeout(() => next(i + 1), who === 'me' ? 900 + Math.random() * 1800 : 600); };
      this.show(`${who === 'me' ? 'You' : station}: ${text}`); if (this.on()) this.click(); setTimeout(end, 1200 + text.length * 65); // the timer also covers browsers with no speech, or speech that never reports its end
      if (S && this.on()) { const u = new SpeechSynthesisUtterance(spoken(text)), V = S.getVoices().filter(v => /^en/i.test(v.lang)), me = V.find(v => /en-US/i.test(v.lang)) || V[0], atc = V.find(v => v !== me && /en-(GB|AU|IN|SG)/i.test(v.lang)) || V.find(v => v !== me) || me;
        if (me) u.voice = who === 'me' ? me : atc; u.rate = who === 'me' ? 1.15 : 1.25; u.pitch = who === 'me' ? 1.05 : .8; u.volume = .9; const t0 = performance.now(), least = 900 + text.length * 30; u.onend = () => setTimeout(end, Math.max(0, least - (performance.now() - t0))); S.speak(u); /* a voice that fails at once must not flash the caption past */ } };
    S?.cancel(); this.busy = true; next(0); }
}
