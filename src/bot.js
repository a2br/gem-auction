'use strict';
// Computer player. It only reads what its own seat could see (its hand plus
// public information), via viewFor().
//
// Its decisions are small formulas (policy.js) whose weights are a genome
// evolved by self-play (selfplay/README.md). Each difficulty level is a genome
// from a different stage of that training (levels.js).

const policy = require('./policy');
const LEVELS = require('./levels');

const LEVEL_KEYS = Object.keys(LEVELS); // easiest first
const DEFAULT_LEVEL = 'medium';
const PREPARED = Object.fromEntries(LEVEL_KEYS.map((k) => [k, policy.normalize(LEVELS[k].genes)]));

const validLevel = (level) => (PREPARED[level] ? level : DEFAULT_LEVEL);

/**
 * The move for playerId, or null if it has nothing to do. The level defaults to
 * the one stored on the player (botLevel), else DEFAULT_LEVEL.
 */
function decide(state, playerId, rng = Math.random, level) {
  const p = state.players.find((x) => x.id === playerId);
  return policy.decide(state, playerId, rng, PREPARED[validLevel(level || (p && p.botLevel))]);
}

module.exports = { decide, LEVELS, LEVEL_KEYS, DEFAULT_LEVEL, validLevel };
