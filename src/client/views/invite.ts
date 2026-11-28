// An invite link: the page for joining that room.

import { go, seatFor } from '../nav.ts';
import { joinRoom } from '../play/p2p/rooms.ts';
import { busy, post, takeServerSeat } from '../play/server.ts';
import { STATIC, store } from '../state.ts';
import { heroGems } from '../ui/cards.ts';
import { $, $app, $roomInfo, byId, enterScreen } from '../ui/dom.ts';
import { displayName, esc } from '../ui/html.ts';
import { rulesIfOpen, rulesTool, wireRules } from './rules.ts';
import type { RoomInfo } from '../../game/types.ts';

// An invite link (?room=CODE): one thing to do, join. The room's host and
// player count come from the server when there is one.
export function renderInvite(code: string) {
  document.title = `Join room ${code} · Gem Auction`;
  $roomInfo.innerHTML = rulesTool();
  enterScreen(`invite:${code}`);
  $app.innerHTML = `
    <div class="invite-page">
      <section class="card invite-card">
        ${heroGems()}
        <h1 id="inviteTitle">Join room <span class="code-inline">${esc(code)}</span></h1>
        <p class="muted" id="inviteSub">Gem Auction</p>
        <div class="invite-form" id="inviteForm">
          <label class="field"><span class="field-label">Your name</span><input id="name" maxlength="20" value="${esc(store.getItem('gemauction.name') || '')}" autocomplete="nickname" placeholder="e.g. Mia"></label>
          <button class="primary wide big" id="join">Join</button>
        </div>
        <button class="link" id="rulesBtn2">How to play</button>
      </section>
      <button class="link muted" id="homeLink">Start a different game</button>
    </div>
    ${rulesIfOpen()}`;
  wireRules();
  const $name = byId('name', HTMLInputElement);
  if (!$name.value) $name.focus();
  const $join = byId('join', HTMLButtonElement);
  const join = () => {
    const name = $name.value.trim();
    store.setItem('gemauction.name', name);
    if (STATIC || seatFor(code)) return joinRoom(code, name); // a seat there already: resumed
    busy($join, async () => takeServerSeat(await post('/api/join', { code, name }), name));
  };
  $join.onclick = join;
  $name.onkeydown = (e) => { if (e.key === 'Enter') join(); };
  $('homeLink').onclick = () => go(null);
  if (STATIC) return;
  fetch(`/api/room/${code}/info`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((info: RoomInfo) => {
    const title = document.getElementById('inviteTitle');
    if (!title) return;
    if (info.host) title.innerHTML = `Join ${esc(displayName(info.host))}’s game`;
    $('inviteSub').textContent = `Room ${info.code} · ${info.players} of 5 seats taken`;
    const stop = info.started ? 'This game has already started.' : info.full ? 'This room is full.' : '';
    if (stop) $('inviteForm').innerHTML = `<p class="hint">${stop}</p>`;
  }).catch((status) => {
    const form = document.getElementById('inviteForm');
    if (status === 404 && form) form.innerHTML = '<p class="hint">This room no longer exists.</p>';
  });
}
