// Cards lean toward the mouse, as if pressed where it points.
//
// On the table (and the replay) every card does, slightly: the offer, the
// auction card, the decks, missions, collections, hands, the value board's
// gems. Only a lean, a few degrees, no lift and no light: it says nothing
// about clicking. The cards you click to reveal a gem, and your face-down
// hand (a button), keep their own hover instead.
// A card you can pick on a setup screen ([data-tilt]: a value chart) leans
// further and catches the light (style.css, "tilt").
//
// The lean eases toward where the pointer is, frame by frame, and back to
// rest when it leaves. It is the rotate property, so it adds to a card's own
// transform (a fanned hand, a lifted gem), with perspective from its parent
// while it leans. Only with a mouse, and not with reduced motion. The screen
// is redrawn on every update: retilt() gives the card now under the pointer
// the lean the old one had, so it doesn't snap flat.

const MOUSE = '(hover: hover) and (pointer: fine)';
const STILL = '(prefers-reduced-motion: reduce)';
/** Cards on the table: a deck and a gem chip (its tile and count) lean as one. */
const TABLE_CARD = ':is(.table, .replay) :is(.deck, .gchip, .pcard:not(.pickable):not(.slot-empty):not(.deck .pcard):not(.gchip .pcard):not(button .pcard))';

interface Lean { x: number; y: number; tx: number; ty: number; most: number; parent: HTMLElement | null }
const leaning = new Map<HTMLElement, Lean>();
let card: HTMLElement | null = null; // the card under the pointer
let at: { x: number; y: number } | null = null; // where the pointer last was
let frame = 0;

const able = () => matchMedia(MOUSE).matches && !matchMedia(STILL).matches;
const clamp = (v: number) => Math.max(-1, Math.min(1, v));

function cardAt(target: EventTarget | null) {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>('[data-tilt]') ?? target.closest<HTMLElement>(TABLE_CARD);
  return el && !el.matches(':disabled') ? el : null;
}

// Where the pointer is on the card, from -1 to 1 each way, from its centre on
// screen and its size before it leans (so the lean doesn't feed on itself).
function aim(el: HTMLElement, l: Lean) {
  if (!at || el !== card) { l.tx = l.ty = 0; return; }
  const r = el.getBoundingClientRect();
  const w = el.offsetWidth || r.width, h = el.offsetHeight || r.height;
  if (!w || !h) return;
  l.tx = clamp(((at.x - (r.left + r.width / 2)) / w) * 2);
  l.ty = clamp(((at.y - (r.top + r.height / 2)) / h) * 2);
}

function draw(el: HTMLElement, l: Lean) {
  const angle = Math.min(1, Math.hypot(l.x, l.y)) * l.most;
  // about the axis across the pointer's direction: the side it points at goes down
  el.style.rotate = `${(-l.y).toFixed(3)} ${l.x.toFixed(3)} 0 ${angle.toFixed(2)}deg`;
  el.style.setProperty('--gx', `${((l.x + 1) * 50).toFixed(1)}%`);
  el.style.setProperty('--gy', `${((l.y + 1) * 50).toFixed(1)}%`);
}
function rest(el: HTMLElement, l: Lean) {
  el.style.rotate = '';
  el.classList.remove('tilting');
  leaning.delete(el);
  // the parent's perspective goes once none of its cards lean
  const p = l.parent;
  if (p && ![...leaning.values()].some((o) => o.parent === p)) p.style.perspective = '';
}

function step() {
  frame = 0;
  for (const [el, l] of leaning) {
    if (!el.isConnected) { rest(el, l); continue; }
    aim(el, l);
    l.x += (l.tx - l.x) * 0.22;
    l.y += (l.ty - l.y) * 0.22;
    if (el !== card && Math.abs(l.x) < 0.01 && Math.abs(l.y) < 0.01) { rest(el, l); continue; }
    draw(el, l);
  }
  if (leaning.size) frame = requestAnimationFrame(step);
}
const run = () => { if (!frame) frame = requestAnimationFrame(step); };

// The card under the pointer now (from x, y if it is new: a redrawn one keeps the old lean).
function point(el: HTMLElement | null, from?: Lean) {
  if (card && card !== el) card.classList.remove('tilting');
  card = el && able() ? el : null;
  if (!card) { run(); return; }
  let l = leaning.get(card);
  if (!l) {
    const w = card.offsetWidth;
    const strong = card.hasAttribute('data-tilt');
    // a card leans a few degrees; one you can pick further (a wide one less, so its edges don't swing far)
    const most = strong ? Math.max(5, Math.min(14, 1200 / w)) : Math.max(2, Math.min(5, 500 / w));
    const parent = card.parentElement;
    if (parent && !parent.style.perspective) parent.style.perspective = '800px';
    l = { x: from ? from.x : 0, y: from ? from.y : 0, tx: 0, ty: 0, most, parent };
    leaning.set(card, l);
    if (from) { aim(card, l); draw(card, l); } // at once: a redrawn card doesn't start flat
  }
  card.classList.add('tilting');
  run();
}

export function listenToTilt() {
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    at = { x: e.clientX, y: e.clientY };
    const el = cardAt(e.target);
    if (el !== card) point(el);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { at = null; point(null); });
}

/** After a redraw: the card now under the pointer leans as the one it replaces did. */
export function retilt() {
  if (!at) return;
  const was = card;
  const old = was && !was.isConnected ? leaning.get(was) : undefined; // drawn anew: the new one takes over
  const el = cardAt(document.elementFromPoint(at.x, at.y));
  card = null;
  point(el, old);
}
