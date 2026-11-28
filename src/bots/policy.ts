// The bot. Each decision is a weighted sum of a few numbers its seat can see,
// all measured in coins: a bid is sum(weight × feature), rounded and kept
// between 0 and what it may bid. Which gem to reveal is the colour with the
// highest weighted score. The weights are evolved by self-play
// (selfplay/train.ts); each level in levels.ts is one set of weights.

import * as C from '../config.ts';
import { field } from '../util.ts';
import type { Action, Gem, GemCounts, Lot, MissionSpec, OwnPlayerView, Rng, Rps, View } from '../types.ts';

const THROWS: Rps[] = ['rock', 'paper', 'scissors'];

// For each decision, its features in order: [name, meaning]. A level holds
// one weight per feature, in the same order.
export const FEATURES = {
  treasure: [
    ['one', 'A constant 10 coins'],
    ['worth', 'Expected final value of the gems in the lot, computed exactly'],
    ['worthLate', 'worth × share of the game gone'],
    ['missionsDone', 'Rewards of the missions the lot would complete for me'],
    ['missionsHalf', 'Rewards of the missions it moves forward, × the share of their gems it adds'],
    ['myCash', 'My coins per gem I can expect to win (gems left / players), × gems in the lot'],
    ['tableCash', 'Coins at the table per gem left, × gems in the lot'],
    ['rivalCash', 'Coins of the richest rival'],
  ],
  invest: [
    ['one', 'A constant 10 coins'],
    ['bonus', 'The investment bonus'],
    ['myCoins', 'My coins'],
    ['myCoinsLate', 'My coins × share of the game gone'],
  ],
  loan: [
    ['one', 'A constant 10 coins'],
    ['amount', 'The loan amount'],
    ['myCash', 'My coins per gem I can expect to win'],
    ['amountLate', 'Loan amount × share of the game gone'],
  ],
  reveal: [
    ['mine', 'Next value step of the colour × how many of it I have collected'],
    ['rival', 'Next value step of the colour × the most any rival has collected'],
  ],
} as const;

export type Kind = keyof typeof FEATURES;
export const KINDS: Kind[] = ['treasure', 'invest', 'loan', 'reveal'];
/** One weight per feature of each decision, in FEATURES order. */
export type Weights = Record<Kind, number[]>;
/** A difficulty level (levels.ts). */
export interface Level { name: string; rating: number; from: string; weights: Weights }

export const RANGE = 1.5; // every weight lies in [-RANGE, RANGE]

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

/** Mission coins a lot brings: [rewards completed, rewards × share of gems added]. */
export function missionGain(missions: readonly MissionSpec[], gems: GemCounts, add: readonly Gem[]): [number, number] {
  let done = 0, half = 0;
  for (const m of missions) {
    let size = 0, before = 0, after = 0;
    for (const [g, need] of C.missionNeeds(m)) {
      size += need;
      before += Math.min(need, gems[g]);
      after += Math.min(need, gems[g] + countOf(add, g));
    }
    if (before === size || after === before) continue;
    if (after === size) done += m.reward;
    else half += (m.reward * (after - before)) / size;
  }
  return [done, half];
}

/** The feature values for a lot, in FEATURES order for its kind. */
export function features(v: View, lot: Lot, me: OwnPlayerView): number[] {
  const n = v.players.length;
  const start = TOTAL_GEMS - n * C.SETUP_BY_PLAYER_COUNT[n].handGems;
  const late = Math.min(1, Math.max(0, 1 - v.gemsLeft / start));
  const share = Math.max(1, v.gemsLeft) / n; // gems I can expect to win
  if (lot.kind === 'treasure') {
    const gems = v.gemOffer.filter((g) => g !== null).slice(0, lot.effectiveGems);
    const est = expectedValues(v, me);
    const worth = gems.reduce((a, g) => a + est[g], 0);
    const [done, half] = missionGain(v.missions, me.gems, gems);
    const table = v.players.reduce((a, p) => a + p.coins, 0);
    const rival = Math.max(0, ...v.players.filter((p) => p.id !== me.id).map((p) => p.coins));
    return [10, worth, worth * late, done, half, (me.coins / share) * gems.length, (table / (share * n)) * gems.length, rival];
  }
  if (lot.kind === 'invest') return [10, lot.amount, me.coins, me.coins * late];
  return [10, lot.amount, me.coins / share, lot.amount * late];
}

function revealChoice(v: View, me: OwnPlayerView, w: number[], rng: Rng): Gem | null {
  const vals = v.chart.values;
  const top = vals.length - 1;
  let best: { g: Gem; score: number } | null = null;
  for (const g of new Set(me.hand)) {
    const c = Math.min(v.valueDisplay[g], top);
    const step = vals[Math.min(c + 1, top)] - vals[c];
    const rival = Math.max(0, ...v.players.filter((p) => p.id !== me.id).map((p) => p.gems[g]));
    const score = step * (w[0] * me.gems[g] + w[1] * rival) + rng() * 1e-6;
    if (!best || score > best.score) best = { g, score };
  }
  return best && best.g;
}

const dot = (w: number[], f: number[]) => w.reduce((a, x, i) => a + x * f[i], 0);

/** Weights for every decision, each list the right length and inside the range. */
export function normalize(weights: unknown): Weights {
  const list = (kind: Kind) => {
    const given = field(weights, kind);
    return FEATURES[kind].map((_, i) => {
      const x = Number(Array.isArray(given) ? given[i] : undefined);
      return Number.isFinite(x) ? Math.min(RANGE, Math.max(-RANGE, x)) : 0;
    });
  };
  return { treasure: list('treasure'), invest: list('invest'), loan: list('loan'), reveal: list('reveal') };
}

/** The next move for the seat a view belongs to, or null. W: normalized weights. */
export function decide(v: View, rng: Rng, W: Weights): Action | null {
  const playerId = v.me;
  const me = v.players.find((p): p is OwnPlayerView => p.id === playerId && p.hand !== null);
  if (!me) return null;
  const lot = v.lot;
  if (v.phase === 'bidding' && !me.hasBid && lot && me.bidCap !== null) {
    const bid = dot(W[lot.kind], features(v, lot, me));
    return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bid) || 0)) };
  }
  if (v.phase === 'rps' && v.rps && v.rps.tied.includes(me.id) && !v.rps.myChoice) {
    return { type: 'rps', choice: THROWS[Math.floor(rng() * 3)] };
  }
  if (v.phase === 'reveal' && v.pendingReveal === playerId) {
    const gem = revealChoice(v, me, W.reveal, rng);
    if (gem) return { type: 'reveal', gem };
  }
  return null;
}
