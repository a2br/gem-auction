const E = require('../src/engine');
const bot = require('../src/bots/default');
const P = JSON.parse(process.argv[2] || 'null') || { ...bot.DEFAULTS };
P.samples = 100;
const GAMES = +process.env.GAMES || 200;
const OLD = { ...bot.DEFAULTS, samples: 100 };
function play(n, seat, xStrat, seed) {
  const s = E.createGame(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: '' })), { seed, chart: 'ABCDE'[seed % 5] });
  const rng = E.makeRng(seed * 13 + 1);
  while (s.phase !== 'over') { const id = E.waitingOn(s)[0];
    E.applyAction(s, id, id === 'p' + seat ? xStrat(s, id, rng) : bot.decide(E.viewFor(s, id), rng, P)); }
  return s.result.winners.includes('p' + seat) ? 1 / s.result.winners.length : 0;
}
const bidWith = (f) => (s, id, rng) => { const v = E.viewFor(s, id); const me = v.players.find(p => p.id === id);
  if (v.phase === 'bidding') return { type: 'bid', amount: Math.max(0, Math.min(Math.round(f(v, me, rng)), me.bidCap)) }; return bot.decide(E.viewFor(s, id), rng, OLD); };
const X = {};
for (const k of [1, 2, 3, 4, 5, 6, 7, 8, 10]) X['fix' + k] = bidWith(() => k);
X.random = bidWith((v, me, r) => r() * Math.min(15, me.coins));
X.greedy = bidWith((v, me) => v.lot.kind === 'treasure' ? v.lot.effectiveGems * v.chart.values[3] * 0.9 : v.lot.kind === 'invest' ? me.coins : 0);
X.treas6 = bidWith((v) => v.lot.kind === 'treasure' ? 6 * v.lot.effectiveGems : 0);
X.oldbot = (s, id, rng) => bot.decide(E.viewFor(s, id), rng, OLD);
let worst = 0; const out = [];
for (const [name, f] of Object.entries(X)) { const row = [];
  for (const n of [3, 4, 5]) { let w = 0; for (let g = 0; g < GAMES; g++) w += play(n, g % n, f, 5000 + g); const r = w / GAMES * n; row.push(r.toFixed(2)); worst = Math.max(worst, r); }
  out.push(`${name.padEnd(7)} ${row.join('  ')}`); }
console.log('exploiter  3p    4p    5p   (win rate / fair share; <1 means the bots beat it)'); console.log(out.join('\n')); console.log('WORST', worst.toFixed(2));
