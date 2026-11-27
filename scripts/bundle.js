'use strict';
// Packs src/config.js, engine.js, policy.js, levels.js, bot.js and room.js into one browser script
// exposing window.GemConfig, GemEngine, GemBot and GemRoom.
const fs = require('fs');
const path = require('path');

function engineBundle() {
  const names = ['config', 'engine', 'policy', 'levels', 'bot', 'room'];
  let out = '(function () {\nvar defs = {}, cache = {};\n'
    + 'function require(p) { var k = p.replace(/^.*\\//, ""); if (!cache[k]) { var module = { exports: {} }; cache[k] = module; defs[k](module, module.exports, require); } return cache[k].exports; }\n';
  for (const n of names) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', `${n}.js`), 'utf8');
    out += `defs[${JSON.stringify(n)}] = function (module, exports, require) {\n${src}\n};\n`;
  }
  out += 'window.GemConfig = require("config"); window.GemEngine = require("engine"); window.GemBot = require("bot"); window.GemRoom = require("room");\n})();\n';
  return out;
}

module.exports = { engineBundle };
