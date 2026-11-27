'use strict';
// The hand-tuned bot that shipped before the self-play bots, kept as a fixed
// benchmark ("Classic"). It only reads what its own seat could see (its hand
// plus public information), via viewFor().
//
// Idea: coins and gems are both just points at the end, so a gem is worth its
// expected final value, and paying less than that is profit. The bot estimates
// each colour's final value-display count (shown cards + its own hand, which will
// all be revealed eventually + a share of the cards hidden in other hands), reads
// the chart, adds mission bonuses, and bids a fraction of that value.

const C = require('../src/config');
const { viewFor } = require('../src/engine');

// Expected final value per gem of each colour, by sampling how the cards I
// cannot see might be split between other hands (revealed at the end) and the deck.
function expectedValues(v, me, rng, samples = 300) {
  const mine = (g) => me.hand.filter((h) => h === g).length;
  const pool = [];
  for (const g of v.gemTypes) {
    const seen = v.valueDisplay[g] + mine(g)
      + v.players.reduce((a, p) => a + p.gems[g], 0)
      + v.gemOffer.filter((x) => x === g).length;
    for (let k = seen; k < C.PER_TYPE; k++) pool.push(g);
  }
  const othersHand = v.players.filter((p) => p.id !== me.id).reduce((a, p) => a + p.handCount, 0);
  const vals = v.chart.values;
  const sum = Object.fromEntries(v.gemTypes.map((g) => [g, 0]));
  const base = Object.fromEntries(v.gemTypes.map((g) => [g, v.valueDisplay[g] + mine(g)]));
  for (let s = 0; s < samples; s++) {
    const cnt = { ...base };
    const p = pool.slice();
    for (let k = 0; k < othersHand && p.length; k++) {
      const j = Math.floor(rng() * p.length);
      cnt[p[j]] += 1;
      p[j] = p[p.length - 1]; p.pop();
    }
    for (const g of v.gemTypes) sum[g] += vals[Math.min(cnt[g], vals.length - 1)];
  }
  return Object.fromEntries(v.gemTypes.map((g) => [g, sum[g] / samples]));
}

function valueAt(v, count) {
  const vals = v.chart.values;
  const c = Math.max(0, Math.min(vals.length - 1, count));
  const lo = Math.floor(c);
  const hi = Math.min(vals.length - 1, lo + 1);
  return vals[lo] + (vals[hi] - vals[lo]) * (c - lo);
}

function missionValue(v, gems) {
  // Full reward for missions completed, partial credit for progress.
  let total = 0;
  for (const m of v.missions) {
    const need = Object.entries(m.required);
    const size = need.reduce((a, [, c]) => a + c, 0);
    const have = need.reduce((a, [g, c]) => a + Math.min(c, gems[g]), 0);
    total += have === size ? m.reward : m.reward * (have / size) * 0.35;
  }
  return total;
}

function treasureWorth(v, me, gems, est) {
  const after = { ...me.gems };
  for (const g of gems) after[g] += 1;
  const gemPart = gems.reduce((a, g) => a + est[g], 0);
  return gemPart + missionValue(v, after) - missionValue(v, me.gems);
}

// Tuned by simulation (see scripts/tune-bot.js): these settings beat fixed-bid,
// random, greedy and earlier bot strategies at 3, 4 and 5 players.
const DEFAULTS = {
  shade: 0.30, shadePerOpp: 0.0, shadeJitter: 0.03, floor: 5.2,
  going: 0.58, goingJitter: 0.64, myRate: 0.31,
  investFrac: 0.35, investMult: 0.24, loan: 0.57, samples: 300,
};

function decide(state, playerId, rng = Math.random, P = DEFAULTS) {
  const v = viewFor(state, playerId);
  const me = v.players.find((p) => p.id === playerId);
  const opps = v.players.filter((p) => p.id !== playerId);

  if (v.phase === 'bidding' && !me.hasBid) {
    const lot = v.lot;
    let bid = 0;
    if (lot.kind === 'treasure') {
      const est = expectedValues(v, me, rng, P.samples);
      const gems = v.gemOffer.filter(Boolean).slice(0, lot.effectiveGems);
      const worth = treasureWorth(v, me, gems, est);
      // Shade the bid below value (more bidders -> less shading), never let a
      // valuable lot go for pennies, keep a little cash early on.
      const shade = P.shade + P.shadePerOpp * opps.length + rng() * P.shadeJitter;
      bid = worth * shade;
      if (worth >= 6) bid = Math.max(bid, Math.min(worth * 0.8, P.floor + rng() * 2));
      // Pace spending: there is more gem value than cash at the table, so prices
      // are set by money, not by worth. Don't pay much over the going rate
      // (all spendable coins / gems left): late gems get cheap once others run dry.
      const cash = v.players.reduce((a, p) => a + p.coins, 0);
      const going = cash / Math.max(1, v.gemsLeft);
      const myRate = me.coins / Math.max(1, v.gemsLeft / v.players.length);
      const budget = Math.max(going * (P.going + rng() * P.goingJitter), myRate * P.myRate) * lot.effectiveGems;
      bid = Math.min(bid, budget);
    } else if (lot.kind === 'invest') {
      // The bid comes back plus the amount, but locked coins can't buy gems.
      // Bid a little over the amount; go big only when few gems are left.
      bid = Math.min(me.coins * P.investFrac, lot.amount * (P.investMult + rng() * 0.6));
      if (v.gemsLeft <= 2) bid = me.coins * (0.6 + rng() * 0.3);
    } else {
      // A loan costs exactly the bid in the end; the cash is worth more when
      // short and many gems are still to come.
      const need = Math.max(0, 1 - me.coins / (6 * Math.max(1, v.gemsLeft / v.players.length)));
      bid = v.gemsLeft > 2 ? lot.amount * need * (P.loan + rng() * 0.2) : 0;
    }
    return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bid))) };
  }

  if (v.phase === 'rps' && v.rps.tied.includes(playerId) && !v.rps.myChoice) {
    return { type: 'rps', choice: ['rock', 'paper', 'scissors'][Math.floor(rng() * 3)] };
  }

  if (v.phase === 'reveal' && v.pendingReveal === playerId) {
    // Reveal the colour whose extra display card helps me most relative to the
    // best-placed opponent.
    let best = null;
    for (const g of new Set(me.hand)) {
      const now = valueAt(v, v.valueDisplay[g]);
      const next = valueAt(v, v.valueDisplay[g] + 1);
      const oppMax = Math.max(0, ...opps.map((p) => p.gems[g]));
      const delta = (next - now) * (me.gems[g] - 0.7 * oppMax) + rng() * 0.1;
      if (!best || delta > best.delta) best = { g, delta };
    }
    return { type: 'reveal', gem: best.g };
  }
  return null;
}

module.exports = { decide, DEFAULTS, expectedValues };
