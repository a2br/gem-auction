// Watching bots: the setup (how many, each one's level, the chart).

import * as Bots from '../../game/bots/index.ts';
import * as Config from '../../game/config.ts';
import { goHome, setPlace } from '../nav.ts';
import { savedLocalGame, startLocal, WATCH_KEY, watchSetup } from '../play/local.ts';
import { page } from '../state.ts';
import { $, $app, all, byId, enterScreen } from '../ui/dom.ts';
import { displayName, esc, list } from '../ui/html.ts';
import { ICON } from '../ui/icons.ts';
import { botOptions, chartPicker } from '../ui/pickers.ts';
import { rulesIfOpen, wireRules } from './rules.ts';

const watchRow = (level: string, i: number) => `<div class="row watch-row"><span class="seat-n" aria-hidden="true">${ICON.bot}</span>
  <select class="wlevel" aria-label="Bot ${i + 1} level">${botOptions(level)}</select><button class="small ghost rm" aria-label="Remove this bot">×</button></div>`;

export function renderWatchSetup() {
  document.title = 'Watch bots play · Gem Auction';
  const { levels, chart } = watchSetup();
  const resume = savedLocalGame(WATCH_KEY);
  enterScreen('watch');
  $app.innerHTML = `
    <div class="setup-page">
      <button class="ghost small back-link" id="backHome">${ICON.left}<span>Back</span></button>
      ${resume ? `<section class="card game-row watch-resume"><div><b>Bots playing</b><div class="muted small">${list(resume.players.map((p) => esc(displayName(p.name))))} · round ${resume.round}</div></div>
        <button class="small primary" id="resumeWatch">Go back to them</button></section>` : ''}
      <section class="card play-card" id="watchCard">
        <div class="play-head"><span class="play-icon">${ICON.bot}</span><div><h1>Watch bots play</h1>
          <p class="muted">Bots only, every hand face up. When it ends, the replay steps through it round by round.</p></div></div>
        <div class="field-row"><span class="field-label">Bots</span><span class="muted small">Each is named after its level; seats are shuffled.</span></div>
        <div class="stack-sm" id="watchBots">${levels.map(watchRow).join('')}</div>
        <div class="row"><button class="small ghost" id="addWatchBot">+ Add a bot</button></div>
        <div class="field-label">Value chart</div>
        ${chartPicker(Config.VALUE_CHARTS, chart, 'wchart', true)}
        <button class="primary wide big" id="startWatch">Start watching</button>
        ${resume ? '<p class="muted small setup-note">This replaces the game the bots are playing.</p>' : ''}
      </section>
    </div>
    ${rulesIfOpen()}`;
  wireRules();
  $('backHome').onclick = () => goHome('main');
  const resumeBtn = document.getElementById('resumeWatch');
  if (resumeBtn) resumeBtn.onclick = () => { setPlace({ room: null, screen: 'watching' }, 'push'); page.route(); };
  const $list = $('watchBots');
  const rows = () => all('.wlevel', HTMLSelectElement, $list);
  const sync = () => {
    const n = rows().length;
    all('.rm', HTMLButtonElement, $list).forEach((b) => { b.disabled = n <= 3; b.onclick = () => { b.parentElement?.remove(); sync(); }; });
    byId('addWatchBot', HTMLButtonElement).disabled = n >= 5;
    rows().forEach((r, i) => r.setAttribute('aria-label', `Bot ${i + 1} level`));
  };
  $('addWatchBot').onclick = () => {
    $list.insertAdjacentHTML('beforeend', watchRow(Bots.DEFAULT, rows().length));
    sync();
    $list.lastElementChild?.querySelector('select')?.focus();
  };
  sync();
  $('startWatch').onclick = () => {
    const ls = rows().map((r) => Bots.known(r.value));
    const c = document.querySelector('input[name=wchart]:checked');
    startLocal({ names: [], bots: ls.length, levels: ls, chart: c instanceof HTMLInputElement ? c.value : 'A', watch: true });
  };
}
