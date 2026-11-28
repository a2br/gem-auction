// The cards: the printed copy of the game (edition 2), its any-colour
// missions, and games dealt this version's own cards before (edition 1).
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import * as E from '../../src/game/engine.ts';
import * as C from '../../src/game/config.ts';
import type { GameRecord, GameState, Gem, GemCounts, Mission, MissionSpec, Result } from '../../src/game/types.ts';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true }));
// Saved games went through JSON, which writes the engine's -0 (no loans) as 0.
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const counts = (xs: number[]): GemCounts => C.gemRecord((g) => xs[C.GEM_TYPES.indexOf(g)]);

test('the value charts are the printed ones', () => {
  assert.deepStrictEqual(Object.fromEntries(Object.entries(C.VALUE_CHARTS).map(([k, c]) => [k, c.values])), {
    A: [0, 4, 8, 12, 16, 20],
    B: [20, 16, 12, 8, 4, 0],
    C: [0, 2, 5, 9, 14, 20],
    D: [20, 18, 15, 11, 6, 0],
    E: [0, 4, 10, 18, 6, 0],
  });
});

test('the auction deck is the printed one', () => {
  const tally: Record<string, number> = {};
  for (const c of C.AUCTION_DECK) { const k = c.kind === 'treasure' ? `treasure ${c.gems}` : `${c.kind} ${c.amount}`; tally[k] = (tally[k] || 0) + 1; }
  assert.deepStrictEqual(tally, { 'treasure 1': 12, 'treasure 2': 5, 'invest 5': 2, 'invest 10': 2, 'loan 10': 2, 'loan 20': 2 });
});

test('the mission deck is the printed one: 25 cards of given colours and 5 of any colours', () => {
  const deck = C.buildMissionDeck();
  assert.strictEqual(deck.length, 30);
  const colour = deck.filter((m) => !C.isAnyMission(m));
  const key = (m: MissionSpec) => (C.isAnyMission(m) ? `any ${m.groups.join('+')}` : C.missionNeeds(m).map(([g, c]) => `${c}${g}`).join(' '));
  assert.strictEqual(new Set(colour.map(key)).size, 25, 'no colour card twice');
  const kinds = (pred: (needs: [Gem, number][]) => boolean) => colour.filter((m) => !C.isAnyMission(m) && pred(C.missionNeeds(m)));
  // The pendant: 5 pairs of one colour and 10 of two colours, 5 coins each.
  const samePairs = kinds((n) => n.length === 1 && n[0][1] === 2);
  const mixedPairs = kinds((n) => n.length === 2 && n.every(([, c]) => c === 1));
  // The crown: 10 of three colours, 10 coins each.
  const crowns = kinds((n) => n.length === 3 && n.every(([, c]) => c === 1));
  assert.deepStrictEqual([samePairs.length, mixedPairs.length, crowns.length], [5, 10, 10]);
  assert.ok([...samePairs, ...mixedPairs].every((m) => m.reward === 5));
  assert.ok(crowns.every((m) => m.reward === 10));
  assert.deepStrictEqual(deck.filter(C.isAnyMission).map((m) => [key(m), m.reward]), [
    ['any 2', 5], // pendant, 2 of the same gem
    ['any 3', 10], // crown, 3 of the same gem
    ['any 1+1+1', 5], // crown, 3 different gems
    ['any 1+1+1+1', 10], // shield, 4 different gems
    ['any 2+2', 15], // shield, 2 pairs
  ]);
  assert.deepStrictEqual(deck.map(C.missionName).filter((n, i, a) => a.indexOf(n) === i), ['pendant', 'crown', 'shield']);
  // Each call gives a fresh copy, so no two games share a mission object.
  const inner = (m: MissionSpec): object => (C.isAnyMission(m) ? m.groups : m.required);
  const again = C.buildMissionDeck();
  assert.ok(deck.every((m, i) => m !== again[i] && inner(m) !== inner(again[i])));
});

test('any-colour progress is the best way to fill the groups (checked against every way)', () => {
  const perms = (xs: Gem[]): Gem[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
  const all = perms([...C.GEM_TYPES]);
  const patterns = [[2], [3], [1, 1, 1], [1, 1, 1, 1], [2, 2], [3, 1], [1, 2]];
  for (let code = 0; code < 5 ** 5; code++) {
    const gems = counts([0, 1, 2, 3, 4].map((i) => Math.floor(code / 5 ** i) % 5));
    for (const groups of patterns) {
      const best = Math.max(...all.map((p) => groups.reduce((a, n, i) => a + Math.min(n, gems[p[i]]), 0)));
      const { have, size } = C.missionProgress({ groups, reward: 0 }, gems);
      assert.strictEqual(size, groups.reduce((a, b) => a + b, 0));
      assert.strictEqual(have, best, `${groups} with ${JSON.stringify(gems)}`);
    }
  }
});

test('what completes each any-colour card', () => {
  const done = (groups: number[], xs: number[]) => C.missionDone({ groups, reward: 0 }, counts(xs));
  //                     blue green pink purple yellow
  assert.ok(done([2], [0, 2, 0, 0, 0]));
  assert.ok(!done([2], [1, 1, 1, 1, 1]));
  assert.ok(done([3], [0, 0, 4, 0, 0]));
  assert.ok(!done([3], [2, 2, 2, 2, 2]));
  assert.ok(done([1, 1, 1], [1, 0, 1, 0, 1]));
  assert.ok(!done([1, 1, 1], [5, 3, 0, 0, 0]));
  assert.ok(done([1, 1, 1, 1], [1, 1, 0, 1, 1]));
  assert.ok(!done([1, 1, 1, 1], [2, 2, 2, 0, 0]));
  assert.ok(done([2, 2], [2, 0, 0, 3, 0]));
  assert.ok(!done([2, 2], [4, 0, 0, 0, 0]), 'four of one colour is not two pairs');
  assert.ok(!done([2, 2], [2, 1, 1, 1, 1]));
});

test('an any-colour mission is taken in play by the auction winner, and stays taken', () => {
  const s = E.createGame(players(3), { seed: 11 });
  s.missions = [
    { id: 25, groups: [2], reward: 5 },
    { id: 29, groups: [2, 2], reward: 15 },
    { id: 28, groups: [1, 1, 1, 1], reward: 10 },
  ];
  s.players[0].gems = counts([2, 1, 0, 0, 0]);
  s.players[1].gems = counts([0, 0, 0, 0, 1]); // P1 already holds 1 yellow, but not 2 of anything
  s.gemOffer = ['green', s.gemOffer[1]];
  s.lot = { id: 99, kind: 'treasure', gems: 1, effectiveGems: 1 };
  E.applyAction(s, 'p0', { type: 'bid', amount: 1 });
  E.applyAction(s, 'p1', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p0', { type: 'reveal', gem: s.players[0].hand[0] });
  // P0 now has 2 blue + 2 green: 2 of the same (already true) and 2 pairs; not 4 colours.
  assert.deepStrictEqual(s.players[0].missions.map((m) => m.id).sort(), [25, 29]);
  assert.deepStrictEqual(s.missions.map((m) => m.id), [28]);
  assert.ok(s.log.some((l) => l.text.includes('completes a mission (2 pairs of different colours) worth 15')), 'the log says which');
});

test('new games are dealt the printed cards, and their record says so', () => {
  const s = E.createGame(players(4), { seed: 5, chart: 'B' });
  assert.strictEqual(s.edition, 2);
  assert.ok(s.record && s.record.edition === 2);
  assert.deepStrictEqual(E.viewFor(s, 'p0').chart, { id: 'B', name: 'Scarcity', values: [20, 16, 12, 8, 4, 0] });
  const dealt = new Set([...s.missions].map((m) => JSON.stringify({ ...m, id: 0 })));
  const printed = new Set(C.buildMissionDeck().map((m) => JSON.stringify({ id: 0, ...m })));
  assert.ok([...dealt].every((m) => printed.has(m)));
});

test('createGame refuses an unknown edition of the cards', () => {
  for (const edition of [0, 3, 1.5, NaN]) assert.throws(() => E.createGame(players(3), { edition }), /Unknown edition/, String(edition));
  // From a record sent by another browser, anything may come.
  const rec = { ...(E.createGame(players(3), { seed: 1 }).record as GameRecord), edition: '__proto__' } as unknown as GameRecord;
  assert.throws(() => E.replay(rec), /Unknown edition/);
});

// Played and saved by the code from before editions (test/game/fixtures says how).
const old = JSON.parse(readFileSync(new URL('./fixtures/edition1-game.json', import.meta.url), 'utf8')) as {
  record: GameRecord; result: Result; missions: number[][]; midStep: number; mid: GameState;
};

test('a game from before editions replays as it was played, with the old cards', () => {
  assert.strictEqual(old.record.edition, undefined);
  const s = E.replay(old.record);
  assert.strictEqual(s.edition, 1);
  assert.deepStrictEqual(json(s.result), old.result);
  assert.deepStrictEqual(s.players.map((p) => p.missions.map((m) => m.id)), old.missions);
  // A three-of-one-colour mission, which the printed deck does not have, was taken.
  assert.ok(s.players.flatMap((p) => p.missions).some((m: Mission) => !C.isAnyMission(m) && Object.values(m.required).includes(3)));
  const rev = E.review(old.record);
  assert.deepStrictEqual(json(rev.final.result), old.result);
  assert.ok(rev.players && rev.players.every((p, i) => p.total === old.result.scores[i].total));
});

test('a game saved half-way before editions finishes as it would have, on its old chart', () => {
  const s: GameState = JSON.parse(JSON.stringify(old.mid));
  assert.strictEqual(s.edition, undefined);
  // Chart B was "Peak" then, and still is for this game.
  assert.deepStrictEqual(E.viewFor(s, 'p0').chart, { id: 'B', name: 'Peak', values: [0, 6, 12, 18, 12, 6] });
  assert.ok(s.record);
  assert.strictEqual(s.record.actions.length, old.midStep);
  for (const { playerId, action } of old.record.actions.slice(old.midStep)) E.applyAction(s, playerId, action);
  assert.deepStrictEqual(json(s.result), old.result);
  // and the replay of the game it ends as matches it, which the results screen checks before offering one
  assert.deepStrictEqual(E.replay(s.record).result, s.result);
});
