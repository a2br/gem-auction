'use strict';
// Bot registry. A bot is a module exporting { name, label, decide(view, rng) }:
// it gets viewFor(state, itsId), so it can only use what its seat could see,
// and returns its next action (or null). Seats name their bot with `bot`;
// seats saved without a known name (including the 'default' and 'easy' bots
// of earlier versions) play as the default one.
//
// The bots are the difficulty levels in levels.js, easiest first: genomes for
// the decision formula in policy.js, evolved by self-play (selfplay/README.md).

const { viewFor } = require('../engine');
const policy = require('./policy');
const LEVELS = require('./levels');

const bots = {};
for (const [name, level] of Object.entries(LEVELS)) {
  const genes = policy.normalize(level.genes);
  bots[name] = { name, label: level.name, rating: level.rating, decide: (view, rng = Math.random) => policy.decide(view, rng, genes) };
}
const DEFAULT = 'medium';

const known = (name) => (Object.hasOwn(bots, name) ? name : DEFAULT);
const botFor = (name) => bots[known(name)];
const decideFor = (state, playerId, name, rng = Math.random) => botFor(name).decide(viewFor(state, playerId), rng);

module.exports = { bots, names: Object.keys(bots), DEFAULT, known, botFor, decideFor };
