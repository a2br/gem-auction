// The rooms: held in memory, saved to disk, and sent to each connected player
// as that player sees them (Server-Sent Events). Bots move on timers.

import type * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as engine from '../game/engine.ts';
import * as bots from '../game/bots/index.ts';
import * as C from '../game/config.ts';
import { errorMessage } from '../game/util.ts';
import { BUILD } from './assets.ts';
import type { Room, RoomView } from '../game/types.ts';

// Every person's seat has a token (Seat.token), their secret for API calls;
// bots and people who left have none.
export interface Client { res: http.ServerResponse; playerId: string }
export interface ServerRoom extends Room {
  clients: Set<Client>;
  touched: number;
  botTimer: NodeJS.Timeout | null;
}
/** What rooms.json holds for each room. */
type SavedRoom = Pick<ServerRoom, 'code' | 'hostId' | 'chart' | 'seats' | 'game' | 'touched'>;

const DATA_DIR = process.env.DATA_DIR || path.join(import.meta.dirname, '..', '..', 'data');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

export const rooms = new Map<string, ServerRoom>();

// ---------- persistence ----------
// Rooms are saved to disk (a fly volume in production) shortly after every
// change and on shutdown, and loaded at startup, so a restart or a deploy
// does not end the games in progress: players reconnect with the same tokens.

let saveTimer: NodeJS.Timeout | undefined;
export function saveNow() {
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
export const scheduleSave = () => { if (!saveTimer) saveTimer = setTimeout(saveNow, 250); };

export function loadRooms() {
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

export const id = (n = 9) => crypto.randomBytes(n).toString('base64url');
function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

// ---------- rooms ----------

export function createRoom(hostName: string) {
  const code = newCode();
  const host = { id: id(), token: id(18), name: hostName, isBot: false };
  const room: ServerRoom = { code, hostId: host.id, chart: 'A', seats: [host], game: null, clients: new Set(), touched: Date.now(), botTimer: null };
  rooms.set(code, room);
  scheduleSave();
  return { room, seat: host };
}

export function roomView(room: ServerRoom, playerId: string): RoomView {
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
export function dropClients(room: ServerRoom, playerId: unknown) {
  for (const c of [...room.clients]) {
    if (c.playerId !== playerId) continue;
    room.clients.delete(c);
    if (!c.res.writableEnded && !c.res.destroyed) c.res.end('event: gone\ndata: {}\n\n');
  }
}

export function broadcast(room: ServerRoom) {
  scheduleSave();
  for (const c of room.clients) {
    if (c.res.writableEnded || c.res.destroyed) { room.clients.delete(c); continue; }
    c.res.write(`data: ${JSON.stringify(roomView(room, c.playerId))}\n\n`);
  }
  scheduleBots(room);
}

export function scheduleBots(room: ServerRoom) {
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

// Rooms nobody has opened for a while are forgotten.
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.clients.size === 0 && now - room.touched > ROOM_TTL_MS) { rooms.delete(code); scheduleSave(); }
  }
}, 10 * 60 * 1000).unref();
