// Bot registry. A bot (the Bot type) has a name, a label and decide(view, rng):
// it gets viewFor(state, itsId), so it can only use what its seat could see,
// and returns its next action (or null). Seats name their bot with `bot`;
// seats saved without a known name (including the 'default' and 'easy' bots
// of earlier versions) play as the default one.
//
// The bots are the difficulty levels in levels.ts, easiest first: weights for
// the weighted-sum formula in policy.ts, checkpoints of one self-play run
// (selfplay/README.md).

import { viewFor } from '../engine.ts';
import * as policy from './policy.ts';
import { LEVELS } from './levels.ts';
import type { Bot, GameState, Rng } from '../types.ts';

export const bots: Record<string, Bot & { rating: number }> = {};
for (const [name, level] of Object.entries(LEVELS)) {
  const weights = policy.normalize(level.weights);
  bots[name] = { name, label: level.name, rating: level.rating, decide: (view, rng = Math.random) => policy.decide(view, rng, weights) };
}
export const names = Object.keys(bots);
export const DEFAULT = 'medium';

/** The bot a seat's name stands for: the name itself if it is a bot, otherwise the default. */
export const known = (name: unknown): string => (typeof name === 'string' && Object.hasOwn(bots, name) ? name : DEFAULT);
export const botFor = (name: unknown) => bots[known(name)];
export const decideFor = (state: GameState, playerId: string, name: unknown, rng: Rng = Math.random) =>
  botFor(name).decide(viewFor(state, playerId), rng);
