'use strict';
// The self-play bots: the evolved levels, the decision formula they share,
// and how the registry plays them.
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine');
const C = require('../src/config');
const bots = require('../src/bots');
const policy = require('../src/bots/policy');
const LEVELS = require('../src/bots/levels');

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true }));

test('the registry holds the four evolved levels, easiest first, each a complete genome', () => {
  assert.deepStrictEqual(bots.names, ['easy', 'medium', 'hard', 'expert']);
  assert.ok(bots.names.includes(bots.DEFAULT));
  for (const k of bots.names) {
    assert.strictEqual(bots.bots[k].label, LEVELS[k].name);
    for (const [g, lo, hi] of policy.GENES) {
      const x = LEVELS[k].genes[g];
      assert.ok(Number.isFinite(x), `${k}.${g} missing`);
      assert.ok(x >= lo && x <= hi, `${k}.${g} out of range`);
    }
  }
  const ratings = bots.names.map((k) => bots.bots[k].rating);
  assert.deepStrictEqual(ratings, [...ratings].sort((a, b) => a - b));
});

test('each bot plays its own genome; unknown names play the default level', () => {
  const s = E.createGame(players(4), { seed: 5 });
  for (const name of [...bots.names, 'default', undefined]) {
    const genes = policy.normalize(LEVELS[bots.known(name)].genes);
    assert.deepStrictEqual(bots.decideFor(s, 'p2', name, E.makeRng(3)), policy.decide(E.viewFor(s, 'p2'), E.makeRng(3), genes));
  }
});

test('expected values are exact: on the linear chart they follow the expected count', () => {
  const s = E.createGame(players(4), { seed: 11, chart: 'A' });
  const v = E.viewFor(s, 'p0');
  const me = v.players[0];
  const est = policy.expectedValues(v, me);
  // Unseen gems are split at random between the other hands and the deck.
  const seen = (g) => me.hand.filter((x) => x === g).length + v.gemOffer.filter((x) => x === g).length;
  const N = C.GEM_TYPES.reduce((a, g) => a + C.PER_TYPE - seen(g), 0);
  const H = v.players.slice(1).reduce((a, p) => a + p.handCount, 0);
  // Colours on offer (the ones bots value) can't reach 6 revealed, where chart A stops being linear.
  for (const g of new Set(v.gemOffer)) {
    const expectCount = me.hand.filter((x) => x === g).length + (H * (C.PER_TYPE - seen(g))) / N;
    assert.ok(Math.abs(est[g] - 4 * expectCount) < 1e-9, g);
  }
});
