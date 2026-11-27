'use strict';
// Room logic for peer-to-peer play: the hosting browser runs this and is the
// single source of truth; guests send it requests and receive their own view.
// (Mirrors what server.js does for server-hosted rooms.)

const engine = require('./engine');
const bots = require('./bots');
const C = require('./config');

class RoomError extends Error {}
const BOT_NAMES = ['Ada', 'Bix', 'Cleo', 'Dorn', 'Esme', 'Fitz', 'Gus', 'Hana'];
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20);
const rid = () => Math.random().toString(36).slice(2, 10);

function createRoom(code, host) {
  const name = cleanName(host.name);
  if (!name) throw new RoomError('Enter a name.');
  return { code, hostId: host.id, chart: 'A', seats: [{ id: host.id, name, isBot: false }], game: null };
}

/** Seat a person, or find their seat again when they reconnect. */
function join(room, who) {
  const existing = room.seats.find((s) => s.id === who.id);
  if (existing) return existing;
  const name = cleanName(who.name);
  if (!name) throw new RoomError('Enter a name.');
  if (room.game) throw new RoomError('This game has already started.');
  if (room.seats.length >= 5) throw new RoomError('The room is full (5 players).');
  if (room.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new RoomError('That name is taken in this room.');
  const seat = { id: who.id, name, isBot: false };
  room.seats.push(seat);
  return seat;
}

function lobbyOp(room, actorId, body) {
  const isHost = actorId === room.hostId;
  if (!room.seats.some((s) => s.id === actorId)) throw new RoomError('You are not in this room.');
  if (room.game && body.op !== 'leave') throw new RoomError('The game has started.');
  const hostOnly = () => { if (!isHost) throw new RoomError('Only the host can do that.'); };
  switch (body.op) {
    case 'addBot': {
      hostOnly();
      if (room.seats.length >= 5) throw new RoomError('The room is full.');
      const used = new Set(room.seats.map((s) => s.name));
      const name = BOT_NAMES.find((b) => !used.has(`${b} (bot)`)) || 'Bot';
      room.seats.push({ id: 'bot-' + rid(), name: `${name} (bot)`, isBot: true, bot: bots.names.includes(body.bot) ? body.bot : 'default' });
      return;
    }
    case 'kick':
      hostOnly();
      if (body.playerId === room.hostId) throw new RoomError('The host cannot be removed.');
      room.seats = room.seats.filter((s) => s.id !== body.playerId);
      return;
    case 'chart':
      hostOnly();
      if (!C.VALUE_CHARTS[body.chart]) throw new RoomError('Unknown chart.');
      room.chart = body.chart;
      return;
    case 'shuffleSeats':
      hostOnly();
      for (let i = room.seats.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [room.seats[i], room.seats[j]] = [room.seats[j], room.seats[i]];
      }
      return;
    case 'start':
      hostOnly();
      if (room.seats.length < 3) throw new RoomError('You need at least 3 players (add bots?).');
      room.game = engine.createGame(room.seats.map(({ id, name, isBot }) => ({ id, name, isBot })), { chart: room.chart });
      return;
    case 'leave': {
      if (isHost) throw new RoomError('The host cannot leave; close the room instead.');
      const seat = room.seats.find((s) => s.id === actorId);
      if (room.game && room.game.phase !== 'over') {
        // Mid-game a bot takes the seat, so the others can finish.
        const name = seat.name.endsWith(' (bot)') ? seat.name : `${seat.name} (bot)`;
        Object.assign(seat, { name, isBot: true, bot: 'default' });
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

function act(room, actorId, action) {
  if (!room.game) throw new RoomError('The game has not started.');
  try {
    engine.applyAction(room.game, actorId, action);
  } catch (e) {
    if (e instanceof engine.RuleError) throw new RoomError(e.message);
    throw e;
  }
}

function rematch(room, actorId) {
  if (actorId !== room.hostId) throw new RoomError('Only the host can start a new game.');
  if (!room.game || room.game.phase !== 'over') throw new RoomError('The game is not over.');
  room.game = null;
}

/** Which bot must move next, if any (the caller adds a delay so it feels natural). */
function nextBot(room) {
  if (!room.game || room.game.phase === 'over') return null;
  return engine.waitingOn(room.game).find((id) => room.seats.some((s) => s.id === id && s.isBot)) || null;
}

function botMove(room, botId) {
  const seat = room.seats.find((s) => s.id === botId);
  const a = bots.decideFor(room.game, botId, seat && seat.bot);
  if (a) engine.applyAction(room.game, botId, a);
}

function view(room, playerId, onlineIds) {
  const online = new Set(onlineIds);
  return {
    code: room.code,
    hostId: room.hostId,
    chart: room.chart,
    charts: C.VALUE_CHARTS,
    seats: room.seats.map((s) => ({ id: s.id, name: s.name, isBot: s.isBot, bot: s.isBot ? (s.bot || 'default') : null, online: s.isBot || online.has(s.id) })),
    me: playerId,
    game: room.game ? engine.viewFor(room.game, playerId) : null,
  };
}

module.exports = { RoomError, createRoom, join, lobbyOp, act, rematch, nextBot, botMove, view };
