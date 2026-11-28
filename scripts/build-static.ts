// Builds a single self-contained docs/index.html (play on one device, no
// server) for GitHub Pages or any static host.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { bundle } from '../src/server/bundle.ts';

const root = path.join(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const safe = (js: string) => js.replace(/<\/script/gi, '<\\/script');

let html = read('public/index.html');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read('public/style.css')}\n</style>`);
html = html.replace('<script src="vendor/peerjs.min.js"></script>', () => `<script>/* PeerJS 1.5.5, MIT licence */\n${safe(read('public/vendor/peerjs.min.js'))}</script>`);
html = html.replace('<script type="module" src="src/client/main.ts"></script>', () => `<script>window.GEM_STATIC = true;\n${safe(bundle())}</script>`);
if (/src="|href="style/.test(html)) throw new Error('build: an asset was not inlined');

const out = path.join(root, 'docs');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`docs/index.html written (${(html.length / 1024).toFixed(0)} KB)`);
