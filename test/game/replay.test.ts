// The game record: rebuilding a game from it must give back exactly the game
// that was played, and it must stay secret until the game is over.
import test from 'node:test';
import assert from 'node:assert';
import * as E from '../../src/game/engine.ts';
import * as C from '../../src/game/config.ts';
import * as bots from '../../src/game/bots/index.ts';
import * as Room from '../../src/game/room.ts';
import type { GameRecord, GameState, Result, ReviewPlayer, Room as RoomState } from '../../src/game/types.ts';

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true }));
// Mix the levels around the table.
const levelOf = (pid: string) => bots.names[Number(pid.slice(1)) % bots.names.length];
// What every finished or new game has (games saved before records existed have none).
const recordOf = (s: GameState): GameRecord => { assert.ok(s.record); return s.record; };
const gameOf = (room: RoomState): GameState => { assert.ok(room.game); return room.game; };

// A full bot game; onStep(state) is called after every move.
function botGame(n: number, chart: string, seed: number, onStep: (s: GameState) => void = () => {}) {
  const s = E.createGame(seats(n), { seed, chart });
  const rng = E.makeRng(seed * 7 + 1);
  let guard = 0;
  while (s.phase !== 'over') {
    const pid = E.waitingOn(s)[0];
    E.applyAction(s, pid, bots.decideFor(s, pid, levelOf(pid), rng));
    onStep(s);
    if (++guard > 5000) throw new Error('game did not end');
  }
  return s;
}

const charts = Object.keys(C.VALUE_CHARTS);
const cases: [number, string, number][] = [];
for (const n of [3, 4, 5]) for (const chart of charts) for (let k = 0; k < 8; k++) cases.push([n, chart, 1000 * n + 37 * k + chart.charCodeAt(0)]);

test('createGame from the recorded inputs deals the same game', () => {
  for (const [n, chart, seed] of cases) {
    const s = E.createGame(seats(n), { seed, chart });
    const again = E.createGame(recordOf(s).seats, { seed: recordOf(s).seed, chart: recordOf(s).chart });
    assert.deepStrictEqual(again, s);
  }
  // with no seed given, the random one is what gets recorded
  const s = E.createGame(seats(4), { chart: 'B' });
  assert.deepStrictEqual(E.replay(recordOf(s)), s);
});

test('replaying the record of a finished game gives back the same game, at 3, 4 and 5 players on every chart', () => {
  for (const [n, chart, seed] of cases) {
    const s = botGame(n, chart, seed);
    // what clients receive: the record as JSON, through viewFor
    const rec = JSON.parse(JSON.stringify(E.viewFor(s, null).record));
    const again = E.replay(rec);
    assert.deepStrictEqual(again, s, `n=${n} chart=${chart} seed=${seed}`);
    assert.deepStrictEqual(again.result, s.result); // scores, values, winners
    assert.deepStrictEqual(again.valueDisplay, s.valueDisplay);
    assert.deepStrictEqual(again.players.map((p) => [p.gems, p.missions, p.loans, p.invests]),
      s.players.map((p) => [p.gems, p.missions, p.loans, p.invests]));
  }
});

test('any moment of the game can be rebuilt from the record', () => {
  const states: string[] = [];
  const s = botGame(4, 'C', 4242, (st) => states.push(JSON.stringify({ ...st, record: undefined })));
  states.forEach((json, k) => {
    assert.strictEqual(JSON.stringify({ ...E.replay(recordOf(s), k + 1), record: undefined }), json);
  });
});

test('the record never reaches a client before the game is over', () => {
  for (const [n, chart, seed] of cases.filter((_, i) => i % 4 === 0)) {
    const ids = seats(n).map((p) => p.id);
    const check = (s: GameState) => {
      for (const id of [...ids, null]) {
        const v = E.viewFor(s, id);
        assert.strictEqual(v.record, null);
        const json = JSON.stringify(v);
        for (const secret of ['"seed"', '"actions"', '"seats"', '"gemDeck"', '"auctionDeck"']) assert.ok(!json.includes(secret), secret);
        // bids already revealed (the last auction's) are public; this round's sealed ones are not
        if (s.phase === 'bidding') {
          assert.strictEqual(v.revealedBids, null);
          assert.ok(!v.lastAuction || v.lastAuction.round < v.round);
          assert.strictEqual(v.myBid, id ? s.bids[id] ?? null : null);
        }
        v.players.forEach((p) => {
          assert.strictEqual(p.hand, p.id === id ? p.hand : null); // only your own hand
          assert.strictEqual(p.endReveal, null);
        });
      }
    };
    const s = botGame(n, chart, seed, (st) => { if (st.phase !== 'over') check(st); });
    check(E.createGame(seats(n), { seed, chart }));
    // once it is over, everyone gets the same full record
    for (const id of [...ids, null]) assert.deepStrictEqual(E.viewFor(s, id).record, s.record);
  }
});

test('peer-to-peer rooms pass the record on only at the end', () => {
  const room = Room.createRoom('ABCD', { id: 'h', name: 'Host' });
  for (let i = 0; i < 3; i++) Room.lobbyOp(room, 'h', { op: 'addBot' });
  Room.lobbyOp(room, 'h', { op: 'start' });
  // the host plays its own moves with the bot's policy
  while (gameOf(room).phase !== 'over') {
    assert.strictEqual(Room.view(room, 'h', ['h']).game?.record, null);
    const id = E.waitingOn(gameOf(room))[0];
    if (id === 'h') Room.act(room, 'h', bots.decideFor(gameOf(room), 'h', bots.DEFAULT, E.makeRng(gameOf(room).version + 1)));
    else Room.botMove(room, id);
  }
  const rec = Room.view(room, 'h', ['h']).game?.record;
  assert.ok(rec && rec.actions.length > 0);
  assert.deepStrictEqual(E.replay(JSON.parse(JSON.stringify(rec))), room.game);
});

test('after a player leaves mid-game, the rebuilt game has the same outcome', () => {
  // Leaving renames the seat "… (bot)" in the live game; the record keeps the
  // seats as dealt, so only that name differs. (The client compares outcomes
  // without names for this reason.)
  const room = Room.createRoom('LEAV', { id: 'h', name: 'Host' });
  Room.join(room, { id: 'g', name: 'Guest' });
  Room.lobbyOp(room, 'h', { op: 'addBot', bot: 'hard' });
  Room.lobbyOp(room, 'h', { op: 'start' });
  const human = (id: string) => bots.decideFor(gameOf(room), id, bots.DEFAULT, E.makeRng(gameOf(room).version + 7));
  const seat = (id: string) => { const s = room.seats.find((x) => x.id === id); assert.ok(s); return s; };
  while (gameOf(room).phase !== 'over') {
    if (gameOf(room).round === 4 && !seat('g').isBot) Room.lobbyOp(room, 'g', { op: 'leave' });
    const id = E.waitingOn(gameOf(room))[0];
    if (seat(id).isBot) Room.botMove(room, id);
    else Room.act(room, id, human(id));
  }
  assert.strictEqual(seat('g').bot, bots.DEFAULT);
  const rec = Room.view(room, 'h', ['h']).game?.record;
  assert.ok(rec);
  const rebuilt = E.replay(rec).result;
  const played = gameOf(room).result;
  assert.ok(rebuilt && played);
  const strip = (res: Result) => ({ ...res, scores: res.scores.map(({ name: _name, ...rest }) => rest) });
  assert.deepStrictEqual(strip(rebuilt), strip(played));
  assert.notDeepStrictEqual(rebuilt.scores.map((x) => x.name), played.scores.map((x) => x.name));
});

test('only the applied move is recorded, normalised, and refused moves are not', () => {
  const s = E.createGame(seats(3), { seed: 3 });
  assert.throws(() => E.applyAction(s, 'p0', { type: 'bid', amount: 999 }), E.RuleError);
  assert.throws(() => E.applyAction(s, 'nobody', { type: 'bid', amount: 1 }), E.RuleError);
  E.applyAction(s, 'p0', { type: 'bid', amount: '4', junk: 'x'.repeat(1000) });
  assert.deepStrictEqual(recordOf(s).actions, [{ playerId: 'p0', action: { type: 'bid', amount: 4 } }]);
});

test('games saved before records existed keep working and simply have none', () => {
  const s = botGame(3, 'A', 77, (st) => { if (st.round === 3) delete st.record; });
  assert.strictEqual(s.phase, 'over');
  assert.strictEqual(E.viewFor(s, 'p0').record, null);
  // a state saved mid-game without a record, loaded and played on
  const old = E.createGame(seats(4), { seed: 5 });
  delete old.record;
  const loaded: GameState = JSON.parse(JSON.stringify(old));
  const rng = E.makeRng(1);
  while (loaded.phase !== 'over') { const pid = E.waitingOn(loaded)[0]; E.applyAction(loaded, pid, bots.decideFor(loaded, pid, bots.DEFAULT, rng)); }
  assert.strictEqual(E.viewFor(loaded, null).record, null);
});

test('review: rounds as played, and hindsight that adds up to every final total', () => {
  for (const [n, chart, seed] of cases) {
    const s = botGame(n, chart, seed);
    const rev = E.review(recordOf(s));
    assert.deepStrictEqual(rev.final, JSON.parse(JSON.stringify({ ...s, log: undefined, pastRounds: undefined, record: undefined })));
    assert.strictEqual(rev.rounds.length, s.round);
    rev.rounds.forEach((r, i) => {
      assert.strictEqual(r.round, i + 1);
      assert.ok(r.auction);
      assert.strictEqual(r.start.round, r.round);
      assert.strictEqual(r.start.phase, 'bidding');
      assert.deepStrictEqual(r.start.bids, {});
      assert.strictEqual(r.auction.round, r.round);
      assert.strictEqual(Object.keys(r.auction.bids).length, n);
      assert.strictEqual(r.auction.bid, Math.max(...Object.values(r.auction.bids)));
      // missions only change hands when a collection grows: the treasure winner's
      for (const c of r.claimed) assert.strictEqual(c.playerId, r.auction.winner);
      if (r.claimed.length) assert.strictEqual(r.auction.lot.kind, 'treasure');
    });
    // round 1 starts with the deal
    assert.deepStrictEqual(rev.rounds[0].start.players.map((p) => p.hand), E.createGame(seats(n), { seed, chart }).players.map((p) => p.hand));
    // where the points came from: starting coins + what every lot won did = the final total
    assert.ok(s.result && rev.players);
    for (const sc of s.result.scores) {
      const row: ReviewPlayer | undefined = rev.players.find((p) => p.id === sc.id);
      assert.ok(row);
      assert.strictEqual(row.total, sc.total, `n=${n} chart=${chart} seed=${seed} ${sc.id}`);
      assert.strictEqual(row.gems, sc.gems);
      assert.strictEqual(row.missions, sc.missions);
      const nets = rev.rounds.filter((r) => r.auction?.winner === sc.id).reduce((a, r) => a + (r.hindsight?.net ?? NaN), 0);
      assert.strictEqual(row.start + nets, sc.total);
    }
  }
});

test('the history: every finished round, as the review saw it, in every view', () => {
  for (const [n, chart, seed] of cases.filter((_, i) => i % 4 === 0)) {
    const s = botGame(n, chart, seed);
    const rev = E.review(recordOf(s));
    assert.ok(s.pastRounds);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(s.pastRounds)), rev.rounds.map((r) => JSON.parse(JSON.stringify({ auction: r.auction, claimed: r.claimed }))));
    for (const id of [null, 'p0']) assert.deepStrictEqual(E.viewFor(s, id).pastRounds, s.pastRounds);
  }
  // mid-game: the round in progress is not in it yet, and nothing secret is
  const mid = E.createGame(seats(3), { seed: 9 });
  E.applyAction(mid, 'p0', { type: 'bid', amount: 3 });
  assert.deepStrictEqual(E.viewFor(mid, 'p1').pastRounds, []);
});

test('games saved before the history existed play on without one', () => {
  const old = E.createGame(seats(3), { seed: 5 });
  delete old.pastRounds;
  const loaded: GameState = JSON.parse(JSON.stringify(old));
  const rng = E.makeRng(2);
  while (loaded.phase !== 'over') { const pid = E.waitingOn(loaded)[0]; E.applyAction(loaded, pid, bots.decideFor(loaded, pid, bots.DEFAULT, rng)); }
  assert.strictEqual(loaded.pastRounds, undefined);
  assert.strictEqual(E.viewFor(loaded, 'p0').pastRounds, null);
});

test('review explains tie-breaks: rock-paper-scissors throws and the next-highest bid', () => {
  const s = E.createGame(seats(3), { seed: 21 });
  for (const p of ['p0', 'p1']) E.applyAction(s, p, { type: 'bid', amount: 5 });
  E.applyAction(s, 'p2', { type: 'bid', amount: 2 });
  E.applyAction(s, 'p0', { type: 'rps', choice: 'rock' });
  E.applyAction(s, 'p1', { type: 'rps', choice: 'rock' });
  E.applyAction(s, 'p0', { type: 'rps', choice: 'paper' });
  E.applyAction(s, 'p1', { type: 'rps', choice: 'rock' });
  E.applyAction(s, 'p0', { type: 'reveal', gem: s.players[0].hand[0] });
  const [r1, r2] = E.review(recordOf(s)).rounds;
  assert.ok(r1.auction);
  assert.strictEqual(r1.auction.winner, 'p0');
  assert.strictEqual(r1.auction.tieBreak, 'rps');
  assert.strictEqual(r1.auction.rpsHistory?.length, 2);
  assert.strictEqual(r1.second, 5);
  assert.strictEqual(r1.hindsight, undefined); // not over yet: no hindsight
  assert.strictEqual(r2.auction, null); // the round being bid on
});
