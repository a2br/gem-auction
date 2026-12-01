// Table animations. The page redraws the whole table on every update, so this
// compares the previous and the next game view and replays what happened in
// between over the new table: bids flip face up, gems and cards fly to where
// they now are, coins are counted, and a short caption says what is going on.
//
// Elements are found by their data-k keys (set by the table views). Before a redraw the
// caller captures where every key was (and how each card looked); a card that
// moves is drawn by temporary copies flying from its old place, while the real
// card in the new table stays hidden until they land. Every effect ends on
// exactly what the table shows, so nothing snaps when it finishes.
//
// Sounds are cued on the same timeline (T.sound, set by the page), so they
// keep pace with the speed setting and stop with the animations.

import type { Gem, LastAuction, Lot, PlayerView, Rps, RpsThrow, View } from '../../game/types.ts';
import type { Sfx, SfxOptions } from './sound.ts';

const EMOJI: Record<Rps, string> = { rock: '✊', paper: '✋', scissors: '✌️' };

/** A rectangle in window coordinates. */
interface Box { left: number; top: number; width: number; height: number }

/** How a card looks where it is: enough to draw it again on the effects layer. */
interface Shot {
  node: HTMLElement;
  /** Its untransformed box. */
  box: Box;
  transform: string;
  origin: string;
  radius: string;
  /** Its ancestors, outermost first, as stand-ins (see faceOf). */
  chain: { tag: string; cls: string; style: string }[];
  /** What its ancestors do to it that the stand-ins cannot. */
  opacity: number;
  filter: string;
  /** Custom properties to set on the copy. */
  vars?: Record<string, string>;
}

/** Where a keyed element was and, for a card or a deck (its top card), how it looked. */
interface Entry extends Box { face?: Shot | null }

/** Where every data-k element was on the table, by key. */
export type Rects = Map<string, Entry>;
/** A place on the table: an entry captured before the redraw, or an element of the new table. */
type Place = Box | Entry | HTMLElement | null;

interface FlyOptions {
  /** Called when the card lands. */
  land?: () => void;
  /** Hide the target until the card lands (default true). */
  hideTarget?: boolean;
  dur?: number;
  /** The card already sits at its starting place until it leaves. */
  hold?: boolean;
  /** The card's face when there is no old one to copy. */
  html?: string;
  /** Turn the card over on the way; the class of its back if there is no old face. */
  back?: string | null;
  /** Shrink and fade out on arrival. */
  vanish?: boolean;
}

/** A stack receiving cards one by one. */
interface Stack { next: () => HTMLElement | null; land: () => void }

interface Ctx {
  P: View | null;
  N: View;
  old: (k: string) => Entry | null;
  cur: (k: string) => DOMRect | null;
  live: (k: string) => Entry | null;
  name: (id: string) => string;
}
/** Between two views of the same game. */
interface Step extends Ctx { P: View }

export function create(T: { esc: (s: unknown) => string; lotCard: (lot: Lot) => string; sound: (name: Sfx, o?: SfxOptions) => void }) {
  let speed = 1;
  let layer: HTMLElement | null = null;
  let gen = 0;
  let timers: number[] = [];
  let anims: Animation[] = [];
  let cleanups: (() => void)[] = [];
  let stacks = new Map<string, Stack>();
  let endAt = 0;
  let curBanner: HTMLElement | null = null;

  const ms = (s: number) => s * 1000 * speed;
  const $ = (k: string) => { const e = document.querySelector(`#app [data-k="${k}"]`); return e instanceof HTMLElement ? e : null; };
  const div = (cls: string) => { const d = document.createElement('div'); d.className = cls; return d; };
  const element = (n: Node | null) => { if (n instanceof HTMLElement) return n; throw new Error('anim: expected an HTML element'); };
  const fromHtml = (h: string) => { const d = document.createElement('div'); d.innerHTML = h.trim(); return element(d.firstElementChild); };
  const track = (a: Animation) => { anims.push(a); return a; };
  const at = (t: number, fn: () => void) => { const g = gen; timers.push(setTimeout(() => g === gen && fn(), ms(t))); };
  const rectOf = (x: Place): Box | null => (!x ? null : x instanceof Element ? x.getBoundingClientRect() : x);
  /** A sound at time t. */
  const cue = (t: number, name: Sfx, o?: SfxOptions) => at(t, () => T.sound(name, o));

  function hide(el: HTMLElement | null | undefined) {
    if (!el) return;
    el.style.visibility = 'hidden';
    cleanups.push(() => { el.style.visibility = ''; });
  }
  const show = (el: HTMLElement | null | undefined) => { if (el) el.style.visibility = ''; };

  // Transforms here are added onto the element's own (composite: 'add'), so
  // a turned or shifted element ends where its stylesheet puts it, and two
  // pulses in a row never leave it scaled.
  function pulse(el: Element | null, k = 1.3) {
    if (!el || !speed) return;
    track(el.animate([{ transform: 'none' }, { transform: `scale(${k})` }, { transform: 'none' }], { duration: ms(0.32), composite: 'add' }));
  }

  // Fades/scales an element in at time t (invisible until then), ending on
  // its own opacity.
  function enter(t: number, el: Element | null, dur = 0.35, from = 'scale(.6)') {
    if (!el) return;
    const timing: KeyframeAnimationOptions = { duration: ms(dur), delay: ms(t), fill: 'backwards' };
    track(el.animate([{ transform: from }, { transform: 'none' }], { ...timing, easing: 'cubic-bezier(.3,1.3,.5,1)', composite: 'add' }));
    track(el.animate([{ opacity: 0 }, { opacity: getComputedStyle(el).opacity }], { ...timing, easing: 'ease-out' }));
  }

  // Your prompt comes in once the table has shown what led to it. Until then
  // the dock says the table is moving (.dock.prompt-due, style.css) instead
  // of standing empty in its "your move" frame.
  function promptAfter(t: number) {
    const prompt = $('prompt');
    enter(t, prompt, 0.4, 'translateY(8px)');
    const dock = prompt && prompt.closest('.dock');
    if (!dock) return;
    dock.classList.add('prompt-due');
    const done = () => dock.classList.remove('prompt-due');
    cleanups.push(done);
    at(t, done);
  }

  // Number in `el` counts from `from` to `to` starting at time t. It keeps
  // the width of its final text meanwhile: "0" growing into "20" would
  // otherwise widen its column and shift cards that are flying to their
  // place beside it.
  function count(t: number, el: HTMLElement | null, from: number, to: number, dur = 0.6) {
    if (!el || from === to) return;
    const final = el.textContent;
    const { width, whiteSpace } = el.style;
    el.style.width = `${el.getBoundingClientRect().width}px`;
    el.style.whiteSpace = 'nowrap';
    const done = () => { el.textContent = final; el.style.width = width; el.style.whiteSpace = whiteSpace; };
    el.textContent = String(from);
    cleanups.push(done);
    at(t, () => {
      const g = gen;
      const t0 = performance.now();
      const D = Math.max(1, ms(dur));
      const step = (now: number) => {
        if (g !== gen) return;
        const k = Math.min(1, (now - t0) / D);
        el.textContent = String(Math.round(from + (to - from) * k));
        if (k < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
      pulse(el.parentElement, 1.15);
    });
  }

  // ---------- copies of cards ----------
  // A copy on the effects layer must look exactly like the card, or it snaps
  // when it lands and the real card shows up. Many of a card's styles come
  // from where it sits (`.fan .pcard` is turned, `.stage .pcard.lg` is larger,
  // chips in `.seat-coll` are smaller on phones, the offer fades when idle),
  // so the copy is wrapped in stand-ins for its ancestors: same tags and
  // classes but `display: contents`, so their rules and inherited values still
  // reach it while they draw nothing. What the stand-ins cannot carry is
  // measured on the card where it is: its untransformed box, its transform,
  // and the opacity and filters of its ancestors.

  // What `el` passes on to its children: itself and its ancestors as
  // stand-ins, and their combined opacity and filters.
  function context(el: Element | null) {
    const chain: Shot['chain'] = [];
    let opacity = 1;
    const filters: string[] = [];
    for (let a = el; a && a.id !== 'app' && a !== document.body; a = a.parentElement) {
      chain.unshift({ tag: a.tagName, cls: a.getAttribute('class') || '', style: a.getAttribute('style') || '' });
      const cs = getComputedStyle(a);
      opacity *= Number(cs.opacity);
      if (cs.filter !== 'none') filters.push(cs.filter); // the inner one applies first
    }
    return { chain, opacity, filter: filters.join(' ') };
  }

  // How a card looks where it is now: enough to draw it again on the layer.
  function shot(el: HTMLElement | null): Shot | null {
    if (!el || !el.isConnected) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const cs = getComputedStyle(el);
    const tf = cs.transform;
    const turned = !!tf && tf !== 'none';
    // sizes are laid out in 1/64 px; the computed style rounds them, so a
    // turned card's (which the rect cannot give) is put back on that grid
    const lu = (v: number, exact: number) => (Number.isFinite(v) ? Math.round(v * 64) / 64 : exact);
    const w = turned ? lu(parseFloat(cs.width), r.width) : r.width;
    const h = turned ? lu(parseFloat(cs.height), r.height) : r.height;
    let { left, top } = r;
    if (turned) {
      // the rect is the turned card's outline: find the box it was turned from
      const m = new DOMMatrix(tf);
      const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
      let x0 = Infinity, y0 = Infinity;
      for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
        const p = m.transformPoint(new DOMPoint(x - ox, y - oy));
        x0 = Math.min(x0, p.x + ox);
        y0 = Math.min(y0, p.y + oy);
      }
      left -= x0;
      top -= y0;
    }
    return { node: el, box: { left, top, width: w, height: h }, transform: tf, origin: cs.transformOrigin, radius: cs.borderRadius, ...context(el.parentElement) };
  }

  // A card that is not on the table (no shot to copy), drawn at `box`.
  const loose = (html: string, box: Box): Shot => ({
    node: fromHtml(html), box, transform: 'none', origin: '50% 50%', radius: '', chain: [], opacity: 1, filter: '', vars: { '--w': `${box.width}px` },
  });

  // The copy itself: an element of the card's size whose top-left corner is
  // where the card's untransformed box starts.
  function faceOf(s: Shot) {
    const root = div('fx-face');
    const size = { width: `${s.box.width}px`, height: `${s.box.height}px` };
    Object.assign(root.style, size);
    if (s.opacity < 1) root.style.opacity = String(s.opacity);
    if (s.filter) root.style.filter = s.filter;
    let p: HTMLElement = root;
    for (const a of s.chain) {
      const w = document.createElement(a.tag);
      w.setAttribute('class', `${a.cls} fx-ctx`);
      w.setAttribute('style', `${a.style};display:contents`);
      p.appendChild(w);
      p = w;
    }
    const c = element(s.node.cloneNode(true));
    [c, ...c.querySelectorAll('[id],[data-k]')].forEach((x) => { x.removeAttribute('id'); x.removeAttribute('data-k'); });
    Object.assign(c.style, { ...size, position: 'absolute', left: '0', top: '0', margin: '0', transform: s.transform || 'none', transformOrigin: s.origin, visibility: 'visible' });
    for (const [k, v] of Object.entries(s.vars || {})) c.style.setProperty(k, v);
    p.appendChild(c);
    return root;
  }
  // The copied element inside what faceOf made (each stand-in holds one child).
  const copyIn = (face: HTMLElement) => {
    let x = face.firstElementChild;
    while (x && x.classList.contains('fx-ctx')) x = x.firstElementChild;
    return x;
  };

  // A layer for a copy at `box`. Browsers snap a still element's edges to
  // device pixels but draw a moving layer where it is, so a layer starting
  // between pixels ends a pixel off the real card. The layer starts on a
  // device pixel instead, with the copy inside it at the remainder (`inner`),
  // so it lands on exactly the pixels the card itself covers.
  function pinned(cls: string, box: Box) {
    const dpr = window.devicePixelRatio || 1;
    const x = Math.floor(box.left * dpr) / dpr, y = Math.floor(box.top * dpr) / dpr;
    const fx = box.left - x, fy = box.top - y;
    const el = div(cls);
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${fx + box.width}px`, height: `${fy + box.height}px`, transformOrigin: `${fx + box.width / 2}px ${fy + box.height / 2}px` });
    const inner = div('fx-in');
    Object.assign(inner.style, { left: `${fx}px`, top: `${fy}px`, width: `${box.width}px`, height: `${box.height}px` });
    el.appendChild(inner);
    return { el, inner };
  }

  // The layer is fixed to the window, while the table under it may move
  // mid-flight (a scroll on a phone, where the dock is sticky). Each flight
  // follows the element it is going to, so it lands where that is by then.
  let follows: { box: HTMLElement; el: HTMLElement; x: number; y: number; dx: number; dy: number }[] = [];
  let following = 0;
  function follow(box: HTMLElement, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    follows.push({ box, el, x: r.left, y: r.top, dx: 0, dy: 0 });
    if (!following) following = requestAnimationFrame(keepUp);
  }
  function keepUp() {
    follows = follows.filter((f) => f.box.isConnected);
    for (const f of follows) {
      const r = f.el.getBoundingClientRect();
      if (!r.width) continue;
      const dx = r.left - f.x, dy = r.top - f.y;
      if (dx === f.dx && dy === f.dy) continue;
      f.dx = dx; f.dy = dy;
      f.box.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
    }
    following = follows.length ? requestAnimationFrame(keepUp) : 0;
  }

  // The top of the room effects can use: the layer is under the sticky top bar.
  const ceiling = () => { const bar = document.querySelector('.topbar'); return bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0; };
  const center = (r: Box) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const around = (r: Box, width: number, height: number): Box => { const c = center(r); return { left: c.x - width / 2, top: c.y - height / 2, width, height }; };
  const fit = (outer: Box, r: Box) => { const k = Math.min(outer.width / r.width, outer.height / r.height); return around(outer, r.width * k, r.height * k); };

  /** A point on a flight's arc: centre, size and tilt. */
  interface ArcPoint { x: number; y: number; w: number; h: number; r: number }

  // A card travels from where it was to the element `to`, along a small arc.
  // `from` is an entry of capture() or live() (its `face`: how the card looked
  // there) or just a rect. Two copies travel together, sharing a centre and
  // each keeping its own shape: the card as it was, and `to` as it is now.
  // The first fades into the second on the way, or turns over into it with
  // o.back (the class of a back to show when there is no old face), so the
  // flight starts exactly as the card was and ends exactly as it is now.
  // With o.hold the card already sits at its starting place until it leaves,
  // so things still look where they were. With o.vanish it shrinks and fades
  // into `to` instead of landing (o.html: its face if there is no old one).
  function fly(t: number, from: Place, to: HTMLElement | null, o: FlyOptions = {}) {
    const was = (from && 'face' in from && from.face) || null;
    const A = was ? was.box : rectOf(from);
    if (!A || !A.width || !to || !layer) { if (o.land) at(t, o.land); return; }
    const fxLayer = layer;
    const hideTarget = o.hideTarget !== false;
    if (hideTarget) hide(to);
    const dur = o.dur || 0.7;
    const g = gen;
    const delay = o.hold ? ms(t) : 0;
    const start = () => {
      if (g !== gen) return;
      const now = o.vanish ? null : shot(to);
      const r = o.vanish ? rectOf(to) : now && now.box;
      if (!r || !r.width) { if (hideTarget) show(to); if (o.land) o.land(); return; }
      const B = o.vanish ? around(r, A.width * 0.35, A.height * 0.35) : r;
      let S = was;
      if (!S && (o.back || o.html)) S = loose(o.back ? `<div class="pcard back ${o.back}"></div>` : o.html || '', now ? fit(A, B) : A);
      const flip = !!(o.back && S && now);

      // the arc: centre, size and tilt at the start, the top and the end
      const a = center(A), b = center(B);
      const dx = b.x - a.x, dy = b.y - a.y;
      const lift = Math.min(70, 14 + Math.hypot(dx, dy) * 0.12);
      // a little larger at the top, but never past the larger of the two sizes
      const grow = (u: number, v: number) => Math.min(Math.max(u, (u + v) / 2) * 1.1, Math.max(u, v));
      const P0: ArcPoint = { x: a.x, y: a.y, w: A.width, h: A.height, r: 0 };
      const P1: ArcPoint = { x: a.x + dx / 2, y: a.y + dy / 2 - lift, w: grow(A.width, B.width), h: grow(A.height, B.height), r: dx >= 0 ? 7 : -7 };
      const P2: ArcPoint = { x: b.x, y: b.y, w: B.width, h: B.height, r: 0 };
      // each copy is scaled evenly to fit the arc's size, about its centre
      const scaleAt = (s: Shot, P: ArcPoint) => Math.min(P.w / s.box.width, P.h / s.box.height);
      const place = (s: Shot, P: ArcPoint, most = Infinity) => {
        const c = center(s.box);
        return `translate(${P.x - c.x}px, ${P.y - c.y}px) rotate(${P.r}deg) scale(${Math.min(most, scaleAt(s, P))})`;
      };
      // A copy shown larger than itself is drawn from a magnified raster, and
      // its last frame is that raster shrunk: edges a device pixel off the
      // card's own. When the card arrives shrinking (a deck card into a small
      // back, an offer card into a tile), a second copy that is never larger
      // than itself follows the same arc and takes over near the end, when
      // the two differ by a few percent at most.
      const settle = !!now && [P0, P1].some((P) => scaleAt(now, P) > 1.001);
      // The copy that shows at the end carries nothing but its movement by
      // then: a fade still in effect (even at full opacity) has it drawn
      // through a surface of its own, which rounds a fractional edge
      // differently from the card. So fades into view finish early and do
      // not hold their end value (fill: backwards; full opacity is the default).
      const fadeIn = (el: HTMLElement, from: number, until: number) => track(el.animate(
        [{ opacity: 0 }, { opacity: 0, offset: from / until }, { opacity: 1 }],
        { duration: ms(dur * until), delay, fill: 'backwards' }));

      const box = div('fx-fly');
      box.inert = true;
      const timing: KeyframeAnimationOptions = { duration: ms(dur), delay, fill: 'both' };
      // the turn takes the middle of the flight, and leaves no 3D transform
      // behind: the new face is up, the old one gone
      const turning: KeyframeAnimationOptions = { duration: ms(dur * 0.6), delay: delay + ms(dur * 0.2), easing: 'ease-in-out' };
      const parts: [role: 'from' | 'to' | 'land', s: Shot, turn: number[] | null][] = [];
      if (S) parts.push(['from', S, [0, -180]]);
      if (now) parts.push(['to', now, [180, 0]]);
      if (now && settle) parts.push(['land', now, null]);
      const moves = parts.map(([role, s, turn]) => {
        const { el: card, inner } = pinned(`fx-card fx-${role}`, s.box);
        const path = (most?: number) => [P0, P1, P2].map((P, i) => ({ transform: place(s, P, most), offset: i / 2 }));
        if (role === 'land') {
          inner.appendChild(faceOf(s));
          box.appendChild(card);
          fadeIn(card, 0.86, 0.93);
          return track(card.animate(path(1), { ...timing, easing: 'cubic-bezier(.5,0,.3,1)' }));
        }
        const shadow = div('fx-shadow');
        Object.assign(shadow.style, { width: `${s.box.width}px`, height: `${s.box.height}px`, borderRadius: s.radius, transform: s.transform || 'none', transformOrigin: s.origin });
        inner.append(shadow, faceOf(s));
        box.appendChild(card);
        // lifted off the table on the way, not before or after
        track(shadow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], timing));
        if (flip && turn) {
          inner.classList.add('fx-side');
          const a = track(inner.animate(turn.map((d) => ({ transform: `perspective(700px) rotateY(${d}deg)` })), { ...turning, fill: role === 'to' ? 'backwards' : 'both' }));
          // once turned away the old face goes, rather than linger in 3D next to the new one
          if (role === 'from') a.onfinish = () => { inner.style.display = 'none'; };
        }
        // the new face comes in over the old one, which goes once it is
        // covered; a magnified new face goes too, once the settling copy covers it
        const crossfade = !!S && !!now && !flip;
        let fade: Keyframe[] | null = null;
        if (o.vanish) fade = [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }];
        else if (role === 'from' && crossfade) fade = [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0, offset: 0.85 }, { opacity: 0 }];
        else if (role === 'to' && settle) {
          fade = [...(crossfade ? [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.7 }] : [{ opacity: 1 }]),
            { opacity: 1, offset: 0.93 }, { opacity: 0 }];
        } else if (role === 'to' && crossfade) fadeIn(card, 0.3, 0.7);
        if (fade) track(card.animate(fade, timing));
        return track(card.animate(path(), { ...timing, easing: 'cubic-bezier(.5,0,.3,1)' }));
      });
      if (!moves.length) { if (hideTarget) show(to); if (o.land) o.land(); return; }
      fxLayer.appendChild(box);
      follow(box, to);
      moves[moves.length - 1].onfinish = () => {
        box.remove();
        if (g !== gen) return;
        if (hideTarget) show(to);
        if (o.land) o.land();
      };
    };
    if (o.hold) start(); else at(t, start);
  }

  // A few coins hop from one place to another.
  function coinRain(t: number, from: Place, to: Place, n: number) {
    for (let i = 0; i < n; i++) at(t + i * 0.08, () => {
      const a = rectOf(from), b = rectOf(to);
      if (!a || !b || !layer) return;
      const c = div('fx-coin');
      const x0 = a.left + a.width / 2 - 8, y0 = a.top + a.height / 2 - 8;
      const dx = b.left + b.width / 2 - 8 - x0, dy = b.top + b.height / 2 - 8 - y0;
      Object.assign(c.style, { left: `${x0}px`, top: `${y0}px` });
      layer.appendChild(c);
      const lift = 30 + Math.random() * 25;
      track(c.animate([
        { transform: 'translate(0,0) scale(.6)', opacity: 0 },
        { transform: `translate(${dx / 2}px, ${dy / 2 - lift}px) scale(1.1)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy}px) scale(.9)`, opacity: 1, offset: 0.9 },
        { transform: `translate(${dx}px, ${dy}px) scale(.5)`, opacity: 0 },
      ], { duration: ms(0.65), easing: 'ease-in-out' })).onfinish = () => c.remove();
    });
  }

  // Caption along the bottom of the auction area, one at a time.
  function banner(t: number, html: string, dur = 1.8) {
    at(t, () => {
      const ref = $('market') || $('mid');
      if (!ref || !layer) return;
      if (curBanner) curBanner.remove();
      const r = ref.getBoundingClientRect();
      // It sits on the auction's bottom edge, over the last-round line: that
      // line steps aside while a caption is up, rather than show through it.
      const last = $('last');
      if (last) { last.style.visibility = 'hidden'; cleanups.push(() => { last.style.visibility = ''; }); }
      const b = div('fx-banner');
      b.innerHTML = html;
      layer.appendChild(b);
      const h = b.offsetHeight || 40;
      Object.assign(b.style, { left: `${r.left + r.width / 2}px`, top: `${Math.max(ceiling() + 8, Math.min(window.innerHeight - h - 12, r.bottom - h - 14))}px` });
      curBanner = b;
      const base = 'translate(-50%,0)';
      track(b.animate([
        { opacity: 0, transform: `${base} translateY(10px) scale(.95)` },
        { opacity: 1, transform: base, offset: 0.12 },
        { opacity: 1, transform: base, offset: 0.86 },
        { opacity: 0, transform: `${base} translateY(-6px)` },
      ], { duration: ms(dur), easing: 'ease-out', fill: 'both' })).onfinish = () => {
        b.remove();
        if (curBanner === b && last) last.style.visibility = '';
      };
    });
  }

  // Speech bubble pointing at an element (rock-paper-scissors throws). The
  // effects layer is under the sticky top bar, and the opponents' seats sit
  // right below it: a bubble goes above its element only if it clears the
  // bar, else below it (the tail flips to point up). It stays inside the
  // window sideways, the tail still on its element. An element scrolled out
  // of view (a phone scrolled down to the dock) gets its bubble at the edge
  // of the view, saying whose throw it is.
  function bubble(t: number, el: HTMLElement | null, text: string, who: string, dur = 1.6) {
    at(t, () => {
      if (!el || !layer) return;
      const r = el.getBoundingClientRect();
      const b = div('fx-bubble');
      b.textContent = text;
      const box = div('fx-fly');
      box.appendChild(b);
      layer.appendChild(box);
      const top0 = ceiling() + 6, bottom0 = window.innerHeight - 6;
      const away = r.bottom < top0 || r.top > bottom0;
      if (away) { const n = div('fx-who'); n.textContent = who; b.appendChild(n); }
      const w = b.offsetWidth, h = b.offsetHeight, gap = 10; // gap: room for the tail
      let y = r.top - gap - h, below = false;
      if (away) { below = r.bottom < top0; y = below ? top0 : bottom0 - h; }
      else if (y < top0) { below = true; y = Math.min(r.bottom + gap, bottom0 - h); }
      const vw = document.documentElement.clientWidth;
      const cx = r.left + r.width / 2;
      const x = Math.max(6, Math.min(vw - w - 6, cx - w / 2));
      const tail = Math.max(14, Math.min(w - 14, cx - x));
      if (below) b.classList.add('below');
      b.style.setProperty('--tail', `${tail}px`);
      Object.assign(b.style, { left: `${x}px`, top: `${y}px`, transformOrigin: `${tail}px ${below ? '0' : '100%'}` });
      if (!away) follow(box, el);
      track(b.animate([
        { opacity: 0, transform: 'scale(.3)' },
        { opacity: 1, transform: 'scale(1.1)', offset: 0.15 },
        { opacity: 1, transform: 'none', offset: 0.25 },
        { opacity: 1, transform: 'none', offset: 0.85 },
        { opacity: 0, transform: 'none' },
      ], { duration: ms(dur), fill: 'both' })).onfinish = () => box.remove();
    });
  }

  // A stack drawn with its final count, receiving cards one by one: the new
  // cards stay hidden and the badge shows the old count until each lands.
  function stack(key: string, oldN: number, cap: number, onCount?: (n: number, landed: boolean) => void) {
    const known = stacks.get(key);
    if (known) return known;
    const el = $(key);
    let s: Stack = { next: () => null, land: () => {} };
    if (el) {
      const cards = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('pcard') && !c.classList.contains('slot-empty'));
      const b = el.querySelector('.badge-n');
      const badge = b instanceof HTMLElement ? b : null;
      const hidden = cards.slice(Math.min(oldN, cap));
      hidden.forEach(hide);
      let n = oldN, i = 0, j = 0;
      const setBadge = () => { if (badge) { badge.textContent = String(n); badge.style.visibility = n > 1 ? '' : 'hidden'; } };
      if (badge) { const final = badge.textContent; cleanups.push(() => { badge.textContent = final; badge.style.visibility = ''; }); }
      setBadge();
      if (onCount) onCount(n, false);
      s = {
        next: () => hidden[i++] || cards[cards.length - 1] || el,
        land: () => { show(hidden[j++]); n++; setBadge(); pulse(badge); if (onCount) onCount(n, true); },
      };
    }
    stacks.set(key, s);
    return s;
  }

  // ---------- what happened between two views ----------

  function play(P: View | null, N: View | null, rects: Rects) {
    finish();
    const l = document.querySelector('#app .fx-layer');
    layer = l instanceof HTMLElement ? l : null;
    if (!speed || !layer || !N) return 0;
    gen++;
    stacks = new Map();
    const g = gen;
    const ctx = {
      N,
      old: (k: string) => rects.get(k) || null,
      cur: (k: string) => { const e = $(k); return e ? e.getBoundingClientRect() : null; },
      live: (k: string) => entry($(k)),
      // (bots are seated as "Ada (bot)"; the table shows the name alone)
      name: (id: string) => { const p = N.players.find((x) => x.id === id); return p ? `<b>${T.esc(p.name.replace(/ \(bot\)$/, ''))}</b>` : '?'; },
    };
    let t = 0;
    if (!P) t = N.version === 0 && N.round === 1 ? deal({ ...ctx, P: null }) : 0;
    else if (sameGame(P, N)) t = transition({ ...ctx, P });
    if (!t) return 0;
    endAt = performance.now() + ms(t);
    at(t, () => { if (g === gen) cleanups = []; });
    return ms(t);
  }

  const sameGame = (P: View, N: View) => P.players.length === N.players.length
    && P.players.every((p, i) => p.id === N.players[i].id)
    && N.version > P.version && N.round >= P.round;

  const lotName = (lot: Lot) => (lot.kind === 'treasure'
    ? `the treasure (${lot.effectiveGems ?? lot.gems} gem${(lot.effectiveGems ?? lot.gems) > 1 ? 's' : ''})`
    : lot.kind === 'loan' ? `the loan of ${lot.amount}` : `the investment (+${lot.amount})`);
  const lotTitle = (lot: Lot) => (lot.kind === 'treasure'
    ? `Treasure, ${lot.effectiveGems} gem${lot.effectiveGems > 1 ? 's' : ''}`
    : lot.kind === 'loan' ? `Loan of ${lot.amount}` : `Investment +${lot.amount}`);

  function transition(c: Step) {
    const { P, N } = c;
    let t = 0;
    const la = N.lastAuction;
    const fresh = !!la && (!P.lastAuction || P.lastAuction.round !== la.round);

    // Each bid placed climbs one step up the scale, the one that ends the
    // bidding too (often yours: bots are quick), so a round's bids are one run.
    if (P.phase === 'bidding' && (N.round === P.round || fresh)) {
      const before = P.players.filter((p) => p.hasBid).length;
      const placed = P.players.filter((q) => !q.hasBid && (N.round === P.round && N.phase === 'bidding'
        ? N.players.some((p) => p.id === q.id && p.hasBid)
        : true)).length;
      for (let k = 0; k < placed; k++) cue(k * 0.12, 'bid', { n: before + k + 1 });
    }

    // Someone placed a bid: a coin goes from their purse onto their bid spot.
    if (N.phase === 'bidding' && P.phase === 'bidding' && N.round === P.round) {
      for (const p of N.players) {
        const q = P.players.find((x) => x.id === p.id);
        if (!p.hasBid || !q || q.hasBid) continue;
        const slot = $(`bid:${p.id}`);
        coinRain(0, $(`coins:${p.id}`), slot, 1);
        enter(0.35, slot && slot.firstElementChild, 0.35, 'scale(.3) rotate(-30deg)');
        t = 0.8;
      }
    }

    // All bids in, and a tie in the first auction: rock-paper-scissors.
    if (N.phase === 'rps' && P.phase === 'bidding' && N.revealedBids && N.rps) {
      revealBids(0, N.revealedBids, null, N.rps.tied);
      const max = Math.max(...Object.values(N.revealedBids));
      banner(1.2, `Tie at <b>${max}</b>: rock, paper, scissors!`, 2.4);
      t = 3.2;
    }
    // A rock-paper-scissors throw that did not settle it.
    if (N.phase === 'rps' && P.phase === 'rps' && N.rps && P.rps && N.rps.history.length > P.rps.history.length) {
      throws(0, N.rps.history[N.rps.history.length - 1], N.players);
      const fewer = N.rps.tied.length < P.rps.tied.length;
      banner(0.9, fewer ? `${N.rps.tied.map(c.name).join(' and ')} play on` : 'Same again: play another round!', 1.8);
      t = 2.6;
    }

    if (la && fresh) {
      if (P.phase === 'bidding') {
        revealBids(t, la.bids, la.winner, null);
        const why = la.tieBreak === 'tie-clockwise' ? ' (tie, closest clockwise)' : '';
        banner(t + 1.3, `${c.name(la.winner)} wins ${lotName(la.lot)} for <b>${la.bid}</b>${why}`, 2.6);
        t += 2.3;
      } else if (P.phase === 'rps') {
        if (la.rpsHistory && la.rpsHistory.length) throws(t, la.rpsHistory[la.rpsHistory.length - 1], N.players);
        banner(t + 0.9, `${c.name(la.winner)} wins ${lotName(la.lot)} for <b>${la.bid}</b> at rock-paper-scissors`, 2.6);
        cue(t + 0.9, 'win', { n: Object.keys(la.bids).length });
        t += 2.0;
      }
      enter(t, $('last'), 0.4, 'translateY(6px)');
      enter(t, $(`crown:${la.winner}`), 0.4, 'scale(.2)');
      t = award(t, c, la);
    }

    if (la && la.revealed && (fresh || (P.lastAuction && !P.lastAuction.revealed))) t = reveal(t, c, la.winner, la.revealed);
    t = missions(t, c);
    if (N.phase === 'over' && P.phase !== 'over') t = finale(t, c);
    else if (N.round > P.round) t = newLot(t, c);
    // the prompt waits for the table only when it asks for something new
    // (not when someone else just placed a bid: the bid box stays put)
    if (t && (N.phase !== P.phase || N.round !== P.round)) promptAfter(t);
    return t;
  }

  // Bid tokens flip over together; the winner's lights up. Each is drawn as
  // a token in its slot would be (its size depends on the screen), and at
  // the end it fades out over what the slot now shows, which is often that
  // very token.
  function revealBids(t: number, bids: Record<string, number>, winner: string | null, tied: string[] | null) {
    if (winner) cue(t + 1.2, 'win', { n: Object.keys(bids).length });
    Object.keys(bids).forEach((pid, i) => at(t, () => {
      const slot = $(`bid:${pid}`);
      if (!slot || !layer) return;
      const r = slot.getBoundingClientRect();
      if (!r.width) return;
      const { el: tok, inner } = pinned('fx-fly fx-token', r);
      tok.inert = true;
      const ctx = context(slot);
      // no 3D transform is left once it has turned: the face is up, the back
      // (kept turned away until then) gone
      const side = (html: string, from: number, to: number, fill: FillMode) => {
        const f = faceOf({ node: fromHtml(html), box: { left: 0, top: 0, width: r.width, height: r.height }, transform: 'none', origin: '50% 50%', radius: '', ...ctx });
        f.classList.add('fx-side');
        inner.appendChild(f);
        const a = track(f.animate([{ transform: `perspective(300px) rotateY(${from}deg)` }, { transform: `perspective(300px) rotateY(${to}deg)` }],
          { duration: ms(0.45), delay: ms(0.3 + i * 0.14), fill, easing: 'ease-in-out' }));
        return { f, a };
      };
      const up = copyIn(side(`<div class="token up">${bids[pid]}</div>`, 180, 0, 'backwards').f);
      const back = side('<div class="token down">✓</div>', 0, -180, 'both');
      back.a.onfinish = () => back.f.remove();
      layer.appendChild(tok);
      follow(tok, slot);
      const under = slot.firstElementChild instanceof HTMLElement ? slot.firstElementChild : null;
      if (under) { under.style.visibility = 'hidden'; cleanups.push(() => { under.style.visibility = ''; }); }
      const mark = pid === winner ? 'won' : tied && tied.includes(pid) ? 'tied' : null;
      at(1.2, () => { if (mark && up) { up.classList.add(mark); pulse(tok, 1.4); } });
      // the fade is started only then: one waiting all along would have the
      // token drawn through a surface of its own, a little off the slot's
      at(3.4, () => {
        show(under);
        track(tok.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms(0.3), fill: 'forwards' })).onfinish = () => tok.remove();
      });
    }));
  }

  function throws(t: number, picks: RpsThrow[] | undefined, players: PlayerView[]) {
    (picks || []).forEach((pk, i) => {
      const p = players.find((x) => x.name === pk.name);
      if (p) bubble(t + i * 0.08, $(`bid:${p.id}`) || $(`seat:${p.id}`), EMOJI[pk.choice] || '?', p.name.replace(/ \(bot\)$/, ''));
    });
  }

  // The lot goes to the winner, coins change hands, gems leave the offer and
  // the offer is refilled from the gem deck.
  function award(t: number, c: Step, la: LastAuction) {
    const { P, N } = c;
    const w = la.winner;
    const lot = la.lot;
    const pw = P.players.find((p) => p.id === w);
    const nw = N.players.find((p) => p.id === w);
    if (!pw || !nw) return t;
    const coinsEl = $(`coins:${w}`);
    const bank = c.old('lot') || c.cur('lot');

    if (lot.kind === 'treasure') {
      fly(t, bank, $(`seat:${w}`), { html: T.lotCard(lot), vanish: true, hold: true, hideTarget: false, dur: 0.8 });
    } else {
      // a player's loans are one chip, their investments another: a second
      // one lands on the chip already there, which stays in view meanwhile
      fly(t, bank, $(`lc:${w}:${lot.kind}`), { html: T.lotCard(lot), hold: true, dur: 0.85, hideTarget: !c.old(`lc:${w}:${lot.kind}`) });
    }
    const delta = nw.coins - pw.coins;
    if (delta && coinsEl) {
      const n = Math.min(6, Math.max(2, Math.round(Math.abs(delta) / 3)));
      const sink = lot.kind === 'invest' ? $(`lc:${w}:invest`) : bank;
      if (delta < 0) coinRain(t + 0.3, coinsEl, sink, n); else coinRain(t + 0.3, bank, coinsEl, n);
      count(t + 0.4, coinsEl.querySelector('b'), pw.coins, nw.coins, 0.7);
    }

    if (lot.kind !== 'treasure') return t + 1.5;
    // which offer slot each taken gem came from (first slot first)
    const offer = P.gemOffer.slice();
    const from = la.taken.map(() => { const i = offer[0] ? 0 : 1; offer[i] = null; return i; });
    la.taken.forEach((gm, k) => {
      const st = stack(`cg:${w}:${gm}`, pw.gems[gm], 4);
      fly(t + 0.45 + k * 0.25, c.old(`offer:${from[k]}`), st.next(), { hold: true, hideTarget: false, dur: 0.8, land: st.land });
    });
    // what is left slides to the first slot, then the deck fills the gaps
    let tr = t + 0.45 + la.taken.length * 0.25 + 0.6;
    const left = [0, 1].filter((i) => offer[i]);
    left.forEach((oldI, k) => { if (oldI !== k) fly(tr, c.old(`offer:${oldI}`), $(`offer:${k}`), { hold: true, dur: 0.5 }); });
    if (left.some((oldI, k) => oldI !== k)) tr += 0.4;
    let drawn = 0;
    for (let k = left.length; k < 2; k++) {
      if (!N.gemOffer[k]) continue;
      fly(tr + drawn * 0.22, c.old('gemdeck') || c.live('gemdeck'), $(`offer:${k}`), { back: 'gemback', dur: 0.75 });
      drawn++;
    }
    const gemDeck = $('gemdeck');
    count(tr, gemDeck && gemDeck.querySelector<HTMLElement>('.count'), P.gemDeckCount, N.gemDeckCount, 0.3);
    return tr + (drawn ? 0.9 + drawn * 0.22 : 0.3);
  }

  // Where a hand card was. On phones an opponent's hand shows one card (the
  // rest are display: none), so the others leave from that one.
  const handCard = (c: Ctx, pid: string, i: number) => [c.old(`hc:${pid}:${i}`), c.old(`hc:${pid}:0`), c.old(`hand:${pid}`)].find((x) => x && x.width) || null;

  // The winner turns a gem from their hand face up into the value display.
  function reveal(t: number, c: Step, w: string, gm: Gem) {
    const { P } = c;
    const pw = P.players.find((p) => p.id === w);
    if (!pw) return t;
    let i = pw.hand ? pw.hand.indexOf(gm) : pw.handCount - 1;
    if (i < 0) i = Math.max(0, pw.handCount - 1);
    banner(t, `${c.name(w)} reveals a <b class="c-${gm}">${gm}</b> gem to the value display`, 2.2);
    const st = stack(`vd:${gm}`, P.valueDisplay[gm], Infinity, valueCounter(c, gm));
    const n = P.valueDisplay[gm] + 1;
    fly(t + 0.35, handCard(c, w, i), st.next(),
      { hold: true, back: pw.hand ? null : 'gemback', hideTarget: false, dur: 1.0, land: () => { st.land(); T.sound('bell', { gem: gm, n }); } });
    moveMark(t + 1.35, c, gm);
    return t + 1.8;
  }

  // The colour's marker on the value chart steps to its new column once the
  // gem has landed on the track (until then it stays where it was).
  function moveMark(t: number, c: Ctx, gm: Gem) {
    fly(t, c.old(`vp:${gm}`), $(`vp:${gm}`), { hold: true, dur: 0.5 });
  }

  function valueCounter(c: Ctx, gm: Gem) {
    const el = $(`vv:${gm}`);
    const vals = c.N.chart.values;
    return (n: number, landed: boolean) => {
      if (!el) return;
      // past the chart (all six revealed) nobody can hold the colour: no value
      el.textContent = n < vals.length ? String(vals[n]) : '–';
      if (landed) pulse(el, 1.6);
    };
  }

  function missions(t: number, c: Step) {
    const { P, N } = c;
    const gone = P.missions.filter((m) => !N.missions.some((x) => x.id === m.id));
    let k = 0;
    for (const m of gone) {
      const owner = N.players.find((p) => p.missions.some((x) => x.id === m.id));
      if (!owner) continue;
      if (!k) { banner(t, `${c.name(owner.id)} completes a mission: <b>+${m.reward}</b> at the end`, 2.2); cue(t + 0.2, 'mission'); }
      fly(t + 0.4 + k * 0.35, c.old(`m:${m.id}`), $(`m:${m.id}`), { hold: true, dur: 0.9 });
      k++;
    }
    return k ? t + 1.6 + k * 0.35 : t;
  }

  // The next auction card is turned over from the auction deck.
  function newLot(t: number, c: Ctx) {
    const { P, N } = c;
    if (!N.lot) return t;
    // The table is drawn for the new round already: until the card is turned
    // over, nothing may tell what it is (the gold on the gems a treasure
    // takes, the arrow, the lit offer, the track's "up" gems; .lot-due,
    // style.css), nor the bar's "Bidding on…" when watching bots.
    const due = [$('market'), document.querySelector<HTMLElement>('#roomInfo .track')];
    due.forEach((e) => e && e.classList.add('lot-due'));
    const done = () => due.forEach((e) => e && e.classList.remove('lot-due'));
    cleanups.push(done);
    at(t + 1.1, done);
    enter(t + 1.1, $('watch-what'), 0.3, 'translateY(4px)');
    banner(t, `Round ${N.round}: ${lotTitle(N.lot)} is up for auction`, 2.0);
    fly(t + 0.2, c.old('aucdeck') || c.live('aucdeck'), $('lot'), { back: 'aucback', dur: 0.9 });
    const aucDeck = $('aucdeck');
    if (P) count(t + 0.2, aucDeck && aucDeck.querySelector<HTMLElement>('.count'), P.auctionDeckCount, N.auctionDeckCount, 0.3);
    for (const p of N.players) { const s = $(`bid:${p.id}`); enter(t + 1.0, s && s.firstElementChild, 0.3); }
    return t + 1.4;
  }

  // Game end: every hand is turned face up into the value display.
  function finale(t: number, c: Step) {
    const { P, N } = c;
    banner(t, 'Game over: every hand is revealed into the value display', 2.6);
    const flights: { pid: string; gm: Gem; oi: number; faceUp: boolean }[] = [];
    for (const p of N.players) {
      const q = P.players.find((x) => x.id === p.id);
      if (!q) continue;
      const used = new Set<number>();
      (p.endReveal || p.hand || []).forEach((gm, i) => {
        let oi = i;
        if (q.hand) { oi = q.hand.findIndex((h, j) => h === gm && !used.has(j)); if (oi < 0) oi = i; used.add(oi); }
        flights.push({ pid: p.id, gm, oi, faceUp: !!q.hand });
      });
    }
    const lastLanding = new Map<Gem, number>();
    flights.forEach((f, k) => {
      const st = stack(`vd:${f.gm}`, P.valueDisplay[f.gm], Infinity, valueCounter(c, f.gm));
      fly(t + 0.6 + k * 0.14, handCard(c, f.pid, f.oi), st.next(),
        { hold: true, back: f.faceUp ? null : 'gemback', hideTarget: false, dur: 0.85, land: st.land });
      lastLanding.set(f.gm, t + 0.6 + k * 0.14 + 0.85);
    });
    lastLanding.forEach((tl, gm) => moveMark(tl, c, gm));
    t += 0.6 + flights.length * 0.14 + 1.1;
    cue(t - 0.3, 'end', { won: !!N.me && !!N.result && N.result.winners.includes(N.me) });
    // the auction has become the scoreboard; each seat's coins, its final score
    enter(t, $('results'), 0.45, 'scale(.96)');
    N.players.forEach((p, i) => enter(t + 0.25 + i * 0.08, $(`score:${p.id}`), 0.4));
    return t + 0.5;
  }

  // First look at a new game: coins counted out, hands dealt one card at a
  // time around the table, the gem offer and missions laid out, first lot.
  function deal(c: Ctx) {
    const { N } = c;
    banner(0, 'Dealing the cards', 1.8);
    const deck = c.live('gemdeck');
    let k = 0;
    const t0 = 0.4;
    const maxH = Math.max(...N.players.map((p) => p.handCount));
    for (let i = 0; i < maxH; i++) {
      for (const p of N.players) {
        if (i >= p.handCount) continue;
        fly(t0 + k * 0.08, deck, $(`hc:${p.id}:${i}`), { back: p.hand ? 'gemback' : null, dur: 0.6 });
        k++;
      }
    }
    let t = t0 + k * 0.08 + 0.5;
    for (const p of N.players) { const el = $(`coins:${p.id}`); count(t0, el && el.querySelector('b'), 0, p.coins, t - t0); }
    [0, 1].forEach((i) => { if (N.gemOffer[i]) fly(t + i * 0.22, deck, $(`offer:${i}`), { back: 'gemback', dur: 0.7 }); });
    const gemDeck = $('gemdeck');
    count(t0, gemDeck && gemDeck.querySelector<HTMLElement>('.count'), N.gemDeckCount + k + 2, N.gemDeckCount, t - t0 + 0.4);
    t += 1.0;
    N.missions.forEach((m, i) => enter(t + i * 0.14, $(`m:${m.id}`), 0.4, 'translateY(-24px) scale(.8)'));
    t += N.missions.length * 0.14 + 0.4;
    t = newLot(t, { ...c, P: null });
    promptAfter(t);
    return t;
  }

  // Stops everything at once and leaves the table in its final state.
  function finish() {
    gen++;
    timers.forEach(clearTimeout);
    timers = [];
    anims.forEach((a) => { try { a.cancel(); } catch {} });
    anims = [];
    cleanups.splice(0).forEach((f) => f());
    if (layer) layer.textContent = '';
    follows = [];
    curBanner = null;
    endAt = 0;
  }

  // Where a keyed element is and, for a card or a deck (its top card), how
  // it looks, for a copy to start from.
  const topCard = (deck: HTMLElement) => [...deck.children].filter((x): x is HTMLElement => x instanceof HTMLElement && x.matches('.pcard:not(.slot-empty)')).pop() || null;
  function entry(e: HTMLElement | null): Entry | null {
    if (!e) return null;
    const r = e.getBoundingClientRect();
    const out: Entry = { left: r.left, top: r.top, width: r.width, height: r.height };
    const card = e.classList.contains('deck') ? topCard(e) : e.classList.contains('pcard') ? e : null;
    if (card && speed) out.face = shot(card);
    return out;
  }

  function capture(): Rects {
    const m: Rects = new Map();
    document.querySelectorAll('#app [data-k]').forEach((e) => {
      if (e instanceof HTMLElement && e.dataset.k !== undefined) { const x = entry(e); if (x) m.set(e.dataset.k, x); }
    });
    return m;
  }

  return {
    capture,
    finish,
    play,
    remaining: () => Math.max(0, endAt - performance.now()),
    setSpeed: (s: number) => { speed = s; if (!s) finish(); },
  };
}

export type Anim = ReturnType<typeof create>;
