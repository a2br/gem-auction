'use strict';
// Game data. The rules spec leaves several numbers to the printed cards;
// values marked HOUSE are choices made for this online version. Edit them
// here to match a physical copy.

const GEM_TYPES = ['blue', 'green', 'pink', 'purple', 'yellow'];
const PER_TYPE = 6;

const SETUP_BY_PLAYER_COUNT = {
  3: { coins: 35, handGems: 5 },
  4: { coins: 25, handGems: 4 },
  5: { coins: 20, handGems: 3 },
};

// Value charts: index = number of that gem type in the value display (0..5),
// value = coins per gem. Only A[4] = 16 is given by the source; the rest is HOUSE.
// There is no entry for 6: with all six of a colour revealed, nobody can hold
// that colour, so its value could never score.
const VALUE_CHARTS = {
  A: { name: 'Steady',   values: [0, 4, 8, 12, 16, 20] },
  B: { name: 'Peak',     values: [0, 6, 12, 18, 12, 6] },
  C: { name: 'Scarcity', values: [20, 16, 12, 8, 4, 2] },
  D: { name: 'Boom',     values: [0, 2, 4, 8, 16, 24] },
  E: { name: 'Valley',   values: [16, 8, 4, 0, 4, 8] },
};

// Auction deck: 17 treasure, 4 loan, 4 invest (counts from the source).
// The split of treasure values and the loan/invest amounts are HOUSE.
// 12x1 + 5x2 = 22 gems on treasure cards, always >= the gems left after dealing.
const AUCTION_DECK = [
  ...Array(12).fill({ kind: 'treasure', gems: 1 }),
  ...Array(5).fill({ kind: 'treasure', gems: 2 }),
  { kind: 'loan', amount: 10 }, { kind: 'loan', amount: 10 },
  { kind: 'loan', amount: 20 }, { kind: 'loan', amount: 20 },
  { kind: 'invest', amount: 5 }, { kind: 'invest', amount: 5 },
  { kind: 'invest', amount: 10 }, { kind: 'invest', amount: 10 },
];

// Mission deck: 30 cards (HOUSE contents; rewards 5 or 10 as in the source).
function buildMissionDeck() {
  const m = [];
  const req = (list) => { const r = {}; for (const g of list) r[g] = (r[g] || 0) + 1; return r; };
  for (const g of GEM_TYPES) m.push({ required: req([g, g]), reward: 5 });
  for (const g of GEM_TYPES) m.push({ required: req([g, g, g]), reward: 10 });
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++)
    m.push({ required: req([GEM_TYPES[i], GEM_TYPES[j]]), reward: 5 });
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++)
    m.push({ required: req([GEM_TYPES[i], GEM_TYPES[j], GEM_TYPES[k]]), reward: 10 });
  return m; // 5 + 5 + 10 + 10 = 30
}

module.exports = { GEM_TYPES, PER_TYPE, SETUP_BY_PLAYER_COUNT, VALUE_CHARTS, AUCTION_DECK, buildMissionDeck };
