// Where a tab is, and the address that says so. Every view has an address of
// its own, so the address bar shows what the tab shows, and a reload, a
// bookmark or a copied link opens the same view.
//
// On the game's server the addresses are paths, each answered with the page:
//   /         the home page, with "Your games"
//   /ABCD     room ABCD (its invite page for a browser not seated there)
//   /device   setting up a game on this device
//   /local    that game
//   /watch    setting up a game of bots to watch
//   /watching that game
// (Four letters are a room code, so no screen has a name that long.)
// The single-file build and the Claude artifact can't count on a server
// answering every path (a file, a static host, a frame), so there the address
// keeps the page's own path and says the rest in the query and the hash:
// ?room=ABCD, #device, #local, #watch, #watching. The older forms (?room=ABCD
// and #device) are read everywhere, so links shared before keep working.
import { isCode } from './seats.ts';

/**
 * What a tab shows when it shows no room: the home page, the setup for a game
 * on this device or that game, the setup for a game of bots to watch or that game.
 */
export type Screen = 'main' | 'device' | 'local' | 'watch' | 'watching';
/** A room (room set, screen 'main'), or one of the screens. */
export interface Place { room: string | null; screen: Screen }
/** The parts of a page's location that name a place. */
export interface Address { pathname: string; search: string; hash: string }

const SCREENS: Screen[] = ['device', 'local', 'watch', 'watching'];
const screenNamed = (s: string): Screen | null => SCREENS.find((x) => x === s) ?? null;

/**
 * Where an address points. Anything unknown is the home page; room codes are
 * read in any case. paths: addresses are paths (the page is served by the
 * game's server).
 */
export function parse(a: Address, paths: boolean): Place {
  const segment = paths ? a.pathname.replace(/^\/+|\/+$/g, '') : '';
  if (isCode(segment.toUpperCase())) return { room: segment.toUpperCase(), screen: 'main' };
  const asked = (new URLSearchParams(a.search).get('room') || '').trim().toUpperCase();
  if (isCode(asked)) return { room: asked, screen: 'main' };
  return { room: null, screen: screenNamed(segment) || screenNamed(a.hash.replace(/^#/, '')) || 'main' };
}

/**
 * The address of a place, from the page's current one: other query parameters
 * (such as the dev-only ?peer=) are kept, an old room parameter or hash is not.
 */
export function format(p: Place, a: Address, paths: boolean): string {
  const q = new URLSearchParams(a.search);
  q.delete('room');
  if (p.room && !paths) q.set('room', p.room);
  const query = q.toString() ? `?${q}` : '';
  const screen = p.room || p.screen === 'main' ? '' : p.screen;
  if (paths) return `/${p.room || screen}${query}`;
  return `${a.pathname}${query}${screen ? `#${screen}` : ''}`;
}

/** A link to a room for someone else to open: the room alone. */
export function invite(code: string, origin: string, pathname: string, paths: boolean): string {
  return paths ? `${origin}/${code}` : `${origin}${pathname}?room=${code}`;
}
