// How to play: the illustrated steps (home page and rules sheet), the rules
// sheet, and the button that opens it.

import { coins, gem, gemCard, lotCard } from '../ui/cards.ts';
import { $app } from '../ui/dom.ts';
import { ICON } from '../ui/icons.ts';
import { takeBidFocus } from './table/dock.ts';

// Shared "how to play" steps, illustrated with the real card components
// (home page and the rules sheet).
export function howSteps() {
  const slot = (v: number, cls = '') => `<div class="vslot ${cls}" data-v="${v}"></div>`;
  const steps = [
    [`<div class="ill ill-lots">${lotCard({ kind: 'treasure', gems: 2, effectiveGems: 2 }, 'sm')}${lotCard({ kind: 'loan', amount: 10 }, 'sm')}${lotCard({ kind: 'invest', amount: 5 }, 'sm')}</div>`,
      'Auction',
      'Each round one card is auctioned: a <b>treasure</b> (1–2 gems from the offer), a <b>loan</b> or an <b>investment</b>.'],
    ['<div class="ill ill-bids"><div class="token down">✓</div><div class="token wait"><i></i><i></i><i></i></div><div class="token up won">7</div></div>',
      'Sealed bids',
      'Everyone bids at once in secret. The highest bid wins and pays.'],
    [`<div class="ill ill-reveal">${gemCard('pink', 'sm')}<span class="ill-arrow">${ICON.arrow}</span><div class="vcells mini"><div class="pcard vslot filled" data-v="4">${gem('pink')}</div><div class="pcard vslot filled cur" data-v="8">${gem('pink')}</div>${slot(12, 'next')}${slot(16)}</div></div>`,
      'Reveal',
      'The winner reveals a gem from their secret hand. Each revealed gem raises (or lowers) what that colour is worth.'],
    [`<div class="ill ill-score">${coins(52, 'big')}</div>`,
      'Scoring',
      'When the last gem is won, hands are revealed. Coins + gem values + missions + investments − loans. Most wins.'],
  ];
  return `<ol class="howsteps">${steps.map(([ill, title, text], i) => `<li class="howstep">${ill}<h3><span class="step-no">${i + 1}</span>${title}</h3><p>${text}</p></li>`).join('')}</ol>`;
}

export function rulesModal() {
  return `<div class="modal" id="rulesModal" role="dialog" aria-modal="true" aria-labelledby="rulesTitle"><div class="modal-card wide rules-card">
    <div class="modal-head"><h2 id="rulesTitle">How to play</h2><button class="icon ghost" id="closeRules" aria-label="Close">${ICON.close}</button></div>
    ${howSteps()}
    <div class="rules-more">
      <section><h3>Hand and collection</h3><p><b>Hand</b> (secret): you reveal one gem each time you win, the rest at the end. Hand gems set values but don’t score. <b>Collection</b>: gems you won; they score.</p></section>
      <section><h3>Values</h3><p>Each colour has a track. A revealed gem moves it one step; the number under the last filled step is the value per gem. The chart picked in the lobby sets the numbers.</p></section>
      <section><h3>Missions</h3><p>The first player whose collection holds the gems on a mission takes it and scores its reward at the end. Gems stay in the collection, so they can count for several missions. Cards with <b>?</b> slots take any colours: <b>same</b> means gems of one colour, <b>different</b> means all different colours, and <b>2 pairs</b> means two colours with two gems each.</p></section>
      <section><h3>Loans and investments</h3><p><b>Loan:</b> you get the loan minus your bid now and repay the loan at the end. You may bid up to your coins + the loan. <b>Investment:</b> your bid is locked on the card and returned at the end with the bonus.</p></section>
      <section><h3>Ties</h3><p>Round 1: rock-paper-scissors. Later: the tied player closest clockwise after the previous winner.</p></section>
      <section><h3>Setup</h3><p>3 players: 35 coins, 5 gems in hand. 4 players: 25 and 4. 5 players: 20 and 3.</p></section>
    </div>
    <p class="keys-note kb-only">Playing with a keyboard? Press <kbd class="keycap">?</kbd> during a game for the shortcuts.</p>
    <div class="row end"><button class="primary" id="closeRules2">Got it</button></div>
  </div></div>`;
}
// The sheet stays open across redraws: every screen draws it while it is open.
let rulesOpen = false;
/** The rules sheet, if it is open (screens put this at the end of their page). */
export const rulesIfOpen = () => (rulesOpen ? rulesModal() : '');
let rulesReturn: string | null = null; // the id of what had focus when the sheet opened
// Closing gives focus back to what had it (the button that opened the sheet),
// then to your bid box if it has waited for it.
export function closeRules() {
  rulesOpen = false;
  const m = document.getElementById('rulesModal');
  if (m) m.remove();
  const back = rulesReturn && document.getElementById(rulesReturn);
  if (back) back.focus({ preventScroll: true });
  rulesReturn = null;
  takeBidFocus();
}
export function wireRules() {
  const open = () => {
    rulesOpen = true;
    rulesReturn = document.activeElement && document.activeElement.id ? document.activeElement.id : null;
    if (!document.getElementById('rulesModal')) $app.insertAdjacentHTML('beforeend', rulesModal());
    wireRules();
    const c = document.getElementById('closeRules');
    if (c) c.focus();
  };
  const close = closeRules;
  ['rulesBtn', 'rulesBtn2', 'rulesBtn3'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = open; });
  ['closeRules', 'closeRules2'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = close; });
  const m = document.getElementById('rulesModal');
  if (m) m.onclick = (e) => { if (e.target === m) close(); };
}

export const rulesTool = () => `<div class="tools"><button class="small ghost icon" id="rulesBtn" aria-label="How to play">${ICON.help}<span class="lbl">How to play</span></button></div>`;
