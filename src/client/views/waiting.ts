// Screens shown while a room is not on screen yet.

import { go } from '../nav.ts';
import { resetPacing } from '../pacing.ts';
import { takeOverHosting } from '../play/p2p/rooms.ts';
import { $, $app, $roomInfo, enterScreen } from '../ui/dom.ts';
import { esc } from '../ui/html.ts';
import { rulesIfOpen, rulesTool, wireRules } from './rules.ts';

// Connecting to a room. Cancel goes home; a seat this browser holds stays in Your games.
export function renderConnecting(code: string) {
  resetPacing();
  document.title = `Room ${code} · Gem Auction`;
  $roomInfo.innerHTML = '';
  enterScreen(`connecting:${code}`);
  $app.innerHTML = `<div class="connecting"><span class="token wait"><i></i><i></i><i></i></span><span>Connecting to room ${esc(code)}…</span><button class="small ghost" id="cancelConn">Cancel</button></div>`;
  $('cancelConn').onclick = () => go(null);
}

// A room this browser hosts, open in another tab that runs it (see play/p2p/rooms.ts).
export function renderHostedElsewhere(code: string, asked: boolean) {
  resetPacing();
  document.title = `Room ${code} · Gem Auction`;
  $roomInfo.innerHTML = rulesTool();
  enterScreen(`elsewhere:${code}`);
  $app.innerHTML = `
    <div class="invite-page">
      <section class="card invite-card">
        <h1>Room <span class="code-inline">${esc(code)}</span> is open in another tab</h1>
        <p class="muted">You host this room, and only one tab can run it. Play in that tab, or move the room here: the other tab will stop.</p>
        <button class="primary wide" id="takeOver" ${asked ? 'disabled' : ''}>${asked ? 'Moving the room here…' : 'Host it here instead'}</button>
      </section>
      <button class="link muted" id="homeLink">Back to your games</button>
    </div>
    ${rulesIfOpen()}`;
  wireRules();
  $('takeOver').onclick = takeOverHosting;
  $('homeLink').onclick = () => go(null);
}
