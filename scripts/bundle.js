'use strict';
// Packs the shared game code in src/ into one browser script exposing
// window.GemConfig, GemEngine, GemBots and GemRoom. The modules keep their
// require() calls, resolved relative to each file as in Node.
const fs = require('fs');
const path = require('path');

const MODULES = ['config', 'engine', 'room', 'bots/index', 'bots/policy', 'bots/levels'];

function engineBundle() {
  let out = `(function () {
var defs = {}, cache = {};
function resolve(from, p) {
  var parts = from.split('/').slice(0, -1).concat(p.replace(/\\.js$/, '').split('/')), key = [];
  parts.forEach(function (s) { if (s === '..') key.pop(); else if (s && s !== '.') key.push(s); });
  key = key.join('/');
  return defs[key] ? key : key + '/index';
}
function load(key) {
  if (!cache[key]) {
    var module = { exports: {} };
    cache[key] = module;
    defs[key](module, module.exports, function (p) { return load(resolve(key, p)); });
  }
  return cache[key].exports;
}
`;
  for (const m of MODULES) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', `${m}.js`), 'utf8');
    out += `defs[${JSON.stringify(m)}] = function (module, exports, require) {\n${src}\n};\n`;
  }
  out += 'window.GemConfig = load("config"); window.GemEngine = load("engine"); window.GemBots = load("bots/index"); window.GemRoom = load("room");\n})();\n';
  return out;
}

module.exports = { engineBundle };
