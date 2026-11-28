// The weighted-sum levels evolved on the edition 1 cards (this version's own
// value charts and missions, before the printed copy), frozen as a benchmark
// when the levels were retrained on the printed cards. They are weights for
// the current bot (src/game/bots/policy.ts), so they stay valid only while its
// FEATURES do; they no longer play in the game.

import type { Level } from '../../src/game/bots/policy.ts';

// As they shipped until the retraining; rating and from refer to that
// training, on the edition 1 cards.
export const LEVELS: Record<string, Level> = {
  easy: {
    name: 'Easy',
    rating: 1360,
    from: 'seed2, generation 0',
    weights: {
      treasure: [1.0287, 0.7582, 0.4940, 0.4822, -0.7734, 0.8966, -1.4094, -0.4925],
      invest: [-0.1277, 0.1120, 0.7280, 0.0924],
      loan: [-0.4589, -0.7657, -0.8834, 0.8536],
      reveal: [0.9117, -0.3428],
    },
  },
  medium: {
    name: 'Medium',
    rating: 1468,
    from: 'seed2, generation 13',
    weights: {
      treasure: [-0.0231, 0.1559, 0.4767, 0.4629, 0.1002, -0.2535, 0.8203, -0.0851],
      invest: [0.5404, 0.7824, -0.0423, -0.5207],
      loan: [-0.4553, -0.4757, -0.3982, 0.1619],
      reveal: [0.3409, 0.2804],
    },
  },
  hard: {
    name: 'Hard',
    rating: 1555,
    from: 'seed2, generation 40',
    weights: {
      treasure: [0.0790, 0.3573, 0.1755, 0.1896, 0.2769, -0.1144, 0.2873, -0.0851],
      invest: [0.4729, 0.8773, -0.1872, 0.2834],
      loan: [-0.4884, -0.5788, -0.0458, 0.1096],
      reveal: [0.4203, 0.5166],
    },
  },
  expert: {
    name: 'Expert',
    rating: 1657,
    from: 'seed2, generation 900',
    weights: {
      treasure: [-0.0858, 0.4140, -0.0090, 0.2280, 0.2153, 0.0509, 0.0277, 0.0329],
      invest: [-0.8946, 1.5000, 0.0930, 0.3662],
      loan: [0.2270, 0.3861, -0.4584, 0.0098],
      reveal: [1.5000, 1.2520],
    },
  },
};
