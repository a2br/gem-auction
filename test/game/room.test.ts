// Seating: the host can move players so the online order matches the order
// people sit in around a real table. Seats go clockwise and only the circle
// matters, so a move names the neighbour to sit before, not a position.
import test from 'node:test';
import assert from 'node:assert';
import * as Room from '../../src/game/room.ts';
import type { Room as RoomState } from '../../src/game/types.ts';

const ids = (seats: { id: string }[]) => seats.map((s) => s.id);
const seatsOf = (...names: string[]) => names.map((id) => ({ id, name: id.toUpperCase(), isBot: false }));
// The circle starting from `first`, so circles can be compared whatever the
// list's starting point.
const circle = (list: string[], first: string) => { const i = list.indexOf(first); return list.slice(i).concat(list.slice(0, i)); };

const gameOf = (room: RoomState) => { assert.ok(room.game); return room.game; };

test('reseat puts the player just before the named neighbour and keeps everyone else in order', () => {
  const seats = seatsOf('a', 'b', 'c', 'd', 'e');
  for (const x of ids(seats)) {
    for (const y of ids(seats)) {
      if (x === y) continue;
      const out = ids(Room.reseat(seats, x, y));
      assert.strictEqual(out.length, 5);
      assert.deepStrictEqual([...out].sort(), ids(seats), 'same players');
      // y now sits on x's left (next clockwise), wrapping round the end of the list
      assert.strictEqual(out[(out.indexOf(x) + 1) % 5], y, `${x} before ${y}: ${out}`);
      // the others keep their order round the table
      const others = (list: string[]) => circle(list.filter((p) => p !== x), y);
      assert.deepStrictEqual(others(out), others(ids(seats)));
    }
  }
});

test('reseat: examples, a no-op, and players who are gone', () => {
  const seats = seatsOf('h', 'a', 'b', 'c');
  assert.deepStrictEqual(ids(Room.reseat(seats, 'c', 'a')), ['h', 'c', 'a', 'b']);
  // before the first seat in the list = last in the circle before it
  assert.deepStrictEqual(circle(ids(Room.reseat(seats, 'a', 'h')), 'h'), ['h', 'b', 'c', 'a']);
  // already there, or before themselves: nothing changes
  assert.deepStrictEqual(ids(Room.reseat(seats, 'a', 'b')), ['h', 'a', 'b', 'c']);
  assert.deepStrictEqual(ids(Room.reseat(seats, 'a', 'a')), ['h', 'a', 'b', 'c']);
  assert.deepStrictEqual(ids(seats), ['h', 'a', 'b', 'c'], 'the input is not changed');
  assert.throws(() => Room.reseat(seats, 'zz', 'a'), Room.RoomError);
  assert.throws(() => Room.reseat(seats, 'a', 'zz'), Room.RoomError);
  assert.throws(() => Room.reseat(seats, 'a', undefined), Room.RoomError);
});

test('peer-to-peer room: only the host moves seats, and only before the game', () => {
  const room = Room.createRoom('ABCD', { id: 'h', name: 'Host' });
  Room.join(room, { id: 'a', name: 'Ann' });
  Room.join(room, { id: 'b', name: 'Bo' });
  Room.lobbyOp(room, 'h', { op: 'addBot' });
  const bot = room.seats[3].id;
  Room.lobbyOp(room, 'h', { op: 'moveSeat', playerId: bot, before: 'a' });
  assert.deepStrictEqual(ids(room.seats), ['h', bot, 'a', 'b']);
  assert.throws(() => Room.lobbyOp(room, 'a', { op: 'moveSeat', playerId: 'b', before: 'a' }), /Only the host/);
  assert.throws(() => Room.lobbyOp(room, 'h', { op: 'moveSeat', playerId: 'gone', before: 'a' }), /no longer in the room/);
  // the game is dealt in that order
  Room.lobbyOp(room, 'h', { op: 'start' });
  assert.deepStrictEqual(gameOf(room).players.map((p) => p.id), ['h', bot, 'a', 'b']);
  assert.throws(() => Room.lobbyOp(room, 'h', { op: 'moveSeat', playerId: 'b', before: 'a' }), /has started/);
});

// The server's moveSeat endpoint is tested in server.test.ts.

test('peer-to-peer room: chart names inherited from Object.prototype are refused', () => {
  const room = Room.createRoom('ABCD', { id: 'h', name: 'H' });
  for (const chart of ['toString', '__proto__', 'constructor']) {
    assert.throws(() => Room.lobbyOp(room, 'h', { op: 'chart', chart }), /Unknown chart/, chart);
  }
  assert.strictEqual(room.chart, 'A');
});

// Guests: seat ids are public (every player's view lists them), so a guest
// who joined with a token gets the seat back only with that token.
test('peer-to-peer room: a guest takes their seat back with its token, nobody else can', () => {
  const room = Room.createRoom('ABCD', { id: 'h', name: 'Host' });
  const ann = Room.join(room, { id: 'a', name: 'Ann', token: 'secret-a' });
  assert.strictEqual(Room.join(room, { id: 'a', name: 'Ann', token: 'secret-a' }), ann, 'a reload finds the same seat');
  assert.throws(() => Room.join(room, { id: 'a', name: 'Mallory', token: 'guess' }), /belongs to someone else/);
  assert.throws(() => Room.join(room, { id: 'a', name: 'Mallory' }), /belongs to someone else/);
  assert.throws(() => Room.join(room, { id: 'h', name: 'Mallory' }), /belongs to someone else/, 'nobody joins as the host');
  // seats taken before guests had tokens still come back by id
  const old = Room.join(room, { id: 'o', name: 'Old' });
  assert.strictEqual(old.token, undefined);
  assert.strictEqual(Room.join(room, { id: 'o', name: 'Old' }), old);
  // tokens are never in what players see
  const seen = JSON.stringify(Room.view(room, 'o', ['h', 'a', 'o']));
  assert.ok(!seen.includes('secret-a'), seen);
});

test('peer-to-peer room: someone who left mid-game cannot take the bot\'s seat back', () => {
  const room = Room.createRoom('ABCD', { id: 'h', name: 'Host' });
  Room.join(room, { id: 'a', name: 'Ann', token: 'ta' });
  Room.join(room, { id: 'b', name: 'Bo', token: 'tb' });
  Room.lobbyOp(room, 'h', { op: 'start' });
  Room.lobbyOp(room, 'a', { op: 'leave' });
  const seat = room.seats.find((s) => s.id === 'a');
  assert.ok(seat && seat.isBot && seat.token === undefined);
  assert.throws(() => Room.join(room, { id: 'a', name: 'Ann', token: 'ta' }), /a bot plays your seat/);
});

// "Your games": a room in a few words, made from one player's view only.
test('summary: lobby, playing, whose move, and the end, from each player\'s own view', () => {
  const room = Room.createRoom('ABCD', { id: 'h', name: 'Host' });
  Room.join(room, { id: 'a', name: 'Ann', token: 'ta' });
  const sum = (id: string) => Room.summary(Room.view(room, id, []));
  assert.deepStrictEqual(sum('h'), { state: 'lobby', round: 0, players: [{ name: 'Host', isBot: false }, { name: 'Ann', isBot: false }], yourMove: false, host: true, won: null });
  assert.strictEqual(sum('a').host, false);
  Room.lobbyOp(room, 'h', { op: 'addBot' });
  Room.lobbyOp(room, 'h', { op: 'start' });
  assert.deepStrictEqual([sum('h').state, sum('h').round, sum('h').yourMove, sum('a').yourMove], ['playing', 1, true, true]);
  Room.act(room, 'h', { type: 'bid', amount: 3 });
  assert.deepStrictEqual([sum('h').yourMove, sum('a').yourMove], [false, true], 'a bid is in: no longer your move');
  // play it out with bots in every seat
  const game = gameOf(room);
  for (const p of game.players) p.isBot = true;
  room.seats.forEach((s) => { s.isBot = true; });
  for (let guard = 0; game.phase !== 'over' && guard < 5000; guard++) {
    const id = Room.nextBot(room);
    assert.ok(id);
    Room.botMove(room, id);
  }
  const winners = game.result ? game.result.winners : [];
  for (const id of ['h', 'a']) {
    const s = sum(id);
    assert.deepStrictEqual([s.state, s.yourMove, s.won], ['over', false, winners.includes(id)]);
    assert.strictEqual(s.round, game.round);
  }
});
