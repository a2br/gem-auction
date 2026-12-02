// Moving between two drawings of the end of the game (the scoreboard and the
// replay, or two rounds of the replay) with the browser's view transitions:
// a piece given the same name before and after glides from where it was to
// where it is now, and the rest cross-fades. Names are only given for the
// transition (naming() is called on the old screen, then on the new one) and
// taken off when it ends. Follows the animation speed: none when it is off,
// or where the browser has no view transitions. Timing and the moves of
// pieces that only come or go: style.css, "replay transitions".

import { speedFactor } from '../../pacing.ts';

const MARK = 'data-vtn';
let running: ViewTransition | null = null;

/** A name a view transition accepts (an identifier) for a key such as "cg:p1:blue". */
export const vtName = (k: string) => `vt-${k.replace(/[^A-Za-z0-9_-]/g, (c) => `_${c.charCodeAt(0).toString(16)}`)}`;

/** Names an element for the transition; a name is one element's only, so one that had it gives it up. */
export function nameEl(el: Element | null | undefined, name: string) {
  if (!(el instanceof HTMLElement)) return;
  const had = document.querySelector(`[${MARK}="${name}"]`);
  if (had instanceof HTMLElement && had !== el) unname(had);
  el.style.viewTransitionName = name;
  el.setAttribute(MARK, name);
}
function unname(el: HTMLElement) {
  el.style.viewTransitionName = '';
  el.removeAttribute(MARK);
}
const unnameAll = () => document.querySelectorAll<HTMLElement>(`[${MARK}]`).forEach(unname);

export type Role = 'old' | 'new';
/**
 * Redraws with update(), as a transition of this kind (html[data-vt], for the
 * stylesheet); naming(role) names the pieces on the screen before and after.
 */
export function morph(kind: string, update: () => void, naming: (role: Role) => void) {
  const k = speedFactor();
  if (!k || typeof document.startViewTransition !== 'function' || document.hidden) {
    update();
    return;
  }
  const root = document.documentElement;
  unnameAll();
  naming('old');
  root.dataset.vt = kind;
  root.style.setProperty('--vt-k', String(k));
  const t = document.startViewTransition(() => {
    unnameAll();
    update();
    naming('new');
  });
  running = t;
  t.ready.catch(() => {}); // skipped by the next one: that is fine
  t.finished.finally(() => {
    if (running !== t) return;
    running = null;
    unnameAll();
    delete root.dataset.vt;
  });
}
