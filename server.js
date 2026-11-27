'use strict';
// Zero-dependency server: static files, JSON POST API, Server-Sent Events for live updates.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const engine = require('./src/engine');
const { reseat, RoomError } = require('./src/room');
const bots = require('./src/bots');
const C = require('./src/config');
const { engineBundle } = require('./scripts/bundle');
const ENGINE_BUNDLE = engineBundle();

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');
// Identifies this version of the code; clients are told when it changes.
const BUILD = crypto.createHash('sha1').update([
  ...fs.readdirSync(PUBLIC).filter((f) => /\.(js|css|html)$/.test(f)).map((f) => fs.readFileSync(path.join(PUBLIC, f))),
  ENGINE_BUNDLE,
].join('')).digest('hex').slice(0, 10);
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const BOT_NAMES = ['Ada', 'Bix', 'Cleo', 'Dorn', 'Esme', 'Fitz', 'Gus', 'Hana'];

const rooms = new Map();

// ---------- persistence ----------
// Rooms are saved to disk (a fly volume in production) shortly after every
// change and on shutdown, and loaded at startup, so a restart or a deploy
// does not end the games in progress: players reconnect with the same tokens.

let saveTimer = null;
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const data = [...rooms.values()].map(({ code, hostId, chart, seats, game, touched }) => ({ code, hostId, chart, seats, game, touched }));
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${ROOMS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ rooms: data }));
    fs.renameSync(tmp, ROOMS_FILE);
  } catch (e) { console.error('could not save rooms:', e.message); }
}
const scheduleSave = () => { if (!saveTimer) saveTimer = setTimeout(saveNow, 250); };

function loadRooms() {
  let data;
  try { data = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') console.error('could not load rooms:', e.message);
    return;
  }
  const knownChart = (c) => typeof c === 'string' && Object.hasOwn(C.VALUE_CHARTS, c);
  for (const r of data.rooms || []) {
    if (!knownChart(r.chart) || (r.game && !knownChart(r.game.chart))) { console.error(`skipped saved room ${r.code}: unknown chart`); continue; }
    rooms.set(r.code, { ...r, clients: new Set(), botTimer: null });
  }
  console.log(`restored ${rooms.size} room(s)`);
}

const id = (n = 9) => crypto.randomBytes(n).toString('base64url');
function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  while (rooms.has(code));
  return code;
}
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---------- rooms ----------

function createRoom(hostName) {
  const code = newCode();
  const host = { id: id(), token: id(18), name: hostName, isBot: false };
  const room = { code, hostId: host.id, chart: 'A', seats: [host], game: null, clients: new Set(), touched: Date.now(), botTimer: null };
  rooms.set(code, room);
  scheduleSave();
  return { room, seat: host };
}

function getRoom(code) {
  const room = rooms.get(String(code || '').toUpperCase());
  if (!room) throw new HttpError(404, 'Room not found.');
  room.touched = Date.now();
  return room;
}

function seatByToken(room, token) {
  const seat = room.seats.find((s) => !s.isBot && s.token === token);
  if (!seat) throw new HttpError(403, 'You are not in this room.');
  return seat;
}

function roomView(room, playerId) {
  const online = new Set([...room.clients].map((c) => c.playerId));
  return {
    code: room.code,
    hostId: room.hostId,
    chart: room.chart,
    charts: C.VALUE_CHARTS,
    seats: room.seats.map((s) => ({ id: s.id, name: s.name, isBot: s.isBot, bot: s.isBot ? bots.known(s.bot) : null, online: s.isBot || online.has(s.id) })),
    me: playerId,
    build: BUILD,
    game: room.game ? engine.viewFor(room.game, playerId) : null,
  };
}

// Ends a player's event stream(s) and forgets them, so nothing writes to a
// closed stream (that throws and would take the whole server down).
function dropClients(room, playerId) {
  for (const c of [...room.clients]) {
    if (c.playerId !== playerId) continue;
    room.clients.delete(c);
    c.res.end();
  }
}

function broadcast(room) {
  scheduleSave();
  for (const c of room.clients) {
    if (c.res.writableEnded || c.res.destroyed) { room.clients.delete(c); continue; }
    c.res.write(`data: ${JSON.stringify(roomView(room, c.playerId))}\n\n`);
  }
  scheduleBots(room);
}

function scheduleBots(room) {
  if (room.botTimer || !room.game || room.game.phase === 'over') return;
  const waiting = engine.waitingOn(room.game);
  const botId = waiting.find((pid) => room.game.players.find((p) => p.id === pid).isBot);
  if (!botId) return;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (!room.game || room.game.phase === 'over') return;
    const seat = room.seats.find((s) => s.id === botId);
    try {
      const act = bots.decideFor(room.game, botId, seat && seat.bot);
      if (act) engine.applyAction(room.game, botId, act);
    } catch (e) { console.error('bot error', e.message); return; }
    broadcast(room);
  }, 500 + Math.random() * 900);
}

// ---------- HTTP ----------

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1e5) { reject(new HttpError(413, 'Too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new HttpError(400, 'Bad JSON')); } });
    req.on('error', reject);
  });
}

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveStatic(req, res) {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (p === '/' || !path.extname(p)) p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

async function api(req, res, parts) {
  const url = new URL(req.url, 'http://x');

  if (req.method === 'POST' && parts[0] === 'create') {
    const { name } = await readJson(req);
    const n = cleanName(name);
    if (!n) throw new HttpError(400, 'Enter a name.');
    const { room, seat } = createRoom(n);
    return send(res, 200, { code: room.code, token: seat.token, playerId: seat.id });
  }

  if (req.method === 'POST' && parts[0] === 'join') {
    const { code, name } = await readJson(req);
    const room = getRoom(code);
    const n = cleanName(name);
    if (!n) throw new HttpError(400, 'Enter a name.');
    if (room.game) throw new HttpError(409, 'This game has already started.');
    if (room.seats.length >= 5) throw new HttpError(409, 'The room is full (5 players).');
    if (room.seats.some((s) => s.name.toLowerCase() === n.toLowerCase())) throw new HttpError(409, 'That name is taken in this room.');
    const seat = { id: id(), token: id(18), name: n, isBot: false };
    room.seats.push(seat);
    broadcast(room);
    return send(res, 200, { code: room.code, token: seat.token, playerId: seat.id });
  }

  if (parts[0] !== 'room' || !parts[1]) throw new HttpError(404, 'Not found');
  const room = getRoom(parts[1]);

  // What an invite link shows before joining (anyone with the code may see it).
  if (req.method === 'GET' && parts[2] === 'info') {
    const host = room.seats.find((s) => s.id === room.hostId);
    return send(res, 200, { code: room.code, host: host ? host.name : null, players: room.seats.length, started: !!room.game, full: room.seats.length >= 5 });
  }

  if (req.method === 'GET' && parts[2] === 'check') {
    seatByToken(room, url.searchParams.get('token'));
    return send(res, 200, { ok: true });
  }

  if (req.method === 'GET' && parts[2] === 'stream') {
    const seat = seatByToken(room, url.searchParams.get('token'));
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 1500\n\n');
    const client = { res, playerId: seat.id };
    room.clients.add(client);
    const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 25000);
    res.on('error', () => room.clients.delete(client));
    req.on('close', () => { clearInterval(ping); room.clients.delete(client); broadcast(room); });
    broadcast(room);
    return;
  }

  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  const body = await readJson(req);
  const seat = seatByToken(room, body.token);
  const isHost = seat.id === room.hostId;

  if (parts[2] === 'lobby') {
    if (room.game && body.op !== 'leave') throw new HttpError(409, 'The game has started.');
    switch (body.op) {
      case 'addBot': {
        if (!isHost) throw new HttpError(403, 'Only the host can add bots.');
        if (room.seats.length >= 5) throw new HttpError(409, 'The room is full.');
        const used = new Set(room.seats.map((s) => s.name));
        const name = BOT_NAMES.find((b) => !used.has(`${b} (bot)`)) || 'Bot';
        room.seats.push({ id: id(), name: `${name} (bot)`, isBot: true, bot: bots.known(body.bot) });
        break;
      }
      case 'kick': {
        if (!isHost) throw new HttpError(403, 'Only the host can remove players.');
        if (body.playerId === room.hostId) throw new HttpError(400, 'The host cannot be removed.');
        room.seats = room.seats.filter((s) => s.id !== body.playerId);
        dropClients(room, body.playerId);
        break;
      }
      case 'chart': {
        if (!isHost) throw new HttpError(403, 'Only the host can pick the chart.');
        if (typeof body.chart !== 'string' || !Object.hasOwn(C.VALUE_CHARTS, body.chart)) throw new HttpError(400, 'Unknown chart.');
        room.chart = body.chart;
        break;
      }
      case 'shuffleSeats': {
        if (!isHost) throw new HttpError(403, 'Only the host can shuffle seats.');
        for (let i = room.seats.length - 1; i > 0; i--) {
          const j = crypto.randomInt(i + 1);
          [room.seats[i], room.seats[j]] = [room.seats[j], room.seats[i]];
        }
        break;
      }
      case 'moveSeat': {
        if (!isHost) throw new HttpError(403, 'Only the host can change the seating.');
        try { room.seats = reseat(room.seats, body.playerId, body.before); } catch (e) {
          if (e instanceof RoomError) throw new HttpError(409, e.message);
          throw e;
        }
        break;
      }
      case 'start': {
        if (!isHost) throw new HttpError(403, 'Only the host can start.');
        if (room.seats.length < 3) throw new HttpError(409, 'You need at least 3 players (add bots?).');
        room.game = engine.createGame(room.seats.map(({ id, name, isBot }) => ({ id, name, isBot })), { chart: room.chart });
        break;
      }
      case 'leave': {
        if (room.game && room.game.phase !== 'over') {
          // Mid-game a bot takes the seat, so the others can finish.
          const name = seat.name.endsWith(' (bot)') ? seat.name : `${seat.name} (bot)`;
          Object.assign(seat, { name, isBot: true, bot: bots.DEFAULT });
          delete seat.token;
          const p = room.game.players.find((x) => x.id === seat.id);
          if (p) Object.assign(p, { name, isBot: true });
          dropClients(room, seat.id);
        } else {
          room.seats = room.seats.filter((s) => s.id !== seat.id);
        }
        if (!room.seats.some((s) => !s.isBot)) { rooms.delete(room.code); scheduleSave(); return send(res, 200, { ok: true }); }
        if (seat.id === room.hostId) room.hostId = room.seats.find((s) => !s.isBot).id;
        break;
      }
      default: throw new HttpError(400, 'Unknown lobby operation.');
    }
    broadcast(room);
    return send(res, 200, { ok: true });
  }

  if (parts[2] === 'action') {
    if (!room.game) throw new HttpError(409, 'The game has not started.');
    try {
      engine.applyAction(room.game, seat.id, body.action);
    } catch (e) {
      if (e instanceof engine.RuleError) throw new HttpError(422, e.message);
      throw e;
    }
    broadcast(room);
    return send(res, 200, { ok: true });
  }

  if (parts[2] === 'rematch') {
    if (!isHost) throw new HttpError(403, 'Only the host can start a new game.');
    if (!room.game || room.game.phase !== 'over') throw new HttpError(409, 'The game is not over.');
    room.game = null;
    broadcast(room);
    return send(res, 200, { ok: true });
  }

  throw new HttpError(404, 'Not found');
}

const server = http.createServer(async (req, res) => {
  let parts;
  try { parts = new URL(req.url, 'http://x').pathname.split('/').filter(Boolean); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (parts[0] === 'engine.bundle.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(ENGINE_BUNDLE);
  }
  if (parts[0] !== 'api') return serveStatic(req, res);
  try {
    await api(req, res, parts.slice(1));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Server error' });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.clients.size === 0 && now - room.touched > ROOM_TTL_MS) { rooms.delete(code); scheduleSave(); }
  }
}, 10 * 60 * 1000).unref();

if (require.main === module) {
  loadRooms();
  for (const room of rooms.values()) scheduleBots(room);
  // fly stops machines with SIGINT on deploys; save before exiting
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveNow(); process.exit(0); });
  server.listen(PORT, () => console.log(`Gem Auction ${BUILD} running on http://localhost:${PORT}`));
}

module.exports = { server, rooms, loadRooms };
