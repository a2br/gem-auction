// The HTTP server with players connected to their event streams.
import test from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RoomInfo, SeatsAnswer } from '../../src/game/types.ts';

// The server reads DATA_DIR when it loads, so it is imported after setting it.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-test-'));
const { server } = await import('../../src/server/server.ts');
const { rooms, loadRooms } = await import('../../src/server/rooms.ts');

let base = '';
test.before(() => new Promise<void>((resolve) => server.listen(0, () => {
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  base = `http://localhost:${addr.port}`;
  resolve();
})));
test.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));

// The server's answers: the status, and the fields of its JSON body (read as
// JSON.parse reads them, unchecked: these tests are what checks them).
interface Answer { status: number; code?: string; token?: string; playerId?: string; error?: string }
const post = (url: string, body: unknown): Promise<Answer> => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, ...JSON.parse(await r.text()) }));
const infoOf = (code: string | undefined): Promise<RoomInfo> => fetch(`${base}/api/room/${code}/info`).then(async (r) => JSON.parse(await r.text()));

// Opens a player's event stream and resolves once the first update arrives.
// rest: everything the stream sends after that, until the server ends it.
async function connect(code: string | undefined, token: string | undefined) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/room/${code}/stream?token=${token}`, { signal: ctl.signal });
  assert.ok(res.body);
  const reader = res.body.getReader();
  let buf = '';
  while (!buf.includes('data:')) buf += new TextDecoder().decode((await reader.read()).value);
  const rest = (async () => {
    let more = '';
    try { for (let r = await reader.read(); !r.done; r = await reader.read()) more += new TextDecoder().decode(r.value); } catch {}
    return more;
  })();
  return Object.assign(ctl, { rest });
}

async function roomWithTwoPlayers() {
  const a = await post('/api/create', { name: 'Mia' });
  const b = await post('/api/join', { code: a.code, name: 'Theo' });
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'addBot' });
  const streams = [await connect(a.code, a.token), await connect(a.code, b.token)];
  return { a, b, streams };
}

test('a connected player can leave mid-game: the server keeps running and a bot takes the seat', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'start' });
  const left = await post(`/api/room/${a.code}/lobby`, { token: b.token, op: 'leave' });
  assert.strictEqual(left.status, 200);
  const info = await infoOf(a.code);
  assert.strictEqual(info.players, 3);
  assert.strictEqual((await fetch(`${base}/api/room/${a.code}/check?token=${b.token}`)).status, 403);
  streams.forEach((s) => s.abort());
});

test('the host can remove a connected player from the lobby; their page is told the seat is gone', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  const kicked = await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'kick', playerId: b.playerId });
  assert.strictEqual(kicked.status, 200);
  const info = await infoOf(a.code);
  assert.strictEqual(info.players, 2);
  assert.match(await streams[1].rest, /event: gone\n/, 'the stream ends with a "gone" event');
  streams.forEach((s) => s.abort());
});

test('the host can move players into the order they sit in; nobody else can', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  const c = await post('/api/join', { code: a.code, name: 'Ivy' });
  const order = () => { const room = rooms.get(String(a.code)); assert.ok(room); return room.seats.map((s) => s.id); };
  const bot = order()[2];
  const move = (who: Answer, playerId: string | undefined, before: string | undefined) => post(`/api/room/${a.code}/lobby`, { token: who.token, op: 'moveSeat', playerId, before });
  assert.strictEqual((await move(a, c.playerId, b.playerId)).status, 200);
  assert.deepStrictEqual(order(), [a.playerId, c.playerId, b.playerId, bot]);
  const notHost = await move(b, b.playerId, c.playerId);
  assert.strictEqual(notHost.status, 403);
  assert.match(String(notHost.error), /Only the host/);
  assert.strictEqual((await move(a, 'nobody', b.playerId)).status, 409);
  assert.deepStrictEqual(order(), [a.playerId, c.playerId, b.playerId, bot], 'refused moves change nothing');
  // the moved seats are the same seats, so their tokens still work
  assert.strictEqual((await fetch(`${base}/api/room/${a.code}/check?token=${c.token}`)).status, 200);
  streams.forEach((s) => s.abort());
});

test('a malformed URL gets 400 and the server keeps running', async () => {
  for (const p of ['/%E0', '/%', '/api/room/%E0/info']) {
    const r = await fetch(base + p);
    assert.ok(r.status === 400 || r.status === 404, `${p}: ${r.status}`);
  }
  assert.strictEqual((await fetch(base + '/%E0')).status, 400);
  assert.strictEqual((await fetch(base + '/')).status, 200);
});

test('each view of the page has a path of its own, answered with the page', async () => {
  const page = await (await fetch(base + '/')).text();
  for (const p of ['/', '/ABCD', '/abcd', '/device', '/local', '/index.html', '/?room=ABCD']) {
    const r = await fetch(base + p);
    assert.strictEqual(r.status, 200, p);
    assert.match(r.headers.get('content-type') || '', /^text\/html/, p);
    assert.strictEqual(await r.text(), page, p);
  }
  // the page's files are linked relative to it: a trailing slash goes, deeper paths are not views
  const r = await fetch(base + '/ABCD/?peer=localhost:9000', { redirect: 'manual' });
  assert.strictEqual(r.status, 301);
  assert.strictEqual(r.headers.get('location'), '/ABCD?peer=localhost:9000');
  for (const p of ['/ABCD/x', '/a/b/', '/a%2Fb/']) assert.strictEqual((await fetch(base + p, { redirect: 'manual' })).status, 404, p);
});

test('chart names inherited from Object.prototype are refused, so a bot turn cannot crash the server', async () => {
  const a = await post('/api/create', { name: 'Mia' });
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'addBot' });
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'addBot' });
  for (const chart of ['toString', '__proto__', 'constructor', 'hasOwnProperty']) {
    const r = await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'chart', chart });
    assert.strictEqual(r.status, 400, chart);
    assert.strictEqual(r.error, 'Unknown chart.');
  }
  assert.strictEqual((await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'chart', chart: 'C' })).status, 200);
  assert.strictEqual((await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'start' })).status, 200);
  assert.ok(a.code);
  assert.strictEqual(rooms.get(a.code)?.game?.chart, 'C');
});

test('saved rooms with an unknown chart are skipped on load instead of crashing every restart', () => {
  const dir = process.env.DATA_DIR;
  assert.ok(dir);
  const good = { code: 'GOOD', hostId: 'h', chart: 'B', seats: [{ id: 'h', name: 'H', isBot: false, token: 't' }], game: null, touched: Date.now() };
  const bad = { ...good, code: 'BADC', chart: 'toString' };
  const badGame = { ...good, code: 'BADG', game: { chart: '__proto__' } };
  fs.writeFileSync(path.join(dir, 'rooms.json'), JSON.stringify({ rooms: [good, bad, badGame] }));
  loadRooms();
  assert.ok(rooms.has('GOOD'));
  assert.ok(!rooms.has('BADC'));
  assert.ok(!rooms.has('BADG'));
});

// "Your games": what the home page asks about the seats a browser holds.
const seatsOf = async (seats: unknown): Promise<{ status: number; body: SeatsAnswer; text: string }> => {
  const r = await fetch(`${base}/api/seats`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seats }) });
  const text = await r.text();
  return { status: r.status, body: JSON.parse(text), text };
};
const summaryIn = (answer: SeatsAnswer, code: string | undefined) => {
  const a = answer.seats[String(code)];
  assert.ok(a && 'summary' in a, JSON.stringify(a));
  return a.summary;
};

test('your games: each room in a few words, from each player\'s own seat', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  const lobby = await seatsOf([{ code: a.code, token: a.token }]);
  assert.strictEqual(lobby.status, 200);
  assert.ok(lobby.body.build, 'the build, for the "game updated" bar');
  assert.deepStrictEqual(summaryIn(lobby.body, a.code), {
    state: 'lobby', round: 0, yourMove: false, host: true, won: null,
    players: [{ name: 'Mia', isBot: false }, { name: 'Theo', isBot: false }, { name: 'Ada (bot)', isBot: true }],
  });
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'start' });
  await post(`/api/room/${a.code}/action`, { token: a.token, action: { type: 'bid', amount: 2 } });
  const ask = [{ code: a.code, token: a.token }];
  const mia = summaryIn((await seatsOf(ask)).body, a.code);
  const theo = summaryIn((await seatsOf([{ code: a.code, token: b.token }])).body, a.code);
  assert.deepStrictEqual([mia.state, mia.round, mia.yourMove, mia.host], ['playing', 1, false, true], 'Mia has bid');
  assert.deepStrictEqual([theo.state, theo.round, theo.yourMove, theo.host], ['playing', 1, true, false], 'Theo has not');
  streams.forEach((s) => s.abort());
});

test('your games: nothing private, nothing about other rooms, and gone seats say why', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'start' });
  await post(`/api/room/${a.code}/action`, { token: b.token, action: { type: 'bid', amount: 7 } });
  const room = rooms.get(String(a.code));
  assert.ok(room && room.game);
  const touched = room.touched;
  const other = await post('/api/create', { name: 'Zed' });
  const { status, body, text } = await seatsOf([
    { code: a.code, token: a.token },
    { code: other.code, token: a.token }, // a real room, but not Mia's seat
    { code: 'QQQQ', token: a.token }, // no such room
    { code: 'bad', token: a.token }, // not a code: ignored
  ]);
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(Object.keys(body.seats).sort(), [a.code, other.code, 'QQQQ'].sort());
  assert.deepStrictEqual(body.seats[String(other.code)], { gone: 'seat' });
  assert.deepStrictEqual(body.seats.QQQQ, { gone: 'room' });
  // only these fields: no hands, no sealed bids, no tokens, no deck
  const mine = summaryIn(body, a.code);
  assert.deepStrictEqual(Object.keys(mine).sort(), ['host', 'players', 'round', 'state', 'won', 'yourMove']);
  for (const p of mine.players) assert.deepStrictEqual(Object.keys(p).sort(), ['isBot', 'name']);
  for (const secret of ['hand', 'bid', 'token', 'deck', 'seed', 'record', String(b.token), String(a.token)]) assert.ok(!text.includes(secret), `${secret} in ${text}`);
  assert.ok(!text.includes(':7') && !text.includes(' 7'), 'Theo\'s sealed bid of 7 is not in it');
  assert.strictEqual(room.touched, touched, 'looking does not keep the room alive');
  streams.forEach((s) => s.abort());
});

test('your games: a removed player\'s seat and a left seat are gone; bad requests are refused', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'kick', playerId: b.playerId });
  assert.deepStrictEqual((await seatsOf([{ code: a.code, token: b.token }])).body.seats[String(a.code)], { gone: 'seat' });
  await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'leave' }); // the last person: the room closes
  assert.deepStrictEqual((await seatsOf([{ code: a.code, token: a.token }])).body.seats[String(a.code)], { gone: 'room' });
  assert.strictEqual((await seatsOf('nope')).status, 400);
  assert.strictEqual((await seatsOf(Array.from({ length: 51 }, () => ({ code: 'ABCD', token: 'x' })))).status, 400);
  streams.forEach((s) => s.abort());
});
