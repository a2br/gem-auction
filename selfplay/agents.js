'use strict';
// Players for simulated games, and a function that plays one game.
// An agent spec is { kind: 'genes', genes } (a self-play genome), { kind: 'classic' }
// (the old hand-tuned bot) or one of the simple baselines below.

const E = require('../src/engine');
const policy = require('../src/bots/policy');
const classic = require('./classic');

const CLASSIC = { ...classic.DEFAULTS, samples: 100 };
const SHAPES = ['rock', 'paper', 'scissors'];

// Everything but the bid: random rock-paper-scissors, random reveal.
function simpleMove(state, id, rng, bidFn) {
  const v = E.viewFor(state, id);
  const me = v.players.find((p) => p.id === id);
  if (v.phase === 'bidding') return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bidFn(v, me, rng)))) };
  if (v.phase === 'rps') return { type: 'rps', choice: SHAPES[Math.floor(rng() * 3)] };
  return { type: 'reveal', gem: me.hand[Math.floor(rng() * me.hand.length)] };
}

const BASELINES = {
  // Never bids: picks up whatever nobody else wants.
  passive: () => 0,
  // A random bid up to 15 on every lot.
  random: (v, me, rng) => rng() * Math.min(15, me.coins),
  // Bids 3 coins on every lot.
  fixed3: () => 3,
  // Pays near chart value for treasure, locks all coins on investments.
  greedy: (v, me) => (v.lot.kind === 'treasure' ? v.lot.effectiveGems * v.chart.values[3] * 0.9 : v.lot.kind === 'invest' ? me.coins : 0),
};

function makeAgent(spec) {
  if (spec.kind === 'genes') {
    const P = policy.normalize(spec.genes);
    return (s, id, rng) => policy.decide(E.viewFor(s, id), rng, P);
  }
  if (spec.kind === 'classic') return (s, id, rng) => classic.decide(s, id, rng, CLASSIC);
  const bid = BASELINES[spec.kind];
  if (!bid) throw new Error('unknown agent ' + spec.kind);
  return (s, id, rng) => simpleMove(s, id, rng, bid);
}

/** Plays one game; agents[i] sits in seat i. Returns each seat's final total. */
function playGame(agents, seed, chart) {
  const n = agents.length;
  const s = E.createGame(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), { seed, chart });
  const rng = E.makeRng((seed * 2654435761) >>> 0);
  let guard = 0;
  while (s.phase !== 'over') {
    const id = E.waitingOn(s)[0];
    E.applyAction(s, id, agents[+id.slice(1)](s, id, rng));
    if (++guard > 2000) throw new Error('game did not end');
  }
  return s.result.scores.map((x) => x.total);
}

/** Pairwise result of each seat: share of the other seats it beat (ties count half). */
function pairwise(totals) {
  return totals.map((t, i) => {
    let w = 0;
    totals.forEach((u, j) => { if (j !== i) w += t > u ? 1 : t === u ? 0.5 : 0; });
    return w / (totals.length - 1);
  });
}

/** 1/k for each of the k players with the best total, 0 for the rest. */
function winShare(totals) {
  const best = Math.max(...totals);
  const k = totals.filter((t) => t === best).length;
  return totals.map((t) => (t === best ? 1 / k : 0));
}

module.exports = { makeAgent, playGame, pairwise, winShare, BASELINES };
