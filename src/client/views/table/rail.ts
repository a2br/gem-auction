// The top bar during a game: a rail of table pieces rather than a site header.
// The logo (home, the game keeps going) stays at its left, then the room's
// ticket (its code: a click copies the invite link). In the middle, the game's
// clock: a dial ringed by one segment per gem in the game, the gems left in
// its middle, the round beside it. Won gems fill the ring clockwise in their colours, the gems up for
// auction now come next, faint, and the rest are dark: the game ends when the
// ring is full. At the right, a tray of tools: history, rules, animation speed
// and leaving. The replay puts its own plaque on the rail.

import { speed } from '../../pacing.ts';
import { leaveArmed } from '../../play/actions.ts';
import { watching } from '../../play/local.ts';
import { state } from '../../state.ts';
import { stakeSlots } from '../../ui/cards.ts';
import { esc } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import type { Gem, View } from '../../../game/types.ts';
import type { AnyView } from '../../state.ts';

const SPEED_WORD: Record<string, string> = { slow: 'slow', normal: 'normal', fast: 'fast', off: 'off' };

/** The speed glyph: three chevrons, as many lit as the animations are quick; struck through when off. */
const CHEVRON = '<path d="M2 2.5 6.5 8 2 13.5"/>';
export const speedGlyph = () => `<svg class="spd" data-s="${speed()}" viewBox="0 0 22 16" aria-hidden="true">${[0, 6, 12].map((x) => `<g transform="translate(${x} 0)">${CHEVRON}</g>`).join('')}<path class="strike" d="M1 14 21 2"/></svg>`;
export const speedTitle = (watch: boolean) => `${watch ? 'Speed of the bots and the animations' : 'Animations'}: ${SPEED_WORD[speed()]} (click to change)`;

// One arc of the ring, clockwise from the top, between two angles in degrees.
const R = 19, C = 22;
function arc(from: number, to: number) {
  const at = (deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(C + R * Math.cos(a)).toFixed(2)} ${(C + R * Math.sin(a)).toFixed(2)}`; };
  return `M${at(from)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${at(to)}`;
}

// The game's clock: the round, ringed by every gem of the game.
function dial(g: View) {
  const won: Gem[] = g.gemTypes.flatMap((t) => new Array<Gem>(g.players.reduce((a, p) => a + p.gems[t], 0)).fill(t));
  const total = Math.max(1, won.length + g.gemsLeft);
  const over = g.phase === 'over';
  // the gems the treasure on auction would take, next round the ring
  const up = !over && g.lot && g.lastAuction?.round !== g.round ? stakeSlots(g, g.lot).map((i) => g.gemOffer[i]).filter((x) => x !== null) : [];
  const seg = 360 / total, gap = Math.min(5, seg * 0.28);
  const segs = Array.from({ length: total }, (_, i) => {
    const cls = i < won.length ? `won g-${won[i]}` : i < won.length + up.length ? `up g-${up[i - won.length]}` : 'left';
    return `<path class="seg ${cls}" d="${arc(i * seg + gap / 2, (i + 1) * seg - gap / 2)}"/>`;
  }).join('');
  const label = over ? `Game over after ${g.round} rounds: all ${total} gems auctioned`
    : `Round ${g.round}: ${g.gemsLeft} of ${total} gems left to auction${up.length ? ` (${up.length} up now)` : ''}`;
  return `<div class="clock ${over ? 'over' : ''}" role="img" aria-label="${label}" title="${label}">
    <span class="dial"><svg viewBox="0 0 44 44" aria-hidden="true">${segs}</svg>
      <span class="dial-in">${over ? ICON.crown : `<b class="num">${g.gemsLeft}</b>`}</span></span>
    <span class="clock-cap">${over ? `<b>Final</b><span>after ${g.round} rounds</span>` : `<b>Round <span class="num">${g.round}</span></b><span>of ${total} gems left</span>`}</span>
  </div>`;
}

export function railHtml(view: AnyView, g: View) {
  const watch = watching();
  const over = g.phase === 'over';
  const where = watch ? `<span class="ticket watch" title="Watching bots: every hand is face up">${ICON.eye}<span>Watching</span></span>`
    : view.local ? ''
      : `<button class="ticket" id="roomTicket" title="Room ${esc(view.code)}: click to copy the invite link" aria-label="Room ${esc(view.code)}, copy the invite link">${esc(view.code)}</button>`;
  const host = state.session?.mode === 'host';
  const leave = view.local
    ? `<button class="small ghost icon" id="quitLocal" title="Quit this game" aria-label="Quit">${ICON.exit}<span class="lbl">Quit</span></button>`
    : `<button class="small ghost icon ${leaveArmed() ? 'armed' : ''}" id="leaveGame" title="${host ? 'Close the room for everyone' : 'Leave the game: a bot takes your seat'}" aria-label="${leaveArmed() ? 'Click again to leave' : 'Leave'}">${ICON.exit}<span class="lbl">${leaveArmed() ? 'Click again to leave' : 'Leave'}</span></button>`;
  return `${where}<div class="rail">${dial(g)}</div>
    <div class="tools tray">
      <button class="small ghost icon" id="openDrawer" title="History (H)" aria-label="History" aria-keyshortcuts="H">${ICON.history}</button>
      <button class="small ghost icon" id="rulesBtn" title="How to play" aria-label="How to play">${ICON.help}</button>
      <button class="small ghost icon" id="speedBtn" title="${speedTitle(watch)}" aria-label="${watch ? 'Speed' : 'Animation speed'}: ${speed()}">${speedGlyph()}</button>
      <span class="tray-sep" aria-hidden="true"></span>
      ${leave}
    </div>`;
}

/** The replay's rail: what it is, and the way out. */
export const replayRail = () => `<div class="rail"><div class="plaque"><b>Replay</b></div><span class="rail-note">every card face up</span></div>
  <div class="tools tray"><button class="small ghost icon" id="closeReplay" title="Back to the results (Esc)" aria-label="Close the replay">${ICON.close}<span class="lbl">Close</span></button></div>`;
