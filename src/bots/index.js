'use strict';
// Bot registry. A bot is a module exporting { name, label, decide(view, rng) }:
// it gets viewFor(state, itsId), so it can only use what its seat could see,
// and returns its next action (or null). Seats name their bot with `bot`;
// seats saved before bots had names play as the default one.

const { viewFor } = require('../engine');

const bots = {
  default: require('./default'),
  easy: require('./easy'),
};

const botFor = (name) => bots[name] || bots.default;
const decideFor = (state, playerId, name, rng = Math.random) => botFor(name).decide(viewFor(state, playerId), rng);

module.exports = { bots, names: Object.keys(bots), botFor, decideFor };
