// Your area along the bottom of the table: what to do now, coins, hand and
// collection.

import { localGame, playing, pname, watching } from '../../play/local.ts';
import { PER_TYPE, valueAt } from '../../ui/board.ts';
import { backCard, coins, collection, gem, gemCard, lotPhrase, stakeSlots } from '../../ui/cards.ts';
import { isField } from '../../ui/dom.ts';
import { cap, displayName, esc, initial, keycap, list } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import { reviewOf } from './review.ts';
import { bidSlot, crown, EMO, isOwn, pl, RPS_CHOICES } from './seat.ts';
import { tip, tipBtn, zoneTip } from './tips.ts';
import type { OwnPlayerView, PlayerView, View } from '../../../game/types.ts';
import type { AnyView, GameView } from '../../state.ts';

// What is typed in the bid box, kept across redraws (for the round and seat in bidDraftRound).
// rock, paper, scissors: the keys that throw them (keys.ts), left to right like the buttons
const RPS_KEYS = ['ArrowLeft', 'ArrowDown', 'ArrowRight'];
const RPS_CAPS = ['←', '↓', '→'];
let bidDraft = '';
let bidDraftRound = '';
export const setBidDraft = (v: string) => { bidDraft = v; showBidAmount(v); };
// The bid button says the amount it will bid ("Bid 7").
const amountOf = (v: string) => String(Math.max(0, parseInt(v || '0', 10) || 0));
function showBidAmount(v: string) {
  const b = document.querySelector('#bidBtn .bid-amt');
  if (b) b.textContent = masking ? MASK : amountOf(v);
}
const MASK = '••';
const masked = (title: string) => `<b class="num masked" title="${title}">${MASK}</b><span class="sr-only">(hidden)</span>`;
let bidFocusDue = true; // the bid box has appeared and has not taken focus yet (takeBidFocus)
let bidFresh = false; // it took focus by itself and has not been touched since
export const bidIsFresh = () => bidFresh;
/** A new table: the bid box starts empty, and takes focus when it appears. */
export function resetBid() { bidDraft = ''; bidFocusDue = true; bidFresh = false; }

// Hiding, to show your screen around when each player is on a device at the
// same table: everything only you can see goes. Your hand turns face down;
// your bid (typed or placed) and your rock-paper-scissors pick show as ••;
// the missions drop how many of their gems you have, and the value board the
// colours you could reveal (table.ts). Kept for the tab (also across games),
// until turned back up.
let handDown = false;
let masking = false; // hidden in what is drawn now (handDown, where hiding applies)
let handTurned = false; // just turned: the next draw shows the cards turning over
export const handHidden = () => handDown;
export function flipHand() { handDown = !handDown; handTurned = true; }
/** Your hand can be turned face down now (it is yours, face up, and secret). */
export const canHide = (g: View, me: PlayerView, view: AnyView) =>
  isOwn(me) && !me.endReveal && g.phase !== 'over' && !watching() && !view.catchup && !(view.local && playing().peeking);

// What to do now. Your own moves (bid, rock-paper-scissors, reveal) are gold;
// the "?" adds a one-line explanation (kept on once turned on).
function promptBar(g: GameView, me: PlayerView) {
  const name = (id: string) => esc(displayName(pl(g, id).name));
  const lot = g.lot;
  if (g.phase === 'bidding' && lot) {
    const stake = stakeSlots(g, lot).map((i) => g.gemOffer[i]);
    const what = lot.kind === 'treasure'
      ? stake.map((x) => `<span class="gname">${gem(x)}${x}</span>`).join(' + ')
      : lot.kind === 'loan' ? `loan ${lot.amount}` : `invest +${lot.amount}`;
    if (g.myBid !== null) {
      const left = g.waitingOn.map(name);
      const amount = masking ? masked('Hidden: show your hand to see it') : `<b class="num">${g.myBid}</b>`;
      return `<div class="prompt done"><div class="prompt-main">
        <div class="prompt-title">You bid ${amount} <span class="muted">· ${left.length ? `waiting for ${list(left)}` : 'revealing bids'}</span></div></div></div>`;
    }
    if (bidDraftRound !== `${g.round}:${me.id}`) { bidDraft = '0'; bidDraftRound = `${g.round}:${me.id}`; }
    const prev = g.prevWinner ? name(g.prevWinner) : null;
    // One header line (what is up, your maximum, the "?"), then the box and
    // the button, which says the amount it bids.
    return `<div class="prompt active bid"><div class="prompt-main">
        <div class="prompt-title"><span class="your-move">Your bid</span> <span class="bid-what">${what}</span><span class="bid-cap" title="${lot.kind === 'loan' ? `Your ${me.coins} coins + the ${lot.amount} loan` : 'Your coins'}">max <b>${me.bidCap}</b></span>${tipBtn()}</div>
        ${tip(`Sealed bids, revealed together. Highest bid wins and pays. ${prev ? `Ties go to the player closest clockwise after ${prev}.` : 'A tie this round is settled by rock-paper-scissors.'}`)}
      </div>
      <div class="bidrow">
        <div class="bidbox ${masking ? 'masked' : ''}">
          <button class="stepbtn" data-step="-1" aria-label="One less">−</button>
          ${masking ? `<span class="bid-mask" aria-hidden="true">${MASK}</span>` : ''}<input id="bid" type="number" inputmode="numeric" min="0" max="${me.bidCap}" value="${esc(bidDraft)}" aria-label="Your bid, 0 to ${me.bidCap}" title="Type your bid, ↑ ↓ to change it, Enter to bid">
          <button class="stepbtn" data-step="1" aria-label="One more">+</button>
        </div>
        <button class="primary" id="bidBtn">Bid <b class="bid-amt num" aria-hidden="true">${masking ? MASK : amountOf(bidDraft)}</b>${keycap('↵')}</button>
      </div>
    </div>`;
  }
  if (g.phase === 'rps' && g.rps) {
    const bid = g.revealedBids ? g.revealedBids[g.rps.tied[0]] : '';
    if (g.rps.tied.includes(me.id) && !g.rps.myChoice) {
      const others = g.rps.tied.filter((id) => id !== me.id).map(name);
      return `<div class="prompt active"><div class="prompt-main">
          <div class="prompt-title"><span class="your-move">Tie</span> with ${list(others)} at ${bid}${g.rps.round > 1 ? ` · again` : ''}${tipBtn()}</div>
          ${tip('First-round ties are settled by rock-paper-scissors. The winner pays their bid.')}</div>
        <div class="rps">${RPS_CHOICES.map((c, i) => `<button class="rps-btn" data-rps="${c}" aria-keyshortcuts="${RPS_KEYS[i]} ${c[0].toUpperCase()}"><span class="emo" aria-hidden="true">${EMO[c]}</span><span>${cap(c)}</span>${keycap(RPS_CAPS[i])}</button>`).join('')}</div></div>`;
    }
    return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">Tie: ${list(g.rps.tied.map(name))} at ${bid}
      <span class="muted">· ${g.rps.myChoice ? `you chose ${masking ? masked('Hidden: show your hand to see it') : EMO[g.rps.myChoice]}` : 'rock-paper-scissors'}</span></div></div></div>`;
  }
  if (g.phase === 'reveal' && g.pendingReveal) {
    const la = g.lastAuction;
    if (g.pendingReveal === me.id && g.revealing) {
      return '<div class="prompt done"><div class="prompt-main"><div class="prompt-title">Revealing…</div></div></div>';
    }
    if (g.pendingReveal === me.id) {
      return `<div class="prompt active reveal"><div class="prompt-main">
        <div class="prompt-title"><span class="your-move">You won${la ? ` for ${la.bid}` : ''}</span> <span class="reveal-ask">Reveal a gem<span class="muted"> from your hand</span></span>${tipBtn()}</div>
        ${tip('It goes on the value board and moves that colour up one step, for everyone. The number on each card is that colour’s value now → after.')}</div>
        <div class="point-down" aria-hidden="true">${ICON.down}${ICON.arrow.replace('class="ic"', 'class="ic side"')}</div></div>`;
    }
    return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">${name(g.pendingReveal)} won${la ? ` for ${la.bid}` : ''} <span class="muted">· revealing a gem</span></div></div></div>`;
  }
  return '';
}

function overBar(g: View) {
  const r = g.result;
  if (!r) return '';
  const names = r.winners.map((id) => esc(displayName(pl(g, id).name)));
  return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">Game over · ${list(names)} win${names.length > 1 ? '' : 's'}</div></div>
    <div class="row"><button class="primary" id="showResults">Results</button>${reviewOf(g) ? `<button data-replay="0">${ICON.play}<span>Replay</span></button>` : ''}</div></div>`;
}

function hiddenHand(g: View, me: PlayerView, view: AnyView) {
  const backs = Array.from({ length: me.handCount }, (_, i) => backCard('md', `data-k="hc:${me.id}:${i}" style="--i:${i - (me.handCount - 1) / 2}"`)).join('');
  const peek = view.local && g.phase !== 'over' && !view.catchup
    ? `<div class="peek">${playing().humans.map((id) => `<button class="small ghost" data-peek="${id}">${ICON.eye}<span>${esc(displayName(pname(id)))}</span></button>`).join('')}</div>` : '';
  return `<div class="fan" data-k="hand:${me.id}">${backs || '<span class="empty-zone">Empty</span>'}</div>${peek}`;
}

// Your own hand, turned face down: the cards are one button that turns them up.
function downHand(me: PlayerView, canReveal: boolean) {
  if (!me.handCount) return `<div class="fan" data-k="hand:${me.id}"><span class="empty-zone">Empty</span></div>`;
  const backs = Array.from({ length: me.handCount }, (_, i) => backCard('md', `data-k="hc:${me.id}:${i}" style="--i:${i - (me.handCount - 1) / 2}"`)).join('');
  return `<button class="fan face-down ${handTurned ? 'turning' : ''} ${canReveal ? 'nudge' : ''}" id="handUp" data-k="hand:${me.id}" aria-label="Your hand is hidden: show it${canReveal ? ', to reveal a gem' : ''}" aria-keyshortcuts="F">${backs}<span class="show-tag">${ICON.eye}<span>Show</span>${keycap('F')}</span></button>`;
}

// Your hand. When you must reveal, each card is a button that says what it
// would do to its colour's value.
function handFan(g: View, me: OwnPlayerView, canReveal: boolean) {
  if (!me.hand.length) return `<div class="fan" data-k="hand:${me.id}"><span class="empty-zone">Empty</span></div>`;
  const vals = g.chart.values;
  const cards = me.hand.map((h, i) => {
    const style = `style="--i:${i - (me.hand.length - 1) / 2}"`;
    if (!canReveal) return gemCard(h, 'md', `data-k="hc:${me.id}:${i}" ${style}`);
    const now = g.currentValues[h];
    const next = valueAt(vals, g.valueDisplay[h] + 1);
    const what = next === null ? `all ${PER_TYPE} ${h} would be revealed, so nobody can hold ${h}` : `${h} goes from ${now} to ${next} each`;
    return `<button class="pcard gemcard md g-${h} pickable" data-k="hc:${me.id}:${i}" ${style} data-reveal="${h}" aria-keyshortcuts="${i + 1}" aria-label="Reveal ${h}: ${what}">${gem(h)}<span class="effect" aria-hidden="true"><span class="num">${now}→${next === null ? '–' : next}</span></span>${keycap(String(i + 1))}</button>`;
  }).join('');
  return `<div class="fan ${canReveal ? 'pick' : ''} ${handTurned ? 'turning' : ''}" data-k="hand:${me.id}">${cards}</div>`;
}

function publicBar(g: View) {
  const names = g.waitingOn.map((id) => esc(displayName(pl(g, id).name)));
  return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">${names.length ? `Waiting for ${list(names)}…` : '…'}</div></div></div>`;
}

// Watching bots: what is going on, and the controls in place of a player's.
// It changes at once, while the table may still be animating the last move,
// so it never names an auction's winner: the table shows that when it gets there,
// nor the next card before it is turned over (anim.ts, newLot).
function watchBar(g: View) {
  const L = playing();
  const what = g.phase === 'reveal' ? 'The winner reveals a gem'
    : g.phase === 'rps' ? 'A tie: rock, paper, scissors'
      : g.lot ? `Bidding on ${lotPhrase(g.lot)}` : '…';
  const left = g.phase === 'bidding' ? g.waitingOn.map((id) => esc(displayName(pl(g, id).name))) : [];
  return `<div class="prompt watch-bar"><div class="prompt-main">
      <div class="prompt-title"><span><span class="muted">Round ${g.round} ·</span> <span data-k="watch-what">${what}</span></span></div>
      <div class="prompt-sub">${L.paused ? 'Paused' : left.length ? `${list(left)} still to bid` : ''}</div></div>
    <div class="watch-ctl">
      <button class="small ${L.paused ? 'primary' : ''}" id="watchPause" aria-keyshortcuts="Space">${L.paused ? `${ICON.play}<span>Go on</span>` : `${ICON.pause}<span>Pause</span>`}${keycap('Space')}</button>
      <button class="small ghost" id="watchSkip" title="Play the rest of the game at once, to the results">${ICON.skip}<span>Skip to end</span></button>
    </div></div>`;
}

// Pass-and-play: shown in place of your controls while the table replays
// what happened since you last had the device.
function catchUpBar(r: { step: number; total: number }) {
  return `<div class="prompt catchup"><div class="prompt-main">
      <div class="prompt-title">${ICON.history}<span>Catching up <span class="muted">· what happened since you last had the device</span></span></div></div>
    <div class="catchup-end"><span class="pips" role="img" aria-label="Step ${r.step} of ${r.total}">${Array.from({ length: r.total }, (_, i) => `<i class="${i < r.step ? 'on' : ''}"></i>`).join('')}</span>
      <button class="small" id="skipCatchUp">Skip</button></div></div>`;
}

export function dock(g: GameView, me: PlayerView, view: AnyView, canReveal: boolean) {
  const hide = canHide(g, me, view);
  const down = hide && handDown;
  masking = down;
  const ownHand = me.endReveal ? `<div class="fan" data-k="hand:${me.id}"><span class="revealed" title="Revealed at the end">${me.endReveal.map((h) => gem(h)).join('') || '<span class="empty-zone">Empty</span>'}</span></div>`
    : !isOwn(me) ? hiddenHand(g, me, view) : down ? downHand(me, canReveal) : handFan(g, me, canReveal);
  handTurned = false;
  // the button that turns it face down (face down, the cards turn it up; pass and play has its own Hide while peeking)
  const flip = hide && !down ? `<button class="small ghost flip-hand" id="flipHand" aria-keyshortcuts="F" title="Hide your hand, your bid and your progress on the missions, to show your screen (F)">${ICON.eyeOff}<span>Hide</span></button>` : '';
  const mine = view.catchup || (view.local && !view.private) ? false
    : (g.phase === 'bidding' && g.myBid === null) || (g.phase !== 'bidding' && g.phase !== 'over' && g.waitingOn.includes(me.id));
  const watch = watching();
  const L = localGame();
  const multi = view.local && !!L && (L.humans.length > 1 || watch);
  const who = esc(displayName(me.name));
  // (no data-k on the catch-up bar: the animations would re-enter it every
  // round; watching, only the status waits for the table, not the controls)
  return `<section class="dock ${mine ? 'acting' : ''}" data-k="seat:${me.id}" data-wait="Watch the table…" aria-label="${watch ? 'The bot you follow' : 'Your area'}">
    <div class="dock-prompt" ${view.catchup || (watch && g.phase !== 'over') ? '' : 'data-k="prompt"'}>${view.catchup ? catchUpBar(view.catchup) : g.phase === 'over' ? overBar(g) : watch ? watchBar(g) : view.local && !view.private ? publicBar(g) : promptBar(g, me)}</div>
    <div class="dock-me">
      <div class="purse">
        <div class="purse-name"><span class="avatar me" aria-hidden="true">${esc(initial(me.name))}</span><b>${who}</b>${g.prevWinner === me.id ? crown(me.id) : ''}</div>
        ${coins(me.coins, 'big', `coins:${me.id}`)}
        ${me.locked ? `<div class="muted small">+ ${me.locked} locked<span class="sr-only"> in investments</span></div>` : ''}
        <div class="purse-bid">${bidSlot(g, me)}</div>
      </div>
      <div class="hand-zone ${canReveal && !down ? 'pick' : ''} ${down ? 'down' : ''}">
        <div class="zone-head">${watch ? `<h2 title="Every hand is face up while you watch">${ICON.eye}${who}’s hand</h2>` : `<h2><span class="h3-in" title="Secret: only you see your hand">${ICON.lock}${multi ? `${who}’s hand` : '<span class="sr-only">Your </span>Hand'}<span class="sr-only"> (secret)</span></span>${zoneTip('hand', 'Secret. You reveal one each time you win; the rest at the end.')}</h2>`}${view.local && playing().peeking && !view.catchup ? '<button class="small ghost" id="hideHand">Hide</button>' : flip}</div>
        ${ownHand}
      </div>
      <div class="coll-zone">
        <div class="zone-head"><h2><span class="sr-only">${watch || multi ? `${who}’s` : 'Your'} </span>Collection</h2></div>
        <div class="seat-coll">${collection(g, me)}</div>
      </div>
    </div>
  </section>`;
}

// The bid box takes focus when it appears, so digits reach it even where a
// browser extension takes keys typed outside a text box (keyboard-navigation
// ones such as Vimium do). Until you touch it, it acts as if nothing had focus
// (keys.ts, bidFresh). Not on touch screens, where focus opens the on-screen
// keyboard, and not away from a dialog, the history or a text box: then it
// waits for the next redraw or for the dialog to close.
const KEYBOARD = '(hover: hover) and (pointer: fine)'; // as the key hints (style.css)
export function takeBidFocus() {
  const box = document.getElementById('bid');
  if (!(box instanceof HTMLInputElement)) { bidFocusDue = true; bidFresh = false; return; }
  const a = document.activeElement;
  // focused without you touching it (a dialog gave focus back to "bid"): fresh too
  if (a === box) { if (bidFocusDue) { bidFocusDue = false; bidFresh = true; } return; }
  if (!bidFocusDue || !matchMedia(KEYBOARD).matches || document.querySelector('.modal, .curtain')) return;
  if (a instanceof HTMLElement && (isField(a) || a.closest('.drawer'))) return;
  box.focus({ preventScroll: true });
  bidFocusDue = false;
  bidFresh = true;
}
// You typed in the box, stepped the bid, or clicked into it: Enter bids now.
export function touchBid() { bidFresh = bidFocusDue = false; }

// Bid box: one more / one less (also the − and + buttons), within 0..max.
export function stepBid(delta: number) {
  const bid = document.getElementById('bid');
  if (!(bid instanceof HTMLInputElement)) return;
  touchBid();
  const v = (parseInt(bid.value || '0', 10) || 0) + delta;
  bid.value = bidDraft = String(Math.max(0, Math.min(Number(bid.max), v)));
  showBidAmount(bidDraft);
}
