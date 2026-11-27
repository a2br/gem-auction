// Difficulty levels: genomes picked from self-play training by selfplay/tiers.ts.
// Generated file; rerun that script instead of editing by hand.
// rating: Bradley-Terry rating against the other snapshots (the old hand-tuned bot = 1500).

import type { Level } from './policy.ts';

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
