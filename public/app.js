'use strict';
(() => {
  const $app = document.getElementById('app');
  const $roomInfo = document.getElementById('roomInfo');
  const $toast = document.getElementById('toast');
  const KEY = 'gemauction.session';
  // Storage can be missing or throw (e.g. in sandboxed frames): fall back to memory.
  const store = (() => {
    try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; } catch {
      const m = new Map();
      return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
    }
  })();
  const setUrl = (u) => { try { history.replaceState(null, '', u); } catch {} };
  // confirm() is unavailable in some frames: ask for a second click instead.
  function confirmClick(btn, fn, label = 'Click again to confirm') {
    if (btn.dataset.armed) return fn();
    const old = btn.textContent;
    btn.dataset.armed = '1';
    btn.textContent = label;
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = old; } }, 3000);
  }

  let session = JSON.parse(store.getItem(KEY) || 'null'); // { code, token, playerId }
  let view = null;
  let es = null;
  let bidDraft = '';
  let bidDraftRound = -1;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Gems differ by shape as well as colour (colour-blind players, grayscale):
  // blue = round, green = square (emerald cut), pink = heart, purple = triangle,
  // yellow = diamond. Drawn once as SVG symbols and referenced with <use>.
  const GEM_SHAPES = {
    blue: ['M12 2.2a9.8 9.8 0 1 0 0 19.6a9.8 9.8 0 1 0 0-19.6z', 'M12 5.6a6.4 6.4 0 0 0-6.1 4.5h12.2A6.4 6.4 0 0 0 12 5.6z'],
    green: ['M6.6 2.8h10.8l3.8 3.8v10.8l-3.8 3.8H6.6l-3.8-3.8V6.6z', 'M7.7 6.2h8.6l1.4 1.4v3.1H6.3V7.6z'],
    pink: ['M12 21.2 3.5 12.8C1 10.3 1.3 6.3 4.2 4.6c2.4-1.4 5.5-.8 7.8 1.9 2.3-2.7 5.4-3.3 7.8-1.9 2.9 1.7 3.2 5.7.7 8.2z', 'M5.3 6.6c1.6-.9 3.7-.5 5.2 1.3L12 9.6l1.5-1.7c1.5-1.8 3.6-2.2 5.2-1.3.9.5 1.4 1.4 1.5 2.4H3.8c.1-1 .6-1.9 1.5-2.4z'],
    purple: ['M12 1.8 23 21.2H1z', 'M12 7.4 7.2 15.6h9.6z'],
    yellow: ['M12 1 23 12 12 23 1 12z', 'M12 5.2 5.2 12h13.6z'],
  };
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${Object.entries(GEM_SHAPES).map(([g, [d, hi]]) => `
    <symbol id="gem-${g}" viewBox="0 0 24 24"><path d="${d}" fill="currentColor" stroke="rgba(20,14,4,.55)" stroke-width="1.3" stroke-linejoin="round"/><path d="${hi}" fill="#fff" opacity=".42"/><path d="${d}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".7" stroke-linejoin="round" transform="translate(12 12) scale(.8) translate(-12 -12)"/></symbol>`).join('')}</defs></svg>`);
  const gem = (g, cls = '') => (g
    ? `<svg class="gem ${g} ${cls}" viewBox="0 0 24 24" role="img" aria-label="${g} gem"><title>${g}</title><use href="#gem-${g}"/></svg>`
    : `<span class="gem empty ${cls}"></span>`);
  const ic = (p, fill = false) => `<svg class="ic" viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ICON = {
    lock: ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    device: ic('<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>'),
    history: ic('<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
    help: ic('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.8-2.5 2.2-2.5 4M12 17.2v.1"/>'),
    speed: ic('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
    close: ic('<path d="M6 6l12 12M18 6 6 18"/>'),
    crown: ic('<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>', true),
    copy: ic('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
    exit: ic('<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>'),
    bot: ic('<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9.5 13v.5M14.5 13v.5"/>'),
    arrow: ic('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    down: ic('<path d="M12 4v16M6 14l6 6 6-6"/>'),
    eye: ic('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    star: ic('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>', true),
    left: ic('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
    play: ic('<path d="M7 4.5v15l12.5-7.5z"/>', true),
    grip: ic('<circle cx="9" cy="6" r=".9"/><circle cx="15" cy="6" r=".9"/><circle cx="9" cy="12" r=".9"/><circle cx="15" cy="12" r=".9"/><circle cx="9" cy="18" r=".9"/><circle cx="15" cy="18" r=".9"/>', true),
  };
  // A key hint on a control (keys.js). Shown only where there is a keyboard
  // and a mouse; screen readers get aria-keyshortcuts instead.
  const keycap = (k) => `<kbd class="keycap hint" aria-hidden="true">${esc(k)}</kbd>`;
  // Names: bots are seated as "Ada (bot)"; show the name and a separate bot tag.
  const isBotName = (n) => / \(bot\)$/.test(n);
  const displayName = (n) => String(n).replace(/ \(bot\)$/, '');
  const initial = (n) => (displayName(n).trim()[0] || '?').toUpperCase();
  const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const lotPhrase = (lot) => (lot.kind === 'treasure'
    ? `the treasure (${lot.effectiveGems ?? lot.gems} gem${(lot.effectiveGems ?? lot.gems) > 1 ? 's' : ''})`
    : lot.kind === 'loan' ? `the loan of ${lot.amount}` : `the investment (+${lot.amount})`);
  const MAX_CHART = Math.max(...Object.values(window.GemConfig.VALUE_CHARTS).flatMap((c) => c.values));
  // Charts give a value for 0 to 5 revealed. All six of a colour revealed means
  // every one of them was in a hand: nobody holds that colour, so it has no
  // value (null) rather than the chart's last number.
  const PER_TYPE = window.GemConfig.PER_TYPE;
  const valueAt = (vals, n) => (n >= PER_TYPE ? null : vals[Math.min(n, vals.length - 1)]);
  const NONE_HELD = 'none held';
  const bars = (vals) => `<span class="bars" aria-hidden="true">${vals.map((v) => `<i style="height:${Math.max(6, (v / MAX_CHART) * 100)}%"></i>`).join('')}</span>`;
  function chartPicker(charts, selected, name, editable) {
    return `<div class="chart-picker" role="radiogroup" aria-label="Value chart">${Object.entries(charts).map(([id, c]) => `
      <label class="chart-opt ${selected === id ? 'on' : ''} ${editable ? '' : 'readonly'}" title="${esc(c.name)}: ${c.values.join(', ')} coins per gem with 0 to ${c.values.length - 1} revealed">
        ${editable ? `<input type="radio" name="${name}" value="${id}" ${selected === id ? 'checked' : ''}>` : ''}
        <span class="chart-name"><b>${id}</b> ${esc(c.name)}</span>
        ${bars(c.values)}
        <span class="chart-nums">${c.values.join(' ')}</span>
      </label>`).join('')}</div>`;
  }
  // Chart pickers: the highlight follows the chart you pick.
  document.addEventListener('change', (e) => {
    const picker = e.target.closest && e.target.closest('.chart-picker');
    if (picker) picker.querySelectorAll('.chart-opt').forEach((o) => o.classList.toggle('on', o.contains(e.target)));
  });
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  function toast(msg, kind = 'err') {
    $toast.textContent = msg;
    $toast.className = `toast ${kind}`;
    if (kind === 'err') {
      document.querySelectorAll('#app .sent').forEach((e) => e.classList.remove('sent'));
      if (pendingMove) { pendingMove = null; if (shown && shown.game) redraw(); }
    }
    clearTimeout(toast.t);
    toast.t = setTimeout(() => $toast.classList.add('hidden'), 3500);
  }

  // While the server restarts (a deploy), requests fail for a few seconds:
  // keep retrying those instead of giving up.
  async function post(url, body) {
    for (let i = 0; ; i++) {
      let r = null;
      try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch {}
      if (r && ![502, 503, 504].includes(r.status)) {
        if (netStatus === RECONNECTING) setStatus('');
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Request failed');
        return data;
      }
      if (i >= 30) throw new Error('Cannot reach the server. Check your connection.');
      setStatus(RECONNECTING);
      await new Promise((res) => setTimeout(res, 1000));
    }
  }
  const RECONNECTING = 'Reconnecting to the server…';
  const act = (action) => (local ? localAct(action) : request('act', action));
  const postAct = (action) => post(`/api/room/${session.code}/action`, { token: session.token, action }).catch((e) => toast(e.message));
  const lobby = (op, extra = {}) => request('lobby', { op, ...extra });

  // ---------- play on this device (pass-and-play) ----------
  // The rules engine runs in the browser. Secret moves (bids, hand reveals,
  // rock-paper-scissors) happen behind a "pass the device to …" screen; while
  // only bots are thinking the table is shown with every hand hidden.
  const STATIC = !!window.GEM_STATIC;
  const Engine = window.GemEngine;
  const Bots = window.GemBots;
  // Bot levels for the pickers, from the registry (src/bots/index.js).
  const botOptions = (sel) => Object.values(Bots.bots).map((b) => `<option value="${b.name}" ${b.name === sel ? 'selected' : ''}>${esc(b.label)}</option>`).join('');
  const botTag = (kind) => `<span class="tag">${esc(Bots.botFor(kind).label.toLowerCase())} bot</span>`;
  const LOCAL_KEY = 'gemauction.localgame';
  // { state, setup, humans, viewer, anchor, curtain, curtainUp, peeking, timer, trail, seen, catchup }
  // anchor: whose seat is at the bottom (the person holding the device);
  // viewer: whose secret hand is shown (null: every hand hidden);
  // curtainUp: the "pass the device" curtain currently on screen.
  let local = null;

  const isHuman = (id) => local.humans.includes(id);
  const pname = (id) => local.state.players.find((p) => p.id === id).name;

  function startLocal(setup) {
    const seats = setup.names.map((n, i) => ({ id: 'h' + i, name: n, isBot: false }));
    ['Ada', 'Bix', 'Cleo', 'Dorn'].slice(0, setup.bots).forEach((n, i) => seats.push({ id: 'b' + i, name: `${n} (bot)`, isBot: true }));
    for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seats[i], seats[j]] = [seats[j], seats[i]]; }
    const state = Engine.createGame(seats, { chart: setup.chart });
    const humans = seats.filter((s) => !s.isBot).map((s) => s.id);
    // everyone watches the deal together, so each person has seen version 0
    local = { state, setup, humans, viewer: null, anchor: humans[0], curtain: null, curtainUp: null, peeking: false, timer: null,
      trail: [], seen: Object.fromEntries(humans.map((id) => [id, 0])), catchup: null };
    store.setItem('gemauction.localsetup', JSON.stringify(setup));
    resetPacing(); // a new table (also after "Play again"): the deal plays out
    leaveSetupUrl();
    localStep();
  }

  function resumeLocal() {
    const saved = JSON.parse(store.getItem(LOCAL_KEY) || 'null');
    if (!saved) return;
    local = { trail: [], seen: {}, ...saved, viewer: null, curtain: null, curtainUp: null, peeking: false, timer: null, catchup: null };
    localStep();
  }

  // screen: where to land, 'main' (the home page) or 'device' (the setup, to
  // change players after a game).
  function quitLocal(screen = 'main') {
    if (local) { clearTimeout(local.timer); stopCatchUp(); }
    local = null; view = null;
    resetPacing();
    store.removeItem(LOCAL_KEY);
    goHome(screen);
  }

  function localAct(action) {
    try { Engine.applyAction(local.state, local.viewer, action); } catch (e) { toast(e.message); return; }
    local.peeking = false;
    localStep();
  }

  function saveLocal() {
    const base = { state: local.state, setup: local.setup, humans: local.humans, anchor: local.anchor };
    try { store.setItem(LOCAL_KEY, JSON.stringify({ ...base, trail: local.trail, seen: local.seen })); } catch {
      try { store.setItem(LOCAL_KEY, JSON.stringify(base)); } catch {}
    }
  }

  // ---------- catching up when you take the device ----------
  // Every state the game passes through is kept until each person at the
  // device has watched it (`seen`: the last version each one watched). When
  // someone takes the device, the table turns to their seat as they left it
  // and replays, with the usual animations, everything since.
  function record() {
    const t = local.trail;
    const s = local.state;
    // the game record only grows and views show it only once the game is over
    const { record: _record, ...rest } = s;
    if (!t.length || t[t.length - 1].version !== s.version) t.push(snap(s.phase === 'over' ? s : rest));
    pruneTrail();
  }
  function pruneTrail() {
    const t = local.trail;
    const oldest = Math.min(...local.humans.map((id) => local.seen[id] ?? 0));
    while (t.length > 1 && (t[1].version <= oldest || t.length > 150)) t.shift();
  }
  function markSeen(id, version = local.state.version) {
    if (!isHuman(id)) return;
    local.seen[id] = version;
    pruneTrail();
  }
  const trailAt = (version) => Math.max(0, local.trail.findIndex((s) => s.version === version));
  // The next state worth a step after trail[i]. A run of bids in the same
  // round lands in one step (the order people bid in is not shown live either).
  function nextFrame(i) {
    const t = local.trail;
    let j = i + 1;
    if (j >= t.length) return -1;
    const bids = (s) => s.phase === 'bidding' && s.round === t[i].round;
    if (bids(t[i])) while (j + 1 < t.length && bids(t[j]) && bids(t[j + 1])) j++;
    return j;
  }
  function stepsAfter(i) {
    let n = 0;
    for (let j = nextFrame(i); j >= 0; j = nextFrame(j)) n++;
    return n;
  }

  function catchUp() {
    const id = local.anchor;
    const from = local.seen[id] ?? 0;
    let i = 0;
    local.trail.forEach((s, k) => { if (s.version <= from) i = k; });
    if (!SPEEDS[speedName] || document.hidden || nextFrame(i) < 0) return renderLocal(false);
    local.catchup = { id, viewer: local.viewer, at: local.trail[i].version, step: 0, timer: null };
    drawCatchUp(false); // the table as you left it, from your seat
    local.catchup.timer = setTimeout(catchUpNext, 900);
  }
  function drawCatchUp(animate) {
    const r = local.catchup;
    const i = trailAt(r.at);
    const v = localView(local.trail[i], r.viewer, r.id);
    v.catchup = { step: r.step, total: r.step + stepsAfter(i) };
    return draw(v, animate);
  }
  function catchUpNext() {
    const r = local && local.catchup;
    if (!r) return;
    const j = nextFrame(trailAt(r.at));
    if (j < 0) return endCatchUp();
    r.at = local.trail[j].version;
    r.step++;
    markSeen(r.id, r.at);
    const d = drawCatchUp(true);
    r.timer = setTimeout(catchUpNext, d ? d + 300 : 0);
  }
  function stopCatchUp() {
    if (local && local.catchup) { clearTimeout(local.catchup.timer); local.catchup = null; }
  }
  // Hands over the live table (skip: without animating what is left).
  function endCatchUp(skip) {
    if (!local || !local.catchup) return;
    stopCatchUp();
    renderLocal(!skip);
  }

  function localStep() {
    const s = local.state;
    clearTimeout(local.timer);
    local.timer = null;
    record();
    saveLocal();
    if (s.phase === 'over') {
      local.viewer = null; local.curtain = null;
      store.removeItem(LOCAL_KEY);
      return renderLocal();
    }
    const waiting = Engine.waitingOn(s);
    const humansWaiting = waiting.filter(isHuman);
    if (local.humans.length === 1) {
      local.viewer = local.anchor = local.humans[0];
    } else if (local.viewer && humansWaiting.includes(local.viewer)) {
      // the person holding the device still has to act
    } else if (humansWaiting.length) {
      local.viewer = null;
      local.peeking = false;
      if (!local.curtain || !humansWaiting.includes(local.curtain.id)) local.curtain = { id: humansWaiting[0] };
    } else if (!local.peeking) {
      local.viewer = null;
      local.curtain = null;
    }
    renderLocal();
    const botId = waiting.find((id) => !isHuman(id));
    if (botId) {
      const delay = (s.phase === 'bidding' ? 300 + Math.random() * 500 : 900 + Math.random() * 700) + lag();
      local.timer = setTimeout(() => {
        const a = Bots.decideFor(s, botId, local.setup.botLevel);
        if (a) Engine.applyAction(s, botId, a);
        localStep();
      }, delay);
    }
  }

  let curtainTimer = null;
  let curtainAt = 0; // when the pass-the-device screen last appeared (see the keyboard section)
  function localView(state, viewer, anchor) {
    const g = Engine.viewFor(state, viewer);
    g.me = anchor;
    return {
      code: null, local: true, private: !!viewer, hostId: anchor, me: anchor,
      seats: state.players.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot, bot: p.isBot ? Bots.known(local.setup.botLevel) : null, online: true })),
      game: g,
    };
  }

  function renderLocal(animate = true) {
    if (local.catchup) return; // a catch-up is playing; it ends on the live table
    view = localView(local.state, local.viewer, local.anchor);
    const g = view.game;
    const c = local.curtain;
    // Behind a curtain that is already up nobody watches the table: update it
    // without animating; whoever takes the device next catches up on it.
    const covered = !!c && !!local.curtainUp;
    const d = draw(view, animate && !covered);
    if (!covered) markSeen(local.anchor);
    clearTimeout(curtainTimer);
    if (!c) { local.curtainUp = null; return; }
    const put = () => {
      if (!local || local.curtain !== c || local.catchup) return;
      local.curtainUp = c;
      $app.insertAdjacentHTML('beforeend', curtainHtml(g, c));
      curtainAt = performance.now();
      const go = document.getElementById('curtainGo');
      if (go) go.onclick = () => {
        local.viewer = local.anchor = c.id;
        local.peeking = !!c.peek;
        local.curtain = local.curtainUp = null;
        catchUp();
      };
      const cancel = document.getElementById('curtainCancel');
      // cancelling a peek: back to whoever must act now, else to the table
      if (cancel) cancel.onclick = () => {
        const next = Engine.waitingOn(local.state).find(isHuman);
        if (next) { local.curtain = { id: next }; renderLocal(); return; }
        local.curtain = local.curtainUp = null;
        catchUp();
      };
    };
    // let the table finish showing what just happened before hiding it
    if (d) curtainTimer = setTimeout(put, d + 400); else put();
  }

  function curtainHtml(g, c) {
    const name = esc(displayName(pname(c.id)));
    const la = g.lastAuction;
    const who = (id) => esc(displayName(pname(id)));
    let task = '';
    if (c.peek) task = 'Look at your hand.';
    else if (g.phase === 'bidding') task = `Your bid on ${lotPhrase(g.lot)}.`;
    else if (g.phase === 'reveal') task = 'You won. Reveal a gem from your hand.';
    else if (g.phase === 'rps') task = 'Tie: rock, paper, scissors.';
    let recap = '';
    if (g.phase === 'rps' && g.revealedBids) {
      recap = `<div class="recap"><div class="eyebrow">Bids</div><div>${Object.entries(g.revealedBids).map(([id, b]) => `${who(id)} <b class="num">${b}</b>`).join(' · ')}</div></div>`;
    } else if (la && !c.peek && la.round >= g.round - 1) {
      recap = `<div class="recap"><div class="eyebrow">${la.round === g.round ? 'This round' : 'Last round'}</div>
        <div>${who(la.winner)} won ${lotPhrase(la.lot)} for <b class="num">${la.bid}</b>${la.taken.length ? ` ${la.taken.map((x) => gem(x)).join('')}` : ''}${la.revealed ? ` · revealed ${gem(la.revealed)}` : ''}</div>
        <div class="muted small">Bids: ${Object.entries(la.bids).map(([id, b]) => `${who(id)} ${b}`).join(' · ')}</div></div>`;
    }
    return `<div class="curtain" role="dialog" aria-modal="true" aria-label="Pass the device"><div class="curtain-card">
      <div class="curtain-lock" aria-hidden="true">${ICON.lock}</div>
      <div class="eyebrow">Pass the device to</div>
      <div class="curtain-name">${name}</div>
      ${recap}
      <p class="curtain-task">${task}</p>
      <button class="primary big" id="curtainGo" aria-keyshortcuts="Enter Space">I'm ${name}, show my cards${keycap('↵')}</button>
      ${c.peek ? '<button class="ghost" id="curtainCancel">Cancel</button>' : ''}
    </div></div>`;
  }

  const humanRow = (n, i) => `<div class="row"><input class="hname" maxlength="16" placeholder="Player ${i + 1}" value="${esc(n)}" aria-label="Player ${i + 1} name">${i > 0 ? '<button class="small ghost rm" aria-label="Remove this person">×</button>' : ''}</div>`;

  function renderLocalSetup() {
    const charts = window.GemConfig.VALUE_CHARTS;
    // First time here: the name typed on the home page is player 1.
    const saved = JSON.parse(store.getItem('gemauction.localsetup') || 'null') || { names: [store.getItem('gemauction.name') || '', ''], bots: 2, chart: 'A' };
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
    const saved = JSON.parse(store.getItem('gemauction.localsetup') || 'null') || { bots: 2 };
    const $h = document.getElementById('humans');
    const $bots = document.getElementById('bots');
    const names = () => [...$h.querySelectorAll('.hname')].map((i, k) => i.value.trim() || `Player ${k + 1}`);
    const sync = () => {
      const h = $h.querySelectorAll('.hname').length;
      const cur = Number($bots.value || saved.bots);
      const min = Math.max(0, 3 - h), max = 5 - h;
      $bots.innerHTML = Array.from({ length: max - min + 1 }, (_, i) => min + i).map((b) => `<option ${b === Math.min(max, Math.max(min, cur)) ? 'selected' : ''}>${b}</option>`).join('');
      document.getElementById('total').textContent = `${h + Number($bots.value)} players`;
      document.getElementById('addHuman').disabled = h >= 5;
      $h.querySelectorAll('.rm').forEach((b) => (b.onclick = () => { b.parentElement.remove(); sync(); }));
    };
    $bots.onchange = sync;
    document.getElementById('addHuman').onclick = () => {
      const k = $h.querySelectorAll('.hname').length;
      $h.insertAdjacentHTML('beforeend', humanRow('', k));
      sync();
      $h.lastElementChild.querySelector('input').focus();
    };
    sync();
    const chart = () => (document.querySelector('input[name=lchart]:checked') || { value: 'A' }).value;
    document.getElementById('startLocal').onclick = () => startLocal({ names: names(), bots: Number($bots.value), botLevel: document.getElementById('botLevel').value, chart: chart() });
  }

  // ---------- online play without a server (peer to peer, WebRTC) ----------
  // One browser hosts: it runs the room (rules, bots) and sends every guest only
  // their own view. Guests send requests. A public PeerJS broker is used only to
  // find each other; game data goes directly between the browsers.
  const Room = window.GemRoom;
  const PEER_PREFIX = 'gemauction-v1-';
  const peerOpts = (() => {
    const p = new URLSearchParams(location.search).get('peer'); // dev: ?peer=localhost:9000
    if (!p) return { debug: 0 };
    const [host, port] = p.split(':');
    return { host, port: Number(port || 9000), path: '/', secure: false, debug: 0 };
  })();
  const clientId = store.getItem('gemauction.clientId') || (() => {
    const id = 'p-' + Math.random().toString(36).slice(2, 12);
    store.setItem('gemauction.clientId', id);
    return id;
  })();
  const HOST_KEY = 'gemauction.hostroom';
  let net = null; // host: { role, room, peer, conns, timer, opened } · guest: { role, peer, conn, retry }
  let netStatus = '';
  const $netbar = document.createElement('div');
  $netbar.className = 'netbar hidden';
  document.body.appendChild($netbar);
  function setStatus(s) {
    netStatus = s;
    $netbar.textContent = s;
    $netbar.classList.toggle('hidden', !s);
  }
  const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
  const inviteLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

  function hostRoom(name) {
    try {
      const room = Room.createRoom(newCode(), { id: clientId, name });
      saveSession({ mode: 'host', code: room.code, playerId: clientId });
      if (IN_ARTIFACT) openHostRoom(room); else openHost(room);
    } catch (e) { toast(e.message); }
  }

  function openHost(room) {
    closeNet();
    net = { role: 'host', room, peer: null, conns: new Map(), timer: null, opened: false };
    const me = net;
    setStatus('Opening the room…');
    const start = () => {
      if (net !== me) return;
      const peer = new Peer(PEER_PREFIX + me.room.code, peerOpts);
      me.peer = peer;
      peer.on('open', () => { me.opened = true; setStatus(''); });
      peer.on('connection', (conn) => {
        conn.on('data', (msg) => net === me && hostHandle(conn, msg));
        conn.on('close', () => {
          if (net !== me) return;
          for (const [id, c] of me.conns) if (c === conn) me.conns.delete(id);
          hostBroadcast();
        });
        conn.on('error', () => {});
      });
      peer.on('disconnected', () => {
        if (net !== me || peer.destroyed) return;
        setStatus('Reconnecting…');
        setTimeout(() => net === me && !peer.destroyed && peer.reconnect(), 1500);
      });
      peer.on('error', (e) => {
        if (net !== me) return;
        if (e.type === 'unavailable-id') {
          peer.destroy();
          if (!me.opened && !me.room.game && me.room.seats.length === 1) {
            me.room.code = newCode(); // code collision on a brand-new room
            saveSession({ ...session, code: me.room.code });
            start();
          } else {
            setStatus('Reopening the room…'); // the old connection is still being released
            setTimeout(start, 3000);
          }
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
          setStatus('Connection problem, retrying…');
          setTimeout(() => { if (net === me && peer.disconnected && !peer.destroyed) peer.reconnect(); }, 3000);
        } else console.warn('peer error', e.type, e);
      });
    };
    start();
    hostBroadcast();
  }

  function hostHandle(conn, msg) {
    const r = net.room;
    try {
      if (msg.t === 'hello') {
        const seat = Room.join(r, { id: String(msg.id), name: msg.name });
        const old = net.conns.get(seat.id);
        if (old && old !== conn) old.close();
        net.conns.set(seat.id, conn);
        conn.gemId = seat.id;
      } else {
        const id = conn.gemId;
        if (!id) throw new Room.RoomError('Not joined.');
        if (msg.t === 'lobby') Room.lobbyOp(r, id, msg.body || {});
        else if (msg.t === 'act') Room.act(r, id, msg.action);
        else if (msg.t === 'rematch') Room.rematch(r, id);
        if (msg.t === 'lobby' && msg.body && msg.body.op === 'leave') { conn.send({ t: 'left' }); net.conns.delete(id); }
      }
    } catch (e) {
      conn.send({ t: 'error', msg: e.message, fatal: msg.t === 'hello' });
      if (!(e instanceof Room.RoomError)) console.error(e);
    }
    hostBroadcast();
  }

  function hostRequest(t, body) {
    try {
      if (t === 'lobby') Room.lobbyOp(net.room, clientId, body);
      else if (t === 'act') Room.act(net.room, clientId, body);
      else Room.rematch(net.room, clientId);
    } catch (e) { toast(e.message); }
    hostBroadcast();
  }

  function hostBroadcast() {
    const me = net;
    const r = me.room;
    for (const [id, c] of me.conns) {
      if (!r.seats.some((s) => s.id === id)) { try { c.send({ t: 'kicked' }); } catch {} me.conns.delete(id); }
    }
    const online = [clientId, ...me.conns.keys()];
    for (const [id, c] of me.conns) if (c.open) c.send({ t: 'view', view: Room.view(r, id, online) });
    store.setItem(HOST_KEY, JSON.stringify(r));
    view = Room.view(r, clientId, online);
    render();
    const botId = !me.timer && Room.nextBot(r);
    if (botId) {
      const delay = (r.game.phase === 'bidding' ? 400 + Math.random() * 600 : 900 + Math.random() * 700) + lag();
      me.timer = setTimeout(() => {
        me.timer = null;
        if (net !== me) return;
        const b = Room.nextBot(me.room);
        if (b) { try { Room.botMove(me.room, b); } catch (e) { console.error(e); } }
        hostBroadcast();
      }, delay);
    }
  }

  function joinRoom(code, name) {
    code = String(code || '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return toast('Enter the 4-letter room code.');
    if (!String(name || '').trim()) return toast('Enter a name.');
    saveSession({ mode: 'guest', code, playerId: clientId, name: name.trim() });
    if (IN_ARTIFACT) openGuestRoom(); else openGuest();
  }

  function openGuest() {
    closeNet();
    const s = session;
    const me = { role: 'guest', peer: null, conn: null, retry: null };
    net = me;
    setStatus('Connecting to the host…');
    const peer = new Peer(peerOpts);
    me.peer = peer;
    const connect = () => {
      if (net !== me || peer.destroyed) return;
      clearTimeout(me.retry);
      const conn = peer.connect(PEER_PREFIX + s.code, { reliable: true });
      me.conn = conn;
      conn.on('open', () => { setStatus(''); conn.send({ t: 'hello', id: clientId, name: s.name }); });
      conn.on('data', (msg) => net === me && guestHandle(msg));
      conn.on('close', () => {
        if (net !== me || me.conn !== conn) return;
        setStatus('Lost the host, reconnecting…');
        me.retry = setTimeout(connect, 2000);
      });
    };
    peer.on('open', connect);
    peer.on('disconnected', () => setTimeout(() => net === me && !peer.destroyed && peer.reconnect(), 1500));
    peer.on('error', (e) => {
      if (net !== me) return;
      if (e.type === 'peer-unavailable') {
        if (!view) return leaveNet('Room not found. Check the code; the host must keep the game open.');
        setStatus('Host unreachable, retrying…');
        me.retry = setTimeout(connect, 3000);
      } else {
        setStatus('Connection problem, retrying…');
        me.retry = setTimeout(() => (peer.disconnected ? peer.reconnect() : connect()), 3000);
      }
    });
  }

  function guestHandle(msg) {
    if (msg.t === 'view') { view = msg.view; setStatus(''); render(); }
    else if (msg.t === 'error') { toast(msg.msg); if (msg.fatal) leaveNet(); }
    else if (msg.t === 'kicked') leaveNet('You were removed from the room.');
    else if (msg.t === 'left') leaveNet();
  }

  function guestSend(t, payload) {
    if (!net || !net.conn || !net.conn.open) return toast('Not connected to the host yet.');
    net.conn.send({ t, ...payload });
  }

  function closeNet() {
    if (!net) return;
    clearTimeout(net.timer);
    clearTimeout(net.retry);
    clearInterval(net.retry);
    try { if (net.peer) net.peer.destroy(); } catch {}
    try { if (net.rt) net.rt.leave(); } catch {}
    net = null;
  }

  function leaveNet(msg) {
    const wasHost = session && session.mode === 'host';
    closeNet();
    if (wasHost) store.removeItem(HOST_KEY);
    view = null;
    saveSession(null);
    setStatus('');
    setUrl(location.pathname);
    if (msg) toast(msg);
    render();
  }

  // Requests from this page, routed to wherever the room lives.
  function request(t, payload) {
    if (session && session.mode === 'host') return hostRequest(t, payload);
    if (session && session.mode === 'guest') return guestSend(t, t === 'lobby' ? { body: payload } : t === 'act' ? { action: payload } : {});
    if (t === 'act') return postAct(payload);
    if (t === 'lobby') return post(`/api/room/${session.code}/lobby`, { token: session.token, ...payload }).catch((e) => toast(e.message));
    return post(`/api/room/${session.code}/rematch`, { token: session.token }).catch((e) => toast(e.message));
  }

  // ---------- online play inside a Claude artifact (`room` capability) ----------
  // Artifact pages can't open WebRTC or WebSockets, but the platform relays
  // messages between everyone who has the page open. Same host-runs-the-room
  // model as above; messages are chunked (4 KiB limit) and guests re-sync
  // every few seconds because relayed messages can drop.
  const IN_ARTIFACT = !!(window.claude && typeof window.claude.use === 'function');
  let roomApiP = null;
  const getRoomApi = () => (roomApiP = roomApiP || window.claude.use('room').catch(() => null));
  const roomName = (code) => 'gem-' + code.toLowerCase();
  const CHUNK = 1800;

  function chunkSend(r, topic, obj, to) {
    const s = JSON.stringify(obj);
    const id = Math.random().toString(36).slice(2, 9);
    const n = Math.max(1, Math.ceil(s.length / CHUNK));
    for (let i = 0; i < n; i++) r.emit(topic, { to, id, i, n, p: s.slice(i * CHUNK, (i + 1) * CHUNK) }).catch(() => {});
  }
  function chunkReceiver() {
    const parts = new Map();
    return (d) => {
      if (!d || typeof d.id !== 'string' || typeof d.p !== 'string' || !(d.n >= 1 && d.n <= 64)) return null;
      let e = parts.get(d.id);
      if (!e) {
        e = { n: d.n, got: 0, p: [] };
        parts.set(d.id, e);
        if (parts.size > 40) parts.delete(parts.keys().next().value);
      }
      if (e.p[d.i] === undefined) { e.p[d.i] = d.p; e.got++; }
      if (e.got < e.n) return null;
      parts.delete(d.id);
      try { return JSON.parse(e.p.join('')); } catch { return null; }
    };
  }

  async function openHostRoom(room) {
    closeNet();
    const me = { role: 'host', room, peer: null, conns: new Map(), timer: null, opened: false, rt: null, byPeer: new Map() };
    net = me;
    setStatus('Opening the room…');
    hostBroadcast();
    const api = await getRoomApi();
    if (net !== me) return;
    if (!api) return leaveNet('Online play is not available in this view. Try "Play on this device".');
    let r;
    try { r = await api.join(roomName(room.code)); } catch (e) { return leaveNet(`Could not open the room (${e.code || e.message}).`); }
    if (net !== me) { r.leave(); return; }
    me.rt = r;
    me.opened = true;
    setStatus('');
    r.on('req', (msg) => {
      if (net !== me || msg.sameTab) return;
      const d = msg.data || {};
      const from = String(d.from || '');
      if (!from) return;
      let conn = me.byPeer.get(msg.peer);
      if (!conn) {
        conn = { open: true, gemId: null, send: (m) => chunkSend(r, 'view', m, conn.gemId || from), close() { conn.open = false; } };
        me.byPeer.set(msg.peer, conn);
      }
      if (d.t === 'sync') {
        if (conn.gemId) conn.send({ t: 'view', view: Room.view(me.room, conn.gemId, [clientId, ...me.conns.keys()]) });
        else conn.send({ t: 'error', msg: 'Rejoining…' });
        return;
      }
      hostHandle(conn, { ...d, id: from });
    });
    r.onPeers((ch) => {
      if (net !== me || !ch.left.length) return;
      for (const p of ch.left) {
        const c = me.byPeer.get(p.peer);
        if (c && c.gemId && me.conns.get(c.gemId) === c) me.conns.delete(c.gemId);
        me.byPeer.delete(p.peer);
      }
      hostBroadcast();
    });
  }

  async function openGuestRoom() {
    closeNet();
    const s = session;
    const me = { role: 'guest', rt: null, conn: null, retry: null, gotAny: false };
    net = me;
    setStatus('Connecting to the host…');
    const api = await getRoomApi();
    if (net !== me) return;
    if (!api) return leaveNet('Online play is not available in this view.');
    let r;
    try { r = await api.join(roomName(s.code)); } catch (e) { return leaveNet(`Could not join (${e.code || e.message}).`); }
    if (net !== me) { r.leave(); return; }
    me.rt = r;
    const recv = chunkReceiver();
    r.on('view', (msg) => {
      if (net !== me || !msg.data || msg.data.to !== clientId) return;
      const obj = recv(msg.data);
      if (!obj) return;
      if (obj.t === 'view') me.gotAny = true;
      if (obj.t === 'error' && obj.msg === 'Rejoining…') return hello();
      guestHandle(obj);
    });
    me.conn = {
      open: true,
      send: (m) => r.emit('req', { ...m, from: clientId }).catch((e) => toast(e && e.code === 'not_permitted'
        ? 'The owner must share this page with you as a Contributor or Editor.' : 'Could not reach the host.')),
    };
    const hello = () => me.conn.send({ t: 'hello', id: clientId, name: s.name });
    hello();
    me.retry = setInterval(() => {
      if (net !== me) return;
      if (!me.gotAny) hello(); else me.conn.send({ t: 'sync' });
    }, 3000);
    setTimeout(() => { if (net === me && !me.gotAny) setStatus(`No host answering for ${s.code} yet. Is the host's page open?`); }, 9000);
  }

  function saveSession(s) {
    session = s;
    if (s) store.setItem(KEY, JSON.stringify(s)); else store.removeItem(KEY);
  }

  let retryTimer = null;
  let firstBuild = null;
  function connect() {
    clearTimeout(retryTimer);
    if (es) es.close();
    const s = session;
    const src = new EventSource(`/api/room/${s.code}/stream?token=${encodeURIComponent(s.token)}`);
    es = src;
    src.onopen = () => { connect.delay = 1000; if (netStatus === RECONNECTING) setStatus(''); };
    src.onmessage = (e) => {
      view = JSON.parse(e.data);
      noticeBuild(view.build);
      render();
    };
    src.onerror = async () => {
      if (es !== src || session !== s) return;
      setStatus(RECONNECTING);
      // still CONNECTING: the browser retries by itself
      if (src.readyState !== EventSource.CLOSED) return;
      // closed for good: leave only if the server says the room or seat is gone;
      // otherwise (server restarting, network down) keep trying
      const r = await fetch(`/api/room/${s.code}/check?token=${encodeURIComponent(s.token)}`).catch(() => null);
      if (es !== src || session !== s) return;
      if (r && (r.status === 404 || r.status === 403)) { setStatus(''); return leaveLocal('That room is no longer available.'); }
      connect.delay = Math.min((connect.delay || 1000) * 1.5, 8000);
      retryTimer = setTimeout(connect, connect.delay);
    };
  }

  // After a deploy the server runs newer code than this page: offer a reload
  // (the game itself is kept on the server, so nothing is lost).
  function noticeBuild(build) {
    if (!build) return;
    if (!firstBuild) { firstBuild = build; return; }
    if (build === firstBuild || document.getElementById('updateBar')) return;
    document.body.insertAdjacentHTML('beforeend', '<div class="updatebar" id="updateBar">The game was updated. <button class="small primary" id="updateReload">Reload</button> <button class="small" id="updateLater">Later</button></div>');
    document.getElementById('updateReload').onclick = () => location.reload();
    document.getElementById('updateLater').onclick = () => document.getElementById('updateBar').remove();
  }

  function leaveLocal(msg) {
    if (es) es.close();
    clearTimeout(retryTimer);
    es = null; view = null;
    saveSession(null);
    setUrl('/');
    if (msg) toast(msg);
    render();
  }

  // ---------- screens ----------

  // Shared "how to play" steps, illustrated with the real card components
  // (home page and the rules sheet).
  function howSteps() {
    const slot = (v, cls = '') => `<div class="vslot ${cls}" data-v="${v}"></div>`;
    const steps = [
      [`<div class="ill ill-lots">${lotCard({ kind: 'treasure', gems: 2, effectiveGems: 2 }, 'sm')}${lotCard({ kind: 'loan', amount: 10 }, 'sm')}${lotCard({ kind: 'invest', amount: 5 }, 'sm')}</div>`,
        'Auction',
        'Each round one card is auctioned: a <b>treasure</b> (1–2 gems from the offer), a <b>loan</b> or an <b>investment</b>.'],
      ['<div class="ill ill-bids"><div class="token down">✓</div><div class="token wait"><i></i><i></i><i></i></div><div class="token up won">7</div></div>',
        'Sealed bids',
        'Everyone bids at once in secret. The highest bid wins and pays.'],
      [`<div class="ill ill-reveal">${gemCard('pink', 'sm')}<span class="ill-arrow">${ICON.arrow}</span><div class="vcells mini"><div class="pcard vslot filled" data-v="4">${gem('pink')}</div><div class="pcard vslot filled cur" data-v="8">${gem('pink')}</div>${slot(12, 'next')}${slot(16)}</div></div>`,
        'Reveal',
        'The winner reveals a gem from their secret hand. Each revealed gem raises (or lowers) what that colour is worth.'],
      [`<div class="ill ill-score">${coins(52, 'big')}</div>`,
        'Scoring',
        'When the last gem is won, hands are revealed. Coins + gem values + missions + investments − loans. Most wins.'],
    ];
    return `<ol class="howsteps">${steps.map(([ill, title, text], i) => `<li class="howstep">${ill}<h3><span class="step-no">${i + 1}</span>${title}</h3><p>${text}</p></li>`).join('')}</ol>`;
  }

  function rulesModal() {
    return `<div class="modal" id="rulesModal" role="dialog" aria-modal="true" aria-labelledby="rulesTitle"><div class="modal-card wide rules-card">
      <div class="modal-head"><h2 id="rulesTitle">How to play</h2><button class="icon ghost" id="closeRules" aria-label="Close">${ICON.close}</button></div>
      ${howSteps()}
      <div class="rules-more">
        <section><h3>Hand and collection</h3><p><b>Hand</b> (secret): you reveal one gem each time you win, the rest at the end. Hand gems set values but don’t score. <b>Collection</b>: gems you won; they score.</p></section>
        <section><h3>Values</h3><p>Each colour has a track. A revealed gem moves it one step; the number under the last filled step is the value per gem. The chart picked in the lobby sets the numbers.</p></section>
        <section><h3>Missions</h3><p>The first player whose collection holds the gems on a mission takes it and scores its reward at the end.</p></section>
        <section><h3>Loans and investments</h3><p><b>Loan:</b> you get the loan minus your bid now and repay the loan at the end. You may bid up to your coins + the loan. <b>Investment:</b> your bid is locked on the card and returned at the end with the bonus.</p></section>
        <section><h3>Ties</h3><p>Round 1: rock-paper-scissors. Later: the tied player closest clockwise after the previous winner.</p></section>
        <section><h3>Setup</h3><p>3 players: 35 coins, 5 gems in hand. 4 players: 25 and 4. 5 players: 20 and 3.</p></section>
      </div>
      <p class="keys-note kb-only">Playing with a keyboard? Press <kbd class="keycap">?</kbd> during a game for the shortcuts.</p>
      <div class="row end"><button class="primary" id="closeRules2">Got it</button></div>
    </div></div>`;
  }
  let rulesOpen = false;
  function wireRules() {
    const open = () => {
      rulesOpen = true;
      if (!document.getElementById('rulesModal')) $app.insertAdjacentHTML('beforeend', rulesModal());
      wireRules();
      const c = document.getElementById('closeRules');
      if (c) c.focus();
    };
    const close = () => { rulesOpen = false; const m = document.getElementById('rulesModal'); if (m) m.remove(); };
    ['rulesBtn', 'rulesBtn2', 'rulesBtn3'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = open; });
    ['closeRules', 'closeRules2'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = close; });
    const m = document.getElementById('rulesModal');
    if (m) m.onclick = (e) => { if (e.target === m) close(); };
  }

  // Leaving an online game: mid-game a bot takes your seat; a peer-to-peer
  // host closes the room. The confirm click survives table redraws.
  let leaveArmedUntil = 0;
  const leaveArmed = () => Date.now() < leaveArmedUntil;
  async function leaveGame() {
    leaveArmedUntil = 0;
    if (session.mode === 'host') return leaveNet();
    if (session.mode === 'guest') { lobby('leave'); setTimeout(() => leaveNet(), 300); return; }
    await lobby('leave');
    leaveLocal();
  }

  // ---------- home ----------
  // One path through the page: your name, then New game, which opens a room
  // where you invite friends or add bots (the lobby). Joining with a code is
  // the quiet second option. Playing on one shared device has its own setup
  // screen (#device, so the browser's Back button returns home), and an
  // unfinished game on this device comes first when there is one.
  const DEVICE_HASH = '#device';
  let homeScreen = location.hash === DEVICE_HASH ? 'device' : 'main';
  const urlWithoutHash = () => location.href.split('#')[0];
  function goHome(screen) {
    if (screen !== homeScreen) {
      try {
        if (screen === 'device') history.pushState({ home: 'device' }, '', DEVICE_HASH);
        else if (history.state && history.state.home === 'device') history.back();
        else history.replaceState(null, '', urlWithoutHash());
      } catch {}
      homeScreen = screen;
    }
    render();
  }
  // Starting a game from the setup screen: a refresh or a later quit lands on
  // the home page, not the setup.
  function leaveSetupUrl() {
    if (homeScreen === 'main') return;
    homeScreen = 'main';
    try { history.replaceState(null, '', urlWithoutHash()); } catch {}
  }
  window.addEventListener('popstate', () => {
    const screen = location.hash === DEVICE_HASH ? 'device' : 'main';
    if (screen === homeScreen) return;
    homeScreen = screen;
    if (!session && !local) render();
  });

  const heroGems = () => `<div class="hero-gems" aria-hidden="true">${['blue', 'green', 'pink', 'purple', 'yellow'].map((g, i) => gemCard(g, 'hero', `style="--i:${i - 2}"`)).join('')}</div>`;
  const rulesTool = () => `<div class="tools"><button class="small ghost icon" id="rulesBtn" aria-label="How to play">${ICON.help}<span class="lbl">How to play</span></button></div>`;

  // The unfinished pass-and-play game saved on this device, in a few words.
  function savedLocalGame() {
    let saved = null;
    try { saved = JSON.parse(store.getItem(LOCAL_KEY) || 'null'); } catch {}
    const ps = saved && saved.state && saved.state.players;
    if (!Array.isArray(ps) || saved.state.phase === 'over') return null;
    const bots = ps.filter((p) => p.isBot).length;
    const who = list([...ps.filter((p) => !p.isBot).map((p) => esc(displayName(p.name))), ...(bots ? [`${bots} bot${bots > 1 ? 's' : ''}`] : [])]);
    return { who, round: saved.state.round || 0 };
  }

  function renderHome() {
    document.title = 'Gem Auction';
    $roomInfo.innerHTML = rulesTool();
    const preset = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
    if (/^[A-Z]{4}$/.test(preset)) return renderInvite(preset);
    if (homeScreen === 'device') return renderDeviceSetup();
    const savedName = store.getItem('gemauction.name') || '';
    const resume = savedLocalGame();
    const next = IN_ARTIFACT ? 'Next, share the room code with friends or add bots.' : 'Next, invite friends with a link or add bots.';
    const artifactNote = IN_ARTIFACT ? '<p class="muted small start-note">Everyone must be signed in to Claude, and the owner shares this page with the others as Contributor (Share button).</p>' : '';
    $app.innerHTML = `
      <div class="home">
        <div class="home-top">
        <section class="hero">
          ${heroGems()}
          <h1>Gem Auction</h1>
          <p class="lede">A sealed-bid auction card game for 3 to 5 players.</p>
          <p class="hero-more">Play online with friends or pass one device around. Bots fill any empty seat.</p>
        </section>
        <div class="start">
          ${resume ? `<section class="card resume-card">
            <div class="resume-text"><div class="eyebrow">Unfinished game${resume.round ? ` · round ${resume.round}` : ''}</div>
              <p>${resume.who}</p></div>
            <div class="resume-actions"><button class="small ghost" id="discardLocal">Discard</button><button class="primary" id="resumeLocal">${ICON.play}<span>Continue</span></button></div>
          </section>` : ''}
          <section class="card start-card">
            <label class="field"><span class="field-label">Your name</span><input id="name" maxlength="20" value="${esc(savedName)}" autocomplete="nickname" placeholder="e.g. Mia"></label>
            <div class="start-go">
              <button class="${resume ? '' : 'primary'} wide big" id="create">New game</button>
              <p class="muted small">${next}</p>
            </div>
            <div class="or"><span>or join with a code</span></div>
            <div class="join-row"><input id="code" class="code-input" placeholder="CODE" maxlength="4" aria-label="Room code" autocapitalize="characters" autocomplete="off" spellcheck="false"><button id="join">Join</button></div>
            ${artifactNote}
          </section>
          <button class="device-link" id="toDevice" aria-labelledby="deviceTitle" aria-describedby="deviceSub">
            <span class="play-icon">${ICON.device}</span>
            <span class="device-text"><b id="deviceTitle">Play on this device</b><span class="muted" id="deviceSub">Pass it around for the secret moves</span></span>
            <span class="device-arrow">${ICON.arrow}</span>
          </button>
        </div>
        </div>
        <section class="how" aria-labelledby="howTitle">
          <div class="how-head"><h2 id="howTitle">How to play</h2></div>
          ${howSteps()}
          <div class="how-foot"><button class="ghost" id="rulesBtn2">Full rules</button></div>
        </section>
      </div>
      ${rulesOpen ? rulesModal() : ''}`;
    wireRules();
    const $name = document.getElementById('name');
    // Kept as you type, so it carries over to the one-device setup.
    $name.oninput = () => store.setItem('gemauction.name', $name.value.trim());
    const name = () => { const n = $name.value.trim(); store.setItem('gemauction.name', n); return n; };
    document.getElementById('toDevice').onclick = () => goHome('device');
    if (resume) {
      document.getElementById('resumeLocal').onclick = resumeLocal;
      const d = document.getElementById('discardLocal');
      d.onclick = () => confirmClick(d, () => { store.removeItem(LOCAL_KEY); render(); }, 'Really discard?');
    }
    document.getElementById('create').onclick = async () => {
      if (STATIC) return hostRoom(name());
      try { const r = await post('/api/create', { name: name() }); saveSession(r); setUrl(`/?room=${r.code}`); connect(); }
      catch (e) { toast(e.message); }
    };
    const join = async () => {
      if (STATIC) return joinRoom(document.getElementById('code').value, name());
      try {
        const r = await post('/api/join', { code: document.getElementById('code').value.trim(), name: name() });
        saveSession(r); setUrl(`/?room=${r.code}`); connect();
      } catch (e) { toast(e.message); }
    };
    document.getElementById('join').onclick = join;
    document.getElementById('code').onkeydown = (e) => { if (e.key === 'Enter') join(); };
  }

  // Pass-and-play setup, on its own screen: who is at the device, bots, chart.
  function renderDeviceSetup() {
    document.title = 'Play on this device · Gem Auction';
    $app.innerHTML = `
      <div class="setup-page">
        <button class="ghost small back-link" id="backHome">${ICON.left}<span>Back</span></button>
        ${renderLocalSetup()}
      </div>
      ${rulesOpen ? rulesModal() : ''}`;
    wireLocalSetup();
    wireRules();
    document.getElementById('backHome').onclick = () => goHome('main');
  }

  // An invite link (?room=CODE): one thing to do, join. The room's host and
  // player count come from the server when there is one.
  function renderInvite(code) {
    document.title = `Join room ${code} · Gem Auction`;
    $roomInfo.innerHTML = rulesTool();
    $app.innerHTML = `
      <div class="invite-page">
        <section class="card invite-card">
          ${heroGems()}
          <h1 id="inviteTitle">Join room <span class="code-inline">${esc(code)}</span></h1>
          <p class="muted" id="inviteSub">Gem Auction</p>
          <div class="invite-form" id="inviteForm">
            <label class="field"><span class="field-label">Your name</span><input id="name" maxlength="20" value="${esc(store.getItem('gemauction.name') || '')}" autocomplete="nickname" placeholder="e.g. Mia"></label>
            <button class="primary wide big" id="join">Join</button>
          </div>
          <button class="link" id="rulesBtn2">How to play</button>
        </section>
        <button class="link muted" id="homeLink">Start a different game</button>
      </div>
      ${rulesOpen ? rulesModal() : ''}`;
    wireRules();
    const $name = document.getElementById('name');
    if (!$name.value) $name.focus();
    const join = async () => {
      const name = $name.value.trim();
      store.setItem('gemauction.name', name);
      if (STATIC) return joinRoom(code, name);
      try {
        const r = await post('/api/join', { code, name });
        saveSession(r); setUrl(`/?room=${r.code}`); connect();
      } catch (e) { toast(e.message); }
    };
    document.getElementById('join').onclick = join;
    $name.onkeydown = (e) => { if (e.key === 'Enter') join(); };
    document.getElementById('homeLink').onclick = () => { setUrl(location.pathname); renderHome(); };
    if (STATIC) return;
    fetch(`/api/room/${code}/info`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((info) => {
      if (!document.getElementById('inviteTitle')) return;
      if (info.host) document.getElementById('inviteTitle').innerHTML = `Join ${esc(displayName(info.host))}’s game`;
      document.getElementById('inviteSub').textContent = `Room ${info.code} · ${info.players} of 5 seats taken`;
      const stop = info.started ? 'This game has already started.' : info.full ? 'This room is full.' : '';
      if (stop) document.getElementById('inviteForm').innerHTML = `<p class="hint">${stop}</p>`;
    }).catch((status) => {
      if (status === 404 && document.getElementById('inviteForm')) {
        document.getElementById('inviteForm').innerHTML = '<p class="hint">This room no longer exists.</p>';
      }
    });
  }

  const lobbyInfo = (code) => `<div class="game-meta"><span class="chip room-chip" title="Room code">Room ${esc(code)}</span></div>`;

  // The players are listed clockwise round the table, starting with the host.
  // Only the circle matters to the rules (there is no first player; ties go
  // clockwise from the last winner), so starting with the host loses nothing
  // and gives everyone the same list. Players sitting around one real table
  // can match it: the host's row stays first and the host drags the others
  // (or moves them with the arrow keys on their grip) into the order they sit.
  let seatDrag = null; // a drag in progress; room updates are drawn when it ends
  const fromHost = (v) => {
    const h = Math.max(0, v.seats.findIndex((s) => s.id === v.hostId));
    return v.seats.slice(h).concat(v.seats.slice(0, h));
  };

  function renderLobby() {
    if (seatDrag) return;
    document.title = `Room ${view.code} · Gem Auction`;
    const isHost = view.hostId === view.me;
    const link = IN_ARTIFACT ? view.code : inviteLink(view.code);
    const ring = fromHost(view);
    const n = ring.length;
    const canMove = isHost && n >= 3;
    const tags = (s) => [s.isBot ? botTag(s.bot) : '', s.id === view.hostId ? '<span class="tag gold">host</span>' : '', s.id === view.me ? '<span class="tag you">you</span>' : ''].join('');
    const grip = (s) => (s.id === view.hostId ? '<span class="grip-space"></span>'
      : `<button class="grip" data-grip="${esc(s.id)}" aria-label="Move ${esc(displayName(s.name))}: drag, or use the up and down arrow keys" title="Drag to change the seating order">${ICON.grip}</button>`);
    // Who sits either side of you, to check against the real table.
    const mine = ring.findIndex((s) => s.id === view.me);
    const left = ring[(mine + 1) % n], right = ring[(mine + n - 1) % n];
    const sides = `<b>${esc(left.name)}</b> on your left and <b>${esc(right.name)}</b> on your right`;
    const seatNote = n < 3 || ring.filter((s) => !s.isBot).length < 2 ? ''
      : `<p class="muted small seat-note">Sitting around one table? ${isHost ? `Drag the players into the order you sit in. You have ${sides}.` : `You should have ${sides}. The host can change the order.`}</p>`;
    const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.grip : null;
    $app.innerHTML = `
      <div class="lobby">
        <section class="card lobby-card">
          <div class="room-head">
            <div><div class="eyebrow">Room code</div><div class="code" aria-label="Room code ${[...view.code].join(' ')}">${esc(view.code)}</div></div>
            <button id="copy" class="${isHost ? 'primary' : ''}">${ICON.copy}<span>${IN_ARTIFACT ? 'Copy code' : 'Copy invite link'}</span></button>
          </div>
          ${isHost ? '<p class="muted">Share the link or add bots. 3 to 5 players.</p>' : ''}
          <div class="section-head"><h3>Players <span class="muted">${n}/5</span></h3><span class="muted small">clockwise</span></div>
          <ol class="seat-list">${ring.map((s, i) => `
            <li class="seat-row" data-seat="${esc(s.id)}">
              <span class="seat-no">${i + 1}</span>
              <span class="avatar ${s.isBot ? 'bot' : ''}">${s.isBot ? ICON.bot : esc(initial(s.name))}</span>
              <span class="seat-who"><b>${esc(displayName(s.name))}</b>${tags(s)}</span>
              ${s.isBot ? '' : `<span class="presence ${s.online ? 'on' : ''}"><span class="label">${s.online ? 'online' : 'offline'}</span></span>`}
              ${isHost && s.id !== view.hostId ? `<button class="small ghost kick" data-kick="${s.id}" aria-label="Remove ${esc(displayName(s.name))}">${ICON.close}<span class="label">Remove</span></button>` : ''}
              ${canMove ? grip(s) : ''}
            </li>`).join('')}
            ${Array.from({ length: Math.max(0, 3 - n) }, (_, i) => `<li class="seat-row empty"><span class="seat-no">${n + i + 1}</span><span class="avatar empty"></span><span class="muted">Empty seat</span></li>`).join('')}
          </ol>
          ${seatNote}
          ${isHost ? `<div class="row"><button id="addBot" ${n >= 5 ? 'disabled' : ''}>${ICON.bot}<span>Add a bot</span></button><select id="botKind" aria-label="Bot level" ${n >= 5 ? 'disabled' : ''}>${botOptions(Bots.known(store.getItem('gemauction.botKind')))}</select><button class="ghost" id="shuffle">Shuffle seats</button></div>` : ''}
          <div class="section-head"><h3>Value chart</h3></div>
          ${chartPicker(view.charts, view.chart, 'chart', isHost)}
          <p class="muted small">Coins per gem with 0 to ${Object.values(view.charts)[0].values.length - 1} of a colour revealed. A is best for a first game.</p>
          <div class="lobby-foot">
            <button class="ghost" id="leave">Leave</button>
            ${isHost ? `<button class="primary big" id="start" ${n < 3 ? 'disabled' : ''}>Start game</button>` : '<span class="waiting"><span class="token wait"><i></i><i></i><i></i></span>Waiting for the host</span>'}
          </div>
          ${n < 3 ? `<div class="hint">Need ${3 - n} more to start.</div>` : ''}
        </section>
      </div>`;
    document.getElementById('copy').onclick = () => navigator.clipboard.writeText(link).then(() => toast('Copied', 'ok')).catch(() => toast(link, 'ok'));
    document.getElementById('leave').onclick = async () => {
      if (session.mode === 'host') { confirmClick(document.getElementById('leave'), () => leaveNet()); return; }
      if (session.mode === 'guest') { lobby('leave'); setTimeout(() => leaveNet(), 300); return; }
      await lobby('leave'); leaveLocal();
    };
    if (isHost) {
      document.getElementById('addBot').onclick = () => {
        const kind = document.getElementById('botKind').value;
        store.setItem('gemauction.botKind', kind);
        lobby('addBot', { bot: kind });
      };
      document.getElementById('shuffle').onclick = () => lobby('shuffleSeats');
      document.getElementById('start').onclick = () => lobby('start');
      document.querySelectorAll('[data-kick]').forEach((b) => (b.onclick = () => lobby('kick', { playerId: b.dataset.kick })));
      document.querySelectorAll('input[name=chart]').forEach((r) => (r.onchange = () => lobby('chart', { chart: r.value })));
      if (canMove) wireSeats();
    }
    // a redraw while moving someone with the keyboard keeps the focus on them
    const g = focused && [...$app.querySelectorAll('[data-grip]')].find((x) => x.dataset.grip === focused);
    if (g) g.focus();
  }

  // Drag (mouse or touch) or arrow keys on a grip move that player among the
  // rows under the host's.
  function wireSeats() {
    const list = $app.querySelector('.seat-list');
    const rows = [...list.querySelectorAll('.seat-row[data-seat]')].filter((r) => r.dataset.seat !== view.hostId);
    const ids = rows.map((r) => r.dataset.seat);
    // Shown at place `to` among those rows, a player sits just before the
    // next of them, or before the host (the first row) when last.
    const place = (from, to) => {
      const order = ids.filter((_, k) => k !== from);
      order.splice(to, 0, ids[from]);
      moveSeat(ids[from], order[to + 1] || view.hostId);
    };
    rows.forEach((row, from) => {
      const grip = row.querySelector('.grip');
      grip.onkeydown = (e) => {
        const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!d) return;
        e.preventDefault();
        if (from + d >= 0 && from + d < ids.length) place(from, from + d);
      };
      grip.onpointerdown = (e) => {
        if (e.button !== 0 || seatDrag) return;
        e.preventDefault();
        grip.setPointerCapture(e.pointerId);
        const step = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : 0; // one row and the gap
        const y0 = e.clientY;
        seatDrag = { to: from };
        list.classList.add('sorting');
        row.classList.add('dragging');
        const onMove = (ev) => {
          const dy = Math.max(-from * step, Math.min((rows.length - 1 - from) * step, ev.clientY - y0));
          row.style.transform = `translateY(${dy}px)`;
          const to = step ? from + Math.round(dy / step) : from;
          if (to === seatDrag.to) return;
          seatDrag.to = to;
          // the rows it passed slide over by one to make room; seat numbers
          // stay with the places (the host's row is 1)
          rows.forEach((r, k) => {
            const d = r === row ? to - k : k > from && k <= to ? -1 : k < from && k >= to ? 1 : 0;
            if (r !== row) r.style.transform = d ? `translateY(${d * step}px)` : '';
            r.querySelector('.seat-no').textContent = k + d + 2;
          });
        };
        const onEnd = (ev) => {
          for (const t of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) grip.removeEventListener(t, t === 'pointermove' ? onMove : onEnd);
          const to = ev.type === 'pointerup' ? seatDrag.to : from;
          const settle = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 120;
          row.classList.add('settling');
          row.style.transform = `translateY(${(to - from) * step}px)`;
          setTimeout(() => {
            seatDrag = null;
            if (!row.isConnected || !view || view.game) return; // the lobby is gone
            if (to !== from) place(from, to); else renderLobby();
          }, settle);
        };
        grip.addEventListener('pointermove', onMove);
        for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) grip.addEventListener(t, onEnd);
      };
    });
  }

  // Shows the move at once, then asks the room for it. In a room on the
  // server a refused move is taken back (the host's browser runs its own room,
  // so there the room's answer is drawn straight away).
  function moveSeat(playerId, before) {
    const prev = view;
    let seats;
    try { seats = Room.reseat(prev.seats, playerId, before); } catch { return renderLobby(); }
    view = { ...prev, seats };
    renderLobby();
    if (session.mode) return lobby('moveSeat', { playerId, before });
    post(`/api/room/${session.code}/lobby`, { token: session.token, op: 'moveSeat', playerId, before }).catch((e) => {
      toast(e.message);
      if (view && view.seats === seats) { view = prev; render(); }
    });
  }

  // ---------- table view ----------
  // Opponents along the top (clockwise from your left, left to right), the
  // auction in the middle with missions on its left and the value board on its
  // right, and your own area (what to do now, coins, secret hand, collection)
  // in the dock along the bottom. On phones everything stacks and the dock
  // sticks to the bottom of the screen.

  let drawerOpen = false;
  const EMO = { rock: '✊', paper: '✋', scissors: '✌️' };
  const pl = (g, id) => g.players.find((p) => p.id === id);

  const gemCard = (g, size = '', extra = '') => `<div class="pcard gemcard ${size} ${g ? `g-${g}` : 'slot-empty'}" ${extra}>${g ? gem(g) : ''}</div>`;
  const backCard = (size = '', extra = '', kind = 'gemback') => `<div class="pcard back ${kind} ${size}" ${extra}></div>`;
  const deck = (count, kind, label, key) => `
    <div class="deck-wrap"><div class="deck ${kind}" title="${label}: ${count} left" data-k="${key}">
      ${count ? `<div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div>` : '<div class="pcard slot-empty"></div>'}
      <span class="count">${count}</span>
    </div></div>`;

  // extra: attributes for the card; help: add the "?" button that explains loans/investments.
  function lotCard(lot, size = '', extra = '', help = false) {
    if (!lot) return `<div class="pcard lot-empty slot-empty ${size}" ${extra}></div>`;
    if (lot.kind === 'treasure') {
      const n = lot.effectiveGems ?? lot.gems;
      return `<div class="pcard lot treasure ${size}" ${extra} title="Treasure: win ${n} gem${n > 1 ? 's' : ''} from the offer"><div class="kind">Treasure</div><div class="pips">${'<i></i>'.repeat(lot.gems)}</div><div class="amt-label">${n < lot.gems ? 'only 1 gem left' : `${n} gem${n > 1 ? 's' : ''}`}</div></div>`;
    }
    const q = help ? '<button class="lot-help" id="lotHelp" aria-label="What does this card do?" title="What does this card do?">?</button>' : '';
    if (lot.kind === 'loan') return `<div class="pcard lot loan ${size}" ${extra} title="Loan: take ${lot.amount} now, repay ${lot.amount} at the end"><div class="kind">Loan</div><div class="amt">${lot.amount}</div><div class="amt-label">now · repay at end</div>${q}</div>`;
    return `<div class="pcard lot invest ${size}" ${extra} title="Invest: your bid is locked here and returned with +${lot.amount} at the end"><div class="kind">Invest</div><div class="amt">+${lot.amount}</div><div class="amt-label">bonus at end</div>${q}</div>`;
  }

  // What a loan / investment card does, with a worked example.
  function lotHelp(lot) {
    if (lot.kind === 'loan') {
      const L = lot.amount, b = Math.max(1, Math.round(L * 0.3));
      return `<h4>Loan of ${L}</h4>
        <p>Win it and the bank lends you ${L} coins. Your bid is paid out of the loan, so you get ${L} minus your bid right away. At the end of the game you pay the full ${L} back.</p>
        <p>You can bid more than you have: up to your coins + ${L}.</p>
        <p class="ex"><b>Example:</b> you win it with a bid of ${b}. You get ${L} − ${b} = <b>${L - b}</b> coins now, and pay back ${L} at the end. Overall it costs you ${b}, but you have ${L - b} extra coins to bid with until then.</p>`;
    }
    const A = lot.amount, b = A + 3;
    return `<h4>Investment +${A}</h4>
      <p>Win it and the coins you bid are locked on this card: you can’t spend them for the rest of the game. At the end you get them back, plus ${A}.</p>
      <p class="ex"><b>Example:</b> you win it with a bid of ${b}. Those ${b} coins sit on the card until the end, then you get ${b} + ${A} = <b>${b + A}</b>. A sure gain of ${A}, but ${b} fewer coins to bid with until then.</p>`;
  }

  const coins = (n, cls = '', key = '') => `<div class="coins ${cls}" title="${n} coins" ${key ? `data-k="${key}"` : ''}><span class="coin" aria-hidden="true"></span><b>${n}</b></div>`;

  const missionText = (m) => Object.entries(m.required).map(([g, c]) => `${c} ${g}`).join(' + ');
  const missionGems = (m) => Object.entries(m.required).flatMap(([g, c]) => Array(c).fill(g)).map((g) => gem(g)).join('');
  function missionCard(m, me) {
    const size = Object.values(m.required).reduce((a, c) => a + c, 0);
    const have = me ? Object.entries(m.required).reduce((a, [g, c]) => a + Math.min(c, me.gems[g]), 0) : 0;
    return `<div class="pcard mission" data-k="m:${m.id}" title="Mission: ${missionText(m)}. The first to hold these in their collection scores ${m.reward} at the end.">
      <div class="req">${missionGems(m)}</div><div class="reward">${m.reward}</div>${have ? `<div class="prog" title="You have ${have} of the ${size} gems">${have}/${size}</div>` : ''}</div>`;
  }

  // Won gems as a chip per colour (a tile + count), then loans, investments, missions.
  function collection(g, p) {
    const chips = g.gemTypes.filter((t) => p.gems[t]).map((t) => `
      <div class="gchip" data-k="cg:${p.id}:${t}" title="${p.gems[t]} ${t}">${gemCard(t, 'tile')}${p.gems[t] > 1 ? `<span class="badge-n">${p.gems[t]}</span>` : ''}</div>`).join('');
    const others = [
      ...p.loans.map((l) => `<div class="pcard lchip loan" data-k="lc:${p.id}:${l.id}" title="Loan: repay ${l.amount} at the end"><span class="k">Loan</span><b>−${l.amount}</b></div>`),
      ...p.invests.map((i) => `<div class="pcard lchip invest" data-k="lc:${p.id}:${i.id}" title="Investment: ${i.locked} coins locked, returned with +${i.amount} at the end"><span class="k">Invest</span><b>+${i.amount}</b><span class="lk">${i.locked} locked</span></div>`),
      ...p.missions.map((m) => `<div class="pcard mchip" data-k="m:${m.id}" title="Mission done (${missionText(m)}): +${m.reward} at the end">${ICON.star}<b>+${m.reward}</b></div>`),
    ].join('');
    return chips + others;
  }

  // Bid token beside a seat: a check mark once they have bid (amount hidden),
  // animated dots while they decide, the amount once bids are revealed.
  const bidSlot = (g, p) => `<span class="bidslot" data-k="bid:${p.id}">${bidToken(g, p)}</span>`;
  function bidToken(g, p) {
    if (g.phase === 'bidding') return p.hasBid ? '<div class="token down" title="Has bid (amount secret)">✓</div>' : '<div class="token wait" title="Still deciding"><i></i><i></i><i></i></div>';
    if (g.phase === 'rps' && g.revealedBids) {
      const tied = g.rps.tied.includes(p.id);
      return `<div class="token up ${tied ? 'tied' : ''}" title="Bid">${g.revealedBids[p.id]}</div>`;
    }
    const la = g.lastAuction;
    if (la && g.phase === 'reveal') return `<div class="token up ${la.winner === p.id ? 'won' : ''}" title="Bid">${la.bids[p.id]}</div>`;
    return '';
  }
  // Short status beside the token, only when the token alone doesn't say it.
  function bidLabel(g, p) {
    if (g.phase === 'rps' && g.rps.tied.includes(p.id) && !g.rps.chosen.includes(p.id)) return 'Choosing…';
    if (g.phase === 'reveal' && g.pendingReveal === p.id) return 'Revealing…';
    return '';
  }

  function seat(g, p, kind) {
    const acting = g.phase !== 'bidding' && g.phase !== 'over' && g.waitingOn.includes(p.id);
    // at the end every hand goes face up into the value display (endReveal: what it held)
    const handCards = p.endReveal ? `<span class="revealed" title="Revealed at the end">${p.endReveal.map((h) => gem(h)).join('')}</span>`
      : p.hand ? p.hand.map((h, i) => gemCard(h, 'xs', `data-k="hc:${p.id}:${i}"`)).join('')
        : Array.from({ length: p.handCount }, (_, i) => backCard('xs', `data-k="hc:${p.id}:${i}"`)).join('');
    const status = bidLabel(g, p);
    return `<div class="seat-zone ${acting ? 'acting' : ''} ${g.phase === 'bidding' && p.hasBid ? 'has-bid' : ''}" data-k="seat:${p.id}">
      <div class="seat-head">
        <span class="avatar ${p.isBot ? 'bot' : ''}">${esc(initial(p.name))}</span>
        <span class="seat-name"><b>${esc(displayName(p.name))}</b>${p.isBot || isBotName(p.name) ? botTag(kind) : ''}${g.prevWinner === p.id ? `<span class="crown" data-k="crown:${p.id}" title="Won the last auction">${ICON.crown}</span>` : ''}</span>
        ${coins(p.coins, '', `coins:${p.id}`)}
      </div>
      <div class="seat-status">${bidSlot(g, p)}<span class="bidlabel">${status}</span>
        <span class="seat-hand" data-k="hand:${p.id}" title="Hand: ${p.handCount} secret gem${p.handCount === 1 ? '' : 's'}">${handCards}${p.endReveal ? '' : `<span class="hand-n">${p.handCount}</span>`}</span>
      </div>
      <div class="seat-coll">${collection(g, p)}</div>
    </div>`;
  }

  // Which offer slots a treasure takes (the first slot first).
  function stakeSlots(g, lot) {
    const out = [];
    if (!lot || lot.kind !== 'treasure') return out;
    let k = lot.effectiveGems;
    for (const i of [0, 1]) if (k > 0 && g.gemOffer[i]) { out.push(i); k--; }
    return out;
  }

  function stage(g, onAuction, helpable) {
    const n = g.players.length;
    const inBids = g.players.filter((p) => p.hasBid).length;
    const treasure = !!onAuction && onAuction.kind === 'treasure';
    const stake = stakeSlots(g, onAuction);
    const label = (i) => (i === 0 ? '1st' : '2nd');
    const status = g.phase === 'bidding'
      ? `<span class="bid-count" title="${inBids} of ${n} sealed bids in"><span class="pips">${g.players.map((p) => `<i class="${p.hasBid ? 'on' : ''}"></i>`).join('')}</span>${inBids}/${n} bids</span>`
      : g.phase === 'rps' ? '<span class="bid-count hot">Tie</span>' : '';
    return `<section class="zone stage" data-k="market" aria-label="Auction">
      <div class="zone-head"><h3>${g.phase === 'over' ? 'Game over' : 'Auction'}</h3>${status}</div>
      <div class="stage-row" data-k="mid">
        ${deck(g.auctionDeckCount, 'aucback', 'Auction deck', 'aucdeck')}
        <div class="lot-slot ${g.phase === 'bidding' ? 'live' : ''}">
          <div class="lot-wrap">${lotCard(onAuction, 'lg', 'data-k="lot"', helpable)}
            ${helpable ? `<div class="lot-explain ${lotHelpRound === g.round ? '' : 'hidden'}" id="lotExplain" role="dialog" aria-label="What this card does">${lotHelp(onAuction)}<button class="small" id="lotExplainClose">Got it</button></div>` : ''}
          </div>
        </div>
        <div class="stage-arrow ${treasure ? '' : 'off'}" aria-hidden="true">${ICON.arrow}</div>
        <div class="offer ${treasure ? '' : 'idle'}" aria-label="Gem offer">
          ${[0, 1].map((i) => `<div class="offer-slot ${stake.includes(i) ? 'stake' : ''}">${gemCard(g.gemOffer[i], 'lg', `data-k="offer:${i}"`)}<span class="slot-label">${label(i)}</span></div>`).join('')}
        </div>
        ${deck(g.gemDeckCount, 'gemback', 'Gem deck', 'gemdeck')}
      </div>
      ${lastLine(g)}
    </section>`;
  }

  function lastLine(g) {
    const la = g.lastAuction;
    if (!la) return '<div class="last" data-k="last"></div>';
    const name = esc(displayName(pl(g, la.winner).name));
    const what = la.lot.kind === 'treasure' ? la.taken.map((x) => gem(x)).join('') || 'nothing' : la.lot.kind === 'loan' ? `the loan of ${la.lot.amount}` : `the investment +${la.lot.amount}`;
    return `<div class="last" data-k="last" title="${la.round === g.round ? 'This round' : 'Last round'}"><span>${name} won ${what} for <b class="num">${la.bid}</b>${la.revealed ? ` · revealed ${gem(la.revealed)}` : ''}</span></div>`;
  }

  // Value board: one track per colour. Revealed gems fill the steps; the number
  // under the last filled step (or 0) is what each gem of that colour is worth.
  // Under the tracks, the chart itself, always in view: one column per number
  // revealed (in line with the steps above), as tall as the coins per gem, with
  // each colour's gem standing on the column it is at now. One more revealed
  // gem moves a colour one column to the right.
  // o.aim: colours your reveal could move (where each would land is marked).
  // o.ghosts: { colour: gems still in hands } (replay): they fill the track by
  //   the end, so the faint steps show the final value. o.next: the colour
  //   revealed this round (replay).
  function boardHtml(chart, gemTypes, display, o = {}) {
    const vals = chart.values;
    const S = vals.length - 1; // steps on a track (counts 1..S)
    const rows = gemTypes.map((t) => {
      const n = display[t];
      const f = n + ((o.ghosts && o.ghosts[t]) || 0); // where it ends up
      const now = valueAt(vals, n), fin = valueAt(vals, f);
      const cells = [];
      for (let i = 1; i <= Math.max(S, n); i++) {
        const v = i <= S ? vals[i] : NONE_HELD;
        if (i <= n) {
          // a sixth revealed gem sits where the value would be: there is none
          cells.push(`<div class="pcard vslot filled g-${t} ${i === n && now !== null ? 'cur' : ''} ${i > S ? 'sixth' : ''}" data-v="${v}">${gem(t)}</div>`);
        } else if (i <= f) {
          cells.push(`<div class="vslot ghost c-${t} ${i === f ? 'fin' : ''} ${o.next === t && i === n + 1 ? 'rp-next' : ''}" data-v="${v}">${gem(t)}</div>`);
        } else {
          cells.push(`<div class="vslot ${i === n + 1 ? `next ${o.aim && o.aim.has(t) ? 'aim' : ''}` : ''}" data-v="${v}"></div>`);
        }
      }
      const title = now === null
        ? `All ${PER_TYPE} ${t} gems are revealed: nobody can hold ${t}, so it is worth nothing to anyone`
        : `${n} ${t} revealed: ${now} per ${t} gem${f !== n ? `. With the ${f - n} still in hands: ${f} revealed at the end, ${fin === null ? `nobody can hold ${t}` : `${fin} per gem`}` : ''}`;
      // (with all six revealed, the sixth gem and its "none held" label stand here instead)
      const val = now === null ? ''
        : `<b data-k="vv:${t}">${now}</b>${f !== n ? `<small class="vfin" title="At the end">→ ${fin === null ? '–' : fin}</small>` : ''}`;
      return `<div class="vrow ${now === null ? 'all-out' : ''}" title="${title}">
          <div class="vgem">${gem(t)}<span class="vname">${t}</span></div>
          <div class="vtrack"><div class="vzero ${n === 0 ? 'cur' : ''}" data-v="${vals[0]}"></div><div class="vcells" data-k="vd:${t}">${cells.join('')}</div></div>
          <div class="vval">${val}</div>
        </div>`;
    }).join('');

    // the plot: columns 0..S; colours with all six revealed are off the chart
    const max = Math.max(1, ...vals);
    const landing = (t) => (display[t] + 1 <= S ? display[t] + 1 : null);
    const aimAt = new Set([...(o.aim || [])].map(landing).filter((k) => k !== null));
    const nextAt = o.next ? landing(o.next) : null;
    const cols = vals.map((v, k) => {
      const here = gemTypes.filter((t) => display[t] === k);
      return `<div class="vp-col ${here.length ? 'occ' : ''} ${aimAt.has(k) ? 'aim' : ''} ${nextAt === k ? 'rp-next' : ''}" style="--h:${(v / max).toFixed(3)}"
          title="${k} revealed: ${v} per gem${here.length ? ` (now ${list(here)})` : ''}">
          <div class="vp-marks">${here.map((t) => `<span class="vp-mark" data-k="vp:${t}">${gem(t)}</span>`).join('')}</div>
          <b class="vp-v">${v}</b><i class="vp-bar"></i><span class="vp-n">${k}</span>
        </div>`;
    }).join('');
    const out = gemTypes.filter((t) => display[t] >= PER_TYPE);
    const outLater = o.ghosts ? gemTypes.filter((t) => display[t] < PER_TYPE && display[t] + (o.ghosts[t] || 0) >= PER_TYPE) : [];
    const note = [
      out.length ? `All ${PER_TYPE} ${list(out)} are revealed: nobody can hold ${out.length > 1 ? 'them' : 'it'}.` : '',
      outLater.length ? `All ${PER_TYPE} ${list(outLater)} end up revealed: nobody can hold ${outLater.length > 1 ? 'them' : 'it'}.` : '',
    ].filter(Boolean).join(' ');
    const said = `Chart ${chart.id}, coins per gem with 0 to ${S} revealed: ${vals.join(', ')}. Revealed now: ${gemTypes.map((t) => `${t} ${display[t]}`).join(', ')}.`;
    const plot = `<div class="vrow vplot" role="img" aria-label="${esc(said)}">
        <div class="vp-axis"><span>coins<br>per gem</span><span>revealed</span></div>
        <div class="vp-cols">${cols}</div>
        <div></div>
      </div>${note ? `<p class="vp-note">${esc(note)}</p>` : ''}`;
    return `<div class="vrows">${rows}</div>${plot}`;
  }

  function valueBoard(g, me, canReveal) {
    const aim = canReveal && me.hand ? new Set(me.hand) : null;
    return `<section class="zone values ${canReveal ? 'target' : ''}" aria-label="Value board">
      <div class="zone-head"><h3>Values</h3><span class="chart-tag" title="Value chart ${esc(g.chart.id)}: ${g.chart.values.join(', ')} coins per gem with 0 to ${g.chart.values.length - 1} revealed">Chart ${esc(g.chart.id)} · ${esc(g.chart.name)}</span></div>
      ${boardHtml(g.chart, g.gemTypes, g.valueDisplay, { aim })}
      <p class="zone-note tip">Each revealed gem moves its colour one step, and one column right on the chart below; the number under the last step is its value now. All hands are revealed at the end.</p>
    </section>`;
  }

  // What to do now. Your own moves (bid, rock-paper-scissors, reveal) are gold;
  // the "?" adds a one-line explanation (kept on once turned on).
  const tipBtn = () => `<button class="tip-btn ${tipsOn ? 'on' : ''}" id="tipBtn" aria-pressed="${tipsOn}" title="${tipsOn ? 'Hide tips' : 'Explain'}" aria-label="Explain this step">?</button>`;
  const tip = (text) => `<div class="prompt-sub tip">${text}</div>`;
  function promptBar(g, me) {
    const name = (id) => esc(displayName(pl(g, id).name));
    const lot = g.lot;
    if (g.phase === 'bidding') {
      const stake = stakeSlots(g, lot).map((i) => g.gemOffer[i]);
      const what = lot.kind === 'treasure'
        ? stake.map((x) => `<span class="gname">${gem(x)}${x}</span>`).join(' + ')
        : lot.kind === 'loan' ? `loan ${lot.amount}` : `invest +${lot.amount}`;
      if (g.myBid !== null) {
        const left = g.waitingOn.map(name);
        return `<div class="prompt done"><div class="prompt-main">
          <div class="prompt-title">You bid <b class="num">${g.myBid}</b> <span class="muted">· ${left.length ? `waiting for ${list(left)}` : 'revealing bids'}</span></div></div></div>`;
      }
      if (bidDraftRound !== `${g.round}:${me.id}`) { bidDraft = '0'; bidDraftRound = `${g.round}:${me.id}`; }
      const prev = g.prevWinner ? name(g.prevWinner) : null;
      return `<div class="prompt active"><div class="prompt-main">
          <div class="prompt-title"><span class="your-move">Your bid</span> ${what}${tipBtn()}</div>
          ${tip(`Sealed bids, revealed together. Highest bid wins and pays. ${prev ? `Ties go to the player closest clockwise after ${prev}.` : 'A tie this round is settled by rock-paper-scissors.'}`)}
        </div>
        <div class="bidrow">
          <div class="bidbox">
            <button class="stepbtn" data-step="-1" aria-label="One less">−</button>
            <input id="bid" type="number" inputmode="numeric" min="0" max="${me.bidCap}" value="${esc(bidDraft)}" aria-label="Your bid, 0 to ${me.bidCap}" title="Type your bid, ↑ ↓ to change it, Enter to bid">
            <button class="stepbtn" data-step="1" aria-label="One more">+</button>
          </div>
          <button class="primary" id="bidBtn">Bid${keycap('↵')}</button>
          <span class="bid-cap" title="${lot.kind === 'loan' ? `Your ${me.coins} coins + the ${lot.amount} loan` : 'Your coins'}">max ${me.bidCap}</span>
        </div>
      </div>`;
    }
    if (g.phase === 'rps') {
      const bid = g.revealedBids ? g.revealedBids[g.rps.tied[0]] : '';
      if (g.rps.tied.includes(me.id) && !g.rps.myChoice) {
        const others = g.rps.tied.filter((id) => id !== me.id).map(name);
        return `<div class="prompt active"><div class="prompt-main">
            <div class="prompt-title"><span class="your-move">Tie</span> with ${list(others)} at ${bid}${g.rps.round > 1 ? ` · again` : ''}${tipBtn()}</div>
            ${tip('First-round ties are settled by rock-paper-scissors. The winner pays their bid.')}</div>
          <div class="rps">${['rock', 'paper', 'scissors'].map((c) => `<button class="rps-btn" data-rps="${c}" aria-keyshortcuts="${c[0].toUpperCase()}"><span class="emo" aria-hidden="true">${EMO[c]}</span><span>${cap(c)}</span>${keycap(c[0].toUpperCase())}</button>`).join('')}</div></div>`;
      }
      return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">Tie: ${list(g.rps.tied.map(name))} at ${bid}
        <span class="muted">· ${g.rps.myChoice ? `you chose ${EMO[g.rps.myChoice]}` : 'rock-paper-scissors'}</span></div></div></div>`;
    }
    if (g.phase === 'reveal') {
      const la = g.lastAuction;
      if (g.pendingReveal === me.id && g.revealing) {
        return '<div class="prompt done"><div class="prompt-main"><div class="prompt-title">Revealing…</div></div></div>';
      }
      if (g.pendingReveal === me.id) {
        return `<div class="prompt active reveal"><div class="prompt-main">
          <div class="prompt-title"><span class="your-move">You won${la ? ` for ${la.bid}` : ''}</span> Reveal a gem from your hand${tipBtn()}</div>
          ${tip('It goes on the value board and moves that colour up one step, for everyone. The number on each card is that colour’s value now → after.')}</div>
          <div class="point-down" aria-hidden="true">${ICON.down}${ICON.arrow.replace('class="ic"', 'class="ic side"')}</div></div>`;
      }
      return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">${name(g.pendingReveal)} won${la ? ` for ${la.bid}` : ''} <span class="muted">· revealing a gem</span></div></div></div>`;
    }
    return '';
  }

  function overBar(g) {
    const r = g.result;
    const names = r.winners.map((id) => esc(displayName(pl(g, id).name)));
    return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">Game over · ${list(names)} win${names.length > 1 ? '' : 's'}</div></div>
      <div class="row"><button class="primary" id="showResults">Results</button>${reviewOf(g) ? `<button data-replay="0">${ICON.play}<span>Replay</span></button>` : ''}</div></div>`;
  }

  function resultsModal(g, view) {
    const r = g.result;
    const rev = reviewOf(g);
    const win = new Set(r.winners);
    const sorted = r.scores.slice().sort((a, b) => b.total - a.total);
    const isHost = view.hostId === view.me;
    const best = Math.max(1, sorted[0].total);
    const winners = sorted.filter((s) => win.has(s.id)).map((s) => esc(displayName(s.name)));
    const part = (label, v, sign = false) => (v ? `<span><span class="muted">${label}</span> ${sign && v > 0 ? '+' : ''}${v}</span>` : '');
    const gemsOf = (id) => { const p = pl(g, id); return g.gemTypes.filter((t) => p.gems[t]).map((t) => `<span class="rg">${gem(t)}${p.gems[t]}×${r.values[t]}</span>`).join(''); };
    let rank = 0, prev = null;
    return `<div class="modal" data-k="results" role="dialog" aria-modal="true" aria-labelledby="resTitle"><div class="modal-card wide results">
      <div class="results-top"><div class="eyebrow">Game over</div>${rev ? `<button class="small" data-replay="0" title="Step through the game round by round, every card face up">${ICON.play}<span>Replay the game</span></button>` : ''}</div>
      <h2 id="resTitle">${winners.length > 1 ? `Shared victory: ${list(winners)}` : `${winners[0]} wins`} <span class="muted">with ${sorted[0].total} coins</span></h2>
      <div class="final-values" aria-label="Final gem values">${g.gemTypes.map((t) => (valueAt(g.chart.values, g.valueDisplay[t]) === null
        ? `<div class="fv out" title="All ${PER_TYPE} ${t} gems were revealed: nobody could hold ${t}">${gem(t)}<b class="num">–</b><span class="muted small">all ${PER_TYPE} shown<br>${NONE_HELD}</span></div>`
        : `<div class="fv">${gem(t)}<b class="num">${r.values[t]}</b><span class="muted small">${g.valueDisplay[t]} shown</span></div>`)).join('')}</div>
      <ol class="ranking">${sorted.map((s, i) => {
        if (s.total !== prev) rank = i + 1;
        prev = s.total;
        return `<li class="${win.has(s.id) ? 'win' : ''}">
          <span class="rank">${rank}</span>
          <div class="who"><b>${esc(displayName(s.name))}</b>${s.id === view.me ? ' <span class="tag you">you</span>' : ''}
            <div class="breakdown">${part('Coins', s.coins)}${part('Gems', s.gems)}${part('Missions', s.missions, true)}${part('Invest', s.invests, true)}${part('Loans', s.loans)}</div>
            <div class="gem-detail">${gemsOf(s.id)}</div></div>
          <div class="bar" aria-hidden="true"><i style="width:${Math.max(2, (Math.max(0, s.total) / best) * 100)}%"></i></div>
          <b class="total num">${s.total}</b>
        </li>`;
      }).join('')}</ol>
      ${rev ? insightsHtml(g, rev, sorted.map((x) => x.id)) : ''}
      <div class="row">${view.local ? '<button class="primary" id="rematch">Play again</button><button id="exit">Change players</button>' : `${isHost ? '<button class="primary" id="rematch">Back to lobby</button>' : '<span class="muted">The host can start a new game.</span>'}<button id="exit">Leave room</button>`}<button class="ghost" id="hideResults">Show table</button></div>
    </div></div>`;
  }
  let resultsHidden = false;

  // ---------- after the game: insights and the replay ----------
  // Once the game is over the engine sends its record (seed, seats, every
  // move). Re-running it with the same engine (GemEngine.review) gives every
  // round with all cards face up. The rebuilt game must end exactly where this
  // one did (e.g. a page left open across an update of the rules or the cards
  // would not), otherwise nothing is shown. Games without a record (saved
  // before records existed) simply offer no replay.
  let reviewCache = { key: null, rev: null };
  // The outcome without names: a player who leaves mid-game is renamed "… (bot)"
  // in the live game, while the record keeps the seats as they were dealt.
  const outcome = (res) => JSON.stringify({ ...res, scores: res.scores.map(({ name, ...rest }) => rest) });
  function reviewOf(g) {
    const rec = g && g.phase === 'over' ? g.record : null;
    if (!rec) return null;
    const key = `${rec.seed}|${rec.chart}|${rec.seats.map((x) => x.id).join(',')}|${rec.actions.length}`;
    if (reviewCache.key !== key) {
      let rev = null;
      try {
        const r = Engine.review(rec);
        if (r.final.phase === 'over' && r.final.version === g.version && outcome(r.final.result) === outcome(g.result)) rev = r;
        else console.warn('The rebuilt game does not match the one played; no replay.');
      } catch (e) { console.warn('No replay:', e.message); }
      reviewCache = { key, rev };
    }
    return reviewCache.rev;
  }

  const signed = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
  const netCls = (v) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '');
  const byColour = (a, b) => window.GemConfig.GEM_TYPES.indexOf(a) - window.GemConfig.GEM_TYPES.indexOf(b);

  // Each player's dealt hand by colour, with the round each gem was revealed in
  // (null: at the end of the game).
  function dealtHands(rev) {
    return rev.rounds[0].start.players.map((p) => {
      const when = {};
      for (const r of rev.rounds) {
        const a = r.auction;
        if (a && a.winner === p.id && a.revealed) (when[a.revealed] = when[a.revealed] || []).push(r.round);
      }
      return { id: p.id, gems: p.hand.slice().sort(byColour).map((x) => ({ gem: x, round: (when[x] || []).shift() ?? null })) };
    });
  }

  // What each treasure was worth in the end: its gems at their final values,
  // plus missions it completed. h = round.hindsight from GemEngine.review.
  function worthText(r, values) {
    const parts = r.auction.taken.map((x) => `${x} ${values[x]}`);
    if (r.hindsight.missions) parts.push(`mission ${r.hindsight.missions}`);
    return `${parts.join(' + ')} = ${r.hindsight.gems + r.hindsight.missions}`;
  }

  function insightsHtml(g, rev, order) {
    const name = (id) => esc(displayName(pl(g, id).name));
    const values = g.result.values;

    const hands = dealtHands(rev);
    const handRows = order.map((id) => {
      const h = hands.find((x) => x.id === id);
      return `<li><span class="ins-name">${name(id)}</span><span class="ins-hand">${h.gems.map(({ gem: x, round }) => `
        <span class="ins-gem" title="${x}: revealed ${round ? `in round ${round}` : 'at the end'}">${gemCard(x, 'tile')}<small>${round ? `R${round}` : 'end'}</small></span>`).join('')}</span></li>`;
    }).join('');

    // Treasures only: a loan always costs its bid and an investment always
    // earns its bonus, so they can't be bargains or overpays.
    const buys = rev.rounds.filter((r) => r.hindsight && r.auction.lot.kind === 'treasure' && r.auction.taken.length);
    const best = buys.filter((r) => r.hindsight.net > 0).sort((a, b) => b.hindsight.net - a.hindsight.net || a.round - b.round).slice(0, 3);
    const worst = buys.filter((r) => r.hindsight.net < 0).sort((a, b) => a.hindsight.net - b.hindsight.net || a.round - b.round).slice(0, 3);
    const buyRow = (r) => {
      const a = r.auction;
      return `<li><button class="ins-buy" data-replay="${r.round - 1}" title="Round ${r.round}: paid ${a.bid}. At the end: ${worthText(r, values)}. Click to see the round.">
        <span class="ins-r">R${r.round}</span><span class="ins-who">${name(a.winner)}</span>
        <span class="ins-gems">${a.taken.map((x) => gem(x)).join('')}${r.hindsight.missions ? `<span class="ins-plus" title="Completed a mission">+${ICON.star}</span>` : ''}</span>
        <span class="ins-calc num">${a.bid} → ${r.hindsight.gems + r.hindsight.missions}</span><b class="ins-net num ${netCls(r.hindsight.net)}">${signed(r.hindsight.net)}</b></button></li>`;
    };

    const start = rev.players[0].start;
    const cell = (v) => `<td class="num ${netCls(v)}">${v ? signed(v) : '<span class="muted">–</span>'}</td>`;
    const pointRows = order.map((id) => {
      const p = rev.players.find((x) => x.id === id);
      return `<tr><th scope="row">${name(id)}</th>
        <td class="num" title="Paid ${p.paid} for treasures; their gems were worth ${p.gems} at the end"><span class="muted ins-paid">${p.paid} → ${p.gems}</span> <b class="${netCls(p.gems - p.paid)}">${signed(p.gems - p.paid)}</b></td>
        ${cell(p.missions)}${cell(-p.loanCost)}${cell(p.investBonus)}<td class="num"><b>${p.total}</b></td></tr>`;
    }).join('');

    return `<section class="insights" aria-label="Game insights">
      <div class="ins-grid">
        <div class="ins-block">
          <h3>Starting hands</h3>
          <ul class="ins-hands">${handRows}</ul>
          <p class="ins-cap">Every hand gem ends up on the value board, so these hands decided the final values. Under each gem: the round it was revealed.</p>
        </div>
        <div class="ins-block">
          <h3>Best buys</h3>
          ${best.length ? `<ol class="ins-buys">${best.map(buyRow).join('')}</ol>` : '<p class="ins-cap">No treasure was worth more than its price.</p>'}
          <h3>Worst buys</h3>
          ${worst.length ? `<ol class="ins-buys">${worst.map(buyRow).join('')}</ol>` : '<p class="ins-cap">No treasure was worth less than its price.</p>'}
          <p class="ins-cap">Price → what the gems were worth at the end, plus any mission they completed.</p>
        </div>
      </div>
      <div class="ins-block">
        <h3>Where the points came from</h3>
        <div class="ins-table"><table class="ins-points">
          <thead><tr><th></th><th title="Paid for treasures → their gems at the final values">Gems</th><th>Missions</th>
            <th title="What was bid for loans: a loan is repaid in full, so its bid is what it cost">Loans</th>
            <th title="Investment bonuses: the coins locked on them come back">Invest</th><th>Total</th></tr></thead>
          <tbody>${pointRows}</tbody></table></div>
        <p class="ins-cap">Everyone started with ${start} coins. Gems: paid → worth at the end. Loans cost what was bid for them; investments earn their bonus.</p>
      </div>
    </section>`;
  }

  // The replay: one step per round, showing the table as it was when the lot
  // was turned over (every hand face up), everyone's sealed bid, and what
  // happened; the last step is the end of the game. Faint gems on the value
  // board are those still in hands: they all reach the board by the end.
  let replay = null; // { key, idx } while open; idx = round index, rounds.length = the end

  function openReplay(idx) {
    if (!reviewCache.rev) return;
    replay = { key: reviewCache.key, idx };
    window.scrollTo(0, 0);
    redraw();
  }
  function closeReplay() { replay = null; redraw(); }
  function setFrame(i) { if (replay) { replay.idx = i; redraw(); } }
  const stepReplay = (d) => replay && reviewCache.rev && setFrame(Math.max(0, Math.min(reviewCache.rev.rounds.length, replay.idx + d)));

  // Each rock-paper-scissors throw and what it did (display only; the engine decided the winner).
  function rpsThrows(history, nm) {
    const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
    return history.map((picks, k) => {
      const shapes = [...new Set(picks.map((x) => x.choice))];
      let then = 'again';
      if (shapes.length === 2) {
        const win = beats[shapes[0]] === shapes[1] ? shapes[0] : shapes[1];
        const ws = picks.filter((x) => x.choice === win).map((x) => nm(x.name));
        then = ws.length === 1 ? `${ws[0]} wins` : `${list(ws)} play on`;
      }
      return `<span class="rp-throw">${picks.map((x) => `<span title="${x.choice}">${EMO[x.choice]}</span> ${nm(x.name)}`).join(' · ')} → ${then}</span>`;
    }).join('');
  }

  function rpStory(st, fr, rev, g) {
    const a = fr.auction;
    const vals = g.chart.values;
    const nm = (id) => `<b>${esc(displayName(st.players.find((p) => p.id === id).name))}</b>`;
    const nmByName = (n) => `<b>${esc(displayName(n))}</b>`;
    if (!a) return { head: 'Bidding', lines: [] };
    const lines = [];
    const bids = st.players.map((p) => [p.id, a.bids[p.id]]).sort((x, y) => y[1] - x[1]);
    lines.push(['Bids', bids.map(([id, b]) => `<span class="rp-bid ${id === a.winner ? 'won' : ''}">${nm(id)} <span class="num">${b}</span></span>`).join('')]);
    const tied = st.players.filter((p) => a.bids[p.id] === a.bid).map((p) => p.id);
    if (a.tieBreak === 'tie-clockwise') {
      lines.push(['Tie', `${list(tied.map(nm))} bid ${a.bid}. A tie goes to the tied player closest clockwise after the last auction’s winner, ${nm(st.players[st.prevWinner].id)}: ${nm(a.winner)}.`]);
    } else if (a.tieBreak === 'rps') {
      lines.push(['Tie', `${list(tied.map(nm))} bid ${a.bid} in the first auction: rock-paper-scissors.<span class="rp-throws">${rpsThrows(a.rpsHistory || [], nmByName)}</span>`]);
    }
    const next = fr.second !== null && fr.second < a.bid ? ` <span class="muted">Next highest bid: ${fr.second}.</span>` : '';
    if (a.lot.kind === 'treasure') lines.push(['Won', `${nm(a.winner)} pays ${a.bid} and takes ${a.taken.map((x) => gem(x)).join(' + ') || 'nothing'}.${next}`]);
    else if (a.lot.kind === 'loan') lines.push(['Won', `${nm(a.winner)} takes the loan for ${a.bid}: gets ${a.lot.amount} − ${a.bid} = ${a.lot.amount - a.bid} now, repays ${a.lot.amount} at the end.${next}`]);
    else lines.push(['Won', `${nm(a.winner)} locks ${a.bid} on the investment: it comes back with +${a.lot.amount} at the end.${next}`]);
    if (a.revealed) {
      const n0 = st.valueDisplay[a.revealed];
      const after = valueAt(vals, n0 + 1);
      lines.push(['Reveal', `${nm(a.winner)} reveals ${gem(a.revealed)} from hand: ${a.revealed} goes from ${valueAt(vals, n0)} to ${after === null ? `nothing (all ${PER_TYPE} revealed, nobody can hold it)` : `${after} per gem`}.`]);
    } else lines.push(['Reveal', `${nm(a.winner)}’s hand is empty: nothing to reveal.`]);
    for (const c of fr.claimed) lines.push(['Mission', `${nm(c.playerId)} completes ${missionGems(c.mission)}: +${c.mission.reward} at the end.`]);
    const h = fr.hindsight;
    if (h) {
      const R = rev.rounds.length;
      const txt = a.lot.kind === 'treasure' ? `Worth at the end: ${worthText(fr, rev.final.result.values)}, for ${a.bid} paid`
        : a.lot.kind === 'loan' ? `The ${a.lot.amount} is repaid in full, so the loan cost its bid`
        : `The ${a.bid} locked comes back${R > fr.round ? ` after ${R - fr.round} more round${R - fr.round > 1 ? 's' : ''}` : ''}, with the bonus`;
      lines.push(['Hindsight', `${txt}: <b class="${netCls(h.net)}">${signed(h.net)}</b> for ${nm(a.winner)}.`]);
    }
    const head = a.lot.kind === 'treasure' ? `${nm(a.winner)} wins ${a.taken.map((x) => gem(x)).join(' + ')} for ${a.bid}`
      : a.lot.kind === 'loan' ? `${nm(a.winner)} takes the loan of ${a.lot.amount} for ${a.bid}`
      : `${nm(a.winner)} wins the investment (+${a.lot.amount}) for ${a.bid}`;
    return { head, lines };
  }

  function rpEndStory(st, g) {
    const r = st.result;
    const nm = (id) => `<b>${esc(displayName(st.players.find((p) => p.id === id).name))}</b>`;
    const sorted = r.scores.slice().sort((x, y) => y.total - x.total);
    const best = sorted[0].total;
    const ws = r.winners.map(nm);
    const held = st.players.filter((p) => p.hand.length);
    const out = g.gemTypes.filter((t) => st.valueDisplay[t] >= PER_TYPE);
    const lines = [
      ['Hands', held.length ? `Every hand is revealed onto the value board: ${held.map((p) => `${nm(p.id)} ${p.hand.slice().sort(byColour).map((x) => gem(x)).join('')}`).join(' · ')}.` : 'Every hand was already empty.'],
      ['Values', `${g.gemTypes.filter((t) => st.valueDisplay[t] < PER_TYPE).map((t) => `${gem(t)} ${r.values[t]}`).join(' · ')}${out.length ? ` · ${out.map((t) => gem(t)).join('')} all ${PER_TYPE} revealed, ${NONE_HELD}` : ''}`],
      ['Scores', sorted.map((x) => `<span class="rp-bid ${r.winners.includes(x.id) ? 'won' : ''}">${nm(x.id)} <span class="num">${x.total}</span></span>`).join('')],
    ];
    return { head: `Game over: ${list(ws)} win${ws.length > 1 ? '' : 's'} with ${best}`, lines };
  }

  function rpSeat(st, p, fr, g, end, kind) {
    const i = st.players.indexOf(p);
    const a = fr && fr.auction;
    const bid = a ? a.bids[p.id] : null;
    const won = !!a && a.winner === p.id;
    const tiedLost = !!a && !won && bid === a.bid;
    const multi = local && local.humans.length > 1;
    const hand = p.hand.slice().sort(byColour);
    const out = won && a.revealed ? hand.indexOf(a.revealed) : -1;
    const score = end ? st.result.scores.find((x) => x.id === p.id).total : null;
    const token = end ? `<span class="rp-total" title="Final total">${score}</span>`
      : a ? `<div class="token up ${won ? 'won' : tiedLost ? 'tied' : ''}" title="${esc(displayName(p.name))} bid ${bid}">${bid}</div>` : '';
    const label = end ? (st.result.winners.includes(p.id) ? 'wins' : 'total')
      : won ? (a.tieBreak ? 'won the tie' : 'won') : tiedLost ? 'lost the tie' : '';
    return `<div class="seat-zone rp-seat ${won ? 'won' : ''}">
      <div class="seat-head">
        <span class="avatar ${p.isBot ? 'bot' : ''}">${esc(initial(p.name))}</span>
        <span class="seat-name"><b>${esc(displayName(p.name))}</b>${p.isBot || isBotName(p.name) ? botTag(kind) : ''}${p.id === g.me && !p.isBot && !multi ? '<span class="tag you">you</span>' : ''}${!end && st.prevWinner === i ? `<span class="crown" title="Won the last auction (ties go clockwise from here)">${ICON.crown}</span>` : ''}</span>
        ${coins(p.coins)}
      </div>
      <div class="seat-status"><span class="bidslot">${token}</span><span class="bidlabel">${label}</span>
        <span class="seat-hand rp-hand" title="${end ? 'Revealed at the end' : 'Hand (secret during the game)'}"><span class="rp-cap">${end && hand.length ? 'at the end' : 'hand'}</span>${hand.map((h, k) => gemCard(h, `xs ${k === out ? 'rp-out' : ''} ${end ? 'rp-faded' : ''}`, k === out ? 'title="Revealed this round"' : '')).join('') || '<span class="empty-zone">empty</span>'}</span>
      </div>
      <div class="seat-coll">${collection(g, p) || '<span class="empty-zone">no collection</span>'}</div>
    </div>`;
  }

  function renderReplay(view, g, rev) {
    const R = rev.rounds.length;
    const idx = Math.max(0, Math.min(R, replay.idx));
    replay.idx = idx;
    const end = idx === R;
    const fr = end ? null : rev.rounds[idx];
    const st = end ? rev.final : fr.start;
    const a = fr && fr.auction;
    const nameOf = (id) => displayName(st.players.find((p) => p.id === id).name);
    spot = '';
    document.title = `Replay · ${end ? 'End' : `Round ${fr.round}`} · Gem Auction`;
    const focusId = document.activeElement && document.activeElement.id;

    const myIdx = Math.max(0, st.players.findIndex((p) => p.id === g.me));
    const order = st.players.slice(myIdx).concat(st.players.slice(0, myIdx));

    const chip = (r, i) => {
      const x = r.auction;
      const what = !x ? '' : x.lot.kind === 'treasure' ? x.taken.map((t) => gem(t)).join('') : x.lot.kind === 'loan' ? `L${x.lot.amount}` : `+${x.lot.amount}`;
      const label = !x ? `Round ${r.round}` : `Round ${r.round}: ${nameOf(x.winner)} won ${x.lot.kind === 'treasure' ? x.taken.join(' and ') : x.lot.kind === 'loan' ? `the loan of ${x.lot.amount}` : `the investment +${x.lot.amount}`} for ${x.bid}`;
      return `<button class="rp-chip k-${x ? x.lot.kind : 'none'} ${i === idx ? 'on' : ''}" id="rpf-${i}" data-frame="${i}" title="${esc(label)}" aria-label="${esc(label)}" ${i === idx ? 'aria-current="step"' : ''}>
        <span class="rp-cr">${r.round}</span><span class="rp-cw">${what}</span><span class="rp-ci">${x ? esc(nameOf(x.winner).slice(0, 3)) : ''}</span></button>`;
    };
    const timeline = `<nav class="rp-time" aria-label="Rounds"><div class="rp-strip">${rev.rounds.map(chip).join('')}
      <button class="rp-chip k-end ${end ? 'on' : ''}" id="rpf-${R}" data-frame="${R}" aria-label="End of the game" ${end ? 'aria-current="step"' : ''}><span class="rp-cr">End</span><span class="rp-cw">${ICON.crown}</span><span class="rp-ci"></span></button></div></nav>`;

    const story = end ? rpEndStory(st, g) : rpStory(st, fr, rev, g);
    const lot = end ? null : st.lot;
    const stake = stakeSlots(st, lot);
    const stage = `<section class="zone stage rp-stage" aria-label="Auction">
      <div class="zone-head"><h3>${end ? 'End of the game' : `Round ${fr.round} <span class="muted">of ${R}</span>`}</h3></div>
      <div class="stage-row">
        ${deck(st.auctionDeck.length, 'aucback', 'Auction deck', 'aucdeck')}
        <div class="lot-slot"><div class="lot-wrap">${lotCard(lot, 'lg')}</div></div>
        <div class="stage-arrow ${lot && lot.kind === 'treasure' ? '' : 'off'}" aria-hidden="true">${ICON.arrow}</div>
        <div class="offer ${lot && lot.kind === 'treasure' ? '' : 'idle'}" aria-label="Gem offer">
          ${[0, 1].map((i) => `<div class="offer-slot ${stake.includes(i) ? 'stake' : ''}">${gemCard(st.gemOffer[i], 'lg')}<span class="slot-label">${i === 0 ? '1st' : '2nd'}</span></div>`).join('')}
        </div>
        ${deck(st.gemDeck.length, 'gemback', 'Gem deck', 'gemdeck')}
      </div>
      <div class="rp-story" aria-live="polite">
        <h4 class="rp-head">${story.head}</h4>
        <dl class="rp-lines">${story.lines.map(([k, v]) => `<div class="rp-line ${k === 'Hindsight' ? 'hind' : ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      </div>
    </section>`;

    const claimed = new Map((fr ? fr.claimed : []).map((c) => [c.mission.id, c.playerId]));
    const missions = `<section class="zone missions-zone" aria-label="Missions">
      <div class="zone-head"><h3>Missions</h3></div>
      <div class="mission-grid">${st.missions.map((m) => `<div class="rp-mission ${claimed.has(m.id) ? 'claimed' : ''}">${missionCard(m, null)}${claimed.has(m.id) ? `<span class="rp-claim">→ ${esc(nameOf(claimed.get(m.id)))}</span>` : ''}</div>`).join('') || '<span class="empty-zone">All claimed</span>'}</div>
    </section>`;

    const ghosts = end ? null : Object.fromEntries(g.gemTypes.map((t) => [t, st.players.reduce((n, p) => n + p.hand.filter((x) => x === t).length, 0)]));
    const values = `<section class="zone values" aria-label="Value board">
      <div class="zone-head"><h3>Values</h3><span class="chart-tag">Chart ${esc(g.chart.id)} · ${esc(g.chart.name)}</span></div>
      ${boardHtml(g.chart, g.gemTypes, st.valueDisplay, { ghosts, next: a && a.revealed })}
      <p class="rp-legend">${end ? 'Final values: every hand is on the board.' : `Faint gems are still in hands. They all reach the board by the end, so the number after → is each colour’s final value.${a && a.revealed ? ' The gold outline is the gem revealed this round.' : ''}`}</p>
    </section>`;

    const nav = `<div class="rp-nav">
      <button id="rpPrev" ${idx === 0 ? 'disabled' : ''} aria-label="Previous round">${ICON.left}<span class="lbl">Previous</span></button>
      <div class="rp-pos"><b>${end ? 'End' : `Round ${fr.round}`}</b> <span class="muted">${end ? `after ${R} rounds` : `of ${R}`}</span><span class="rp-keys">← → to step</span></div>
      <button class="primary" id="rpNext" ${end ? 'disabled' : ''} aria-label="Next round"><span class="lbl">Next</span>${ICON.arrow}</button>
    </div>`;

    $roomInfo.innerHTML = `
      <div class="game-meta"><span class="round">Replay</span><span class="meter-label">all cards face up</span></div>
      <div class="tools"><button class="small ghost icon" id="closeReplay" title="Back to the results (Esc)" aria-label="Close the replay">${ICON.close}<span class="lbl">Close replay</span></button></div>`;
    $app.innerHTML = `<div class="replay n${order.length}" style="--n:${order.length}">
      ${timeline}
      <section class="rp-seats" aria-label="Players, clockwise">${order.map((p) => rpSeat(st, p, fr, g, end, (view.seats.find((s) => s.id === p.id) || {}).bot)).join('')}</section>
      ${missions}
      ${stage}
      ${values}
      ${nav}
    </div>`;

    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on('closeReplay', closeReplay);
    on('rpPrev', () => stepReplay(-1));
    on('rpNext', () => stepReplay(1));
    document.querySelectorAll('[data-frame]').forEach((b) => (b.onclick = () => setFrame(Number(b.dataset.frame))));
    // keep the current round in view in the strip, without scrolling the page
    const strip = document.querySelector('.rp-strip');
    const cur = document.getElementById(`rpf-${idx}`);
    if (strip && cur) strip.scrollLeft = cur.offsetLeft - (strip.clientWidth - cur.offsetWidth) / 2;
    const f = focusId && document.getElementById(focusId);
    if (f && !f.disabled) f.focus({ preventScroll: true });
  }

  function drawer(g) {
    const rounds = [];
    for (const l of g.log) {
      if (!rounds.length || rounds[rounds.length - 1].round !== l.round) rounds.push({ round: l.round, lines: [] });
      rounds[rounds.length - 1].lines.push(l.text);
    }
    return `<aside class="drawer ${drawerOpen ? 'open' : ''}" aria-label="History" ${drawerOpen ? '' : 'aria-hidden="true"'}>
      <div class="drawer-head"><h2>History</h2><button class="icon ghost" id="closeDrawer" aria-label="Close history">${ICON.close}</button></div>
      <div class="log">${rounds.reverse().map((r) => `<section><h4>Round ${r.round}</h4>${r.lines.map((t) => `<p>${esc(t)}</p>`).join('')}</section>`).join('')}</div>
    </aside>`;
  }

  function hiddenHand(g, me, view) {
    const backs = Array.from({ length: me.handCount }, (_, i) => backCard('md', `data-k="hc:${me.id}:${i}" style="--i:${i - (me.handCount - 1) / 2}"`)).join('');
    const peek = view.local && g.phase !== 'over' && !view.catchup
      ? `<div class="peek">${local.humans.map((id) => `<button class="small ghost" data-peek="${id}">${ICON.eye}<span>${esc(displayName(pname(id)))}</span></button>`).join('')}</div>` : '';
    return `<div class="fan" data-k="hand:${me.id}">${backs || '<span class="empty-zone">Empty</span>'}</div>${peek}`;
  }

  // Your hand. When you must reveal, each card is a button that says what it
  // would do to its colour's value.
  function handFan(g, me, canReveal) {
    if (!me.hand.length) return `<div class="fan" data-k="hand:${me.id}"><span class="empty-zone">Empty</span></div>`;
    const vals = g.chart.values;
    const cards = me.hand.map((h, i) => {
      const style = `style="--i:${i - (me.hand.length - 1) / 2}"`;
      if (!canReveal) return gemCard(h, 'md', `data-k="hc:${me.id}:${i}" ${style}`);
      const now = g.currentValues[h];
      const next = valueAt(vals, g.valueDisplay[h] + 1);
      const what = next === null ? `all ${PER_TYPE} ${h} would be revealed, so nobody can hold ${h}` : `${h} goes from ${now} to ${next} each`;
      return `<button class="pcard gemcard md g-${h} pickable" data-k="hc:${me.id}:${i}" ${style} data-reveal="${h}" aria-keyshortcuts="${i + 1}" aria-label="Reveal ${h}: ${what}">${gem(h)}<span class="effect"><span class="num">${now}→${next === null ? '–' : next}</span></span>${keycap(String(i + 1))}</button>`;
    }).join('');
    return `<div class="fan ${canReveal ? 'pick' : ''}" data-k="hand:${me.id}">${cards}</div>`;
  }

  function publicBar(g) {
    const names = g.waitingOn.map((id) => esc(displayName(pl(g, id).name)));
    return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">${names.length ? `Waiting for ${list(names)}…` : '…'}</div></div></div>`;
  }

  // Pass-and-play: shown in place of your controls while the table replays
  // what happened since you last had the device.
  function catchUpBar(r) {
    return `<div class="prompt catchup"><div class="prompt-main">
        <div class="prompt-title">${ICON.history}<span>Catching up <span class="muted">· what happened since you last had the device</span></span></div></div>
      <div class="catchup-end"><span class="pips" role="img" aria-label="Step ${r.step} of ${r.total}">${Array.from({ length: r.total }, (_, i) => `<i class="${i < r.step ? 'on' : ''}"></i>`).join('')}</span>
        <button class="small" id="skipCatchUp">Skip</button></div></div>`;
  }

  function dock(g, me, view, canReveal) {
    const mine = view.catchup || (view.local && !view.private) ? false
      : (g.phase === 'bidding' && g.myBid === null) || (g.phase !== 'bidding' && g.phase !== 'over' && g.waitingOn.includes(me.id));
    const multi = view.local && local.humans.length > 1;
    const who = esc(displayName(me.name));
    // (no data-k on the catch-up bar: the animations would re-enter it every round)
    return `<section class="dock ${mine ? 'acting' : ''}" data-k="seat:${me.id}" aria-label="Your area">
      <div class="dock-prompt" ${view.catchup ? '' : 'data-k="prompt"'} aria-live="polite">${view.catchup ? catchUpBar(view.catchup) : g.phase === 'over' ? overBar(g) : view.local && !view.private ? publicBar(g) : promptBar(g, me)}</div>
      <div class="dock-me">
        <div class="purse">
          <div class="purse-name"><span class="avatar me">${esc(initial(me.name))}</span><b>${who}</b>${g.prevWinner === me.id ? `<span class="crown" data-k="crown:${me.id}" title="Won the last auction">${ICON.crown}</span>` : ''}</div>
          ${coins(me.coins, 'big', `coins:${me.id}`)}
          ${me.locked ? `<div class="muted small">+ ${me.locked} locked</div>` : ''}
          <div class="purse-bid">${bidSlot(g, me)}</div>
        </div>
        <div class="hand-zone ${canReveal ? 'pick' : ''}">
          <div class="zone-head"><h3 title="Secret: only you see your hand">${ICON.lock}${multi ? `${who}’s hand` : 'Hand'}</h3>${view.local && local.peeking && !view.catchup ? '<button class="small ghost" id="hideHand">Hide</button>' : ''}</div>
          ${me.endReveal ? `<div class="fan" data-k="hand:${me.id}"><span class="revealed" title="Revealed at the end">${me.endReveal.map((h) => gem(h)).join('') || '<span class="empty-zone">Empty</span>'}</span></div>` : me.hand === null ? hiddenHand(g, me, view) : handFan(g, me, canReveal)}
          <div class="zone-note tip">Secret. You reveal one each time you win; the rest at the end.</div>
        </div>
        <div class="coll-zone">
          <div class="zone-head"><h3>Collection</h3></div>
          <div class="seat-coll">${collection(g, me)}</div>
        </div>
      </div>
    </section>`;
  }

  let lotHelpRound = null; // round whose loan/invest explainer is open
  // Tips: one-line explanations under your prompts and on the board, off by
  // default. Players who never chose get a dismissible first-game offer.
  let tipsOn = store.getItem('gemauction.tips') === '1';
  const firstBar = () => (store.getItem('gemauction.tips') === null
    ? `<div class="firstbar" role="note"><span>First game?</span><button class="small primary" id="tipsYes">Turn on tips</button><button class="small ghost" id="rulesBtn3">Rules</button><button class="small ghost icon" id="tipsNo" aria-label="Dismiss">${ICON.close}</button></div>` : '');
  let spot = ''; // "your move" spotlight on the table: '', 'reveal' or 'rps'

  // A move you just sent is shown as made right away and stays that way even
  // while older queued views are still being animated (so the bid box or the
  // hand never pops back). Forgotten if the move is refused.
  let pendingMove = null; // { key, type, value }
  const moveKey = (g) => `${g.round}:${g.phase}:${g.rps ? g.rps.round : 0}:${g.me}`;
  function withPending(g) {
    const pm = pendingMove;
    if (!pm || pm.key !== moveKey(g)) return g;
    return {
      ...g,
      players: g.players.map((p) => (p.id === g.me && pm.type === 'bid' ? { ...p, hasBid: true } : p)),
      waitingOn: g.waitingOn.filter((id) => id !== g.me),
      myBid: pm.type === 'bid' && g.myBid === null ? pm.value : g.myBid,
      rps: pm.type === 'rps' && g.rps ? { ...g.rps, myChoice: g.rps.myChoice || pm.value, chosen: [...new Set([...g.rps.chosen, g.me])] } : g.rps,
      revealing: pm.type === 'reveal',
    };
  }

  function renderGame(view) {
    const raw = view.game;
    if (replay) {
      const rev = reviewOf(raw);
      if (rev && reviewCache.key === replay.key) return renderReplay(view, raw, rev);
      replay = null; // that game is gone (new game, back to the lobby)
    }
    const g = withPending(raw);
    const myIdx = g.players.findIndex((p) => p.id === g.me);
    const me = g.players[myIdx];
    const opps = g.players.slice(myIdx + 1).concat(g.players.slice(0, myIdx));
    // The table is redrawn on every update: keep keyboard focus on the same control.
    const focusId = document.activeElement && document.activeElement.id;
    if (g.phase !== 'over') resultsHidden = false;
    const privateView = (!view.local || view.private) && !view.catchup;
    const canReveal = privateView && g.phase === 'reveal' && g.pendingReveal === me.id && !!me.hand && !g.revealing;
    const myRps = privateView && g.phase === 'rps' && g.rps.tied.includes(me.id) && !g.rps.myChoice;
    const myBid = privateView && g.phase === 'bidding' && g.myBid === null;
    spot = canReveal ? 'reveal' : myRps ? 'rps' : '';
    document.title = `${canReveal || myRps || myBid ? '● Your move · ' : ''}Gem Auction`;

    // once won, the auction card leaves the slot (it is the winner's now)
    const onAuction = g.lot && !(g.lastAuction && g.lastAuction.round === g.round) ? g.lot : null;
    const helpable = !!onAuction && onAuction.kind !== 'treasure';
    const won = g.players.reduce((a, p) => a + Object.values(p.gems).reduce((x, y) => x + y, 0), 0);
    const pct = Math.round((won / Math.max(1, won + g.gemsLeft)) * 100);
    $roomInfo.innerHTML = `
      <div class="game-meta">
        ${view.local ? '' : `<span class="chip room-chip" title="Room code">${esc(view.code)}</span>`}
        <span class="round">Round ${g.round}</span>
        <span class="meter" role="img" aria-label="${g.gemsLeft} gems left to auction"><i style="width:${pct}%"></i></span>
        <span class="meter-label">${g.gemsLeft} gem${g.gemsLeft === 1 ? '' : 's'} left</span>
      </div>
      <div class="tools">
        <button class="small ghost icon" id="rulesBtn" title="How to play" aria-label="How to play">${ICON.help}<span class="lbl">Rules</span></button>
        <button class="small ghost icon" id="openDrawer" title="History (H)" aria-label="History" aria-keyshortcuts="H">${ICON.history}<span class="lbl">History</span></button>
        <button class="small ghost icon" id="speedBtn" title="Animation speed (click to change)" aria-label="Animation speed: ${speedName}">${ICON.speed}<span class="lbl">${speedLabel()}</span></button>
        ${view.local ? `<button class="small ghost icon" id="quitLocal" title="Quit this game" aria-label="Quit">${ICON.exit}<span class="lbl">Quit</span></button>`
          : `<button class="small ghost icon ${leaveArmed() ? 'armed' : ''}" id="leaveGame" title="${session.mode === 'host' ? 'Close the room for everyone' : 'Leave the game: a bot takes your seat'}" aria-label="Leave">${ICON.exit}<span class="lbl">${leaveArmed() ? 'Click again to leave' : 'Leave'}</span></button>`}
      </div>`;
    $app.innerHTML = `${firstBar()}
      <div class="table n${opps.length} phase-${g.phase} ${spot ? `spot-${spot}` : ''} ${tipsOn ? 'tips-on' : ''}">
        <section class="opps" aria-label="Other players, clockwise from your left">${opps.map((p) => seat(g, p, (view.seats.find((s) => s.id === p.id) || {}).bot)).join('')}</section>
        <section class="zone missions-zone" aria-label="Missions">
          <div class="zone-head"><h3>Missions</h3></div>
          <div class="mission-grid">${g.missions.map((m) => missionCard(m, me)).join('') || '<span class="empty-zone">All claimed</span>'}</div>
          <p class="zone-note tip">The first player to collect the gems shown takes the card; it scores at the end.</p>
        </section>
        ${stage(g, onAuction, helpable)}
        ${valueBoard(g, me, canReveal)}
        ${dock(g, me, view, canReveal)}
        <div class="fx-layer"></div>
      </div>
      ${drawer(g)}
      ${rulesOpen ? rulesModal() : ''}
      ${keysOpen ? keysModal() : ''}
      ${g.phase === 'over' && !resultsHidden ? resultsModal(g, view) : ''}`;
    const refocus = focusId && document.getElementById(focusId);
    if (refocus) {
      refocus.focus({ preventScroll: true });
      // focus() puts the caret at the start (number boxes can't set it):
      // setting the value again moves it to the end, so typing carries on there
      if (refocus.id === 'bid') { const v = refocus.value; refocus.value = ''; refocus.value = v; }
    }

    // Grey out your controls once you act: the table may still be animating
    // the previous move, so the next view can take a moment. They stay off
    // until that view replaces them, or come back if the move was refused
    // (every refusal shows an error toast).
    const sent = () => {
      const els = [document.querySelector('[data-k="prompt"]'), document.querySelector('.fan.pick')].filter(Boolean);
      els.forEach((e) => e.classList.add('sent'));
      setTimeout(() => els.forEach((e) => e.classList.remove('sent')), 12000);
    };
    const bid = document.getElementById('bid');
    if (bid) {
      const submit = () => {
        const amount = parseInt(bid.value || '0', 10);
        sent();
        if (Number.isInteger(amount) && amount >= 0 && amount <= me.bidCap) pendingMove = { key: moveKey(raw), type: 'bid', value: amount };
        act({ type: 'bid', amount });
      };
      bid.oninput = () => { bidDraft = bid.value; };
      document.getElementById('bidBtn').onclick = submit; // Enter in the box: see the keyboard section
      document.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => stepBid(Number(b.dataset.step))));
    }
    document.querySelectorAll('[data-rps]').forEach((b) => (b.onclick = () => {
      sent(); pendingMove = { key: moveKey(raw), type: 'rps', value: b.dataset.rps }; act({ type: 'rps', choice: b.dataset.rps });
    }));
    document.querySelectorAll('[data-reveal]').forEach((b) => (b.onclick = () => {
      sent(); pendingMove = { key: moveKey(raw), type: 'reveal', value: b.dataset.reveal }; act({ type: 'reveal', gem: b.dataset.reveal });
    }));
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    const setDrawer = (open) => {
      drawerOpen = open;
      const d = document.querySelector('.drawer');
      if (d) { d.classList.toggle('open', open); d.toggleAttribute('aria-hidden', !open); }
    };
    on('openDrawer', () => setDrawer(!drawerOpen));
    on('closeDrawer', () => setDrawer(false));
    on('hideResults', () => { resultsHidden = true; redraw(); });
    document.querySelectorAll('[data-replay]').forEach((b) => (b.onclick = () => openReplay(Number(b.dataset.replay))));
    on('showResults', () => { resultsHidden = false; redraw(); });
    on('speedBtn', () => cycleSpeed(document.getElementById('speedBtn')));
    const setTips = (v) => {
      tipsOn = v;
      store.setItem('gemauction.tips', v ? '1' : '0');
      const t = $app.querySelector('.table');
      if (t) t.classList.toggle('tips-on', v);
      document.querySelectorAll('.tip-btn').forEach((b) => { b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); b.title = v ? 'Hide tips' : 'Explain'; });
      const fb = $app.querySelector('.firstbar');
      if (fb) fb.remove();
    };
    on('tipBtn', () => setTips(!tipsOn));
    on('tipsYes', () => setTips(true));
    on('tipsNo', () => setTips(false));
    wireRules();
    wireKeys();
    const toggleHelp = (open) => {
      lotHelpRound = open ? g.round : null;
      const el = document.getElementById('lotExplain');
      if (el) el.classList.toggle('hidden', !open);
    };
    on('lotHelp', (e) => { e.stopPropagation(); toggleHelp(lotHelpRound !== g.round); });
    on('lotExplainClose', () => toggleHelp(false));
    if (view.local) {
      on('skipCatchUp', () => endCatchUp(true));
      on('rematch', () => startLocal(local.setup));
      on('exit', () => quitLocal('device'));
      on('hideHand', () => { local.peeking = false; local.viewer = null; localStep(); });
      document.querySelectorAll('[data-peek]').forEach((b) => (b.onclick = () => { local.curtain = { id: b.dataset.peek, peek: true }; renderLocal(); }));
      on('quitLocal', () => confirmClick(document.getElementById('quitLocal'), quitLocal));
    } else {
      on('rematch', () => request('rematch'));
      on('exit', leaveGame);
      on('leaveGame', () => {
        if (leaveArmed()) return leaveGame();
        leaveArmedUntil = Date.now() + 3000;
        const b = document.getElementById('leaveGame');
        b.classList.add('armed');
        b.querySelector('.lbl').textContent = 'Click again to leave';
        setTimeout(() => { const x = document.getElementById('leaveGame'); if (x && !leaveArmed()) { x.classList.remove('armed'); x.querySelector('.lbl').textContent = 'Leave'; } }, 3100);
      });
    }
  }

  // ---------- keyboard ----------
  // keys.js decides what a key means from what is on screen; this reads the
  // page for it and acts, by clicking the same buttons a mouse would, so a
  // key goes through the same checks (a move already sent, a refused move).
  const Keys = window.GemKeys;
  // The pass-the-device screen ignores Enter for this long after it appears,
  // so the previous player's extra Enter can't show the next player's cards.
  const CURTAIN_GUARD = 600;
  const MODALS = { rulesModal: 'rules', keysModal: 'keys' };

  let keysOpen = false;
  let keysReturn = null; // id of what had focus before the shortcuts opened
  function keysModal() {
    const groups = Keys.SHEET.map(([title, rows]) => `<section class="keys-group"><h3>${esc(title)}</h3>
      <dl class="keys-list">${rows.map(([ks, what]) => `<dt>${ks.map((k) => `<kbd class="keycap">${esc(k)}</kbd>`).join('')}</dt><dd>${esc(what)}</dd>`).join('')}</dl></section>`).join('');
    return `<div class="modal" id="keysModal" role="dialog" aria-modal="true" aria-labelledby="keysTitle"><div class="modal-card keys-card">
      <div class="modal-head"><h2 id="keysTitle">Keyboard shortcuts</h2><button class="icon ghost" id="closeKeys" aria-label="Close">${ICON.close}</button></div>
      ${groups}</div></div>`;
  }
  function wireKeys() {
    const m = document.getElementById('keysModal');
    if (!m) return;
    m.onclick = (e) => { if (e.target === m) setKeys(false); };
    document.getElementById('closeKeys').onclick = () => setKeys(false);
  }
  function setKeys(open) {
    keysOpen = open;
    const m = document.getElementById('keysModal');
    if (open && !m) {
      keysReturn = document.activeElement && document.activeElement.id;
      $app.insertAdjacentHTML('beforeend', keysModal());
      wireKeys();
      document.getElementById('closeKeys').focus();
    } else if (!open && m) {
      m.remove();
      const back = keysReturn && document.getElementById(keysReturn);
      if (back) back.focus();
      keysReturn = null;
    }
  }

  // Bid box: one more / one less (also the − and + buttons), within 0..max.
  function stepBid(delta) {
    const bid = document.getElementById('bid');
    if (!bid) return;
    const v = (parseInt(bid.value || '0', 10) || 0) + delta;
    bid.value = bidDraft = String(Math.max(0, Math.min(Number(bid.max), v)));
  }

  function keyContext() {
    const a = document.activeElement;
    const tag = a ? a.tagName : '';
    const focus = !a || a === document.body ? null : a.id === 'bid' ? 'bid'
      : a.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ? 'field' : 'button';
    const top = [...$app.querySelectorAll('.modal')].pop(); // same z-index: the last one is on top
    // your controls are greyed out (and ignored) once a move is sent
    const prompt = $app.querySelector('.dock > [data-k="prompt"]');
    const live = !!prompt && !prompt.classList.contains('sent');
    const cards = $app.querySelectorAll('.fan.pick [data-reveal]').length;
    const curtain = document.querySelector('.curtain');
    return {
      table: !!$app.querySelector('.table'),
      focus,
      curtain: curtain ? { ready: performance.now() - curtainAt >= CURTAIN_GUARD, peek: !!document.getElementById('curtainCancel') } : null,
      modal: top ? MODALS[top.id] || (top.dataset.k === 'results' ? 'results' : 'other') : null,
      replay: !!replay && !!$app.querySelector('.replay'),
      drawer: !!$app.querySelector('.drawer.open'),
      explainer: !!$app.querySelector('#lotExplain:not(.hidden)'),
      catchup: !!document.getElementById('skipCatchUp'),
      move: !live ? null
        : document.getElementById('bidBtn') ? { kind: 'bid' }
          : prompt.querySelector('[data-rps]') ? { kind: 'rps' }
            : cards ? { kind: 'reveal', cards } : null,
    };
  }

  function closeLayer(what) {
    if (what === 'keys') return setKeys(false);
    if (what === 'rules') { rulesOpen = false; const m = document.getElementById('rulesModal'); if (m) m.remove(); return; }
    if (what === 'replay') return closeReplay();
    const btn = document.getElementById({ results: 'hideResults', drawer: 'closeDrawer', explainer: 'lotExplainClose', catchup: 'skipCatchUp' }[what]);
    if (btn) btn.click();
  }

  function runKey(c) {
    const click = (el) => { if (el && !el.disabled) el.click(); };
    const bid = document.getElementById('bid');
    switch (c.cmd) {
      case 'curtain-go': return click(document.getElementById('curtainGo'));
      case 'curtain-cancel': return click(document.getElementById('curtainCancel'));
      case 'rps': return click($app.querySelector(`.dock [data-rps="${c.arg}"]`));
      case 'reveal': return click($app.querySelectorAll('.fan.pick [data-reveal]')[c.arg]);
      case 'bid-submit': return click(document.getElementById('bidBtn'));
      // focus first: setting the value afterwards leaves the caret at its end
      case 'bid-type': if (bid) { bid.focus(); bid.value = bidDraft = c.arg; } return;
      case 'bid-step': if (bid) { bid.focus(); stepBid(c.arg); } return;
      case 'bid-focus': if (bid) { bid.focus(); bid.select(); } return;
      case 'blur': return document.activeElement && document.activeElement.blur();
      case 'close': return closeLayer(c.arg);
      case 'toggle':
        if (c.arg === 'drawer') return click(document.getElementById('openDrawer'));
        return setKeys(!keysOpen);
      default: // 'swallow': a key the bid box would wrongly accept
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    const c = Keys.resolve({ key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, repeat: e.repeat }, keyContext());
    if (!c) return;
    e.preventDefault();
    runKey(c);
  });

  // Replay: arrow keys step through the rounds, Home / End jump to the ends.
  document.addEventListener('keydown', (e) => {
    if (!replay || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target && e.target.closest && e.target.closest('input, select, textarea, [contenteditable]')) return;
    if (document.getElementById('rulesModal')) return;
    const n = reviewCache.rev ? reviewCache.rev.rounds.length : 0;
    if (e.key === 'ArrowLeft') stepReplay(-1);
    else if (e.key === 'ArrowRight') stepReplay(1);
    else if (e.key === 'Home') setFrame(0);
    else if (e.key === 'End') setFrame(n);
    else return;
    e.preventDefault();
  });

  // ---------- pacing ----------
  // Updates are shown one at a time: each waits until the table has finished
  // animating the previous one, so a quick run of bot moves plays out in order.
  const fx = window.GemAnim.create({ esc, lotCard });
  const SPEEDS = { normal: 1, slow: 1.6, fast: 0.5, off: 0 };
  let speedName = store.getItem('gemauction.speed')
    || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'normal');
  if (!(speedName in SPEEDS)) speedName = 'normal';
  fx.setSpeed(SPEEDS[speedName]);
  const speedLabel = () => cap(speedName);
  function cycleSpeed(btn) {
    const names = Object.keys(SPEEDS);
    speedName = names[(names.indexOf(speedName) + 1) % names.length];
    store.setItem('gemauction.speed', speedName);
    fx.setSpeed(SPEEDS[speedName]);
    if (btn) {
      const l = btn.querySelector('.lbl');
      (l || btn).textContent = speedLabel();
      btn.setAttribute('aria-label', `Animation speed: ${speedName}`);
    }
    if (!SPEEDS[speedName]) { busyUntil = 0; pump(); }
  }

  let shown = null; // the view on screen (a snapshot)
  const queue = [];
  let busyUntil = 0;
  let pumpTimer = null;
  const snap = (v) => JSON.parse(JSON.stringify(v));
  // How long until the table catches up with the latest update.
  const lag = () => Math.max(0, busyUntil - performance.now()) + queue.length * 800;

  // Draws a game view; with `animate`, replays what changed since the last one.
  function draw(v, animate) {
    const prev = shown && shown.game;
    const rects = fx.capture();
    fx.finish();
    renderGame(v);
    shown = snap(v);
    let d = 0;
    if (animate && !document.hidden) {
      try { d = fx.play(prev, shown.game, rects); } catch (e) { console.error('animation failed', e); fx.finish(); d = 0; }
    }
    busyUntil = performance.now() + d;
    // "your move" spotlight: dim the rest of the table once it has finished moving
    clearTimeout(spotTimer);
    const table = $app.querySelector('.table');
    if (table && spot) spotTimer = setTimeout(() => {
      table.classList.add('spot-on');
      // phones: bring the value board (where the gem lands) into view above the dock
      const vb = table.querySelector('.values');
      const dk = table.querySelector('.dock');
      if (spot === 'reveal' && vb && dk && window.matchMedia('(max-width: 720px)').matches) {
        const gap = vb.getBoundingClientRect().bottom - dk.getBoundingClientRect().top + 8;
        if (gap > 0) window.scrollBy({ top: gap, behavior: speedName === 'off' ? 'auto' : 'smooth' });
      }
    }, d ? d + 150 : 30);
    return d;
  }
  let spotTimer = null;
  // Redraws what is on screen (after a UI toggle), cutting any animation short.
  function redraw() {
    if (local && local.catchup) { // keep catching up after the redraw
      clearTimeout(local.catchup.timer);
      drawCatchUp(false);
      local.catchup.timer = setTimeout(catchUpNext, 600);
      return;
    }
    if (local) return renderLocal();
    if (shown && shown.game) { draw(shown, false); pump(); }
  }
  function enqueue(v) { queue.push(snap(v)); pump(); }
  function pump() {
    clearTimeout(pumpTimer);
    pumpTimer = null;
    if (!queue.length) return;
    const wait = busyUntil - performance.now();
    if (wait > 0 && !document.hidden) { pumpTimer = setTimeout(pump, wait); return; }
    // far behind, or the tab is hidden: skip to the latest
    const v = document.hidden || queue.length > 8 ? queue.splice(0).pop() : queue.shift();
    if (v.game) {
      if (draw(v, true)) busyUntil += 250;
    } else {
      fx.finish();
      shown = null;
      busyUntil = 0;
      replay = null;
      if (view && !view.game) { $roomInfo.innerHTML = lobbyInfo(view.code); renderLobby(); }
    }
    if (queue.length) pump();
  }
  function resetPacing() {
    replay = null;
    queue.length = 0;
    clearTimeout(pumpTimer);
    clearTimeout(curtainTimer);
    pumpTimer = null;
    fx.finish();
    shown = null;
    busyUntil = 0;
  }
  document.addEventListener('visibilitychange', () => pump());

  function render() {
    if (local) return renderLocal();
    if (!session) { resetPacing(); return renderHome(); }
    if (!view) {
      resetPacing();
      $roomInfo.innerHTML = '';
      $app.innerHTML = `<div class="connecting"><span class="token wait"><i></i><i></i><i></i></span><span>Connecting…</span><button class="small ghost" id="cancelConn">Cancel</button></div>`;
      document.getElementById('cancelConn').onclick = () => (session.mode ? leaveNet() : leaveLocal());
      return;
    }
    if (!view.seats.some((s) => s.id === view.me)) return session.mode ? leaveNet('You were removed from the room.') : leaveLocal('You were removed from the room.');
    enqueue(view);
  }

  // Joining a different room via link drops the saved session.
  const linkRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
  if (session && linkRoom && linkRoom !== session.code) saveSession(null);
  if (session && session.mode === 'host') {
    const saved = JSON.parse(store.getItem(HOST_KEY) || 'null');
    if (saved && saved.code === session.code) (IN_ARTIFACT ? openHostRoom : openHost)(saved); else saveSession(null);
  } else if (session && session.mode === 'guest') (IN_ARTIFACT ? openGuestRoom : openGuest)();
  else if (session && STATIC) saveSession(null);
  else if (session) connect();
  render();
})();
