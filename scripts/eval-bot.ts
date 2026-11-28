// How often simple strategies beat the bots: one exploiter at a table of bots
// of one level (default expert), at 3, 4 and 5 players.
//
//   node scripts/eval-bot.ts [level]        GAMES=200 by default
//
// Printed: the exploiter's wins / its fair share. Below 1 means the bots beat it.
// For seeded games between any mix of levels, see scripts/arena.ts.

import * as E from '../src/engine.ts';
import { bots, names, known } from '../src/bots/index.ts';
import { makeAgent, playGame, winShare } from '../selfplay/agents.ts';
import type { Agent } from '../selfplay/agents.ts';
import type { OwnPlayerView, Rng, View } from '../src/types.ts';

const level = known(process.argv[2] || 'expert');
const GAMES = +(process.env.GAMES ?? '') || 200;
const asAgent = (name: string): Agent => (s, id, rng) => bots[name].decide(E.viewFor(s, id), rng);
const botAgent = asAgent(level);

// Fixed bids, as in the old tuning script, with the bots' own reveal choices.
const fixedBid = (bidFn: (v: View, me: OwnPlayerView, rng: Rng) => number): Agent => (s, id, rng) => {
  const v = E.viewFor(s, id);
  const me = v.players.find((p): p is OwnPlayerView => p.id === id && p.hand !== null);
  if (v.phase === 'bidding' && me && me.bidCap !== null) return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bidFn(v, me, rng)))) };
  return botAgent(s, id, rng);
};
const X: Record<string, Agent> = {};
for (const k of [1, 2, 3, 4, 5, 6, 8, 10]) X[`fixed ${k}`] = fixedBid(() => k);
X['treasure 6'] = fixedBid((v) => (v.lot?.kind === 'treasure' ? 6 * v.lot.effectiveGems : 0));
for (const kind of ['passive', 'random', 'greedy', 'classic']) X[kind] = makeAgent({ kind });
for (const k of names) if (k !== level) X[bots[k].label.toLowerCase()] = asAgent(k);
X['v1 expert'] = makeAgent({ kind: 'v1', level: 'expert' });
X['ed1 expert'] = makeAgent({ kind: 'edition1', level: 'expert' });

console.log(`one exploiter vs ${bots[level].label} bots; wins / fair share (<1: the bots beat it)`);
console.log('exploiter      3p    4p    5p');
let worst = 0;
for (const [name, agent] of Object.entries(X)) {
  const row = [3, 4, 5].map((n) => {
    let w = 0;
    for (let g = 0; g < GAMES; g++) {
      const seat = g % n;
      const agents = new Array<Agent>(n).fill(botAgent);
      agents[seat] = agent;
      w += winShare(playGame(agents, 5000 + g, 'ABCDE'[g % 5]))[seat] * n;
    }
    return w / GAMES;
  });
  worst = Math.max(worst, ...row);
  console.log(`${name.padEnd(12)} ${row.map((r) => r.toFixed(2).padStart(5)).join(' ')}`);
}
console.log('WORST', worst.toFixed(2));
