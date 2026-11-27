'use strict';
// How often simple strategies beat the bots: one exploiter at a table of bots
// of one level (default expert), at 3, 4 and 5 players.
//
//   node scripts/eval-bot.js [level]        GAMES=200 by default
//
// Printed: the exploiter's wins / its fair share. Below 1 means the bots beat it.

const E = require('../src/engine');
const bot = require('../src/bot');
const { makeAgent, playGame, winShare } = require('../selfplay/agents');

const level = bot.validLevel(process.argv[2] || 'expert');
const GAMES = +process.env.GAMES || 200;
const botAgent = makeAgent({ kind: 'genes', genes: bot.LEVELS[level].genes });

// Fixed bids, as in the old tuning script, with the bots' own reveal choices.
const fixedBid = (bidFn) => (s, id, rng) => {
  const v = E.viewFor(s, id);
  const me = v.players.find((p) => p.id === id);
  if (v.phase === 'bidding') return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bidFn(v, me, rng)))) };
  return botAgent(s, id, rng);
};
const X = {};
for (const k of [1, 2, 3, 4, 5, 6, 8, 10]) X[`fixed ${k}`] = fixedBid(() => k);
X['treasure 6'] = fixedBid((v) => (v.lot.kind === 'treasure' ? 6 * v.lot.effectiveGems : 0));
for (const kind of ['passive', 'random', 'greedy', 'classic']) X[kind] = makeAgent({ kind });
for (const k of bot.LEVEL_KEYS) if (k !== level) X[bot.LEVELS[k].name.toLowerCase()] = makeAgent({ kind: 'genes', genes: bot.LEVELS[k].genes });

console.log(`one exploiter vs ${bot.LEVELS[level].name} bots; wins / fair share (<1: the bots beat it)`);
console.log('exploiter      3p    4p    5p');
let worst = 0;
for (const [name, agent] of Object.entries(X)) {
  const row = [3, 4, 5].map((n) => {
    let w = 0;
    for (let g = 0; g < GAMES; g++) {
      const seat = g % n;
      const agents = Array(n).fill(botAgent);
      agents[seat] = agent;
      w += winShare(playGame(agents, 5000 + g, 'ABCDE'[g % 5]))[seat] * n;
    }
    return w / GAMES;
  });
  worst = Math.max(worst, ...row);
  console.log(`${name.padEnd(12)} ${row.map((r) => r.toFixed(2).padStart(5)).join(' ')}`);
}
console.log('WORST', worst.toFixed(2));
