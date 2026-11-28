// Table animations. The page redraws the whole table on every update, so this
// compares the previous and the next game view and replays what happened in
// between over the new table: bids flip face up, gems and cards fly to where
// they now are, coins are counted, and a short caption says what is going on.
//
// Elements are found by their data-k keys (see app.ts). Before a redraw the
// caller captures where every key was; a card that moves is drawn by a
// temporary clone flying from its old place, while the real card in the new
// table stays hidden until the clone lands.

import type { Gem, LastAuction, Lot, PlayerView, Rps, RpsThrow, View } from '../types.ts';

const EMOJI: Record<Rps, string> = { rock: '✊', paper: '✋', scissors: '✌️' };

/** Where every data-k element was on the table, by key. */
export type Rects = Map<string, DOMRect>;
/** A place on the table: a rect captured before the redraw, or an element of the new table. */
type Place = DOMRect | HTMLElement | null;

interface FlyOptions {
  /** Called when the card lands. */
  land?: () => void;
  /** Hide the target until the card lands (default true). */
  hideTarget?: boolean;
  dur?: number;
  /** The card already sits at its starting place until it leaves. */
  hold?: boolean;
  /** Draw this instead of a copy of the target. */
  html?: string;
  /** Turn the card over on the way; the class of its back. */
  back?: string | null;
  /** Shrink and fade out on arrival. */
  vanish?: boolean;
  /** Land here instead of on the target's rect. */
  toRect?: DOMRect;
}

/** A stack receiving cards one by one. */
interface Stack { next: () => HTMLElement | null; land: () => void }

interface Ctx {
  P: View | null;
  N: View;
  old: (k: string) => DOMRect | null;
  cur: (k: string) => DOMRect | null;
  name: (id: string) => string;
}
/** Between two views of the same game. */
interface Step extends Ctx { P: View }

export function create(T: { esc: (s: unknown) => string; lotCard: (lot: Lot) => string }) {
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
  const rectOf = (x: Place) => (!x ? null : x instanceof Element ? x.getBoundingClientRect() : x);

  function hide(el: HTMLElement | null | undefined) {
    if (!el) return;
    el.style.visibility = 'hidden';
    cleanups.push(() => { el.style.visibility = ''; });
  }
  const show = (el: HTMLElement | null | undefined) => { if (el) el.style.visibility = ''; };

  function pulse(el: Element | null, k = 1.3) {
    if (!el || !speed) return;
    track(el.animate([{ transform: 'scale(1)' }, { transform: `scale(${k})` }, { transform: 'scale(1)' }], { duration: ms(0.32) }));
  }

  // Fades/scales an element in at time t (invisible until then).
  function enter(t: number, el: Element | null, dur = 0.35, from = 'scale(.6)') {
    if (!el) return;
    track(el.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }],
      { duration: ms(dur), delay: ms(t), fill: 'backwards', easing: 'cubic-bezier(.3,1.3,.5,1)' }));
  }

  // Number in `el` counts from `from` to `to` starting at time t.
  function count(t: number, el: Element | null, from: number, to: number, dur = 0.6) {
    if (!el || from === to) return;
    const final = el.textContent;
    el.textContent = String(from);
    cleanups.push(() => { el.textContent = final; });
    at(t, () => {
      const g = gen;
      const t0 = performance.now();
      const D = Math.max(1, ms(dur));
      const step = (now: number) => {
        if (g !== gen) return;
        const k = Math.min(1, (now - t0) / D);
        el.textContent = String(Math.round(from + (to - from) * k));
        if (k < 1) requestAnimationFrame(step); else el.textContent = final;
      };
      requestAnimationFrame(step);
      pulse(el.parentElement, 1.15);
    });
  }

  function cardFace(el: HTMLElement, w: number) {
    el.removeAttribute('id');
    el.removeAttribute('data-k');
    el.querySelectorAll('[id],[data-k]').forEach((x) => { x.removeAttribute('id'); x.removeAttribute('data-k'); });
    Object.assign(el.style, { visibility: '', margin: '0', width: '100%', height: '100%', transform: 'none', position: 'relative' });
    el.style.setProperty('--w', `${w}px`);
    return el;
  }

  // A card travels from `from` (a rect captured on the old table, or an
  // element) to the element `to`, along a small arc, optionally turning over
  // (o.back = the back's class). With o.hold the card already sits at its
  // starting place until it leaves, so things still look where they were.
  function fly(t: number, fromPlace: Place, to: HTMLElement | null, o: FlyOptions = {}) {
    const from = rectOf(fromPlace);
    if (!from || !from.width || !to || !layer) { if (o.land) at(t, o.land); return; }
    const fx = layer;
    const hideTarget = o.hideTarget !== false;
    if (hideTarget) hide(to);
    const dur = o.dur || 0.7;
    const g = gen;
    const delay = o.hold ? ms(t) : 0;
    const start = () => {
      if (g !== gen) return;
      const r = rectOf(o.toRect || to);
      if (!r || !r.width) { if (hideTarget) show(to); if (o.land) o.land(); return; }
      const box = div('fx-fly');
      Object.assign(box.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
      const face = cardFace(o.html ? fromHtml(o.html) : element(to.cloneNode(true)), from.width);
      if (o.back) {
        const fl = div('fx-flipper');
        const back = cardFace(fromHtml(`<div class="pcard back ${o.back}"></div>`), from.width);
        back.classList.add('fx-back');
        fl.append(face, back);
        box.appendChild(fl);
        track(fl.animate([
          { transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.2 },
          { transform: 'rotateY(0deg)', offset: 0.8 }, { transform: 'rotateY(0deg)' },
        ], { duration: ms(dur), delay, fill: 'both' }));
      } else box.appendChild(face);
      fx.appendChild(box);
      const dx = r.left + r.width / 2 - (from.left + from.width / 2);
      const dy = r.top + r.height / 2 - (from.top + from.height / 2);
      const s1 = o.vanish ? 0.35 : r.width / from.width;
      const lift = Math.min(70, 14 + Math.hypot(dx, dy) * 0.12);
      const rot = dx >= 0 ? 7 : -7;
      const mid = Math.max(1, (1 + s1) / 2) * 1.1;
      const a = track(box.animate([
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - lift}px) scale(${mid}) rotate(${rot}deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(${s1})`, opacity: o.vanish ? 0 : 1 },
      ], { duration: ms(dur), delay, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' }));
      a.onfinish = () => {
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
      const b = div('fx-banner');
      b.innerHTML = html;
      layer.appendChild(b);
      const h = b.offsetHeight || 40;
      Object.assign(b.style, { left: `${r.left + r.width / 2}px`, top: `${Math.max(8, Math.min(window.innerHeight - h - 12, r.bottom - h - 14))}px` });
      curBanner = b;
      const base = 'translate(-50%,0)';
      track(b.animate([
        { opacity: 0, transform: `${base} translateY(10px) scale(.95)` },
        { opacity: 1, transform: base, offset: 0.12 },
        { opacity: 1, transform: base, offset: 0.86 },
        { opacity: 0, transform: `${base} translateY(-6px)` },
      ], { duration: ms(dur), easing: 'ease-out', fill: 'both' })).onfinish = () => b.remove();
    });
  }

  // Speech-bubble over an element (rock-paper-scissors throws).
  function bubble(t: number, el: HTMLElement | null, text: string, dur = 1.6) {
    at(t, () => {
      if (!el || !layer) return;
      const r = el.getBoundingClientRect();
      const b = div('fx-bubble');
      b.textContent = text;
      Object.assign(b.style, { left: `${r.left + r.width / 2}px`, top: `${r.top - 4}px` });
      layer.appendChild(b);
      const base = 'translate(-50%,-100%)';
      track(b.animate([
        { opacity: 0, transform: `${base} scale(.3)` },
        { opacity: 1, transform: `${base} scale(1.1)`, offset: 0.15 },
        { opacity: 1, transform: base, offset: 0.25 },
        { opacity: 1, transform: base, offset: 0.85 },
        { opacity: 0, transform: base },
      ], { duration: ms(dur), fill: 'both' })).onfinish = () => b.remove();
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
      name: (id: string) => { const p = N.players.find((x) => x.id === id); return p ? `<b>${T.esc(p.name)}</b>` : '?'; },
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
    if (t && (N.phase !== P.phase || N.round !== P.round)) enter(t, $('prompt'), 0.4, 'translateY(8px)');
    return t;
  }

  // Bid tokens flip over together; the winner's lights up.
  function revealBids(t: number, bids: Record<string, number>, winner: string | null, tied: string[] | null) {
    Object.keys(bids).forEach((pid, i) => at(t, () => {
      const slot = $(`bid:${pid}`);
      if (!slot || !layer) return;
      const r = slot.getBoundingClientRect();
      const tok = div('fx-token');
      Object.assign(tok.style, { left: `${r.left + r.width / 2 - 14}px`, top: `${r.top + r.height / 2 - 14}px` });
      const flip = div('fx-flipper');
      flip.innerHTML = `<div class="token up">${bids[pid]}</div><div class="token down fx-back">✓</div>`;
      tok.appendChild(flip);
      layer.appendChild(tok);
      const under = slot.firstElementChild instanceof HTMLElement ? slot.firstElementChild : null;
      if (under) { under.style.visibility = 'hidden'; cleanups.push(() => { under.style.visibility = ''; }); }
      track(flip.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }],
        { duration: ms(0.45), delay: ms(0.3 + i * 0.14), fill: 'both', easing: 'ease-in-out' }));
      const up = flip.firstElementChild;
      const mark = pid === winner ? 'won' : tied && tied.includes(pid) ? 'tied' : null;
      at(t + 1.2, () => { if (mark && up) { up.classList.add(mark); pulse(tok, 1.4); } });
      track(tok.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms(0.3), delay: ms(3.4), fill: 'forwards' }))
        .onfinish = () => { tok.remove(); show(under); };
    }));
  }

  function throws(t: number, picks: RpsThrow[] | undefined, players: PlayerView[]) {
    (picks || []).forEach((pk, i) => {
      const p = players.find((x) => x.name === pk.name);
      if (p) bubble(t + i * 0.08, $(`bid:${p.id}`) || $(`seat:${p.id}`), EMOJI[pk.choice] || '?');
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
      fly(t, bank, $(`lc:${w}:${lot.id}`), { html: T.lotCard(lot), hold: true, dur: 0.85 });
    }
    const delta = nw.coins - pw.coins;
    if (delta && coinsEl) {
      const n = Math.min(6, Math.max(2, Math.round(Math.abs(delta) / 3)));
      const sink = lot.kind === 'invest' ? $(`lc:${w}:${lot.id}`) : bank;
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
      fly(tr + drawn * 0.22, c.old('gemdeck') || c.cur('gemdeck'), $(`offer:${k}`), { back: 'gemback', dur: 0.75 });
      drawn++;
    }
    const gemDeck = $('gemdeck');
    count(tr, gemDeck && gemDeck.querySelector('.count'), P.gemDeckCount, N.gemDeckCount, 0.3);
    return tr + (drawn ? 0.9 + drawn * 0.22 : 0.3);
  }

  // The winner turns a gem from their hand face up into the value display.
  function reveal(t: number, c: Step, w: string, gm: Gem) {
    const { P } = c;
    const pw = P.players.find((p) => p.id === w);
    if (!pw) return t;
    let i = pw.hand ? pw.hand.indexOf(gm) : pw.handCount - 1;
    if (i < 0) i = Math.max(0, pw.handCount - 1);
    banner(t, `${c.name(w)} reveals a <b class="c-${gm}">${gm}</b> gem to the value display`, 2.2);
    const st = stack(`vd:${gm}`, P.valueDisplay[gm], Infinity, valueCounter(c, gm));
    fly(t + 0.35, c.old(`hc:${w}:${i}`) || c.old(`hand:${w}`), st.next(),
      { hold: true, back: pw.hand ? null : 'gemback', hideTarget: false, dur: 1.0, land: st.land });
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
      if (!k) banner(t, `${c.name(owner.id)} completes a mission: <b>+${m.reward}</b> at the end`, 2.2);
      fly(t + 0.4 + k * 0.35, c.old(`m:${m.id}`), $(`m:${m.id}`), { hold: true, dur: 0.9 });
      k++;
    }
    return k ? t + 1.6 + k * 0.35 : t;
  }

  // The next auction card is turned over from the auction deck.
  function newLot(t: number, c: Ctx) {
    const { P, N } = c;
    if (!N.lot) return t;
    banner(t, `Round ${N.round}: ${lotTitle(N.lot)} is up for auction`, 2.0);
    fly(t + 0.2, c.old('aucdeck') || c.cur('aucdeck'), $('lot'), { back: 'aucback', dur: 0.9 });
    const aucDeck = $('aucdeck');
    if (P) count(t + 0.2, aucDeck && aucDeck.querySelector('.count'), P.auctionDeckCount, N.auctionDeckCount, 0.3);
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
      fly(t + 0.6 + k * 0.14, c.old(`hc:${f.pid}:${f.oi}`) || c.old(`hand:${f.pid}`), st.next(),
        { hold: true, back: f.faceUp ? null : 'gemback', hideTarget: false, dur: 0.85, land: st.land });
      lastLanding.set(f.gm, t + 0.6 + k * 0.14 + 0.85);
    });
    lastLanding.forEach((tl, gm) => moveMark(tl, c, gm));
    t += 0.6 + flights.length * 0.14 + 1.1;
    enter(t, $('results'), 0.45, 'scale(.96)');
    return t + 0.5;
  }

  // First look at a new game: coins counted out, hands dealt one card at a
  // time around the table, the gem offer and missions laid out, first lot.
  function deal(c: Ctx) {
    const { N } = c;
    banner(0, 'Dealing the cards', 1.8);
    const deck = c.cur('gemdeck');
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
    count(t0, gemDeck && gemDeck.querySelector('.count'), N.gemDeckCount + k + 2, N.gemDeckCount, t - t0 + 0.4);
    t += 1.0;
    N.missions.forEach((m, i) => enter(t + i * 0.14, $(`m:${m.id}`), 0.4, 'translateY(-24px) scale(.8)'));
    t += N.missions.length * 0.14 + 0.4;
    t = newLot(t, { ...c, P: null });
    enter(t, $('prompt'), 0.4, 'translateY(8px)');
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
    curBanner = null;
    endAt = 0;
  }

  function capture(): Rects {
    const m: Rects = new Map();
    document.querySelectorAll('#app [data-k]').forEach((e) => { if (e instanceof HTMLElement && e.dataset.k !== undefined) m.set(e.dataset.k, e.getBoundingClientRect()); });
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
