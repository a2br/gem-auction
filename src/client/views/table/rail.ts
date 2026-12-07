// The top bar during a game: a rail of table pieces rather than a site header.
// The logo (home, the game keeps going) stays at its left, then the room's
// ticket (its code: a click copies the invite link). Across the middle, the
// game's track: the round, then a bar of one segment per gem in the game, then
// the gems left. Won gems fill the bar from the left in their colours, the gems
// up for auction now come next, faint, and the rest are dark: the game ends
// when the bar is full. At the right, a tray of tools: history, rules,
// sound, animation speed and leaving. The replay keeps the rail, its track at
// the round on show.

import { inviteLink } from '../../nav.ts';
import { cycleSpeed, soundOn, speed, toggleSound } from '../../pacing.ts';
import { armLeave, leaveArmed, leaveGame } from '../../play/actions.ts';
import { quitLocal, watching } from '../../play/local.ts';
import { IN_ARTIFACT, state } from '../../state.ts';
import { announce } from '../../ui/announce.ts';
import { $ } from '../../ui/dom.ts';
import { toast } from '../../ui/toast.ts';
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

/** What the game's track shows: gems won (in order), the gems on auction now, the gems left to auction. */
export interface Track { won: Gem[]; up: Gem[]; left: number; round: number; over: boolean }

// The game's track: the round, a bar of every gem in the game, the gems left.
export function trackOf(g: View): Track {
  const over = g.phase === 'over';
  return {
    won: wonGems(g.gemTypes, g.players),
    // the gems the treasure on auction would take, next along the bar
    up: !over && g.lot && g.lastAuction?.round !== g.round ? stakeSlots(g, g.lot).map((i) => g.gemOffer[i]).filter((x) => x !== null) : [],
    left: g.gemsLeft, round: g.round, over,
  };
}
/** Every gem the players have won, colour by colour. */
export const wonGems = (types: readonly Gem[], players: { gems: Record<Gem, number> }[]): Gem[] =>
  types.flatMap((t) => new Array<Gem>(players.reduce((a, p) => a + p.gems[t], 0)).fill(t));

function track(t: Track) {
  const { won, up, over } = t;
  const total = Math.max(1, won.length + t.left);
  const segs = Array.from({ length: total }, (_, i) =>
    `<i class="seg ${i < won.length ? `won g-${won[i]}` : i < won.length + up.length ? `up g-${up[i - won.length]}` : 'left'}"></i>`).join('');
  const label = over ? `Game over after ${t.round} rounds: all ${total} gems auctioned`
    : `Round ${t.round}: ${t.left} of ${total} gems left to auction${up.length ? ` (${up.length} up now)` : ''}`;
  // both versions of each end, the one not shown kept out of sight over it, so
  // the bar does not move when the game ends (or the replay steps to its end)
  const alt = (playing: string, ended: string) => `<span ${over ? 'class="unseen"' : ''}>${playing}</span><span ${over ? '' : 'class="unseen"'}>${ended}</span>`;
  return `<div class="track ${over ? 'over' : ''}" role="img" aria-label="${label}" title="${label}">
    <span class="track-round">${alt(`<b><span class="w">Round </span><span class="num">${t.round}</span></b>`, `${ICON.crown}<b>Final</b>`)}</span>
    <span class="segs" aria-hidden="true">${segs}</span>
    <span class="track-left">${alt(`<b class="num">${t.left}</b><span class="w"> gems</span> left`, `<b class="num">${t.round}</b> rounds`)}</span>
  </div>`;
}

// t: the track to show (the replay's round), if not the game's own
export function railHtml(view: AnyView, g: View, t: Track = trackOf(g)) {
  const watch = watching();
  const over = g.phase === 'over';
  const where = watch ? `<span class="ticket watch" title="Watching bots: every hand is face up">${ICON.eye}<span>Watching</span></span>`
    : view.local ? ''
      : `<button class="ticket" id="roomTicket" title="Room ${esc(view.code)}: click to copy the invite link" aria-label="Room ${esc(view.code)}, copy the invite link">${esc(view.code)}</button>`;
  const host = state.session?.mode === 'host';
  const leave = view.local
    ? `<button class="small ghost icon" id="quitLocal" title="Quit this game" aria-label="Quit">${ICON.exit}<span class="lbl">Quit</span></button>`
    : `<button class="small ghost icon ${leaveArmed() ? 'armed' : ''}" id="leaveGame" title="${host ? 'Close the room for everyone' : 'Leave the game: a bot takes your seat'}" aria-label="${leaveArmed() ? 'Click again to leave' : 'Leave'}">${ICON.exit}<span class="lbl">${leaveArmed() ? 'Click again to leave' : 'Leave'}</span></button>`;
  return `${where}<div class="rail">${track(t)}</div>
    <div class="tools tray">
      <button class="small ghost icon" id="openDrawer" title="History (H)" aria-label="History" aria-keyshortcuts="H">${ICON.history}</button>
      <button class="small ghost icon" id="rulesBtn" title="How to play" aria-label="How to play">${ICON.help}</button>
      <button class="small ghost icon" id="soundBtn" title="Sound: ${soundOn() ? 'on' : 'off'} (M)" aria-label="Sound" aria-pressed="${soundOn()}" aria-keyshortcuts="M">${soundOn() ? ICON.sound : ICON.muted}</button>
      <button class="small ghost icon" id="speedBtn" title="${speedTitle(watch)}" aria-label="${watch ? 'Speed' : 'Animation speed'}: ${speed()}">${speedGlyph()}</button>
      <span class="tray-sep" aria-hidden="true"></span>
      ${leave}
    </div>`;
}

// The tray's buttons (the history's is the drawer's: history.ts).
export function wireRail(view: AnyView) {
  const watch = watching();
  const on = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('speedBtn', () => {
    cycleSpeed();
    const b = document.getElementById('speedBtn');
    if (b) { b.innerHTML = speedGlyph(); b.title = speedTitle(watch); b.setAttribute('aria-label', `${watch ? 'Speed' : 'Animation speed'}: ${speed()}`); }
  });
  on('soundBtn', () => {
    toggleSound();
    const b = document.getElementById('soundBtn');
    if (b) soundButton(b);
  });
  if (view.local) {
    // a second click quits; the button says so meanwhile (it is only an icon otherwise)
    on('quitLocal', () => {
      const b = $('quitLocal'), l = b.querySelector('.lbl');
      if (b.classList.contains('armed')) return quitLocal();
      b.classList.add('armed');
      if (l) l.textContent = 'Click again to quit';
      b.setAttribute('aria-label', 'Click again to quit');
      announce('Click again to quit');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('armed'); if (l) l.textContent = 'Quit'; b.setAttribute('aria-label', 'Quit'); } }, 3000);
    });
    return;
  }
  on('roomTicket', () => {
    const link = IN_ARTIFACT ? view.code : inviteLink(view.code);
    navigator.clipboard.writeText(link).then(() => toast(IN_ARTIFACT ? `Room code ${view.code} copied` : 'Invite link copied', 'ok')).catch(() => toast(link, 'ok'));
  });
  // the label of the Leave button
  const leaveLabel = (text: string) => {
    const b = document.getElementById('leaveGame');
    const l = b && b.querySelector('.lbl');
    if (l) l.textContent = text;
    if (b) b.setAttribute('aria-label', text);
  };
  on('leaveGame', () => {
    if (leaveArmed()) return leaveGame();
    armLeave();
    $('leaveGame').classList.add('armed');
    leaveLabel('Click again to leave');
    announce('Click again to leave');
    setTimeout(() => { const x = document.getElementById('leaveGame'); if (x && !leaveArmed()) { x.classList.remove('armed'); leaveLabel('Leave'); } }, 3100);
  });
}
