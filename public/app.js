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
  function confirmClick(btn, fn) {
    if (btn.dataset.armed) return fn();
    const old = btn.textContent;
    btn.dataset.armed = '1';
    btn.textContent = 'Click again to confirm';
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = old; } }, 3000);
  }

  let session = JSON.parse(store.getItem(KEY) || 'null'); // { code, token, playerId }
  let view = null;
  let es = null;
  let bidDraft = '';
  let bidDraftRound = -1;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gem = (g, cls = '') => `<span class="gem ${g || 'empty'} ${cls}" title="${g || 'empty'}"></span>`;
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.remove('hidden');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => $toast.classList.add('hidden'), 3500);
  }

  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Request failed');
    return data;
  }
  const act = (action) => (local ? localAct(action) : request('act', action));
  const postAct = (action) => post(`/api/room/${session.code}/action`, { token: session.token, action }).catch((e) => toast(e.message));
  const lobby = (op, extra = {}) => request('lobby', { op, ...extra });

  // ---------- play on this device (pass-and-play) ----------
  // The rules engine runs in the browser. Secret moves (bids, hand reveals,
  // rock-paper-scissors) happen behind a "pass the device to …" screen; while
  // only bots are thinking the table is shown with every hand hidden.
  const STATIC = !!window.GEM_STATIC;
  const Engine = window.GemEngine;
  const Bot = window.GemBot;
  const LOCAL_KEY = 'gemauction.localgame';
  let local = null; // { state, humans, viewer, anchor, curtain, peeking, setup, timer }

  const isHuman = (id) => local.humans.includes(id);
  const pname = (id) => local.state.players.find((p) => p.id === id).name;

  function startLocal(setup) {
    const seats = setup.names.map((n, i) => ({ id: 'h' + i, name: n, isBot: false }));
    ['Ada', 'Bix', 'Cleo', 'Dorn'].slice(0, setup.bots).forEach((n, i) => seats.push({ id: 'b' + i, name: `${n} (bot)`, isBot: true }));
    for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seats[i], seats[j]] = [seats[j], seats[i]]; }
    const state = Engine.createGame(seats, { chart: setup.chart });
    local = { state, setup, humans: seats.filter((s) => !s.isBot).map((s) => s.id), viewer: null, anchor: null, curtain: null, peeking: false, timer: null };
    local.anchor = local.humans[0];
    store.setItem('gemauction.localsetup', JSON.stringify(setup));
    localStep();
  }

  function resumeLocal() {
    const saved = JSON.parse(store.getItem(LOCAL_KEY) || 'null');
    if (!saved) return;
    local = { ...saved, viewer: null, curtain: null, peeking: false, timer: null };
    localStep();
  }

  function quitLocal() {
    if (local) clearTimeout(local.timer);
    local = null; view = null;
    store.removeItem(LOCAL_KEY);
    render();
  }

  function localAct(action) {
    try { Engine.applyAction(local.state, local.viewer, action); } catch (e) { toast(e.message); return; }
    local.peeking = false;
    localStep();
  }

  function localStep() {
    const s = local.state;
    clearTimeout(local.timer);
    local.timer = null;
    store.setItem(LOCAL_KEY, JSON.stringify({ state: s, setup: local.setup, humans: local.humans, anchor: local.anchor }));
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
    const botId = waiting.find((id) => !isHuman(id));
    if (botId) {
      const delay = s.phase === 'bidding' ? 300 + Math.random() * 500 : 900 + Math.random() * 700;
      local.timer = setTimeout(() => {
        const a = Bot.decide(s, botId);
        if (a) Engine.applyAction(s, botId, a);
        localStep();
      }, delay);
    }
    renderLocal();
  }

  function renderLocal() {
    const g = Engine.viewFor(local.state, local.viewer);
    g.me = local.anchor;
    view = {
      code: null, local: true, private: !!local.viewer, hostId: local.anchor, me: local.anchor,
      seats: local.state.players.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot, online: true })),
      game: g,
    };
    renderGame();
    if (local.curtain) $app.insertAdjacentHTML('beforeend', curtainHtml(g, local.curtain));
    const go = document.getElementById('curtainGo');
    if (go) go.onclick = () => {
      local.viewer = local.anchor = local.curtain.id;
      local.peeking = !!local.curtain.peek;
      local.curtain = null;
      renderLocal();
    };
    const cancel = document.getElementById('curtainCancel');
    if (cancel) cancel.onclick = () => { local.curtain = null; renderLocal(); };
  }

  function curtainHtml(g, c) {
    const name = esc(pname(c.id));
    const la = g.lastAuction;
    const who = (id) => esc(pname(id));
    let task = '';
    if (c.peek) task = 'Take a look at your hand.';
    else if (g.phase === 'bidding') task = `Your secret bid on the ${g.lot.kind === 'treasure' ? `treasure (${g.lot.effectiveGems} gem${g.lot.effectiveGems > 1 ? 's' : ''})` : g.lot.kind === 'loan' ? `loan of ${g.lot.amount}` : `investment of +${g.lot.amount}`}.`;
    else if (g.phase === 'reveal') task = 'You won the auction: reveal a gem from your hand.';
    else if (g.phase === 'rps') task = 'Tie! Play rock, paper, scissors.';
    let recap = '';
    if (g.phase === 'rps' && g.revealedBids) {
      recap = `<div class="recap">Bids: ${Object.entries(g.revealedBids).map(([id, b]) => `${who(id)} <b>${b}</b>`).join(' · ')}</div>`;
    } else if (la && !c.peek && la.round >= g.round - 1) {
      const kind = la.lot.kind === 'treasure' ? 'the treasure' : la.lot.kind === 'loan' ? `the loan of ${la.lot.amount}` : `the investment of +${la.lot.amount}`;
      recap = `<div class="recap"><div>${who(la.winner)} won ${kind} for <b>${la.bid}</b>${la.taken.length ? ` ${la.taken.map((x) => gem(x, 'sm')).join('')}` : ''}${la.revealed ? ` · revealed ${gem(la.revealed, 'sm')}` : ''}</div>
        <div class="muted small">Bids: ${Object.entries(la.bids).map(([id, b]) => `${who(id)} ${b}`).join(' · ')}</div></div>`;
    }
    return `<div class="curtain"><div class="curtain-card">
      <div class="muted">Pass the device to</div>
      <div class="curtain-name">${name}</div>
      ${recap}
      <div>${task}</div>
      <button class="primary big" id="curtainGo">I'm ${name}, show my cards</button>
      ${c.peek ? '<button id="curtainCancel">Cancel</button>' : ''}
    </div></div>`;
  }

  function renderLocalSetup() {
    const charts = window.GemConfig.VALUE_CHARTS;
    const saved = JSON.parse(store.getItem('gemauction.localsetup') || 'null') || { names: ['', ''], bots: 2, chart: 'A' };
    const hasSaved = !!store.getItem(LOCAL_KEY);
    return `<div class="card stack" id="localCard">
      <h2>Play on this device</h2>
      <div class="muted">Sit together and pass the device for secret bids. Bots fill the empty seats.</div>
      ${hasSaved ? '<button class="primary" id="resumeLocal">Continue the unfinished game</button>' : ''}
      <div class="stack" id="humans">${saved.names.map((n, i) => `<div class="row"><input class="hname" maxlength="16" placeholder="Player ${i + 1}" value="${esc(n)}">${i > 0 ? '<button class="small rm">×</button>' : ''}</div>`).join('')}</div>
      <div class="row"><button class="small" id="addHuman">+ Add a person</button></div>
      <div class="row">Bots <select id="bots"></select> <span class="muted small" id="total"></span></div>
      <div class="row">Value chart <select id="chart">${Object.entries(charts).map(([id, c]) => `<option value="${id}" ${saved.chart === id ? 'selected' : ''}>${id} · ${esc(c.name)} (${c.values.join(' ')})</option>`).join('')}</select></div>
      <button class="primary" id="startLocal">Start game</button>
    </div>`;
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
      $h.insertAdjacentHTML('beforeend', `<div class="row"><input class="hname" maxlength="16" placeholder="Player ${k + 1}"><button class="small rm">×</button></div>`);
      sync();
    };
    sync();
    document.getElementById('startLocal').onclick = () => startLocal({ names: names(), bots: Number($bots.value), chart: document.getElementById('chart').value });
    const r = document.getElementById('resumeLocal');
    if (r) r.onclick = resumeLocal;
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
      const delay = r.game.phase === 'bidding' ? 400 + Math.random() * 600 : 900 + Math.random() * 700;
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

  function connect() {
    if (es) es.close();
    es = new EventSource(`/api/room/${session.code}/stream?token=${encodeURIComponent(session.token)}`);
    es.onmessage = (e) => { view = JSON.parse(e.data); render(); };
    es.onerror = async () => {
      // A 403/404 closes the stream for good: check whether the room still exists.
      if (es.readyState === EventSource.CLOSED) {
        const r = await fetch(`/api/room/${session.code}/check?token=${encodeURIComponent(session.token)}`).catch(() => null);
        if (!r || r.status === 404 || r.status === 403) { leaveLocal('That room is no longer available.'); }
        else setTimeout(connect, 1500);
      }
    };
  }

  function leaveLocal(msg) {
    if (es) es.close();
    es = null; view = null;
    saveSession(null);
    setUrl('/');
    if (msg) toast(msg);
    render();
  }

  // ---------- screens ----------

  function renderHome() {
    $roomInfo.innerHTML = '';
    const params = new URLSearchParams(location.search);
    const preset = (params.get('room') || '').toUpperCase();
    const savedName = store.getItem('gemauction.name') || '';
    $app.innerHTML = `
      <div class="center">
        <div class="card stack">
          <h2>Play online</h2>
          <div class="muted">Each person on their own phone or computer. One creates a room, the others join with its code.${IN_ARTIFACT ? ' Everyone must be signed in to Claude, and the owner shares this page with the others as Contributor (Share button).' : ''}</div>
          <label class="stack">Your name <input id="name" maxlength="20" value="${esc(savedName)}" autofocus></label>
          <div class="row"><button class="primary" id="create">Create a room</button></div>
          <hr style="border-color:var(--line);width:100%">
          <div class="row"><input id="code" placeholder="ROOM" maxlength="4" style="width:100px;text-transform:uppercase" value="${esc(preset)}"><button id="join">Join room</button></div>
        </div>
        ${renderLocalSetup()}
        <div class="card rules">
          <h3>How it plays</h3>
          <ul>
            <li>3–5 players. Each round one auction card is revealed and everyone bids secretly at the same time.</li>
            <li>Treasure cards win you gems from the offer. Loans give coins now, repaid at the end. Investments lock your bid and pay it back with interest.</li>
            <li>The winner reveals one secret gem from their hand into the value display — that is what sets each colour's final value on the chart.</li>
            <li>Complete missions with gems in your collection. The game ends when the last gem is auctioned. Most coins wins.</li>
          </ul>
        </div>
      </div>`;
    wireLocalSetup();
    const name = () => { const n = document.getElementById('name').value.trim(); store.setItem('gemauction.name', n); return n; };
    document.getElementById('create').onclick = async () => {
      if (STATIC) return hostRoom(name());
      try { const r = await post('/api/create', { name: name() }); saveSession(r); setUrl(`/?room=${r.code}`); connect(); }
      catch (e) { toast(e.message); }
    };
    document.getElementById('join').onclick = async () => {
      if (STATIC) return joinRoom(document.getElementById('code').value, name());
      try {
        const r = await post('/api/join', { code: document.getElementById('code').value.trim(), name: name() });
        saveSession(r); setUrl(`/?room=${r.code}`); connect();
      } catch (e) { toast(e.message); }
    };
  }

  function renderLobby() {
    const isHost = view.hostId === view.me;
    const link = IN_ARTIFACT ? view.code : inviteLink(view.code);
    const charts = view.charts;
    $app.innerHTML = `
      <div class="center" style="max-width:620px">
        <div class="card stack">
          <div class="row" style="justify-content:space-between">
            <div><div class="muted">Room code</div><div class="code">${view.code}</div></div>
            <button id="copy">${IN_ARTIFACT ? 'Copy code' : 'Copy invite link'}</button>
          </div>
          <h3>Players (${view.seats.length}/5, seating order = clockwise)</h3>
          <div class="seats">
            ${view.seats.map((s) => `
              <div class="seat"><span><span class="dot ${s.online ? 'on' : ''}"></span>${esc(s.name)}${s.id === view.hostId ? ' <span class="badge">host</span>' : ''}${s.id === view.me ? ' <span class="badge">you</span>' : ''}</span>
              ${isHost && s.id !== view.hostId ? `<button class="small" data-kick="${s.id}">Remove</button>` : ''}</div>`).join('')}
          </div>
          ${isHost ? `<div class="row"><button id="addBot" ${view.seats.length >= 5 ? 'disabled' : ''}>+ Add bot</button><button id="shuffle">Shuffle seats</button></div>` : ''}
          <h3>Value chart</h3>
          <table class="chart">
            <tr><th></th>${[0, 1, 2, 3, 4, 5, 6].map((i) => `<th>${i}</th>`).join('')}</tr>
            ${Object.entries(charts).map(([id, c]) => `
              <tr><td class="lbl">${isHost ? `<label><input type="radio" name="chart" value="${id}" ${view.chart === id ? 'checked' : ''}> ` : (view.chart === id ? '▶ ' : '')}<b>${id}</b> ${esc(c.name)}${isHost ? '</label>' : ''}</td>
              ${c.values.map((v) => `<td class="${view.chart === id ? 'cur' : ''}">${v}</td>`).join('')}</tr>`).join('')}
          </table>
          <div class="muted" style="font-size:12px">Columns: number of that colour in the value display at game end → coins per gem. Chart A is recommended for a first game.</div>
          <div class="row" style="justify-content:space-between">
            <button id="leave">Leave</button>
            ${isHost ? `<button class="primary" id="start" ${view.seats.length < 3 ? 'disabled' : ''}>Start game</button>` : '<span class="muted">Waiting for the host to start…</span>'}
          </div>
          ${view.seats.length < 3 ? '<div class="muted">At least 3 players are needed. Share the link or add bots.</div>' : ''}
        </div>
      </div>`;
    document.getElementById('copy').onclick = () => navigator.clipboard.writeText(link).then(() => toast('Copied')).catch(() => toast(link));
    document.getElementById('leave').onclick = async () => {
      if (session.mode === 'host') { confirmClick(document.getElementById('leave'), () => leaveNet()); return; }
      if (session.mode === 'guest') { lobby('leave'); setTimeout(() => leaveNet(), 300); return; }
      await lobby('leave'); leaveLocal();
    };
    if (isHost) {
      document.getElementById('addBot').onclick = () => lobby('addBot');
      document.getElementById('shuffle').onclick = () => lobby('shuffleSeats');
      document.getElementById('start').onclick = () => lobby('start');
      document.querySelectorAll('[data-kick]').forEach((b) => (b.onclick = () => lobby('kick', { playerId: b.dataset.kick })));
      document.querySelectorAll('input[name=chart]').forEach((r) => (r.onchange = () => lobby('chart', { chart: r.value })));
    }
  }

  // ---------- table view ----------
  // Structure: opponents around the edge, shared cards in the middle,
  // your own private hand / coins / collection along the bottom.

  let drawerOpen = false;
  let chartZoom = false;

  const gemCard = (g, size = '', extra = '') => `<div class="pcard gemcard ${size} ${g ? '' : 'slot-empty'}" ${extra}>${g ? gem(g) : ''}</div>`;
  const backCard = (size = '') => `<div class="pcard back ${size}"></div>`;
  const deck = (count, kind, label) => `
    <div class="deck ${kind}" title="${label}: ${count} left">
      ${count ? `<div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div>` : '<div class="pcard slot-empty"></div>'}
      <span class="count">${count}</span>
    </div>`;

  function lotCard(lot, size = '') {
    if (!lot) return '<div class="pcard slot-empty"></div>';
    if (lot.kind === 'treasure') {
      const n = lot.effectiveGems;
      return `<div class="pcard lot treasure ${size}" title="Treasure: take ${n} gem${n > 1 ? 's' : ''} from the offer"><div class="kind">Treasure</div><div class="pips">${'◆'.repeat(lot.gems)}</div>${n < lot.gems ? '<div class="sub">counts as 1</div>' : ''}</div>`;
    }
    if (lot.kind === 'loan') return `<div class="pcard lot loan ${size}" title="Loan: take ${lot.amount} now, repay ${lot.amount} at the end"><div class="kind">Loan</div><div class="amt">${lot.amount}</div></div>`;
    return `<div class="pcard lot invest ${size}" title="Invest: your bid is locked here and returned with +${lot.amount} at the end"><div class="kind">Invest</div><div class="amt">+${lot.amount}</div></div>`;
  }

  const coins = (n, cls = '') => `<div class="coins ${cls}" title="${n} coins"><span class="coin"></span><b>${n}</b></div>`;

  function missionCard(m, size = '') {
    const req = Object.entries(m.required).flatMap(([g, c]) => Array(c).fill(g)).map((g) => gem(g, 'sm')).join('');
    return `<div class="pcard mission ${size}" title="Mission: worth ${m.reward}"><div class="req">${req}</div><div class="reward">${m.reward}</div></div>`;
  }

  // Gems in a collection as small stacks per colour, plus loan/invest/mission cards.
  function collection(g, p, size) {
    const stacks = g.gemTypes.filter((t) => p.gems[t]).map((t) => `
      <div class="cstack" style="--n:${Math.min(p.gems[t], 4)}">${Array.from({ length: Math.min(p.gems[t], 4) }, () => gemCard(t, size)).join('')}${p.gems[t] > 1 ? `<span class="badge-n">${p.gems[t]}</span>` : ''}</div>`).join('');
    const others = [
      ...p.loans.map((l) => `<div class="pcard lot loan ${size}" title="Loan: repay ${l.amount} at the end"><div class="kind">Loan</div><div class="amt">−${l.amount}</div></div>`),
      ...p.invests.map((i) => `<div class="pcard lot invest ${size}" title="Investment: ${i.locked} locked + ${i.amount} at the end"><div class="kind">Invest</div><div class="amt">+${i.amount}</div><div class="locked">${coins(i.locked, 'tiny')}</div></div>`),
      ...p.missions.map((m) => missionCard(m, size)),
    ].join('');
    return stacks + others || '<span class="empty-zone">no cards yet</span>';
  }

  // Bid token beside a seat: face-down while bidding, amount once revealed.
  function bidToken(g, p) {
    if (g.phase === 'bidding') return p.hasBid ? '<div class="token down" title="Bid placed">?</div>' : '<div class="token wait" title="Still deciding">…</div>';
    if (g.phase === 'rps' && g.revealedBids) {
      const tied = g.rps.tied.includes(p.id);
      return `<div class="token up ${tied ? 'tied' : ''}" title="Bid">${g.revealedBids[p.id]}</div>`;
    }
    const la = g.lastAuction;
    if (la && g.phase === 'reveal') return `<div class="token up ${la.winner === p.id ? 'won' : ''}" title="Bid">${la.bids[p.id]}</div>`;
    return '';
  }

  function seat(g, p, pos) {
    const acting = g.phase !== 'bidding' && g.waitingOn.includes(p.id);
    const handCards = p.hand
      ? p.hand.map((h) => gemCard(h, 'xs')).join('')
      : Array.from({ length: p.handCount }, () => backCard('xs')).join('');
    return `<div class="seat-zone ${pos} ${acting ? 'acting' : ''}">
      <div class="seat-head">
        <span class="seat-name">${esc(p.name)}</span>
        ${g.prevWinner === p.id ? '<span class="crown" title="Won the last auction">♛</span>' : ''}
        ${coins(p.coins)}
        ${bidToken(g, p)}
      </div>
      <div class="seat-hand" title="Hand: ${p.handCount} secret gem${p.handCount === 1 ? '' : 's'}">${handCards}</div>
      <div class="seat-coll">${collection(g, p, 'xs')}</div>
    </div>`;
  }

  function valueDisplay(g) {
    return `<div class="zone value-zone">
      <div class="zone-label">Value display <button class="link" id="chartBtn" title="Show the value chart">chart ${esc(g.chart.id)}</button></div>
      <div class="vd">${g.gemTypes.map((t) => {
        const n = g.valueDisplay[t];
        return `<div class="vd-col" title="${n} ${t} shown → ${g.currentValues[t]} per gem">
          <div class="vd-val c-${t}">${g.currentValues[t]}</div>
          <div class="cstack vstack" style="--n:${Math.max(n, 1)}">${n ? Array.from({ length: n }, () => gemCard(t, 'sm')).join('') : gemCard(null, 'sm')}${n > 1 ? `<span class="badge-n">${n}</span>` : ''}</div></div>`;
      }).join('')}</div>
    </div>`;
  }

  function chartModal(g) {
    return `<div class="modal" id="chartModal"><div class="modal-card">
      <h3>Value chart ${esc(g.chart.id)} · ${esc(g.chart.name)}</h3>
      <table class="chart"><tr><th>Gems shown</th>${g.chart.values.map((_, i) => `<th>${i}</th>`).join('')}</tr>
      <tr><td class="lbl">Coins per gem</td>${g.chart.values.map((v) => `<td>${v}</td>`).join('')}</tr></table>
      <p class="muted">Count a colour's cards in the value display, read its value here. Every hand is revealed at the end.</p>
      <button id="closeModal">Close</button></div></div>`;
  }

  function promptBar(g, me) {
    const name = (id) => esc(g.players.find((p) => p.id === id).name);
    const lot = g.lot;
    if (g.phase === 'bidding') {
      const what = lot.kind === 'treasure'
        ? `the ${g.gemOffer.filter(Boolean).slice(0, lot.effectiveGems).map((x) => `<b class="c-${x}">${x}</b>`).join(' + ')} gem${lot.effectiveGems > 1 ? 's' : ''}`
        : lot.kind === 'loan' ? `a loan of <b>${lot.amount}</b>` : `an investment of <b>+${lot.amount}</b>`;
      if (g.myBid !== null) return `<div class="prompt">You bid <b>${g.myBid}</b> for ${what}. Waiting for the others…</div>`;
      if (bidDraftRound !== `${g.round}:${me.id}`) { bidDraft = '0'; bidDraftRound = `${g.round}:${me.id}`; }
      return `<div class="prompt active">
        <span>Secret bid for ${what}</span>
        <div class="bidbox">
          <button class="step" data-step="-1">−</button>
          <input id="bid" type="number" min="0" max="${me.bidCap}" value="${esc(bidDraft)}">
          <button class="step" data-step="1">+</button>
          <button class="primary" id="bidBtn">Bid</button>
        </div>
        <span class="muted small">max ${me.bidCap}</span>
      </div>`;
    }
    if (g.phase === 'rps') {
      if (g.rps.tied.includes(me.id) && !g.rps.myChoice) {
        return `<div class="prompt active"><span>Tie! Rock, paper, scissors${g.rps.round > 1 ? ` (try ${g.rps.round})` : ''}</span>
          ${['rock', 'paper', 'scissors'].map((c) => `<button class="primary" data-rps="${c}" title="${c}">${{ rock: '✊', paper: '✋', scissors: '✌️' }[c]}</button>`).join('')}</div>`;
      }
      return `<div class="prompt">Tie between ${g.rps.tied.map(name).join(', ')}: rock, paper, scissors…</div>`;
    }
    if (g.phase === 'reveal') {
      if (g.pendingReveal === me.id) return '<div class="prompt active">You won! Pick a gem from your hand to reveal.</div>';
      return `<div class="prompt">${name(g.pendingReveal)} won and is revealing a gem…</div>`;
    }
    return '';
  }

  function lastLine(g) {
    const la = g.lastAuction;
    if (!la) return '';
    const name = esc(g.players.find((p) => p.id === la.winner).name);
    return `<div class="last" title="Last auction">${name} won for ${la.bid}${la.taken.length ? ` · ${la.taken.map((x) => gem(x, 'sm')).join('')}` : ''}${la.revealed ? ` · revealed ${gem(la.revealed, 'sm')}` : ''}</div>`;
  }

  function resultsModal(g) {
    const r = g.result;
    const win = new Set(r.winners);
    const sorted = r.scores.slice().sort((a, b) => b.total - a.total);
    const isHost = view.hostId === view.me;
    return `<div class="modal"><div class="modal-card wide">
      <h2>${win.size > 1 ? 'Shared victory!' : `${esc(sorted[0].name)} wins!`}</h2>
      <div class="muted">Gem values: ${g.gemTypes.map((t) => `${gem(t, 'sm')}${r.values[t]}`).join('  ')}</div>
      <table class="scores"><tr><th>Player</th><th>Coins</th><th>Gems</th><th>Loans</th><th>Invest</th><th>Missions</th><th>Total</th></tr>
      ${sorted.map((s) => `<tr class="${win.has(s.id) ? 'win' : ''}"><td>${esc(s.name)}</td><td>${s.coins}</td><td>${s.gems}</td><td>${s.loans}</td><td>${s.invests}</td><td>${s.missions}</td><td>${s.total}</td></tr>`).join('')}
      </table>
      <div class="row">${view.local ? '<button class="primary" id="rematch">Play again</button><button id="exit">Change players</button>' : `${isHost ? '<button class="primary" id="rematch">Back to lobby</button>' : '<span class="muted">The host can start a new game.</span>'}<button id="exit">Leave room</button>`}<button id="hideResults">View table</button></div>
    </div></div>`;
  }
  let resultsHidden = false;

  function drawer(g) {
    return `<aside class="drawer ${drawerOpen ? 'open' : ''}">
      <div class="row" style="justify-content:space-between"><h3>History</h3><button class="small" id="closeDrawer">×</button></div>
      <div class="log">${g.log.slice().reverse().map((l) => `<div><span class="r">R${l.round}</span>${esc(l.text)}</div>`).join('')}</div>
    </aside>`;
  }

  // Opponents in clockwise order starting on your left, spread left → top → right.
  function seatPositions(n) {
    return { 1: ['top'], 2: ['left', 'right'], 3: ['left', 'top', 'right'], 4: ['left', 'top', 'top', 'right'] }[n];
  }

  function hiddenHand(g, me) {
    const backs = Array.from({ length: me.handCount }, (_, i) => `<div class="pcard back" style="--i:${i - (me.handCount - 1) / 2}"></div>`).join('');
    const peek = view.local && g.phase !== 'over'
      ? `<div class="peek">${local.humans.map((id) => `<button class="small" data-peek="${id}">👁 ${esc(pname(id))}</button>`).join('')}</div>` : '';
    return `<div class="fan">${backs || '<span class="empty-zone">empty</span>'}</div>${peek}`;
  }

  function publicBar(g) {
    const names = g.waitingOn.map((id) => esc(g.players.find((p) => p.id === id).name)).join(', ');
    return `<div class="prompt">${names ? `Waiting for ${names}…` : ''}</div>`;
  }

  function renderGame() {
    const g = view.game;
    const myIdx = g.players.findIndex((p) => p.id === g.me);
    const me = g.players[myIdx];
    const opps = g.players.slice(myIdx + 1).concat(g.players.slice(0, myIdx));
    const pos = seatPositions(opps.length);
    const at = (where) => opps.map((p, i) => (pos[i] === where ? seat(g, p, where) : '')).join('');
    const focused = document.activeElement && document.activeElement.id === 'bid';
    if (g.phase !== 'over') resultsHidden = false;
    const canReveal = g.phase === 'reveal' && g.pendingReveal === me.id;

    $roomInfo.innerHTML = `${view.local ? '' : `<span class="muted">Room</span> <b>${view.code}</b> · `}<span class="muted">Round ${g.round}</span> <button class="small" id="openDrawer">History</button>${view.local ? ' <button class="small" id="quitLocal">Quit</button>' : ''}`;
    $app.innerHTML = `
      <div class="table n${opps.length}">
        <div class="seats-top">${at('top')}</div>
        <div class="seats-left">${at('left')}</div>
        <div class="seats-right">${at('right')}</div>

        <div class="mid-area">
          <div class="zone missions-zone">
            <div class="zone-label">Missions</div>
            <div class="cards">${g.missions.map((m) => missionCard(m, 'sm')).join('') || '<span class="empty-zone">all claimed</span>'}</div>
          </div>
          <div class="middle">
            <div class="zone market">
              <div class="market-row">
                ${deck(g.gemDeckCount, 'gemback', 'Gem deck')}
                <div class="offer-slot">${gemCard(g.gemOffer[0])}<span>1st</span></div>
                <div class="offer-slot">${gemCard(g.gemOffer[1])}<span>2nd</span></div>
              </div>
              <div class="market-row">
                ${deck(g.auctionDeckCount, 'aucback', 'Auction deck')}
                <div class="offer-slot ${g.phase === 'bidding' ? 'live' : ''}">${lotCard(g.lot)}<span>on auction</span></div>
                ${lastLine(g)}
              </div>
            </div>
            ${valueDisplay(g)}
          </div>
        </div>

        <div class="me-zone ${g.phase !== 'bidding' && g.waitingOn.includes(me.id) ? 'acting' : ''}">
          ${g.phase === 'over' ? '' : view.local && !view.private ? publicBar(g) : promptBar(g, me)}
          <div class="me-row">
            <div class="zone hand-zone">
              <div class="zone-label">🔒 ${view.local && local.humans.length > 1 ? `${esc(me.name)}'s hand` : 'Your hand'}${view.local && local.peeking ? ' <button class="small" id="hideHand">Hide</button>' : ''}</div>
              ${me.hand === null ? hiddenHand(g, me) : `<div class="fan ${canReveal ? 'pick' : ''}">${me.hand.length ? me.hand.map((h, i) => gemCard(h, '', `style="--i:${i - (me.hand.length - 1) / 2}" ${canReveal ? `data-reveal="${h}" role="button" title="Reveal ${h}"` : ''}`)).join('') : '<span class="empty-zone">empty</span>'}</div>`}
            </div>
            <div class="zone purse">
              <div class="zone-label">${esc(me.name)} ${g.prevWinner === me.id ? '<span class="crown">♛</span>' : ''}</div>
              ${coins(me.coins, 'big')}
              ${bidToken(g, me)}
            </div>
            <div class="zone coll-zone">
              <div class="zone-label">Collection</div>
              <div class="seat-coll">${collection(g, me, 'sm')}</div>
            </div>
          </div>
        </div>
      </div>
      ${drawer(g)}
      ${chartZoom ? chartModal(g) : ''}
      ${g.phase === 'over' && !resultsHidden ? resultsModal(g) : ''}`;

    const bid = document.getElementById('bid');
    if (bid) {
      const submit = () => act({ type: 'bid', amount: parseInt(bid.value || '0', 10) });
      bid.oninput = () => { bidDraft = bid.value; };
      bid.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
      document.getElementById('bidBtn').onclick = submit;
      document.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => {
        const v = Math.max(0, Math.min(me.bidCap, (parseInt(bid.value || '0', 10) || 0) + Number(b.dataset.step)));
        bid.value = bidDraft = String(v);
      }));
      if (focused) bid.focus();
    }
    document.querySelectorAll('[data-rps]').forEach((b) => (b.onclick = () => act({ type: 'rps', choice: b.dataset.rps })));
    document.querySelectorAll('[data-reveal]').forEach((b) => (b.onclick = () => act({ type: 'reveal', gem: b.dataset.reveal })));
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on('openDrawer', () => { drawerOpen = !drawerOpen; render(); });
    on('closeDrawer', () => { drawerOpen = false; render(); });
    on('chartBtn', () => { chartZoom = true; render(); });
    on('closeModal', () => { chartZoom = false; render(); });
    on('hideResults', () => { resultsHidden = true; render(); });
    if (view.local) {
      on('rematch', () => startLocal(local.setup));
      on('exit', () => quitLocal());
      on('hideHand', () => { local.peeking = false; local.viewer = null; localStep(); });
      document.querySelectorAll('[data-peek]').forEach((b) => (b.onclick = () => { local.curtain = { id: b.dataset.peek, peek: true }; renderLocal(); }));
      on('quitLocal', () => confirmClick(document.getElementById('quitLocal'), quitLocal));
    } else {
      on('rematch', () => request('rematch'));
      on('exit', () => (session.mode ? leaveNet() : leaveLocal()));
    }
  }

  function render() {
    if (local) return renderLocal();
    if (!session) return renderHome();
    if (!view) {
      $app.innerHTML = `<div class="center muted">Connecting… <button class="small" id="cancelConn">Cancel</button></div>`;
      document.getElementById('cancelConn').onclick = () => (session.mode ? leaveNet() : leaveLocal());
      return;
    }
    if (!view.game) $roomInfo.innerHTML = `<span class="muted">Room</span> <b>${view.code}</b>`;
    if (!view.seats.some((s) => s.id === view.me)) return session.mode ? leaveNet('You were removed from the room.') : leaveLocal('You were removed from the room.');
    if (!view.game) return renderLobby();
    renderGame();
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
