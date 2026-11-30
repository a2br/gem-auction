// The top bar during a game: a rail of table pieces rather than a site header.
// The logo (home, the game keeps going) stays at its left, then the room's
// ticket (its code: a click copies the invite link). Across the middle, the
// game's track: the round, then a bar of one segment per gem in the game, then
// the gems left. Won gems fill the bar from the left in their colours, the gems
// up for auction now come next, faint, and the rest are dark: the game ends
// when the bar is full. At the right, a tray of tools: history, rules,
// sound, animation speed and leaving. The replay puts its own plaque on the rail.

import { soundOn, speed } from '../../pacing.ts';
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

/** The sound button's look: a speaker, struck out when muted. */
export const soundButton = (b: HTMLElement) => {
  b.innerHTML = soundOn() ? ICON.sound : ICON.muted;
  b.title = `Sound: ${soundOn() ? 'on' : 'off'} (M)`;
  b.setAttribute('aria-pressed', String(soundOn()));
};

// The game's track: the round, a bar of every gem in the game, the gems left.
function track(g: View) {
  const won: Gem[] = g.gemTypes.flatMap((t) => new Array<Gem>(g.players.reduce((a, p) => a + p.gems[t], 0)).fill(t));
  const total = Math.max(1, won.length + g.gemsLeft);
  const over = g.phase === 'over';
  // the gems the treasure on auction would take, next along the bar
  const up = !over && g.lot && g.lastAuction?.round !== g.round ? stakeSlots(g, g.lot).map((i) => g.gemOffer[i]).filter((x) => x !== null) : [];
  const segs = Array.from({ length: total }, (_, i) =>
    `<i class="seg ${i < won.length ? `won g-${won[i]}` : i < won.length + up.length ? `up g-${up[i - won.length]}` : 'left'}"></i>`).join('');
  const label = over ? `Game over after ${g.round} rounds: all ${total} gems auctioned`
    : `Round ${g.round}: ${g.gemsLeft} of ${total} gems left to auction${up.length ? ` (${up.length} up now)` : ''}`;
  return `<div class="track ${over ? 'over' : ''}" role="img" aria-label="${label}" title="${label}">
    <span class="track-round">${over ? `${ICON.crown}<b>Final</b>` : `<b><span class="w">Round </span><span class="num">${g.round}</span></b>`}</span>
    <span class="segs" aria-hidden="true">${segs}</span>
    <span class="track-left">${over ? `<b class="num">${g.round}</b> rounds` : `<b class="num">${g.gemsLeft}</b><span class="w"> gems</span> left`}</span>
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
  return `${where}<div class="rail">${track(g)}</div>
    <div class="tools tray">
      <button class="small ghost icon" id="openDrawer" title="History (H)" aria-label="History" aria-keyshortcuts="H">${ICON.history}</button>
      <button class="small ghost icon" id="rulesBtn" title="How to play" aria-label="How to play">${ICON.help}</button>
      <button class="small ghost icon" id="soundBtn" title="Sound: ${soundOn() ? 'on' : 'off'} (M)" aria-label="Sound" aria-pressed="${soundOn()}" aria-keyshortcuts="M">${soundOn() ? ICON.sound : ICON.muted}</button>
      <button class="small ghost icon" id="speedBtn" title="${speedTitle(watch)}" aria-label="${watch ? 'Speed' : 'Animation speed'}: ${speed()}">${speedGlyph()}</button>
      <span class="tray-sep" aria-hidden="true"></span>
      ${leave}
    </div>`;
}

/** The replay's rail: what it is, and the way out. */
export const replayRail = () => `<div class="rail"><div class="plaque"><b>Replay</b></div><span class="rail-note">every card face up</span></div>
  <div class="tools tray"><button class="small ghost icon" id="closeReplay" title="Back to the results (Esc)" aria-label="Close the replay">${ICON.close}<span class="lbl">Close</span></button></div>`;
