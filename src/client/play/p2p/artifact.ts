// Peer-to-peer rooms inside a Claude artifact (its `room` capability).
// Artifact pages can't open WebRTC or WebSockets, but the platform relays
// messages between everyone who has the page open. The host runs the room as
// over PeerJS (net.ts); messages are chunked (4 KiB limit) and guests re-sync
// every few seconds because relayed messages can drop.

import * as Room from '../../../game/room.ts';
import { field, isRecord } from '../../../game/util.ts';
import { go } from '../../nav.ts';
import { page, state } from '../../state.ts';
import { setStatus } from '../../ui/status.ts';
import { toast } from '../../ui/toast.ts';
import { closeNet, currentNet, guestHandle, hostBroadcast, hostHandle, isHostMsg, onlineIds, setNet } from './net.ts';
import type { Room as RoomState } from '../../../game/types.ts';
import type { GuestLink, GuestNet, HostLink, HostLock, HostNet } from './net.ts';

let roomApiP: Promise<ArtifactRoomApi | null> | null = null;
const getRoomApi = () => (roomApiP = roomApiP || (window.claude?.use?.('room') ?? Promise.resolve(null)).catch(() => null));
const roomName = (code: string) => 'gem-' + code.toLowerCase();
const CHUNK = 1800;
// What a failed platform call says went wrong.
const failure = (e: unknown) => field(e, 'code') || field(e, 'message');

function chunkSend(r: ArtifactRoom, topic: string, obj: unknown, to: string) {
  const s = JSON.stringify(obj);
  const id = Math.random().toString(36).slice(2, 9);
  const n = Math.max(1, Math.ceil(s.length / CHUNK));
  for (let i = 0; i < n; i++) r.emit(topic, { to, id, i, n, p: s.slice(i * CHUNK, (i + 1) * CHUNK) }).catch(() => {});
}
function chunkReceiver() {
  const parts = new Map<string, { n: number; got: number; p: string[] }>();
  return (d: unknown): unknown => {
    if (!isRecord(d) || typeof d.id !== 'string' || typeof d.p !== 'string' || typeof d.i !== 'number' || typeof d.n !== 'number' || !(d.n >= 1 && d.n <= 64)) return null;
    let e = parts.get(d.id);
    if (!e) {
      e = { n: d.n, got: 0, p: [] };
      parts.set(d.id, e);
      const oldest = parts.keys().next().value;
      if (parts.size > 40 && oldest !== undefined) parts.delete(oldest);
    }
    if (e.p[d.i] === undefined) { e.p[d.i] = d.p; e.got++; }
    if (e.got < e.n) return null;
    parts.delete(d.id);
    try { return JSON.parse(e.p.join('')); } catch { return null; }
  };
}

// Problems opening the artifact room: home, keeping the seat (it may work later).
function artifactFailed(msg: string) {
  page.closeGame();
  go(null, 'replace');
  toast(msg);
}

export async function openHostRoom(room: RoomState, lock: HostLock) {
  closeNet();
  const me: HostNet = { role: 'host', me: room.hostId, room, peer: null, conns: new Set(), opened: false, rt: null, lock };
  const byPeer = new Map<string, GuestLink>();
  setNet(me);
  setStatus('Opening the room…');
  hostBroadcast();
  const api = await getRoomApi();
  if (currentNet() !== me) return;
  if (!api) return artifactFailed('Online play is not available in this view. Try "Play on this device".');
  let r: ArtifactRoom;
  try { r = await api.join(roomName(room.code)); } catch (e) { return artifactFailed(`Could not open the room (${failure(e)}).`); }
  if (currentNet() !== me) { r.leave(); return; }
  me.rt = r;
  me.opened = true;
  setStatus('');
  r.on('req', (msg) => {
    if (currentNet() !== me || msg.sameTab) return;
    const d = isRecord(msg.data) ? msg.data : {};
    const from = String(d.from || '');
    if (!from) return;
    let conn = byPeer.get(msg.peer);
    if (!conn) {
      const c: GuestLink = { open: true, gemId: null, send: (m) => chunkSend(r, 'view', m, c.gemId || from), close() { c.open = false; } };
      byPeer.set(msg.peer, c);
      conn = c;
    }
    if (d.t === 'sync') {
      if (conn.gemId) conn.send({ t: 'view', view: Room.view(me.room, conn.gemId, onlineIds(me)) });
      else conn.send({ t: 'error', msg: 'Rejoining…' });
      return;
    }
    hostHandle(conn, { ...d, id: from });
  });
  r.onPeers((ch) => {
    if (currentNet() !== me || !ch.left.length) return;
    for (const p of ch.left) {
      const c = byPeer.get(p.peer);
      if (c) me.conns.delete(c);
      byPeer.delete(p.peer);
    }
    hostBroadcast();
  });
}

export async function openGuestRoom() {
  closeNet();
  const s = state.session;
  if (!s || s.mode !== 'guest') return;
  const me: GuestNet = { role: 'guest', rt: null, conn: null, gotAny: false };
  setNet(me);
  setStatus('Connecting to the host…');
  const api = await getRoomApi();
  if (currentNet() !== me) return;
  if (!api) return artifactFailed('Online play is not available in this view.');
  let r: ArtifactRoom;
  try { r = await api.join(roomName(s.code)); } catch (e) { return artifactFailed(`Could not join (${failure(e)}).`); }
  if (currentNet() !== me) { r.leave(); return; }
  me.rt = r;
  const recv = chunkReceiver();
  r.on('view', (msg) => {
    if (currentNet() !== me || field(msg.data, 'to') !== s.playerId) return;
    const obj = recv(msg.data);
    if (!isHostMsg(obj)) return;
    if (obj.t === 'view') me.gotAny = true;
    if (obj.t === 'error' && obj.msg === 'Rejoining…') return hello();
    guestHandle(obj);
  });
  const conn: HostLink = {
    open: true,
    send: (m) => { r.emit('req', { ...m, from: s.playerId }).catch((e) => toast(field(e, 'code') === 'not_permitted'
      ? 'The owner must share this page with you as a Contributor or Editor.' : 'Could not reach the host.')); },
  };
  me.conn = conn;
  const hello = () => conn.send({ t: 'hello', id: s.playerId, name: s.name, token: s.token });
  hello();
  me.retry = setInterval(() => {
    if (currentNet() !== me) return;
    if (!me.gotAny) hello(); else conn.send({ t: 'sync' });
  }, 3000);
  setTimeout(() => { if (currentNet() === me && !me.gotAny) setStatus(`No host answering for ${s.code} yet. Is the host's page open?`); }, 9000);
}
