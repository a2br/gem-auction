// Where this tab is: its address, and the seat it plays there.
//
// The tab's address names what it shows (places.ts): a room, through the seat
// this browser holds there (or its invite page if none), the home page with
// "Your games", the setup for a game on this device, or that game. Going home
// keeps a seat; only Leave (or the room saying the seat is gone) gives it up.
// Entering a game adds a history entry, so the browser's Back button returns
// home and Forward goes back in.

import * as Room from '../game/room.ts';
import * as Places from './places.ts';
import * as Seats from './seats.ts';
import { field } from '../game/util.ts';
import { IN_ARTIFACT, page, state, STATIC, store } from './state.ts';
import { toast } from './ui/toast.ts';
import type { RoomView } from '../game/types.ts';
import type { Seat } from './seats.ts';
import type { Session } from './state.ts';

/** Addresses are paths on the game's server; the single-file build and the artifact keep the page's own path. */
export const PATHS = !STATIC && !IN_ARTIFACT;
export const here = (): Places.Address => ({ pathname: location.pathname, search: location.search, hash: location.hash });
export const placeInAddress = () => Places.parse(here(), PATHS);
export const startPlace = placeInAddress();
export const tab: {
  /** The room this tab shows (from its address; kept here too where history can't be changed, e.g. in some frames). */
  room: string | null;
  /** What the tab shows when it shows no room. */
  screen: Places.Screen;
} = { room: startPlace.room, screen: startPlace.screen };
// The single-file build has no server: only peer-to-peer seats can be played there.
export const playable = (s: Seat) => !STATIC || s.mode !== undefined;
export const seatFor = (code: string) => { const s = Seats.get(store, code); return s && playable(s) ? s : null; };

/** The address of a room (or of home) in this tab. */
export const addressFor = (code: string | null) => Places.format({ room: code, screen: 'main' }, here(), PATHS);
/** Points the tab's address at a place; `entry` is kept with the history entry. */
export function setPlace(p: Places.Place, how: 'push' | 'replace', entry: unknown = null) {
  tab.room = p.room;
  tab.screen = p.room ? 'main' : p.screen;
  const url = Places.format(p, here(), PATHS);
  try {
    if (how === 'replace' || url === location.pathname + location.search + location.hash) history.replaceState(entry, '', url);
    else history.pushState(entry, '', url);
  } catch {}
}
/** Points the tab's address at a room (or home). */
export const setAddress = (code: string | null, how: 'push' | 'replace') => setPlace({ room: code, screen: 'main' }, how);
/** Shows a room (or home) in this tab. */
export function go(code: string | null, how: 'push' | 'replace' = 'push') {
  setAddress(code, how);
  page.route();
}

export const inviteLink = (code: string) => Places.invite(code, location.origin, location.pathname, PATHS);

// The room as this player sees it now, kept with the seat for "Your games"
// (other tabs' lists update from it). A hosted room is summed up from the
// room itself instead.
export function noteSummary(s: Session, v: RoomView) {
  if (s.mode !== 'host' && !s.joining) Seats.update(store, s.code, { last: Room.summary(v) });
}

// A room this browser can no longer play (it ended, or the seat is gone):
// forget the seat, and leave it if this tab shows it.
export function dropRoom(code: string, msg?: string) {
  Seats.remove(store, code);
  if (state.session && state.session.code === code) { page.closeGame(); go(null, 'replace'); }
  if (msg) toast(msg);
}

// The home page, or one of its setup screens (/device, /watch), which have
// addresses of their own so the browser's Back button returns home.
export function goHome(screen: 'main' | 'device' | 'watch') {
  if (screen !== tab.screen) {
    if (screen === 'main' && (tab.screen === 'device' || tab.screen === 'watch') && field(history.state, 'home') === tab.screen) {
      // the setup was opened from the home page: its Back is the browser's
      tab.screen = 'main';
      try { history.back(); } catch {}
    } else if (screen !== 'main' && tab.screen === 'main') setPlace({ room: null, screen }, 'push', { home: screen });
    else setPlace({ room: null, screen }, 'replace'); // a game on this device ended: it leaves no entry to come back to
  }
  page.render();
}
