import test from 'node:test';
import assert from 'node:assert';
import { resolve, sheet } from '../../src/client/keys.ts';
import type { KeyContext, KeyPress, SheetContext } from '../../src/client/keys.ts';

// A key press and the screen it happens on; both default to "on the table,
// nothing open, nothing focused, no move to make".
const press = (key: string | undefined, ctx: Partial<KeyContext> = {}, mods: Partial<KeyPress> = {}) => resolve({ key, shift: false, ctrl: false, meta: false, alt: false, repeat: false, ...mods },
  { table: true, focus: null, curtain: null, modal: null, drawer: false, explainer: false, move: null, ...ctx });
const BID: Partial<KeyContext> = { move: { kind: 'bid' } };
const IN_BOX: Partial<KeyContext> = { move: { kind: 'bid' }, focus: 'bid' };
// The bid box takes focus when your bid comes up (so digits reach the page even
// where an extension such as Vimium takes keys typed outside a text box).
const FRESH: Partial<KeyContext> = { ...IN_BOX, bidFresh: true };
const RPS: Partial<KeyContext> = { move: { kind: 'rps' } };
const reveal = (cards: number): Partial<KeyContext> => ({ move: { kind: 'reveal', cards } });

test('bidding: typing a number starts a new bid in the box', () => {
  assert.deepStrictEqual(press('7', BID), { cmd: 'bid-type', arg: '7' });
  assert.deepStrictEqual(press('0', { ...BID, focus: 'button' }), { cmd: 'bid-type', arg: '0' });
  assert.strictEqual(press('7', IN_BOX), null, 'in the box, digits are typed by the box');
  assert.strictEqual(press('Backspace', IN_BOX), null);
  assert.strictEqual(press('ArrowLeft', IN_BOX), null);
});

test('bidding: arrows and +/- step the bid, Shift+arrow by 5', () => {
  for (const ctx of [BID, IN_BOX]) {
    assert.deepStrictEqual(press('ArrowUp', ctx), { cmd: 'bid-step', arg: 1 });
    assert.deepStrictEqual(press('ArrowDown', ctx), { cmd: 'bid-step', arg: -1 });
    assert.deepStrictEqual(press('ArrowUp', ctx, { shift: true }), { cmd: 'bid-step', arg: 5 });
    assert.deepStrictEqual(press('ArrowDown', ctx, { shift: true }), { cmd: 'bid-step', arg: -5 });
    assert.deepStrictEqual(press('+', ctx), { cmd: 'bid-step', arg: 1 });
    assert.deepStrictEqual(press('=', ctx), { cmd: 'bid-step', arg: 1 });
    assert.deepStrictEqual(press('-', ctx), { cmd: 'bid-step', arg: -1 });
  }
  // "+" needs Shift on many layouts: that must not make it a step of 5
  assert.deepStrictEqual(press('+', BID, { shift: true }), { cmd: 'bid-step', arg: 1 });
  assert.deepStrictEqual(press('ArrowUp', BID, { repeat: true }), { cmd: 'bid-step', arg: 1 }, 'holding an arrow keeps counting');
});

test('bidding: Enter bids only from the box, so a stray Enter never bids 0', () => {
  assert.deepStrictEqual(press('Enter', IN_BOX), { cmd: 'bid-submit' });
  assert.deepStrictEqual(press('Enter', BID), { cmd: 'bid-focus' });
  assert.strictEqual(press('Enter', { ...BID, focus: 'button' }), null, 'Enter on a focused button presses that button');
  assert.strictEqual(press('Enter', IN_BOX, { repeat: true }), null, 'holding Enter bids once');
});

test('bidding: the box refuses characters a whole-number bid never has', () => {
  for (const k of ['e', 'E', '.', ',']) assert.deepStrictEqual(press(k, IN_BOX), { cmd: 'swallow' }, k);
  for (const k of ['e', '.']) assert.deepStrictEqual(press(k, FRESH), { cmd: 'swallow' }, `${k}, in a box that took focus by itself`);
});

test('bidding: a box that took focus by itself acts as if nothing had focus, until touched', () => {
  assert.deepStrictEqual(press('7', FRESH), { cmd: 'bid-type', arg: '7' }, 'a digit starts a new bid, not 07');
  assert.deepStrictEqual(press('Enter', FRESH), { cmd: 'bid-focus' }, 'Enter does not bid 0 yet');
  assert.deepStrictEqual(press('ArrowUp', FRESH), { cmd: 'bid-step', arg: 1 });
  assert.strictEqual(press('Escape', FRESH), null, 'nothing to leave');
  assert.deepStrictEqual(press('h', FRESH), { cmd: 'toggle', arg: 'drawer' });
  // once touched (the commands above clear bidFresh: views/table/dock.ts), it is the box again
  assert.deepStrictEqual(press('Enter', IN_BOX), { cmd: 'bid-submit' });
  assert.strictEqual(press('7', IN_BOX), null);
  // only the bid box can be fresh
  assert.strictEqual(press('Enter', { ...BID, focus: 'button', bidFresh: true }), null);
});

test('a move already sent (or no move) leaves the keys alone', () => {
  assert.strictEqual(press('7', {}), null);
  assert.strictEqual(press('Enter', { focus: 'bid' }), null, 'sent bid: a second Enter does nothing');
  assert.strictEqual(press('ArrowUp', {}), null, 'arrows scroll the page as usual');
  assert.strictEqual(press('r', {}), null);
  assert.strictEqual(press('1', {}), null);
});

test('tie: ← ↓ → pick rock, paper and scissors, like the buttons left to right', () => {
  assert.deepStrictEqual(press('ArrowLeft', RPS), { cmd: 'rps', arg: 'rock' });
  assert.deepStrictEqual(press('ArrowDown', RPS), { cmd: 'rps', arg: 'paper' });
  assert.deepStrictEqual(press('ArrowRight', RPS), { cmd: 'rps', arg: 'scissors' });
  assert.deepStrictEqual(press('ArrowLeft', { ...RPS, focus: 'button' }), { cmd: 'rps', arg: 'rock' }, 'also with a throw focused');
  assert.strictEqual(press('ArrowDown', RPS, { repeat: true }), null, 'a held arrow throws once');
  assert.strictEqual(press('ArrowUp', RPS), null);
  assert.strictEqual(press('ArrowLeft', {}), null, 'no tie: the arrows scroll the page');
  assert.deepStrictEqual(press('ArrowDown', BID), { cmd: 'bid-step', arg: -1 }, 'while bidding, ↓ is one less');
});

test('tie: R, P and S still work, in either case', () => {
  assert.deepStrictEqual(press('r', RPS), { cmd: 'rps', arg: 'rock' });
  assert.deepStrictEqual(press('P', RPS, { shift: true }), { cmd: 'rps', arg: 'paper' });
  assert.deepStrictEqual(press('s', RPS), { cmd: 'rps', arg: 'scissors' });
  assert.strictEqual(press('r', RPS, { repeat: true }), null);
  assert.strictEqual(press('r', BID), null, 'no rock-paper-scissors while bidding');
});

test('reveal: 1 to N pick a card from the left, nothing past the hand', () => {
  assert.deepStrictEqual(press('1', reveal(3)), { cmd: 'reveal', arg: 0 });
  assert.deepStrictEqual(press('3', reveal(3)), { cmd: 'reveal', arg: 2 });
  assert.strictEqual(press('4', reveal(3)), null);
  assert.strictEqual(press('0', reveal(3)), null);
  assert.strictEqual(press('1', reveal(3), { repeat: true }), null, 'a held key reveals once');
  // AZERTY: digits need Shift, and still arrive as e.key '1'
  assert.deepStrictEqual(press('1', reveal(3), { shift: true }), { cmd: 'reveal', arg: 0 });
});

// AZERTY's top row types & é " ' ( without Shift; e.code still names the digit.
const azerty = (key: string, code: string, ctx: Partial<KeyContext>, mods: Partial<KeyPress> = {}) => press(key, ctx, { code, ...mods });

test('AZERTY: the top row bids and reveals without Shift', () => {
  assert.deepStrictEqual(azerty('&', 'Digit1', reveal(3)), { cmd: 'reveal', arg: 0 });
  assert.deepStrictEqual(azerty('"', 'Digit3', reveal(3)), { cmd: 'reveal', arg: 2 });
  assert.strictEqual(azerty("'", 'Digit4', reveal(3)), null, 'nothing past the hand');
  assert.strictEqual(azerty('à', 'Digit0', reveal(3)), null);
  assert.deepStrictEqual(azerty('é', 'Digit2', BID), { cmd: 'bid-type', arg: '2' });
  assert.deepStrictEqual(azerty('é', 'Digit2', FRESH), { cmd: 'bid-type', arg: '2' }, 'a box that took focus by itself starts a new bid');
  // in the box: the box would refuse é, so the digit is added for it
  assert.deepStrictEqual(azerty('é', 'Digit2', IN_BOX), { cmd: 'bid-type', arg: '2', append: true });
  assert.strictEqual(azerty('2', 'Digit2', IN_BOX, { shift: true }), null, 'with Shift it types 2 itself');
  // the 6 key types − there: it is 6 (− on the keypad still steps)
  assert.deepStrictEqual(azerty('-', 'Digit6', BID), { cmd: 'bid-type', arg: '6' });
  assert.deepStrictEqual(azerty('-', 'NumpadSubtract', BID), { cmd: 'bid-step', arg: -1 });
  // QWERTY: Shift+1 is !, not 1
  assert.strictEqual(azerty('!', 'Digit1', reveal(3), { shift: true }), null);
  assert.strictEqual(azerty('&', 'Digit1', {}), null, 'no move, no key');
});

test('table keys: H history, M sound, ? shortcuts, also from the bid box', () => {
  const contexts: Partial<KeyContext>[] = [{}, BID, IN_BOX, RPS, reveal(2), { focus: 'button' }];
  for (const ctx of contexts) {
    assert.deepStrictEqual(press('h', ctx), { cmd: 'toggle', arg: 'drawer' });
    assert.deepStrictEqual(press('m', ctx), { cmd: 'sound' });
    assert.deepStrictEqual(press('?', ctx, { shift: true }), { cmd: 'toggle', arg: 'keys' });
  }
  assert.strictEqual(press('h', {}, { repeat: true }), null, 'holding H does not flicker the drawer');
  assert.strictEqual(press('m', {}, { repeat: true }), null, 'holding M does not flicker the sound');
  assert.strictEqual(press('m', { focus: 'field' }), null, 'M in a text box is a letter');
  assert.strictEqual(press('c', {}), null, 'no C: the value chart is always on the board');
});

test('modifier keys are left to the browser', () => {
  assert.strictEqual(press('r', RPS, { meta: true }), null, 'Cmd+R reloads');
  assert.strictEqual(press('c', {}, { ctrl: true }), null, 'Ctrl+C copies');
  assert.strictEqual(press('1', reveal(3), { alt: true }), null);
  assert.strictEqual(press('Escape', { modal: 'rules' }, { ctrl: true }), null);
});

test('nothing outside the table, or while typing in another field', () => {
  assert.strictEqual(press('h', { table: false }), null);
  assert.strictEqual(press('?', { table: false }), null);
  assert.strictEqual(press('h', { focus: 'field' }), null);
  assert.strictEqual(press('7', { ...BID, focus: 'field' }), null);
  assert.strictEqual(press(undefined, BID), null, 'keydown without a key (autofill)');
});

test('Escape closes the topmost thing, then leaves the bid box', () => {
  assert.deepStrictEqual(press('Escape', { modal: 'keys', drawer: true, explainer: true }), { cmd: 'close', arg: 'keys' });
  assert.deepStrictEqual(press('Escape', { modal: 'other' }), { cmd: 'close', arg: 'other' });
  assert.deepStrictEqual(press('Escape', { drawer: true, explainer: true }), { cmd: 'close', arg: 'drawer' });
  assert.deepStrictEqual(press('Escape', { explainer: true, ...IN_BOX }), { cmd: 'close', arg: 'explainer' });
  assert.deepStrictEqual(press('Escape', IN_BOX), { cmd: 'blur' });
  assert.strictEqual(press('Escape', {}), null);
  assert.deepStrictEqual(press('Escape', { table: false, modal: 'rules' }), { cmd: 'close', arg: 'rules' }, 'the rules on the home page');
  assert.strictEqual(press('Escape', { modal: 'rules' }, { repeat: true }), null, 'one layer per press');
});

test('Escape closes the replay (under a dialog or the history, over everything else)', () => {
  const rp = { table: false, replay: true };
  assert.deepStrictEqual(press('Escape', rp), { cmd: 'close', arg: 'replay' });
  assert.deepStrictEqual(press('Escape', { ...rp, modal: 'rules' }), { cmd: 'close', arg: 'rules' });
  assert.deepStrictEqual(press('Escape', { ...rp, drawer: true }), { cmd: 'close', arg: 'drawer' });
  // the replay has its own arrow keys; of the table keys only ?, H and M work there
  for (const k of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'f', '1']) assert.strictEqual(press(k, rp), null, k);
});

test('pass and play: Escape skips the catch-up, once nothing else is open', () => {
  assert.deepStrictEqual(press('Escape', { catchup: true }), { cmd: 'close', arg: 'catchup' });
  assert.deepStrictEqual(press('Escape', { catchup: true, drawer: true }), { cmd: 'close', arg: 'drawer' });
  assert.deepStrictEqual(press('Escape', { catchup: true, modal: 'keys' }), { cmd: 'close', arg: 'keys' });
  // no move while it plays (keyboard.ts reports none): the table keys still work
  assert.strictEqual(press('1', { catchup: true }), null);
  assert.deepStrictEqual(press('h', { catchup: true }), { cmd: 'toggle', arg: 'drawer' });
});

test('watching bots: Space pauses and goes on, unless a button or a dialog has it', () => {
  assert.deepStrictEqual(press(' ', { watching: true }), { cmd: 'watch-pause' });
  assert.strictEqual(press(' ', {}), null, 'only while watching');
  assert.strictEqual(press(' ', { watching: true, focus: 'button' }), null, 'Space presses the focused button');
  assert.strictEqual(press(' ', { watching: true, modal: 'rules' }), null);
  assert.deepStrictEqual(press('h', { watching: true }), { cmd: 'toggle', arg: 'drawer' });
});

test('with a dialog open only its own key works', () => {
  assert.deepStrictEqual(press('?', { modal: 'keys' }), { cmd: 'toggle', arg: 'keys' });
  assert.strictEqual(press('h', { modal: 'keys' }), null);
  assert.strictEqual(press('?', { modal: 'rules' }), null);
  assert.strictEqual(press('h', { modal: 'other' }), null);
  assert.strictEqual(press('r', { ...RPS, modal: 'rules' }), null, 'no move from under a dialog');
  assert.strictEqual(press('7', { ...BID, modal: 'keys' }), null);
  assert.strictEqual(press('Enter', { ...IN_BOX, modal: 'rules' }), null);
});

test('pass-the-device screen: Enter or Space once it has been seen, Esc cancels a peek', () => {
  const up = (ready: boolean, peek = false): Partial<KeyContext> => ({ curtain: { ready, peek } });
  assert.deepStrictEqual(press('Enter', up(true)), { cmd: 'curtain-go' });
  assert.deepStrictEqual(press(' ', up(true)), { cmd: 'curtain-go' });
  // swallowed, not ignored: the focused button would take them otherwise
  assert.deepStrictEqual(press('Enter', up(false)), { cmd: 'swallow' }, 'the previous player\'s extra Enter, right as it appears');
  assert.deepStrictEqual(press(' ', up(false)), { cmd: 'swallow' });
  assert.deepStrictEqual(press('Enter', up(true), { repeat: true }), { cmd: 'swallow' }, 'a held Enter');
  assert.deepStrictEqual(press('Escape', up(false, true)), { cmd: 'curtain-cancel' });
  assert.strictEqual(press('Escape', up(true)), null, 'a turn can\'t be cancelled, only a peek');
  // it covers the table: no table key works under it
  for (const k of ['h', '?', '1', 'r', 'ArrowUp', 'ArrowLeft']) assert.strictEqual(press(k, { ...up(true), ...BID, ...RPS }), null, k);
});

test('F turns your hand over, when it can be', () => {
  assert.deepStrictEqual(press('f', { flip: true }), { cmd: 'flip' });
  assert.deepStrictEqual(press('F', { ...BID, flip: true }, { shift: true }), { cmd: 'flip' });
  assert.deepStrictEqual(press('f', { ...reveal(3), flip: true }), { cmd: 'flip' }, 'face down while you must reveal: F turns it up');
  assert.strictEqual(press('f', {}), null, 'no hand to turn over (watching, the game over)');
  assert.strictEqual(press('f', { flip: true, modal: 'keys' }), null);
  assert.strictEqual(press('f', { flip: true, focus: 'field' }), null);
  assert.strictEqual(press('f', { flip: true }, { repeat: true }), null, 'a held F turns it over once');
});

test('the replay: ?, H and M (its arrows are its own), and Esc', () => {
  const RP: Partial<KeyContext> = { table: false, replay: true };
  assert.deepStrictEqual(press('?', RP), { cmd: 'toggle', arg: 'keys' });
  assert.deepStrictEqual(press('h', RP), { cmd: 'toggle', arg: 'drawer' });
  assert.deepStrictEqual(press('m', RP), { cmd: 'sound' });
  assert.deepStrictEqual(press('?', { ...RP, modal: 'keys' }), { cmd: 'toggle', arg: 'keys' });
  assert.deepStrictEqual(press('Escape', { ...RP, modal: 'keys' }), { cmd: 'close', arg: 'keys' });
  assert.deepStrictEqual(press('Escape', RP), { cmd: 'close', arg: 'replay' });
  for (const k of ['f', 'ArrowLeft', 'Home', ' ']) assert.strictEqual(press(k, { ...RP, flip: true }), null, k);
  assert.strictEqual(press('?', { table: false }), null, 'elsewhere (home, lobby) there is no sheet');
});

// The keys a sheet lists, and its section titles.
const keysOf = (at: SheetContext) => sheet(at).flatMap(([, rows]) => rows.flatMap(([keys]) => keys));
const titlesOf = (at: SheetContext) => sheet(at).map(([title]) => title);
const says = (at: SheetContext, text: string) => sheet(at).some(([, rows]) => rows.some(([, what]) => what.includes(text)));

test('the shortcut sheets, together, cover every key resolve() knows', () => {
  const all: SheetContext[] = [{ on: 'table', ties: true, hide: true, pass: true }, { on: 'watch' }, { on: 'replay' }];
  const listed = all.flatMap(keysOf).join(' ');
  for (const k of ['0–9', '↑', '↓', '+', '−', 'Enter', 'Space', '←', '→', '1–5', 'H', 'F', 'M', '?', 'Esc', 'Home', 'End']) assert.ok(listed.includes(k), k);
  assert.ok(says(all[0], 'R, P, S'), 'R, P, S are mentioned');
  for (const at of all) assert.ok(keysOf(at).includes('?') && keysOf(at).includes('Esc'), `${at.on}: ? and Esc`);
});

test('each sheet lists only the keys that work where it is opened', () => {
  // your seat online, after the first auction: no ties to throw, no pass and play
  const online: SheetContext = { on: 'table', hide: true };
  assert.deepStrictEqual(titlesOf(online), ['Your move', 'Table']);
  assert.ok(keysOf(online).includes('F') && keysOf(online).includes('0–9'));
  assert.ok(!says(online, 'Rock, paper'), 'ties go to rock-paper-scissors only in the first auction');
  assert.ok(says({ ...online, ties: true }, 'Rock, paper'));
  assert.ok(!keysOf({ ...online, hide: false }).includes('F'));
  // pass and play adds the curtain; alone against bots on this device, it doesn't
  assert.deepStrictEqual(titlesOf({ on: 'table', pass: true }), ['Your move', 'Table', 'Pass and play']);
  // watching bots: no moves of yours, no hand to hide
  assert.deepStrictEqual(titlesOf({ on: 'watch', hide: true }), ['Watching bots', 'Table']);
  assert.ok(!keysOf({ on: 'watch' }).includes('0–9') && !keysOf({ on: 'watch', hide: true }).includes('F'));
  assert.deepStrictEqual(titlesOf({ on: 'watch', over: true }), ['Table'], 'a finished game has nothing to pause');
  // the game over: nothing to bid, throw, reveal or hide
  const over = keysOf({ on: 'table', over: true, ties: true, hide: true, pass: true });
  assert.deepStrictEqual(titlesOf({ on: 'table', over: true, pass: true }), ['Table']);
  for (const k of ['0–9', 'Enter', '1–5', 'F', 'Space']) assert.ok(!over.includes(k), k);
  // the replay: its own keys, and its top bar's (history, sound); nothing of a move
  assert.deepStrictEqual(titlesOf({ on: 'replay' }), ['Replay']);
  assert.ok(keysOf({ on: 'replay' }).includes('H') && keysOf({ on: 'replay' }).includes('M'));
  for (const k of ['0–9', 'Enter', '1–5', 'F', 'Space']) assert.ok(!keysOf({ on: 'replay' }).includes(k), k);
  for (const at of [online, { on: 'watch' } as const, { on: 'table', over: true } as const]) assert.ok(!keysOf(at).includes('Home'), `${at.on}: no replay keys`);
});
