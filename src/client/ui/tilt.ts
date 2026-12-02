// Cards you can click ([data-tilt]: a gem to reveal, your face-down hand, a
// value chart to pick) lean toward the mouse, as if pressed where it points,
// and catch the light there (style.css, "tilt"). Only with a mouse, and not
// with reduced motion. The screen is redrawn on every update, so the card
// under the pointer is then a new element: retilt() leans it at once.

const MOUSE = '(hover: hover) and (pointer: fine)';
const STILL = '(prefers-reduced-motion: reduce)';
let card: HTMLElement | null = null; // the card leaning now
let at: { x: number; y: number } | null = null; // where the pointer last was

const able = () => matchMedia(MOUSE).matches && !matchMedia(STILL).matches;

function lean(el: HTMLElement, x: number, y: number) {
  // its centre on screen, and its size before it leans or lifts (so the lean doesn't feed on itself)
  const r = el.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!w || !h) return;
  const dx = Math.max(-1, Math.min(1, ((x - (r.left + r.width / 2)) / w) * 2));
  const dy = Math.max(-1, Math.min(1, ((y - (r.top + r.height / 2)) / h) * 2));
  // a card leans up to 14°; a wider one (your hand) less, so its edges don't swing far
  const most = Math.max(5, Math.min(14, 1200 / w));
  const angle = Math.min(1, Math.hypot(dx, dy)) * most;
  // about the axis across the pointer's direction: the side it points at goes down
  el.style.rotate = `${(-dy).toFixed(3)} ${dx.toFixed(3)} 0 ${angle.toFixed(2)}deg`;
  el.style.setProperty('--gx', `${((dx + 1) * 50).toFixed(1)}%`);
  el.style.setProperty('--gy', `${((dy + 1) * 50).toFixed(1)}%`);
  el.classList.add('tilting');
}
function rest(el: HTMLElement) {
  el.style.rotate = '';
  el.classList.remove('tilting');
}
function follow(target: EventTarget | null) {
  if (!at) return;
  const el = target instanceof Element ? target.closest<HTMLElement>('[data-tilt]') : null;
  const on = el && able() && !el.matches(':disabled, .sent *') ? el : null;
  if (card && card !== on) rest(card);
  card = on;
  if (on) lean(on, at.x, at.y);
}

export function listenToTilt() {
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    at = { x: e.clientX, y: e.clientY };
    follow(e.target);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { at = null; if (card) rest(card); card = null; });
}

/** After a redraw: the card now under the pointer leans as the old one did. */
export function retilt() {
  if (!at) return;
  card = null;
  follow(document.elementFromPoint(at.x, at.y));
}
