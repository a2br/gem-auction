// The home page: your name, New game, join with a code, and every game this
// browser can go back to.

import * as Room from '../../game/room.ts';
import * as Seats from '../seats.ts';
import { field, isRecord } from '../../game/util.ts';
import { addressFor, go, goHome, playable, seatFor, setPlace, tab } from '../nav.ts';
import { LOCAL_KEY, savedLocalGame } from '../play/local.ts';
import { hostRoom, savedHostRoom } from '../play/p2p/net.ts';
import { joinRoom } from '../play/p2p/rooms.ts';
import { busy, noticeBuild, post, takeServerSeat } from '../play/server.ts';
import { IN_ARTIFACT, page, STATIC, store } from '../state.ts';
import { heroGems } from '../ui/cards.ts';
import { $, $app, $roomInfo, all, byId, confirmClick, enterScreen, sameTabClick } from '../ui/dom.ts';
import { esc, list, whoPlays } from '../ui/html.ts';
import { ICON } from '../ui/icons.ts';
import { toast } from '../ui/toast.ts';
import { renderDeviceSetup } from './device-setup.ts';
import { renderInvite } from './invite.ts';
import { howSteps, rulesIfOpen, rulesTool, wireRules } from './rules.ts';
import { renderWatchSetup } from './watch-setup.ts';
import type { RoomSummary } from '../../game/types.ts';
import type { Seat } from '../seats.ts';

// Your games.
// Every game this browser can go back to: the one on this device first, then
// each online room it holds a seat in, most recently opened first, with how
// far the game is and whether it waits for you. Rooms on the server are asked
// about when the list shows and every 20 s (POST /api/seats; a room the
// server says is gone is dropped); a room this browser hosts is read from its
// save; a room another browser hosts shows what this player last saw of it.
// Other tabs' changes come in through the `storage` event.
interface GameEntry { code: string; seat: Seat; summary: RoomSummary | null }
function gameEntries(): GameEntry[] {
  return Seats.list(Seats.read(store)).filter(([, seat]) => playable(seat)).map(([code, seat]) => ({ code, seat, summary: seat.mode === 'host' ? hostedSummary(code, seat.playerId) : seat.last ?? null }));
}
function hostedSummary(code: string, me: string) {
  const room = savedHostRoom(code);
  try { return room ? Room.summary(Room.view(room, me, [])) : null; } catch { return null; } // a save the rules can't read
}
function gameRow(e: GameEntry) {
  const sum = e.summary;
  const turn = !!sum && sum.yourMove;
  const state = !sum ? (e.seat.mode === undefined ? 'Online' : 'Peer-to-peer') : sum.state === 'lobby' ? 'In the lobby'
    : sum.state === 'over' ? `Finished${sum.won ? ' · you won' : ''}` : `Round ${sum.round}`;
  // Forgetting gives up the seat without telling the room, which would leave
  // the others waiting for this player, so it is offered for finished games,
  // and for rooms another browser hosts: those can't be checked from here and
  // may be gone for good (if the host is still there, it is as if this
  // player had closed the page). Otherwise: Resume, then Leave.
  const forget = (sum && sum.state === 'over') || e.seat.mode === 'guest';
  const tags = `${turn ? '<span class="tag gold">Your move</span>' : ''}${e.seat.mode === 'host' ? '<span class="tag" title="This browser runs the room: the others can play while one of your tabs has it open">you host</span>' : ''}`;
  return `<li class="game-row ${turn ? 'turn' : ''}">
    <span class="chip game-code" aria-label="Room ${[...e.code].join(' ')}">${e.code}</span>
    <div class="game-text">
      <div class="game-state">${state ? `<b>${state}</b>` : ''}${tags}</div>
      ${sum ? `<div class="game-who">${whoPlays(sum.players)}</div>` : ''}
    </div>
    <div class="game-actions">
      ${forget ? `<button class="small ghost" data-forget="${e.code}">Forget</button>` : ''}
      <a class="btn small ${turn ? 'primary' : ''}" href="${esc(addressFor(e.code))}" data-resume="${e.code}">Resume</a>
    </div>
  </li>`;
}
export function renderGames() {
  const el = document.getElementById('yourGames');
  if (!el) return;
  const entries = gameEntries();
  const resume = savedLocalGame();
  el.hidden = !entries.length && !resume;
  const create = document.getElementById('create');
  if (create) create.classList.toggle('primary', el.hidden);
  if (el.hidden) { el.innerHTML = ''; return; }
  el.innerHTML = `<h2 class="games-title" id="gamesTitle">Your games</h2>
    <ul class="games">
      ${resume ? `<li class="game-row local">
        <span class="chip game-code device" title="On this device">${ICON.device}</span>
        <div class="game-text"><div class="game-state"><b>On this device${resume.round ? ` · round ${resume.round}` : ''}</b></div><div class="game-who">${resume.who}</div></div>
        <div class="game-actions"><button class="small ghost" id="discardLocal">Discard</button><button class="small primary" id="resumeLocal">Continue</button></div>
      </li>` : ''}
      ${entries.map(gameRow).join('')}
    </ul>`;
  if (resume) {
    $('resumeLocal').onclick = () => { setPlace({ room: null, screen: 'local' }, 'push'); page.route(); };
    const d = $('discardLocal');
    d.onclick = () => confirmClick(d, () => { store.removeItem(LOCAL_KEY); renderGames(); }, 'Really discard?');
  }
  for (const a of all('[data-resume]', HTMLAnchorElement, el)) {
    const code = a.dataset.resume;
    if (Seats.isCode(code)) a.onclick = sameTabClick(() => go(code));
  }
  for (const b of all('[data-forget]', HTMLButtonElement, el)) {
    const code = b.dataset.forget;
    if (Seats.isCode(code)) b.onclick = () => confirmClick(b, () => { Seats.remove(store, code); renderGames(); }, 'Really forget?');
  }
}

let gamesTimer: number | undefined;
let gamesAskedAt = -Infinity;
// Asks the server how its rooms are doing, then redraws the list.
export async function refreshGames() {
  if (STATIC || performance.now() - gamesAskedAt < 3000) return;
  const asked = Seats.list(Seats.read(store)).flatMap(([code, s]) => (s.mode === undefined ? [{ code, token: s.token }] : []));
  if (!asked.length) return;
  gamesAskedAt = performance.now();
  let data: unknown = null;
  try {
    const r = await fetch('/api/seats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seats: asked }) });
    if (r.ok) data = await r.json();
  } catch {}
  const answers = field(data, 'seats');
  if (!isRecord(answers)) return;
  noticeBuild(field(data, 'build'));
  const gone: { code: string; token: string; why: string }[] = [];
  for (const a of asked) {
    const answer = answers[a.code];
    const summary = Seats.parseSummary(field(answer, 'summary'));
    const why = field(answer, 'gone');
    if (summary) Seats.update(store, a.code, { last: summary });
    else if (why === 'room' || why === 'seat') gone.push({ ...a, why });
  }
  const dropped = Seats.prune(store, gone);
  const one = dropped.length === 1 ? gone.find((g) => g.code === dropped[0]) : null;
  if (one) toast(one.why === 'room' ? `Room ${one.code} no longer exists.` : `You were removed from room ${one.code}.`, 'ok');
  else if (dropped.length) toast(`${list(dropped)} are no longer in your games.`, 'ok');
  renderGames();
}
function pollGames() {
  clearTimeout(gamesTimer);
  if (!document.getElementById('yourGames')) return;
  if (!document.hidden) refreshGames();
  gamesTimer = setTimeout(pollGames, 20000);
}

// One path through the page: your name, then New game, which opens a room
// where you invite friends or add bots (the lobby). Joining with a code is
// the quiet second option. Playing on one shared device has its own setup
// screen (/device, so the browser's Back button returns home), and an
// unfinished game on this device comes first when there is one. The home
// page's address also shows an invite (/CODE) and the setups (/device, /watch).
export function renderHome() {
  document.title = 'Gem Auction';
  $roomInfo.innerHTML = rulesTool();
  if (tab.room) return renderInvite(tab.room);
  if (tab.screen === 'device') return renderDeviceSetup();
  if (tab.screen === 'watch') return renderWatchSetup();
  const savedName = store.getItem('gemauction.name') || '';
  const next = IN_ARTIFACT ? 'Next, share the room code with friends or add bots.' : 'Next, invite friends with a link or add bots.';
  const artifactNote = IN_ARTIFACT ? '<p class="muted small start-note">Everyone must be signed in to Claude, and the owner shares this page with the others as Contributor (Share button).</p>' : '';
  enterScreen('home');
  $app.innerHTML = `
    <div class="home">
      <div class="home-top">
      <section class="hero">
        ${heroGems()}
        <h1>Gem Auction</h1>
        <p class="lede">A sealed-bid auction card game for 3 to 5 players.</p>
        <p class="hero-more">Play online with friends or pass one device around. Bots fill any empty seat.</p>
      </section>
      <div class="start">
        <section class="card games-card" id="yourGames" aria-labelledby="gamesTitle" hidden></section>
        <section class="card start-card">
          <label class="field"><span class="field-label">Your name</span><input id="name" maxlength="20" value="${esc(savedName)}" autocomplete="nickname" placeholder="e.g. Mia"></label>
          <div class="start-go">
            <button class="primary wide big" id="create">New game</button>
            <p class="muted small">${next}</p>
          </div>
          <div class="or"><span>or join with a code</span></div>
          <div class="join-row"><input id="code" class="code-input" placeholder="CODE" maxlength="4" aria-label="Room code" autocapitalize="characters" autocomplete="off" spellcheck="false"><button id="join">Join</button></div>
          ${artifactNote}
        </section>
        <button class="device-link" id="toDevice" aria-labelledby="deviceTitle" aria-describedby="deviceSub">
          <span class="play-icon">${ICON.device}</span>
          <span class="device-text"><b id="deviceTitle">Play on this device</b><span class="muted" id="deviceSub">Pass it around for the secret moves</span></span>
          <span class="device-arrow">${ICON.arrow}</span>
        </button>
        <button class="device-link" id="toWatch" aria-labelledby="watchTitle" aria-describedby="watchSub">
          <span class="play-icon">${ICON.bot}</span>
          <span class="device-text"><b id="watchTitle">Watch bots play</b><span class="muted" id="watchSub">Every hand face up, then the replay</span></span>
          <span class="device-arrow">${ICON.arrow}</span>
        </button>
      </div>
      </div>
      <section class="how" aria-labelledby="howTitle">
        <div class="how-head"><h2 id="howTitle">How to play</h2></div>
        ${howSteps()}
        <div class="how-foot"><button class="ghost" id="rulesBtn2">Full rules</button></div>
      </section>
    </div>
    ${rulesIfOpen()}`;
  renderGames();
  pollGames();
  wireRules();
  const $name = byId('name', HTMLInputElement);
  // Kept as you type, so it carries over to the one-device setup.
  $name.oninput = () => store.setItem('gemauction.name', $name.value.trim());
  const name = () => { const n = $name.value.trim(); store.setItem('gemauction.name', n); return n; };
  $('toDevice').onclick = () => goHome('device');
  $('toWatch').onclick = () => goHome('watch');
  const $create = byId('create', HTMLButtonElement);
  $create.onclick = () => {
    if (STATIC) return hostRoom(name());
    busy($create, async () => { const n = name(); takeServerSeat(await post('/api/create', { name: n }), n); });
  };
  const $code = byId('code', HTMLInputElement);
  const $join = byId('join', HTMLButtonElement);
  const join = () => {
    const code = $code.value.trim().toUpperCase();
    if (STATIC || seatFor(code)) return joinRoom(code, name()); // a seat there already: resumed
    busy($join, async () => { const n = name(); takeServerSeat(await post('/api/join', { code, name: n }), n); });
  };
  $join.onclick = join;
  $code.onkeydown = (e) => { if (e.key === 'Enter') join(); };
}
