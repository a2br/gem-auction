// What the page plays and shows, what the browser keeps for it, and where it
// runs. Also `page`: the few things the lower layers ask of the page above
// them, filled in by main.ts at startup.
//
// The browser code is in layers, and imports only point down (a test checks):
//   ui/                building blocks for HTML and the DOM; no app state
//   state.ts           this file
//   nav.ts, pacing.ts  the tab's address and seats; showing views in turn
//   play/              the ways to play: a game on this device, a room on
//                      the server, a room between browsers
//   views/             the screens: home, setups, invite, lobby, table, ...
//   keyboard.ts, main.ts
// A lower layer that needs a higher one calls it through `page`: after a move
// the play/ code asks for page.render() without knowing the views.

import type { RoomView, SeatView, View } from '../game/types.ts';
import type * as Seats from './seats.ts';
import type { Seat } from './seats.ts';

// Storage can be missing or throw (e.g. in sandboxed frames): fall back to memory.
export const store = ((): Seats.Store => {
  try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
  }
})();

// What this tab plays online: the seat this browser holds (seats.ts) in the
// room the tab's address names. That is a server room (the seat's token signs
// every request), or a peer-to-peer room this browser hosts or joins.
// joining: a peer-to-peer join the host has not let in yet, saved once it has.
export type Session = Seat & { code: string; joining?: boolean };
// What is on screen: a room as this player sees it, or a game on this device.
export interface LocalView {
  local: true; private: boolean; code: null; hostId: string; me: string; seats: SeatView[]; game: GameView; build?: undefined;
  /** Pass and play: the table is catching up the person who took the device (step of total). */
  catchup?: { step: number; total: number };
}
export type OnlineView = RoomView & { local?: undefined; private?: undefined; catchup?: undefined };
export type AnyView = LocalView | OnlineView;
/** A game view, plus a move this page has sent and is waiting to see applied. */
export type GameView = View & { revealing?: boolean };
export const hasGame = (v: AnyView): v is AnyView & { game: View } => v.game !== null;

/** The online seat this tab plays (null: none), and the view on screen (a room, or a game on this device). */
export const state: { session: Session | null; view: AnyView | null } = { session: null, view: null };

/** The single-file build (docs/index.html): there is no server. */
export const STATIC = !!window.GEM_STATIC;
/** Inside a Claude artifact: online play goes through the artifact's relay (play/p2p/artifact.ts). */
export const IN_ARTIFACT = !!(window.claude && typeof window.claude.use === 'function');

/** The "your move" spotlight a drawn table asks for. */
export type Spot = '' | 'reveal' | 'rps';

/** What the lower layers ask of the page (see the top of this file). */
export interface Page {
  /** Shows what the state says: the game, the room, or the home page and its screens. */
  render(): void;
  /** Redraws what is on screen after a change of the page's own (a sheet, the replay), cutting animations short. */
  redraw(): void;
  /** Shows what the tab's address names, opening and closing games to match. */
  route(): void;
  /** Stops showing the current game (its seat stays). linger: see closeNet. */
  closeGame(linger?: number): void;
  /** Draws a game view (pacing.ts says when) and says which spotlight it wants. */
  drawGame(v: AnyView & { game: View }): Spot;
  /** Draws the room on screen when it has no game: the lobby. */
  drawRoom(): void;
}
const notYet = (): never => { throw new Error('page: used before main.ts set it up'); };
export const page: Page = { render: notYet, redraw: notYet, route: notYet, closeGame: notYet, drawGame: notYet, drawRoom: notYet };
