// "Your games": the seats this browser holds, by room code, in localStorage.
import test from 'node:test';
import assert from 'node:assert';
import * as Seats from '../../src/client/seats.ts';
import type { Seat, Store } from '../../src/client/seats.ts';
import type { RoomSummary } from '../../src/game/types.ts';

// localStorage as the page gets it: a Map, which can also be made to throw
// (full, or blocked in a sandboxed frame).
function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  let broken = false;
  let full = false;
  const store: Store & { m: Map<string, string>; break(): void; fill(): void } = {
    m,
    break() { broken = true; },
    fill() { full = true; },
    getItem: (k) => { if (broken) throw new Error('denied'); return m.get(k) ?? null; },
    setItem: (k, v) => { if (broken || full) throw new Error('quota'); m.set(k, v); },
    removeItem: (k) => { if (broken) throw new Error('denied'); m.delete(k); },
  };
  return store;
}
const server = (token: string, at = 1): Seat => ({ token, playerId: `id-${token}`, name: 'Mia', joinedAt: at, lastSeen: at });
const summary: RoomSummary = { state: 'playing', round: 3, players: [{ name: 'Mia', isBot: false }, { name: 'Ada (bot)', isBot: true }], yourMove: true, host: false, won: null };

test('seats: add, read back, replace, remove, several rooms at once', () => {
  const s = memory();
  assert.deepStrictEqual(Seats.read(s), {});
  Seats.put(s, 'ABCD', server('t1', 1));
  Seats.put(s, 'EFGH', { mode: 'guest', playerId: 'p-x', token: 'g', name: 'Mia', joinedAt: 2, lastSeen: 2 });
  Seats.put(s, 'JKLM', { mode: 'host', playerId: 'p-h', name: 'Mia', joinedAt: 3, lastSeen: 3 });
  assert.deepStrictEqual(Object.keys(Seats.read(s)).sort(), ['ABCD', 'EFGH', 'JKLM']);
  assert.deepStrictEqual(Seats.get(s, 'ABCD'), server('t1', 1));
  assert.deepStrictEqual(Seats.list(Seats.read(s)).map(([c]) => c), ['JKLM', 'EFGH', 'ABCD'], 'most recently opened first');
  Seats.put(s, 'ABCD', server('t2', 1));
  assert.strictEqual(Seats.get(s, 'ABCD')?.playerId, 'id-t2');
  Seats.put(s, 'nope', server('t3'));
  assert.strictEqual(Seats.get(s, 'nope'), null, 'not a room code');
  // forgetting a room this browser ran also forgets the room
  s.setItem(Seats.hostRoomKey('JKLM'), '{"code":"JKLM"}');
  assert.deepStrictEqual(Seats.remove(s, 'JKLM', 'QQQQ'), ['JKLM']);
  assert.strictEqual(s.getItem(Seats.hostRoomKey('JKLM')), null);
  assert.deepStrictEqual(Object.keys(Seats.read(s)).sort(), ['ABCD', 'EFGH'], 'the others stay');
  Seats.remove(s, 'ABCD', 'EFGH');
  assert.strictEqual(s.getItem(Seats.KEY), null, 'nothing left: no key');
});

test('seats: update writes only when something changes, and never brings a seat back', () => {
  const s = memory();
  Seats.put(s, 'ABCD', server('t1'));
  assert.strictEqual(Seats.update(s, 'ABCD', { last: summary }), true);
  assert.deepStrictEqual(Seats.get(s, 'ABCD')?.last, summary);
  const before = s.getItem(Seats.KEY);
  assert.strictEqual(Seats.update(s, 'ABCD', { last: { ...summary, players: summary.players.map((p) => ({ ...p })) } }), false, 'same summary');
  assert.strictEqual(s.getItem(Seats.KEY), before);
  assert.strictEqual(Seats.update(s, 'ABCD', { lastSeen: 50 }), true);
  assert.strictEqual(Seats.update(s, 'WXYZ', { lastSeen: 50 }), false);
  assert.strictEqual(Seats.get(s, 'WXYZ'), null);
});

test('seats: prune forgets what the server says is gone, unless the seat was taken again since', () => {
  const s = memory();
  Seats.put(s, 'ABCD', server('old'));
  Seats.put(s, 'EFGH', server('t2'));
  Seats.put(s, 'JKLM', server('t3'));
  Seats.put(s, 'ABCD', server('new')); // joined again in another tab
  assert.deepStrictEqual(Seats.prune(s, [{ code: 'ABCD', token: 'old' }, { code: 'EFGH', token: 't2' }]), ['EFGH']);
  assert.deepStrictEqual(Object.keys(Seats.read(s)).sort(), ['ABCD', 'JKLM']);
});

test('seats: corrupt or foreign saves read as no seats, or skip the bad entries', () => {
  for (const bad of ['{', 'null', '"x"', '[1,2]', '42']) assert.deepStrictEqual(Seats.read(memory({ [Seats.KEY]: bad })), {}, bad);
  const s = memory({
    [Seats.KEY]: JSON.stringify({
      ABCD: server('ok'),
      EFGH: { token: 'x' }, // no player id
      JKLM: { playerId: 'p', mode: 'spectator' },
      MNPQ: { playerId: 'p' }, // a server seat needs its token
      abcd: server('lower'),
      ['__proto__']: server('proto'),
      RSTU: { ...server('t'), last: { state: 'nonsense' }, joinedAt: 'yesterday' },
    }),
  });
  const seats = Seats.read(s);
  assert.deepStrictEqual(Object.keys(seats).sort(), ['ABCD', 'RSTU']);
  assert.strictEqual(seats.RSTU.last, undefined, 'a bad summary is dropped, the seat kept');
  assert.strictEqual(seats.RSTU.joinedAt, 0);
  // writing starts again from what read back
  Seats.put(s, 'VWXY', server('v'));
  assert.deepStrictEqual(Object.keys(JSON.parse(s.getItem(Seats.KEY) || '{}')).sort(), ['ABCD', 'RSTU', 'VWXY']);
});

test('seats: a storage that throws loses changes but never throws', () => {
  const s = memory();
  Seats.put(s, 'ABCD', server('t'));
  s.break();
  assert.deepStrictEqual(Seats.read(s), {});
  assert.doesNotThrow(() => Seats.put(s, 'EFGH', server('u')));
  assert.doesNotThrow(() => Seats.remove(s, 'ABCD'));
  assert.doesNotThrow(() => Seats.update(s, 'ABCD', { lastSeen: 9 }));
  assert.doesNotThrow(() => Seats.migrate(s, 9));
});

test('seats: the old single seat moves into the map, then the old keys go', () => {
  // a server seat (no name was kept then)
  let s = memory({ [Seats.OLD_KEY]: JSON.stringify({ code: 'ABCD', token: 'tok', playerId: 'pid' }) });
  Seats.migrate(s, 100);
  assert.deepStrictEqual(Seats.read(s), { ABCD: { token: 'tok', playerId: 'pid', name: '', joinedAt: 100, lastSeen: 100 } });
  assert.strictEqual(s.getItem(Seats.OLD_KEY), null);
  Seats.migrate(s, 200);
  assert.strictEqual(Seats.get(s, 'ABCD')?.joinedAt, 100, 'running it again changes nothing');

  // a peer-to-peer guest
  s = memory({ [Seats.OLD_KEY]: JSON.stringify({ mode: 'guest', code: 'EFGH', playerId: 'p-browser', name: 'Theo' }) });
  Seats.migrate(s, 100);
  assert.deepStrictEqual(Seats.get(s, 'EFGH'), { mode: 'guest', playerId: 'p-browser', name: 'Theo', joinedAt: 100, lastSeen: 100 });

  // a peer-to-peer host: the room moves to its own key
  const room = { code: 'JKLM', hostId: 'p-browser', chart: 'A', seats: [{ id: 'p-browser', name: 'Mia', isBot: false }], game: null };
  s = memory({ [Seats.OLD_KEY]: JSON.stringify({ mode: 'host', code: 'JKLM', playerId: 'p-browser' }), [Seats.OLD_HOST_KEY]: JSON.stringify(room) });
  Seats.migrate(s, 100);
  assert.deepStrictEqual(Seats.get(s, 'JKLM'), { mode: 'host', playerId: 'p-browser', name: 'Mia', joinedAt: 100, lastSeen: 100 });
  assert.deepStrictEqual(JSON.parse(s.getItem(Seats.hostRoomKey('JKLM')) || 'null'), room);
  assert.strictEqual(s.getItem(Seats.OLD_HOST_KEY), null);

  // a host seat without its room cannot be resumed: dropped
  s = memory({ [Seats.OLD_KEY]: JSON.stringify({ mode: 'host', code: 'JKLM', playerId: 'p-browser' }) });
  Seats.migrate(s, 100);
  assert.deepStrictEqual(Seats.read(s), {});

  // a seat already in the map wins; a host room left behind by an older page comes back
  s = memory({
    [Seats.KEY]: JSON.stringify({ ABCD: server('newer', 5) }),
    [Seats.OLD_KEY]: JSON.stringify({ code: 'ABCD', token: 'older', playerId: 'pid' }),
    [Seats.OLD_HOST_KEY]: JSON.stringify(room),
  });
  Seats.migrate(s, 100);
  assert.deepStrictEqual(Object.keys(Seats.read(s)).sort(), ['ABCD', 'JKLM']);
  assert.strictEqual(Seats.get(s, 'ABCD')?.playerId, 'id-newer');

  // corrupt old keys are just removed
  s = memory({ [Seats.OLD_KEY]: '{oops', [Seats.OLD_HOST_KEY]: '[]' });
  Seats.migrate(s, 100);
  assert.deepStrictEqual([...s.m.keys()], []);
});

test('seats: random ids are url-safe and differ', () => {
  const a = Seats.randomId(), b = Seats.randomId(18);
  assert.match(a, /^[\w-]{16}$/);
  assert.match(b, /^[\w-]{24}$/);
  assert.notStrictEqual(a, Seats.randomId());
  assert.strictEqual(Seats.codeOfHostKey(Seats.hostRoomKey('ABCD')), 'ABCD');
  assert.strictEqual(Seats.codeOfHostKey(Seats.KEY), null);
  assert.strictEqual(Seats.codeOfHostKey(null), null);
});

test('seats: with a full storage the old keys stay, so the seat moves on a later load', () => {
  const room = { code: 'JKLM', hostId: 'p-browser', chart: 'A', seats: [{ id: 'p-browser', name: 'Mia', isBot: false }], game: null };
  const old = JSON.stringify({ code: 'ABCD', token: 'tok', playerId: 'pid' });
  const s = memory({ [Seats.OLD_KEY]: old, [Seats.OLD_HOST_KEY]: JSON.stringify(room) });
  s.fill();
  Seats.migrate(s, 100);
  assert.strictEqual(s.getItem(Seats.OLD_KEY), old, 'the old seat is not thrown away');
  assert.ok(s.getItem(Seats.OLD_HOST_KEY), 'nor the only copy of the hosted room');
  assert.deepStrictEqual(Seats.read(s), {});
  // room again: the next load moves both
  const t = memory(Object.fromEntries(s.m));
  Seats.migrate(t, 200);
  assert.deepStrictEqual(Object.keys(Seats.read(t)).sort(), ['ABCD', 'JKLM']);
  assert.strictEqual(t.getItem(Seats.OLD_KEY), null);
  assert.strictEqual(t.getItem(Seats.OLD_HOST_KEY), null);
});
