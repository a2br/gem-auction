'use strict';
// Keyboard shortcuts on the game table.
//
// resolve() says what a key press means given what is on screen; app.js
// builds that context from the page and carries the command out, mostly by
// clicking the same buttons a mouse would. No DOM here, so the mapping is
// tested on its own (test/keys.test.js). SHEET is the list the "?" key shows.
(function (root) {
  const RPS = { r: 'rock', p: 'paper', s: 'scissors' };

  const SHEET = [
    ['Your move', [
      [['0–9'], 'Type your bid'],
      [['↑', '↓'], 'One more, one less (with Shift: 5)'],
      [['Enter'], 'Place your bid'],
      [['R', 'P', 'S'], 'Rock, paper or scissors, on a tie'],
      [['1–5'], 'Reveal that gem from your hand, counted from the left'],
    ]],
    ['Table', [
      [['H'], 'History'],
      [['?'], 'These shortcuts'],
      [['Esc'], 'Close what is open (also the replay)'],
    ]],
    ['Pass and play', [
      [['Enter'], 'Show my cards, on the “pass the device” screen'],
      [['Esc'], 'Skip the catch-up'],
    ]],
  ];

  // Commands that may fire again while the key is held down. Everything else
  // (a reveal, a bid, the curtain) needs a fresh press, so holding a key never
  // makes a second move, or one for the next person at the device.
  const REPEATS = new Set(['bid-step', 'swallow']);

  /**
   * ev:  { key, shift, ctrl, meta, alt, repeat } (from a keydown event)
   * ctx: {
   *   table:     the game table is on screen,
   *   focus:     what has keyboard focus: 'bid' (the bid box), 'field' (any
   *              other text box or select), 'button' (anything else), or null,
   *   curtain:   null, or { ready, peek } on the pass-the-device screen; ready
   *              once it has been up long enough to be seen,
   *   modal:     the topmost dialog: 'keys' | 'rules' | 'results' | null,
   *   replay:    the end-of-game replay is on screen (it has its own arrow keys),
   *   drawer:    the history drawer is open,
   *   explainer: the loan/investment explainer is open,
   *   catchup:   pass and play is replaying what happened since you last had
   *              the device,
   *   move:      the move you can make right now, or null: { kind: 'bid' },
   *              { kind: 'rps' } or { kind: 'reveal', cards: hand size },
   * }
   * Returns null (leave the key to the browser) or { cmd, arg }.
   */
  function resolve(ev, ctx) {
    const c = command(ev, ctx);
    return c && (!ev.repeat || REPEATS.has(c.cmd)) ? c : null;
  }

  function command(ev, ctx) {
    if (ev.ctrl || ev.meta || ev.alt) return null; // browser and system shortcuts
    if (!ev.key) return null; // e.g. the keydown Chrome sends when it autofills a field
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;

    // The pass-the-device screen covers the table: only its own buttons.
    if (ctx.curtain) {
      if (k === 'Escape' && ctx.curtain.peek) return { cmd: 'curtain-cancel' };
      if ((k === 'Enter' || k === ' ') && ctx.curtain.ready) return { cmd: 'curtain-go' };
      return null;
    }

    // Escape closes the topmost thing (also on the home page, for the rules).
    if (k === 'Escape') {
      if (ctx.modal) return { cmd: 'close', arg: ctx.modal };
      if (ctx.replay) return { cmd: 'close', arg: 'replay' };
      if (ctx.drawer) return { cmd: 'close', arg: 'drawer' };
      if (ctx.explainer) return { cmd: 'close', arg: 'explainer' };
      if (ctx.catchup) return { cmd: 'close', arg: 'catchup' };
      if (ctx.focus === 'bid') return { cmd: 'blur' };
      return null;
    }
    if (!ctx.table || ctx.focus === 'field') return null;

    // A dialog is open: only its own key, which closes it.
    if (ctx.modal) {
      if (k === '?' && ctx.modal === 'keys') return { cmd: 'toggle', arg: 'keys' };
      return null;
    }

    const move = ctx.move ? ctx.move.kind : null;
    const inBox = ctx.focus === 'bid';
    if (move === 'bid') {
      // Typing a number starts a new bid; in the box, digits are the box's.
      if (/^[0-9]$/.test(k)) return inBox ? null : { cmd: 'bid-type', arg: k };
      if (k === 'ArrowUp') return { cmd: 'bid-step', arg: ev.shift ? 5 : 1 };
      if (k === 'ArrowDown') return { cmd: 'bid-step', arg: ev.shift ? -5 : -1 };
      if (k === '+' || k === '=') return { cmd: 'bid-step', arg: 1 };
      if (k === '-') return { cmd: 'bid-step', arg: -1 };
      // Enter bids only from the box, so a stray Enter never bids 0;
      // elsewhere it puts you in the box. On a button, Enter is the button's.
      if (k === 'Enter') return inBox ? { cmd: 'bid-submit' } : ctx.focus ? null : { cmd: 'bid-focus' };
      // the number box would accept these, but a bid is a whole number
      if (inBox && /^[e.,]$/.test(k)) return { cmd: 'swallow' };
    }
    if (move === 'rps' && RPS[k]) return { cmd: 'rps', arg: RPS[k] };
    if (move === 'reveal' && /^[1-9]$/.test(k) && Number(k) <= ctx.move.cards) return { cmd: 'reveal', arg: Number(k) - 1 };

    if (k === 'h') return { cmd: 'toggle', arg: 'drawer' };
    if (k === '?') return { cmd: 'toggle', arg: 'keys' };
    return null;
  }

  const api = { resolve, SHEET };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GemKeys = api;
})(this);
