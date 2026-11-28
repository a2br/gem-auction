// Seating: the host can move players so the online order matches the order
// people sit in around a real table. Seats go clockwise and only the circle
// matters, so a move names the neighbour to sit before, not a position.
import test from 'node:test';
import assert from 'node:assert';
import * as Room from '../src/room.ts';
import type { Room as RoomState } from '../src/types.ts';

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
