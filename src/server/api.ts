// The JSON API (/api/...): creating and joining rooms, the lobby, moves, and
// each player's event stream. Every request with a token is checked against
// the seat it names; the rules engine checks every move.

import type * as http from 'node:http';
import * as crypto from 'node:crypto';
import * as engine from '../game/engine.ts';
import { reseat, RoomError, summary } from '../game/room.ts';
import * as bots from '../game/bots/index.ts';
import * as C from '../game/config.ts';
import { field, isRecord } from '../game/util.ts';
import { BUILD } from './assets.ts';
import { broadcast, createRoom, dropClients, id, rooms, roomView, scheduleSave } from './rooms.ts';
import type { ServerRoom } from './rooms.ts';
import type { RoomInfo, SeatsAnswer } from '../game/types.ts';

/** The most rooms one "Your games" request may ask about. */
const MAX_SEATS = 50;
const BOT_NAMES = ['Ada', 'Bix', 'Cleo', 'Dorn', 'Esme', 'Fitz', 'Gus', 'Hana'];
const cleanName = (s: unknown) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20);

export class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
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

export function send(res: http.ServerResponse, status: number, obj: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

export async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL, parts: string[]) {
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
