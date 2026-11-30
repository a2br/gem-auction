// The keyboard. keys.ts decides what a key means from what is on screen;
// this reads the page for it and acts, by clicking the same buttons a mouse
// would, so a key goes through the same checks (a move already sent, a
// refused move).

import * as Keys from './keys.ts';
import { curtainShownAt } from './play/local.ts';
import { $app, all, isField } from './ui/dom.ts';
import { closeRules } from './views/rules.ts';
import { keysShown, setKeys } from './views/shortcuts.ts';
import { bidIsFresh, setBidDraft, stepBid, touchBid } from './views/table/dock.ts';
import { closeReplay, replayOpen, setFrame, stepReplay } from './views/table/replay.ts';
import { reviewCache } from './views/table/review.ts';
import type { Command, KeyContext, Modal } from './keys.ts';

// The pass-the-device screen ignores Enter for this long after it appears,
// so the previous player's extra Enter can't show the next player's cards.
const CURTAIN_GUARD = 600;
const MODALS: Partial<Record<string, Modal>> = { rulesModal: 'rules', keysModal: 'keys' };

function keyContext(): KeyContext {
  const a = document.activeElement;
  const focus = !a || a === document.body ? null : a.id === 'bid' ? 'bid' : isField(a) ? 'field' : 'button';
  const top = all('.modal', HTMLElement, $app).pop(); // same z-index: the last one is on top
  // your controls are greyed out (and ignored) once a move is sent
  const prompt = $app.querySelector('.dock > [data-k="prompt"]');
  const cards = $app.querySelectorAll('.fan.pick [data-reveal]').length;
  const curtain = document.querySelector('.curtain');
  return {
    table: !!$app.querySelector('.table'),
    focus,
    bidFresh: bidIsFresh(),
    curtain: curtain ? { ready: performance.now() - curtainShownAt() >= CURTAIN_GUARD, peek: !!document.getElementById('curtainCancel') } : null,
    modal: top ? MODALS[top.id] || (top.dataset.k === 'results' ? 'results' : 'other') : null,
    replay: replayOpen() && !!$app.querySelector('.replay'),
    drawer: !!$app.querySelector('.drawer.open'),
    explainer: !!$app.querySelector('#lotExplain:not(.hidden)'),
    catchup: !!document.getElementById('skipCatchUp'),
    watching: !!document.getElementById('watchPause'),
    flip: !!document.querySelector('#flipHand, #handUp'),
    move: !prompt || prompt.classList.contains('sent') ? null
      : document.getElementById('bidBtn') ? { kind: 'bid' }
        : prompt.querySelector('[data-rps]') ? { kind: 'rps' }
          : cards ? { kind: 'reveal', cards } : null,
  };
}

const LAYER_BUTTONS: Partial<Record<string, string>> = { results: 'hideResults', drawer: 'closeDrawer', explainer: 'lotExplainClose', catchup: 'skipCatchUp' };
function closeLayer(what: Extract<Command, { cmd: 'close' }>['arg']) {
  if (what === 'keys') return setKeys(false);
  if (what === 'rules') return closeRules();
  if (what === 'replay') return closeReplay();
  const btn = document.getElementById(String(LAYER_BUTTONS[what]));
  if (btn) btn.click();
}

// Whether the bid box's text is all selected, so a digit added for it
// (bid-type with append) replaces it, as typing would. A number box does not
// say where its caret is, so this follows what selects it: Tab into it and
// Enter (bid-focus). A click, typing, or a redraw (which puts the caret at
// the end: table.ts) leaves the caret instead.
let bidSelected = false;
let tabAt = -Infinity;
function trackBidSelection() {
  const isBid = (e: Event) => e.target instanceof Element && e.target.id === 'bid';
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab') tabAt = performance.now(); }, true);
  document.addEventListener('focusin', (e) => { if (isBid(e)) bidSelected = performance.now() - tabAt < 200; });
  document.addEventListener('pointerdown', (e) => { if (isBid(e)) bidSelected = false; }, true);
  document.addEventListener('input', (e) => { if (isBid(e)) bidSelected = false; });
}

function runKey(c: Command) {
  const click = (el: Element | null | undefined) => { if (el instanceof HTMLElement && !('disabled' in el && el.disabled)) el.click(); };
  const box = document.getElementById('bid');
  const bid = box instanceof HTMLInputElement ? box : null;
  switch (c.cmd) {
    case 'curtain-go': return click(document.getElementById('curtainGo'));
    case 'curtain-cancel': return click(document.getElementById('curtainCancel'));
    case 'rps': return click($app.querySelector(`.dock [data-rps="${c.arg}"]`));
    case 'reveal': return click($app.querySelectorAll('.fan.pick [data-reveal]')[c.arg]);
    case 'bid-submit': return click(document.getElementById('bidBtn'));
    // focus first: setting the value afterwards leaves the caret at its end
    case 'bid-type': if (bid) {
      bid.focus();
      const v = c.append && !bidSelected ? String(Number(bid.value + c.arg)) : c.arg; // Number: no leading 0
      setBidDraft(v); bid.value = v; touchBid(); bidSelected = false;
    } return;
    case 'bid-step': if (bid) { bid.focus(); stepBid(c.arg); bidSelected = false; } return;
    case 'bid-focus': if (bid) { bid.focus(); bid.select(); touchBid(); bidSelected = true; } return;
    case 'blur': { const a = document.activeElement; if (a instanceof HTMLElement || a instanceof SVGElement) a.blur(); return; }
    case 'close': return closeLayer(c.arg);
    case 'watch-pause': return click(document.getElementById('watchPause'));
    case 'sound': return click(document.getElementById('soundBtn'));
    case 'flip': return click(document.querySelector('#flipHand, #handUp'));
    case 'toggle':
      if (c.arg === 'drawer') return click(document.getElementById('openDrawer'));
      return setKeys(!keysShown());
    default: // 'swallow': a key the bid box would wrongly accept
  }
}

// Every key press goes through keys.ts; in the replay, the arrows step through it.
export function listenToKeys() {
  trackBidSelection();
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    // a held Enter must not press a move it lands on (a gem to reveal, a throw)
    if (e.repeat && e.key === 'Enter' && e.target instanceof Element && e.target.closest('[data-reveal], [data-rps]')) { e.preventDefault(); return; }
    const c = Keys.resolve({ key: e.key, code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, repeat: e.repeat }, keyContext());
    if (!c) return;
    e.preventDefault();
    runKey(c);
  });

  // Replay: arrow keys step through the rounds, Home / End jump to the ends.
  document.addEventListener('keydown', (e) => {
    if (!replayOpen() || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable]')) return;
    if (document.getElementById('rulesModal') || document.getElementById('keysModal')) return;
    const n = reviewCache.rev ? reviewCache.rev.rounds.length : 0;
    if (e.key === 'ArrowLeft') stepReplay(-1);
    else if (e.key === 'ArrowRight') stepReplay(1);
    else if (e.key === 'Home') setFrame(0);
    else if (e.key === 'End') setFrame(n);
    else return;
    e.preventDefault();
  });
}
