// The HTTP server with players connected to their event streams.
import test from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RoomInfo } from '../src/types.ts';

// The server reads DATA_DIR when it loads, so it is imported after setting it.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-test-'));
const { server, rooms, loadRooms } = await import('../server.ts');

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
async function connect(code: string | undefined, token: string | undefined) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/room/${code}/stream?token=${token}`, { signal: ctl.signal });
  assert.ok(res.body);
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
  const info = await infoOf(a.code);
  assert.strictEqual(info.players, 3);
  assert.strictEqual((await fetch(`${base}/api/room/${a.code}/check?token=${b.token}`)).status, 403);
  streams.forEach((s) => s.abort());
});

test('the host can remove a connected player from the lobby', async () => {
  const { a, b, streams } = await roomWithTwoPlayers();
  const kicked = await post(`/api/room/${a.code}/lobby`, { token: a.token, op: 'kick', playerId: b.playerId });
  assert.strictEqual(kicked.status, 200);
  const info = await infoOf(a.code);
  assert.strictEqual(info.players, 2);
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
