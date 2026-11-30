// Keyboard shortcuts on the game table.
//
// resolve() says what a key press means given what is on screen; keyboard.ts
// builds that context from the page and carries the command out, mostly by
// clicking the same buttons a mouse would. No DOM here, so the mapping is
// tested on its own (test/client/keys.test.ts). SHEET is the list the "?" key shows.

import type { Rps } from '../game/types.ts';

const RPS: Partial<Record<string, Rps>> = { r: 'rock', p: 'paper', s: 'scissors' };

/** Sections of [keys, what they do]. */
export const SHEET: [string, [string[], string][]][] = [
  ['Your move', [
    [['0–9'], 'Type your bid'],
    [['↑', '↓'], 'One more, one less (with Shift: 5)'],
    [['Enter'], 'Place your bid'],
    [['R', 'P', 'S'], 'Rock, paper or scissors, on a tie'],
    [['1–5'], 'Reveal that gem from your hand, counted from the left'],
  ]],
  ['Table', [
    [['H'], 'History'],
    [['M'], 'Sound on or off'],
    [['?'], 'These shortcuts'],
    [['Esc'], 'Close what is open (also the replay)'],
  ]],
  ['Pass and play', [
    [['Enter'], 'Show my cards, on the “pass the device” screen'],
    [['Esc'], 'Skip the catch-up'],
  ]],
  ['Watching bots', [
    [['Space'], 'Pause or go on'],
  ]],
];

/** A keydown event. `key` can be missing (the keydown Chrome sends when it autofills a field). */
export interface KeyPress { key: string | undefined; shift: boolean; ctrl: boolean; meta: boolean; alt: boolean; repeat: boolean }

/** The topmost dialog; other: one with no key of its own. */
export type Modal = 'keys' | 'rules' | 'results' | 'other';

/** What is on screen when a key is pressed. */
export interface KeyContext {
  /** The game table is on screen. */
  table: boolean;
  /** What has keyboard focus: the bid box, any other text box or select, anything else, or nothing. */
  focus: 'bid' | 'field' | 'button' | null;
  /**
   * The bid box has focus only because the page put it there when your bid
   * came up, and you have not touched it since. Until you do, it acts as if
   * nothing had focus: a digit starts a new bid and Enter does not bid yet.
   * (The box takes focus so digits reach the page at all: keyboard-navigation
   * extensions such as Vimium take keys pressed outside a text box.)
   */
  bidFresh?: boolean;
  /** The pass-the-device screen; ready once it has been up long enough to be seen. */
  curtain: { ready: boolean; peek: boolean } | null;
  /** The topmost dialog. */
  modal: Modal | null;
  /** The end-of-game replay is on screen (it has its own arrow keys). */
  replay?: boolean;
  /** The history drawer is open. */
  drawer: boolean;
  /** The loan/investment explainer is open. */
  explainer: boolean;
  /** Pass and play is replaying what happened since you last had the device. */
  catchup?: boolean;
  /** A game of bots is being watched, and is not over yet. */
  watching?: boolean;
  /** The move you can make right now (cards: hand size), or null. */
  move: { kind: 'bid' } | { kind: 'rps' } | { kind: 'reveal'; cards: number } | null;
}

export type Command =
  | { cmd: 'curtain-go' }
  | { cmd: 'curtain-cancel' }
  | { cmd: 'close'; arg: Modal | 'replay' | 'drawer' | 'explainer' | 'catchup' }
  | { cmd: 'blur' }
  | { cmd: 'toggle'; arg: 'keys' | 'drawer' }
  | { cmd: 'bid-type'; arg: string }
  | { cmd: 'bid-step'; arg: number }
  | { cmd: 'bid-submit' }
  | { cmd: 'bid-focus' }
  | { cmd: 'swallow' }
  | { cmd: 'rps'; arg: Rps }
  | { cmd: 'reveal'; arg: number }
  | { cmd: 'watch-pause' }
  | { cmd: 'sound' };

// Commands that may fire again while the key is held down. Everything else
// (a reveal, a bid, the curtain) needs a fresh press, so holding a key never
// makes a second move, or one for the next person at the device.
const REPEATS = new Set<Command['cmd']>(['bid-step', 'swallow']);

/** What a key press means here: null (leave the key to the browser) or a command. */
export function resolve(ev: KeyPress, ctx: KeyContext): Command | null {
  const c = command(ev, ctx);
  return c && (!ev.repeat || REPEATS.has(c.cmd)) ? c : null;
}

function command(ev: KeyPress, ctx: KeyContext): Command | null {
  if (ev.ctrl || ev.meta || ev.alt) return null; // browser and system shortcuts
  if (!ev.key) return null; // e.g. the keydown Chrome sends when it autofills a field
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;

  // The pass-the-device screen covers the table: only its own buttons.
  if (ctx.curtain) {
    if (k === 'Escape' && ctx.curtain.peek) return { cmd: 'curtain-cancel' };
    // its button has focus: an Enter or Space too soon, or held, must not
    // press it either, so those are swallowed rather than let through
    if (k === 'Enter' || k === ' ') return ctx.curtain.ready && !ev.repeat ? { cmd: 'curtain-go' } : { cmd: 'swallow' };
    return null;
  }
  // A bid box that took focus by itself counts as nothing focused (bidFresh).
  const focus = ctx.focus === 'bid' && ctx.bidFresh ? null : ctx.focus;

  // Escape closes the topmost thing (also on the home page, for the rules).
  if (k === 'Escape') {
    if (ctx.modal) return { cmd: 'close', arg: ctx.modal };
    if (ctx.replay) return { cmd: 'close', arg: 'replay' };
    if (ctx.drawer) return { cmd: 'close', arg: 'drawer' };
    if (ctx.explainer) return { cmd: 'close', arg: 'explainer' };
    if (ctx.catchup) return { cmd: 'close', arg: 'catchup' };
    if (focus === 'bid') return { cmd: 'blur' };
    return null;
  }
  if (!ctx.table || focus === 'field') return null;

  // A dialog is open: only its own key, which closes it.
  if (ctx.modal) {
    if (k === '?' && ctx.modal === 'keys') return { cmd: 'toggle', arg: 'keys' };
    return null;
  }

  const m = ctx.move;
  const move = m ? m.kind : null;
  const inBox = focus === 'bid';
  if (move === 'bid') {
    // Typing a number starts a new bid; in the box, digits are the box's.
    if (/^[0-9]$/.test(k)) return inBox ? null : { cmd: 'bid-type', arg: k };
    if (k === 'ArrowUp') return { cmd: 'bid-step', arg: ev.shift ? 5 : 1 };
    if (k === 'ArrowDown') return { cmd: 'bid-step', arg: ev.shift ? -5 : -1 };
    if (k === '+' || k === '=') return { cmd: 'bid-step', arg: 1 };
    if (k === '-') return { cmd: 'bid-step', arg: -1 };
    // Enter bids only from a box you have touched, so a stray Enter never
    // bids 0; elsewhere it puts you in the box. On a button, Enter is the button's.
    if (k === 'Enter') return inBox ? { cmd: 'bid-submit' } : focus ? null : { cmd: 'bid-focus' };
    // the number box would accept these, but a bid is a whole number
    if (ctx.focus === 'bid' && /^[e.,]$/.test(k)) return { cmd: 'swallow' };
  }
  const rps = RPS[k];
  if (move === 'rps' && rps) return { cmd: 'rps', arg: rps };
  if (m && m.kind === 'reveal' && /^[1-9]$/.test(k) && Number(k) <= m.cards) return { cmd: 'reveal', arg: Number(k) - 1 };

  // (on a button, Space is the button's)
  if (k === ' ' && ctx.watching && !ctx.focus) return { cmd: 'watch-pause' };
  if (k === 'h') return { cmd: 'toggle', arg: 'drawer' };
  if (k === 'm') return { cmd: 'sound' };
  if (k === '?') return { cmd: 'toggle', arg: 'keys' };
  return null;
}
