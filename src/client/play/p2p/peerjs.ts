// Peer-to-peer rooms over WebRTC (PeerJS). A public PeerJS broker is used
// only to find each other; game data goes directly between the browsers.

import * as Seats from '../../seats.ts';
import { field } from '../../../game/util.ts';
import { page, state, store } from '../../state.ts';
import { setStatus } from '../../ui/status.ts';
import { closeNet, currentNet, guestHandle, hostBroadcast, hostHandle, hostRoom, isHostMsg, joinFailed, setNet } from './net.ts';
import type { Room as RoomState } from '../../../game/types.ts';
import type { GuestLink, GuestNet, HostLink, HostLock, HostNet } from './net.ts';
import type { DataConnection, PeerOptions } from 'peerjs';

const PEER_PREFIX = 'gemauction-v1-';
const peerOpts = ((): PeerOptions => {
  const p = new URLSearchParams(location.search).get('peer'); // dev: ?peer=localhost:9000
  if (!p) return { debug: 0 };
  const [host, port] = p.split(':');
  return { host, port: Number(port || 9000), path: '/', secure: false, debug: 0 };
})();

// Heartbeat (PeerJS): a host whose tab is closed says nothing, and its guests'
// connections can stay "open" for minutes. So the host pings every PULSE_MS,
// and a guest that has heard pings from its host reconnects after SILENCE_MS
// without a word (hosts from before this never ping, so are never timed out).
const PULSE_MS = 5000;
const SILENCE_MS = 15000;
const peerGuestLink = (dc: DataConnection): GuestLink => ({ get open() { return dc.open; }, gemId: null, send: (m) => dc.send(m), close: () => dc.close() });

export function openHost(room: RoomState, lock: HostLock) {
  closeNet();
  const me: HostNet = { role: 'host', me: room.hostId, room, peer: null, conns: new Set(), opened: false, lock };
  setNet(me);
  setStatus('Opening the room…');
  const start = () => {
    if (currentNet() !== me) return;
    const peer = new Peer(PEER_PREFIX + me.room.code, peerOpts);
    me.peer = peer;
    peer.on('open', () => { me.opened = true; setStatus(''); });
    peer.on('connection', (dc) => {
      const conn = peerGuestLink(dc);
      dc.on('data', (msg) => currentNet() === me && hostHandle(conn, msg));
      dc.on('close', () => {
        if (currentNet() !== me) return;
        me.conns.delete(conn);
        hostBroadcast();
      });
      dc.on('error', () => {});
    });
    peer.on('disconnected', () => {
      if (currentNet() !== me || peer.destroyed) return;
      setStatus('Reconnecting…');
      setTimeout(() => currentNet() === me && !peer.destroyed && peer.reconnect(), 1500);
    });
    peer.on('error', (e) => {
      if (currentNet() !== me) return;
      if (e.type === 'unavailable-id') {
        peer.destroy();
        if (!me.opened && !me.room.game && me.room.seats.length === 1) {
          // a brand-new room whose code another room has: start again with another code
          const { code, seats } = me.room;
          page.closeGame();
          Seats.remove(store, code);
          hostRoom(seats[0].name, 'replace');
        } else {
          setStatus('Reopening the room…'); // the old connection is still being released
          setTimeout(start, 3000);
        }
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        setStatus('Connection problem, retrying…');
        setTimeout(() => { if (currentNet() === me && peer.disconnected && !peer.destroyed) peer.reconnect(); }, 3000);
      } else console.warn('peer error', e.type, e);
    });
  };
  start();
  me.pulse = setInterval(() => { if (currentNet() === me) for (const c of me.conns) if (c.open) c.send({ t: 'ping' }); }, PULSE_MS);
  hostBroadcast();
}

export function openGuest() {
  closeNet();
  const s = state.session;
  if (!s || s.mode !== 'guest') return;
  const me: GuestNet = { role: 'guest', peer: null, conn: null };
  setNet(me);
  setStatus('Connecting to the host…');
  const peer = new Peer(peerOpts);
  me.peer = peer;
  let current: DataConnection | null = null;
  let heard = 0; // when the host last sent anything
  let pulses = false; // this host sends a heartbeat
  me.watch = setInterval(() => {
    if (currentNet() !== me || !current || !current.open || !pulses || Date.now() - heard < SILENCE_MS) return;
    pulses = false;
    current.close(); // the host went without a word: 'close' reconnects
  }, PULSE_MS);
  const connect = () => {
    if (currentNet() !== me || peer.destroyed) return;
    clearTimeout(me.retry);
    const dc = peer.connect(PEER_PREFIX + s.code, { reliable: true });
    const conn: HostLink = { get open() { return dc.open; }, send: (m) => dc.send(m) };
    me.conn = conn;
    current = dc;
    pulses = false;
    dc.on('open', () => { setStatus(''); conn.send({ t: 'hello', id: s.playerId, name: s.name, token: s.token }); });
    dc.on('data', (msg) => {
      if (currentNet() !== me || me.conn !== conn) return;
      heard = Date.now();
      if (field(msg, 't') === 'ping') pulses = true;
      else if (isHostMsg(msg)) guestHandle(msg);
    });
    dc.on('close', () => {
      if (currentNet() !== me || me.conn !== conn) return;
      setStatus('Lost the host, reconnecting…');
      me.retry = setTimeout(connect, 2000);
    });
  };
  peer.on('open', connect);
  peer.on('disconnected', () => setTimeout(() => currentNet() === me && !peer.destroyed && peer.reconnect(), 1500));
  peer.on('error', (e) => {
    if (currentNet() !== me) return;
    if (e.type === 'peer-unavailable') {
      if (s.joining && !state.view) return joinFailed('Room not found. Check the code; the host must keep the game open.', false);
      // a seat we hold: the host may be back later
      setStatus(state.view ? 'Host unreachable, retrying…' : 'Waiting for the host to open the room…');
      me.retry = setTimeout(connect, 3000);
    } else {
      setStatus('Connection problem, retrying…');
      me.retry = setTimeout(() => (peer.disconnected ? peer.reconnect() : connect()), 3000);
    }
  });
}
