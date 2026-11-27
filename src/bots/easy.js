'use strict';
// The easy bot, for new players. It values a gem at what its colour would be
// worth with the gems shown now plus its own hand, without guessing what the
// other hands hold, and its bids are noisy, so it often overpays or misses.

function decide(v, rng = Math.random) {
  const me = v.players.find((p) => p.id === v.me);
  const vals = v.chart.values;
  const inHand = (g) => me.hand.filter((h) => h === g).length;
  const worth = (g) => vals[Math.min(v.valueDisplay[g] + inHand(g), vals.length - 1)];

  if (v.phase === 'bidding' && !me.hasBid) {
    const lot = v.lot;
    let bid = 0;
    if (lot.kind === 'treasure') {
      const gems = v.gemOffer.filter(Boolean).slice(0, lot.effectiveGems);
      bid = gems.reduce((a, g) => a + worth(g), 0) * (0.15 + rng() * 0.5);
    } else if (lot.kind === 'invest') {
      bid = rng() < 0.5 ? lot.amount * rng() : 0;
    } else {
      bid = rng() < 0.4 ? lot.amount * 0.3 * rng() : 0;
    }
    return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bid))) };
  }

  if (v.phase === 'rps' && v.rps.tied.includes(me.id) && !v.rps.myChoice) {
    return { type: 'rps', choice: ['rock', 'paper', 'scissors'][Math.floor(rng() * 3)] };
  }

  if (v.phase === 'reveal' && v.pendingReveal === me.id) {
    // The colour that adds most to its own collection, otherwise any.
    let best = null;
    for (const g of new Set(me.hand)) {
      const gain = (vals[Math.min(v.valueDisplay[g] + 1, vals.length - 1)] - vals[Math.min(v.valueDisplay[g], vals.length - 1)]) * me.gems[g] + rng();
      if (!best || gain > best.gain) best = { g, gain };
    }
    return { type: 'reveal', gem: best.g };
  }
  return null;
}

module.exports = { name: 'easy', label: 'Easy', decide };
