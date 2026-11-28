'use strict';
// The HTTP server with players connected to their event streams.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-test-'));
const { server, rooms } = require('../server');

let base;
test.before(() => new Promise((resolve) => server.listen(0, () => { base = `http://localhost:${server.address().port}`; resolve(); })));
test.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));

const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, ...(await r.json()) }));

// Opens a player's event stream and resolves once the first update arrives.
async function connect(code, token) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/room/${code}/stream?token=${token}`, { signal: ctl.signal });
  const reader = res.body.getReader();
  let buf = '';
  while (!buf.includes('data:')) buf += new TextDecoder().decode((await reader.read()).value);
  reader.read().catch(() => {});
  return ctl;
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
  const info = await fetch(`${base}/api/room/${a.code}/info`).then((r) => r.json());
  assert.strictEqual(info.players, 3);
  assert.strictEqual((await fetch(`${base}/api/room/${a.code}/check?token=${b.token}`)).status, 403);
  streams.forEach((s) => s.abort());
});

test('the host can remove a connected player from the lobby', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  const kicked = await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'kick', playerId: b.playerId });
  assert.strictEqual(kicked.status, 200);
  const info = await fetch(`${base}/api/room/${a.code}/info`).then((r) => r.json());
  assert.strictEqual(info.players, 2);
  streams.forEach((s) => s.abort());
});

test('the host can move players into the order they sit in; nobody else can', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  const c = await post('/api/join', { code: a.code, name: 'Ivy' });
  const order = () => rooms.get(a.code).seats.map((s) => s.id);
  const bot = order()[2];
  const move = (who, playerId, before) => post(`/api/room/${a.code}/lobby`, { token: who.token, op: 'moveSeat', playerId, before });
  assert.strictEqual((await move(a, c.playerId, b.playerId)).status, 200);
  assert.deepStrictEqual(order(), [a.playerId, c.playerId, b.playerId, bot]);
  const notHost = await move(b, b.playerId, c.playerId);
  assert.strictEqual(notHost.status, 403);
  assert.match(notHost.error, /Only the host/);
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
  assert.strictEqual(rooms.get(a.code).game.chart, 'C');
});

test('saved rooms with an unknown chart are skipped on load instead of crashing every restart', () => {
  const { loadRooms } = require('../server');
  const good = { code: 'GOOD', hostId: 'h', chart: 'B', seats: [{ id: 'h', name: 'H', isBot: false, token: 't' }], game: null, touched: Date.now() };
  const bad = { ...good, code: 'BADC', chart: 'toString' };
  const badGame = { ...good, code: 'BADG', game: { chart: '__proto__' } };
  fs.writeFileSync(path.join(process.env.DATA_DIR, 'rooms.json'), JSON.stringify({ rooms: [good, bad, badGame] }));
  loadRooms();
  assert.ok(rooms.has('GOOD'));
  assert.ok(!rooms.has('BADC'));
  assert.ok(!rooms.has('BADG'));
});
