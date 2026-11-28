// Players for simulated games, and a function that plays one game.
// An agent spec is { kind: 'weights', weights } (the current bot with one set of
// weights), { kind: 'edition1', level } (the current bot with the weights it had
// before the printed cards, frozen in edition1.ts), { kind: 'v1', level } (a
// previous self-play bot, frozen in v1.ts), { kind: 'classic' } (the old
// hand-tuned bot) or one of the simple baselines below.

import * as E from '../src/game/engine.ts';
import * as policy from '../src/game/bots/policy.ts';
import * as classic from './benchmarks/classic.ts';
import * as v1 from './benchmarks/v1.ts';
import * as edition1 from './benchmarks/edition1.ts';
import type { Action, GameState, OwnPlayerView, Rng, View } from '../src/game/types.ts';

/** Plays a seat: the move for player `id`, or null. */
export type Agent = (s: GameState, id: string, rng: Rng) => Action | null;
/** An agent as data (it crosses to worker threads). */
export interface AgentSpec { kind: string; weights?: policy.Weights; level?: string }
type BidFn = (v: View, me: OwnPlayerView, rng: Rng) => number;

const CLASSIC = { ...classic.DEFAULTS, samples: 100 };
const SHAPES = ['rock', 'paper', 'scissors'] as const;

// Everything but the bid: random rock-paper-scissors, random reveal.
function simpleMove(state: GameState, id: string, rng: Rng, bidFn: BidFn): Action | null {
  const v = E.viewFor(state, id);
  const me = v.players.find((p): p is OwnPlayerView => p.id === id && p.hand !== null);
  if (!me) return null;
  if (v.phase === 'bidding' && me.bidCap !== null) return { type: 'bid', amount: Math.max(0, Math.min(me.bidCap, Math.round(bidFn(v, me, rng)))) };
  if (v.phase === 'rps') return { type: 'rps', choice: SHAPES[Math.floor(rng() * 3)] };
  return { type: 'reveal', gem: me.hand[Math.floor(rng() * me.hand.length)] };
}

export const BASELINES = {
  // Never bids: picks up whatever nobody else wants.
  passive: () => 0,
  // A random bid up to 15 on every lot.
  random: (v, me, rng) => rng() * Math.min(15, me.coins),
  // Bids 3 coins on every lot.
  fixed3: () => 3,
  // Pays near chart value for treasure, locks all coins on investments.
  greedy: (v, me) => (v.lot?.kind === 'treasure' ? v.lot.effectiveGems * v.chart.values[3] * 0.9 : v.lot?.kind === 'invest' ? me.coins : 0),
} satisfies Record<string, BidFn>;
const isBaseline = (kind: string): kind is keyof typeof BASELINES => Object.hasOwn(BASELINES, kind);

export function makeAgent(spec: AgentSpec): Agent {
  if (spec.kind === 'weights') {
    const W = policy.normalize(spec.weights);
    return (s, id, rng) => policy.decide(E.viewFor(s, id), rng, W);
  }
  if (spec.kind === 'edition1') {
    const level = spec.level && Object.hasOwn(edition1.LEVELS, spec.level) ? edition1.LEVELS[spec.level] : null;
    if (!level) throw new Error('unknown edition1 level ' + spec.level);
    const W = policy.normalize(level.weights);
    return (s, id, rng) => policy.decide(E.viewFor(s, id), rng, W);
  }
  if (spec.kind === 'v1') {
    const level = spec.level && Object.hasOwn(v1.LEVELS, spec.level) ? v1.LEVELS[spec.level] : null;
    if (!level) throw new Error('unknown v1 level ' + spec.level);
    const P = v1.normalize(level.genes);
    return (s, id, rng) => v1.decide(E.viewFor(s, id), rng, P);
  }
  if (spec.kind === 'classic') return (s, id, rng) => classic.decide(s, id, rng, CLASSIC);
  if (!isBaseline(spec.kind)) throw new Error('unknown agent ' + spec.kind);
  const bid: BidFn = BASELINES[spec.kind];
  return (s, id, rng) => simpleMove(s, id, rng, bid);
}

/** Plays one game; agents[i] sits in seat i. Returns each seat's final total. */
export function playGame(agents: Agent[], seed: number, chart: string): number[] {
  const n = agents.length;
  const s = E.createGame(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), { seed, chart });
  const rng = E.makeRng((seed * 2654435761) >>> 0);
  let guard = 0;
  while (!s.result) {
    const id = E.waitingOn(s)[0];
    E.applyAction(s, id, agents[+id.slice(1)](s, id, rng));
    if (++guard > 2000) throw new Error('game did not end');
  }
  return s.result.scores.map((x) => x.total);
}

/** Pairwise result of each seat: share of the other seats it beat (ties count half). */
export function pairwise(totals: number[]): number[] {
  return totals.map((t, i) => {
    let w = 0;
    totals.forEach((u, j) => { if (j !== i) w += t > u ? 1 : t === u ? 0.5 : 0; });
    return w / (totals.length - 1);
  });
}

/** 1/k for each of the k players with the best total, 0 for the rest. */
export function winShare(totals: number[]): number[] {
  const best = Math.max(...totals);
  const k = totals.filter((t) => t === best).length;
  return totals.map((t) => (t === best ? 1 / k : 0));
}
