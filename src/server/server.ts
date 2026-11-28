// Zero-dependency server: static files, JSON POST API, Server-Sent Events for live updates.
// Started by main.ts; the tests start it themselves.

import * as http from 'node:http';
import { api, HttpError, send } from './api.ts';
import { serveModule, serveStatic } from './assets.ts';

export const server = http.createServer(async (req, res) => {
  // A throw in this async handler is an unhandled rejection, which ends the
  // process: a malformed request target gets 400 instead.
  let url: URL;
  try { url = new URL(req.url ?? '/', 'http://x'); } catch { res.writeHead(400); return res.end('Bad request'); }
  const parts = url.pathname.split('/').filter(Boolean);
  if (serveModule(url, res)) return;
  if (parts[0] !== 'api') return serveStatic(url, res);
  try {
    await api(req, res, url, parts.slice(1));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : 'Server error' });
  }
});
