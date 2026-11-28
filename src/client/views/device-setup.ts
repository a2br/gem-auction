// Pass-and-play setup, on its own screen: who is at the device, bots, chart.

import * as Bots from '../../game/bots/index.ts';
import * as Config from '../../game/config.ts';
import { goHome } from '../nav.ts';
import { LOCAL_KEY, startLocal } from '../play/local.ts';
import { store } from '../state.ts';
import { $, $app, all, byId, enterScreen } from '../ui/dom.ts';
import { esc } from '../ui/html.ts';
import { ICON } from '../ui/icons.ts';
import { botOptions, chartPicker } from '../ui/pickers.ts';
import { rulesIfOpen, wireRules } from './rules.ts';
import type { LocalSetup } from '../play/local.ts';

const humanRow = (n: string, i: number) => `<div class="row"><input class="hname" maxlength="16" placeholder="Player ${i + 1}" value="${esc(n)}" aria-label="Player ${i + 1} name">${i > 0 ? '<button class="small ghost rm" aria-label="Remove this person">×</button>' : ''}</div>`;

function renderLocalSetup() {
  const charts = Config.VALUE_CHARTS;
  // First time here: the name typed on the home page is player 1.
  const saved: LocalSetup = JSON.parse(store.getItem('gemauction.localsetup') || 'null') || { names: [store.getItem('gemauction.name') || '', ''], bots: 2, chart: 'A' };
  const hasSaved = !!store.getItem(LOCAL_KEY);
  return `<section class="card play-card" id="localCard">
    <div class="play-head"><span class="play-icon">${ICON.device}</span><div><h2>Play on this device</h2>
      <p class="muted">Pass one device around for secret moves. Bots fill empty seats.</p></div></div>
    <div class="field-label">Players</div>
    <div class="stack-sm" id="humans">${saved.names.map(humanRow).join('')}</div>
    <div class="row"><button class="small ghost" id="addHuman">+ Add a person</button></div>
    <div class="field-row"><label class="field-label" for="bots">Bots</label><select id="bots"></select><select id="botLevel" aria-label="Bot level">${botOptions(Bots.known(saved.botLevel))}</select><span class="muted small" id="total"></span></div>
    <div class="field-label">Value chart</div>
    ${chartPicker(charts, saved.chart || 'A', 'lchart', true)}
    <p class="muted small">Coins per gem with 0 to ${Object.values(charts)[0].values.length - 1} of a colour revealed. A is best for a first game.</p>
    <button class="primary wide big" id="startLocal">Start game</button>
    ${hasSaved ? '<p class="muted small setup-note">This replaces the unfinished game on this device.</p>' : ''}
  </section>`;
}

function wireLocalSetup() {
  const saved: Pick<LocalSetup, 'bots'> = JSON.parse(store.getItem('gemauction.localsetup') || 'null') || { bots: 2 };
  const $h = $('humans');
  const $bots = byId('bots', HTMLSelectElement);
  const names = () => all('.hname', HTMLInputElement, $h).map((i, k) => i.value.trim() || `Player ${k + 1}`);
  const sync = () => {
    const h = $h.querySelectorAll('.hname').length;
    const cur = Number($bots.value || saved.bots);
    const min = Math.max(0, 3 - h), max = 5 - h;
    $bots.innerHTML = Array.from({ length: max - min + 1 }, (_, i) => min + i).map((b) => `<option ${b === Math.min(max, Math.max(min, cur)) ? 'selected' : ''}>${b}</option>`).join('');
    $('total').textContent = `${h + Number($bots.value)} players`;
    byId('addHuman', HTMLButtonElement).disabled = h >= 5;
    all('.rm', HTMLElement, $h).forEach((b) => (b.onclick = () => { b.parentElement?.remove(); sync(); }));
  };
  $bots.onchange = sync;
  $('addHuman').onclick = () => {
    const k = $h.querySelectorAll('.hname').length;
    $h.insertAdjacentHTML('beforeend', humanRow('', k));
    sync();
    $h.lastElementChild?.querySelector('input')?.focus();
  };
  sync();
  const chart = () => { const c = document.querySelector('input[name=lchart]:checked'); return c instanceof HTMLInputElement ? c.value : 'A'; };
  $('startLocal').onclick = () => startLocal({ names: names(), bots: Number($bots.value), botLevel: byId('botLevel', HTMLSelectElement).value, chart: chart() });
}

// Pass-and-play setup, on its own screen: who is at the device, bots, chart.
export function renderDeviceSetup() {
  document.title = 'Play on this device · Gem Auction';
  enterScreen('device');
  $app.innerHTML = `
    <div class="setup-page">
      <button class="ghost small back-link" id="backHome">${ICON.left}<span>Back</span></button>
      ${renderLocalSetup()}
    </div>
    ${rulesIfOpen()}`;
  wireLocalSetup();
  wireRules();
  $('backHome').onclick = () => goHome('main');
}
