// The lobby: who sits where, bots, the value chart, Start.

import * as Bots from '../../game/bots/index.ts';
import * as Room from '../../game/room.ts';
import { errorMessage } from '../../game/util.ts';
import { inviteLink } from '../nav.ts';
import { leaveGame, lobby } from '../play/actions.ts';
import { post } from '../play/server.ts';
import { IN_ARTIFACT, page, state, store } from '../state.ts';
import { $, $$, $app, all, byId, confirmClick, enterScreen } from '../ui/dom.ts';
import { displayName, esc, initial } from '../ui/html.ts';
import { ICON } from '../ui/icons.ts';
import { botOptions, botTag, chartPicker } from '../ui/pickers.ts';
import { toast } from '../ui/toast.ts';
import type { SeatView } from '../../game/types.ts';
import type { OnlineView } from '../state.ts';

export const lobbyInfo = (code: string) => `<div class="game-meta"><span class="chip room-chip" title="Room code">Room ${esc(code)}</span></div>`;

// The players are listed clockwise round the table, starting with the host.
// Only the circle matters to the rules (there is no first player; ties go
// clockwise from the last winner), so starting with the host loses nothing
// and gives everyone the same list. Players sitting around one real table
// can match it: the host's row stays first and the host drags the others
// (or moves them with the arrow keys on their grip) into the order they sit.
let seatDrag: { to: number } | null = null; // a drag in progress; room updates are drawn when it ends
/** Forgets a drag in progress (the room is no longer on screen). */
export const resetLobby = () => { seatDrag = null; };
const fromHost = (v: OnlineView) => {
  const h = Math.max(0, v.seats.findIndex((s) => s.id === v.hostId));
  return v.seats.slice(h).concat(v.seats.slice(0, h));
};
/** The lobby on screen: only called while the view is an online room's. */
const lobbyView = () => {
  const view = state.view;
  if (!view || view.local) throw new Error('No room on screen');
  return view;
};

export function renderLobby() {
  if (seatDrag) return;
  const view = lobbyView();
  document.title = `Room ${view.code} · Gem Auction`;
  const isHost = view.hostId === view.me;
  const link = IN_ARTIFACT ? view.code : inviteLink(view.code);
  const ring = fromHost(view);
  const n = ring.length;
  const canMove = isHost && n >= 3;
  const tags = (s: SeatView) => [s.isBot ? botTag(s.bot) : '', s.id === view.hostId ? '<span class="tag gold">host</span>' : '', s.id === view.me ? '<span class="tag you">you</span>' : ''].join('');
  const grip = (s: SeatView) => (s.id === view.hostId ? '<span class="grip-space"></span>'
    : `<button class="grip" data-grip="${esc(s.id)}" aria-label="Move ${esc(displayName(s.name))}: drag, or use the up and down arrow keys" title="Drag to change the seating order">${ICON.grip}</button>`);
  // Who sits either side of you, to check against the real table.
  const mine = ring.findIndex((s) => s.id === view.me);
  const left = ring[(mine + 1) % n], right = ring[(mine + n - 1) % n];
  const sides = `<b>${esc(left.name)}</b> on your left and <b>${esc(right.name)}</b> on your right`;
  const seatNote = n < 3 || ring.filter((s) => !s.isBot).length < 2 ? ''
    : `<p class="muted small seat-note">Sitting around one table? ${isHost ? `Drag the players into the order you sit in. You have ${sides}.` : `You should have ${sides}. The host can change the order.`}</p>`;
  const active = document.activeElement;
  const focused = active instanceof HTMLElement ? active.dataset.grip : null;
  enterScreen(`lobby:${view.code}`);
  $app.innerHTML = `
    <div class="lobby">
      <section class="card lobby-card">
        <h1 class="sr-only">Room ${esc(view.code)}</h1>
        <div class="room-head">
          <div><div class="eyebrow">Room code</div><div class="code"><span aria-hidden="true">${esc(view.code)}</span><span class="sr-only">${[...view.code].join(' ')}</span></div></div>
          <button id="copy" class="${isHost ? 'primary' : ''}">${ICON.copy}<span>${IN_ARTIFACT ? 'Copy code' : 'Copy invite link'}</span></button>
        </div>
        ${isHost ? '<p class="muted">Share the link or add bots. 3 to 5 players.</p>' : ''}
        <div class="section-head"><h2>Players <span class="muted">${n}/5</span></h2><span class="muted small">clockwise</span></div>
        <ol class="seat-list">${ring.map((s, i) => `
          <li class="seat-row" data-seat="${esc(s.id)}">
            <span class="seat-no">${i + 1}</span>
            <span class="avatar ${s.isBot ? 'bot' : ''}">${s.isBot ? ICON.bot : esc(initial(s.name))}</span>
            <span class="seat-who"><b>${esc(displayName(s.name))}</b>${tags(s)}</span>
            ${s.isBot ? '' : `<span class="presence ${s.online ? 'on' : ''}"><span class="label">${s.online ? 'online' : 'offline'}</span></span>`}
            ${isHost && s.id !== view.hostId ? `<button class="small ghost kick" data-kick="${s.id}" aria-label="Remove ${esc(displayName(s.name))}">${ICON.close}<span class="label">Remove</span></button>` : ''}
            ${canMove ? grip(s) : ''}
          </li>`).join('')}
          ${Array.from({ length: Math.max(0, 3 - n) }, (_, i) => `<li class="seat-row empty"><span class="seat-no">${n + i + 1}</span><span class="avatar empty"></span><span class="muted">Empty seat</span></li>`).join('')}
        </ol>
        ${seatNote}
        ${isHost ? `<div class="row"><button id="addBot" ${n >= 5 ? 'disabled' : ''}>${ICON.bot}<span>Add a bot</span></button><select id="botKind" aria-label="Bot level" ${n >= 5 ? 'disabled' : ''}>${botOptions(Bots.known(store.getItem('gemauction.botKind')))}</select><button class="ghost" id="shuffle">Shuffle seats</button></div>` : ''}
        <div class="section-head"><h2>Value chart</h2></div>
        ${chartPicker(view.charts, view.chart, 'chart', isHost)}
        <p class="muted small">Coins per gem with 0 to ${Object.values(view.charts)[0].values.length - 1} of a colour revealed. A is best for a first game.</p>
        <div class="lobby-foot">
          <button class="ghost" id="leave">Leave</button>
          ${isHost ? `<button class="primary big" id="start" ${n < 3 ? 'disabled' : ''}>Start game</button>` : '<span class="waiting"><span class="token wait"><i></i><i></i><i></i></span>Waiting for the host</span>'}
        </div>
        ${n < 3 ? `<div class="hint">Need ${3 - n} more to start.</div>` : ''}
      </section>
    </div>`;
  $('copy').onclick = () => navigator.clipboard.writeText(link).then(() => toast('Copied', 'ok')).catch(() => toast(link, 'ok'));
  $('leave').onclick = () => (state.session?.mode === 'host' ? confirmClick($('leave'), leaveGame, 'Click again to close the room') : leaveGame());
  if (isHost) {
    $('addBot').onclick = () => {
      const kind = byId('botKind', HTMLSelectElement).value;
      store.setItem('gemauction.botKind', kind);
      lobby('addBot', { bot: kind });
    };
    $('shuffle').onclick = () => lobby('shuffleSeats');
    $('start').onclick = () => lobby('start');
    $$('[data-kick]').forEach((b) => (b.onclick = () => lobby('kick', { playerId: b.dataset.kick })));
    all('input[name=chart]', HTMLInputElement).forEach((r) => (r.onchange = () => lobby('chart', { chart: r.value })));
    if (canMove) wireSeats();
  }
  // a redraw while moving someone with the keyboard keeps the focus on them
  const g = focused && all('[data-grip]', HTMLElement, $app).find((x) => x.dataset.grip === focused);
  if (g) g.focus();
}

// Drag (mouse or touch) or arrow keys on a grip move that player among the
// rows under the host's.
const POINTER_ENDS: ('pointerup' | 'pointercancel' | 'lostpointercapture')[] = ['pointerup', 'pointercancel', 'lostpointercapture'];
function wireSeats() {
  const hostId = lobbyView().hostId;
  const list = $app.querySelector('.seat-list');
  if (!list) return;
  const rows = all('.seat-row[data-seat]', HTMLElement, list).filter((r) => r.dataset.seat !== hostId);
  const ids = rows.map((r) => r.dataset.seat ?? '');
  // Shown at place `to` among those rows, a player sits just before the
  // next of them, or before the host (the first row) when last.
  const place = (from: number, to: number) => {
    const order = ids.filter((_, k) => k !== from);
    order.splice(to, 0, ids[from]);
    moveSeat(ids[from], order[to + 1] || lobbyView().hostId);
  };
  rows.forEach((row, from) => {
    const grip = row.querySelector('.grip');
    if (!(grip instanceof HTMLElement)) return;
    grip.onkeydown = (e) => {
      const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      if (from + d >= 0 && from + d < ids.length) place(from, from + d);
    };
    grip.onpointerdown = (e) => {
      if (e.button !== 0 || seatDrag) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const step = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : 0; // one row and the gap
      const y0 = e.clientY;
      const drag = { to: from };
      seatDrag = drag;
      list.classList.add('sorting');
      row.classList.add('dragging');
      const onMove = (ev: PointerEvent) => {
        const dy = Math.max(-from * step, Math.min((rows.length - 1 - from) * step, ev.clientY - y0));
        row.style.transform = `translateY(${dy}px)`;
        const to = step ? from + Math.round(dy / step) : from;
        if (to === drag.to) return;
        drag.to = to;
        // the rows it passed slide over by one to make room; seat numbers
        // stay with the places (the host's row is 1)
        rows.forEach((r, k) => {
          const d = r === row ? to - k : k > from && k <= to ? -1 : k < from && k >= to ? 1 : 0;
          if (r !== row) r.style.transform = d ? `translateY(${d * step}px)` : '';
          const no = r.querySelector('.seat-no');
          if (no) no.textContent = String(k + d + 2);
        });
      };
      const onEnd = (ev: PointerEvent) => {
        grip.removeEventListener('pointermove', onMove);
        for (const t of POINTER_ENDS) grip.removeEventListener(t, onEnd);
        const to = ev.type === 'pointerup' ? drag.to : from;
        const settle = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 120;
        row.classList.add('settling');
        row.style.transform = `translateY(${(to - from) * step}px)`;
        setTimeout(() => {
          seatDrag = null;
          if (!row.isConnected || !state.view || state.view.game) return; // the lobby is gone
          if (to !== from) place(from, to); else renderLobby();
        }, settle);
      };
      grip.addEventListener('pointermove', onMove);
      for (const t of POINTER_ENDS) grip.addEventListener(t, onEnd);
    };
  });
}

// Shows the move at once, then asks the room for it. In a room on the
// server a refused move is taken back (the host's browser runs its own room,
// so there the room's answer is drawn straight away).
function moveSeat(playerId: string, before: string) {
  const prev = lobbyView();
  let seats: SeatView[];
  try { seats = Room.reseat(prev.seats, playerId, before); } catch { return renderLobby(); }
  state.view = { ...prev, seats };
  renderLobby();
  const session = state.session;
  if (!session) return;
  if (session.mode) return lobby('moveSeat', { playerId, before });
  post(`/api/room/${session.code}/lobby`, { token: session.token, op: 'moveSeat', playerId, before }).catch((e) => {
    toast(errorMessage(e));
    if (state.view && state.view.seats === seats) { state.view = prev; page.render(); }
  });
}
