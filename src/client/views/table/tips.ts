// Tips: one-line explanations under your prompts and on the board, off by
// default. Players who never chose get a dismissible first-game offer.

import { store } from '../../state.ts';
import { $$, $app } from '../../ui/dom.ts';
import { ICON } from '../../ui/icons.ts';

export const tipBtn = () => `<button class="tip-btn ${tipsOn ? 'on' : ''}" id="tipBtn" aria-pressed="${tipsOn}" title="${tipsOn ? 'Hide tips' : 'Explain'}" aria-label="Explain this step">?</button>`;
export const tip = (text: string) => `<div class="prompt-sub tip">${text}</div>`;
let tipsOn = store.getItem('gemauction.tips') === '1';
export const tipsShown = () => tipsOn;
export const firstBar = () => (store.getItem('gemauction.tips') === null
  ? `<div class="firstbar" role="note"><span>First game?</span><button class="small primary" id="tipsYes">Turn on tips</button><button class="small ghost" id="rulesBtn3">Rules</button><button class="small ghost icon" id="tipsNo" aria-label="Dismiss">${ICON.close}</button></div>` : '');
export function setTips(v: boolean) {
  tipsOn = v;
  store.setItem('gemauction.tips', v ? '1' : '0');
  const t = $app.querySelector('.table');
  if (t) t.classList.toggle('tips-on', v);
  $$('.tip-btn').forEach((b) => { b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); b.title = v ? 'Hide tips' : 'Explain'; });
  const fb = $app.querySelector('.firstbar');
  if (fb) fb.remove();
}
