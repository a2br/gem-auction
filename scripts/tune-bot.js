const E = require('../src/engine');
const bot = require('../src/bots/default');
const GAMES = +process.env.GAMES || 80;
function play(n, seat, xStrat, P, seed) {
  const s = E.createGame(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: '' })), { seed, chart: 'ABCDE'[seed % 5] });
  const rng = E.makeRng(seed * 13 + 1);
  while (s.phase !== 'over') { const id = E.waitingOn(s)[0];
    let a; if (id === 'p' + seat) a = xStrat(s, id, rng); else a = bot.decide(E.viewFor(s, id), rng, P);
    E.applyAction(s, id, a); }
  return s.result.winners.includes('p' + seat) ? 1 / s.result.winners.length : 0;
}
const fixed = (k) => (s, id, rng) => { const v = E.viewFor(s, id); const me = v.players.find(p => p.id === id);
  if (v.phase === 'bidding') return { type: 'bid', amount: Math.min(k, me.bidCap) }; return bot.decide(E.viewFor(s, id), rng, { ...bot.DEFAULTS, samples: 60 }); };
function score(P) {
  let worst = 0; const detail = [];
  for (const n of [3, 4, 5]) for (const k of [2, 3, 5]) {
    let w = 0; for (let g = 0; g < GAMES; g++) w += play(n, g % n, fixed(k), P, 1000 + g);
    const ratio = (w / GAMES) * n; detail.push(`${n}p/${k}:${ratio.toFixed(2)}`); worst = Math.max(worst, ratio);
  }
  return { worst, detail: detail.join(' ') };
}
const rnd = (a, b) => a + Math.random() * (b - a);
let best = { P: { ...bot.DEFAULTS, samples: 60 } }; best.s = score(best.P);
console.log('default', best.s.worst.toFixed(2), best.s.detail);
for (let i = 0; i < (+process.env.ITERS || 30); i++) {
  const P = { shade: rnd(0.3, 0.8), shadePerOpp: rnd(0, 0.08), shadeJitter: rnd(0, 0.3), floor: rnd(0, 7),
    going: rnd(0.4, 1.6), goingJitter: rnd(0, 0.8), myRate: rnd(0.2, 1.4), investFrac: rnd(0.1, 0.5), investMult: rnd(0.2, 1.5), loan: rnd(0, 0.6), samples: 60 };
  const sc = score(P);
  if (sc.worst < best.s.worst) { best = { P, s: sc }; console.log(i, 'BEST', sc.worst.toFixed(2), sc.detail, JSON.stringify(P)); }
}
console.log('FINAL', JSON.stringify(best.P));
