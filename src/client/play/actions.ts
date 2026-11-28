// What the page asks of the game, routed to wherever it runs: this device,
// the server, or the browser that hosts a peer-to-peer room. And leaving.

import * as Seats from '../seats.ts';
import { errorMessage } from '../../game/util.ts';
import { go } from '../nav.ts';
import { page, state, store } from '../state.ts';
import { toast } from '../ui/toast.ts';
import { localAct, localGame } from './local.ts';
import { currentNet, guestSend, hostRequest } from './p2p/net.ts';
import { post } from './server.ts';
import type { Action } from '../../game/types.ts';
import type { LobbyBody, Req } from './p2p/net.ts';

export const act = (action: Action) => (localGame() ? localAct(action) : request({ t: 'act', action }));
export const lobby = (op: string, extra: Omit<LobbyBody, 'op'> = {}) => request({ t: 'lobby', body: { op, ...extra } });

// Requests from this page, routed to wherever the room lives.
export function request(req: Req) {
  const s = state.session;
  if (!s) return;
  if (s.mode === 'host') return hostRequest(req);
  if (s.mode === 'guest') return guestSend(req);
  const room = `/api/room/${s.code}`;
  const failed = (e: unknown) => toast(errorMessage(e));
  if (req.t === 'act') return post(`${room}/action`, { token: s.token, action: req.action }).catch(failed);
  if (req.t === 'lobby') return post(`${room}/lobby`, { token: s.token, ...req.body }).catch(failed);
  return post(`${room}/rematch`, { token: s.token }).catch(failed);
}

// Leaving an online game gives up the seat: mid-game a bot takes it; a
// peer-to-peer host closes the room. The seat is forgotten here first, so
// other tabs showing it go home quietly, then the room is told. The confirm
// click survives table redraws.
let leaveArmedUntil = 0;
export const leaveArmed = () => Date.now() < leaveArmedUntil;
/** The first click on Leave: a second one within 3 s leaves. */
export const armLeave = () => { leaveArmedUntil = Date.now() + 3000; };
export const disarmLeave = () => { leaveArmedUntil = 0; };
export function leaveGame() {
  leaveArmedUntil = 0;
  const s = state.session;
  if (!s) return;
  if (s.joining) return go(null);
  Seats.remove(store, s.code);
  const me = currentNet();
  if (s.mode === 'host') {
    if (me && me.role === 'host') for (const c of me.conns) c.send({ t: 'closed' });
    page.closeGame(300);
  } else if (s.mode === 'guest') {
    if (me && me.role === 'guest' && me.conn && me.conn.open) me.conn.send({ t: 'lobby', body: { op: 'leave' } });
    page.closeGame(300);
  } else {
    page.closeGame();
    post(`/api/room/${s.code}/lobby`, { token: s.token, op: 'leave' }).catch((e) => toast(errorMessage(e)));
  }
  go(null, 'replace');
}
