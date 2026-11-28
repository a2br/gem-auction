// The history drawer: the game as a ledger of auctions, newest first. Each
// round is its card, who won what and for how much, everyone's bid, how a tie
// was broken, the gem revealed (with what that colour was worth after it) and
// the missions taken. The round being played heads the list as it goes, and
// the end of the game tops it. Drawn from the game's past rounds; games saved
// before those were kept show their text log instead.

import { valueAt } from '../../ui/board.ts';
import { gem, missionGems, stakeSlots } from '../../ui/cards.ts';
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
  return `<span class="pcard lot ${lot.kind} hx-lot" title="${title}" aria-label="${title}">${face}</span>`;
}

// What the winner got, after "won".
function prize(a: LastAuction) {
  if (a.lot.kind === 'treasure') return a.taken.length ? `<span class="hx-gems">${a.taken.map((t) => gem(t)).join('')}</span>` : 'nothing';
  return a.lot.kind === 'loan' ? `the loan of ${a.lot.amount}` : `the investment <b>+${a.lot.amount}</b>`;
}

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

// Everyone's bid, highest first: the winner's in gold, others tied with it outlined.
function bids(c: Ctx, a: LastAuction) {
  const order = c.g.players.map((p) => p.id).filter((id) => a.bids[id] !== undefined).sort((x, y) => a.bids[y] - a.bids[x]);
  return `<div class="hx-bids" aria-label="Bids">${order.map((id) => {
    const cls = id === a.winner ? 'won' : a.bids[id] === a.bid ? 'tied' : '';
    return `<span class="hx-bid ${cls}"><span class="who">${c.name(id)}</span><b class="num">${a.bids[id]}</b></span>`;
  }).join('')}</div>`;
}

// How a tie was settled: clockwise from the previous winner, or the throws.
function tieNote(c: Ctx, a: LastAuction, prevWinner: string | null) {
  if (a.tieBreak === 'tie-clockwise') {
    return `<p class="hx-note"><span class="hx-ic" aria-hidden="true">↻</span>Tie at ${a.bid}: closest clockwise after ${prevWinner ? c.name(prevWinner) : 'the last winner'}</p>`;
  }
  if (a.tieBreak === 'rps' && a.rpsHistory) {
    const throws = a.rpsHistory.map((t) => `<span class="hx-throw">${t.map((x) => `<span>${EMO[x.choice]} ${esc(displayName(x.name))}</span>`).join('')}</span>`).join('');
    return `<p class="hx-note rps"><span class="hx-ic" aria-hidden="true">✊</span>Tie at ${a.bid}, settled by rock-paper-scissors ${throws}</p>`;
  }
  return '';
}

function roundEntry(c: Ctx, r: PastRound | { auction: LastAuction; claimed: PastRound['claimed'] }, prevWinner: string | null, live: boolean) {
  const a = r.auction;
  const after = c.shown[a.round - 1];
  const revealed = a.revealed
    ? `<p class="hx-note"><span class="hx-ic">${gem(a.revealed)}</span>Revealed ${a.revealed}${after ? `: worth <b class="num">${valueAt(c.g.chart.values, after[a.revealed]) ?? '–'}</b> each now` : ''}</p>`
    : live ? `<p class="hx-note muted"><span class="hx-ic" aria-hidden="true">…</span>${c.name(a.winner)} is revealing a gem</p>`
      : `<p class="hx-note muted"><span class="hx-ic" aria-hidden="true">–</span>No gem left in hand to reveal</p>`;
  const missions = r.claimed.map((m) => `<p class="hx-note mission"><span class="hx-ic">${ICON.star}</span>${c.name(m.playerId)} takes the mission <span class="hx-mgems">${missionGems(m.mission)}</span> <b>+${m.mission.reward}</b></p>`).join('');
  const num = c.replayable
    ? `<button class="hx-r" data-replay="${a.round - 1}" title="See round ${a.round} in the replay" aria-label="Round ${a.round}: see it in the replay">${a.round}</button>`
    : `<span class="hx-r" aria-label="Round ${a.round}">${a.round}</span>`;
  return `<li class="hx-round k-${a.lot.kind} ${live ? 'live' : ''}">
    ${num}
    <div class="hx-body">
      <p class="hx-head">${lotMini(a.lot)}<span><b>${c.name(a.winner)}</b> won ${prize(a)} for ${coin(a.bid)}</span></p>
      ${bids(c, a)}
      ${tieNote(c, a, prevWinner)}${revealed}${missions}
    </div>
  </li>`;
}

// The round being bid on (or tied on) right now.
function nowEntry(c: Ctx) {
  const g = c.g;
  const lot = g.lot;
  if (!lot || g.phase === 'over' || g.phase === 'reveal') return '';
  const stake = stakeSlots(g, lot).map((i) => gem(g.gemOffer[i])).join('');
  const what = lot.kind === 'treasure' ? `<span class="hx-gems">${stake}</span>` : lot.kind === 'loan' ? `the loan of ${lot.amount}` : `the investment <b>+${lot.amount}</b>`;
  const n = g.players.length, inBids = g.players.filter((p) => p.hasBid).length;
  const status = g.phase === 'rps' && g.rps && g.revealedBids
    ? `<p class="hx-note"><span class="hx-ic" aria-hidden="true">✊</span>Tie at ${g.revealedBids[g.rps.tied[0]]} between ${g.rps.tied.map(c.name).join(', ')}: rock-paper-scissors${g.rps.round > 1 ? `, throw ${g.rps.round}` : ''}</p>`
    : `<p class="hx-note"><span class="pips" aria-hidden="true">${g.players.map((p) => `<i class="${p.hasBid ? 'on' : ''}"></i>`).join('')}</span>${inBids} of ${n} sealed bids in</p>`;
  return `<li class="hx-round now k-${lot.kind}">
    <span class="hx-r" aria-label="Round ${g.round}, now">${g.round}</span>
    <div class="hx-body">
      <p class="hx-head">${lotMini(lot)}<span>Up for auction: ${what}</span><span class="hx-tag">Now</span></p>
      ${status}
    </div>
  </li>`;
}

// The end: the winners, every score, and the hands turned face up.
function endEntry(c: Ctx) {
  const g = c.g, r = g.result;
  if (g.phase !== 'over' || !r) return '';
  const scores = r.scores.slice().sort((x, y) => y.total - x.total);
  const hands = g.players.filter((p) => p.endReveal && p.endReveal.length)
    .map((p) => `<p class="hx-note"><span class="hx-ic" aria-hidden="true">✋</span>${c.name(p.id)} turns over <span class="hx-gems">${(p.endReveal ?? []).map((h) => gem(h)).join('')}</span></p>`).join('');
  return `<li class="hx-round end">
    <span class="hx-r" aria-hidden="true">${ICON.crown}</span>
    <div class="hx-body">
      <p class="hx-head"><span><b>Game over</b></span></p>
      <div class="hx-bids">${scores.map((s) => `<span class="hx-bid ${r.winners.includes(s.id) ? 'won' : ''}"><span class="who">${c.name(s.id)}</span><b class="num">${s.total}</b></span>`).join('')}</div>
      ${hands}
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

/** The drawer around it. */
export function historyDrawer(g: View, open: boolean) {
  const done = g.pastRounds ? g.pastRounds.length : 0;
  return `<aside class="drawer ${open ? 'open' : ''}" aria-label="History" ${open ? '' : 'aria-hidden="true"'}>
    <div class="drawer-head"><div><h2>History</h2>${g.pastRounds ? `<p class="muted small">${done} auction${done === 1 ? '' : 's'}${g.phase === 'over' && reviewOf(g) ? ' · click a round to replay it' : ' so far'}</p>` : ''}</div>
      <button class="icon ghost" id="closeDrawer" aria-label="Close history" title="Close (Esc)">${ICON.close}</button></div>
    <div class="log">${historyList(g)}</div>
  </aside>`;
}
