// The previous bots (version 1), frozen as a benchmark: a 22-gene formula with
// budget caps, sniping and a ceiling, evolved by self-play in November 2026.
// The current bots (src/bots) must beat them; they no longer play in the game.

import * as C from '../src/config.ts';
import { field } from '../src/util.ts';
import type { Action, Gem, GemCounts, InvestSpec, LoanSpec, Lot, OwnPlayerView, PlayerView, Rng, Rps, View } from '../src/types.ts';

const THROWS: Rps[] = ['rock', 'paper', 'scissors'];

// [name, low, high, meaning]. Random genomes are drawn from [low, high] and
// mutations stay inside it.
export const GENES = [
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
] as const;
export const GENE_NAMES = GENES.map((g) => g[0]);

export type GeneName = (typeof GENES)[number][0];
/** A value for every gene. */
export type Genome = Record<GeneName, number>;
/** A v1 difficulty level. */
export interface Level { name: string; rating: number; from: string; genes: Genome }

const TOTAL_GEMS = C.GEM_TYPES.length * C.PER_TYPE;
const BINOM: number[][] = [];
for (let n = 0; n <= TOTAL_GEMS; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= n; k++) BINOM[n][k] = k === 0 || k === n ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}
const binom = (n: number, k: number) => (k < 0 || k > n ? 0 : BINOM[n][k]);
const countOf = (arr: readonly (Gem | null)[], g: Gem) => arr.reduce((a, x) => a + (x === g ? 1 : 0), 0);

// Expected final value per gem of each colour. Every hand gem ends up in the
// value display. I know my hand; the gems I can't see are split between the
// other hands and the gem deck, so how many of a colour sit in other hands is
// hypergeometric, and only that count matters for the colour's value.
export function expectedValues(v: View, me: { id: string; hand: readonly Gem[] }): GemCounts {
  const vals = v.chart.values;
  const top = vals.length - 1;
  const unseen = C.gemRecord(() => 0);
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
  const out = C.gemRecord(() => 0);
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

function missionPoints(missions: View['missions'], gems: GemCounts, partial: number) {
  let total = 0;
  for (const m of missions) {
    let size = 0, have = 0;
    for (const [g, c] of C.missionNeeds(m)) { size += c; have += Math.min(c, gems[g]); }
    total += have === size ? m.reward : m.reward * (have / size) * partial;
  }
  return total;
}

function missionGain(v: View, gems: GemCounts, add: Gem[], partial: number) {
  const after = { ...gems };
  for (const g of add) after[g] += 1;
  return missionPoints(v.missions, after, partial) - missionPoints(v.missions, gems, partial);
}

type TreasureLot = Extract<Lot, { kind: 'treasure' }>;

function treasureBid(v: View, lot: TreasureLot, me: OwnPlayerView, opps: PlayerView[], P: Genome, rng: Rng, t: number, n: number) {
  const gems = v.gemOffer.filter((g) => g !== null).slice(0, lot.effectiveGems);
  const est = expectedValues(v, me);
  const common = gems.reduce((a, g) => a + est[g], 0);
  const rivalGain = opps.map((p) => missionGain(v, p.gems, gems, P.partial));
  const value = common + missionGain(v, me.gems, gems, P.partial) + P.deny * Math.max(0, ...rivalGain);
  const shade = Math.max(0, P.shade + P.shadeLate * t + P.shadeCrowd * (n - 4));
  const left = Math.max(1, v.gemsLeft);
  const going = v.players.reduce((a, p) => a + p.coins, 0) / left;
  const budgetFor = (coins: number) => Math.max(0, going * (P.budget + P.budgetLate * t), (coins / (left / n)) * P.budgetMine) * lot.effectiveGems;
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

function investBid(lot: InvestSpec, me: OwnPlayerView, P: Genome, rng: Rng, t: number) {
  let bid = Math.min(me.coins * P.investCap, lot.amount * P.invest);
  if (t >= P.investLate) bid = Math.max(bid, me.coins * P.investLateCap);
  return bid * (1 + P.jitter * (2 * rng() - 1));
}

function loanBid(v: View, lot: LoanSpec, me: OwnPlayerView, P: Genome, t: number, n: number) {
  if (t >= P.loanStop) return 0;
  const need = Math.max(0, 1 - me.coins / (P.loanNeed * Math.max(1, v.gemsLeft / n)));
  return lot.amount * need * P.loan;
}

function valueStep(v: View, g: Gem) {
  const vals = v.chart.values;
  const c = Math.min(v.valueDisplay[g], vals.length - 1);
  return (vals[Math.min(c + 1, vals.length - 1)] - vals[c]) / 4;
}

function revealChoice(v: View, me: OwnPlayerView, opps: PlayerView[], P: Genome, rng: Rng) {
  let best: { g: Gem; score: number } | null = null;
  for (const g of new Set(me.hand)) {
    const rival = Math.max(0, ...opps.map((p) => p.gems[g]));
    const score = valueStep(v, g) * (P.revMine * me.gems[g] + P.revRival * rival + P.revOffer * countOf(v.gemOffer, g))
      + P.revHand * (countOf(me.hand, g) - 1) + rng() * 1e-3;
    if (!best || score > best.score) best = { g, score };
  }
  return best && best.g;
}

const isGenome = (x: Record<string, number>): x is Genome => GENE_NAMES.every((name) => Object.hasOwn(x, name));

/** Fills missing genes with the middle of their range and clamps the rest. */
export function normalize(genes: unknown): Genome {
  const P: Record<string, number> = {};
  for (const [name, lo, hi] of GENES) {
    const x = Number(genes ? field(genes, name) : genes);
    P[name] = Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : (lo + hi) / 2;
  }
  if (!isGenome(P)) throw new Error('normalize: a gene is missing'); // cannot happen: every gene was set
  return P;
}

/** The next move for the seat a view belongs to, or null. P: a normalized genome. */
export function decide(v: View, rng: Rng, P: Genome): Action | null {
  const playerId = v.me;
  const me = v.players.find((p): p is OwnPlayerView => p.id === playerId && p.hand !== null);
  if (!me) return null;
  const opps = v.players.filter((p) => p.id !== playerId);
  const n = v.players.length;
  const start = TOTAL_GEMS - n * C.SETUP_BY_PLAYER_COUNT[n].handGems;
  const t = Math.min(1, Math.max(0, 1 - v.gemsLeft / start));

  const lot = v.lot;
  if (v.phase === 'bidding' && !me.hasBid && lot && me.bidCap !== null) {
    const bid = lot.kind === 'treasure' ? treasureBid(v, lot, me, opps, P, rng, t, n)
      : lot.kind === 'invest' ? investBid(lot, me, P, rng, t)
        : loanBid(v, lot, me, P, t, n);
    return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bid) || 0)) };
  }
  if (v.phase === 'rps' && v.rps && v.rps.tied.includes(me.id) && !v.rps.myChoice) {
    return { type: 'rps', choice: THROWS[Math.floor(rng() * 3)] };
  }
  if (v.phase === 'reveal' && v.pendingReveal === playerId) {
    const gem = revealChoice(v, me, opps, P, rng);
    if (gem) return { type: 'reveal', gem };
  }
  return null;
}

// The v1 difficulty levels, as they shipped.
export const LEVELS: Record<string, Level> = {
  easy: {
    name: 'Easy',
    rating: 1370,
    from: 'seed3, generation 0',
    genes: {
      shade: 0.353,
      shadeLate: -0.379,
      shadeCrowd: 0.175,
      deny: 0.938,
      partial: 0.929,
      budget: 0.228,
      budgetLate: 0.599,
      budgetMine: 0.238,
      snipe: 0.584,
      ceiling: 1.367,
      jitter: 0.462,
      invest: 1.49,
      investCap: 0.082,
      investLate: 0.861,
      investLateCap: 0.914,
      loan: 1.045,
      loanNeed: 7.32,
      loanStop: 0.64,
      revMine: 0.973,
      revRival: 0.883,
      revHand: 2.199,
      revOffer: -1.822
    }
  },
  medium: {
    name: 'Medium',
    rating: 1477,
    from: 'seed2, generation 0',
    genes: {
      shade: 0.937,
      shadeLate: -0.303,
      shadeCrowd: 0.192,
      deny: 0.607,
      partial: 0.283,
      budget: 2.848,
      budgetLate: 0.062,
      budgetMine: 1.898,
      snipe: 0.347,
      ceiling: 0.488,
      jitter: 0.222,
      invest: 2.173,
      investCap: 0.384,
      investLate: 0.597,
      investLateCap: 0.083,
      loan: 0.807,
      loanNeed: 3.082,
      loanStop: 0.322,
      revMine: -2.844,
      revRival: -0.116,
      revHand: 0.226,
      revOffer: 1.333
    }
  },
  hard: {
    name: 'Hard',
    rating: 1577,
    from: 'seed1, generation 5',
    genes: {
      shade: 0.556,
      shadeLate: 0.634,
      shadeCrowd: -0.255,
      deny: 0.381,
      partial: 0.226,
      budget: 2.62,
      budgetLate: 1.618,
      budgetMine: 2.317,
      snipe: 0.188,
      ceiling: 0.414,
      jitter: 0.078,
      invest: 0.856,
      investCap: 0.418,
      investLate: 0.971,
      investLateCap: 0.741,
      loan: 0.26,
      loanNeed: 15,
      loanStop: 1.03,
      revMine: 3,
      revRival: -2.864,
      revHand: 2.194,
      revOffer: -2.544
    }
  },
  expert: {
    name: 'Expert',
    rating: 1678,
    from: 'seed3, generation 160',
    genes: {
      shade: 1.5,
      shadeLate: 0.767,
      shadeCrowd: -0.131,
      deny: 0.105,
      partial: 0.304,
      budget: 0.861,
      budgetLate: -0.183,
      budgetMine: 0.179,
      snipe: 0.919,
      ceiling: 0.464,
      jitter: 0.004,
      invest: 1.27,
      investCap: 0.395,
      investLate: 0.803,
      investLateCap: 0.541,
      loan: 0.528,
      loanNeed: 15,
      loanStop: 0.89,
      revMine: 2.164,
      revRival: 2.787,
      revHand: -1.242,
      revOffer: 1.804
    }
  }
};
