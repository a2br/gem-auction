// Finding elements, and two small behaviours shared by many controls.

import { announce } from './announce.ts';

/** The element with this id, which must exist and be a `type`. */
export function byId<T extends HTMLElement>(id: string, type: abstract new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof type)) throw new Error(`#${id}: no such element`);
  return e;
}
export const $ = (id: string) => byId(id, HTMLElement);
/** The elements matching a selector that are a `type`. */
export const all = <T extends Element>(selector: string, type: abstract new () => T, root: ParentNode = document) =>
  [...root.querySelectorAll(selector)].filter((e): e is T => e instanceof type);
export const $$ = (selector: string) => all(selector, HTMLElement);

export const $app = $('app');
/**
 * Where the table and the replay are laid out for a phone: a phone, or one
 * held sideways (short and wide). The same query as style.css's block that
 * starts "The table on phones".
 */
export const PHONE_LAYOUT = '(max-width: 720px), (max-height: 500px) and (min-aspect-ratio: 3/2) and (max-width: 1000px)';
export const $roomInfo = $('roomInfo');
// The screen on show (the home page, a setup, a lobby, a table, the replay).
// Each is drawn in place of the last, so a new one would open as far down as
// the last was scrolled: on a phone, where you scroll down to a Start button,
// a game opened halfway down the table. A different screen starts at the top;
// the same one (a table redrawn on every move) stays where it is.
let shownScreen = '';
export function enterScreen(name: string) {
  if (name === shownScreen) return;
  shownScreen = name;
  window.scrollTo(0, 0);
}
// confirm() is unavailable in some frames: ask for a second click instead.
export function confirmClick(btn: HTMLElement, fn: () => void, label = 'Click again to confirm') {
  if (btn.dataset.armed) return fn();
  const old = btn.innerHTML;
  const name = btn.getAttribute('aria-label'); // a name of its own would hide the new words
  btn.dataset.armed = '1';
  btn.textContent = label;
  if (name !== null) btn.setAttribute('aria-label', label);
  announce(label);
  setTimeout(() => {
    if (!btn.isConnected) return;
    delete btn.dataset.armed;
    btn.innerHTML = old;
    if (name !== null) btn.setAttribute('aria-label', name);
  }, 3000);
}

// A link the page follows itself, unless it is opened elsewhere (a modifier key, or not the main button).
export const sameTabClick = (fn: () => void) => (e: MouseEvent) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  fn();
};
/** Whether an element takes typing (a text box, a select, an editable element). */
export const isField = (a: Element) => (a instanceof HTMLElement && a.isContentEditable) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName);
