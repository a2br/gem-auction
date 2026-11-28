// Pass and play: the "pass the device to …" screen shown before every secret move.

import { gem, lotPhrase } from '../ui/cards.ts';
import { displayName, esc, keycap } from '../ui/html.ts';
import { ICON } from '../ui/icons.ts';
import type { View } from '../../game/types.ts';

/** The "pass the device to …" screen; peek: someone asked to look at their hand. */
export interface Curtain { id: string; peek?: boolean }

// pname: a seat's player name.
export function curtainHtml(g: View, c: Curtain, pname: (id: string) => string) {
  const name = esc(displayName(pname(c.id)));
  const la = g.lastAuction;
  const who = (id: string) => esc(displayName(pname(id)));
  let task = '';
  if (c.peek) task = 'Look at your hand.';
  else if (g.phase === 'bidding' && g.lot) task = `Your bid on ${lotPhrase(g.lot)}.`;
  else if (g.phase === 'reveal') task = 'You won. Reveal a gem from your hand.';
  else if (g.phase === 'rps') task = 'Tie: rock, paper, scissors.';
  let recap = '';
  if (g.phase === 'rps' && g.revealedBids) {
    recap = `<div class="recap"><div class="eyebrow">Bids</div><div>${Object.entries(g.revealedBids).map(([id, b]) => `${who(id)} <b class="num">${b}</b>`).join(' · ')}</div></div>`;
  } else if (la && !c.peek && la.round >= g.round - 1) {
    recap = `<div class="recap"><div class="eyebrow">${la.round === g.round ? 'This round' : 'Last round'}</div>
      <div>${who(la.winner)} won ${lotPhrase(la.lot)} for <b class="num">${la.bid}</b>${la.taken.length ? ` ${la.taken.map((x) => gem(x)).join('')}` : ''}${la.revealed ? ` · revealed ${gem(la.revealed)}` : ''}</div>
      <div class="muted small">Bids: ${Object.entries(la.bids).map(([id, b]) => `${who(id)} ${b}`).join(' · ')}</div></div>`;
  }
  return `<div class="curtain" role="dialog" aria-modal="true" aria-labelledby="curtainTo curtainName" aria-describedby="curtainTask"><div class="curtain-card">
    <div class="curtain-lock" aria-hidden="true">${ICON.lock}</div>
    <div class="eyebrow" id="curtainTo">Pass the device to</div>
    <div class="curtain-name" id="curtainName">${name}</div>
    ${recap}
    <p class="curtain-task" id="curtainTask">${task}</p>
    <button class="primary big" id="curtainGo" aria-keyshortcuts="Enter Space">I'm ${name}, show my cards${keycap('↵')}</button>
    ${c.peek ? '<button class="ghost" id="curtainCancel">Cancel</button>' : ''}
  </div></div>`;
}
