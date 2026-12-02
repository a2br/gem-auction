// The history drawer: the game as a ledger of auctions, newest first, two
// lines a round. The first says who won what and for how much, with chips for
// the gem revealed (and what its colour is worth after it) and any mission
// taken; the second, the other bids, highest first, how a tie was broken and
// each rock-paper-scissors throw beside the bid of who threw it. The round
// being played heads the list as it goes, and the end of the game tops it.
// Drawn from the game's past rounds; games saved before those were kept show
// their text log instead.

import { valueAt } from '../../ui/board.ts';
import * as Config from '../../../game/config.ts';
import { gem, stakeSlots } from '../../ui/cards.ts';
import { displayName, esc } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import { reviewOf } from './review.ts';
import { EMO } from './seat.ts';
import type { Gem, LastAuction, Lot, PastRound, View } from '../../../game/types.ts';

// The auction card, small: a treasure's gem pips, a loan's or investment's amount.
function lotMini(lot: Lot) {
  const title = lot.kind === 'treasure' ? `Treasure: ${lot.effectiveGems} gem${lot.effectiveGems > 1 ? 's' : ''}` : lot.kind === 'loan' ? `Loan of ${lot.amount}` : `Investment +${lot.amount}`;
  const face = lot.kind === 'treasure' ? `<span class="pips">${'<i></i>'.repeat(lot.effectiveGems)}</span>`
    : `<b>${lot.kind === 'invest' ? '+' : ''}${lot.amount}</b>`;
  return `<span class="pcard lot ${lot.kind} hx-lot" title="${title}" role="img" aria-label="${title}">${face}</span>`;
}

// What the winner got, after "won".
function prize(lot: Lot, taken: Gem[]) {
  if (lot.kind === 'treasure') return taken.length ? `<span class="hx-gems">${taken.map((t) => gem(t)).join('')}</span>` : 'nothing';
  return lot.kind === 'loan' ? `the loan <b>${lot.amount}</b>` : `<b>+${lot.amount}</b>`;
}

// A mission in words, for a tooltip: "2 pink + 1 purple", or its any-colour slots.
const missionWords = (m: PastRound['claimed'][number]['mission']) => (Config.isAnyMission(m) ? Config.anyMissionText(m.groups) : Config.missionNeeds(m).map(([g, n]) => `${n} ${g}`).join(' + '));

const coin = (n: number) => `<span class="hx-coin"><span class="coin" aria-hidden="true"></span><b class="num">${n}</b></span>`;

interface Ctx {
  g: View;
  name: (id: string) => string;
  /** Revealed gems of each colour after each round (index: round − 1), for the value a reveal left. */
  shown: Record<Gem, number>[];
  replayable: boolean;
}

function names(g: View) {
  return (id: string) => {
    const p = g.players.find((x) => x.id === id);
    const n = esc(displayName(p ? p.name : '?'));
    return id === g.me ? `<span class="me">${n}</span>` : n;
  };
}

// The second line: how a tie was settled, then the other bids, highest first
// (those tied with the winner in bold), each with its rock-paper-scissors throws.
function bidsLine(c: Ctx, a: LastAuction, prevWinner: string | null) {
  const nameOf = (id: string) => c.g.players.find((p) => p.id === id)?.name ?? '';
  const throws = (id: string) => (a.rpsHistory ?? []).map((t) => t.find((x) => x.name === nameOf(id))).filter((x) => x !== undefined).map((x) => EMO[x.choice]).join('');
  const others = c.g.players.map((p) => p.id).filter((id) => id !== a.winner && a.bids[id] !== undefined).sort((x, y) => a.bids[y] - a.bids[x]);
  const tie = a.tieBreak === 'tie-clockwise'
    ? `<span class="hx-tie" title="Tie at ${a.bid}: it went to the closest clockwise after ${prevWinner ? esc(displayName(nameOf(prevWinner))) : 'the last winner'}">↻ tie</span>`
    : a.tieBreak === 'rps' ? `<span class="hx-tie" title="Tie at ${a.bid}, settled by rock-paper-scissors (${a.rpsHistory ? a.rpsHistory.length : 1} throw${a.rpsHistory && a.rpsHistory.length > 1 ? 's' : ''}); ${esc(displayName(nameOf(a.winner)))} threw ${throws(a.winner)}">${throws(a.winner) || '✊'} tie</span>` : '';
  return `<p class="hx-sub">${tie}${others.map((id) => {
    const t = a.tieBreak === 'rps' ? throws(id) : '';
    return `<span class="${a.bids[id] === a.bid ? 'tied' : ''}">${c.name(id)} <b class="num">${a.bids[id]}</b>${t ? ` <span class="hx-throws">${t}</span>` : ''}</span>`;
  }).join('<i aria-hidden="true">·</i>')}</p>`;
}

const roundNum = (c: Ctx, round: number, live = false) => (c.replayable && !live
  ? `<button class="hx-r" data-replay="${round - 1}" title="See round ${round} in the replay" aria-label="Round ${round}: see it in the replay">${round}</button>`
  : `<span class="hx-r"><span class="sr-only">Round </span>${round}</span>`);

function roundEntry(c: Ctx, r: PastRound | { auction: LastAuction; claimed: PastRound['claimed'] }, prevWinner: string | null, live: boolean) {
  const a = r.auction;
  const after = c.shown[a.round - 1];
  const worth = a.revealed && after ? valueAt(c.g.chart.values, after[a.revealed]) : null;
  const chips = [
    a.revealed ? `<span class="hx-chip" title="Revealed ${a.revealed}${worth !== null ? `: worth ${worth} each now` : ''}">${gem(a.revealed)}${worth !== null ? `<span class="to">→</span><b class="num">${worth}</b>` : ''}</span>`
      : live ? '<span class="hx-chip muted" title="Revealing a gem from their hand">revealing…</span>' : '',
    ...r.claimed.map((m) => `<span class="hx-chip mission" title="${esc(displayName(c.g.players.find((p) => p.id === m.playerId)?.name ?? ''))} takes the ${Config.missionName(m.mission)} (${missionWords(m.mission)}), worth ${m.mission.reward}">${ICON.star}<b>+${m.mission.reward}</b></span>`),
  ].join('');
  return `<li class="hx-round k-${a.lot.kind} ${live ? 'live' : ''}">
    ${roundNum(c, a.round, live)}
    <div class="hx-body">
      <p class="hx-main">${lotMini(a.lot)}<span class="hx-what"><b>${c.name(a.winner)}</b> won ${prize(a.lot, a.taken)} for ${coin(a.bid)}</span>${chips ? `<span class="hx-chips">${chips}</span>` : ''}</p>
      ${bidsLine(c, a, prevWinner)}
    </div>
  </li>`;
}

// The round being bid on (or tied on) right now: one line.
function nowEntry(c: Ctx) {
  const g = c.g;
  const lot = g.lot;
  if (!lot || g.phase === 'over' || g.phase === 'reveal') return '';
  const what = prize(lot, stakeSlots(g, lot).map((i) => g.gemOffer[i]).filter((x) => x !== null));
  const n = g.players.length, inBids = g.players.filter((p) => p.hasBid).length;
  const status = g.phase === 'rps' && g.rps && g.revealedBids
    ? `<span class="hx-chip" title="Tie at ${g.revealedBids[g.rps.tied[0]]}: rock-paper-scissors${g.rps.round > 1 ? `, throw ${g.rps.round}` : ''}">✊ tie at <b class="num">${g.revealedBids[g.rps.tied[0]]}</b></span>`
    : `<span class="hx-chip" title="${inBids} of ${n} sealed bids in"><span class="pips" aria-hidden="true">${g.players.map((p) => `<i class="${p.hasBid ? 'on' : ''}"></i>`).join('')}</span>${inBids}/${n}</span>`;
  return `<li class="hx-round now k-${lot.kind}">
    <span class="hx-r"><span class="sr-only">Round </span>${g.round}<span class="sr-only">, now</span></span>
    <div class="hx-body"><p class="hx-main">${lotMini(lot)}<span class="hx-what">Up for auction: ${what}</span><span class="hx-chips">${status}</span></p></div>
  </li>`;
}

// The end: every score (the winners' in gold), and the hands turned face up.
function endEntry(c: Ctx) {
  const g = c.g, r = g.result;
  if (g.phase !== 'over' || !r) return '';
  const scores = r.scores.slice().sort((x, y) => y.total - x.total);
  const hands = g.players.filter((p) => p.endReveal && p.endReveal.length)
    .map((p) => `<span>${c.name(p.id)} <span class="hx-gems">${(p.endReveal ?? []).map((h) => gem(h)).join('')}</span></span>`);
  return `<li class="hx-round end">
    <span class="hx-r" aria-hidden="true">${ICON.crown}</span>
    <div class="hx-body">
      <p class="hx-main"><span class="hx-what hx-scores">${scores.map((s) => `<span class="${r.winners.includes(s.id) ? 'hx-win' : ''}">${c.name(s.id)} <b class="num">${s.total}</b></span>`).join('<i aria-hidden="true">·</i>')}</span></p>
      ${hands.length ? `<p class="hx-sub"><span class="hx-tie">turned over</span>${hands.join('<i aria-hidden="true">·</i>')}</p>` : ''}
    </div>
  </li>`;
}

// Games saved before past rounds were kept: their text log, by round.
function oldLog(g: View) {
  const rounds: { round: number; lines: string[] }[] = [];
  for (const l of g.log) {
    if (!rounds.length || rounds[rounds.length - 1].round !== l.round) rounds.push({ round: l.round, lines: [] });
    rounds[rounds.length - 1].lines.push(l.text);
  }
  return rounds.reverse().map((r) => `<li class="hx-round text"><span class="hx-r">${r.round}</span><div class="hx-body">${r.lines.map((t) => `<p class="hx-note">${esc(t.replace(/ \(bot\)/g, ''))}</p>`).join('')}</div></li>`).join('');
}

/** The history's list, newest first. */
export function historyList(g: View) {
  const past = g.pastRounds;
  if (!past) return `<ol class="hx">${oldLog(g)}</ol>`;
  const shown: Record<Gem, number>[] = [];
  const count = Object.fromEntries(g.gemTypes.map((t) => [t, 0])) as Record<Gem, number>;
  for (const r of past) {
    if (r.auction.revealed) count[r.auction.revealed] += 1;
    shown[r.auction.round - 1] = { ...count };
  }
  const c: Ctx = { g, name: names(g), shown, replayable: g.phase === 'over' && !!reviewOf(g) };
  // a won lot waiting for its reveal is not a past round yet
  const la = g.lastAuction;
  const pending = g.phase === 'reveal' && la && la.round === g.round && !past.some((r) => r.auction.round === la.round)
    ? roundEntry(c, { auction: la, claimed: [] }, past.length ? past[past.length - 1].auction.winner : null, true) : '';
  const rounds = past.map((r, i) => roundEntry(c, r, i ? past[i - 1].auction.winner : null, false)).reverse().join('');
  const body = endEntry(c) + nowEntry(c) + pending + rounds;
  return `<ol class="hx">${body || '<li class="hx-empty muted">Nothing yet: the first auction is under way.</li>'}</ol>`;
}

let drawerOpen = false;
/** Forgets that the history was open (another game is shown). */
export function resetDrawer() { drawerOpen = false; }

/** The drawer around it (on the table and in the replay). */
export function historyDrawer(g: View) {
  const done = g.pastRounds ? g.pastRounds.length : 0;
  const open = drawerOpen;
  return `<aside class="drawer ${open ? 'open' : ''}" aria-label="History" ${open ? '' : 'inert'}>
    <div class="drawer-head"><div><h2>History</h2>${g.pastRounds ? `<p class="muted small">${done} auction${done === 1 ? '' : 's'}${g.phase === 'over' && reviewOf(g) ? ' · click a round to replay it' : ' so far'}</p>` : ''}</div>
      <button class="icon ghost" id="closeDrawer" aria-label="Close history" title="Close (Esc)">${ICON.close}</button></div>
    <div class="log">${historyList(g)}</div>
  </aside>`;
}

/** Where the history is scrolled; call the result once the screen is drawn again to keep it there. */
export function keepLogScroll() {
  const el = document.querySelector('.drawer .log');
  const top = el ? el.scrollTop : 0;
  return () => { const now = document.querySelector('.drawer .log'); if (now) now.scrollTop = top; };
}

/** Opens or closes the history: focus goes into it, and back to its button when it closes. */
export function setDrawer(open: boolean) {
  drawerOpen = open;
  const d = document.querySelector('.drawer');
  if (!(d instanceof HTMLElement)) return;
  const wasIn = d.contains(document.activeElement);
  d.classList.toggle('open', open);
  d.inert = !open;
  if (open) document.getElementById('closeDrawer')?.focus({ preventScroll: true });
  else if (wasIn) document.getElementById('openDrawer')?.focus({ preventScroll: true });
}
export function wireDrawer() {
  const open = document.getElementById('openDrawer'), close = document.getElementById('closeDrawer');
  if (open) open.onclick = () => setDrawer(!drawerOpen);
  if (close) close.onclick = () => setDrawer(false);
}
