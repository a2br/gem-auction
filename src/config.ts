// Game data, as on the printed copy of the game (edition 2). Choices this
// online version makes where the cards are silent are marked HOUSE.

import type { AnyMissionSpec, CardSpec, Chart, ChartId, ColourMissionSpec, Gem, GemCounts, MissionSpec } from './types.ts';

export const GEM_TYPES = ['blue', 'green', 'pink', 'purple', 'yellow'] as const;
export const PER_TYPE = 6;

export const SETUP_BY_PLAYER_COUNT: Record<number, { coins: number; handGems: number }> = {
  3: { coins: 35, handGems: 5 },
  4: { coins: 25, handGems: 4 },
  5: { coins: 20, handGems: 3 },
};

// Value charts: index = number of that gem type in the value display (0..5),
// value = coins per gem. The printed cards have letters only; the names are HOUSE.
// The cards' last row is "5+": with all six of a colour revealed, nobody can
// hold that colour, so its value could never score anyway.
export const VALUE_CHARTS = {
  A: { name: 'Steady',   values: [0, 4, 8, 12, 16, 20] },
  B: { name: 'Scarcity', values: [20, 16, 12, 8, 4, 0] },
  C: { name: 'Boom',     values: [0, 2, 5, 9, 14, 20] },
  D: { name: 'Crash',    values: [20, 18, 15, 11, 6, 0] },
  E: { name: 'Peak',     values: [0, 4, 10, 18, 6, 0] },
} satisfies Record<string, Chart>;

// Auction deck: 17 treasure, 4 loan, 4 invest, as printed.
// 12x1 + 5x2 = 22 gems on treasure cards, always >= the gems left after dealing.
export const AUCTION_DECK: CardSpec[] = [
  ...new Array<CardSpec>(12).fill({ kind: 'treasure', gems: 1 }),
  ...new Array<CardSpec>(5).fill({ kind: 'treasure', gems: 2 }),
  { kind: 'loan', amount: 10 }, { kind: 'loan', amount: 10 },
  { kind: 'loan', amount: 20 }, { kind: 'loan', amount: 20 },
  { kind: 'invest', amount: 5 }, { kind: 'invest', amount: 5 },
  { kind: 'invest', amount: 10 }, { kind: 'invest', amount: 10 },
];

const req = (list: Gem[]) => { const r: ColourMissionSpec['required'] = {}; for (const g of list) r[g] = (r[g] || 0) + 1; return r; };
const colourSets = (k: number): Gem[][] => {
  // every set of k different colours, in colour order
  const out: Gem[][] = [];
  const walk = (from: number, acc: Gem[]) => {
    if (acc.length === k) { out.push(acc); return; }
    for (let i = from; i < GEM_TYPES.length; i++) walk(i + 1, [...acc, GEM_TYPES[i]]);
  };
  walk(0, []);
  return out;
};

// Mission deck: 30 cards, as printed. A fresh copy per game, so no two games
// share an object.
export function buildMissionDeck(): MissionSpec[] {
  return [
    // The pendant: 2 gems.
    ...GEM_TYPES.map((g) => ({ required: req([g, g]), reward: 5 })),
    ...colourSets(2).map((gs) => ({ required: req(gs), reward: 5 })),
    // The crown: 3 gems of three colours.
    ...colourSets(3).map((gs) => ({ required: req(gs), reward: 10 })),
    // Any colours (the cards with ? slots). "2 pairs" is HOUSE-read as two
    // colours with two gems each: four of one colour is not two pairs.
    { groups: [2], reward: 5 }, // pendant: 2 of the same gem
    { groups: [3], reward: 10 }, // crown: 3 of the same gem
    { groups: [1, 1, 1], reward: 5 }, // crown: 3 different gems
    { groups: [1, 1, 1, 1], reward: 10 }, // shield: 4 different gems
    { groups: [2, 2], reward: 15 }, // shield: 2 pairs
  ]; // 5 + 10 + 10 + 5 = 30
}

// ---------- editions ----------
// The cards a game is dealt with. Games saved before editions existed were
// dealt edition 1, this version's own cards from before the printed copy:
// a game keeps its edition, so it finishes, and replays, as it was dealt.
const EDITION_1 = {
  charts: {
    A: { name: 'Steady',   values: [0, 4, 8, 12, 16, 20] },
    B: { name: 'Peak',     values: [0, 6, 12, 18, 12, 6] },
    C: { name: 'Scarcity', values: [20, 16, 12, 8, 4, 2] },
    D: { name: 'Boom',     values: [0, 2, 4, 8, 16, 24] },
    E: { name: 'Valley',   values: [16, 8, 4, 0, 4, 8] },
  },
  missions: (): MissionSpec[] => [
    ...GEM_TYPES.map((g) => ({ required: req([g, g]), reward: 5 })),
    ...GEM_TYPES.map((g) => ({ required: req([g, g, g]), reward: 10 })),
    ...colourSets(2).map((gs) => ({ required: req(gs), reward: 5 })),
    ...colourSets(3).map((gs) => ({ required: req(gs), reward: 10 })),
  ],
};

export const EDITIONS = {
  1: EDITION_1,
  2: { charts: VALUE_CHARTS, missions: buildMissionDeck },
} satisfies Record<number, { charts: Record<ChartId, Chart>; missions: () => MissionSpec[] }>;
export type Edition = keyof typeof EDITIONS;
/** The edition new games are dealt. */
export const EDITION: Edition = 2;
export const isEdition = (x: unknown): x is Edition => typeof x === 'number' && Object.hasOwn(EDITIONS, x);

export const isChartId = (x: unknown): x is ChartId => typeof x === 'string' && Object.hasOwn(VALUE_CHARTS, x);
export const isGem = (x: unknown): x is Gem => GEM_TYPES.some((g) => g === x);

/** One value per gem colour, keyed in GEM_TYPES order. */
export const gemRecord = <V>(f: (g: Gem) => V): Record<Gem, V> =>
  ({ blue: f('blue'), green: f('green'), pink: f('pink'), purple: f('purple'), yellow: f('yellow') });

// ---------- missions ----------

export const isAnyMission = (m: MissionSpec): m is AnyMissionSpec => 'groups' in m;

/** The gems a colour mission needs, as [colour, count] pairs in colour order. */
export const missionNeeds = (m: ColourMissionSpec): [Gem, number][] =>
  GEM_TYPES.flatMap((g): [Gem, number][] => { const c = m.required[g]; return c === undefined ? [] : [[g, c]]; });

/**
 * How many gems a mission needs (size), and how many of them a collection
 * already holds, filled the best way (have). The mission is complete when
 * have = size. For any-colour groups the best way gives the biggest group the
 * colour held most, the next one the next colour, and so on.
 */
export function missionProgress(m: MissionSpec, gems: GemCounts): { have: number; size: number } {
  if (isAnyMission(m)) {
    const held = GEM_TYPES.map((g) => gems[g]).sort((a, b) => b - a);
    const need = m.groups.slice().sort((a, b) => b - a);
    return { size: need.reduce((a, n) => a + n, 0), have: need.reduce((a, n, i) => a + Math.min(n, held[i] ?? 0), 0) };
  }
  const needs = missionNeeds(m);
  return { size: needs.reduce((a, [, c]) => a + c, 0), have: needs.reduce((a, [g, c]) => a + Math.min(c, gems[g]), 0) };
}

export const missionDone = (m: MissionSpec, gems: GemCounts): boolean => {
  const { have, size } = missionProgress(m, gems);
  return have === size;
};

/** The printed card's name, from its size: the pendant (2 gems), the crown (3), the shield (4). */
export const missionName = (m: MissionSpec): string =>
  ({ 2: 'pendant', 3: 'crown', 4: 'shield' } as Record<number, string>)[missionProgress(m, gemRecord(() => 0)).size] || 'mission';

/** What an any-colour mission asks for, in words: "2 of the same colour", "3 different colours", "2 pairs of different colours". */
export function anyMissionText(groups: readonly number[]): string {
  if (groups.length === 1) return `${groups[0]} of the same colour`;
  if (groups.every((n) => n === 1)) return `${groups.length} different colours`;
  if (groups.every((n) => n === 2)) return `${groups.length} pairs of different colours`;
  return `${groups.join(' + ')} of different colours`;
}
