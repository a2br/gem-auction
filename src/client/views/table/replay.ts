// The replay of a finished game, round by round, every card face up: the
// third tab of the end of the game, on the same table.

import { localGame } from '../../play/local.ts';
import { page } from '../../state.ts';
import { boardHtml, chartTag, NONE_HELD, PER_TYPE, valueAt } from '../../ui/board.ts';
import { coins, collection, deck, gem, gemCard, lotCard, missionCard, missionInline, stakeSlots } from '../../ui/cards.ts';
import { announce, spoken } from '../../ui/announce.ts';
import { $$, $app, $roomInfo, enterScreen, PHONE_LAYOUT } from '../../ui/dom.ts';
import { rulesIfOpen, wireRules } from '../rules.ts';
import { keysModal, keysShown, setSheet, wireKeys } from '../shortcuts.ts';
import { historyDrawer, keepLogScroll, wireDrawer } from './history.ts';
import { morph, nameEl, vtName } from './morph.ts';
import type { Role } from './morph.ts';
import { railHtml, wireRail, wonGems } from './rail.ts';
import { finalTab, finalTabs, setFinalTab } from './results.ts';
import { displayName, esc, initial, list } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import { byColour, judged, netCls, playerIn, reviewCache, reviewOf, signed, worthText } from './review.ts';
import { EMO, seatTag } from './seat.ts';
import type { Player, Review, ReviewRound, Rps, RpsThrow, Snapshot, View } from '../../../game/types.ts';
import type { AnyView } from '../../state.ts';

// The replay: one step per round, showing the table as it was when the lot
// was turned over (every hand face up), everyone's sealed bid, and what
// happened; the last step is the end of the game. Faint gems on the value
// board are those still in hands: they all reach the board by the end.
//
// It is a tab of the end of the game, beside the scores and the breakdown:
// the top bar stays (its track at the round on show), the seats stand where
// the players sat, the auction, missions and value board where they were,
// and the dock at the bottom holds the rounds. Opening and closing it, the
// table changes shape; a step moves what the round moved (morph.ts).
let replay: { key: string | null; idx: number } | null = null; // while open; idx = round index, rounds.length = the end
let lastAt: { key: string | null; idx: number } | null = null; // where the replay was closed: the tab opens there again
let shownIdx = -1; // the step on screen (a step asked for is drawn a moment later, by the transition)
let rpSaid: string | null = null; // the step last read out (each is read once, as it comes up)

/** Opens the replay at this round index (by default where it was last left), or steps there if it is open. */
export function openReplay(idx?: number) {
  const rev = reviewCache.rev;
  if (!rev) return;
  if (replay) { if (idx !== undefined) setFrame(idx); return; }
  const at = idx ?? (lastAt && lastAt.key === reviewCache.key ? lastAt.idx : 0);
  replay = { key: reviewCache.key, idx: Math.max(0, Math.min(rev.rounds.length, at)) };
  morph('enter', () => page.redraw(), zoneNames);
}
/** Back to the scoreboard (the tab it was on, unless one is given). */
export function closeReplay(tab = finalTab()) {
  if (!replay) return;
  const wasIn = $app.contains(document.activeElement);
  lastAt = { ...replay };
  setFinalTab(tab);
  morph('leave', () => {
    replay = rpSaid = null;
    shownIdx = -1;
    page.redraw();
    // focus was in the replay: it goes to the tab now on show
    if (wasIn && (!document.activeElement || document.activeElement === document.body)) document.getElementById(`finalTab-${tab}`)?.focus({ preventScroll: true });
  }, zoneNames);
}
/** Shows the round at this index (rounds.length: the end). */
export function setFrame(i: number) {
  const rev = reviewCache.rev;
  if (!replay || !rev) return;
  const to = Math.max(0, Math.min(rev.rounds.length, i));
  if (to === replay.idx) return;
  const from = shownIdx < 0 ? replay.idx : shownIdx;
  replay.idx = to; // a quick second step goes on from here
  morph(to > from ? 'fwd' : 'back', () => page.redraw(), (role) => stepNames(rev, from, to, role));
}
export const stepReplay = (d: number) => { if (replay) setFrame(replay.idx + d); };

/** The end of the game's tabs: Replay opens it, the others close it. */
export function wireFinalTabs() {
  $$('[data-final-tab]').forEach((b) => (b.onclick = () => {
    const t = b.dataset.finalTab;
    if (t === 'replay') return openReplay();
    const tab = t === 'breakdown' ? 'breakdown' : 'scores';
    if (replay) return closeReplay(tab);
    setFinalTab(tab);
    page.redraw();
  }));
}

// What the transitions move (morph.ts). Opening or closing the replay, the
// parts of the table: the missions, the auction (the scoreboard, then the
// round), the value board, each seat (yours comes in: your dock becomes the
// rounds), the dock.
function zoneNames() {
  const root = $app.querySelector(':is(.table, .replay)');
  if (!root) return;
  nameEl(root.querySelector(':scope > .missions-zone'), 'vt-z-missions');
  nameEl(root.querySelector(':scope > .stage'), 'vt-z-stage');
  nameEl(root.querySelector(':scope > .values'), 'vt-z-values');
  nameEl(root.querySelector(':scope > :is(.dock, .rp-dock)'), 'vt-z-dock');
  root.querySelectorAll<HTMLElement>(':is(.opps, .rp-seats) [data-k^="seat:"]').forEach((el) => nameEl(el, vtName(el.dataset.k ?? '')));
}
// A step: every piece keeps its key (the same card, chip or mission), and the
// story under the auction slides along. A step to the next round or back
// also moves what that round moved: the gems won from the offer to the
// winner's collection, a loan or investment card to it, the gem revealed from
// the hand to its step on the value board (missions taken keep their key:
// the card becomes the chip). The treasure card leaves; new cards come in.
function stepNames(rev: Review, from: number, to: number, role: Role) {
  const root = $app.querySelector('.replay');
  if (!root) return;
  const at = role === 'old' ? from : to;
  root.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => nameEl(el, vtName(el.dataset.k ?? '')));
  nameEl(root.querySelector('.rp-story'), 'vt-rp-story');
  nameEl(root.querySelector('.rp-head'), 'vt-rp-head');
  if (Math.abs(to - from) !== 1) return;
  const early = Math.min(from, to);
  const fr = rev.rounds[early];
  const a = fr && fr.auction;
  if (!a) return;
  const st = fr.start;
  const isEarly = at === early;
  const k = (key: string) => root.querySelector(`[data-k="${key}"]`);
  const w = a.winner;
  if (a.lot.kind === 'treasure') {
    const slots = stakeSlots(st, st.lot);
    const seen = new Set<string>();
    a.taken.forEach((x, j) => {
      const chip = `cg:${w}:${x}`;
      if (slots[j] === undefined) return;
      // two gems of one colour: the chip takes the first, the second goes
      if (seen.has(chip)) { if (isEarly) nameEl(k(`offer:${slots[j]}`), `vt-gone-${j}`); return; }
      seen.add(chip);
      nameEl(isEarly ? k(`offer:${slots[j]}`) : k(chip), vtName(chip));
    });
    if (isEarly) nameEl(k('lot'), 'vt-lot-gone');
  } else {
    const chip = `lc:${w}:${a.lot.kind}`;
    nameEl(isEarly ? k('lot') : k(chip), vtName(chip));
  }
  if (a.revealed) {
    const step = root.querySelector(`[data-k="vd:${a.revealed}"]`)?.children[st.valueDisplay[a.revealed]];
    nameEl(isEarly ? root.querySelector(`[data-k="seat:${w}"] .rp-out`) : step, 'vt-reveal');
  }
}

// Each rock-paper-scissors throw and what it did (display only; the engine decided the winner).
function rpsThrows(history: RpsThrow[][], nm: (name: string) => string) {
  const beats: Record<Rps, Rps> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  return history.map((picks) => {
    const shapes = [...new Set(picks.map((x) => x.choice))];
    let then = 'again';
    if (shapes.length === 2) {
      const win = beats[shapes[0]] === shapes[1] ? shapes[0] : shapes[1];
      const ws = picks.filter((x) => x.choice === win).map((x) => nm(x.name));
      then = ws.length === 1 ? `${ws[0]} wins` : `${list(ws)} play on`;
    }
    return `<span class="rp-throw">${picks.map((x) => `<span title="${x.choice}">${EMO[x.choice]}</span> ${nm(x.name)}`).join(' · ')} → ${then}</span>`;
  }).join('');
}

type StoryLine = [string, string];
function rpStory(st: Snapshot, fr: ReviewRound, rev: Review, g: View): { head: string; lines: StoryLine[] } {
  const a = fr.auction;
  const vals = g.chart.values;
  const nm = (id: string) => `<b>${esc(displayName(playerIn(st, id).name))}</b>`;
  const nmByName = (n: string) => `<b>${esc(displayName(n))}</b>`;
  if (!a) return { head: 'Bidding', lines: [] };
  const lines: StoryLine[] = [];
  const bids = st.players.map((p): [string, number] => [p.id, a.bids[p.id]]).sort((x, y) => y[1] - x[1]);
  lines.push(['Bids', bids.map(([id, b]) => `<span class="rp-bid ${id === a.winner ? 'won' : ''}">${nm(id)} <span class="num">${b}</span></span>`).join('')]);
  const tied = st.players.filter((p) => a.bids[p.id] === a.bid).map((p) => p.id);
  if (a.tieBreak === 'tie-clockwise') {
    // a tie broken clockwise always follows an earlier auction, so there is a last winner
    const prev = st.players[st.prevWinner ?? -1];
    lines.push(['Tie', `${list(tied.map(nm))} bid ${a.bid}. A tie goes to the tied player closest clockwise after the last auction’s winner, ${nm(prev.id)}: ${nm(a.winner)}.`]);
  } else if (a.tieBreak === 'rps') {
    lines.push(['Tie', `${list(tied.map(nm))} bid ${a.bid} in the first auction: rock-paper-scissors.<span class="rp-throws">${rpsThrows(a.rpsHistory || [], nmByName)}</span>`]);
  }
  const next = fr.second != null && fr.second < a.bid ? ` <span class="muted">Next highest bid: ${fr.second}.</span>` : '';
  if (a.lot.kind === 'treasure') lines.push(['Won', `${nm(a.winner)} pays ${a.bid} and takes ${a.taken.map((x) => gem(x)).join(' + ') || 'nothing'}.${next}`]);
  else if (a.lot.kind === 'loan') lines.push(['Won', `${nm(a.winner)} takes the loan for ${a.bid}: gets ${a.lot.amount} − ${a.bid} = ${a.lot.amount - a.bid} now, repays ${a.lot.amount} at the end.${next}`]);
  else lines.push(['Won', `${nm(a.winner)} locks ${a.bid} on the investment: it comes back with +${a.lot.amount} at the end.${next}`]);
  if (a.revealed) {
    const n0 = st.valueDisplay[a.revealed];
    const after = valueAt(vals, n0 + 1);
    lines.push(['Reveal', `${nm(a.winner)} reveals ${gem(a.revealed)} from hand: ${a.revealed} goes from ${valueAt(vals, n0)} to ${after === null ? `nothing (all ${PER_TYPE} revealed, nobody can hold it)` : `${after} per gem`}.`]);
  } else lines.push(['Reveal', `${nm(a.winner)}’s hand is empty: nothing to reveal.`]);
  for (const c of fr.claimed) lines.push(['Mission', `${nm(c.playerId)} completes ${missionInline(c.mission)}: +${c.mission.reward} at the end.`]);
  const finalResult = rev.final.result;
  if (judged(fr) && finalResult) {
    const h = fr.hindsight;
    const R = rev.rounds.length;
    const txt = a.lot.kind === 'treasure' ? `Worth at the end: ${worthText(fr, finalResult.values)}, for ${a.bid} paid`
      : a.lot.kind === 'loan' ? `The ${a.lot.amount} is repaid in full, so the loan cost its bid`
      : `The ${a.bid} locked comes back${R > fr.round ? ` after ${R - fr.round} more round${R - fr.round > 1 ? 's' : ''}` : ''}, with the bonus`;
    lines.push(['Hindsight', `${txt}: <b class="${netCls(h.net)}">${signed(h.net)}</b> for ${nm(a.winner)}.`]);
  }
  const head = a.lot.kind === 'treasure' ? `${nm(a.winner)} wins ${a.taken.map((x) => gem(x)).join(' + ')} for ${a.bid}`
    : a.lot.kind === 'loan' ? `${nm(a.winner)} takes the loan of ${a.lot.amount} for ${a.bid}`
    : `${nm(a.winner)} wins the investment (+${a.lot.amount}) for ${a.bid}`;
  return { head, lines };
}

function rpEndStory(st: Snapshot, g: View): { head: string; lines: StoryLine[] } {
  const r = st.result;
  if (!r) return { head: '', lines: [] }; // the end of a finished game has its result
  const nm = (id: string) => `<b>${esc(displayName(playerIn(st, id).name))}</b>`;
  const sorted = r.scores.slice().sort((x, y) => y.total - x.total);
  const best = sorted[0].total;
  const ws = r.winners.map(nm);
  const held = st.players.filter((p) => p.hand.length);
  const out = g.gemTypes.filter((t) => st.valueDisplay[t] >= PER_TYPE);
  const lines: StoryLine[] = [
    ['Hands', held.length ? `Every hand is revealed onto the value board: ${held.map((p) => `${nm(p.id)} ${p.hand.slice().sort(byColour).map((x) => gem(x)).join('')}`).join(' · ')}.` : 'Every hand was already empty.'],
    ['Values', `${g.gemTypes.filter((t) => st.valueDisplay[t] < PER_TYPE).map((t) => `${gem(t)} ${r.values[t]}`).join(' · ')}${out.length ? ` · ${out.map((t) => gem(t)).join('')} all ${PER_TYPE} revealed, ${NONE_HELD}` : ''}`],
    ['Scores', sorted.map((x) => `<span class="rp-bid ${r.winners.includes(x.id) ? 'won' : ''}">${nm(x.id)} <span class="num">${x.total}</span></span>`).join('')],
  ];
  return { head: `Game over: ${list(ws)} win${ws.length > 1 ? '' : 's'} with ${best}`, lines };
}

// A seat as the table draws it (seat.ts), but face up: the hand shows its
// gems (the one revealed this round outlined), the token the sealed bid.
function rpSeat(st: Snapshot, p: Player, fr: ReviewRound | null, g: View, end: boolean, kind: string | null | undefined) {
  const i = st.players.indexOf(p);
  const a = fr && fr.auction;
  const bid = a ? a.bids[p.id] : null;
  const won = !!a && a.winner === p.id;
  const tiedLost = !!a && !won && bid === a.bid;
  const L = localGame();
  const multi = L && L.humans.length > 1;
  const hand = p.hand.slice().sort(byColour);
  const out = won && a.revealed ? hand.indexOf(a.revealed) : -1;
  const result = st.result;
  const score = end && result ? result.scores.find((x) => x.id === p.id)?.total : null;
  const name = esc(displayName(p.name));
  const token = end ? `<span class="rp-total" title="Final total">${score}</span>`
    : a ? `<div class="token up ${won ? 'won' : tiedLost ? 'tied' : ''}" title="${name} bid ${bid}">${bid}</div>` : '';
  const label = end ? (result && result.winners.includes(p.id) ? 'wins' : 'total')
    : won ? (a.tieBreak ? 'won the tie' : 'won') : tiedLost ? 'lost the tie' : '';
  // the bot's level, also on hover over the name (wide screens show the tag only to screen readers)
  const tag = seatTag(p, kind);
  const level = tag.replace(/<[^>]*>/g, '');
  const n = hand.length;
  return `<div class="seat-zone rp-seat ${won ? 'won' : ''}" data-k="seat:${p.id}" role="group" aria-label="${name}">
    <div class="seat-head">
      <span class="avatar ${p.isBot ? 'bot' : ''}" aria-hidden="true">${esc(initial(p.name))}</span>
      <span class="seat-name"${level ? ` title="${name}: ${level}"` : ''}><b>${name}</b>${tag}${p.id === g.me && !p.isBot && !multi ? '<span class="tag you">you</span>' : ''}${!end && st.prevWinner === i ? `<span class="crown" title="Won the last auction (ties go clockwise from here)">${ICON.crown}</span>` : ''}</span>
      ${coins(p.coins)}
    </div>
    <div class="seat-status"><span class="bidslot">${token}</span><span class="bidlabel">${label}</span>
      <div class="seat-coll">${collection(g, p)}</div>
      <span class="seat-hand rp-hand ${n ? '' : 'none'}" title="${end ? 'Revealed at the end' : `Hand: ${n} gem${n === 1 ? '' : 's'}`}"><span class="rp-cap">${end && n ? 'at the end' : 'hand'}</span>${hand.map((h, k) => gemCard(h, `xs ${k === out ? 'rp-out' : ''} ${end ? 'rp-faded' : ''}`, k === out ? 'title="Revealed this round"' : '')).join('') || '<span class="empty-zone">empty</span>'}</span>
    </div>
  </div>`;
}

// One step of the replay (i = round index, rounds.length = the end), with the
// parts whose height changes from round to round as HTML.
function rpFrame(view: AnyView, g: View, rev: Review, i: number) {
  const R = rev.rounds.length;
  const fr = i === R ? null : rev.rounds[i];
  const end = !fr;
  const st = fr ? fr.start : rev.final;
  const a = fr && fr.auction;
  const nameOf = (id: string) => displayName(playerIn(st, id).name);
  const myIdx = Math.max(0, st.players.findIndex((p) => p.id === g.me));
  const order = st.players.slice(myIdx).concat(st.players.slice(0, myIdx));
  const story = fr ? rpStory(st, fr, rev, g) : rpEndStory(st, g);
  const claimed = new Map((fr ? fr.claimed : []).map((c) => [c.mission.id, c.playerId]));
  const ghosts = end ? null : Object.fromEntries(g.gemTypes.map((t) => [t, st.players.reduce((n, p) => n + p.hand.filter((x) => x === t).length, 0)]));
  return {
    fr, end, st, a, nameOf, order,
    seats: order.map((p) => rpSeat(st, p, fr, g, end, view.seats.find((s) => s.id === p.id)?.bot)).join(''),
    story: `<h3 class="rp-head">${story.head}</h3>
      <dl class="rp-lines">${story.lines.map(([k, v]) => `<div class="rp-line ${k === 'Hindsight' ? 'hind' : ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
    missions: st.missions.map((m) => { const by = claimed.get(m.id); return `<div class="rp-mission ${by !== undefined ? 'claimed' : ''}">${missionCard(m, null)}${by !== undefined ? `<span class="rp-claim">→ ${esc(nameOf(by))}</span>` : ''}</div>`; }).join('') || '<span class="empty-zone">All claimed</span>',
    values: `<div class="zone-head"><h2>Values</h2>${chartTag(g.chart)}</div>
      ${boardHtml(g.chart, g.gemTypes, st.valueDisplay, { ghosts, next: a && a.revealed })}
      <p class="rp-legend">${end ? 'Final values: every hand is on the board.' : `Faint gems are still in hands. They all reach the board by the end, so the number after → is each colour’s final value.${a && a.revealed ? ' The gold outline is the gem revealed this round.' : ''}`}</p>`,
  };
}

// Stepping through the replay moves nothing but what the round changed. The
// parts whose height changes from round to round (the seats as collections
// wrap, the story under the auction, the missions as they are claimed, the
// value board) each keep the height of their tallest round, so the auction
// cards between them hold still. Measured once per replay and width: every
// round's version is laid out out of sight at that part's width. Not on
// phones, held upright or sideways (PHONE_LAYOUT): there the auction comes
// first (in its column) with nothing above it that changes,
// and a story kept as tall as the longest would leave a gap under most.
const RP_PINS = [['seats', '.rp-seats'], ['story', '.rp-story'], ['missions', '.missions-zone .mission-grid'], ['values', '.zone.values']] as const;
type RpPart = (typeof RP_PINS)[number][0];
let rpPinned: { key: string; h: Record<RpPart, number> } | null = null;
let rpRepin: (() => void) | null = null; // the replay on screen, measured again after a resize

function pinReplay(view: AnyView, g: View, rev: Review, key: string | null) {
  const root = document.querySelector<HTMLElement>('.replay');
  if (!root) return;
  const parts = RP_PINS.map(([k, sel]) => [k, root.querySelector<HTMLElement>(sel)] as const);
  if (matchMedia(PHONE_LAYOUT).matches) {
    for (const [, el] of parts) if (el) el.style.minHeight = '';
    return;
  }
  const widthsNow = () => parts.map(([, el]) => (el ? el.getBoundingClientRect().width : 0));
  let frames: ReturnType<typeof rpFrame>[] | null = null;
  for (let pass = 0; pass < 2; pass++) {
    const widths = widthsNow();
    const layout = `${key}|${widths.map((w) => w.toFixed(1)).join(',')}`;
    if (!rpPinned || rpPinned.key !== layout) {
      frames ||= Array.from({ length: rev.rounds.length + 1 }, (_, i) => rpFrame(view, g, rev, i));
      const box = document.createElement('div');
      box.className = 'rp-sizer';
      box.setAttribute('aria-hidden', 'true');
      box.innerHTML = frames.map((f) => parts.map(([k, el], j) => (el ? `<div class="${el.className}" data-part="${k}" style="width:${widths[j]}px">${f[k]}</div>` : '')).join('')).join('');
      root.append(box);
      const h: Record<RpPart, number> = { seats: 0, story: 0, missions: 0, values: 0 };
      box.querySelectorAll<HTMLElement>('[data-part]').forEach((el) => {
        const k = el.dataset.part as RpPart;
        h[k] = Math.max(h[k], Math.ceil(el.getBoundingClientRect().height));
      });
      box.remove();
      rpPinned = { key: layout, h };
    }
    for (const [k, el] of parts) if (el) el.style.minHeight = `${rpPinned.h[k]}px`;
    // the taller page can bring a scrollbar, which narrows every part: then measure again
    if (widthsNow().every((w, j) => w === widths[j])) break;
  }
}
let rpResizeTimer: number | undefined;
// After a resize, the replay on screen is measured again (main.ts listens).
export function repinReplaySoon() {
  clearTimeout(rpResizeTimer);
  rpResizeTimer = setTimeout(() => { if (replay && rpRepin) rpRepin(); }, 150);
}

/** n with figure spaces in front, as many digits as max: with tabular figures, the same width for every n up to max. */
const padTo = (n: number, max: number) => String(n).padStart(String(max).length, '\u2007');

function renderReplay(view: AnyView, g: View, rev: Review, rp: NonNullable<typeof replay>) {
  const R = rev.rounds.length;
  const idx = Math.max(0, Math.min(R, rp.idx));
  rp.idx = idx;
  const { fr, end, st, nameOf, order, ...parts } = rpFrame(view, g, rev, idx);
  document.title = `Replay · ${fr ? `Round ${fr.round}` : 'End'} · Gem Auction`;
  const focusId = document.activeElement && document.activeElement.id;

  const chip = (r: ReviewRound, i: number) => {
    const x = r.auction;
    const what = !x ? '' : x.lot.kind === 'treasure' ? x.taken.map((t) => gem(t)).join('') : x.lot.kind === 'loan' ? `L${x.lot.amount}` : `+${x.lot.amount}`;
    const label = !x ? `Round ${r.round}` : `Round ${r.round}: ${nameOf(x.winner)} won ${x.lot.kind === 'treasure' ? x.taken.join(' and ') : x.lot.kind === 'loan' ? `the loan of ${x.lot.amount}` : `the investment +${x.lot.amount}`} for ${x.bid}`;
    return `<button class="rp-chip k-${x ? x.lot.kind : 'none'} ${i === idx ? 'on' : ''}" id="rpf-${i}" data-frame="${i}" title="${esc(label)}" aria-label="${esc(label)}" ${i === idx ? 'aria-current="step"' : ''}>
      <span class="rp-cr">${r.round}</span><span class="rp-cw" aria-hidden="true">${what}</span><span class="rp-ci" aria-hidden="true">${x ? esc(nameOf(x.winner).slice(0, 3)) : ''}</span></button>`;
  };
  const rounds = `<nav class="rp-time" aria-label="Rounds"><div class="rp-strip">${rev.rounds.map(chip).join('')}
    <button class="rp-chip k-end ${end ? 'on' : ''}" id="rpf-${R}" data-frame="${R}" aria-label="End of the game" ${end ? 'aria-current="step"' : ''}><span class="rp-cr">End</span><span class="rp-cw" aria-hidden="true">${ICON.crown}</span><span class="rp-ci"></span></button></div></nav>`;

  const lot = fr ? st.lot : null;
  const stake = stakeSlots(st, lot);
  const stage = `<section class="zone stage rp-stage" aria-label="Auction">
    <div class="zone-head"><h2>${fr ? `Round <span class="num">${padTo(fr.round, R)}</span> <span class="muted">of ${R}</span>` : 'End of the game'}</h2>${finalTabs('replay')}</div>
    <div class="stage-row">
      ${deck(st.auctionDeck.length, 'aucback', 'Auction deck', 'aucdeck')}
      <div class="lot-slot"><div class="lot-wrap">${lotCard(lot, 'lg', 'data-k="lot"')}</div></div>
      <div class="stage-arrow ${lot && lot.kind === 'treasure' ? '' : 'off'}" aria-hidden="true">${ICON.arrow}</div>
      <div class="offer ${lot && lot.kind === 'treasure' ? '' : 'idle'}" role="group" aria-label="Gem offer">
        ${[0, 1].map((i) => `<div class="offer-slot ${stake.includes(i) ? 'stake' : ''}">${gemCard(st.gemOffer[i], 'lg', `data-k="offer:${i}"`)}<span class="slot-label">${i === 0 ? '1st' : '2nd'}</span></div>`).join('')}
      </div>
      ${deck(st.gemDeck.length, 'gemback', 'Gem deck', 'gemdeck')}
    </div>
    <div class="rp-story">${parts.story}</div>
  </section>`;

  const missions = `<section class="zone missions-zone" aria-label="Missions">
    <div class="zone-head"><h2>Missions</h2></div>
    <div class="mission-grid">${parts.missions}</div>
  </section>`;
  const values = `<section class="zone values" aria-label="Value board">${parts.values}</section>`;

  // the dock: the rounds, between the steps back and on. Where you are is
  // drawn over its widest versions (the last round, the end), kept out of
  // sight, so its width never changes and the strip beside it stays put.
  const pos = (round: number | null, ghost = false) => `<span ${ghost ? 'class="unseen" aria-hidden="true"' : ''}>${round !== null
    ? `<b>Round <span class="num">${padTo(round, R)}</span></b> <span class="muted">of ${R}</span>`
    : `<b>End</b> <span class="muted">after ${R} rounds</span>`}</span>`;
  const dock = `<section class="rp-dock" aria-label="Replay">
    <button id="rpPrev" ${idx === 0 ? 'disabled' : ''} aria-label="Previous round">${ICON.left}<span class="lbl">Previous</span></button>
    <div class="rp-pos">${pos(fr ? fr.round : null)}${pos(R, true)}${pos(null, true)}</div>
    ${rounds}
    <button class="primary" id="rpNext" ${end ? 'disabled' : ''} aria-label="Next round"><span class="lbl">Next</span>${ICON.arrow}</button>
  </section>`;

  setSheet({ on: 'replay' });
  // the top bar of the table, its track at this round
  const left = st.gemDeck.length + st.gemOffer.filter(Boolean).length;
  const up = fr ? stakeSlots(st, lot).map((i) => st.gemOffer[i]).filter((x) => x !== null) : [];
  $roomInfo.innerHTML = railHtml(view, g, { won: wonGems(g.gemTypes, st.players), up, left, round: fr ? fr.round : R, over: end });
  const restoreLog = keepLogScroll();
  enterScreen('replay'); // opens at the top (on a phone, the auction)
  $app.innerHTML = `<div class="replay n${order.length}" style="--n:${order.length}">
    <h1 class="sr-only">Replay, ${fr ? `round ${fr.round} of ${R}` : 'end of the game'}</h1>
    <section class="rp-seats" aria-label="Players, clockwise">${parts.seats}</section>
    ${missions}
    ${stage}
    ${values}
    ${dock}
  </div>
  ${historyDrawer(g)}
  ${rulesIfOpen()}
  ${keysShown() ? keysModal() : ''}`;
  shownIdx = idx;
  restoreLog();
  wireKeys();
  wireRules();
  wireDrawer();
  wireRail(view);
  wireFinalTabs();
  $$('[data-replay]').forEach((b) => (b.onclick = () => setFrame(Number(b.dataset.replay))));

  rpRepin = () => pinReplay(view, g, rev, rp.key);
  rpRepin();

  const on = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('rpPrev', () => stepReplay(-1));
  on('rpNext', () => stepReplay(1));
  $$('[data-frame]').forEach((b) => (b.onclick = () => setFrame(Number(b.dataset.frame))));
  // keep the current round in view in the strip, without scrolling the page
  const strip = document.querySelector('.rp-strip');
  const cur = document.getElementById(`rpf-${idx}`);
  if (strip && cur) strip.scrollLeft = cur.offsetLeft - (strip.clientWidth - cur.offsetWidth) / 2;
  const f = focusId && document.getElementById(focusId);
  if (f && !('disabled' in f && f.disabled)) f.focus({ preventScroll: true });
  else if (!f || document.activeElement === document.body) document.getElementById(end ? 'rpPrev' : 'rpNext')?.focus({ preventScroll: true });
  // what happened in this round, read out
  const step = `${rp.key}:${idx}`;
  if (step !== rpSaid) { rpSaid = step; announce(`${fr ? `Round ${fr.round} of ${R}.` : 'End of the game.'} ${spoken(parts.story)}`); }
}

export const replayOpen = () => !!replay;
/** Closes the replay without drawing (the screen is being reset). */
export const forgetReplay = () => { replay = rpSaid = lastAt = null; shownIdx = -1; };
/** Draws the replay if it is open for this game (true); a replay of another game is closed. */
export function showReplay(view: AnyView, g: View) {
  if (!replay) return false;
  const rev = reviewOf(g);
  if (rev && reviewCache.key === replay.key) { renderReplay(view, g, rev, replay); return true; }
  replay = null; // that game is gone (new game, back to the lobby)
  return false;
}
