'use strict';
// Gene-driven computer player. Every decision is a small formula over what its
// own seat can see (via viewFor), and a genome (the numbers listed in GENES)
// sets the weights. Genomes are evolved by self-play (selfplay/train.js); the
// difficulty levels in levels.js are genomes picked from that training.

const C = require('./config');
const { viewFor } = require('./engine');

// [name, low, high, meaning]. Random genomes are drawn from [low, high] and
// mutations stay inside it.
const GENES = [
  // Treasure: value = expected worth of the gems (+ missions); bid a share of it.
  ['shade', 0, 1.5, 'Share of a lot\'s value it bids at the start of the game'],
  ['shadeLate', -1, 1, 'Change of that share by the end of the game'],
  ['shadeCrowd', -0.3, 0.3, 'Change of that share per player above 4'],
  ['deny', 0, 1.5, 'Weight on the mission points the lot would give the rival who wants it most'],
  ['partial', 0, 1, 'Credit for half-finished missions'],
  ['budget', 0, 3, 'Spending cap per gem, as a multiple of the going rate (table cash / gems left)'],
  ['budgetLate', -2, 2, 'Change of that cap by the end of the game'],
  ['budgetMine', 0, 3, 'Floor on that cap, as a multiple of its own coins per gem it can expect to win'],
  ['snipe', 0, 1, 'How far it moves its bid toward one coin above the best predicted rival bid'],
  ['ceiling', 0.1, 1.6, 'Most it will pay, as a multiple of value'],
  ['jitter', 0, 0.6, 'Random noise on bids'],
  // Investment: the bid comes back plus the bonus, but locked coins can't buy gems.
  ['invest', 0, 3, 'Investment bid, as a multiple of the bonus'],
  ['investCap', 0, 1, 'Most of its coins it locks on an investment'],
  ['investLate', 0.5, 1.05, 'Game progress after which it locks much more'],
  ['investLateCap', 0, 1, 'Share of its coins it locks after that point'],
  // Loan: costs exactly the bid in the end; the cash helps when short.
  ['loan', 0, 1.2, 'Loan bid, as a multiple of the amount, scaled by how short of cash it is'],
  ['loanNeed', 1, 15, 'Coins per remaining gem (per player) below which it feels short'],
  ['loanStop', 0.3, 1.05, 'Game progress after which it stops bidding on loans'],
  // Reveal: which hand gem to show after winning.
  ['revMine', -3, 3, 'Reveal colours whose value step helps its own collection'],
  ['revRival', -3, 3, 'Reveal colours whose value step helps the best-placed rival'],
  ['revHand', -3, 3, 'Reveal colours it holds several of in hand'],
  ['revOffer', -3, 3, 'Reveal colours that are on offer now'],
];
const GENE_NAMES = GENES.map((g) => g[0]);

const TOTAL_GEMS = C.GEM_TYPES.length * C.PER_TYPE;
const BINOM = [];
for (let n = 0; n <= TOTAL_GEMS; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= n; k++) BINOM[n][k] = k === 0 || k === n ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}
const binom = (n, k) => (k < 0 || k > n ? 0 : BINOM[n][k]);
const countOf = (arr, g) => arr.reduce((a, x) => a + (x === g), 0);

// Expected final value per gem of each colour. Every hand gem ends up in the
// value display. I know my hand; the gems I can't see are split between the
// other hands and the gem deck, so how many of a colour sit in other hands is
// hypergeometric, and only that count matters for the colour's value.
function expectedValues(v, me) {
  const vals = v.chart.values;
  const top = vals.length - 1;
  const unseen = {};
  let N = 0;
  for (const g of v.gemTypes) {
    let seen = v.valueDisplay[g] + countOf(me.hand, g) + countOf(v.gemOffer, g);
    for (const p of v.players) seen += p.gems[g];
    unseen[g] = Math.max(0, C.PER_TYPE - seen);
    N += unseen[g];
  }
  let H = 0;
  for (const p of v.players) if (p.id !== me.id) H += p.handCount;
  H = Math.min(H, N);
  const total = binom(N, H);
  const out = {};
  for (const g of v.gemTypes) {
    const base = v.valueDisplay[g] + countOf(me.hand, g);
    const K = unseen[g];
    let e = 0;
    for (let k = Math.max(0, H - (N - K)); k <= Math.min(K, H); k++) {
      e += (binom(K, k) * binom(N - K, H - k) / total) * vals[Math.min(base + k, top)];
    }
    out[g] = e;
  }
  return out;
}

function missionPoints(missions, gems, partial) {
  let total = 0;
  for (const m of missions) {
    let size = 0, have = 0;
    for (const g in m.required) { size += m.required[g]; have += Math.min(m.required[g], gems[g]); }
    total += have === size ? m.reward : m.reward * (have / size) * partial;
  }
  return total;
}

function missionGain(v, gems, add, partial) {
  const after = { ...gems };
  for (const g of add) after[g] += 1;
  return missionPoints(v.missions, after, partial) - missionPoints(v.missions, gems, partial);
}

function treasureBid(v, me, opps, P, rng, t, n) {
  const lot = v.lot;
  const gems = v.gemOffer.filter(Boolean).slice(0, lot.effectiveGems);
  const est = expectedValues(v, me);
  const common = gems.reduce((a, g) => a + est[g], 0);
  const rivalGain = opps.map((p) => missionGain(v, p.gems, gems, P.partial));
  const value = common + missionGain(v, me.gems, gems, P.partial) + P.deny * Math.max(0, ...rivalGain);
  const shade = Math.max(0, P.shade + P.shadeLate * t + P.shadeCrowd * (n - 4));
  const left = Math.max(1, v.gemsLeft);
  const going = v.players.reduce((a, p) => a + p.coins, 0) / left;
  const budgetFor = (coins) => Math.max(0, going * (P.budget + P.budgetLate * t), (coins / (left / n)) * P.budgetMine) * lot.effectiveGems;
  let bid = Math.min(value * shade, budgetFor(me.coins));
  if (P.snipe > 0) {
    // Predict each rival's bid as if they played like me, then aim one coin above the best.
    let rival = 0;
    opps.forEach((p, i) => { rival = Math.max(rival, Math.min(p.coins, (common + rivalGain[i]) * shade, budgetFor(p.coins))); });
    bid += P.snipe * (Math.round(rival) + 1 - bid);
  }
  bid = Math.min(bid, value * P.ceiling);
  return bid * (1 + P.jitter * (2 * rng() - 1));
}

function investBid(v, me, P, rng, t) {
  let bid = Math.min(me.coins * P.investCap, v.lot.amount * P.invest);
  if (t >= P.investLate) bid = Math.max(bid, me.coins * P.investLateCap);
  return bid * (1 + P.jitter * (2 * rng() - 1));
}

function loanBid(v, me, P, t, n) {
  if (t >= P.loanStop) return 0;
  const need = Math.max(0, 1 - me.coins / (P.loanNeed * Math.max(1, v.gemsLeft / n)));
  return v.lot.amount * need * P.loan;
}

function valueStep(v, g) {
  const vals = v.chart.values;
  const c = Math.min(v.valueDisplay[g], vals.length - 1);
  return (vals[Math.min(c + 1, vals.length - 1)] - vals[c]) / 4;
}

function revealChoice(v, me, opps, P, rng) {
  let best = null;
  for (const g of new Set(me.hand)) {
    const rival = Math.max(0, ...opps.map((p) => p.gems[g]));
    const score = valueStep(v, g) * (P.revMine * me.gems[g] + P.revRival * rival + P.revOffer * countOf(v.gemOffer, g))
      + P.revHand * (countOf(me.hand, g) - 1) + rng() * 1e-3;
    if (!best || score > best.score) best = { g, score };
  }
  return best.g;
}

/** Fills missing genes with the middle of their range and clamps the rest. */
function normalize(genes) {
  const P = {};
  for (const [name, lo, hi] of GENES) {
    const x = Number(genes && genes[name]);
    P[name] = Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : (lo + hi) / 2;
  }
  return P;
}

/** The move for playerId, or null if it has nothing to do. P: a normalized genome. */
function decide(state, playerId, rng, P) {
  const v = viewFor(state, playerId);
  const me = v.players.find((p) => p.id === playerId);
  const opps = v.players.filter((p) => p.id !== playerId);
  const n = v.players.length;
  const start = TOTAL_GEMS - n * C.SETUP_BY_PLAYER_COUNT[n].handGems;
  const t = Math.min(1, Math.max(0, 1 - v.gemsLeft / start));

  if (v.phase === 'bidding' && !me.hasBid) {
    const kind = v.lot.kind;
    const bid = kind === 'treasure' ? treasureBid(v, me, opps, P, rng, t, n)
      : kind === 'invest' ? investBid(v, me, P, rng, t)
        : loanBid(v, me, P, t, n);
    return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bid) || 0)) };
  }
  if (v.phase === 'rps' && v.rps.tied.includes(playerId) && !v.rps.myChoice) {
    return { type: 'rps', choice: ['rock', 'paper', 'scissors'][Math.floor(rng() * 3)] };
  }
  if (v.phase === 'reveal' && v.pendingReveal === playerId) {
    return { type: 'reveal', gem: revealChoice(v, me, opps, P, rng) };
  }
  return null;
}

module.exports = { GENES, GENE_NAMES, normalize, decide, expectedValues };
