// Difficulty levels: checkpoints of one self-play run, picked by training/levels.ts.
// Generated file; rerun that script instead of editing by hand.
// rating: Bradley-Terry rating among checkpoints and benchmarks (old hand-tuned bot = 1500).
// weights: one per feature in src/game/bots/policy.ts FEATURES, in order.

import type { Level } from './policy.ts';

export const LEVELS: Record<string, Level> = {
  easy: {
    name: 'Easy',
    rating: 1437,
    from: 'seed1, generation 14',
    weights: {
      treasure: [0.2364, 0.2199, -0.3137, -0.0200, 0.3091, 0.1402, 0.5345, -0.2078],
      invest: [-1.3119, 1.5000, 0.1902, 1.0716],
      loan: [-0.7209, -0.5577, -1.0118, -0.5061],
      reveal: [0.5629, -1.2138],
    },
  },
  medium: {
    name: 'Medium',
    rating: 1537,
    from: 'seed1, generation 23',
    weights: {
      treasure: [0.0673, 0.2775, -0.2064, 0.1269, 0.3501, -0.0352, 0.5345, -0.1442],
      invest: [-0.9368, 1.5000, 0.0489, 0.9367],
      loan: [-0.0115, 0.4263, -0.4024, -0.1966],
      reveal: [0.7251, 0.3636],
    },
  },
  hard: {
    name: 'Hard',
    rating: 1597,
    from: 'seed1, generation 140',
    weights: {
      treasure: [-0.0971, 0.3954, 0.0110, 0.2204, 0.1832, -0.0697, 0.2254, -0.0162],
      invest: [-1.5000, 1.4962, 0.1081, 0.5527],
      loan: [0.2993, 0.4182, -0.1837, -0.2247],
      reveal: [0.9314, 0.7037],
    },
  },
  expert: {
    name: 'Expert',
    rating: 1703,
    from: 'seed1, generation 500',
    weights: {
      treasure: [-0.1051, 0.3987, -0.0008, 0.2822, 0.1733, 0.0473, 0.1037, 0.0075],
      invest: [-0.3054, 1.0262, -0.0192, 0.0930],
      loan: [-0.1066, 0.6038, -0.1547, -0.1500],
      reveal: [0.9876, 0.9888],
    },
  },
};
