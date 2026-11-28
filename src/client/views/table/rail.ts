// The top bar during a game: a rail of table pieces rather than a site header.
// The logo (home, the game keeps going) stays at its left; then the room's
// ticket (its code: a click copies the invite link), the round, and the gem
// supply, one pip per gem in the game: those won in their colours, those
// still to auction hollow. At the right, a tray of tools: history, rules,
// animation speed and leaving. The replay puts its own plaque on the rail.

import { speed } from '../../pacing.ts';
import { leaveArmed } from '../../play/actions.ts';
import { watching } from '../../play/local.ts';
import { state } from '../../state.ts';
import { gem } from '../../ui/cards.ts';
import { esc } from '../../ui/html.ts';
import { ICON } from '../../ui/icons.ts';
import type { Gem, View } from '../../../game/types.ts';
import type { AnyView } from '../../state.ts';

const SPEED_WORD: Record<string, string> = { slow: 'slow', normal: 'normal', fast: 'fast', off: 'off' };

/** The speed glyph: three chevrons, as many lit as the animations are quick; struck through when off. */
const CHEVRON = '<path d="M2 2.5 6.5 8 2 13.5"/>';
export const speedGlyph = () => `<svg class="spd" data-s="${speed()}" viewBox="0 0 22 16" aria-hidden="true">${[0, 6, 12].map((x) => `<g transform="translate(${x} 0)">${CHEVRON}</g>`).join('')}<path class="strike" d="M1 14 21 2"/></svg>`;
export const speedTitle = (watch: boolean) => `${watch ? 'Speed of the bots and the animations' : 'Animations'}: ${SPEED_WORD[speed()]} (click to change)`;

// Every gem of the game: won ones by colour, then the ones left.
function supply(g: View) {
  const won: Gem[] = g.gemTypes.flatMap((t) => new Array<Gem>(g.players.reduce((a, p) => a + p.gems[t], 0)).fill(t));
  const total = won.length + g.gemsLeft;
  const label = g.phase === 'over' ? `All ${total} gems auctioned` : `${g.gemsLeft} of ${total} gems left to auction`;
  return `<div class="supply" role="img" aria-label="${label}" title="${label}">
    <span class="supply-pips">${won.map((t) => gem(t, 'pip')).join('')}${'<i class="pip left"></i>'.repeat(g.gemsLeft)}</span>
    <span class="supply-n"><b class="num">${g.gemsLeft}</b> left</span>
  </div>`;
}

export function railHtml(view: AnyView, g: View) {
  const watch = watching();
  const over = g.phase === 'over';
  const where = watch ? `<span class="ticket watch" title="Watching bots: every hand is face up">${ICON.eye}<span>Watching</span></span>`
    : view.local ? ''
      : `<button class="ticket" id="roomTicket" title="Room ${esc(view.code)}: click to copy the invite link" aria-label="Room ${esc(view.code)}, copy the invite link">${esc(view.code)}</button>`;
  const won = g.players.reduce((a, p) => a + g.gemTypes.reduce((x, t) => x + p.gems[t], 0), 0);
  const done = Math.round((won / Math.max(1, won + g.gemsLeft)) * 100);
  const host = state.session?.mode === 'host';
  const leave = view.local
    ? `<button class="small ghost icon" id="quitLocal" title="Quit this game" aria-label="Quit">${ICON.exit}<span class="lbl">Quit</span></button>`
    : `<button class="small ghost icon ${leaveArmed() ? 'armed' : ''}" id="leaveGame" title="${host ? 'Close the room for everyone' : 'Leave the game: a bot takes your seat'}" aria-label="Leave">${ICON.exit}<span class="lbl">${leaveArmed() ? 'Click again to leave' : 'Leave'}</span></button>`;
  return `${where}<div class="rail">
      <div class="plaque round-plaque ${over ? 'over' : ''}" style="--done:${done}%" title="${g.gemsLeft} gem${g.gemsLeft === 1 ? '' : 's'} left to auction">${over ? '<b>Final</b>' : `<span class="k">Round</span><b class="num">${g.round}</b>`}</div>
      ${supply(g)}
    </div>
    <div class="tools tray">
      <button class="small ghost icon" id="openDrawer" title="History (H)" aria-label="History" aria-keyshortcuts="H">${ICON.history}</button>
      <button class="small ghost icon" id="rulesBtn" title="How to play" aria-label="How to play">${ICON.help}</button>
      <button class="small ghost icon" id="speedBtn" title="${speedTitle(watch)}" aria-label="${watch ? 'Speed' : 'Animation speed'}: ${speed()}">${speedGlyph()}</button>
      <span class="tray-sep" aria-hidden="true"></span>
      ${leave}
    </div>`;
}

/** The replay's rail: what it is, and the way out. */
export const replayRail = () => `<div class="rail"><div class="plaque round-plaque"><b>Replay</b></div><span class="rail-note">every card face up</span></div>
  <div class="tools tray"><button class="small ghost icon" id="closeReplay" title="Back to the results (Esc)" aria-label="Close the replay">${ICON.close}<span class="lbl">Close</span></button></div>`;
