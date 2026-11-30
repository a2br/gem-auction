// The keyboard shortcuts sheet (?): the keys that work where it is opened.

import * as Keys from '../keys.ts';
import { $, $app } from '../ui/dom.ts';
import { esc } from '../ui/html.ts';
import { ICON } from '../ui/icons.ts';
import { takeBidFocus } from './table/dock.ts';

let keysOpen = false;
export const keysShown = () => keysOpen;
let keysReturn: string | null = null; // id of what had focus before the shortcuts opened
// Where the sheet opens: each drawing of the table or the replay says (setSheet).
let sheetAt: Keys.SheetContext = { on: 'table' };
export function setSheet(at: Keys.SheetContext) { sheetAt = at; }
export function keysModal() {
  const groups = Keys.sheet(sheetAt).map(([title, rows]) => `<section class="keys-group"><h3>${esc(title)}</h3>
    <dl class="keys-list">${rows.map(([ks, what]) => `<dt>${ks.map((k) => `<kbd class="keycap">${esc(k)}</kbd>`).join('')}</dt><dd>${esc(what)}</dd>`).join('')}</dl></section>`).join('');
  return `<div class="modal" id="keysModal" role="dialog" aria-modal="true" aria-labelledby="keysTitle"><div class="modal-card keys-card">
    <div class="modal-head"><h2 id="keysTitle">Keyboard shortcuts</h2><button class="icon ghost" id="closeKeys" aria-label="Close">${ICON.close}</button></div>
    ${groups}</div></div>`;
}
export function wireKeys() {
  const m = document.getElementById('keysModal');
  if (!m) return;
  m.onclick = (e) => { if (e.target === m) setKeys(false); };
  $('closeKeys').onclick = () => setKeys(false);
}
export function setKeys(open: boolean) {
  keysOpen = open;
  const m = document.getElementById('keysModal');
  if (open && !m) {
    keysReturn = document.activeElement && document.activeElement.id;
    $app.insertAdjacentHTML('beforeend', keysModal());
    wireKeys();
    $('closeKeys').focus();
  } else if (!open && m) {
    m.remove();
    const back = keysReturn && document.getElementById(keysReturn);
    if (back) back.focus();
    keysReturn = null;
    takeBidFocus();
  }
}
