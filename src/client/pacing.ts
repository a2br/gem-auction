// Pacing: updates are shown one at a time, each after the table has finished
// animating the previous one, so a quick run of bot moves plays out in order.
// What drawing a view means is the page's (page.drawGame, page.drawRoom).

import { hasGame, page, store } from './state.ts';
import { create as createAnim } from './ui/anim.ts';
import { lotCard } from './ui/cards.ts';
import { $app, PHONE_LAYOUT } from './ui/dom.ts';
import { cap, esc } from './ui/html.ts';
import type { View } from '../game/types.ts';
import type { AnyView } from './state.ts';

const fx = createAnim({ esc, lotCard });
const SPEEDS = { normal: 1, slow: 1.6, fast: 0.5, off: 0 };
type Speed = keyof typeof SPEEDS;
const isSpeed = (s: unknown): s is Speed => typeof s === 'string' && Object.hasOwn(SPEEDS, s);
const savedSpeed = store.getItem('gemauction.speed')
  || (typeof window.matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'normal');
let speedName: Speed = isSpeed(savedSpeed) ? savedSpeed : 'normal';
fx.setSpeed(SPEEDS[speedName]);
export const speedLabel = () => cap(speedName);
/** The animation speed's name ('off': none). */
export const speed = () => speedName;
/** How long animations take, as a factor (0: animations off). */
export const speedFactor = () => SPEEDS[speedName];
export function cycleSpeed(btn: HTMLElement | null) {
  const names = Object.keys(SPEEDS).filter(isSpeed);
  speedName = names[(names.indexOf(speedName) + 1) % names.length];
  store.setItem('gemauction.speed', speedName);
  fx.setSpeed(SPEEDS[speedName]);
  if (btn) {
    const l = btn.querySelector('.lbl');
    (l || btn).textContent = speedLabel();
    btn.setAttribute('aria-label', `Animation speed: ${speedName}`);
  }
  if (!SPEEDS[speedName]) { busyUntil = 0; pump(); }
}

let shown: (AnyView & { game: View }) | null = null; // the view on screen (a snapshot)
const queue: AnyView[] = [];
let busyUntil = 0;
let pumpTimer: number | undefined;
export const snap = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// How long until the table catches up with the latest update.
export const lag = () => Math.max(0, busyUntil - performance.now()) + queue.length * 800;

// Draws a game view; with `animate`, replays what changed since the last one.
export function draw(v: AnyView & { game: View }, animate: boolean) {
  const prev = shown && shown.game;
  const rects = fx.capture();
  fx.finish();
  const spot = page.drawGame(v);
  shown = snap(v);
  let d = 0;
  if (animate && !document.hidden) {
    try { d = fx.play(prev, shown.game, rects); } catch (e) { console.error('animation failed', e); fx.finish(); d = 0; }
  }
  busyUntil = performance.now() + d;
  // "your move" spotlight: dim the rest of the table once it has finished moving
  clearTimeout(spotTimer);
  const table = $app.querySelector('.table');
  if (table && spot) spotTimer = setTimeout(() => {
    table.classList.add('spot-on');
    // phones: bring the value board (where the gem lands) into view, above
    // the dock, or beside it on a phone held sideways (style.css, "phones held
    // sideways"); too tall for the room left, its top (the tracks) stays in view
    const vb = table.querySelector('.values');
    const dk = table.querySelector('.dock');
    if (spot === 'reveal' && vb && dk && window.matchMedia(PHONE_LAYOUT).matches) {
      const b = vb.getBoundingClientRect(), k = dk.getBoundingClientRect();
      const floor = k.left >= b.right - 1 ? window.innerHeight : k.top;
      const bar = document.querySelector('.topbar');
      const ceiling = bar ? bar.getBoundingClientRect().bottom : 0;
      const gap = Math.min(b.bottom - floor + 8, b.top - ceiling - 8);
      if (gap > 0) window.scrollBy({ top: gap, behavior: speedName === 'off' ? 'auto' : 'smooth' });
    }
  }, d ? d + 150 : 30);
  return d;
}
let spotTimer: number | undefined;
export function enqueue(v: AnyView) { queue.push(snap(v)); pump(); }
export function pump() {
  clearTimeout(pumpTimer);
  pumpTimer = undefined;
  if (!queue.length) return;
  const wait = busyUntil - performance.now();
  if (wait > 0 && !document.hidden) { pumpTimer = setTimeout(pump, wait); return; }
  // far behind, or the tab is hidden: skip to the latest
  const v = document.hidden || queue.length > 8 ? queue.splice(0).pop() : queue.shift();
  if (!v) return;
  if (hasGame(v)) {
    if (draw(v, true)) busyUntil += 250;
  } else {
    fx.finish();
    shown = null;
    busyUntil = 0;
    page.drawRoom();
  }
  if (queue.length) pump();
}
// What else a reset forgets, registered by main.ts (the replay, a pending
// pass-the-device screen).
const resetters: (() => void)[] = [];
export function onReset(fn: () => void) { resetters.push(fn); }
export function resetPacing() {
  for (const fn of resetters) fn();
  queue.length = 0;
  clearTimeout(pumpTimer);
  pumpTimer = undefined;
  fx.finish();
  shown = null;
  busyUntil = 0;
}
/** Whether a game view is on screen (drawn by draw()). */
export const showingGame = () => !!(shown && shown.game);
/** Draws the game view on screen again, without animating, then carries on with the queue. */
export function redrawShown() {
  if (shown && shown.game) { draw(shown, false); pump(); }
}
