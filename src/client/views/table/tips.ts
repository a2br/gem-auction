// Tips: explanations laid over the table, off by default. Players who never
// chose get a dismissible first-game offer. Nothing on the table moves when
// tips are switched on or off: the step's tip floats above your prompt, and
// each board zone gets a "?" in its heading that shows its note on hover or
// tap.

import { store } from '../../state.ts';
import { $$, $app } from '../../ui/dom.ts';
import { ICON } from '../../ui/icons.ts';

export const tipBtn = () => `<button class="tip-btn ${tipsOn ? 'on' : ''}" id="tipBtn" aria-pressed="${tipsOn}" title="${tipsOn ? 'Hide tips' : 'Explain'}" aria-label="Explain this step">?</button>`;
/** The tip of your current step: a callout above your prompt. */
export const tip = (text: string) => `<div class="tip step-tip" role="note">${text}</div>`;

// The board zone whose note was opened with a tap (hover needs no state).
let openZone: string | null = null;
/** A "?" for a zone heading and the note it shows; only there while tips are on. */
export const zoneTip = (key: string, text: string) => `<span class="tip zone-tip ${openZone === key ? 'open' : ''}" data-zone-tip="${key}">`
  + `<button class="zone-q" aria-label="What is this?" aria-expanded="${openZone === key}">?</button>`
  + `<span class="zone-note-pop" role="tooltip">${text}</span></span>`;
// A note that would run off the screen is nudged back in sideways (its arrow
// still points at its "?"), and opens below its "?" when there is no room for
// it above, under the sticky top bar (a heading scrolled near the top).
const fit = (z: HTMLElement) => {
  const pop = z.querySelector<HTMLElement>('.zone-note-pop');
  if (!pop) return;
  pop.style.setProperty('--shift', '0px');
  z.classList.remove('below');
  pop.style.display = 'block';
  let r = pop.getBoundingClientRect();
  const bar = document.querySelector('.topbar');
  if (r.top < (bar ? bar.getBoundingClientRect().bottom : 0) + 8) { z.classList.add('below'); r = pop.getBoundingClientRect(); }
  pop.style.display = '';
  const over = r.right - (document.documentElement.clientWidth - 8);
  const dx = over > 0 ? -over : r.left < 8 ? 8 - r.left : 0;
  pop.style.setProperty('--shift', `${Math.round(dx)}px`);
};
const showZone = (key: string | null) => {
  openZone = key;
  $$('[data-zone-tip]').forEach((z) => {
    const on = z.dataset.zoneTip === key;
    z.classList.toggle('open', on);
    z.querySelector('.zone-q')?.setAttribute('aria-expanded', String(on));
    if (on) fit(z);
  });
};
let closesOnTap = false;
/** Wires the zone "?" buttons of the table just drawn. */
export function wireZoneTips() {
  if (!closesOnTap) {
    closesOnTap = true;
    // a tap anywhere else closes the open note
    document.addEventListener('click', (e) => {
      if (openZone && !(e.target instanceof Element && e.target.closest('[data-zone-tip]'))) showZone(null);
    });
  }
  $$('[data-zone-tip]').forEach((z) => {
    z.onmouseenter = () => fit(z);
    z.addEventListener('focusin', () => fit(z));
    if (z.classList.contains('open')) fit(z);
  });
  $$('[data-zone-tip] .zone-q').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const key = (b.parentElement as HTMLElement).dataset.zoneTip ?? null;
    showZone(openZone === key ? null : key);
  }));
}
let tipsOn = store.getItem('gemauction.tips') === '1';
export const tipsShown = () => tipsOn;
export const firstBar = () => (store.getItem('gemauction.tips') === null
  ? `<div class="firstbar" role="note"><span>First game?</span><button class="small" id="tipsYes">Turn on tips</button><button class="small ghost" id="rulesBtn3">Rules</button><button class="small ghost icon" id="tipsNo" aria-label="Dismiss">${ICON.close}</button></div>` : '');
export function setTips(v: boolean) {
  tipsOn = v;
  if (!v) openZone = null;
  store.setItem('gemauction.tips', v ? '1' : '0');
  const t = $app.querySelector('.table');
  if (t) t.classList.toggle('tips-on', v);
  $$('.tip-btn').forEach((b) => { b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); b.title = v ? 'Hide tips' : 'Explain'; });
  const fb = document.querySelector('.firstbar');
  if (fb) fb.remove();
}
/** Forgets an open zone note (a new game). */
export const resetTips = () => { openZone = null; };
