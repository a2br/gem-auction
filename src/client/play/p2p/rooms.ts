// Opening a peer-to-peer room: hosting one (one tab at a time) or joining one.

import * as Seats from '../../seats.ts';
import { field } from '../../../game/util.ts';
import { dropRoom, go, seatFor, setAddress } from '../../nav.ts';
import { resetPacing } from '../../pacing.ts';
import { IN_ARTIFACT, page, state } from '../../state.ts';
import { setStatus } from '../../ui/status.ts';
import { toast } from '../../ui/toast.ts';
import { openGuestRoom, openHostRoom } from './artifact.ts';
import { closeNet, currentNet, newPlayerId, savedHostRoom } from './net.ts';
import { openGuest, openHost } from './peerjs.ts';
import type { HostLock } from './net.ts';

// One tab runs a hosted room.
// A room this browser hosts is run by one tab at a time: two would fight over
// its PeerJS id (or both answer guests in an artifact). A Web Lock per room
// says which tab runs it. Another tab that opens the room says so, and runs
// it itself when the first tab closes or leaves it. Its "Host it here
// instead" asks the running tab to let go (BroadcastChannel), which saves the
// room and stops; if that tab does not answer in time (asleep in the
// background), the lock is taken from it, and it stops when it wakes. The
// room is read from storage only once the lock is held, so the new tab
// always starts from the last state the old one saved.
const NO_LOCK: HostLock = { release() {} };
const lockName = (code: string) => `gemauction-host-${code}`;
const tabsChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('gemauction') : null;
/** A room this tab would host but another tab runs: waiting for it (asked: we asked that tab to let go). */
let hostWait: { code: string; ctl: AbortController; asked: boolean } | null = null;
export const hostWaiting = () => hostWait;

/**
 * The room's lock: 'now' only if free, 'wait' until it is free (or `signal`
 * aborts), 'steal' from whoever has it. Resolves with the lock, or null.
 * onLost: another tab took the lock while we held it.
 */
function hostLock(code: string, how: 'now' | 'wait' | 'steal', onLost: () => void, signal?: AbortSignal): Promise<HostLock | null> {
  // Web Locks need a secure context and a real origin; without them, host as before.
  if (!navigator.locks) return Promise.resolve(NO_LOCK);
  return new Promise((resolve) => {
    let granted = false;
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    const opts: LockOptions = how === 'now' ? { ifAvailable: true } : how === 'steal' ? { steal: true } : { signal };
    navigator.locks.request(lockName(code), opts, (lock) => {
      if (!lock) { resolve(null); return; }
      granted = true;
      resolve({ release });
      return held;
    }).catch((e) => {
      if (granted) onLost(); // taken by another tab
      else if (field(e, 'name') === 'AbortError') resolve(null); // we stopped waiting
      else resolve(NO_LOCK); // locks refused here (an opaque origin): host without
    });
  });
}

// Opens a room this browser hosts, if no other tab runs it.
export async function openHosted(code: string) {
  const s = state.session;
  const lock = await hostLock(code, 'now', () => lostHosting(code));
  if (state.session !== s) { if (lock) lock.release(); return; }
  if (lock) startHosting(code, lock);
  else waitToHost(code);
}
function startHosting(code: string, lock: HostLock) {
  const room = savedHostRoom(code);
  if (!room) { lock.release(); return dropRoom(code, seatFor(code) ? `Room ${code} could not be read on this device.` : `You are no longer in room ${code}.`); }
  if (IN_ARTIFACT) openHostRoom(room, lock); else openHost(room, lock);
}
function waitToHost(code: string) {
  const s = state.session;
  const ctl = new AbortController();
  const w = { code, ctl, asked: false };
  hostWait = w;
  page.render();
  hostLock(code, 'wait', () => lostHosting(code), ctl.signal).then((lock) => {
    if (!lock) return;
    if (state.session !== s || hostWait !== w) { lock.release(); return; }
    hostWait = null;
    startHosting(code, lock);
  });
}
export function takeOverHosting() {
  const w = hostWait;
  if (!w || w.asked) return;
  w.asked = true;
  page.render();
  if (tabsChannel) tabsChannel.postMessage({ t: 'release', code: w.code });
  setTimeout(async () => {
    if (hostWait !== w) return; // the other tab let go: the wait got the lock
    w.ctl.abort();
    const s = state.session;
    const lock = await hostLock(w.code, 'steal', () => lostHosting(w.code));
    if (!lock) return;
    if (state.session !== s || hostWait !== w) { lock.release(); return; }
    hostWait = null;
    startHosting(w.code, lock);
  }, navigator.locks ? 2500 : 0);
}
// Another tab runs the room now: stop, and wait to run it again.
function lostHosting(code: string) {
  if (!state.session || state.session.code !== code || state.session.mode !== 'host' || hostWait) return;
  closeNet();
  state.view = null;
  resetPacing();
  setStatus('');
  waitToHost(code);
}
if (tabsChannel) tabsChannel.onmessage = (e: MessageEvent) => {
  const net = currentNet();
  if (field(e.data, 't') === 'release' && net && net.role === 'host' && net.room.code === field(e.data, 'code')) lostHosting(net.room.code);
};
export function cancelHostWait() {
  if (hostWait) hostWait.ctl.abort();
  hostWait = null;
}

// Joining a peer-to-peer room: the address names it at once, and the seat is
// saved once the host lets us in (a refused join leaves nothing behind).
export function joinRoom(code: string, name: string) {
  code = String(code || '').trim().toUpperCase();
  if (!Seats.isCode(code)) return toast('Enter the 4-letter room code.');
  if (seatFor(code)) return go(code); // already seated there: resume, don't join twice
  if (!String(name || '').trim()) return toast('Enter a name.');
  const now = Date.now();
  page.closeGame();
  setAddress(code, 'push');
  state.session = { mode: 'guest', code, playerId: newPlayerId(), token: Seats.randomId(18), name: name.trim(), joinedAt: now, lastSeen: now, joining: true };
  if (IN_ARTIFACT) openGuestRoom(); else openGuest();
  page.render();
}
