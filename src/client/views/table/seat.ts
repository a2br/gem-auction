// A player at the table, and bits of the table shared with the replay.

import { watching } from '../../play/local.ts';
import { backCard, coins, collection, gem, gemCard } from '../../ui/cards.ts';
import { displayName, esc, initial, isBotName } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import { botTag } from '../../ui/pickers.ts';
import type { OwnPlayerView, PlayerView, Rps, View } from '../../../game/types.ts';

export const EMO: Record<Rps, string> = { rock: '✊', paper: '✋', scissors: '✌️' };
export const RPS_CHOICES: Rps[] = ['rock', 'paper', 'scissors'];
export const pl = (g: View, id: string) => {
  const p = g.players.find((x) => x.id === id);
  if (!p) throw new Error(`No player ${id} in this game`);
  return p;
};
export const isOwn = (p: PlayerView): p is OwnPlayerView => p.hand !== null;

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** Each player's place in a finished game (equal totals share a place). */
export function ranks(g: View): Record<string, number> {
  const out: Record<string, number> = {};
  const r = g.result;
  if (!r) return out;
  const sorted = r.scores.slice().sort((a, b) => b.total - a.total);
  sorted.forEach((s, i) => { out[s.id] = i > 0 && s.total === sorted[i - 1].total ? out[sorted[i - 1].id] : i + 1; });
  return out;
}
/** A seat's final score and place, where its coins were during the game. */
export function finalScore(g: View, id: string, cls = '') {
  const r = g.result;
  const s = r && r.scores.find((x) => x.id === id);
  if (!r || !s) return '';
  const place = ranks(g)[id];
  const won = r.winners.includes(id);
  return `<span class="final-score ${won ? 'win' : ''} ${cls}" data-k="score:${id}" title="Final score: ${s.total} coins, ${ordinal(place)}${won ? ' (winner)' : ''}">
    <span class="place" aria-hidden="true">${won ? ICON.crown : place}</span><b class="num">${s.total}</b><span class="sr-only"> coins, ${ordinal(place)}</span></span>`;
}

// A seat's bot tag; watching bots, each one's name is already its level.
export const seatTag = (p: { name: string; isBot: boolean }, kind: string | null | undefined) => (!(p.isBot || isBotName(p.name)) || watching() ? '' : botTag(kind));

// Bid token beside a seat: a check mark once they have bid (amount hidden),
// animated dots while they decide, the amount once bids are revealed.
export const bidSlot = (g: View, p: PlayerView) => `<span class="bidslot" data-k="bid:${p.id}">${bidToken(g, p)}</span>`;
function bidToken(g: View, p: PlayerView) {
  if (g.phase === 'bidding') {
    return p.hasBid ? '<div class="token down" title="Has bid (amount secret)"><span aria-hidden="true">✓</span><span class="sr-only">has bid</span></div>'
      : '<div class="token wait" title="Still deciding"><i></i><i></i><i></i><span class="sr-only">still deciding</span></div>';
  }
  if (g.phase === 'rps' && g.revealedBids) {
    const tied = !!g.rps && g.rps.tied.includes(p.id);
    return `<div class="token up ${tied ? 'tied' : ''}" title="Bid"><span class="sr-only">bid </span>${g.revealedBids[p.id]}${tied ? '<span class="sr-only">, tied</span>' : ''}</div>`;
  }
  const la = g.lastAuction;
  if (la && g.phase === 'reveal') return `<div class="token up ${la.winner === p.id ? 'won' : ''}" title="Bid"><span class="sr-only">bid </span>${la.bids[p.id]}${la.winner === p.id ? '<span class="sr-only">, won</span>' : ''}</div>`;
  return '';
}
// Short status beside the token, only when the token alone doesn't say it.
function bidLabel(g: View, p: PlayerView) {
  if (g.phase === 'rps' && g.rps && g.rps.tied.includes(p.id) && !g.rps.chosen.includes(p.id)) return 'Choosing…';
  if (g.phase === 'reveal' && g.pendingReveal === p.id) return 'Revealing…';
  return '';
}

/** The crown of the last auction's winner. */
export const crown = (id: string) => `<span class="crown" data-k="crown:${id}" title="Won the last auction">${ICON.crown}<span class="sr-only">won the last auction</span></span>`;

// follow: watching bots, a button that turns the table to this seat.
export function seat(g: View, p: PlayerView, kind: string | null | undefined, follow = false) {
  const acting = g.phase !== 'bidding' && g.phase !== 'over' && g.waitingOn.includes(p.id);
  // at the end every hand goes face up into the value display (endReveal: what it held)
  const handCards = p.endReveal ? `<span class="revealed" title="Revealed at the end"><span class="sr-only">revealed at the end: </span>${p.endReveal.map((h) => gem(h)).join('')}</span>`
    : p.hand ? p.hand.map((h, i) => gemCard(h, 'xs', `data-k="hc:${p.id}:${i}"`)).join('')
      : Array.from({ length: p.handCount }, (_, i) => backCard('xs', `data-k="hc:${p.id}:${i}"`)).join('');
  const handSaid = p.endReveal ? '' : `<span class="sr-only">${p.handCount} gem${p.handCount === 1 ? '' : 's'} in hand${p.hand ? ':' : ''}</span>`;
  const status = bidLabel(g, p);
  // the bot's level, also on hover over the name (wide screens show the tag only to screen readers)
  const tag = seatTag(p, kind);
  const level = tag.replace(/<[^>]*>/g, '');
  return `<div class="seat-zone ${acting ? 'acting' : ''} ${g.phase === 'bidding' && p.hasBid ? 'has-bid' : ''}" data-k="seat:${p.id}" role="group" aria-label="${esc(displayName(p.name))}">
    <div class="seat-head">
      <span class="avatar ${p.isBot ? 'bot' : ''}" aria-hidden="true">${esc(initial(p.name))}</span>
      <span class="seat-name"${level ? ` title="${esc(displayName(p.name))}: ${level}"` : ''}><b>${esc(displayName(p.name))}</b>${tag}${g.prevWinner === p.id ? crown(p.id) : ''}</span>
      ${follow ? `<button class="small ghost icon follow" data-follow="${esc(p.id)}" title="Follow ${esc(displayName(p.name))}: the table turns to its seat" aria-label="Follow ${esc(displayName(p.name))}">${ICON.eye}</button>` : ''}
      ${g.phase === 'over' && g.result ? finalScore(g, p.id) : coins(p.coins, '', `coins:${p.id}`)}
    </div>
    <div class="seat-status">${bidSlot(g, p)}<span class="bidlabel">${status}</span>
      <div class="seat-coll">${collection(g, p)}</div>
      <span class="seat-hand" data-k="hand:${p.id}" title="Hand: ${p.handCount} secret gem${p.handCount === 1 ? '' : 's'}">${handSaid}${handCards}${p.endReveal ? '' : `<span class="hand-n" aria-hidden="true">${p.handCount}</span>`}</span>
    </div>
  </div>`;
}

// On wide screens an opponent's seat is one line, what they own between the
// name and the hand, and that line is cut where it ends. So a collection too
// long for it first drops the words on its loan and investment chips (their
// look and sign still say which, the title too); still too long, every seat
// takes two rows, what they own under the name line; and as a last resort
// that row wraps. Nothing is ever cut off. Measured after every redraw (before
// the table moves: cards fly to where the chips are) and after a resize.
// Once in two rows the seats stay so for the rest of the game, as long as the
// window is no wider: collections only grow, and the line also holds what
// comes and goes ("Revealing…", the bids), which would have them jump between
// one row and two. Where seats already wrap (phones, tablets) nothing
// overflows, so nothing changes.
const fit = { game: '', round: 0, stackedAt: 0 }; // stackedAt: the window's width when the seats took two rows
export function fitSeats(game = fit.game, round = fit.round) {
  if (game !== fit.game || round < fit.round) fit.stackedAt = 0;
  Object.assign(fit, { game, round });
  const opps = document.querySelector<HTMLElement>('.table > .opps');
  if (!opps) return;
  const colls = Array.from(opps.querySelectorAll<HTMLElement>('.seat-coll'));
  const over = (c: HTMLElement) => c.scrollWidth > c.clientWidth + 1;
  const tighten = () => colls.forEach((c) => c.classList.toggle('tight', over(c)));
  colls.forEach((c) => c.classList.remove('tight', 'wrap'));
  const stay = fit.stackedAt > 0 && innerWidth <= fit.stackedAt;
  if (!stay) {
    opps.classList.remove('stacked');
    tighten();
    if (!colls.some(over)) { fit.stackedAt = 0; return; }
    colls.forEach((c) => c.classList.remove('tight'));
    fit.stackedAt = innerWidth;
  }
  opps.classList.add('stacked');
  tighten();
  colls.forEach((c) => c.classList.toggle('wrap', over(c)));
}
