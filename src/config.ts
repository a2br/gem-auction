// Game data. The rules spec leaves several numbers to the printed cards;
// values marked HOUSE are choices made for this online version. Edit them
// here to match a physical copy.

import type { CardSpec, Chart, ChartId, Gem, MissionSpec } from './types.ts';

export const GEM_TYPES = ['blue', 'green', 'pink', 'purple', 'yellow'] as const;
export const PER_TYPE = 6;

export const SETUP_BY_PLAYER_COUNT: Record<number, { coins: number; handGems: number }> = {
  3: { coins: 35, handGems: 5 },
  4: { coins: 25, handGems: 4 },
  5: { coins: 20, handGems: 3 },
};

// Value charts: index = number of that gem type in the value display (0..5),
// value = coins per gem. Only A[4] = 16 is given by the source; the rest is HOUSE.
// There is no entry for 6: with all six of a colour revealed, nobody can hold
// that colour, so its value could never score.
export const VALUE_CHARTS = {
  A: { name: 'Steady',   values: [0, 4, 8, 12, 16, 20] },
  B: { name: 'Peak',     values: [0, 6, 12, 18, 12, 6] },
  C: { name: 'Scarcity', values: [20, 16, 12, 8, 4, 2] },
  D: { name: 'Boom',     values: [0, 2, 4, 8, 16, 24] },
  E: { name: 'Valley',   values: [16, 8, 4, 0, 4, 8] },
} satisfies Record<string, Chart>;

// Auction deck: 17 treasure, 4 loan, 4 invest (counts from the source).
// The split of treasure values and the loan/invest amounts are HOUSE.
// 12x1 + 5x2 = 22 gems on treasure cards, always >= the gems left after dealing.
export const AUCTION_DECK: CardSpec[] = [
  ...new Array<CardSpec>(12).fill({ kind: 'treasure', gems: 1 }),
  ...new Array<CardSpec>(5).fill({ kind: 'treasure', gems: 2 }),
  { kind: 'loan', amount: 10 }, { kind: 'loan', amount: 10 },
  { kind: 'loan', amount: 20 }, { kind: 'loan', amount: 20 },
  { kind: 'invest', amount: 5 }, { kind: 'invest', amount: 5 },
  { kind: 'invest', amount: 10 }, { kind: 'invest', amount: 10 },
];

// Mission deck: 30 cards (HOUSE contents; rewards 5 or 10 as in the source).
export function buildMissionDeck(): MissionSpec[] {
  const m: MissionSpec[] = [];
  const req = (list: Gem[]) => { const r: MissionSpec['required'] = {}; for (const g of list) r[g] = (r[g] || 0) + 1; return r; };
  for (const g of GEM_TYPES) m.push({ required: req([g, g]), reward: 5 });
  for (const g of GEM_TYPES) m.push({ required: req([g, g, g]), reward: 10 });
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++)
    m.push({ required: req([GEM_TYPES[i], GEM_TYPES[j]]), reward: 5 });
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++)
    m.push({ required: req([GEM_TYPES[i], GEM_TYPES[j], GEM_TYPES[k]]), reward: 10 });
  return m; // 5 + 5 + 10 + 10 = 30
}

export const isChartId = (x: unknown): x is ChartId => typeof x === 'string' && Object.hasOwn(VALUE_CHARTS, x);
export const isGem = (x: unknown): x is Gem => GEM_TYPES.some((g) => g === x);

/** One value per gem colour, keyed in GEM_TYPES order. */
export const gemRecord = <V>(f: (g: Gem) => V): Record<Gem, V> =>
  ({ blue: f('blue'), green: f('green'), pink: f('pink'), purple: f('purple'), yellow: f('yellow') });

/** The gems a mission needs, as [colour, count] pairs in colour order. */
export const missionNeeds = (m: MissionSpec): [Gem, number][] =>
  GEM_TYPES.flatMap((g): [Gem, number][] => { const c = m.required[g]; return c === undefined ? [] : [[g, c]]; });
