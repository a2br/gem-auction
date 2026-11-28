// What the server serves besides the API: the page and its files (public/),
// and the browser code, types stripped, as ES modules at their paths.

import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { clientModules } from './bundle.ts';

const PUBLIC = path.join(import.meta.dirname, '..', '..', 'public');
// The browser code, types stripped, served as ES modules at their paths
// (/src/client/main.ts imports /src/game/engine.ts and so on).
const MODULES = new Map(clientModules().map((m) => [`/${m.path}`, m.code]));
// Identifies this version of the code; clients are told when it changes.
export const BUILD = crypto.createHash('sha1').update([
  ...fs.readdirSync(PUBLIC).filter((f) => /\.(js|css|html)$/.test(f)).map((f) => fs.readFileSync(path.join(PUBLIC, f))),
  ...MODULES.values(),
].join('')).digest('hex').slice(0, 10);

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

export function serveStatic(url: URL, res: http.ServerResponse) {
  let p: string;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  // Each view of the page has a path of its own (/ABCD, /device, /local: see
  // src/client/places.ts), all answered with the page. The page links its
  // files relative to itself, so views are one level deep; a trailing slash
  // typed by hand goes away.
  if (!path.extname(p)) {
    const view = /^\/([\w-]+)\/+$/.exec(p);
    if (view) { res.writeHead(301, { Location: `/${view[1]}${url.search}` }); return res.end(); }
    if (!/^\/[^/]*$/.test(p)) { res.writeHead(404); return res.end('Not found'); }
    p = '/index.html';
  }
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

/** Answers with a browser module if the path names one (true), else leaves the request alone. */
export function serveModule(url: URL, res: http.ServerResponse) {
  const module = MODULES.get(url.pathname);
  if (module === undefined) return false;
  res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(module);
  return true;
}
