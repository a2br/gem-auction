// Seeded games between any mix of bots, with each bot's win rate.
//
//   node training/eval/arena.ts                          expert vs medium vs easy, 200 games
//   node training/eval/arena.ts hard,medium,medium,easy 500
//
// Seats rotate every game so no bot keeps the same seat, and the value chart
// cycles through A to E. The same arguments always give the same result.
import * as E from '../../src/game/engine.ts';
import { names, decideFor } from '../../src/game/bots/index.ts';

const lineup = (process.argv[2] || 'expert,medium,easy').split(',').map((s) => s.trim());
const games = Number(process.argv[3]) || 200;
if (lineup.length < 3 || lineup.length > 5) throw new Error('Give 3 to 5 bots, e.g. expert,medium,easy');
for (const k of lineup) if (!names.includes(k)) throw new Error(`Unknown bot "${k}". Bots: ${names.join(', ')}`);

const stats = new Map([...new Set(lineup)].map((k) => [k, { seats: 0, wins: 0, score: 0 }]));
for (let g = 0; g < games; g++) {
  const order = lineup.map((_, i) => lineup[(i + g) % lineup.length]);
  const s = E.createGame(order.map((k, i) => ({ id: `p${i}`, name: k, isBot: true })), { seed: g + 1, chart: 'ABCDE'[g % 5] });
  const rng = E.makeRng(g * 7919 + 1);
  while (!s.result) {
    const id = E.waitingOn(s)[0];
    E.applyAction(s, id, decideFor(s, id, order[Number(id.slice(1))], rng));
  }
  for (const sc of s.result.scores) {
    const st = stats.get(order[Number(sc.id.slice(1))]);
    if (!st) continue;
    st.seats += 1;
    st.score += sc.total;
    if (s.result.winners.includes(sc.id)) st.wins += 1 / s.result.winners.length;
  }
}

const fair = 1 / lineup.length;
console.log(`${games} games, ${lineup.length} players: ${lineup.join(', ')}  (a fair share of wins is ${(fair * 100).toFixed(0)}%)\n`);
console.log('bot        win rate   vs fair   avg score');
for (const [k, st] of stats) {
  const rate = st.wins / st.seats;
  console.log(`${k.padEnd(10)} ${(rate * 100).toFixed(1).padStart(6)}%   ${(rate / fair).toFixed(2).padStart(6)}   ${(st.score / st.seats).toFixed(1).padStart(8)}`);
}
