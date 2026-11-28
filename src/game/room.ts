// Room logic for peer-to-peer play: the hosting browser runs this and is the
// single source of truth; guests send it requests and receive their own view.
// (Mirrors what src/server does for server-hosted rooms.)

import * as engine from './engine.ts';
import * as bots from './bots/index.ts';
import * as C from './config.ts';
import { isRecord } from './util.ts';
import type { Room, RoomSummary, RoomView, Seat } from './types.ts';

export class RoomError extends Error {}
const BOT_NAMES = ['Ada', 'Bix', 'Cleo', 'Dorn', 'Esme', 'Fitz', 'Gus', 'Hana'];
const cleanName = (s: unknown) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20);
const rid = () => Math.random().toString(36).slice(2, 10);

export function createRoom(code: string, host: { id: string; name: unknown }): Room {
  const name = cleanName(host.name);
  if (!name) throw new RoomError('Enter a name.');
  return { code, hostId: host.id, chart: 'A', seats: [{ id: host.id, name, isBot: false }], game: null };
}

/**
 * Seat a guest, or find their seat again when they reconnect. Seat ids are
 * public (every player sees them), so a seat taken with a token comes back
 * only with the same token. The host's seat and bots' seats (including the
 * seat of someone who left mid-game) are never handed to a guest.
 */
export function join(room: Room, who: { id: string; name: unknown; token?: unknown }): Seat {
  const token = typeof who.token === 'string' && who.token ? who.token : undefined;
  const existing = room.seats.find((s) => s.id === who.id);
  if (existing) {
    if (existing.isBot) throw new RoomError('You left this game: a bot plays your seat.');
    if (existing.id === room.hostId || (existing.token !== undefined && existing.token !== token)) throw new RoomError('That seat belongs to someone else.');
    return existing;
  }
  const name = cleanName(who.name);
  if (!name) throw new RoomError('Enter a name.');
  if (room.game) throw new RoomError('This game has already started.');
  if (room.seats.length >= 5) throw new RoomError('The room is full (5 players).');
  if (room.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new RoomError('That name is taken in this room.');
  const seat: Seat = token ? { id: who.id, name, isBot: false, token } : { id: who.id, name, isBot: false };
  room.seats.push(seat);
  return seat;
}

/**
 * The seats in a new order: `playerId` moved to sit just before `before`.
 * Seats go clockwise and the rules have no first player (ties go clockwise
 * from the last winner), so only who sits next to whom matters. The move is
 * said that way: after it, `before` sits on `playerId`'s left. Naming a
 * neighbour rather than a position keeps a move right when someone joins or
 * leaves while it is on its way. Used by src/server too.
 */
export function reseat<S extends { id: string }>(seats: S[], playerId: unknown, before: unknown): S[] {
  const seat = seats.find((s) => s.id === playerId);
  if (!seat || !seats.some((s) => s.id === before)) throw new RoomError('That player is no longer in the room.');
  if (playerId === before) return seats.slice();
  const rest = seats.filter((s) => s !== seat);
  rest.splice(rest.findIndex((s) => s.id === before), 0, seat);
  return rest;
}

/** A lobby request ({ op, ... }) from a seated player; `body` is checked here. */
export function lobbyOp(room: Room, actorId: string, body: unknown): void {
  const b = isRecord(body) ? body : {};
  const isHost = actorId === room.hostId;
  const seat = room.seats.find((s) => s.id === actorId);
  if (!seat) throw new RoomError('You are not in this room.');
  if (room.game && b.op !== 'leave') throw new RoomError('The game has started.');
  const hostOnly = () => { if (!isHost) throw new RoomError('Only the host can do that.'); };
  switch (b.op) {
    case 'addBot': {
      hostOnly();
      if (room.seats.length >= 5) throw new RoomError('The room is full.');
      const used = new Set(room.seats.map((s) => s.name));
      const name = BOT_NAMES.find((n) => !used.has(`${n} (bot)`)) || 'Bot';
      room.seats.push({ id: 'bot-' + rid(), name: `${name} (bot)`, isBot: true, bot: bots.known(b.bot) });
      return;
    }
    case 'kick':
      hostOnly();
      if (b.playerId === room.hostId) throw new RoomError('The host cannot be removed.');
      room.seats = room.seats.filter((s) => s.id !== b.playerId);
      return;
    case 'chart':
      hostOnly();
      if (!C.isChartId(b.chart)) throw new RoomError('Unknown chart.');
      room.chart = b.chart;
      return;
    case 'shuffleSeats':
      hostOnly();
      for (let i = room.seats.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [room.seats[i], room.seats[j]] = [room.seats[j], room.seats[i]];
      }
      return;
    case 'moveSeat':
      hostOnly();
      room.seats = reseat(room.seats, b.playerId, b.before);
      return;
    case 'start':
      hostOnly();
      if (room.seats.length < 3) throw new RoomError('You need at least 3 players (add bots?).');
      room.game = engine.createGame(room.seats.map(({ id, name, isBot }) => ({ id, name, isBot })), { chart: room.chart });
      return;
    case 'leave': {
      if (isHost) throw new RoomError('The host cannot leave; close the room instead.');
      if (room.game && room.game.phase !== 'over') {
        // Mid-game a bot takes the seat, so the others can finish.
        const name = seat.name.endsWith(' (bot)') ? seat.name : `${seat.name} (bot)`;
        Object.assign(seat, { name, isBot: true, bot: bots.DEFAULT });
        delete seat.token;
        const p = room.game.players.find((x) => x.id === actorId);
        if (p) Object.assign(p, { name, isBot: true });
      } else {
        room.seats = room.seats.filter((s) => s.id !== actorId);
      }
      return;
    }
    default:
      throw new RoomError('Unknown lobby operation.');
  }
}

/** A move from a seated player; `action` is checked by the engine. */
export function act(room: Room, actorId: string, action: unknown): void {
  if (!room.game) throw new RoomError('The game has not started.');
  try {
    engine.applyAction(room.game, actorId, action);
  } catch (e) {
    if (e instanceof engine.RuleError) throw new RoomError(e.message);
    throw e;
  }
}

export function rematch(room: Room, actorId: string): void {
  if (actorId !== room.hostId) throw new RoomError('Only the host can start a new game.');
  if (!room.game || room.game.phase !== 'over') throw new RoomError('The game is not over.');
  room.game = null;
}

/** Which bot must move next, if any (the caller adds a delay so it feels natural). */
export function nextBot(room: Room): string | null {
  if (!room.game || room.game.phase === 'over') return null;
  return engine.waitingOn(room.game).find((id) => room.seats.some((s) => s.id === id && s.isBot)) || null;
}

export function botMove(room: Room, botId: string): void {
  if (!room.game) return;
  const seat = room.seats.find((s) => s.id === botId);
  const a = bots.decideFor(room.game, botId, seat && seat.bot);
  if (a) engine.applyAction(room.game, botId, a);
}

/**
 * A room in a few words, for the player whose view this is ("Your games").
 * Made from that view alone, so it can only tell what the player already
 * sees. Used by src/server too.
 */
export function summary(view: RoomView): RoomSummary {
  const g = view.game;
  return {
    state: !g ? 'lobby' : g.phase === 'over' ? 'over' : 'playing',
    round: g ? g.round : 0,
    players: view.seats.map((s) => ({ name: s.name, isBot: s.isBot })),
    yourMove: !!g && g.phase !== 'over' && g.waitingOn.includes(view.me),
    host: view.hostId === view.me,
    won: g && g.result ? g.result.winners.includes(view.me) : null,
  };
}

export function view(room: Room, playerId: string, onlineIds: Iterable<string>): RoomView {
  const online = new Set(onlineIds);
  return {
    code: room.code,
    hostId: room.hostId,
    chart: room.chart,
    charts: C.VALUE_CHARTS,
    seats: room.seats.map((s) => ({ id: s.id, name: s.name, isBot: s.isBot, bot: s.isBot ? bots.known(s.bot) : null, online: s.isBot || online.has(s.id) })),
    me: playerId,
    game: room.game ? engine.viewFor(room.game, playerId) : null,
  };
}
