// The self-play bots: the levels, the weighted-sum formula they share, and
// how the registry plays them.
import test from 'node:test';
import assert from 'node:assert';
import * as E from '../../src/game/engine.ts';
import * as C from '../../src/game/config.ts';
import * as bots from '../../src/game/bots/index.ts';
import * as policy from '../../src/game/bots/policy.ts';
import { LEVELS } from '../../src/game/bots/levels.ts';
import type { Gem, OwnPlayerView, PlayerView } from '../../src/game/types.ts';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true }));

const isOwn = (p: PlayerView): p is OwnPlayerView => p.hand !== null;

test('the registry holds the four levels, easiest first, each a complete set of weights', () => {
  assert.deepStrictEqual(bots.names, ['easy', 'medium', 'hard', 'expert']);
  assert.ok(bots.names.includes(bots.DEFAULT));
  for (const k of bots.names) {
    assert.strictEqual(bots.bots[k].label, LEVELS[k].name);
    for (const kind of policy.KINDS) {
      const w = LEVELS[k].weights[kind];
      assert.strictEqual(w.length, policy.FEATURES[kind].length, `${k}.${kind} length`);
      for (const x of w) assert.ok(Number.isFinite(x) && Math.abs(x) <= policy.RANGE, `${k}.${kind} out of range`);
    }
  }
  const ratings = bots.names.map((k) => bots.bots[k].rating);
  assert.deepStrictEqual(ratings, [...ratings].sort((a, b) => a - b));
});

test('each bot plays its own weights; unknown names play the default level', () => {
  const s = E.createGame(players(4), { seed: 5 });
  for (const name of [...bots.names, 'default', undefined]) {
    const weights = policy.normalize(LEVELS[bots.known(name)].weights);
    assert.deepStrictEqual(bots.decideFor(s, 'p2', name, E.makeRng(3)), policy.decide(E.viewFor(s, 'p2'), E.makeRng(3), weights));
  }
});

test('a bid is the weighted sum of the features, rounded and kept within the bid cap', () => {
  const W = policy.normalize(LEVELS.expert.weights);
  for (let seed = 1; seed <= 40; seed++) {
    const s = E.createGame(players(3 + (seed % 3)), { seed, chart: 'ABCDE'[seed % 5] });
    const v = E.viewFor(s, 'p1');
    const me = v.players[1];
    assert.ok(isOwn(me) && v.lot && me.bidCap !== null);
    const f = policy.features(v, v.lot, me);
    assert.strictEqual(f.length, policy.FEATURES[v.lot.kind].length);
    const sum = W[v.lot.kind].reduce((a, w, i) => a + w * f[i], 0);
    const expected = Math.max(0, Math.min(me.bidCap, Math.round(sum)));
    assert.deepStrictEqual(policy.decide(v, E.makeRng(1), W), { type: 'bid', amount: expected });
  }
});

test('mission features: rewards completed, and partial progress by share of gems added', () => {
  const missions = [
    { required: { blue: 1, green: 1 }, reward: 5 },
    { required: { pink: 1, purple: 1, yellow: 1 }, reward: 10 },
    { required: { yellow: 3 }, reward: 10 },
  ];
  const gems = { blue: 1, green: 0, pink: 1, purple: 0, yellow: 0 };
  // green completes blue+green (5); yellow adds 1 of 3 to pink+purple+yellow and 1 of 3 to yellow x3.
  assert.deepStrictEqual(policy.missionGain(missions, gems, ['green']), [5, 0]);
  const [done, half] = policy.missionGain(missions, gems, ['yellow']);
  assert.strictEqual(done, 0);
  assert.ok(Math.abs(half - (10 / 3 + 10 / 3)) < 1e-9);
  // An empty lot changes nothing.
  assert.deepStrictEqual(policy.missionGain(missions, gems, []), [0, 0]);
});

test('mission features count any-colour missions by their best fill', () => {
  const missions = [{ groups: [2, 2], reward: 15 }, { groups: [1, 1, 1, 1], reward: 10 }];
  const gems = { blue: 2, green: 1, pink: 1, purple: 0, yellow: 0 };
  // green makes the second pair (15); it adds nothing to 4 colours (green is held).
  assert.deepStrictEqual(policy.missionGain(missions, gems, ['green']), [15, 0]);
  // purple completes 4 colours (10), and is no help to 2 pairs.
  assert.deepStrictEqual(policy.missionGain(missions, gems, ['purple']), [10, 0]);
  // pink + yellow: pink makes the second pair, yellow the fourth colour.
  assert.deepStrictEqual(policy.missionGain(missions, gems, ['pink', 'yellow']), [25, 0]);
  // From nothing, one gem is a quarter of each.
  assert.deepStrictEqual(policy.missionGain(missions, { blue: 0, green: 0, pink: 0, purple: 0, yellow: 0 }, ['blue']), [0, 15 / 4 + 10 / 4]);
});

test('expected values are exact: on the linear chart they follow the expected count', () => {
  const s = E.createGame(players(4), { seed: 11, chart: 'A' });
  const v = E.viewFor(s, 'p0');
  const me = v.players[0];
  assert.ok(isOwn(me));
  const est = policy.expectedValues(v, me);
  // Unseen gems are split at random between the other hands and the deck.
  const seen = (g: Gem) => me.hand.filter((x) => x === g).length + v.gemOffer.filter((x) => x === g).length;
  const N = C.GEM_TYPES.reduce((a, g) => a + C.PER_TYPE - seen(g), 0);
  const H = v.players.slice(1).reduce((a, p) => a + p.handCount, 0);
  // Colours on offer (the ones bots value) can't reach 6 revealed, where chart A stops being linear.
  for (const g of new Set(v.gemOffer)) {
    assert.ok(g !== null);
    const expectCount = me.hand.filter((x) => x === g).length + (H * (C.PER_TYPE - seen(g))) / N;
    assert.ok(Math.abs(est[g] - 4 * expectCount) < 1e-9, g);
  }
});
