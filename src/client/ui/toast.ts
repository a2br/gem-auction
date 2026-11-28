// Short messages at the bottom of the page (errors, "Copied").

import { announce } from './announce.ts';
import { $ } from './dom.ts';

const $toast = $('toast');
// What an error message also undoes, set by main.ts: a move the table shows
// as sent goes back (every refused move shows an error).
let onError = () => {};
export function whenToastError(fn: () => void) { onError = fn; }

let toastTimer: number | undefined;
export function toast(msg: string, kind = 'err') {
  $toast.textContent = msg;
  $toast.className = `toast ${kind}`;
  // read out too: an error interrupts, anything else waits its turn
  announce(msg, kind === 'err' ? 'assertive' : 'polite');
  if (kind === 'err') {
    document.querySelectorAll('#app .sent').forEach((e) => e.classList.remove('sent'));
    onError();
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.add('hidden'), 3500);
}
