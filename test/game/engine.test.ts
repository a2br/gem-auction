import test from 'node:test';
import assert from 'node:assert';
import * as E from '../../src/game/engine.ts';
import * as bots from '../../src/game/bots/index.ts';
import * as Room from '../../src/game/room.ts';
import type { CardSpec, GameState } from '../../src/game/types.ts';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true }));
const totalGems = (s: GameState) => s.gemDeck.length + s.gemOffer.filter(Boolean).length
  + s.players.reduce((a, p) => a + p.hand.length + Object.values(p.gems).reduce((x, y) => x + y, 0), 0)
  + Object.values(s.valueDisplay).reduce((a, b) => a + b, 0);

function runWithBots(s: GameState, seed: number, kinds: Record<string, string> | null = null) {
  const rng = E.makeRng(seed);
  let guard = 0;
  while (s.phase !== 'over') {
    const pid = E.waitingOn(s)[0];
    E.applyAction(s, pid, bots.decideFor(s, pid, kinds ? kinds[pid] : bots.DEFAULT, rng));
    if (++guard > 5000) throw new Error('game did not end');
  }
}

test('setup matches player count table', () => {
  for (const [n, coins, hand] of [[3, 35, 5], [4, 25, 4], [5, 20, 3]]) {
    const s = E.createGame(players(n), { seed: 1 });
    assert.ok(s.players.every((p) => p.coins === coins && p.hand.length === hand));
    assert.strictEqual(s.missions.length, 4);
    assert.ok(s.gemOffer[0] && s.gemOffer[1]);
    assert.strictEqual(totalGems(s), 30);
    assert.strictEqual(s.phase, 'bidding');
    assert.strictEqual(s.auctionDeck.length, 24);
  }
});

test('full bot games end with conserved gems and consistent scoring', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const n = 3 + (seed % 3);
    const s = E.createGame(players(n), { seed, chart: 'ABCDE'[seed % 5] });
    runWithBots(s, seed);
    assert.strictEqual(s.gemDeck.length + s.gemOffer.filter(Boolean).length, 0);
    const shown = Object.values(s.valueDisplay).reduce((a, b) => a + b, 0);
    const collected = s.players.reduce((a, p) => a + Object.values(p.gems).reduce((x, y) => x + y, 0), 0);
    assert.strictEqual(shown + collected, 30); // every hand gem ends in the display
    assert.ok(s.result);
    for (const sc of s.result.scores) {
      assert.strictEqual(sc.total, sc.coins + sc.gems + sc.loans + sc.invests + sc.missions);
    }
    assert.ok(s.result.winners.length >= 1);
  }
});

function forceLot(s: GameState, lot: CardSpec) {
  s.lot = lot.kind === 'treasure' ? { id: 99, ...lot, effectiveGems: lot.gems } : { id: 99, ...lot };
}

test('treasure: highest bid pays and takes first-slot gem; offer replenishes', () => {
  const s = E.createGame(players(3), { seed: 7 });
  forceLot(s, { kind: 'treasure', gems: 1 });
  const [first, second] = s.gemOffer;
  assert.ok(first);
  const nextDeck = s.gemDeck[0];
  E.applyAction(s, 'p0', { type: 'bid', amount: 3 });
  E.applyAction(s, 'p1', { type: 'bid', amount: 5 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 0 });
  const p1 = s.players[1];
  assert.strictEqual(p1.coins, 30);
  assert.strictEqual(p1.gems[first], 1);
  assert.deepStrictEqual(s.gemOffer, [second, nextDeck]);
  assert.strictEqual(s.phase, 'reveal');
  assert.throws(() => E.applyAction(s, 'p0', { type: 'reveal', gem: s.players[0].hand[0] }), E.RuleError);
  const g = p1.hand[0];
  E.applyAction(s, 'p1', { type: 'reveal', gem: g });
  assert.strictEqual(s.valueDisplay[g], 1);
  assert.strictEqual(p1.hand.length, 4);
  assert.strictEqual(s.phase, 'bidding');
  assert.strictEqual(s.round, 2);
});

test('bid cap: unlocked coins, plus L on a loan', () => {
  const s = E.createGame(players(3), { seed: 3 });
  forceLot(s, { kind: 'treasure', gems: 1 });
  assert.throws(() => E.applyAction(s, 'p0', { type: 'bid', amount: 36 }), /at most 35/);
  assert.throws(() => E.applyAction(s, 'p0', { type: 'bid', amount: -1 }), E.RuleError);
  assert.throws(() => E.applyAction(s, 'p0', { type: 'bid', amount: 1.5 }), E.RuleError);
  forceLot(s, { kind: 'loan', amount: 10 });
  E.applyAction(s, 'p0', { type: 'bid', amount: 45 });
  E.applyAction(s, 'p1', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 0 });
  assert.strictEqual(s.players[0].coins, 0); // 35 + 10 - 45
  assert.deepStrictEqual(s.players[0].loans.map((l) => l.amount), [10]);
});

test('invest locks the bid; locked coins are not biddable and return at the end', () => {
  const s = E.createGame(players(3), { seed: 4 });
  forceLot(s, { kind: 'invest', amount: 5 });
  E.applyAction(s, 'p0', { type: 'bid', amount: 20 });
  E.applyAction(s, 'p1', { type: 'bid', amount: 1 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 1 });
  const p0 = s.players[0];
  assert.strictEqual(p0.coins, 15);
  assert.deepStrictEqual(p0.invests[0], { id: 99, amount: 5, locked: 20 });
  E.applyAction(s, 'p0', { type: 'reveal', gem: p0.hand[0] });
  forceLot(s, { kind: 'treasure', gems: 1 });
  assert.throws(() => E.applyAction(s, 'p0', { type: 'bid', amount: 16 }), /at most 15/);
});

test('first-auction tie goes to rock-paper-scissors; later ties go clockwise', () => {
  const s = E.createGame(players(4), { seed: 5 });
  forceLot(s, { kind: 'treasure', gems: 1 });
  for (const p of ['p0', 'p1', 'p2']) E.applyAction(s, p, { type: 'bid', amount: 4 });
  E.applyAction(s, 'p3', { type: 'bid', amount: 2 });
  assert.strictEqual(s.phase, 'rps');
  assert.throws(() => E.applyAction(s, 'p3', { type: 'rps', choice: 'rock' }), E.RuleError);
  for (const bogus of ['constructor', 'toString', '__proto__', 'lizard']) {
    assert.throws(() => E.applyAction(s, 'p0', { type: 'rps', choice: bogus }), E.RuleError);
  }
  // all three shapes -> replay
  E.applyAction(s, 'p0', { type: 'rps', choice: 'rock' });
  E.applyAction(s, 'p1', { type: 'rps', choice: 'paper' });
  E.applyAction(s, 'p2', { type: 'rps', choice: 'scissors' });
  assert.strictEqual(s.phase, 'rps');
  assert.ok(s.rps);
  assert.strictEqual(s.rps.round, 2);
  // two papers beat rock -> p1 & p2 continue
  E.applyAction(s, 'p0', { type: 'rps', choice: 'rock' });
  E.applyAction(s, 'p1', { type: 'rps', choice: 'paper' });
  E.applyAction(s, 'p2', { type: 'rps', choice: 'paper' });
  assert.deepStrictEqual(s.rps.tied, [1, 2]);
  E.applyAction(s, 'p1', { type: 'rps', choice: 'scissors' });
  E.applyAction(s, 'p2', { type: 'rps', choice: 'paper' });
  assert.strictEqual(s.prevWinner, 1);
  assert.strictEqual(s.players[1].coins, 21);
  E.applyAction(s, 'p1', { type: 'reveal', gem: s.players[1].hand[0] });

  // Tie between p0 and p3 at 0: clockwise from p1 -> p2 (not tied), p3 wins.
  forceLot(s, { kind: 'treasure', gems: 1 });
  E.applyAction(s, 'p0', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p1', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p3', { type: 'bid', amount: 0 });
  assert.strictEqual(s.prevWinner, 2); // all tied at 0: closest clockwise from p1 is p2
});

test('treasure of 2 with only 1 gem left counts as 1; game ends after last gem', () => {
  const s = E.createGame(players(3), { seed: 9 });
  s.gemDeck = [];
  s.gemOffer = ['blue', null];
  s.auctionDeck.unshift({ id: 50, kind: 'treasure', gems: 2 });
  forceLot(s, { kind: 'loan', amount: 10 });
  for (const p of ['p0', 'p1', 'p2']) E.applyAction(s, p, { type: 'bid', amount: p === 'p0' ? 1 : 0 });
  E.applyAction(s, 'p0', { type: 'reveal', gem: s.players[0].hand[0] });
  assert.ok(s.lot && s.lot.kind === 'treasure');
  assert.strictEqual(s.lot.effectiveGems, 1);
  for (const p of ['p0', 'p1', 'p2']) E.applyAction(s, p, { type: 'bid', amount: p === 'p2' ? 2 : 0 });
  assert.strictEqual(s.players[2].gems.blue, 1);
  E.applyAction(s, 'p2', { type: 'reveal', gem: s.players[2].hand[0] });
  assert.strictEqual(s.phase, 'over');
  assert.ok(s.players.every((p) => true));
  const shown = Object.values(s.valueDisplay).reduce((a, b) => a + b, 0);
  assert.strictEqual(shown, 15); // all 15 dealt hand gems revealed at the end
});

test('missions are claimed from the collection and not reused by others', () => {
  const s = E.createGame(players(3), { seed: 11 });
  s.missions = [{ id: 1, required: { blue: 1, green: 1 }, reward: 5 }, { id: 2, required: { blue: 1 }, reward: 10 }];
  s.players[0].gems.green = 1;
  s.gemOffer = ['blue', s.gemOffer[1]];
  forceLot(s, { kind: 'treasure', gems: 1 });
  E.applyAction(s, 'p0', { type: 'bid', amount: 1 });
  E.applyAction(s, 'p1', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p0', { type: 'reveal', gem: s.players[0].hand[0] });
  assert.deepStrictEqual(s.players[0].missions.map((m) => m.id).sort(), [1, 2]); // MISS-3: gems shared
  assert.strictEqual(s.missions.length, 0);
});

test('a winner with an empty hand reveals nothing', () => {
  const s = E.createGame(players(3), { seed: 12 });
  s.players[0].hand = [];
  forceLot(s, { kind: 'loan', amount: 10 });
  E.applyAction(s, 'p0', { type: 'bid', amount: 2 });
  E.applyAction(s, 'p1', { type: 'bid', amount: 0 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 0 });
  assert.strictEqual(s.phase, 'bidding');
});

test('view hides other hands and sealed bids', () => {
  const s = E.createGame(players(3), { seed: 13 });
  E.applyAction(s, 'p0', { type: 'bid', amount: 2 });
  const v = E.viewFor(s, 'p1');
  assert.ok(Array.isArray(v.players[1].hand));
  assert.strictEqual(v.players[0].hand, null);
  assert.strictEqual(v.myBid, null);
  assert.strictEqual(v.players[0].hasBid, true);
  assert.ok(!JSON.stringify(v).includes('"bids"'));
  assert.ok(!('gemDeck' in v) && !('auctionDeck' in v));
});

test('every bot level plays whole games alongside the others', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const n = 3 + (seed % 3);
    const s = E.createGame(players(n), { seed, chart: 'ABCDE'[seed % 5] });
    const kinds = Object.fromEntries(s.players.map((p, i) => [p.id, bots.names[(i + seed) % bots.names.length]]));
    runWithBots(s, seed, kinds);
    const shown = Object.values(s.valueDisplay).reduce((a, b) => a + b, 0);
    const collected = s.players.reduce((a, p) => a + Object.values(p.gems).reduce((x, y) => x + y, 0), 0);
    assert.strictEqual(shown + collected, 30);
  }
});

test('bots decide from their own view only', () => {
  // Shuffle what a bot cannot see (other hands and the gem deck): its view and
  // therefore its decision stay the same.
  for (let seed = 1; seed <= 20; seed++) {
    const s = E.createGame(players(4), { seed });
    E.applyAction(s, 'p1', { type: 'bid', amount: 1 });
    const t: GameState = JSON.parse(JSON.stringify(s));
    const hidden = [...t.players.slice(1).flatMap((p) => p.hand), ...t.gemDeck];
    const mixed = hidden.slice().reverse();
    let k = 0;
    for (const p of t.players.slice(1)) p.hand = p.hand.map(() => mixed[k++]);
    t.gemDeck = t.gemDeck.map(() => mixed[k++]);
    assert.deepStrictEqual(E.viewFor(t, 'p0'), E.viewFor(s, 'p0'));
    for (const kind of bots.names) {
      assert.deepStrictEqual(bots.decideFor(t, 'p0', kind, E.makeRng(seed)), bots.decideFor(s, 'p0', kind, E.makeRng(seed)));
    }
  }
});

test('seats name their bot; unknown or missing names play as the default bot', () => {
  const r = Room.createRoom('ABCD', { id: 'h', name: 'Host' });
  Room.lobbyOp(r, 'h', { op: 'addBot', bot: 'easy' });
  Room.lobbyOp(r, 'h', { op: 'addBot', bot: 'nope' });
  Room.lobbyOp(r, 'h', { op: 'addBot', bot: 'constructor' });
  assert.deepStrictEqual(r.seats.slice(1).map((s) => s.bot), ['easy', bots.DEFAULT, bots.DEFAULT]);
  assert.strictEqual(bots.botFor(undefined), bots.bots[bots.DEFAULT]);
  assert.strictEqual(bots.botFor('default'), bots.bots[bots.DEFAULT]); // the default bot of earlier versions
  delete r.seats[2].bot; // a seat saved before bots had names
  assert.deepStrictEqual(Room.view(r, 'h', ['h']).seats.map((s) => s.bot), [null, 'easy', bots.DEFAULT, bots.DEFAULT]);
});

test('createGame refuses chart names inherited from Object.prototype', () => {
  for (const chart of ['toString', '__proto__', 'constructor']) {
    assert.throws(() => E.createGame(players(3), { chart }), /Unknown value chart/, chart);
  }
});
