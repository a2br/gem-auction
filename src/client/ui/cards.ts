// The game's components as HTML: gems, cards, decks, coins, missions,
// collections. The table, the replay and the rules sheet all draw with these.

import * as Config from '../../game/config.ts';
import { ICON } from './icons.ts';
import type { Gem, InvestSpec, LoanSpec, Lot, Mission, PlayerView, TreasureSpec, View } from '../../game/types.ts';

// Gems differ by shape as well as colour (colour-blind players, grayscale),
// the shapes of the printed gem cards: blue = round, green = marquise (a
// pointed oval), pink = pentagon, purple = triangle (point down), yellow =
// square. Each is a cut stone: its outline, a table (the outline shrunk
// towards its centre) and one facet per side between them, lit from the top
// left. Drawn once as SVG symbols (main.ts puts them in the page) and
// referenced with <use>.
type Pt = [number, number];
const ring = (n: number, r: number, c: Pt, from = -90): Pt[] => Array.from({ length: n }, (_, i) => {
  const a = ((from + (360 / n) * i) * Math.PI) / 180;
  return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
});
const GEM_CUTS: Record<Gem, { outline?: string; pts: Pt[]; c: Pt; k: number }> = {
  blue: { outline: 'M12 1.6a10.4 10.4 0 1 0 0 20.8a10.4 10.4 0 1 0 0-20.8z', pts: ring(10, 10.4, [12, 12]), c: [12, 12], k: 0.5 },
  green: { outline: 'M12 1.4Q25.5 12 12 22.6Q-1.5 12 12 1.4z', pts: [[12, 1.4], [17.06, 6.7], [18.75, 12], [17.06, 17.3], [12, 22.6], [6.94, 17.3], [5.25, 12], [6.94, 6.7]], c: [12, 12], k: 0.42 },
  pink: { pts: ring(5, 10.6, [12, 12.8]), c: [12, 12.8], k: 0.5 },
  purple: { pts: [[1.6, 3.6], [22.4, 3.6], [12, 21.6]], c: [12, 9.6], k: 0.45 },
  yellow: { pts: [[2.8, 2.8], [21.2, 2.8], [21.2, 21.2], [2.8, 21.2]], c: [12, 12], k: 0.52 },
};
const LIGHT: Pt = [-0.55, -0.83];
const f1 = (n: number) => +n.toFixed(2);
const poly = (pts: Pt[]) => `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}z`;
function cut(g: Gem) {
  const { outline, pts, c, k } = GEM_CUTS[g];
  const inner = pts.map(([x, y]): Pt => [c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k]);
  const edge = 'stroke="#fff" stroke-opacity=".3" stroke-width=".45" stroke-linejoin="round"';
  const facets = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    let nx = q[1] - p[1], ny = p[0] - q[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    if (nx * ((p[0] + q[0]) / 2 - c[0]) + ny * ((p[1] + q[1]) / 2 - c[1]) < 0) { nx = -nx; ny = -ny; }
    const d = nx * LIGHT[0] + ny * LIGHT[1]; // 1: faces the light, -1: away from it
    const fill = d > 0 ? `fill="#fff" fill-opacity="${f1(0.1 + 0.45 * d)}"` : `fill="#000" fill-opacity="${f1(0.04 + 0.24 * -d)}"`;
    return `<path d="${poly([p, q, inner[(i + 1) % pts.length], inner[i]])}" ${fill} ${edge}/>`;
  }).join('');
  const o = outline || poly(pts);
  // a glint near the table's top-left corner
  const tl = inner.reduce((a, b) => (b[0] + b[1] < a[0] + a[1] ? b : a));
  const [gx, gy] = [tl[0] + (c[0] - tl[0]) * 0.3, tl[1] + (c[1] - tl[1]) * 0.3];
  return `<path d="${o}" fill="currentColor"/><path d="${o}" fill="url(#gem-sheen)"/>${facets}
    <path d="${poly(inner)}" fill="#fff" fill-opacity=".26" ${edge}/>
    <path d="M${f1(gx)} ${f1(gy - 1.8)}l.45 1.35 1.35.45-1.35.45-.45 1.35-.45-1.35-1.35-.45 1.35-.45z" fill="#fff" opacity=".9"/>
    <path d="${o}" fill="none" stroke="#0c0716" stroke-opacity=".6" stroke-width="1.1" stroke-linejoin="round"/>`;
}
export const gemSymbols = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
  <linearGradient id="gem-sheen" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".2"/></linearGradient>
  ${Config.GEM_TYPES.map((g) => `<symbol id="gem-${g}" viewBox="0 0 24 24">${cut(g)}</symbol>`).join('')}</defs></svg>`;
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

// Auction cards are parchment in a green frame, as printed: the kind, a line
// drawing, a word over the number, the number, its unit. Smaller cards drop
// the word, then the drawing and the unit (container queries in style.css).
const lineArt = (p: string) => `<svg class="lot-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const LOT_ART = {
  // a folded map, a dotted route to an X
  treasure: lineArt('<path d="M2.5 5.5 8.5 3.5l7 2 6-2v15l-6 2-7-2-6 2z"/><path d="M8.5 3.5v15M15.5 5.5v15"/><path d="M5 15.5c1.2-2.6 2.7-.9 4.6-2.7 1.6-1.5 2.6-3.6 5.1-3.3" stroke-dasharray="1.2 1.8"/><path d="m16.8 7.8 2.6 2.6m0-2.6-2.6 2.6"/>'),
  // a stack of coins and one coin
  loan: lineArt('<ellipse cx="8.5" cy="5.5" rx="5" ry="2"/><path d="M3.5 5.5v3c0 1.1 2.2 2 5 2s5-.9 5-2v-3M3.5 8.5v3c0 1.1 2.2 2 5 2M3.5 11.5v3c0 1.1 2.2 2 5 2M3.5 14.5v3c0 1.1 2.2 2 5 2"/><circle cx="16" cy="15" r="5.5"/><path d="m16 12.2 2.4 2.8-2.4 2.8-2.4-2.8z"/>'),
  // an open hand under a coin and rising bars
  invest: lineArt('<circle cx="8" cy="6.5" r="3.2"/><path d="M8 5v3"/><path d="M14.5 9.5v-2M17.5 9.5v-4M20.5 9.5v-6"/><path d="M2 14.5h3.2l3.3-1.6c1-.5 2.1-.4 3 .2l2.3 1.4c.8.5.4 1.7-.5 1.7H9.5"/><path d="M5.2 19.5h7.6l7.7-4.2c.9-.5.7-1.9-.3-2l-.6-.1c-.4 0-.8.1-1.1.3l-3.7 2"/>'),
};
const lotFace = (kind: keyof typeof LOT_ART, word: string, amt: string, unit: string) =>
  `<div class="kind">${kind === 'invest' ? 'Invest' : kind === 'loan' ? 'Loan' : 'Treasure'}</div>${LOT_ART[kind]}<div class="rule">${word}</div><div class="amt">${amt}</div><div class="amt-label">${unit}</div>`;
// extra: attributes for the card; help: add the "?" button that explains loans/investments.
export function lotCard(lot: LotFace | null, size = '', extra = '', help = false) {
  if (!lot) return `<div class="pcard lot-empty slot-empty ${size}" ${extra}></div>`;
  if (lot.kind === 'treasure') {
    const n = lot.effectiveGems ?? lot.gems;
    return `<div class="pcard lot treasure ${size}" ${extra} title="Treasure: win ${n} gem${n > 1 ? 's' : ''} from the offer">${lotFace('treasure', 'auction', String(n), n < lot.gems ? 'only 1 left' : n > 1 ? 'gems' : 'gem')}</div>`;
  }
  const q = help ? '<button class="lot-help" id="lotHelp" aria-label="What does this card do?" title="What does this card do?">?</button>' : '';
  if (lot.kind === 'loan') return `<div class="pcard lot loan ${size}" ${extra} title="Loan: take ${lot.amount} now, repay ${lot.amount} at the end">${lotFace('loan', 'borrow', String(lot.amount), 'repay at end')}${q}</div>`;
  return `<div class="pcard lot invest ${size}" ${extra} title="Invest: your bid is locked here and returned with +${lot.amount} at the end">${lotFace('invest', 'return', `+${lot.amount}`, 'bonus at end')}${q}</div>`;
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
// Mission cards are burgundy, as printed: the piece's name and a line drawing
// of it (a pendant's chain, a crown, a shield), the gems, the coins it scores.
const ornament = (p: string) => `<svg class="orn" viewBox="0 0 40 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ORNAMENTS: Record<string, string> = {
  pendant: ornament('<path d="M3 2Q9 13.5 20 13.5T37 2" stroke-width="1.9" stroke-dasharray="0 2.9"/><circle cx="20" cy="13.4" r="1.7"/>'),
  crown: ornament('<path d="M6 14.5V4.5l7 5.5 7-8 7 8 7-5.5v10z"/><circle cx="6" cy="3" r=".9"/><circle cx="20" cy=".9" r=".7"/><circle cx="34" cy="3" r=".9"/>'),
  shield: ornament('<path d="M13 2.5h14l.8 2.6V8.7c0 2.9-3.9 5.2-7.8 6.3-3.9-1.1-7.8-3.4-7.8-6.3V5.1z"/><path d="M20 4.5v8.5M15.5 7.5h9"/><path d="M9 6H4M36 6h-5" stroke-dasharray="0 2.4"/>'),
};
export function missionCard(m: Mission, me: PlayerView | null) {
  const { have, size } = Config.missionProgress(m, me ? me.gems : Config.gemRecord(() => 0));
  const name = Config.missionName(m);
  const note = Config.isAnyMission(m) ? anyNote(m.groups) : '';
  const any = Config.isAnyMission(m) ? ` (${m.groups.length === 1 ? 'any colour' : 'any colours'})` : '';
  const said = `${name[0].toUpperCase()}${name.slice(1)}: ${missionText(m)}${any}. The first to hold ${any ? 'them' : 'these'} in their collection scores ${m.reward} at the end.`;
  return `<div class="pcard mission ${any ? 'any' : ''}" data-k="m:${m.id}" title="${said}">
    <span class="sr-only">${said}${have ? ` You have ${have} of the ${size} gems.` : ''}</span>
    <div class="mname" aria-hidden="true">${name}</div>${ORNAMENTS[name] || ''}
    <div class="req" aria-hidden="true">${missionGems(m)}</div>${note ? `<div class="req-note" aria-hidden="true">${note}</div>` : ''}<div class="reward" aria-hidden="true"><b>${m.reward}</b><span>coins</span></div>${have ? `<div class="prog" title="You have ${have} of the ${size} gems" aria-hidden="true">${have}/${size}</div>` : ''}</div>`;
}

// Won gems as a chip per colour (a tile + count), then the loans as one chip
// (what they cost in all) and the investments as one (their bonuses and the
// coins locked on them, added up), each with a count like the gems', then the
// missions. Loans and investments stay apart: one is a debt, the other coins
// put aside. A loan's or investment's words and number share one baseline (.lrow).
// (The replay draws players of a game state, which have the same collections.)
const countBadge = (n: number) => (n > 1 ? `<span class="badge-n" aria-hidden="true">${n}</span>` : '');
export function collection(g: View, p: Pick<PlayerView, 'id' | 'gems' | 'loans' | 'invests' | 'missions'>) {
  const chips = g.gemTypes.filter((t) => p.gems[t]).map((t) => `
    <div class="gchip" data-k="cg:${p.id}:${t}" title="${p.gems[t]} ${t}"><span class="sr-only">${p.gems[t]} ${t}</span>${gemCard(t, 'tile', 'aria-hidden="true"')}${countBadge(p.gems[t])}</div>`).join('');
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const nL = p.loans.length, nI = p.invests.length;
  const owed = sum(p.loans.map((l) => l.amount));
  const bonus = sum(p.invests.map((i) => i.amount)), locked = sum(p.invests.map((i) => i.locked));
  const loanSaid = nL > 1 ? `${nL} loans (${p.loans.map((l) => l.amount).join(' + ')}): repay ${owed} at the end` : `Loan: repay ${owed} at the end`;
  const investSaid = nI > 1 ? `${nI} investments (${p.invests.map((i) => `+${i.amount}`).join(', ')}): ${locked} coins locked, returned with +${bonus} at the end`
    : `Investment: ${locked} coins locked, returned with +${bonus} at the end`;
  const others = [
    nL ? `<div class="pcard lchip loan" data-k="lc:${p.id}:loan" title="${loanSaid}"><span class="lrow"><span class="k">Loan</span><b>−${owed}</b></span>${countBadge(nL)}<span class="sr-only">${nL > 1 ? `, ${nL} loans of ${p.loans.map((l) => l.amount).join(' and ')}` : ''}, repay ${owed} at the end</span></div>` : '',
    nI ? `<div class="pcard lchip invest" data-k="lc:${p.id}:invest" title="${investSaid}"><span class="lrow"><span class="k">Invest</span><b>+${bonus}</b><span class="lk">${locked} locked</span></span>${countBadge(nI)}<span class="sr-only">${nI > 1 ? `, ${nI} investments` : ''}, returned with ${bonus} more at the end</span></div>` : '',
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
