// Keyboard shortcuts on the game table.
//
// resolve() says what a key press means given what is on screen; keyboard.ts
// builds that context from the page and carries the command out, mostly by
// clicking the same buttons a mouse would. No DOM here, so the mapping is
// tested on its own (test/client/keys.test.ts). sheet() is the list the "?" key
// shows, for where it is pressed.

import type { Rps } from '../game/types.ts';

// ← ↓ → follow the buttons, left to right, and sit together on every layout;
// R, P, S still work for those used to them.
const RPS: Partial<Record<string, Rps>> = { ArrowLeft: 'rock', ArrowDown: 'paper', ArrowRight: 'scissors', r: 'rock', p: 'paper', s: 'scissors' };

/** Where the "?" sheet is opened, so it lists only the keys that work there. */
export interface SheetContext {
  /** The game table (yours, online or on this device), bots being watched, or the end-of-game replay. */
  on: 'table' | 'watch' | 'replay';
  /** The game is over: no moves left to make. */
  over?: boolean;
  /** A tie can still go to rock-paper-scissors (only the first auction's does: RULES.md). */
  ties?: boolean;
  /** Your hand can be turned face down. */
  hide?: boolean;
  /** Pass and play, with more than one person taking the device: the curtain and the catch-up. */
  pass?: boolean;
}
type Row = [string[], string];
const when = (c: boolean | undefined, row: Row): Row[] => (c ? [row] : []);

/** The sheet's sections of [keys, what they do], for where it is opened. */
export function sheet(at: SheetContext): [string, Row[]][] {
  const help: Row = [['?'], 'These shortcuts'];
  if (at.on === 'replay') {
    return [['Replay', [
      [['←', '→'], 'Previous or next round'],
      [['Home', 'End'], 'The start, the end of the game'],
      [['H'], 'History'],
      [['M'], 'Sound on or off'],
      help,
      [['Esc'], 'Close what is open, then back to the scores'],
    ]]];
  }
  const out: [string, Row[]][] = [];
  const playing = at.on === 'table' && !at.over;
  if (playing) {
    out.push(['Your move', [
      [['0–9'], 'Type your bid'],
      [['↑', '↓'], 'One more, one less (with Shift: 5)'],
      [['+', '−'], 'One more, one less'],
      [['Enter'], 'Place your bid'],
      ...when(at.ties, [['←', '↓', '→'], 'Rock, paper or scissors, on a tie (R, P, S work too)']),
      [['1–5'], 'Reveal that gem from your hand, counted from the left'],
    ]]);
  }
  if (at.on === 'watch' && !at.over) out.push(['Watching bots', [[['Space'], 'Pause or go on']]]);
  out.push(['Table', [
    [['H'], 'History'],
    ...when(playing && at.hide, [['F'], 'Hide your hand, your bid and your mission progress, to show your screen; again to show them']),
    [['M'], 'Sound on or off'],
    help,
    [['Esc'], 'Close what is open'],
  ]]);
  if (playing && at.pass) {
    out.push(['Pass and play', [
      [['Enter', 'Space'], 'Show my cards, on the “pass the device” screen'],
      [['Esc'], 'Skip the catch-up'],
    ]]);
  }
  return out;
}

/**
 * A keydown event. `key` can be missing (the keydown Chrome sends when it
 * autofills a field). `code` is the key's place on the keyboard (Digit1…),
 * whatever it types.
 */
export interface KeyPress { key: string | undefined; code?: string; shift: boolean; ctrl: boolean; meta: boolean; alt: boolean; repeat: boolean }

/** The topmost dialog; other: one with no key of its own. */
export type Modal = 'keys' | 'rules' | 'other';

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
  /** Your hand can be turned face down or back up (its button is on screen). */
  flip?: boolean;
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
  /** append: add the digit to what the box holds (typed in the box, where the box itself would not take it) */
  | { cmd: 'bid-type'; arg: string; append?: true }
  | { cmd: 'bid-step'; arg: number }
  | { cmd: 'bid-submit' }
  | { cmd: 'bid-focus' }
  | { cmd: 'swallow' }
  | { cmd: 'rps'; arg: Rps }
  | { cmd: 'reveal'; arg: number }
  | { cmd: 'watch-pause' }
  | { cmd: 'sound' }
  | { cmd: 'flip' };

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
  // The digit a key stands for: the one it types, or else the one printed on
  // it. On AZERTY the top row types & é " ' ( without Shift: those keys still
  // bid and reveal (so there, the 6 key is 6, not −; − on the keypad still steps).
  const code = /^Digit[0-9]$/.exec(ev.code ?? '');
  const typed = /^[0-9]$/.test(k);
  const digit = typed ? k : code && !ev.shift ? code[0].slice(5) : null;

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
    if (ctx.drawer) return { cmd: 'close', arg: 'drawer' };
    if (ctx.replay) return { cmd: 'close', arg: 'replay' };
    if (ctx.explainer) return { cmd: 'close', arg: 'explainer' };
    if (ctx.catchup) return { cmd: 'close', arg: 'catchup' };
    if (focus === 'bid') return { cmd: 'blur' };
    return null;
  }
  if ((!ctx.table && !ctx.replay) || focus === 'field') return null;

  // A dialog is open: only its own key, which closes it.
  if (ctx.modal) {
    if (k === '?' && ctx.modal === 'keys') return { cmd: 'toggle', arg: 'keys' };
    return null;
  }
  // the replay steps with its own keys (keyboard.ts); here, the sheet and its top bar's
  if (!ctx.table) return k === '?' ? { cmd: 'toggle', arg: 'keys' } : k === 'h' ? { cmd: 'toggle', arg: 'drawer' } : k === 'm' ? { cmd: 'sound' } : null;

  const m = ctx.move;
  const move = m ? m.kind : null;
  const inBox = focus === 'bid';
  if (move === 'bid') {
    // Typing a number starts a new bid; in the box, digits are the box's,
    // but one it would refuse (AZERTY without Shift) is added for it.
    if (digit) return !inBox ? { cmd: 'bid-type', arg: digit } : typed ? null : { cmd: 'bid-type', arg: digit, append: true };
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
  if (m && m.kind === 'reveal' && digit && digit !== '0' && Number(digit) <= m.cards) return { cmd: 'reveal', arg: Number(digit) - 1 };

  // (on a button, Space is the button's)
  if (k === ' ' && ctx.watching && !ctx.focus) return { cmd: 'watch-pause' };
  if (k === 'h') return { cmd: 'toggle', arg: 'drawer' };
  if (k === 'm') return { cmd: 'sound' };
  if (k === 'f' && ctx.flip) return { cmd: 'flip' };
  if (k === '?') return { cmd: 'toggle', arg: 'keys' };
  return null;
}
