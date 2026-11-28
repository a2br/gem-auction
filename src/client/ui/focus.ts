// Keyboard focus across redraws, and inside dialogs.

// The table is redrawn on every update, replacing the focused control with a
// copy: these attributes find the copy (the first one the control has).
const KEYS = ['id', 'data-k', 'data-rps', 'data-reveal', 'data-step', 'data-replay', 'data-frame', 'data-follow', 'data-peek', 'data-zone-tip'];

/** Where focus is, as a selector that finds the same control after a redraw (null: nowhere to keep). */
export function focusSpot(): string | null {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || a === document.body) return null;
  for (const k of KEYS) {
    const v = a.getAttribute(k);
    if (v) return k === 'id' ? `#${CSS.escape(v)}` : `[${k}="${CSS.escape(v)}"]`;
  }
  // a "?" of a zone heading: its zone has the key
  const zone = a.closest('[data-zone-tip]');
  if (zone instanceof HTMLElement) return `[data-zone-tip="${CSS.escape(zone.dataset.zoneTip || '')}"] button`;
  return null;
}
/** Focuses what focusSpot() found, if it is still there and can take focus; returns it. */
export function restoreFocus(spot: string | null) {
  const el = spot ? document.querySelector(spot) : null;
  if (!(el instanceof HTMLElement) || ('disabled' in el && el.disabled)) return null;
  el.focus({ preventScroll: true });
  return document.activeElement === el ? el : null;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** The dialog on top, if any: the pass-the-device screen, else the last modal. */
export function topDialog(): HTMLElement | null {
  const curtain = document.querySelector('.curtain');
  if (curtain instanceof HTMLElement) return curtain;
  const modals = [...document.querySelectorAll('[aria-modal="true"]')].filter((e): e is HTMLElement => e instanceof HTMLElement);
  return modals.pop() || null;
}
const focusables = (root: HTMLElement) => [...root.querySelectorAll(FOCUSABLE)].filter((e): e is HTMLElement => e instanceof HTMLElement && e.getClientRects().length > 0);

/** Tab and Shift+Tab stay inside the dialog on top. */
export function keepFocusInDialogs() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.defaultPrevented) return;
    const d = topDialog();
    if (!d) return;
    const els = focusables(d);
    if (!els.length) { e.preventDefault(); return; }
    const first = els[0], last = els[els.length - 1];
    const a = document.activeElement;
    const inside = a instanceof Node && d.contains(a);
    if (!inside || (e.shiftKey && a === first) || (!e.shiftKey && a === last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  });
}
