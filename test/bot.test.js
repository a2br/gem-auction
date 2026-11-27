'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine');
const C = require('../src/config');
const bot = require('../src/bot');
const policy = require('../src/policy');
const Room = require('../src/room');

const players = (n, levels = []) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true, botLevel: levels[i % levels.length] }));

test('every level has a complete genome inside the gene ranges', () => {
  assert.deepStrictEqual(bot.LEVEL_KEYS, ['easy', 'medium', 'hard', 'expert']);
  for (const k of bot.LEVEL_KEYS) {
    const { genes, name } = bot.LEVELS[k];
    assert.ok(name);
    for (const [g, lo, hi] of policy.GENES) {
      assert.ok(Number.isFinite(genes[g]), `${k}.${g} missing`);
      assert.ok(genes[g] >= lo && genes[g] <= hi, `${k}.${g} out of range`);
    }
  }
});

test('expected values are exact: on the linear chart they follow the expected count', () => {
  const s = E.createGame(players(4), { seed: 11, chart: 'A' });
  const v = E.viewFor(s, 'p0');
  const me = v.players[0];
  const est = policy.expectedValues(v, me);
  // Unseen gems are split at random between the other hands and the deck.
  const seen = (g) => me.hand.filter((x) => x === g).length + v.gemOffer.filter((x) => x === g).length;
  const N = C.GEM_TYPES.reduce((a, g) => a + C.PER_TYPE - seen(g), 0);
  const H = v.players.slice(1).reduce((a, p) => a + p.handCount, 0);
  // Colours on offer (the ones bots value) can't reach 6 revealed, where chart A stops being linear.
  for (const g of new Set(v.gemOffer)) {
    const expectCount = me.hand.filter((x) => x === g).length + (H * (C.PER_TYPE - seen(g))) / N;
    assert.ok(Math.abs(est[g] - 4 * expectCount) < 1e-9, g);
  }
});

test('mixed-level bot games end legally at 3, 4 and 5 players', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const n = 3 + (seed % 3);
    const s = E.createGame(players(n, bot.LEVEL_KEYS), { seed, chart: 'ABCDE'[seed % 5] });
    const rng = E.makeRng(seed);
    let guard = 0;
    while (s.phase !== 'over') {
      const pid = E.waitingOn(s)[0];
      E.applyAction(s, pid, bot.decide(s, pid, rng));
      assert.ok(++guard < 5000);
    }
    assert.ok(s.result.winners.length >= 1);
  }
});

test('the bot plays the level stored on its seat, or the one passed in', () => {
  const s = E.createGame(players(3, ['easy', 'expert', 'easy']), { seed: 5 });
  assert.strictEqual(s.players[1].botLevel, 'expert');
  assert.strictEqual(E.viewFor(s, 'p0').players[1].botLevel, 'expert');
  const genesOf = (k) => policy.normalize(bot.LEVELS[k].genes);
  for (const [pid, stored] of [['p0', 'easy'], ['p1', 'expert']]) {
    const viaSeat = bot.decide(s, pid, E.makeRng(3));
    assert.deepStrictEqual(viaSeat, policy.decide(s, pid, E.makeRng(3), genesOf(stored)));
    assert.deepStrictEqual(bot.decide(s, pid, E.makeRng(3), 'hard'), policy.decide(s, pid, E.makeRng(3), genesOf('hard')));
  }
  assert.strictEqual(bot.validLevel('nonsense'), bot.DEFAULT_LEVEL);
});

test('room: bots get a level, the host can change it, and the game keeps it', () => {
  const room = Room.createRoom('ABCD', { id: 'h', name: 'Host' });
  Room.lobbyOp(room, 'h', { op: 'addBot', level: 'hard' });
  Room.lobbyOp(room, 'h', { op: 'addBot' });
  const [b1, b2] = room.seats.filter((x) => x.isBot);
  assert.strictEqual(b1.level, 'hard');
  assert.strictEqual(b2.level, bot.DEFAULT_LEVEL);
  Room.lobbyOp(room, 'h', { op: 'botLevel', playerId: b2.id, level: 'expert' });
  assert.throws(() => Room.lobbyOp(room, 'h', { op: 'botLevel', playerId: 'h', level: 'easy' }), Room.RoomError);
  assert.deepStrictEqual(Room.view(room, 'h', ['h']).seats.map((x) => x.level), [null, 'hard', 'expert']);
  Room.lobbyOp(room, 'h', { op: 'start' });
  assert.deepStrictEqual(room.game.players.map((p) => p.botLevel), [undefined, 'hard', 'expert']);
});
