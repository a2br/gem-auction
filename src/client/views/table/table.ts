// The game table: opponents along the top (clockwise from your left, left to
// right), the auction in the middle with missions on its left and the value
// board on its right, and your own area (what to do now, coins, secret hand,
// collection) in the dock along the bottom. On phones everything stacks and
// the dock sticks to the bottom of the screen; on a phone held sideways the
// dock stands beside the table (style.css, "phones held sideways").

import * as Config from '../../../game/config.ts';
import * as Engine from '../../../game/engine.ts';
import { cycleSpeed, showingGame, speed, speedLabel } from '../../pacing.ts';
import { act, armLeave, leaveArmed, leaveGame, request } from '../../play/actions.ts';
import { endCatchUp, follow, localStep, playing, quitLocal, renderLocal, setPaused, skipToEnd, startLocal, watching } from '../../play/local.ts';
import { page, state } from '../../state.ts';
import { boardHtml } from '../../ui/board.ts';
import { deck, gem, gemCard, lotCard, lotHelp, missionCard, stakeSlots } from '../../ui/cards.ts';
import { $, $$, $app, $roomInfo, confirmClick, enterScreen } from '../../ui/dom.ts';
import { displayName, esc } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import { rulesIfOpen, wireRules } from '../rules.ts';
import { keysModal, keysShown, wireKeys } from '../shortcuts.ts';
import { dock, resetBid, setBidDraft, stepBid, takeBidFocus, touchBid } from './dock.ts';
import { openReplay, showReplay } from './replay.ts';
import { resultsModal } from './results.ts';
import { reviewOf } from './review.ts';
import { pl, seat } from './seat.ts';
import { firstBar, setTips, tipsShown } from './tips.ts';
import type { Gem, Lot, PlayerView, Rps, View } from '../../../game/types.ts';
import type { AnyView, GameView, Spot } from '../../state.ts';

let drawerOpen = false;

function stage(g: View, onAuction: Lot | null, helpable: boolean) {
  const n = g.players.length;
  const inBids = g.players.filter((p) => p.hasBid).length;
  const treasure = !!onAuction && onAuction.kind === 'treasure';
  const stake = stakeSlots(g, onAuction);
  const label = (i: number) => (i === 0 ? '1st' : '2nd');
  const status = g.phase === 'bidding'
    ? `<span class="bid-count" title="${inBids} of ${n} sealed bids in"><span class="pips">${g.players.map((p) => `<i class="${p.hasBid ? 'on' : ''}"></i>`).join('')}</span>${inBids}/${n} bids</span>`
    : g.phase === 'rps' ? '<span class="bid-count hot">Tie</span>' : '';
  return `<section class="zone stage" data-k="market" aria-label="Auction">
    <div class="zone-head"><h3>${g.phase === 'over' ? 'Game over' : 'Auction'}</h3>${status}</div>
    <div class="stage-row" data-k="mid">
      ${deck(g.auctionDeckCount, 'aucback', 'Auction deck', 'aucdeck')}
      <div class="lot-slot ${g.phase === 'bidding' ? 'live' : ''}">
        <div class="lot-wrap">${lotCard(onAuction, 'lg', 'data-k="lot"', helpable)}
          ${helpable ? `<div class="lot-explain ${lotHelpRound === g.round ? '' : 'hidden'}" id="lotExplain" role="dialog" aria-label="What this card does">${lotHelp(onAuction)}<button class="small" id="lotExplainClose">Got it</button></div>` : ''}
        </div>
      </div>
      <div class="stage-arrow ${treasure ? '' : 'off'}" aria-hidden="true">${ICON.arrow}</div>
      <div class="offer ${treasure ? '' : 'idle'}" aria-label="Gem offer">
        ${[0, 1].map((i) => `<div class="offer-slot ${stake.includes(i) ? 'stake' : ''}">${gemCard(g.gemOffer[i], 'lg', `data-k="offer:${i}"`)}<span class="slot-label">${label(i)}</span></div>`).join('')}
      </div>
      ${deck(g.gemDeckCount, 'gemback', 'Gem deck', 'gemdeck')}
    </div>
    ${lastLine(g)}
  </section>`;
}

function lastLine(g: View) {
  const la = g.lastAuction;
  if (!la) return '<div class="last" data-k="last"></div>';
  const name = esc(displayName(pl(g, la.winner).name));
  const what = la.lot.kind === 'treasure' ? la.taken.map((x) => gem(x)).join('') || 'nothing' : la.lot.kind === 'loan' ? `the loan of ${la.lot.amount}` : `the investment +${la.lot.amount}`;
  return `<div class="last" data-k="last" title="${la.round === g.round ? 'This round' : 'Last round'}"><span>${name} won ${what} for <b class="num">${la.bid}</b>${la.revealed ? ` · revealed ${gem(la.revealed)}` : ''}</span></div>`;
}

function valueBoard(g: View, me: PlayerView, canReveal: boolean) {
  const aim = canReveal && me.hand ? new Set(me.hand) : null;
  return `<section class="zone values ${canReveal ? 'target' : ''}" aria-label="Value board">
    <div class="zone-head"><h3>Values</h3><span class="chart-tag" title="Value chart ${esc(g.chart.id)}: ${g.chart.values.join(', ')} coins per gem with 0 to ${g.chart.values.length - 1} revealed">Chart ${esc(g.chart.id)} · ${esc(g.chart.name)}</span></div>
    ${boardHtml(g.chart, g.gemTypes, g.valueDisplay, { aim })}
    <p class="zone-note tip">Each revealed gem moves its colour one step, and one column right on the chart below; the number under the last step is its value now. All hands are revealed at the end.</p>
  </section>`;
}

function drawer(g: View) {
  const rounds: { round: number; lines: string[] }[] = [];
  for (const l of g.log) {
    if (!rounds.length || rounds[rounds.length - 1].round !== l.round) rounds.push({ round: l.round, lines: [] });
    rounds[rounds.length - 1].lines.push(l.text);
  }
  return `<aside class="drawer ${drawerOpen ? 'open' : ''}" aria-label="History" ${drawerOpen ? '' : 'aria-hidden="true"'}>
    <div class="drawer-head"><h2>History</h2><button class="icon ghost" id="closeDrawer" aria-label="Close history">${ICON.close}</button></div>
    <div class="log">${rounds.reverse().map((r) => `<section><h4>Round ${r.round}</h4>${r.lines.map((t) => `<p>${esc(t)}</p>`).join('')}</section>`).join('')}</div>
  </aside>`;
}

let resultsHidden = false;
let lotHelpRound: number | null = null; // round whose loan/invest explainer is open

// A move you just sent is shown as made right away and stays that way even
// while older queued views are still being animated (so the bid box or the
// hand never pops back). Forgotten if the move is refused.
let pendingMove: ({ key: string } & ({ type: 'bid'; value: number } | { type: 'rps'; value: Rps } | { type: 'reveal'; value: Gem })) | null = null;
const moveKey = (g: View) => `${g.round}:${g.phase}:${g.rps ? g.rps.round : 0}:${g.me}`;
function withPending(g: View): GameView {
  const pm = pendingMove;
  if (!pm || g.me === null || pm.key !== moveKey(g)) return g;
  return {
    ...g,
    players: g.players.map((p) => (p.id === g.me && pm.type === 'bid' ? { ...p, hasBid: true } : p)),
    waitingOn: g.waitingOn.filter((id) => id !== g.me),
    myBid: pm.type === 'bid' && g.myBid === null ? pm.value : g.myBid,
    rps: pm.type === 'rps' && g.rps ? { ...g.rps, myChoice: g.rps.myChoice || pm.value, chosen: [...new Set([...g.rps.chosen, g.me])] } : g.rps,
    revealing: pm.type === 'reveal',
  };
}

// Draws the table (or the replay, while it is open), and says which "your
// move" spotlight to turn on once the table has finished moving.
export function renderGame(view: AnyView & { game: View }): Spot {
  const raw = view.game;
  if (showReplay(view, raw)) return '';
  const g = withPending(raw);
  const myIdx = g.players.findIndex((p) => p.id === g.me);
  const me = g.players[myIdx];
  const opps = g.players.slice(myIdx + 1).concat(g.players.slice(0, myIdx));
  // The table is redrawn on every update: keep keyboard focus on the same control.
  const focusId = document.activeElement && document.activeElement.id;
  if (g.phase !== 'over') resultsHidden = false;
  const privateView = (!view.local || view.private) && !view.catchup;
  const canReveal = privateView && g.phase === 'reveal' && g.pendingReveal === me.id && !!me.hand && !g.revealing;
  const myRps = privateView && g.phase === 'rps' && !!g.rps && g.rps.tied.includes(me.id) && !g.rps.myChoice;
  const myBid = privateView && g.phase === 'bidding' && g.myBid === null;
  const spot: Spot = canReveal ? 'reveal' : myRps ? 'rps' : '';
  // several games can be open in tabs: name the room in the title
  const watch = watching();
  document.title = `${canReveal || myRps || myBid ? '● Your move · ' : ''}${watch ? 'Watching bots · ' : view.local ? 'On this device · ' : `${view.code} · `}Gem Auction`;

  // once won, the auction card leaves the slot (it is the winner's now)
  const onAuction = g.lot && !(g.lastAuction && g.lastAuction.round === g.round) ? g.lot : null;
  const helpable = !!onAuction && onAuction.kind !== 'treasure';
  const won = g.players.reduce((a, p) => a + Object.values(p.gems).reduce((x, y) => x + y, 0), 0);
  const pct = Math.round((won / Math.max(1, won + g.gemsLeft)) * 100);
  $roomInfo.innerHTML = `
    <div class="game-meta">
      ${view.local ? '' : `<span class="chip room-chip" title="Room code">${esc(view.code)}</span>`}
      <span class="round">Round ${g.round}</span>
      <span class="meter" role="img" aria-label="${g.gemsLeft} gems left to auction"><i style="width:${pct}%"></i></span>
      <span class="meter-label">${g.gemsLeft} gem${g.gemsLeft === 1 ? '' : 's'} left</span>
    </div>
    <div class="tools">
      <button class="small ghost icon" id="rulesBtn" title="How to play" aria-label="How to play">${ICON.help}<span class="lbl">Rules</span></button>
      <button class="small ghost icon" id="openDrawer" title="History (H)" aria-label="History" aria-keyshortcuts="H">${ICON.history}<span class="lbl">History</span></button>
      <button class="small ghost icon" id="speedBtn" title="${watch ? 'Speed of the bots and the animations' : 'Animation speed'} (click to change)" aria-label="${watch ? 'Speed' : 'Animation speed'}: ${speed()}">${ICON.speed}<span class="lbl">${speedLabel()}</span></button>
      ${view.local ? `<button class="small ghost icon" id="quitLocal" title="Quit this game" aria-label="Quit">${ICON.exit}<span class="lbl">Quit</span></button>`
        : `<button class="small ghost icon ${leaveArmed() ? 'armed' : ''}" id="leaveGame" title="${state.session?.mode === 'host' ? 'Close the room for everyone' : 'Leave the game: a bot takes your seat'}" aria-label="Leave">${ICON.exit}<span class="lbl">${leaveArmed() ? 'Click again to leave' : 'Leave'}</span></button>`}
    </div>`;
  enterScreen(`table:${view.code ?? (watch ? 'watching' : 'local')}`);
  $app.innerHTML = `${watch ? '' : firstBar()}
    <div class="table n${opps.length} phase-${g.phase} ${spot ? `spot-${spot}` : ''} ${tipsShown() ? 'tips-on' : ''}">
      <section class="opps" aria-label="Other players, clockwise from your left">${opps.map((p) => seat(g, p, view.seats.find((s) => s.id === p.id)?.bot, watch)).join('')}</section>
      <section class="zone missions-zone" aria-label="Missions">
        <div class="zone-head"><h3>Missions</h3></div>
        <div class="mission-grid">${g.missions.map((m) => missionCard(m, me)).join('') || '<span class="empty-zone">All claimed</span>'}</div>
        <p class="zone-note tip">The first player to collect the gems shown takes the card; it scores at the end.</p>
      </section>
      ${stage(g, onAuction, helpable)}
      ${valueBoard(g, me, canReveal)}
      ${dock(g, me, view, canReveal)}
      <div class="fx-layer"></div>
    </div>
    ${drawer(g)}
    ${rulesIfOpen()}
    ${keysShown() ? keysModal() : ''}
    ${g.phase === 'over' && !resultsHidden ? resultsModal(g, view) : ''}`;
  const refocus = focusId && document.getElementById(focusId);
  if (refocus) {
    refocus.focus({ preventScroll: true });
    // focus() puts the caret at the start (number boxes can't set it):
    // setting the value again moves it to the end, so typing carries on there
    if (refocus instanceof HTMLInputElement && refocus.id === 'bid') { const v = refocus.value; refocus.value = ''; refocus.value = v; }
  }
  takeBidFocus();

  // Grey out your controls once you act: the table may still be animating
  // the previous move, so the next view can take a moment. They stay off
  // until that view replaces them, or come back if the move was refused
  // (every refusal shows an error toast).
  const sent = () => {
    const els = [document.querySelector('[data-k="prompt"]'), document.querySelector('.fan.pick')].filter((e) => e !== null);
    els.forEach((e) => e.classList.add('sent'));
    setTimeout(() => els.forEach((e) => e.classList.remove('sent')), 12000);
  };
  const bid = document.getElementById('bid');
  const cap = me.bidCap;
  if (bid instanceof HTMLInputElement && cap !== null) {
    const submit = () => {
      const amount = parseInt(bid.value || '0', 10);
      sent();
      if (Number.isInteger(amount) && amount >= 0 && amount <= cap) pendingMove = { key: moveKey(raw), type: 'bid', value: amount };
      act({ type: 'bid', amount });
    };
    bid.oninput = () => { setBidDraft(bid.value); touchBid(); };
    bid.onpointerdown = touchBid;
    $('bidBtn').onclick = submit; // Enter in the box: see the keyboard section
    $$('[data-step]').forEach((b) => (b.onclick = () => stepBid(Number(b.dataset.step))));
  }
  $$('[data-rps]').forEach((b) => (b.onclick = () => {
    const choice = b.dataset.rps;
    if (!Engine.isRps(choice)) return;
    sent(); pendingMove = { key: moveKey(raw), type: 'rps', value: choice }; act({ type: 'rps', choice });
  }));
  $$('[data-reveal]').forEach((b) => (b.onclick = () => {
    const gem = b.dataset.reveal;
    if (!Config.isGem(gem)) return;
    sent(); pendingMove = { key: moveKey(raw), type: 'reveal', value: gem }; act({ type: 'reveal', gem });
  }));
  const on = (id: string, fn: (e: MouseEvent) => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  const setDrawer = (open: boolean) => {
    drawerOpen = open;
    const d = document.querySelector('.drawer');
    if (d) { d.classList.toggle('open', open); d.toggleAttribute('aria-hidden', !open); }
  };
  on('openDrawer', () => setDrawer(!drawerOpen));
  on('closeDrawer', () => setDrawer(false));
  on('hideResults', () => { resultsHidden = true; page.redraw(); });
  $$('[data-replay]').forEach((b) => (b.onclick = () => openReplay(Number(b.dataset.replay))));
  on('showResults', () => { resultsHidden = false; page.redraw(); });
  on('speedBtn', () => cycleSpeed(document.getElementById('speedBtn')));
  on('tipBtn', () => setTips(!tipsShown()));
  on('tipsYes', () => setTips(true));
  on('tipsNo', () => setTips(false));
  wireRules();
  wireKeys();
  const toggleHelp = (open: boolean) => {
    lotHelpRound = open ? g.round : null;
    const el = document.getElementById('lotExplain');
    if (el) el.classList.toggle('hidden', !open);
  };
  on('lotHelp', (e) => { e.stopPropagation(); toggleHelp(lotHelpRound !== g.round); });
  on('lotExplainClose', () => toggleHelp(false));
  if (view.local) {
    on('skipCatchUp', () => endCatchUp(true));
    on('rematch', () => startLocal(playing().setup));
    on('exit', () => quitLocal(watch ? 'watch' : 'device'));
    on('watchPause', () => setPaused(!playing().paused));
    on('watchSkip', skipToEnd);
    $$('[data-follow]').forEach((b) => (b.onclick = () => follow(b.dataset.follow)));
    on('hideHand', () => { const L = playing(); L.peeking = false; L.viewer = null; localStep(); });
    $$('[data-peek]').forEach((b) => (b.onclick = () => { playing().curtain = { id: b.dataset.peek ?? '', peek: true }; renderLocal(); }));
    on('quitLocal', () => confirmClick($('quitLocal'), quitLocal));
  } else {
    // the label of the Leave button
    const leaveLabel = (text: string) => { const l = document.querySelector('#leaveGame .lbl'); if (l) l.textContent = text; };
    on('rematch', () => request({ t: 'rematch' }));
    on('exit', leaveGame);
    on('leaveGame', () => {
      if (leaveArmed()) return leaveGame();
      armLeave();
      $('leaveGame').classList.add('armed');
      leaveLabel('Click again to leave');
      setTimeout(() => { const x = document.getElementById('leaveGame'); if (x && !leaveArmed()) { x.classList.remove('armed'); leaveLabel('Leave'); } }, 3100);
    });
  }
  return spot;
}

/** Forgets what was open on the table of the game that is no longer shown. */
export function resetTable() {
  pendingMove = null;
  drawerOpen = false;
  resultsHidden = false;
  lotHelpRound = null;
  resetBid();
}
/** A refused move (every refusal shows an error): the table stops showing it as made. */
export function forgetPendingMove() {
  if (pendingMove) { pendingMove = null; if (showingGame()) page.redraw(); }
}
