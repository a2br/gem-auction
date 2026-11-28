// Rooms between browsers (peer to peer), whichever way they are linked
// (peerjs.ts, artifact.ts): the host's side and the guests'.
//
// One browser hosts: it runs the room (rules, bots) and sends every guest only
// their own view. Guests send requests. A public PeerJS broker is used only to
// find each other; game data goes directly between the browsers.
//
// Identity: each seat has its own random id, made when the seat is taken and
// kept with it (seats.ts), rather than one id for the browser. Seats in
// different rooms then share nothing a host could link, a seat is resumed
// from its own entry like a server seat, and a guest sends a secret token with
// its id, since ids are public (room.ts join). Seats saved before this keep
// the browser-wide id they were taken with.

import * as Room from '../../../game/room.ts';
import * as Seats from '../../seats.ts';
import { errorMessage, field, isRecord } from '../../../game/util.ts';
import { dropRoom, go, noteSummary } from '../../nav.ts';
import { lag } from '../../pacing.ts';
import { page, state, store } from '../../state.ts';
import { setStatus } from '../../ui/status.ts';
import { toast } from '../../ui/toast.ts';
import type { Action, Room as RoomState, RoomView } from '../../../game/types.ts';
import type { Peer as PeerInstance } from 'peerjs';

export const newPlayerId = () => 'p-' + Seats.randomId(9);

// Messages between the host's browser and the guests' (PeerJS or the artifact relay).
type HostMsg = { t: 'view'; view: RoomView } | { t: 'error'; msg: string; fatal?: boolean } | { t: 'kicked' } | { t: 'left' } | { t: 'closed' } | { t: 'ping' };
export interface LobbyBody { op: string; bot?: string; playerId?: string; chart?: string; before?: string }
/** What this page asks of the room, wherever the room lives. */
export type Req = { t: 'lobby'; body: LobbyBody } | { t: 'act'; action: Action } | { t: 'rematch' };
type GuestMsg = Req | { t: 'hello'; id: string; name: string; token?: string } | { t: 'sync' };
/** A message from the host. The host runs this same code and is trusted: only the kind of message is checked. */
export const isHostMsg = (m: unknown): m is HostMsg => {
  const t = field(m, 't');
  return t === 'view' ? isRecord(field(m, 'view')) : t === 'error' ? typeof field(m, 'msg') === 'string' : t === 'kicked' || t === 'left' || t === 'closed' || t === 'ping';
};

/** The host's end of a connection to one guest's tab (gemId: its seat, once it said hello). */
export interface GuestLink { open: boolean; gemId: string | null; send(msg: HostMsg): void; close(): void }
/** A guest's end of its connection to the host. */
export interface HostLink { open: boolean; send(msg: GuestMsg): void }
// The host's connections: a seat may have several (one per tab it is open in).
export interface HostNet { role: 'host'; me: string; room: RoomState; peer: PeerInstance | null; conns: Set<GuestLink>; timer?: number; pulse?: number; opened: boolean; rt?: ArtifactRoom | null; lock: HostLock }
export interface GuestNet { role: 'guest'; peer?: PeerInstance | null; rt?: ArtifactRoom | null; conn: HostLink | null; retry?: number; watch?: number; gotAny?: boolean }
let net: HostNet | GuestNet | null = null;
/** This tab's end of the room it hosts or has joined (null: none). */
export const currentNet = () => net;
/** Makes `n` this tab's link (the transports call it once they have closed the old one). */
export function setNet(n: HostNet | GuestNet) { net = n; }
/** A room's Web Lock, held by the one tab that runs the room (rooms.ts). */
export interface HostLock { release(): void }

const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
/** Who is online in a room this browser hosts: the host and every guest with a tab connected. */
export const onlineIds = (me: HostNet) => [me.me, ...[...me.conns].flatMap((c) => (c.gemId ? [c.gemId] : []))];
/** The room this browser hosts, as last saved (null if missing or unreadable). */
export function savedHostRoom(code: string): RoomState | null {
  try {
    const r: unknown = JSON.parse(store.getItem(Seats.hostRoomKey(code)) || 'null');
    return isRoomState(r) && r.code === code ? r : null;
  } catch { return null; }
}
// Our own save: its shape was checked when it was made, so only the outline is checked here.
const isRoomState = (r: unknown): r is RoomState => isRecord(r) && typeof r.code === 'string' && typeof r.hostId === 'string' && Array.isArray(r.seats);

export function hostRoom(name: string, how: 'push' | 'replace' = 'push') {
  try {
    let code = newCode();
    while (Seats.get(store, code)) code = newCode();
    const room = Room.createRoom(code, { id: newPlayerId(), name });
    store.setItem(Seats.hostRoomKey(code), JSON.stringify(room));
    const now = Date.now();
    Seats.put(store, code, { mode: 'host', playerId: room.hostId, name: room.seats[0].name, joinedAt: now, lastSeen: now });
    go(code, how);
  } catch (e) { toast(errorMessage(e)); }
}

/** A message from a guest: anything, checked by the room. */
export function hostHandle(conn: GuestLink, msg: unknown) {
  const me = net;
  if (!me || me.role !== 'host') return;
  const r = me.room;
  const t = field(msg, 't');
  try {
    if (t === 'hello') {
      const seat = Room.join(r, { id: String(field(msg, 'id')), name: field(msg, 'name'), token: field(msg, 'token') });
      me.conns.add(conn);
      conn.gemId = seat.id;
    } else {
      const id = conn.gemId;
      if (!id) throw new Room.RoomError('Not joined.');
      if (t === 'lobby') Room.lobbyOp(r, id, field(msg, 'body') || {});
      else if (t === 'act') Room.act(r, id, field(msg, 'action'));
      else if (t === 'rematch') Room.rematch(r, id);
      if (t === 'lobby' && field(field(msg, 'body'), 'op') === 'leave') {
        // every tab of that seat is done (mid-game a bot plays it now)
        for (const c of me.conns) if (c.gemId === id) { c.send({ t: 'left' }); me.conns.delete(c); }
      }
    }
  } catch (e) {
    conn.send({ t: 'error', msg: errorMessage(e), fatal: t === 'hello' });
    if (!(e instanceof Room.RoomError)) console.error(e);
  }
  hostBroadcast();
}

export function hostRequest(req: Req) {
  if (!net || net.role !== 'host') return;
  try {
    if (req.t === 'lobby') Room.lobbyOp(net.room, net.me, req.body);
    else if (req.t === 'act') Room.act(net.room, net.me, req.action);
    else Room.rematch(net.room, net.me);
  } catch (e) { toast(errorMessage(e)); }
  hostBroadcast();
}

export function hostBroadcast() {
  const me = net;
  if (!me || me.role !== 'host') return;
  const r = me.room;
  for (const c of me.conns) {
    if (!c.gemId) continue;
    const seat = r.seats.find((s) => s.id === c.gemId);
    if (seat && !seat.isBot) continue;
    try { c.send(seat ? { t: 'left' } : { t: 'kicked' }); } catch {}
    me.conns.delete(c);
  }
  const online = onlineIds(me);
  for (const c of me.conns) if (c.open && c.gemId) c.send({ t: 'view', view: Room.view(r, c.gemId, online) });
  // saved while the seat is kept (it may have just been forgotten in another tab)
  if (Seats.get(store, r.code)) { try { store.setItem(Seats.hostRoomKey(r.code), JSON.stringify(r)); } catch {} }
  state.view = Room.view(r, me.me, online);
  page.render();
  const botId = !me.timer && Room.nextBot(r);
  if (botId) {
    const delay = (r.game?.phase === 'bidding' ? 400 + Math.random() * 600 : 900 + Math.random() * 700) + lag();
    me.timer = setTimeout(() => {
      me.timer = undefined;
      if (net !== me) return;
      const b = Room.nextBot(me.room);
      if (b) { try { Room.botMove(me.room, b); } catch (e) { console.error(e); } }
      hostBroadcast();
    }, delay);
  }
}

// A join the host refused, or a room that isn't there.
export function joinFailed(msg: string, roomExists: boolean) {
  page.closeGame();
  if (roomExists) page.route(); else go(null, 'replace');
  toast(msg);
}

export function guestHandle(msg: HostMsg) {
  const s = state.session;
  if (!s || s.mode !== 'guest' || msg.t === 'ping') return;
  if (msg.t === 'view') {
    state.view = msg.view;
    setStatus('');
    if (s.joining) {
      s.joining = false; // let in: keep the seat
      Seats.put(store, s.code, { mode: 'guest', playerId: s.playerId, token: s.token, name: s.name, joinedAt: s.joinedAt, lastSeen: s.lastSeen });
    }
    noteSummary(s, msg.view);
    page.render();
  } else if (msg.t === 'error') {
    if (!msg.fatal) toast(msg.msg);
    else if (s.joining) joinFailed(msg.msg, true);
    else dropRoom(s.code, msg.msg); // the host no longer knows this seat
  } else if (msg.t === 'kicked') dropRoom(s.code, 'You were removed from the room.');
  else if (msg.t === 'left') dropRoom(s.code);
  else dropRoom(s.code, `The host closed room ${s.code}.`);
}

export function guestSend(msg: GuestMsg) {
  if (!net || net.role !== 'guest' || !net.conn || !net.conn.open) return toast('Not connected to the host yet.');
  net.conn.send(msg);
}

// linger: leave the connections open that long, so a last message gets out.
export function closeNet(linger = 0) {
  const n = net;
  if (!n) return;
  net = null;
  if (n.role === 'host') { clearTimeout(n.timer); clearInterval(n.pulse); n.lock.release(); } else { clearTimeout(n.retry); clearInterval(n.retry); clearInterval(n.watch); }
  const close = () => {
    try { if (n.peer) n.peer.destroy(); } catch {}
    try { if (n.rt) n.rt.leave(); } catch {}
  };
  if (linger) setTimeout(close, linger); else close();
}
