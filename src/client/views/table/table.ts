// The game table: opponents along the top (clockwise from your left, left to
// right), the auction in the middle with missions on its left and the value
// board on its right, and your own area (what to do now, coins, secret hand,
// collection) in the dock along the bottom. On phones everything stacks and
// the dock sticks to the bottom of the screen; on a phone held sideways the
// dock stands beside the table (style.css, "phones held sideways").

import * as Config from '../../../game/config.ts';
import * as Engine from '../../../game/engine.ts';
import { inviteLink } from '../../nav.ts';
import { cycleSpeed, showingGame, speed, toggleSound } from '../../pacing.ts';
import { act, armLeave, leaveArmed, leaveGame, request } from '../../play/actions.ts';
import { endCatchUp, follow, localStep, playing, quitLocal, renderLocal, setPaused, skipToEnd, startLocal, watching } from '../../play/local.ts';
import { IN_ARTIFACT, page } from '../../state.ts';
import { boardHtml, chartTag } from '../../ui/board.ts';
import { deck, gem, gemCard, lotCard, lotHelp, missionCard, stakeSlots } from '../../ui/cards.ts';
import { announce } from '../../ui/announce.ts';
import { $, $$, $app, $roomInfo, enterScreen } from '../../ui/dom.ts';
import { focusSpot, restoreFocus } from '../../ui/focus.ts';
import { displayName, esc } from '../../ui/html.ts';
import { toast } from '../../ui/toast.ts';
import { ICON } from '../../ui/icons.ts';
import { rulesIfOpen, wireRules } from '../rules.ts';
import { keysModal, keysShown, setSheet, wireKeys } from '../shortcuts.ts';
import { canHide, dock, flipHand, handHidden, resetBid, setBidDraft, stepBid, takeBidFocus, touchBid } from './dock.ts';
import { historyDrawer } from './history.ts';
import { railHtml, soundButton, speedGlyph, speedTitle } from './rail.ts';
import { openReplay, showReplay } from './replay.ts';
import { scoreboard } from './results.ts';
import type { FinalTab } from './results.ts';
import { reviewOf } from './review.ts';
import { fitSeats, pl, seat } from './seat.ts';
import { resetSpeech, speakTable } from './speech.ts';
import { firstBar, resetTips, setTips, tipsShown, wireZoneTips, zoneTip } from './tips.ts';
import type { Gem, Lot, PlayerView, Rps, View } from '../../../game/types.ts';
import type { AnyView, GameView, Spot } from '../../state.ts';

let drawerOpen = false;

// first: the first-game offer of tips, in the auction's header (tips.ts firstBar)
function stage(g: View, onAuction: Lot | null, helpable: boolean, first: string) {
  const n = g.players.length;
  const inBids = g.players.filter((p) => p.hasBid).length;
  const treasure = !!onAuction && onAuction.kind === 'treasure';
  const stake = stakeSlots(g, onAuction);
  const label = (i: number) => (i === 0 ? '1st' : '2nd');
  const status = g.phase === 'bidding'
    ? `<span class="bid-count" title="${inBids} of ${n} sealed bids in"><span class="pips">${g.players.map((p) => `<i class="${p.hasBid ? 'on' : ''}"></i>`).join('')}</span>${inBids}/${n} bids</span>`
    : g.phase === 'rps' ? '<span class="bid-count hot">Tie</span>' : '';
  return `<section class="zone stage" data-k="market" aria-label="Auction">
    <div class="zone-head"><h2>${g.phase === 'over' ? 'Game over' : 'Auction'}</h2>${first}${status}</div>
    <div class="stage-row" data-k="mid">
      ${deck(g.auctionDeckCount, 'aucback', 'Auction deck', 'aucdeck')}
      <div class="lot-slot ${g.phase === 'bidding' ? 'live' : ''}">
        <div class="lot-wrap">${lotCard(onAuction, 'lg', 'data-k="lot"', helpable)}
          ${helpable ? `<div class="lot-explain ${lotHelpRound === g.round ? '' : 'hidden'}" id="lotExplain" role="dialog" aria-label="What this card does">${lotHelp(onAuction)}<button class="small" id="lotExplainClose">Got it</button></div>` : ''}
        </div>
      </div>
      <div class="stage-arrow ${treasure ? '' : 'off'}" aria-hidden="true">${ICON.arrow}</div>
      <div class="offer ${treasure ? '' : 'idle'}" role="group" aria-label="Gem offer">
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
    <div class="zone-head"><h2>Values${zoneTip('values', 'Each revealed gem moves its colour one step, and one column right on the chart below; the number under the last step is its value now. All hands are revealed at the end.')}</h2>${chartTag(g.chart)}</div>
    ${boardHtml(g.chart, g.gemTypes, g.valueDisplay, { aim })}
  </section>`;
}

let finalTab: FinalTab = 'scores'; // the scoreboard's tab at the end of the game
let overSeen = false; // focus has moved to the dock for this game over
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
  const focusAt = focusSpot();
  if (g.phase !== 'over') { finalTab = 'scores'; overSeen = false; }
  const privateView = (!view.local || view.private) && !view.catchup;
  const canReveal = privateView && g.phase === 'reveal' && g.pendingReveal === me.id && !!me.hand && !g.revealing;
  const myRps = privateView && g.phase === 'rps' && !!g.rps && g.rps.tied.includes(me.id) && !g.rps.myChoice;
  const myBid = privateView && g.phase === 'bidding' && g.myBid === null;
  // hiding (dock.ts): the value board does not aim at your hand's colours, nor
  // the missions count the gems you have
  const down = canHide(g, me, view) && handHidden();
  const spot: Spot = canReveal ? 'reveal' : myRps ? 'rps' : '';
  // the "?" sheet lists what works here
  const L = view.local ? playing() : null;
  setSheet({ on: watching() ? 'watch' : 'table', over: g.phase === 'over', ties: !g.prevWinner || g.phase === 'rps',
    hide: canHide(g, me, view), pass: !!L && L.humans.length > 1 });
  // several games can be open in tabs: name the room in the title
  const watch = watching();
  document.title = `${canReveal || myRps || myBid ? '● Your move · ' : ''}${watch ? 'Watching bots · ' : view.local ? 'On this device · ' : `${view.code} · `}Gem Auction`;

  // once won, the auction card leaves the slot (it is the winner's now)
  const onAuction = g.lot && !(g.lastAuction && g.lastAuction.round === g.round) ? g.lot : null;
  const helpable = !!onAuction && onAuction.kind !== 'treasure';
  // the history keeps its scroll through redraws
  const logEl = document.querySelector('.drawer .log');
  const logScroll = logEl ? logEl.scrollTop : 0;
  $roomInfo.innerHTML = railHtml(view, g);
  const screenKey = `table:${view.code ?? (watch ? 'watching' : 'local')}`;
  enterScreen(screenKey);
  $app.innerHTML = `
    <div class="table n${opps.length} phase-${g.phase} ${spot ? `spot-${spot}` : ''} ${tipsShown() ? 'tips-on' : ''}">
      <h1 class="sr-only">${watch ? 'Watching bots' : 'Gem Auction'}, round ${g.round}</h1>
      <section class="opps" aria-label="Other players, clockwise from your left">${opps.map((p) => seat(g, p, view.seats.find((s) => s.id === p.id)?.bot, watch)).join('')}</section>
      <section class="zone missions-zone" aria-label="Missions">
        <div class="zone-head"><h2>Missions${zoneTip('missions', 'The first player to collect the gems shown takes the card; it scores at the end.')}</h2></div>
        <div class="mission-grid">${g.missions.map((m) => missionCard(m, down ? null : me)).join('') || '<span class="empty-zone">All claimed</span>'}</div>
      </section>
      ${g.phase === 'over' && g.result ? scoreboard(g, view, finalTab) : stage(g, onAuction, helpable, watch ? '' : firstBar())}
      ${valueBoard(g, me, canReveal && !down)}
      ${dock(g, me, view, canReveal)}
      <div class="fx-layer" aria-hidden="true" inert></div>
    </div>
    ${historyDrawer(g, drawerOpen)}
    ${rulesIfOpen()}
    ${keysShown() ? keysModal() : ''}`;
  fitSeats(screenKey, g.round);
  const newLog = document.querySelector('.drawer .log');
  if (newLog) newLog.scrollTop = logScroll;
  const refocus = restoreFocus(focusAt);
  if (refocus) {
    refocus.focus({ preventScroll: true });
    // focus() puts the caret at the start (number boxes can't set it):
    // setting the value again moves it to the end, so typing carries on there
    if (refocus instanceof HTMLInputElement && refocus.id === 'bid') { const v = refocus.value; refocus.value = ''; refocus.value = v; }
  }
  // the game over (once per game): focus goes to what comes next, in the dock
  // (the history's last line, read out, says who won)
  if (g.phase === 'over' && !overSeen && !document.querySelector('.modal, .curtain')) {
    overSeen = true;
    const a = document.activeElement;
    if (!a || a === document.body) document.querySelector<HTMLElement>('.final-bar button')?.focus({ preventScroll: true });
  }
  takeBidFocus();
  // your reveal or your tie: focus goes to its first choice if nothing has
  // it, so the keyboard and a screen reader start there
  const choice = spot && document.querySelector(spot === 'reveal' ? (down ? '#handUp' : '.fan.pick [data-reveal]') : '.dock [data-rps]');
  const idle = !document.activeElement || document.activeElement === document.body;
  if (choice instanceof HTMLElement && idle && !document.querySelector('.modal, .curtain')) choice.focus({ preventScroll: true });
  speakTable(g, myBid ? 'bid' : myRps ? 'rps' : canReveal ? 'reveal' : null);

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
    if (!(d instanceof HTMLElement)) return;
    // focus goes into the history, and back to its button when it closes
    const wasIn = d.contains(document.activeElement);
    d.classList.toggle('open', open);
    d.inert = !open;
    if (open) document.getElementById('closeDrawer')?.focus({ preventScroll: true });
    else if (wasIn) document.getElementById('openDrawer')?.focus({ preventScroll: true });
  };
  on('openDrawer', () => setDrawer(!drawerOpen));
  on('closeDrawer', () => setDrawer(false));
  $$('[data-replay]').forEach((b) => (b.onclick = () => openReplay(Number(b.dataset.replay))));
  $$('[data-final-tab]').forEach((b) => (b.onclick = () => { finalTab = b.dataset.finalTab === 'breakdown' ? 'breakdown' : 'scores'; page.redraw(); }));
  on('speedBtn', () => {
    cycleSpeed();
    const b = document.getElementById('speedBtn');
    if (b) { b.innerHTML = speedGlyph(); b.title = speedTitle(watch); b.setAttribute('aria-label', `${watch ? 'Speed' : 'Animation speed'}: ${speed()}`); }
  });
  on('soundBtn', () => {
    toggleSound();
    const b = document.getElementById('soundBtn');
    if (b) soundButton(b);
  });
  on('roomTicket', () => {
    if (view.local) return;
    const link = IN_ARTIFACT ? view.code : inviteLink(view.code);
    navigator.clipboard.writeText(link).then(() => toast(IN_ARTIFACT ? `Room code ${view.code} copied` : 'Invite link copied', 'ok')).catch(() => toast(link, 'ok'));
  });
  // turning your hand over (its button and the face-down cards swap): focus
  // follows, to the first card to reveal if you must, else to the other button
  const turnHand = () => {
    const had = document.activeElement?.id;
    flipHand();
    page.redraw();
    const next = had === 'handUp' ? document.querySelector('.fan.pick [data-reveal]') ?? document.getElementById('flipHand')
      : had === 'flipHand' ? document.getElementById('handUp') : null;
    if (next instanceof HTMLElement) next.focus({ preventScroll: true });
  };
  on('flipHand', turnHand);
  on('handUp', turnHand);
  on('tipBtn', () => setTips(!tipsShown()));
  on('tipsYes', () => setTips(true));
  on('tipsNo', () => setTips(false));
  wireZoneTips();
  wireRules();
  wireKeys();
  const toggleHelp = (open: boolean) => {
    lotHelpRound = open ? g.round : null;
    const el = document.getElementById('lotExplain');
    if (!el) return;
    const wasIn = el.contains(document.activeElement);
    el.classList.toggle('hidden', !open);
    if (open) document.getElementById('lotExplainClose')?.focus({ preventScroll: true });
    else if (wasIn) document.getElementById('lotHelp')?.focus({ preventScroll: true });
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
    // a second click quits; the button says so meanwhile (it is only an icon otherwise)
    on('quitLocal', () => {
      const b = $('quitLocal'), l = b.querySelector('.lbl');
      if (b.classList.contains('armed')) return quitLocal();
      b.classList.add('armed');
      if (l) l.textContent = 'Click again to quit';
      b.setAttribute('aria-label', 'Click again to quit');
      announce('Click again to quit');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('armed'); if (l) l.textContent = 'Quit'; b.setAttribute('aria-label', 'Quit'); } }, 3000);
    });
  } else {
    // the label of the Leave button
    const leaveLabel = (text: string) => {
      const b = document.getElementById('leaveGame');
      const l = b && b.querySelector('.lbl');
      if (l) l.textContent = text;
      if (b) b.setAttribute('aria-label', text);
    };
    on('rematch', () => request({ t: 'rematch' }));
    on('exit', leaveGame);
    on('leaveGame', () => {
      if (leaveArmed()) return leaveGame();
      armLeave();
      $('leaveGame').classList.add('armed');
      leaveLabel('Click again to leave');
      announce('Click again to leave');
      setTimeout(() => { const x = document.getElementById('leaveGame'); if (x && !leaveArmed()) { x.classList.remove('armed'); leaveLabel('Leave'); } }, 3100);
    });
  }
  return spot;
}

/** Forgets what was open on the table of the game that is no longer shown. */
export function resetTable() {
  pendingMove = null;
  drawerOpen = false;
  finalTab = 'scores';
  overSeen = false;
  lotHelpRound = null;
  resetTips();
  resetBid();
  resetSpeech();
}
/** A refused move (every refusal shows an error): the table stops showing it as made. */
export function forgetPendingMove() {
  if (pendingMove) { pendingMove = null; if (showingGame()) page.redraw(); }
}
