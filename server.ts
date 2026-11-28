// Zero-dependency server: static files, JSON POST API, Server-Sent Events for live updates.

import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as engine from './src/engine.ts';
import { reseat, RoomError, summary } from './src/room.ts';
import * as bots from './src/bots/index.ts';
import * as C from './src/config.ts';
import { errorMessage, field, isRecord } from './src/util.ts';
import { clientModules } from './scripts/bundle.ts';
import type { Room, RoomInfo, RoomView, SeatsAnswer } from './src/types.ts';

// Every person's seat has a token (Seat.token), their secret for API calls;
// bots and people who left have none.
interface Client { res: http.ServerResponse; playerId: string }
interface ServerRoom extends Room {
  clients: Set<Client>;
  touched: number;
  botTimer: NodeJS.Timeout | null;
}
/** What rooms.json holds for each room. */
type SavedRoom = Pick<ServerRoom, 'code' | 'hostId' | 'chart' | 'seats' | 'game' | 'touched'>;

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(import.meta.dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(import.meta.dirname, 'data');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');
// The browser code, types stripped, served as ES modules at their paths
// (/src/client/app.ts imports /src/engine.ts and so on).
const MODULES = new Map(clientModules().map((m) => [`/${m.path}`, m.code]));
// Identifies this version of the code; clients are told when it changes.
const BUILD = crypto.createHash('sha1').update([
  ...fs.readdirSync(PUBLIC).filter((f) => /\.(js|css|html)$/.test(f)).map((f) => fs.readFileSync(path.join(PUBLIC, f))),
  ...MODULES.values(),
].join('')).digest('hex').slice(0, 10);
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
/** The most rooms one "Your games" request may ask about. */
const MAX_SEATS = 50;
const BOT_NAMES = ['Ada', 'Bix', 'Cleo', 'Dorn', 'Esme', 'Fitz', 'Gus', 'Hana'];

const rooms = new Map<string, ServerRoom>();

// ---------- persistence ----------
// Rooms are saved to disk (a fly volume in production) shortly after every
// change and on shutdown, and loaded at startup, so a restart or a deploy
// does not end the games in progress: players reconnect with the same tokens.

let saveTimer: NodeJS.Timeout | undefined;
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const data = [...rooms.values()].map(({ code, hostId, chart, seats, game, touched }): SavedRoom => ({ code, hostId, chart, seats, game, touched }));
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${ROOMS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ rooms: data }));
    fs.renameSync(tmp, ROOMS_FILE);
  } catch (e) { console.error('could not save rooms:', errorMessage(e)); }
}
const scheduleSave = () => { if (!saveTimer) saveTimer = setTimeout(saveNow, 250); };

function loadRooms() {
  let data: { rooms?: SavedRoom[] };
  try { data = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8')); } catch (e) {
    if (!(e instanceof Error && 'code' in e && e.code === 'ENOENT')) console.error('could not load rooms:', errorMessage(e));
    return;
  }
  for (const r of data.rooms || []) {
    // A room saved with an unknown chart (or edition of the cards) would crash
    // the server on its next bot turn, and again on every restart: skip it.
    if (!C.isChartId(r.chart) || (r.game && !C.isChartId(r.game.chart))) { console.error(`skipped saved room ${r.code}: unknown chart`); continue; }
    if (r.game && r.game.edition !== undefined && !C.isEdition(r.game.edition)) { console.error(`skipped saved room ${r.code}: unknown edition`); continue; }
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
const cleanName = (s: unknown) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20);

class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}

// ---------- rooms ----------

function createRoom(hostName: string) {
  const code = newCode();
  const host = { id: id(), token: id(18), name: hostName, isBot: false };
  const room: ServerRoom = { code, hostId: host.id, chart: 'A', seats: [host], game: null, clients: new Set(), touched: Date.now(), botTimer: null };
  rooms.set(code, room);
  scheduleSave();
  return { room, seat: host };
}

function getRoom(code: unknown) {
  const room = rooms.get(String(code || '').toUpperCase());
  if (!room) throw new HttpError(404, 'Room not found.');
  room.touched = Date.now();
  return room;
}

function seatByToken(room: ServerRoom, token: unknown) {
  const seat = room.seats.find((s) => !s.isBot && s.token === token);
  if (!seat) throw new HttpError(403, 'You are not in this room.');
  return seat;
}

function roomView(room: ServerRoom, playerId: string): RoomView {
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
// closed stream (that throws and would take the whole server down). A last
// "gone" event tells the page the seat is gone, so it stops instead of
// reconnecting (which would be refused).
function dropClients(room: ServerRoom, playerId: unknown) {
  for (const c of [...room.clients]) {
    if (c.playerId !== playerId) continue;
    room.clients.delete(c);
    if (!c.res.writableEnded && !c.res.destroyed) c.res.end('event: gone\ndata: {}\n\n');
  }
}

function broadcast(room: ServerRoom) {
  scheduleSave();
  for (const c of room.clients) {
    if (c.res.writableEnded || c.res.destroyed) { room.clients.delete(c); continue; }
    c.res.write(`data: ${JSON.stringify(roomView(room, c.playerId))}\n\n`);
  }
  scheduleBots(room);
}

function scheduleBots(room: ServerRoom) {
  const game = room.game;
  if (room.botTimer || !game || game.phase === 'over') return;
  const waiting = engine.waitingOn(game);
  const botId = waiting.find((pid) => game.players.some((p) => p.id === pid && p.isBot));
  if (!botId) return;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    const game = room.game;
    if (!game || game.phase === 'over') return;
    const seat = room.seats.find((s) => s.id === botId);
    // Inside a timer nothing catches a throw, which would end the process.
    try {
      const act = bots.decideFor(game, botId, seat && seat.bot);
      if (act) engine.applyAction(game, botId, act);
    } catch (e) { console.error('bot error', errorMessage(e)); return; }
    broadcast(room);
  }, 500 + Math.random() * 900);
}

// ---------- HTTP ----------

/** The request's JSON body: an object whose fields are not checked yet. */
function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (d: Buffer) => { body += d; if (body.length > 1e5) { reject(new HttpError(413, 'Too large')); req.destroy(); } });
    req.on('end', () => {
      try {
        const data: unknown = body ? JSON.parse(body) : {};
        if (isRecord(data)) resolve(data); else reject(new HttpError(400, 'Bad JSON'));
      } catch { reject(new HttpError(400, 'Bad JSON')); }
    });
    req.on('error', reject);
  });
}

function send(res: http.ServerResponse, status: number, obj: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveStatic(url: URL, res: http.ServerResponse) {
  let p: string;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  // Each view of the page has a path of its own (/ABCD, /device, /local: see
  // src/client/places.ts), all answered with the page. The page links its
  // files relative to itself, so views are one level deep; a trailing slash
  // typed by hand goes away.
  if (!path.extname(p)) {
    const view = /^\/([\w-]+)\/+$/.exec(p);
    if (view) { res.writeHead(301, { Location: `/${view[1]}${url.search}` }); return res.end(); }
    if (!/^\/[^/]*$/.test(p)) { res.writeHead(404); return res.end('Not found'); }
    p = '/index.html';
  }
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL, parts: string[]) {
  if (req.method === 'POST' && parts[0] === 'create') {
    const body = await readJson(req);
    const n = cleanName(body.name);
    if (!n) throw new HttpError(400, 'Enter a name.');
    const { room, seat } = createRoom(n);
    return send(res, 200, { code: room.code, token: seat.token, playerId: seat.id });
  }

  if (req.method === 'POST' && parts[0] === 'join') {
    const body = await readJson(req);
    const room = getRoom(body.code);
    const n = cleanName(body.name);
    if (!n) throw new HttpError(400, 'Enter a name.');
    if (room.game) throw new HttpError(409, 'This game has already started.');
    if (room.seats.length >= 5) throw new HttpError(409, 'The room is full (5 players).');
    if (room.seats.some((s) => s.name.toLowerCase() === n.toLowerCase())) throw new HttpError(409, 'That name is taken in this room.');
    const seat = { id: id(), token: id(18), name: n, isBot: false };
    room.seats.push(seat);
    broadcast(room);
    return send(res, 200, { code: room.code, token: seat.token, playerId: seat.id });
  }

  // The "Your games" list: for each { code, token } a browser holds, that room
  // in a few words as the player sees it, or why the seat is gone. Several
  // rooms in one request, with the tokens in the body rather than the URL.
  // Looking is not playing: it does not keep a room from expiring.
  if (req.method === 'POST' && parts[0] === 'seats') {
    const body = await readJson(req);
    if (!Array.isArray(body.seats) || body.seats.length > MAX_SEATS) throw new HttpError(400, `Ask about up to ${MAX_SEATS} rooms.`);
    const answer: SeatsAnswer = { build: BUILD, seats: {} };
    for (const asked of body.seats) {
      const code = field(asked, 'code');
      const token = field(asked, 'token');
      if (typeof code !== 'string' || !/^[A-Z]{4}$/.test(code)) continue;
      const room = rooms.get(code);
      const seat = room && typeof token === 'string' && room.seats.find((s) => !s.isBot && s.token === token);
      answer.seats[code] = !room ? { gone: 'room' } : !seat ? { gone: 'seat' } : { summary: summary(roomView(room, seat.id)) };
    }
    return send(res, 200, answer);
  }

  if (parts[0] !== 'room' || !parts[1]) throw new HttpError(404, 'Not found');
  const room = getRoom(parts[1]);

  // What an invite link shows before joining (anyone with the code may see it).
  if (req.method === 'GET' && parts[2] === 'info') {
    const host = room.seats.find((s) => s.id === room.hostId);
    const info: RoomInfo = { code: room.code, host: host ? host.name : null, players: room.seats.length, started: !!room.game, full: room.seats.length >= 5 };
    return send(res, 200, info);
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
        if (!C.isChartId(body.chart)) throw new HttpError(400, 'Unknown chart.');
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
        const person = room.seats.find((s) => !s.isBot);
        if (!person) { rooms.delete(room.code); scheduleSave(); return send(res, 200, { ok: true }); }
        if (seat.id === room.hostId) room.hostId = person.id;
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
  // A throw in this async handler is an unhandled rejection, which ends the
  // process: a malformed request target gets 400 instead.
  let url: URL;
  try { url = new URL(req.url ?? '/', 'http://x'); } catch { res.writeHead(400); return res.end('Bad request'); }
  const parts = url.pathname.split('/').filter(Boolean);
  const module = MODULES.get(url.pathname);
  if (module !== undefined) {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(module);
  }
  if (parts[0] !== 'api') return serveStatic(url, res);
  try {
    await api(req, res, url, parts.slice(1));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : 'Server error' });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.clients.size === 0 && now - room.touched > ROOM_TTL_MS) { rooms.delete(code); scheduleSave(); }
  }
}, 10 * 60 * 1000).unref();

if (import.meta.main) {
  loadRooms();
  for (const room of rooms.values()) scheduleBots(room);
  // fly stops machines with SIGINT on deploys; save before exiting
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveNow(); process.exit(0); });
  server.listen(PORT, () => console.log(`Gem Auction ${BUILD} running on http://localhost:${PORT}`));
}

export { server, rooms, loadRooms };
