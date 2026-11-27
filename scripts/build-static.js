'use strict';
// Builds a single self-contained docs/index.html (play on one device, no
// server) for GitHub Pages or any static host.
const fs = require('fs');
const path = require('path');
const { engineBundle } = require('./bundle');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');

let html = read('public/index.html');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read('public/style.css')}\n</style>`);
html = html.replace('<script src="vendor/peerjs.min.js"></script>', () => `<script>/* PeerJS 1.5.5, MIT licence */\n${safe(read('public/vendor/peerjs.min.js'))}</script>`);
html = html.replace('<script src="engine.bundle.js"></script>', () => `<script>window.GEM_STATIC = true;\n${safe(engineBundle())}</script>`);
html = html.replace('<script src="anim.js"></script>', () => `<script>\n${safe(read('public/anim.js'))}\n</script>`);
html = html.replace('<script src="keys.js"></script>', () => `<script>\n${safe(read('public/keys.js'))}\n</script>`);
html = html.replace('<script src="app.js"></script>', () => `<script>\n${safe(read('public/app.js'))}\n</script>`);
if (/src="|href="style/.test(html)) throw new Error('build: an asset was not inlined');

const out = path.join(root, 'docs');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`docs/index.html written (${(html.length / 1024).toFixed(0)} KB)`);
