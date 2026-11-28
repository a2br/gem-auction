// The results of a finished game, with its insights.

import { watching } from '../../play/local.ts';
import { NONE_HELD, PER_TYPE, valueAt } from '../../ui/board.ts';
import { gem, gemCard } from '../../ui/cards.ts';
import { displayName, esc, list } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import { byColour, judged, netCls, reviewOf, signed, worthText } from './review.ts';
import { pl } from './seat.ts';
import type { Gem, Review, View } from '../../../game/types.ts';
import type { AnyView } from '../../state.ts';
import type { JudgedRound } from './review.ts';

export function resultsModal(g: View, view: AnyView) {
  const r = g.result;
  if (!r) return '';
  const rev = reviewOf(g);
  const win = new Set(r.winners);
  const sorted = r.scores.slice().sort((a, b) => b.total - a.total);
  const isHost = view.hostId === view.me;
  const best = Math.max(1, sorted[0].total);
  const winners = sorted.filter((s) => win.has(s.id)).map((s) => esc(displayName(s.name)));
  const part = (label: string, v: number, sign = false) => (v ? `<span><span class="muted">${label}</span> ${sign && v > 0 ? '+' : ''}${v}</span>` : '');
  const gemsOf = (id: string) => { const p = pl(g, id); return g.gemTypes.filter((t) => p.gems[t]).map((t) => `<span class="rg">${gem(t)}${p.gems[t]}×${r.values[t]}</span>`).join(''); };
  let rank = 0, prev: number | null = null;
  return `<div class="modal" data-k="results" role="dialog" aria-modal="true" aria-labelledby="resTitle" tabindex="-1"><div class="modal-card wide results">
    <div class="results-top"><div class="eyebrow">Game over</div>${rev ? `<button class="small" data-replay="0" title="Step through the game round by round, every card face up">${ICON.play}<span>Replay the game</span></button>` : ''}</div>
    <h2 id="resTitle">${winners.length > 1 ? `Shared victory: ${list(winners)}` : `${winners[0]} wins`} <span class="muted">with ${sorted[0].total} coins</span></h2>
    <div class="final-values" role="group" aria-label="Final gem values">${g.gemTypes.map((t) => (valueAt(g.chart.values, g.valueDisplay[t]) === null
      ? `<div class="fv out" title="All ${PER_TYPE} ${t} gems were revealed: nobody could hold ${t}">${gem(t)}<b class="num">–</b><span class="muted small">all ${PER_TYPE} shown<br>${NONE_HELD}</span></div>`
      : `<div class="fv">${gem(t)}<b class="num">${r.values[t]}</b><span class="muted small">${g.valueDisplay[t]} shown</span></div>`)).join('')}</div>
    <ol class="ranking">${sorted.map((s, i) => {
      if (s.total !== prev) rank = i + 1;
      prev = s.total;
      return `<li class="${win.has(s.id) ? 'win' : ''}">
        <span class="rank">${rank}</span>
        <div class="who"><b>${esc(displayName(s.name))}</b>${s.id === view.me && !watching() ? ' <span class="tag you">you</span>' : ''}
          <div class="breakdown">${part('Coins', s.coins)}${part('Gems', s.gems)}${part('Missions', s.missions, true)}${part('Invest', s.invests, true)}${part('Loans', s.loans)}</div>
          <div class="gem-detail">${gemsOf(s.id)}</div></div>
        <div class="bar" aria-hidden="true"><i style="width:${Math.max(2, (Math.max(0, s.total) / best) * 100)}%"></i></div>
        <b class="total num">${s.total}</b>
      </li>`;
    }).join('')}</ol>
    ${rev ? insightsHtml(g, rev, sorted.map((x) => x.id)) : ''}
    <div class="row">${watching() ? '<button class="primary" id="rematch">Watch another</button><button id="exit">Change bots</button>'
      : view.local ? '<button class="primary" id="rematch">Play again</button><button id="exit">Change players</button>' : `${isHost ? '<button class="primary" id="rematch">Back to lobby</button>' : '<span class="muted">The host can start a new game.</span>'}<button id="exit">Leave room</button>`}<button class="ghost" id="hideResults">Show table</button></div>
  </div></div>`;
}

// Each player's dealt hand by colour, with the round each gem was revealed in
// (null: at the end of the game).
function dealtHands(rev: Review) {
  return rev.rounds[0].start.players.map((p) => {
    const when: Partial<Record<Gem, number[]>> = {};
    for (const r of rev.rounds) {
      const a = r.auction;
      if (a && a.winner === p.id && a.revealed) (when[a.revealed] = when[a.revealed] || []).push(r.round);
    }
    return { id: p.id, gems: p.hand.slice().sort(byColour).map((x) => ({ gem: x, round: (when[x] || []).shift() ?? null })) };
  });
}

function insightsHtml(g: View, rev: Review, order: string[]) {
  const name = (id: string) => esc(displayName(pl(g, id).name));
  const result = g.result;
  const players = rev.players;
  if (!result || !players) return ''; // only for finished games
  const values = result.values;

  const hands = dealtHands(rev);
  const handRows = order.map((id) => {
    const h = hands.find((x) => x.id === id);
    if (!h) throw new Error(`No hand dealt to ${id}`);
    return `<li><span class="ins-name">${name(id)}</span><span class="ins-hand">${h.gems.map(({ gem: x, round }) => `
      <span class="ins-gem" title="${x}: revealed ${round ? `in round ${round}` : 'at the end'}">${gemCard(x, 'tile')}<small>${round ? `R${round}` : 'end'}</small></span>`).join('')}</span></li>`;
  }).join('');

  // Treasures only: a loan always costs its bid and an investment always
  // earns its bonus, so they can't be bargains or overpays.
  const buys = rev.rounds.filter(judged).filter((r) => r.auction.lot.kind === 'treasure' && r.auction.taken.length);
  const best = buys.filter((r) => r.hindsight.net > 0).sort((a, b) => b.hindsight.net - a.hindsight.net || a.round - b.round).slice(0, 3);
  const worst = buys.filter((r) => r.hindsight.net < 0).sort((a, b) => a.hindsight.net - b.hindsight.net || a.round - b.round).slice(0, 3);
  const buyRow = (r: JudgedRound) => {
    const a = r.auction;
    return `<li><button class="ins-buy" data-replay="${r.round - 1}" title="Round ${r.round}: paid ${a.bid}. At the end: ${worthText(r, values)}. Click to see the round.">
      <span class="ins-r">R${r.round}</span><span class="ins-who">${name(a.winner)}</span>
      <span class="ins-gems">${a.taken.map((x) => gem(x)).join('')}${r.hindsight.missions ? `<span class="ins-plus" title="Completed a mission">+${ICON.star}</span>` : ''}</span>
      <span class="ins-calc num">${a.bid} → ${r.hindsight.gems + r.hindsight.missions}</span><b class="ins-net num ${netCls(r.hindsight.net)}">${signed(r.hindsight.net)}</b></button></li>`;
  };

  const start = players[0].start;
  const cell = (v: number) => `<td class="num ${netCls(v)}">${v ? signed(v) : '<span class="muted">–</span>'}</td>`;
  const pointRows = order.map((id) => {
    const p = players.find((x) => x.id === id);
    if (!p) throw new Error(`No player ${id} in this game`);
    return `<tr><th scope="row">${name(id)}</th>
      <td class="num" title="Paid ${p.paid} for treasures; their gems were worth ${p.gems} at the end"><span class="muted ins-paid">${p.paid} → ${p.gems}</span> <b class="${netCls(p.gems - p.paid)}">${signed(p.gems - p.paid)}</b></td>
      ${cell(p.missions)}${cell(-p.loanCost)}${cell(p.investBonus)}<td class="num"><b>${p.total}</b></td></tr>`;
  }).join('');

  return `<section class="insights" aria-label="Game insights">
    <div class="ins-grid">
      <div class="ins-block">
        <h3>Starting hands</h3>
        <ul class="ins-hands">${handRows}</ul>
        <p class="ins-cap">Every hand gem ends up on the value board, so these hands decided the final values. Under each gem: the round it was revealed.</p>
      </div>
      <div class="ins-block">
        <h3>Best buys</h3>
        ${best.length ? `<ol class="ins-buys">${best.map(buyRow).join('')}</ol>` : '<p class="ins-cap">No treasure was worth more than its price.</p>'}
        <h3>Worst buys</h3>
        ${worst.length ? `<ol class="ins-buys">${worst.map(buyRow).join('')}</ol>` : '<p class="ins-cap">No treasure was worth less than its price.</p>'}
        <p class="ins-cap">Price → what the gems were worth at the end, plus any mission they completed.</p>
      </div>
    </div>
    <div class="ins-block">
      <h3>Where the points came from</h3>
      <div class="ins-table"><table class="ins-points">
        <thead><tr><th><span class="sr-only">Player</span></th><th title="Paid for treasures → their gems at the final values">Gems</th><th>Missions</th>
          <th title="What was bid for loans: a loan is repaid in full, so its bid is what it cost">Loans</th>
          <th title="Investment bonuses: the coins locked on them come back">Invest</th><th>Total</th></tr></thead>
        <tbody>${pointRows}</tbody></table></div>
      <p class="ins-cap">Everyone started with ${start} coins. Gems: paid → worth at the end. Loans cost what was bid for them; investments earn their bonus.</p>
    </div>
  </section>`;
}
