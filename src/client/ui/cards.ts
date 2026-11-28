// The game's components as HTML: gems, cards, decks, coins, missions,
// collections. The table, the replay and the rules sheet all draw with these.

import * as Config from '../../game/config.ts';
import { ICON } from './icons.ts';
import type { Gem, InvestSpec, LoanSpec, Lot, Mission, PlayerView, TreasureSpec, View } from '../../game/types.ts';

// Gems differ by shape as well as colour (colour-blind players, grayscale):
// blue = round, green = square (emerald cut), pink = heart, purple = triangle,
// yellow = diamond. Drawn once as SVG symbols (main.ts puts them in the page)
// and referenced with <use>.
const GEM_SHAPES: Record<Gem, [string, string]> = {
  blue: ['M12 2.2a9.8 9.8 0 1 0 0 19.6a9.8 9.8 0 1 0 0-19.6z', 'M12 5.6a6.4 6.4 0 0 0-6.1 4.5h12.2A6.4 6.4 0 0 0 12 5.6z'],
  green: ['M6.6 2.8h10.8l3.8 3.8v10.8l-3.8 3.8H6.6l-3.8-3.8V6.6z', 'M7.7 6.2h8.6l1.4 1.4v3.1H6.3V7.6z'],
  pink: ['M12 21.2 3.5 12.8C1 10.3 1.3 6.3 4.2 4.6c2.4-1.4 5.5-.8 7.8 1.9 2.3-2.7 5.4-3.3 7.8-1.9 2.9 1.7 3.2 5.7.7 8.2z', 'M5.3 6.6c1.6-.9 3.7-.5 5.2 1.3L12 9.6l1.5-1.7c1.5-1.8 3.6-2.2 5.2-1.3.9.5 1.4 1.4 1.5 2.4H3.8c.1-1 .6-1.9 1.5-2.4z'],
  purple: ['M12 1.8 23 21.2H1z', 'M12 7.4 7.2 15.6h9.6z'],
  yellow: ['M12 1 23 12 12 23 1 12z', 'M12 5.2 5.2 12h13.6z'],
};
export const gemSymbols = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${Object.entries(GEM_SHAPES).map(([g, [d, hi]]) => `
  <symbol id="gem-${g}" viewBox="0 0 24 24"><path d="${d}" fill="currentColor" stroke="rgba(20,14,4,.55)" stroke-width="1.3" stroke-linejoin="round"/><path d="${hi}" fill="#fff" opacity=".42"/><path d="${d}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".7" stroke-linejoin="round" transform="translate(12 12) scale(.8) translate(-12 -12)"/></symbol>`).join('')}</defs></svg>`;
export const gem = (g: Gem | null, cls = '') => (g
  ? `<svg class="gem ${g} ${cls}" viewBox="0 0 24 24" role="img" aria-label="${g} gem"><title>${g}</title><use href="#gem-${g}"/></svg>`
  : `<span class="gem empty ${cls}"></span>`);

/** An auction card as drawn; the rules illustrations draw cards that are not in a game. */
export type LotFace = (TreasureSpec & { effectiveGems?: number }) | LoanSpec | InvestSpec;
export const lotPhrase = (lot: LotFace) => (lot.kind === 'treasure'
  ? `the treasure (${lot.effectiveGems ?? lot.gems} gem${(lot.effectiveGems ?? lot.gems) > 1 ? 's' : ''})`
  : lot.kind === 'loan' ? `the loan of ${lot.amount}` : `the investment (+${lot.amount})`);

export const gemCard = (g: Gem | null, size = '', extra = '') => `<div class="pcard gemcard ${size} ${g ? `g-${g}` : 'slot-empty'}" ${extra}>${g ? gem(g) : ''}</div>`;
export const backCard = (size = '', extra = '', kind = 'gemback') => `<div class="pcard back ${kind} ${size}" ${extra}></div>`;
export const deck = (count: number, kind: string, label: string, key: string) => `
  <div class="deck-wrap"><div class="deck ${kind}" title="${label}: ${count} left" data-k="${key}">
    ${count ? `<div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div>` : '<div class="pcard slot-empty"></div>'}
    <span class="count" aria-hidden="true">${count}</span><span class="sr-only">${label}: ${count} left</span>
  </div></div>`;

// extra: attributes for the card; help: add the "?" button that explains loans/investments.
export function lotCard(lot: LotFace | null, size = '', extra = '', help = false) {
  if (!lot) return `<div class="pcard lot-empty slot-empty ${size}" ${extra}></div>`;
  if (lot.kind === 'treasure') {
    const n = lot.effectiveGems ?? lot.gems;
    return `<div class="pcard lot treasure ${size}" ${extra} title="Treasure: win ${n} gem${n > 1 ? 's' : ''} from the offer"><div class="kind">Treasure</div><div class="pips">${'<i></i>'.repeat(lot.gems)}</div><div class="amt-label">${n < lot.gems ? 'only 1 gem left' : `${n} gem${n > 1 ? 's' : ''}`}</div></div>`;
  }
  const q = help ? '<button class="lot-help" id="lotHelp" aria-label="What does this card do?" title="What does this card do?">?</button>' : '';
  if (lot.kind === 'loan') return `<div class="pcard lot loan ${size}" ${extra} title="Loan: take ${lot.amount} now, repay ${lot.amount} at the end"><div class="kind">Loan</div><div class="amt">${lot.amount}</div><div class="amt-label">now · repay at end</div>${q}</div>`;
  return `<div class="pcard lot invest ${size}" ${extra} title="Invest: your bid is locked here and returned with +${lot.amount} at the end"><div class="kind">Invest</div><div class="amt">+${lot.amount}</div><div class="amt-label">bonus at end</div>${q}</div>`;
}

// What a loan / investment card does, with a worked example.
export function lotHelp(lot: LotFace | null) {
  if (!lot || lot.kind === 'treasure') return '';
  if (lot.kind === 'loan') {
    const L = lot.amount, b = Math.max(1, Math.round(L * 0.3));
    return `<h3>Loan of ${L}</h3>
      <p>Win it and the bank lends you ${L} coins. Your bid is paid out of the loan, so you get ${L} minus your bid right away. At the end of the game you pay the full ${L} back.</p>
      <p>You can bid more than you have: up to your coins + ${L}.</p>
      <p class="ex"><b>Example:</b> you win it with a bid of ${b}. You get ${L} − ${b} = <b>${L - b}</b> coins now, and pay back ${L} at the end. Overall it costs you ${b}, but you have ${L - b} extra coins to bid with until then.</p>`;
  }
  const A = lot.amount, b = A + 3;
  return `<h3>Investment +${A}</h3>
    <p>Win it and the coins you bid are locked on this card: you can’t spend them for the rest of the game. At the end you get them back, plus ${A}.</p>
    <p class="ex"><b>Example:</b> you win it with a bid of ${b}. Those ${b} coins sit on the card until the end, then you get ${b} + ${A} = <b>${b + A}</b>. A sure gain of ${A}, but ${b} fewer coins to bid with until then.</p>`;
}

export const coins = (n: number, cls = '', key = '') => `<div class="coins ${cls}" title="${n} coins" ${key ? `data-k="${key}"` : ''}><span class="coin" aria-hidden="true"></span><b>${n}</b><span class="sr-only"> coins</span></div>`;

// A mission shows its gems, or for any colours (the printed cards' ? slots)
// a ? per gem, the gems of one colour grouped on a tint: [2, 2] is two groups
// of two, two pairs; [1, 1, 1] three lone slots, three colours.
const missionText = (m: Mission) => (Config.isAnyMission(m) ? Config.anyMissionText(m.groups) : Config.missionNeeds(m).map(([g, c]) => `${c} ${g}`).join(' + '));
const SLOT = '<i class="slot">?</i>';
export const missionGems = (m: Mission) => (Config.isAnyMission(m)
  ? m.groups.map((n) => (n === 1 ? SLOT : `<span class="anyg">${SLOT.repeat(n)}</span>`)).join('')
  : Config.missionNeeds(m).flatMap(([g, c]) => new Array<Gem>(c).fill(g)).map((g) => gem(g)).join(''));
/** The word under any-colour slots. */
const anyNote = (groups: readonly number[]) => (groups.length === 1 ? 'same' : groups.every((n) => n === 1) ? 'different' : groups.every((n) => n === 2) ? `${groups.length} pairs` : '');
/** A mission in a sentence: its gems, or its words for any colours. */
export const missionInline = (m: Mission) => (Config.isAnyMission(m) ? `the ${Config.missionName(m)} (${missionText(m)})` : missionGems(m));
export function missionCard(m: Mission, me: PlayerView | null) {
  const { have, size } = Config.missionProgress(m, me ? me.gems : Config.gemRecord(() => 0));
  const name = Config.missionName(m);
  const note = Config.isAnyMission(m) ? anyNote(m.groups) : '';
  const any = Config.isAnyMission(m) ? ` (${m.groups.length === 1 ? 'any colour' : 'any colours'})` : '';
  const said = `${name[0].toUpperCase()}${name.slice(1)}: ${missionText(m)}${any}. The first to hold ${any ? 'them' : 'these'} in their collection scores ${m.reward} at the end.`;
  return `<div class="pcard mission ${any ? 'any' : ''}" data-k="m:${m.id}" title="${said}">
    <span class="sr-only">${said}${have ? ` You have ${have} of the ${size} gems.` : ''}</span>
    <div class="req" aria-hidden="true">${missionGems(m)}</div>${note ? `<div class="req-note" aria-hidden="true">${note}</div>` : ''}<div class="reward" aria-hidden="true">${m.reward}</div>${have ? `<div class="prog" title="You have ${have} of the ${size} gems" aria-hidden="true">${have}/${size}</div>` : ''}</div>`;
}

// Won gems as a chip per colour (a tile + count), then loans, investments, missions.
// (The replay draws players of a game state, which have the same collections.)
export function collection(g: View, p: Pick<PlayerView, 'id' | 'gems' | 'loans' | 'invests' | 'missions'>) {
  const chips = g.gemTypes.filter((t) => p.gems[t]).map((t) => `
    <div class="gchip" data-k="cg:${p.id}:${t}" title="${p.gems[t]} ${t}"><span class="sr-only">${p.gems[t]} ${t}</span>${gemCard(t, 'tile', 'aria-hidden="true"')}${p.gems[t] > 1 ? `<span class="badge-n" aria-hidden="true">${p.gems[t]}</span>` : ''}</div>`).join('');
  const others = [
    ...p.loans.map((l) => `<div class="pcard lchip loan" data-k="lc:${p.id}:${l.id}" title="Loan: repay ${l.amount} at the end"><span class="k">Loan</span><b>−${l.amount}</b><span class="sr-only">, repay ${l.amount} at the end</span></div>`),
    ...p.invests.map((i) => `<div class="pcard lchip invest" data-k="lc:${p.id}:${i.id}" title="Investment: ${i.locked} coins locked, returned with +${i.amount} at the end"><span class="k">Invest</span><b>+${i.amount}</b><span class="lk">${i.locked} locked</span><span class="sr-only">, returned with ${i.amount} more at the end</span></div>`),
    ...p.missions.map((m) => `<div class="pcard mchip" data-k="m:${m.id}" title="Mission done (${missionText(m)}): +${m.reward} at the end"><span class="sr-only">Mission done (${missionText(m)}): </span>${ICON.star}<b>+${m.reward}</b><span class="sr-only"> at the end</span></div>`),
  ].join('');
  return chips + others;
}

// Which offer slots a treasure takes (the first slot first).
export function stakeSlots(g: Pick<View, 'gemOffer'>, lot: Lot | null) {
  const out: number[] = [];
  if (!lot || lot.kind !== 'treasure') return out;
  let k = lot.effectiveGems;
  for (const i of [0, 1]) if (k > 0 && g.gemOffer[i]) { out.push(i); k--; }
  return out;
}

export const heroGems = () => `<div class="hero-gems" aria-hidden="true">${Config.GEM_TYPES.map((g, i) => gemCard(g, 'hero', `style="--i:${i - 2}"`)).join('')}</div>`;
