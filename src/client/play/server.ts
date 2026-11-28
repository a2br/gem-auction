// Rooms on the game's server: the seat's event stream, and requests to the API.

import * as Seats from '../seats.ts';
import { errorMessage, isRecord } from '../../game/util.ts';
import { dropRoom, go, noteSummary, seatFor } from '../nav.ts';
import { page, state, store } from '../state.ts';
import { $ } from '../ui/dom.ts';
import { setStatus, statusText } from '../ui/status.ts';
import { toast } from '../ui/toast.ts';
import type { OnlineView } from '../state.ts';

// While the server restarts (a deploy), requests fail for a few seconds:
// keep retrying those instead of giving up.
export async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
  for (let i = 0; ; i++) {
    let r = null;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch {}
    if (r && ![502, 503, 504].includes(r.status)) {
      if (statusText() === RECONNECTING) setStatus('');
      const json: unknown = await r.json().catch(() => ({}));
      const data = isRecord(json) ? json : {};
      if (!r.ok) throw new Error(String(data.error || 'Request failed'));
      return data;
    }
    if (i >= 30) throw new Error('Cannot reach the server. Check your connection.');
    setStatus(RECONNECTING);
    await new Promise((res) => setTimeout(res, 1000));
  }
}
const RECONNECTING = 'Reconnecting to the server…';

// A server room: its event stream, retried after errors.
let es: EventSource | null = null;
let retryTimer: number | undefined;
let retryDelay = 1000;
let firstBuild: string | null = null;
export function connect() {
  clearTimeout(retryTimer);
  if (es) es.close();
  const s = state.session;
  if (!s || s.mode) return;
  const src = new EventSource(`/api/room/${s.code}/stream?token=${encodeURIComponent(s.token)}`);
  es = src;
  src.onopen = () => { retryDelay = 1000; if (statusText() === RECONNECTING) setStatus(''); };
  src.onmessage = (e) => {
    const v: OnlineView = JSON.parse(e.data);
    state.view = v;
    noticeBuild(v.build);
    noteSummary(s, v);
    page.render();
  };
  // The server ended this seat's stream for good: removed by the host, or
  // left (in another tab, which forgot the seat first and so has sent us home).
  src.addEventListener('gone', () => {
    src.close();
    if (es === src && state.session === s) dropRoom(s.code, seatFor(s.code) ? `You were removed from room ${s.code}.` : `You are no longer in room ${s.code}.`);
  });
  src.onerror = async () => {
    if (es !== src || state.session !== s) return;
    setStatus(RECONNECTING);
    // still CONNECTING: the browser retries by itself
    if (src.readyState !== EventSource.CLOSED) return;
    // closed for good: leave only if the server says the room or seat is gone;
    // otherwise (server restarting, network down) keep trying
    const r = await fetch(`/api/room/${s.code}/check?token=${encodeURIComponent(s.token)}`).catch(() => null);
    if (es !== src || state.session !== s) return; // e.g. the seat was given up in another tab
    if (r && (r.status === 404 || r.status === 403)) {
      setStatus('');
      // 403 with the seat still kept here: the host removed it (leaving in
      // another tab forgets the seat first, and that tab's storage event has come)
      return dropRoom(s.code, r.status === 404 ? `Room ${s.code} no longer exists.` : `You were removed from room ${s.code}.`);
    }
    retryDelay = Math.min(retryDelay * 1.5, 8000);
    retryTimer = setTimeout(connect, retryDelay);
  };
}

// After a deploy the server runs newer code than this page: offer a reload
// (the game itself is kept on the server, so nothing is lost).
export function noticeBuild(build: unknown) {
  if (typeof build !== 'string' || !build) return;
  if (!firstBuild) { firstBuild = build; return; }
  if (build === firstBuild || document.getElementById('updateBar')) return;
  document.body.insertAdjacentHTML('beforeend', '<div class="updatebar" id="updateBar">The game was updated. <button class="small primary" id="updateReload">Reload</button> <button class="small" id="updateLater">Later</button></div>');
  $('updateReload').onclick = () => location.reload();
  $('updateLater').onclick = () => $('updateBar').remove();
}

/** Keeps the seat a server room gave this browser (the answer to create or join), and shows the room. */
export function takeServerSeat(r: Record<string, unknown>, name: string) {
  const code = String(r.code);
  const now = Date.now();
  Seats.put(store, code, { token: String(r.token), playerId: String(r.playerId), name, joinedAt: now, lastSeen: now });
  go(code);
}
// A button that asks the server: off until the answer, so a double click makes one room.
export async function busy(btn: HTMLButtonElement, fn: () => Promise<void>) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(errorMessage(e)); }
  if (btn.isConnected) btn.disabled = false;
}

/** Stops listening to the server room's stream (for good: until connect() again). */
export function closeStream() {
  if (es) { es.close(); es = null; }
  clearTimeout(retryTimer);
  retryDelay = 1000;
}
