// The online games this browser has a seat in ("Your games"), kept in
// localStorage under one key as { [room code]: seat }. Every tab of the site
// shares it, and each tab plays the room its address names (?room=CODE), so
// tabs can be in different games. A seat stays until its player leaves, the
// room says it is gone, or a finished game is forgotten.
//
// No DOM here (the storage is passed in), so it is tested on its own
// (test/seats.test.ts). Everything read back is checked: saves can be corrupt,
// or written by an older version of the page.

import { isRecord } from '../game/util.ts';
import type { RoomSummary } from '../game/types.ts';

export const KEY = 'gemauction.seats';
/** Before several games: the one seat (OLD_KEY) and the room a peer-to-peer host ran (OLD_HOST_KEY). */
export const OLD_KEY = 'gemauction.session';
export const OLD_HOST_KEY = 'gemauction.hostroom';
const HOST_PREFIX = 'gemauction.hostroom.';
/** Where a peer-to-peer host keeps the room it runs: the whole room, and its only copy. */
export const hostRoomKey = (code: string) => HOST_PREFIX + code;
/** The room code in a host room's key, or null for other keys. */
export const codeOfHostKey = (key: string | null) => (key && key.startsWith(HOST_PREFIX) && isCode(key.slice(HOST_PREFIX.length)) ? key.slice(HOST_PREFIX.length) : null);

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface SeatBase {
  /** The seat's id in the room (public: every player sees it). */
  playerId: string;
  name: string;
  joinedAt: number;
  /** When a tab last opened the game. */
  lastSeen: number;
  /** The room as this player last saw it. */
  last?: RoomSummary;
}
/** A seat in a room on the server; the token is its secret for every request. */
export interface ServerSeat extends SeatBase { mode?: undefined; token: string }
/** A peer-to-peer room this browser runs (hostRoomKey(code) holds it). */
export interface HostSeat extends SeatBase { mode: 'host' }
/** A seat in a peer-to-peer room another browser runs. The token proves it is ours; seats taken before guests had one have none. */
export interface GuestSeat extends SeatBase { mode: 'guest'; token?: string }
export type Seat = ServerSeat | HostSeat | GuestSeat;
export type Seats = Record<string, Seat>;

export const isCode = (c: unknown): c is string => typeof c === 'string' && /^[A-Z]{4}$/.test(c);
const time = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

/** A room summary read back from storage or from the server, or null. */
export function parseSummary(x: unknown): RoomSummary | null {
  if (!isRecord(x) || !Array.isArray(x.players)) return null;
  const { state, round, yourMove, host, won } = x;
  if (state !== 'lobby' && state !== 'playing' && state !== 'over') return null;
  if (typeof round !== 'number' || typeof yourMove !== 'boolean' || typeof host !== 'boolean' || !(won === null || typeof won === 'boolean')) return null;
  const players: RoomSummary['players'] = [];
  for (const p of x.players) {
    if (!isRecord(p) || typeof p.name !== 'string' || typeof p.isBot !== 'boolean') return null;
    players.push({ name: p.name, isBot: p.isBot });
  }
  return { state, round, players, yourMove, host, won };
}

function parseSeat(x: unknown): Seat | null {
  if (!isRecord(x) || typeof x.playerId !== 'string' || !x.playerId) return null;
  const last = parseSummary(x.last);
  const base: SeatBase = { playerId: x.playerId, name: typeof x.name === 'string' ? x.name : '', joinedAt: time(x.joinedAt), lastSeen: time(x.lastSeen), ...(last ? { last } : {}) };
  const token = typeof x.token === 'string' && x.token ? x.token : null;
  if (x.mode === 'host') return { ...base, mode: 'host' };
  if (x.mode === 'guest') return token ? { ...base, mode: 'guest', token } : { ...base, mode: 'guest' };
  if (x.mode === undefined && token) return { ...base, token };
  return null;
}

/** Every seat that reads back well; anything else in the save is skipped. */
export function read(store: Store): Seats {
  let data: unknown = null;
  try { data = JSON.parse(store.getItem(KEY) || 'null'); } catch {}
  const seats: Seats = {};
  if (!isRecord(data)) return seats;
  for (const [code, x] of Object.entries(data)) {
    const seat = isCode(code) ? parseSeat(x) : null;
    if (seat) seats[code] = seat;
  }
  return seats;
}

// A full storage (or one that throws) loses the change, never the page.
// Returns whether the change was kept.
function write(store: Store, seats: Seats): boolean {
  try {
    if (Object.keys(seats).length) store.setItem(KEY, JSON.stringify(seats));
    else store.removeItem(KEY);
    return true;
  } catch { return false; }
}

export const get = (store: Store, code: string): Seat | null => read(store)[code] ?? null;

/** Adds the seat for a room, or replaces it. */
export function put(store: Store, code: string, seat: Seat): void {
  if (!isCode(code)) return;
  const seats = read(store);
  seats[code] = seat;
  write(store, seats);
}

/** Changes a seat that is still there; writes only if something changed (each write wakes the other tabs). */
export function update(store: Store, code: string, change: Partial<Pick<SeatBase, 'lastSeen' | 'last' | 'name'>>): boolean {
  const seats = read(store);
  const seat = seats[code];
  if (!seat) return false;
  const next = { ...seat, ...change };
  if (JSON.stringify(next) === JSON.stringify(seat)) return false;
  seats[code] = next;
  write(store, seats);
  return true;
}

/** Forgets the seats for these rooms (and the rooms this browser ran among them). Returns the codes that had a seat. */
export function remove(store: Store, ...codes: string[]): string[] {
  const seats = read(store);
  const had = codes.filter((c) => Object.hasOwn(seats, c));
  for (const c of codes) {
    delete seats[c];
    try { store.removeItem(hostRoomKey(c)); } catch {}
  }
  if (had.length) write(store, seats);
  return had;
}

/**
 * Forgets the seats the server says are gone, but only those still holding
 * the token that was asked about: another tab may have joined again since.
 */
export function prune(store: Store, gone: { code: string; token: string }[]): string[] {
  const seats = read(store);
  const holds = (code: string, token: string) => { const s = seats[code]; return !!s && s.mode !== 'host' && s.token === token; };
  return remove(store, ...gone.filter(({ code, token }) => holds(code, token)).map((g) => g.code));
}

/** Most recently opened first. */
export const list = (seats: Seats): [string, Seat][] => Object.entries(seats).sort(([, a], [, b]) => b.lastSeen - a.lastSeen || b.joinedAt - a.joinedAt);

/** A random id or secret: n bytes, base64url. */
export function randomId(n = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Moves what older versions kept, one seat (OLD_KEY) and the room a host ran
 * (OLD_HOST_KEY), into the map, then removes them. A seat already in the map
 * for that room wins. A host room left behind without its seat (older pages
 * dropped the seat when an invite link to another room was opened) comes back
 * too: it is the only copy of that game. Run on load. The old keys go only
 * once their contents are kept: with a full storage they stay, for next time.
 */
export function migrate(store: Store, now: number): void {
  const parse = (key: string): unknown => { try { return JSON.parse(store.getItem(key) || 'null'); } catch { return null; } };
  const old = parse(OLD_KEY);
  const hosted = parse(OLD_HOST_KEY);
  const seats = read(store);
  let changed = false;
  let hostRoomKept = true;
  const add = (code: string, seat: Seat) => { if (!seats[code]) { seats[code] = seat; changed = true; } };
  const fresh = { joinedAt: now, lastSeen: now };
  if (isRecord(hosted) && isCode(hosted.code) && typeof hosted.hostId === 'string' && hosted.hostId && Array.isArray(hosted.seats)) {
    const code = hosted.code;
    const me = hosted.seats.find((s) => isRecord(s) && s.id === hosted.hostId);
    const name = isRecord(me) && typeof me.name === 'string' ? me.name : '';
    if (!seats[code]) {
      try { if (store.getItem(hostRoomKey(code)) === null) store.setItem(hostRoomKey(code), JSON.stringify(hosted)); } catch { hostRoomKept = false; }
      add(code, { mode: 'host', playerId: hosted.hostId, name, ...fresh });
    }
  }
  if (isRecord(old) && isCode(old.code) && typeof old.playerId === 'string' && old.playerId) {
    const name = typeof old.name === 'string' ? old.name : '';
    // a host seat comes back only with its room, done above
    if (old.mode === 'guest') add(old.code, { mode: 'guest', playerId: old.playerId, name, ...fresh });
    else if (old.mode === undefined && typeof old.token === 'string' && old.token) add(old.code, { token: old.token, playerId: old.playerId, name, ...fresh });
  }
  if (changed && !write(store, seats)) return;
  try {
    store.removeItem(OLD_KEY);
    if (hostRoomKept) store.removeItem(OLD_HOST_KEY);
  } catch {}
}
