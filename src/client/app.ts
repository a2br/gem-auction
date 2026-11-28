// The page: home screen, lobby and table, for the three ways to play
// (a server room, a peer-to-peer room, or one device passed around).

import * as Config from '../config.ts';
import * as Engine from '../engine.ts';
import * as Bots from '../bots/index.ts';
import * as Room from '../room.ts';
import { create as createAnim } from './anim.ts';
import * as Keys from './keys.ts';
import type { Command, KeyContext, Modal } from './keys.ts';
import * as Places from './places.ts';
import * as Seats from './seats.ts';
import type { Seat } from './seats.ts';
import { errorMessage, field, isRecord } from '../util.ts';
import type { DataConnection, Peer as PeerInstance, PeerOptions } from 'peerjs';
import type {
  Action, Chart, ChartId, GameState, Gem, GemCounts, InvestSpec, LastAuction, LoanSpec, Lot, Mission, OwnPlayerView, Player, PlayerView, Result,
  Review, ReviewRound, Room as RoomState, RoomInfo, RoomSummary, RoomView, Rps, RpsThrow, SeatView, Snapshot, TreasureSpec, View,
} from '../types.ts';

/** The element with this id, which must exist and be a `type`. */
function byId<T extends HTMLElement>(id: string, type: abstract new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof type)) throw new Error(`#${id}: no such element`);
  return e;
}
const $ = (id: string) => byId(id, HTMLElement);
/** The elements matching a selector that are a `type`. */
const all = <T extends Element>(selector: string, type: abstract new () => T, root: ParentNode = document) =>
  [...root.querySelectorAll(selector)].filter((e): e is T => e instanceof type);
const $$ = (selector: string) => all(selector, HTMLElement);

const $app = $('app');
const $roomInfo = $('roomInfo');
const $toast = $('toast');
// Storage can be missing or throw (e.g. in sandboxed frames): fall back to memory.
const store = ((): Seats.Store => {
  try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
  }
})();
// confirm() is unavailable in some frames: ask for a second click instead.
function confirmClick(btn: HTMLElement, fn: () => void, label = 'Click again to confirm') {
  if (btn.dataset.armed) return fn();
  const old = btn.textContent;
  btn.dataset.armed = '1';
  btn.textContent = label;
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = old; } }, 3000);
}

// What this tab plays online: the seat this browser holds (seats.ts) in the
// room the tab's address names. That is a server room (the seat's token signs
// every request), or a peer-to-peer room this browser hosts or joins.
// joining: a peer-to-peer join the host has not let in yet, saved once it has.
type Session = Seat & { code: string; joining?: boolean };
// What is on screen: a room as this player sees it, or a game on this device.
interface LocalView {
  local: true; private: boolean; code: null; hostId: string; me: string; seats: SeatView[]; game: GameView; build?: undefined;
  /** Pass and play: the table is catching up the person who took the device (step of total). */
  catchup?: { step: number; total: number };
}
type OnlineView = RoomView & { local?: undefined; private?: undefined; catchup?: undefined };
type AnyView = LocalView | OnlineView;
/** A game view, plus a move this page has sent and is waiting to see applied. */
type GameView = View & { revealing?: boolean };
const hasGame = (v: AnyView): v is AnyView & { game: View } => v.game !== null;
/** An auction card as drawn; the rules illustrations draw cards that are not in a game. */
type LotFace = (TreasureSpec & { effectiveGems?: number }) | LoanSpec | InvestSpec;

let session: Session | null = null;
let view: AnyView | null = null;
let es: EventSource | null = null;
let bidDraft = '';
let bidDraftRound = '';
let bidFocusDue = true; // the bid box has appeared and has not taken focus yet (takeBidFocus)
let bidFresh = false; // it took focus by itself and has not been touched since

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ENTITIES[c]);
// Gems differ by shape as well as colour (colour-blind players, grayscale):
// blue = round, green = square (emerald cut), pink = heart, purple = triangle,
// yellow = diamond. Drawn once as SVG symbols and referenced with <use>.
const GEM_SHAPES: Record<Gem, [string, string]> = {
  blue: ['M12 2.2a9.8 9.8 0 1 0 0 19.6a9.8 9.8 0 1 0 0-19.6z', 'M12 5.6a6.4 6.4 0 0 0-6.1 4.5h12.2A6.4 6.4 0 0 0 12 5.6z'],
  green: ['M6.6 2.8h10.8l3.8 3.8v10.8l-3.8 3.8H6.6l-3.8-3.8V6.6z', 'M7.7 6.2h8.6l1.4 1.4v3.1H6.3V7.6z'],
  pink: ['M12 21.2 3.5 12.8C1 10.3 1.3 6.3 4.2 4.6c2.4-1.4 5.5-.8 7.8 1.9 2.3-2.7 5.4-3.3 7.8-1.9 2.9 1.7 3.2 5.7.7 8.2z', 'M5.3 6.6c1.6-.9 3.7-.5 5.2 1.3L12 9.6l1.5-1.7c1.5-1.8 3.6-2.2 5.2-1.3.9.5 1.4 1.4 1.5 2.4H3.8c.1-1 .6-1.9 1.5-2.4z'],
  purple: ['M12 1.8 23 21.2H1z', 'M12 7.4 7.2 15.6h9.6z'],
  yellow: ['M12 1 23 12 12 23 1 12z', 'M12 5.2 5.2 12h13.6z'],
};
document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${Object.entries(GEM_SHAPES).map(([g, [d, hi]]) => `
  <symbol id="gem-${g}" viewBox="0 0 24 24"><path d="${d}" fill="currentColor" stroke="rgba(20,14,4,.55)" stroke-width="1.3" stroke-linejoin="round"/><path d="${hi}" fill="#fff" opacity=".42"/><path d="${d}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".7" stroke-linejoin="round" transform="translate(12 12) scale(.8) translate(-12 -12)"/></symbol>`).join('')}</defs></svg>`);
const gem = (g: Gem | null, cls = '') => (g
  ? `<svg class="gem ${g} ${cls}" viewBox="0 0 24 24" role="img" aria-label="${g} gem"><title>${g}</title><use href="#gem-${g}"/></svg>`
  : `<span class="gem empty ${cls}"></span>`);
const ic = (p: string, fill = false) => `<svg class="ic" viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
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
  pause: ic('<path d="M8.5 5v14M15.5 5v14"/>'),
  skip: ic('<path d="M5 5l9 7-9 7zM19 5v14"/>'),
  grip: ic('<circle cx="9" cy="6" r=".9"/><circle cx="15" cy="6" r=".9"/><circle cx="9" cy="12" r=".9"/><circle cx="15" cy="12" r=".9"/><circle cx="9" cy="18" r=".9"/><circle cx="15" cy="18" r=".9"/>', true),
};
// A key hint on a control (keys.ts). Shown only where there is a keyboard
// and a mouse; screen readers get aria-keyshortcuts instead.
const keycap = (k: string) => `<kbd class="keycap hint" aria-hidden="true">${esc(k)}</kbd>`;
// Names: bots are seated as "Ada (bot)"; show the name and a separate bot tag.
const isBotName = (n: string) => / \(bot\)$/.test(n);
const displayName = (n: string) => String(n).replace(/ \(bot\)$/, '');
const initial = (n: string) => (displayName(n).trim()[0] || '?').toUpperCase();
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const lotPhrase = (lot: LotFace) => (lot.kind === 'treasure'
  ? `the treasure (${lot.effectiveGems ?? lot.gems} gem${(lot.effectiveGems ?? lot.gems) > 1 ? 's' : ''})`
  : lot.kind === 'loan' ? `the loan of ${lot.amount}` : `the investment (+${lot.amount})`);
const MAX_CHART = Math.max(...Object.values(Config.VALUE_CHARTS).flatMap((c) => c.values));
// Charts give a value for 0 to 5 revealed. All six of a colour revealed means
// every one of them was in a hand: nobody holds that colour, so it has no
// value (null) rather than the chart's last number.
const PER_TYPE = Config.PER_TYPE;
const valueAt = (vals: number[], n: number) => (n >= PER_TYPE ? null : vals[Math.min(n, vals.length - 1)]);
const NONE_HELD = 'none held';
const bars = (vals: number[]) => `<span class="bars" aria-hidden="true">${vals.map((v) => `<i style="height:${Math.max(6, (v / MAX_CHART) * 100)}%"></i>`).join('')}</span>`;
function chartPicker(charts: Record<ChartId, Chart>, selected: string, name: string, editable: boolean) {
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
  const target = e.target;
  const picker = target instanceof Element && target.closest('.chart-picker');
  if (picker) picker.querySelectorAll('.chart-opt').forEach((o) => o.classList.toggle('on', o.contains(target)));
});
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

let toastTimer: number | undefined;
function toast(msg: string, kind = 'err') {
  $toast.textContent = msg;
  $toast.className = `toast ${kind}`;
  if (kind === 'err') {
    document.querySelectorAll('#app .sent').forEach((e) => e.classList.remove('sent'));
    if (pendingMove) { pendingMove = null; if (shown && shown.game) redraw(); }
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.add('hidden'), 3500);
}

// While the server restarts (a deploy), requests fail for a few seconds:
// keep retrying those instead of giving up.
async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
  for (let i = 0; ; i++) {
    let r = null;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch {}
    if (r && ![502, 503, 504].includes(r.status)) {
      if (netStatus === RECONNECTING) setStatus('');
      const json: unknown = await r.json().catch(() => ({}));
      const data = isRecord(json) ? json : {};
      if (!r.ok) throw new Error(String(data.error || 'Request failed'));
      return data;
    }
    if (i >= 30) throw new Error('Cannot reach the server. Check your connection.');
    setStatus(RECONNECTING);
    await new Promise((res) => setTimeout(res, 1000));
  }
}
const RECONNECTING = 'Reconnecting to the server…';
const act = (action: Action) => (local ? localAct(action) : request({ t: 'act', action }));
const lobby = (op: string, extra: Omit<LobbyBody, 'op'> = {}) => request({ t: 'lobby', body: { op, ...extra } });

// ---------- play on this device (pass-and-play) ----------
// The rules engine runs in the browser. Secret moves (bids, hand reveals,
// rock-paper-scissors) happen behind a "pass the device to …" screen; while
// only bots are thinking the table is shown with every hand hidden.
const STATIC = !!window.GEM_STATIC;
// Bot levels for the pickers, from the registry (src/bots/index.ts).
const botOptions = (sel: string) => Object.values(Bots.bots).map((b) => `<option value="${b.name}" ${b.name === sel ? 'selected' : ''}>${esc(b.label)}</option>`).join('');
const botTag = (kind: string | null | undefined) => `<span class="tag">${esc(Bots.botFor(kind).label.toLowerCase())} bot</span>`;
// A seat's bot tag; watching bots, each one's name is already its level.
const seatTag = (p: { name: string; isBot: boolean }, kind: string | null | undefined) => (!(p.isBot || isBotName(p.name)) || (local && local.setup.watch) ? '' : botTag(kind));
const LOCAL_KEY = 'gemauction.localgame';
/**
 * Who plays a game on this device. watch: bots only, watched with every hand
 * face up; `levels` then gives each bot its own level (bot i plays seat 'b'+i).
 */
interface LocalSetup { names: string[]; bots: number; botLevel?: string; chart: string; watch?: boolean; levels?: string[] }
/** The "pass the device to …" screen; peek: someone asked to look at their hand. */
interface Curtain { id: string; peek?: boolean }
/** A catch-up being played (see "catching up" below). */
interface CatchUp {
  /** Whose seat the table is drawn from. */
  id: string;
  viewer: string | null;
  /** The version on screen. */
  at: number;
  step: number;
  timer: number | undefined;
}
interface LocalGame {
  state: GameState;
  setup: LocalSetup;
  /** The people's seat ids. */
  humans: string[];
  /** Whose secret hand is shown (null: every hand hidden). */
  viewer: string | null;
  /** Whose seat is at the bottom (the person holding the device). */
  anchor: string;
  /** The "pass the device" screen to show. */
  curtain: Curtain | null;
  /** The "pass the device" screen currently on screen. */
  curtainUp: Curtain | null;
  peeking: boolean;
  timer: number | undefined;
  /** Every state since the oldest one somebody at the device has not watched. */
  trail: GameState[];
  /** The last version each person watched. */
  seen: Record<string, number>;
  catchup: CatchUp | null;
  /** Watching bots: the game waits until it is let go on. */
  paused: boolean;
}
/** What is saved (LOCAL_KEY, or WATCH_KEY for bots watched) to continue an unfinished game; older saves have no trail. */
type SavedLocalGame = Pick<LocalGame, 'state' | 'setup' | 'humans' | 'anchor'> & Partial<Pick<LocalGame, 'trail' | 'seen'>>;
let local: LocalGame | null = null;

// ---------- watching bots ----------
// A game of bots only, run like a game on this device with nobody at it: no
// curtain, nothing secret, so every hand is face up. The table is drawn from
// the seat of the bot being followed (click another seat to follow it). It
// is saved apart from a pass-and-play game, so watching never replaces one.
// Each bot is named after its level ("Expert", "Hard 2"), so the history, the
// results and the replay all say which level did what.
const WATCH_KEY = 'gemauction.watchgame';
const WATCH_SETUP_KEY = 'gemauction.watchsetup';
const saveKey = (setup: LocalSetup) => (setup.watch ? WATCH_KEY : LOCAL_KEY);
const watching = () => !!local && !!local.setup.watch;
/** The screen a game on this device is shown on. */
const gameScreen = (setup: LocalSetup): Places.Screen => (setup.watch ? 'watching' : 'local');
const isGameScreen = (s: Places.Screen) => s === 'local' || s === 'watching';
/** The level a bot plays: its own in a watched game, else the one for all bots. */
const levelOf = (setup: LocalSetup, id: string) => {
  const i = /^b\d$/.test(id) ? Number(id.slice(1)) : -1;
  return Bots.known(setup.levels && i >= 0 ? setup.levels[i] : setup.botLevel);
};
/** Bot names for a watched game: each level's name, numbered when it plays more than one seat. */
function levelNames(levels: string[]) {
  const label = (l: string) => Bots.botFor(l).label;
  const seen: Record<string, number> = {};
  return levels.map((l) => {
    const many = levels.filter((x) => label(x) === label(l)).length > 1;
    seen[label(l)] = (seen[label(l)] || 0) + 1;
    return `${label(l)}${many ? ` ${seen[label(l)]}` : ''} (bot)`;
  });
}
/** How long bots take to move, watching: follows the animation speed (and is quick with animations off). */
const watchPace = () => SPEEDS[speedName] || 0.1;

// Only called while a game on this device is on.
const playing = () => { if (!local) throw new Error('No game on this device'); return local; };
const isHuman = (id: string) => playing().humans.includes(id);
const pname = (id: string) => {
  const p = playing().state.players.find((x) => x.id === id);
  if (!p) throw new Error(`No player ${id} in this game`);
  return p.name;
};

function startLocal(setup: LocalSetup) {
  const seats = setup.names.map((n, i) => ({ id: 'h' + i, name: n, isBot: false }));
  const botNames = setup.watch && setup.levels ? levelNames(setup.levels) : ['Ada', 'Bix', 'Cleo', 'Dorn'].map((n) => `${n} (bot)`);
  botNames.slice(0, setup.bots).forEach((name, i) => seats.push({ id: 'b' + i, name, isBot: true }));
  for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seats[i], seats[j]] = [seats[j], seats[i]]; }
  const state = Engine.createGame(seats, { chart: setup.chart });
  const humans = seats.filter((s) => !s.isBot).map((s) => s.id);
  // everyone watches the deal together, so each person has seen version 0;
  // watching, the table follows the first bot of the setup
  local = { state, setup, humans, viewer: null, anchor: humans[0] ?? 'b0', curtain: null, curtainUp: null, peeking: false, timer: undefined,
    trail: [], seen: Object.fromEntries(humans.map((id) => [id, 0])), catchup: null, paused: false };
  store.setItem(setup.watch ? WATCH_SETUP_KEY : 'gemauction.localsetup', JSON.stringify(setup));
  resetPacing(); // a new table (also after "Play again"): the deal plays out
  setPlace({ room: null, screen: gameScreen(setup) }, 'replace'); // the setup's history entry becomes the game's
  localStep();
}

// The game saved on this device (or the bots being watched), back on the
// table (false if there is none to continue).
function resumeLocal(key = LOCAL_KEY) {
  if (!savedLocalGame(key)) return false;
  let saved: SavedLocalGame | null = null;
  try { saved = JSON.parse(store.getItem(key) || 'null'); } catch {}
  if (!saved) return false;
  local = { trail: [], seen: {}, ...saved, viewer: null, curtain: null, curtainUp: null, peeking: false, timer: undefined, catchup: null, paused: false };
  localStep();
  return true;
}

// screen: where to land, 'main' (the home page), or the setup to change
// players after a game ('device', or 'watch' for bots).
function quitLocal(screen: 'main' | 'device' | 'watch' = 'main') {
  if (local) { clearTimeout(local.timer); stopCatchUp(); store.removeItem(saveKey(local.setup)); }
  local = null; view = null;
  resetPacing();
  goHome(screen);
}

// Leaves the game on this device for now (the logo, or the address changing
// to a room). It is saved as it goes: Continue on the home page picks it up.
function suspendLocal() {
  if (local) { clearTimeout(local.timer); stopCatchUp(); }
  local = null; view = null;
  resetPacing();
}

function localAct(action: Action) {
  const L = playing();
  try { Engine.applyAction(L.state, L.viewer ?? '', action); } catch (e) { toast(errorMessage(e)); return; }
  L.peeking = false;
  localStep();
}

function saveLocal() {
  const L = playing();
  const key = saveKey(L.setup);
  const base: SavedLocalGame = { state: L.state, setup: L.setup, humans: L.humans, anchor: L.anchor };
  try { store.setItem(key, JSON.stringify({ ...base, trail: L.trail, seen: L.seen })); } catch {
    try { store.setItem(key, JSON.stringify(base)); } catch {}
  }
}

// ---------- catching up when you take the device ----------
// Every state the game passes through is kept until each person at the
// device has watched it (`seen`: the last version each one watched). When
// someone takes the device, the table turns to their seat as they left it
// and replays, with the usual animations, everything since.
function record() {
  const L = playing();
  const t = L.trail;
  const s = L.state;
  // the game record only grows and views show it only once the game is over
  const { record: _record, ...rest } = s;
  if (!t.length || t[t.length - 1].version !== s.version) t.push(snap(s.phase === 'over' ? s : rest));
  pruneTrail();
}
function pruneTrail() {
  const L = playing();
  const t = L.trail;
  const oldest = Math.min(...L.humans.map((id) => L.seen[id] ?? 0));
  while (t.length > 1 && (t[1].version <= oldest || t.length > 150)) t.shift();
}
function markSeen(id: string, version = playing().state.version) {
  if (!isHuman(id)) return;
  playing().seen[id] = version;
  pruneTrail();
}
const trailAt = (version: number) => Math.max(0, playing().trail.findIndex((s) => s.version === version));
// The next state worth a step after trail[i]. A run of bids in the same
// round lands in one step (the order people bid in is not shown live either).
function nextFrame(i: number) {
  const t = playing().trail;
  let j = i + 1;
  if (j >= t.length) return -1;
  const bids = (s: GameState) => s.phase === 'bidding' && s.round === t[i].round;
  if (bids(t[i])) while (j + 1 < t.length && bids(t[j]) && bids(t[j + 1])) j++;
  return j;
}
function stepsAfter(i: number) {
  let n = 0;
  for (let j = nextFrame(i); j >= 0; j = nextFrame(j)) n++;
  return n;
}

function catchUp() {
  const L = playing();
  const id = L.anchor;
  const from = L.seen[id] ?? 0;
  let i = 0;
  L.trail.forEach((s, k) => { if (s.version <= from) i = k; });
  if (!SPEEDS[speedName] || document.hidden || nextFrame(i) < 0) return renderLocal(false);
  const r: CatchUp = { id, viewer: L.viewer, at: L.trail[i].version, step: 0, timer: undefined };
  L.catchup = r;
  drawCatchUp(false); // the table as you left it, from your seat
  r.timer = setTimeout(catchUpNext, 900);
}
function drawCatchUp(animate: boolean) {
  const L = playing();
  const r = L.catchup;
  if (!r) return 0;
  const i = trailAt(r.at);
  const v = localView(L.trail[i], r.viewer, r.id);
  v.catchup = { step: r.step, total: r.step + stepsAfter(i) };
  return draw(v, animate);
}
function catchUpNext() {
  const r = local && local.catchup;
  if (!r) return;
  const j = nextFrame(trailAt(r.at));
  if (j < 0) return endCatchUp();
  r.at = playing().trail[j].version;
  r.step++;
  markSeen(r.id, r.at);
  const d = drawCatchUp(true);
  r.timer = setTimeout(catchUpNext, d ? d + 300 : 0);
}
function stopCatchUp() {
  if (local && local.catchup) { clearTimeout(local.catchup.timer); local.catchup = null; }
}
// Hands over the live table (skip: without animating what is left).
function endCatchUp(skip?: boolean) {
  if (!local || !local.catchup) return;
  stopCatchUp();
  renderLocal(!skip);
}

// animate: show the change with the table's animations (not after Skip to end).
function localStep(animate = true) {
  const L = playing();
  const s = L.state;
  clearTimeout(L.timer);
  L.timer = undefined;
  record();
  saveLocal();
  if (s.phase === 'over') {
    L.viewer = null; L.curtain = null; L.paused = false;
    store.removeItem(saveKey(L.setup));
    return renderLocal(animate);
  }
  const waiting = Engine.waitingOn(s);
  const humansWaiting = waiting.filter(isHuman);
  if (L.humans.length === 1) {
    L.viewer = L.anchor = L.humans[0];
  } else if (L.viewer && humansWaiting.includes(L.viewer)) {
    // the person holding the device still has to act
  } else if (humansWaiting.length) {
    L.viewer = null;
    L.peeking = false;
    if (!L.curtain || !humansWaiting.includes(L.curtain.id)) L.curtain = { id: humansWaiting[0] };
  } else if (!L.peeking) {
    L.viewer = null;
    L.curtain = null;
  }
  renderLocal(animate);
  const botId = waiting.find((id) => !isHuman(id));
  if (botId && !L.paused) {
    const think = (s.phase === 'bidding' ? 300 + Math.random() * 500 : 900 + Math.random() * 700) * (L.setup.watch ? watchPace() : 1);
    L.timer = setTimeout(() => {
      const a = Bots.decideFor(s, botId, levelOf(L.setup, botId));
      if (a) Engine.applyAction(s, botId, a);
      localStep();
    }, think + lag());
  }
}

// Watching: stop the bots after the move they are making, or let them go on.
function setPaused(paused: boolean) {
  const L = playing();
  if (L.state.phase === 'over' || L.paused === paused) return;
  L.paused = paused;
  if (paused) { clearTimeout(L.timer); L.timer = undefined; renderLocal(false); } else localStep(false);
}
// Watching: play the rest of the game at once, to its results.
function skipToEnd() {
  const L = playing();
  clearTimeout(L.timer);
  L.timer = undefined;
  const s = L.state;
  // every move waits on a bot here; a bot with no move would loop forever
  while (s.phase !== 'over') {
    const id = Engine.waitingOn(s).find((x) => !isHuman(x));
    const a = id && Bots.decideFor(s, id, levelOf(L.setup, id));
    if (!id || !a) break;
    Engine.applyAction(s, id, a);
  }
  localStep(false);
}

let curtainTimer: number | undefined;
let curtainAt = 0; // when the pass-the-device screen last appeared (see the keyboard section)
function localView(state: GameState, viewer: string | null, anchor: string): LocalView {
  const g = Engine.viewFor(state, viewer);
  g.me = anchor;
  const setup = playing().setup;
  // watching bots: nothing is secret, every hand is face up
  if (setup.watch) g.players = g.players.map((p, i) => (p.endReveal ? p : { ...p, hand: state.players[i].hand.slice().sort() }));
  return {
    code: null, local: true, private: !!viewer, hostId: anchor, me: anchor,
    seats: state.players.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot, bot: p.isBot ? levelOf(setup, p.id) : null, online: true })),
    game: g,
  };
}

function renderLocal(animate = true) {
  const L = playing();
  if (L.catchup) return; // a catch-up is playing; it ends on the live table
  const v = localView(L.state, L.viewer, L.anchor);
  view = v;
  const g = v.game;
  const c = L.curtain;
  // Behind a curtain that is already up nobody watches the table: update it
  // without animating; whoever takes the device next catches up on it.
  const covered = !!c && !!L.curtainUp;
  const d = draw(v, animate && !covered);
  if (!covered) markSeen(L.anchor);
  clearTimeout(curtainTimer);
  if (!c) { L.curtainUp = null; return; }
  const put = () => {
    if (!local || local.curtain !== c || local.catchup) return;
    local.curtainUp = c;
    $app.insertAdjacentHTML('beforeend', curtainHtml(g, c));
    curtainAt = performance.now();
    const go = document.getElementById('curtainGo');
    if (go) go.onclick = () => {
      const L = playing();
      L.viewer = L.anchor = c.id;
      L.peeking = !!c.peek;
      L.curtain = L.curtainUp = null;
      catchUp();
    };
    const cancel = document.getElementById('curtainCancel');
    // cancelling a peek: back to whoever must act now, else to the table
    if (cancel) cancel.onclick = () => {
      const L = playing();
      const next = Engine.waitingOn(L.state).find(isHuman);
      if (next) { L.curtain = { id: next }; renderLocal(); return; }
      L.curtain = L.curtainUp = null;
      catchUp();
    };
  };
  // let the table finish showing what just happened before hiding it
  if (d) curtainTimer = setTimeout(put, d + 400); else put();
}

function curtainHtml(g: View, c: Curtain) {
  const name = esc(displayName(pname(c.id)));
  const la = g.lastAuction;
  const who = (id: string) => esc(displayName(pname(id)));
  let task = '';
  if (c.peek) task = 'Look at your hand.';
  else if (g.phase === 'bidding' && g.lot) task = `Your bid on ${lotPhrase(g.lot)}.`;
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

// Watching bots: how many, each one's level, the chart. The last setup is kept.
// The first time, one bot of each level.
function watchSetup(): { levels: string[]; chart: string } {
  let saved: unknown = null;
  try { saved = JSON.parse(store.getItem(WATCH_SETUP_KEY) || 'null'); } catch {}
  const levels = isRecord(saved) && Array.isArray(saved.levels) ? saved.levels.map(Bots.known).slice(0, 5) : Bots.names.slice(0, 5);
  while (levels.length < 3) levels.push(Bots.DEFAULT);
  const chart = isRecord(saved) && Config.isChartId(saved.chart) ? saved.chart : 'A';
  return { levels, chart };
}
const watchRow = (level: string, i: number) => `<div class="row watch-row"><span class="seat-n" aria-hidden="true">${ICON.bot}</span>
  <select class="wlevel" aria-label="Bot ${i + 1} level">${botOptions(level)}</select><button class="small ghost rm" aria-label="Remove this bot">×</button></div>`;

function renderWatchSetup() {
  document.title = 'Watch bots play · Gem Auction';
  const { levels, chart } = watchSetup();
  const resume = savedLocalGame(WATCH_KEY);
  $app.innerHTML = `
    <div class="setup-page">
      <button class="ghost small back-link" id="backHome">${ICON.left}<span>Back</span></button>
      ${resume ? `<section class="card game-row watch-resume"><div><b>Bots playing</b><div class="muted small">${list(resume.players.map((p) => esc(displayName(p.name))))} · round ${resume.round}</div></div>
        <button class="small primary" id="resumeWatch">Go back to them</button></section>` : ''}
      <section class="card play-card" id="watchCard">
        <div class="play-head"><span class="play-icon">${ICON.bot}</span><div><h2>Watch bots play</h2>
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
    ${rulesOpen ? rulesModal() : ''}`;
  wireRules();
  $('backHome').onclick = () => goHome('main');
  const resumeBtn = document.getElementById('resumeWatch');
  if (resumeBtn) resumeBtn.onclick = () => { setPlace({ room: null, screen: 'watching' }, 'push'); route(); };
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

// ---------- online play without a server (peer to peer, WebRTC) ----------
// One browser hosts: it runs the room (rules, bots) and sends every guest only
// their own view. Guests send requests. A public PeerJS broker is used only to
// find each other; game data goes directly between the browsers.
//
// Identity: each seat has its own random id, made when the seat is taken and
// kept with it (seats.ts), rather than one id for the browser. Seats in
// different rooms then share nothing a host could link, a seat is resumed
// from its own entry like a server seat, and a guest sends a secret token with
// its id, since ids are public (room.ts join). Seats saved before this keep
// the browser-wide id they were taken with.
const PEER_PREFIX = 'gemauction-v1-';
const peerOpts = ((): PeerOptions => {
  const p = new URLSearchParams(location.search).get('peer'); // dev: ?peer=localhost:9000
  if (!p) return { debug: 0 };
  const [host, port] = p.split(':');
  return { host, port: Number(port || 9000), path: '/', secure: false, debug: 0 };
})();
const newPlayerId = () => 'p-' + Seats.randomId(9);

// Messages between the host's browser and the guests' (PeerJS or the artifact relay).
type HostMsg = { t: 'view'; view: RoomView } | { t: 'error'; msg: string; fatal?: boolean } | { t: 'kicked' } | { t: 'left' } | { t: 'closed' } | { t: 'ping' };
interface LobbyBody { op: string; bot?: string; playerId?: string; chart?: string; before?: string }
/** What this page asks of the room, wherever the room lives. */
type Req = { t: 'lobby'; body: LobbyBody } | { t: 'act'; action: Action } | { t: 'rematch' };
type GuestMsg = Req | { t: 'hello'; id: string; name: string; token?: string } | { t: 'sync' };
/** A message from the host. The host runs this same code and is trusted: only the kind of message is checked. */
const isHostMsg = (m: unknown): m is HostMsg => {
  const t = field(m, 't');
  return t === 'view' ? isRecord(field(m, 'view')) : t === 'error' ? typeof field(m, 'msg') === 'string' : t === 'kicked' || t === 'left' || t === 'closed' || t === 'ping';
};
// Heartbeat (PeerJS): a host whose tab is closed says nothing, and its guests'
// connections can stay "open" for minutes. So the host pings every PULSE_MS,
// and a guest that has heard pings from its host reconnects after SILENCE_MS
// without a word (hosts from before this never ping, so are never timed out).
const PULSE_MS = 5000;
const SILENCE_MS = 15000;
/** The host's end of a connection to one guest's tab (gemId: its seat, once it said hello). */
interface GuestLink { open: boolean; gemId: string | null; send(msg: HostMsg): void; close(): void }
/** A guest's end of its connection to the host. */
interface HostLink { open: boolean; send(msg: GuestMsg): void }
const peerGuestLink = (dc: DataConnection): GuestLink => ({ get open() { return dc.open; }, gemId: null, send: (m) => dc.send(m), close: () => dc.close() });
// The host's connections: a seat may have several (one per tab it is open in).
interface HostNet { role: 'host'; me: string; room: RoomState; peer: PeerInstance | null; conns: Set<GuestLink>; timer?: number; pulse?: number; opened: boolean; rt?: ArtifactRoom | null; lock: HostLock }
interface GuestNet { role: 'guest'; peer?: PeerInstance | null; rt?: ArtifactRoom | null; conn: HostLink | null; retry?: number; watch?: number; gotAny?: boolean }
let net: HostNet | GuestNet | null = null;
let netStatus = '';
const $netbar = document.createElement('div');
$netbar.className = 'netbar hidden';
document.body.appendChild($netbar);
function setStatus(s: string) {
  netStatus = s;
  $netbar.textContent = s;
  $netbar.classList.toggle('hidden', !s);
}
const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
const inviteLink = (code: string) => Places.invite(code, location.origin, location.pathname, PATHS);
/** Who is online in a room this browser hosts: the host and every guest with a tab connected. */
const onlineIds = (me: HostNet) => [me.me, ...[...me.conns].flatMap((c) => (c.gemId ? [c.gemId] : []))];
/** The room this browser hosts, as last saved (null if missing or unreadable). */
function savedHostRoom(code: string): RoomState | null {
  try {
    const r: unknown = JSON.parse(store.getItem(Seats.hostRoomKey(code)) || 'null');
    return isRoomState(r) && r.code === code ? r : null;
  } catch { return null; }
}
// Our own save: its shape was checked when it was made, so only the outline is checked here.
const isRoomState = (r: unknown): r is RoomState => isRecord(r) && typeof r.code === 'string' && typeof r.hostId === 'string' && Array.isArray(r.seats);

function hostRoom(name: string, how: 'push' | 'replace' = 'push') {
  try {
    let code = newCode();
    while (Seats.get(store, code)) code = newCode();
    const room = Room.createRoom(code, { id: newPlayerId(), name });
    store.setItem(Seats.hostRoomKey(code), JSON.stringify(room));
    const now = Date.now();
    Seats.put(store, code, { mode: 'host', playerId: room.hostId, name: room.seats[0].name, joinedAt: now, lastSeen: now });
    go(code, how);
  } catch (e) { toast(errorMessage(e)); }
}

// ---------- one tab runs a hosted room ----------
// A room this browser hosts is run by one tab at a time: two would fight over
// its PeerJS id (or both answer guests in an artifact). A Web Lock per room
// says which tab runs it. Another tab that opens the room says so, and runs
// it itself when the first tab closes or leaves it. Its "Host it here
// instead" asks the running tab to let go (BroadcastChannel), which saves the
// room and stops; if that tab does not answer in time (asleep in the
// background), the lock is taken from it, and it stops when it wakes. The
// room is read from storage only once the lock is held, so the new tab
// always starts from the last state the old one saved.
interface HostLock { release(): void }
const NO_LOCK: HostLock = { release() {} };
const lockName = (code: string) => `gemauction-host-${code}`;
const tabsChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('gemauction') : null;
/** A room this tab would host but another tab runs: waiting for it (asked: we asked that tab to let go). */
let hostWait: { code: string; ctl: AbortController; asked: boolean } | null = null;

/**
 * The room's lock: 'now' only if free, 'wait' until it is free (or `signal`
 * aborts), 'steal' from whoever has it. Resolves with the lock, or null.
 * onLost: another tab took the lock while we held it.
 */
function hostLock(code: string, how: 'now' | 'wait' | 'steal', onLost: () => void, signal?: AbortSignal): Promise<HostLock | null> {
  // Web Locks need a secure context and a real origin; without them, host as before.
  if (!navigator.locks) return Promise.resolve(NO_LOCK);
  return new Promise((resolve) => {
    let granted = false;
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    const opts: LockOptions = how === 'now' ? { ifAvailable: true } : how === 'steal' ? { steal: true } : { signal };
    navigator.locks.request(lockName(code), opts, (lock) => {
      if (!lock) { resolve(null); return; }
      granted = true;
      resolve({ release });
      return held;
    }).catch((e) => {
      if (granted) onLost(); // taken by another tab
      else if (field(e, 'name') === 'AbortError') resolve(null); // we stopped waiting
      else resolve(NO_LOCK); // locks refused here (an opaque origin): host without
    });
  });
}

// Opens a room this browser hosts, if no other tab runs it.
async function openHosted(code: string) {
  const s = session;
  const lock = await hostLock(code, 'now', () => lostHosting(code));
  if (session !== s) { if (lock) lock.release(); return; }
  if (lock) startHosting(code, lock);
  else waitToHost(code);
}
function startHosting(code: string, lock: HostLock) {
  const room = savedHostRoom(code);
  if (!room) { lock.release(); return dropRoom(code, seatFor(code) ? `Room ${code} could not be read on this device.` : `You are no longer in room ${code}.`); }
  if (IN_ARTIFACT) openHostRoom(room, lock); else openHost(room, lock);
}
function waitToHost(code: string) {
  const s = session;
  const ctl = new AbortController();
  const w = { code, ctl, asked: false };
  hostWait = w;
  render();
  hostLock(code, 'wait', () => lostHosting(code), ctl.signal).then((lock) => {
    if (!lock) return;
    if (session !== s || hostWait !== w) { lock.release(); return; }
    hostWait = null;
    startHosting(code, lock);
  });
}
function takeOverHosting() {
  const w = hostWait;
  if (!w || w.asked) return;
  w.asked = true;
  render();
  if (tabsChannel) tabsChannel.postMessage({ t: 'release', code: w.code });
  setTimeout(async () => {
    if (hostWait !== w) return; // the other tab let go: the wait got the lock
    w.ctl.abort();
    const s = session;
    const lock = await hostLock(w.code, 'steal', () => lostHosting(w.code));
    if (!lock) return;
    if (session !== s || hostWait !== w) { lock.release(); return; }
    hostWait = null;
    startHosting(w.code, lock);
  }, navigator.locks ? 2500 : 0);
}
// Another tab runs the room now: stop, and wait to run it again.
function lostHosting(code: string) {
  if (!session || session.code !== code || session.mode !== 'host' || hostWait) return;
  closeNet();
  view = null;
  resetPacing();
  setStatus('');
  waitToHost(code);
}
if (tabsChannel) tabsChannel.onmessage = (e: MessageEvent) => {
  if (field(e.data, 't') === 'release' && net && net.role === 'host' && net.room.code === field(e.data, 'code')) lostHosting(net.room.code);
};
function cancelHostWait() {
  if (hostWait) hostWait.ctl.abort();
  hostWait = null;
}

function openHost(room: RoomState, lock: HostLock) {
  closeNet();
  const me: HostNet = { role: 'host', me: room.hostId, room, peer: null, conns: new Set(), opened: false, lock };
  net = me;
  setStatus('Opening the room…');
  const start = () => {
    if (net !== me) return;
    const peer = new Peer(PEER_PREFIX + me.room.code, peerOpts);
    me.peer = peer;
    peer.on('open', () => { me.opened = true; setStatus(''); });
    peer.on('connection', (dc) => {
      const conn = peerGuestLink(dc);
      dc.on('data', (msg) => net === me && hostHandle(conn, msg));
      dc.on('close', () => {
        if (net !== me) return;
        me.conns.delete(conn);
        hostBroadcast();
      });
      dc.on('error', () => {});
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
          // a brand-new room whose code another room has: start again with another code
          const { code, seats } = me.room;
          closeGame();
          Seats.remove(store, code);
          hostRoom(seats[0].name, 'replace');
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
  me.pulse = setInterval(() => { if (net === me) for (const c of me.conns) if (c.open) c.send({ t: 'ping' }); }, PULSE_MS);
  hostBroadcast();
}

/** A message from a guest: anything, checked by the room. */
function hostHandle(conn: GuestLink, msg: unknown) {
  const me = net;
  if (!me || me.role !== 'host') return;
  const r = me.room;
  const t = field(msg, 't');
  try {
    if (t === 'hello') {
      const seat = Room.join(r, { id: String(field(msg, 'id')), name: field(msg, 'name'), token: field(msg, 'token') });
      me.conns.add(conn);
      conn.gemId = seat.id;
    } else {
      const id = conn.gemId;
      if (!id) throw new Room.RoomError('Not joined.');
      if (t === 'lobby') Room.lobbyOp(r, id, field(msg, 'body') || {});
      else if (t === 'act') Room.act(r, id, field(msg, 'action'));
      else if (t === 'rematch') Room.rematch(r, id);
      if (t === 'lobby' && field(field(msg, 'body'), 'op') === 'leave') {
        // every tab of that seat is done (mid-game a bot plays it now)
        for (const c of me.conns) if (c.gemId === id) { c.send({ t: 'left' }); me.conns.delete(c); }
      }
    }
  } catch (e) {
    conn.send({ t: 'error', msg: errorMessage(e), fatal: t === 'hello' });
    if (!(e instanceof Room.RoomError)) console.error(e);
  }
  hostBroadcast();
}

function hostRequest(req: Req) {
  if (!net || net.role !== 'host') return;
  try {
    if (req.t === 'lobby') Room.lobbyOp(net.room, net.me, req.body);
    else if (req.t === 'act') Room.act(net.room, net.me, req.action);
    else Room.rematch(net.room, net.me);
  } catch (e) { toast(errorMessage(e)); }
  hostBroadcast();
}

function hostBroadcast() {
  const me = net;
  if (!me || me.role !== 'host') return;
  const r = me.room;
  for (const c of me.conns) {
    if (!c.gemId) continue;
    const seat = r.seats.find((s) => s.id === c.gemId);
    if (seat && !seat.isBot) continue;
    try { c.send(seat ? { t: 'left' } : { t: 'kicked' }); } catch {}
    me.conns.delete(c);
  }
  const online = onlineIds(me);
  for (const c of me.conns) if (c.open && c.gemId) c.send({ t: 'view', view: Room.view(r, c.gemId, online) });
  // saved while the seat is kept (it may have just been forgotten in another tab)
  if (Seats.get(store, r.code)) { try { store.setItem(Seats.hostRoomKey(r.code), JSON.stringify(r)); } catch {} }
  view = Room.view(r, me.me, online);
  render();
  const botId = !me.timer && Room.nextBot(r);
  if (botId) {
    const delay = (r.game?.phase === 'bidding' ? 400 + Math.random() * 600 : 900 + Math.random() * 700) + lag();
    me.timer = setTimeout(() => {
      me.timer = undefined;
      if (net !== me) return;
      const b = Room.nextBot(me.room);
      if (b) { try { Room.botMove(me.room, b); } catch (e) { console.error(e); } }
      hostBroadcast();
    }, delay);
  }
}

// Joining a peer-to-peer room: the address names it at once, and the seat is
// saved once the host lets us in (a refused join leaves nothing behind).
function joinRoom(code: string, name: string) {
  code = String(code || '').trim().toUpperCase();
  if (!Seats.isCode(code)) return toast('Enter the 4-letter room code.');
  if (seatFor(code)) return go(code); // already seated there: resume, don't join twice
  if (!String(name || '').trim()) return toast('Enter a name.');
  const now = Date.now();
  closeGame();
  setAddress(code, 'push');
  session = { mode: 'guest', code, playerId: newPlayerId(), token: Seats.randomId(18), name: name.trim(), joinedAt: now, lastSeen: now, joining: true };
  if (IN_ARTIFACT) openGuestRoom(); else openGuest();
  render();
}
// A join the host refused, or a room that isn't there.
function joinFailed(msg: string, roomExists: boolean) {
  closeGame();
  if (roomExists) route(); else go(null, 'replace');
  toast(msg);
}

function openGuest() {
  closeNet();
  const s = session;
  if (!s || s.mode !== 'guest') return;
  const me: GuestNet = { role: 'guest', peer: null, conn: null };
  net = me;
  setStatus('Connecting to the host…');
  const peer = new Peer(peerOpts);
  me.peer = peer;
  let current: DataConnection | null = null;
  let heard = 0; // when the host last sent anything
  let pulses = false; // this host sends a heartbeat
  me.watch = setInterval(() => {
    if (net !== me || !current || !current.open || !pulses || Date.now() - heard < SILENCE_MS) return;
    pulses = false;
    current.close(); // the host went without a word: 'close' reconnects
  }, PULSE_MS);
  const connect = () => {
    if (net !== me || peer.destroyed) return;
    clearTimeout(me.retry);
    const dc = peer.connect(PEER_PREFIX + s.code, { reliable: true });
    const conn: HostLink = { get open() { return dc.open; }, send: (m) => dc.send(m) };
    me.conn = conn;
    current = dc;
    pulses = false;
    dc.on('open', () => { setStatus(''); conn.send({ t: 'hello', id: s.playerId, name: s.name, token: s.token }); });
    dc.on('data', (msg) => {
      if (net !== me || me.conn !== conn) return;
      heard = Date.now();
      if (field(msg, 't') === 'ping') pulses = true;
      else if (isHostMsg(msg)) guestHandle(msg);
    });
    dc.on('close', () => {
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
      if (s.joining && !view) return joinFailed('Room not found. Check the code; the host must keep the game open.', false);
      // a seat we hold: the host may be back later
      setStatus(view ? 'Host unreachable, retrying…' : 'Waiting for the host to open the room…');
      me.retry = setTimeout(connect, 3000);
    } else {
      setStatus('Connection problem, retrying…');
      me.retry = setTimeout(() => (peer.disconnected ? peer.reconnect() : connect()), 3000);
    }
  });
}

function guestHandle(msg: HostMsg) {
  const s = session;
  if (!s || s.mode !== 'guest' || msg.t === 'ping') return;
  if (msg.t === 'view') {
    view = msg.view;
    setStatus('');
    if (s.joining) {
      s.joining = false; // let in: keep the seat
      Seats.put(store, s.code, { mode: 'guest', playerId: s.playerId, token: s.token, name: s.name, joinedAt: s.joinedAt, lastSeen: s.lastSeen });
    }
    noteSummary(s, msg.view);
    render();
  } else if (msg.t === 'error') {
    if (!msg.fatal) toast(msg.msg);
    else if (s.joining) joinFailed(msg.msg, true);
    else dropRoom(s.code, msg.msg); // the host no longer knows this seat
  } else if (msg.t === 'kicked') dropRoom(s.code, 'You were removed from the room.');
  else if (msg.t === 'left') dropRoom(s.code);
  else dropRoom(s.code, `The host closed room ${s.code}.`);
}

function guestSend(msg: GuestMsg) {
  if (!net || net.role !== 'guest' || !net.conn || !net.conn.open) return toast('Not connected to the host yet.');
  net.conn.send(msg);
}

// linger: leave the connections open that long, so a last message gets out.
function closeNet(linger = 0) {
  const n = net;
  if (!n) return;
  net = null;
  if (n.role === 'host') { clearTimeout(n.timer); clearInterval(n.pulse); n.lock.release(); } else { clearTimeout(n.retry); clearInterval(n.retry); clearInterval(n.watch); }
  const close = () => {
    try { if (n.peer) n.peer.destroy(); } catch {}
    try { if (n.rt) n.rt.leave(); } catch {}
  };
  if (linger) setTimeout(close, linger); else close();
}

// Requests from this page, routed to wherever the room lives.
function request(req: Req) {
  const s = session;
  if (!s) return;
  if (s.mode === 'host') return hostRequest(req);
  if (s.mode === 'guest') return guestSend(req);
  const room = `/api/room/${s.code}`;
  const failed = (e: unknown) => toast(errorMessage(e));
  if (req.t === 'act') return post(`${room}/action`, { token: s.token, action: req.action }).catch(failed);
  if (req.t === 'lobby') return post(`${room}/lobby`, { token: s.token, ...req.body }).catch(failed);
  return post(`${room}/rematch`, { token: s.token }).catch(failed);
}

// ---------- online play inside a Claude artifact (`room` capability) ----------
// Artifact pages can't open WebRTC or WebSockets, but the platform relays
// messages between everyone who has the page open. Same host-runs-the-room
// model as above; messages are chunked (4 KiB limit) and guests re-sync
// every few seconds because relayed messages can drop.
const IN_ARTIFACT = !!(window.claude && typeof window.claude.use === 'function');
let roomApiP: Promise<ArtifactRoomApi | null> | null = null;
const getRoomApi = () => (roomApiP = roomApiP || (window.claude?.use?.('room') ?? Promise.resolve(null)).catch(() => null));
const roomName = (code: string) => 'gem-' + code.toLowerCase();
const CHUNK = 1800;
// What a failed platform call says went wrong.
const failure = (e: unknown) => field(e, 'code') || field(e, 'message');

function chunkSend(r: ArtifactRoom, topic: string, obj: unknown, to: string) {
  const s = JSON.stringify(obj);
  const id = Math.random().toString(36).slice(2, 9);
  const n = Math.max(1, Math.ceil(s.length / CHUNK));
  for (let i = 0; i < n; i++) r.emit(topic, { to, id, i, n, p: s.slice(i * CHUNK, (i + 1) * CHUNK) }).catch(() => {});
}
function chunkReceiver() {
  const parts = new Map<string, { n: number; got: number; p: string[] }>();
  return (d: unknown): unknown => {
    if (!isRecord(d) || typeof d.id !== 'string' || typeof d.p !== 'string' || typeof d.i !== 'number' || typeof d.n !== 'number' || !(d.n >= 1 && d.n <= 64)) return null;
    let e = parts.get(d.id);
    if (!e) {
      e = { n: d.n, got: 0, p: [] };
      parts.set(d.id, e);
      const oldest = parts.keys().next().value;
      if (parts.size > 40 && oldest !== undefined) parts.delete(oldest);
    }
    if (e.p[d.i] === undefined) { e.p[d.i] = d.p; e.got++; }
    if (e.got < e.n) return null;
    parts.delete(d.id);
    try { return JSON.parse(e.p.join('')); } catch { return null; }
  };
}

// Problems opening the artifact room: home, keeping the seat (it may work later).
function artifactFailed(msg: string) {
  closeGame();
  go(null, 'replace');
  toast(msg);
}

async function openHostRoom(room: RoomState, lock: HostLock) {
  closeNet();
  const me: HostNet = { role: 'host', me: room.hostId, room, peer: null, conns: new Set(), opened: false, rt: null, lock };
  const byPeer = new Map<string, GuestLink>();
  net = me;
  setStatus('Opening the room…');
  hostBroadcast();
  const api = await getRoomApi();
  if (net !== me) return;
  if (!api) return artifactFailed('Online play is not available in this view. Try "Play on this device".');
  let r: ArtifactRoom;
  try { r = await api.join(roomName(room.code)); } catch (e) { return artifactFailed(`Could not open the room (${failure(e)}).`); }
  if (net !== me) { r.leave(); return; }
  me.rt = r;
  me.opened = true;
  setStatus('');
  r.on('req', (msg) => {
    if (net !== me || msg.sameTab) return;
    const d = isRecord(msg.data) ? msg.data : {};
    const from = String(d.from || '');
    if (!from) return;
    let conn = byPeer.get(msg.peer);
    if (!conn) {
      const c: GuestLink = { open: true, gemId: null, send: (m) => chunkSend(r, 'view', m, c.gemId || from), close() { c.open = false; } };
      byPeer.set(msg.peer, c);
      conn = c;
    }
    if (d.t === 'sync') {
      if (conn.gemId) conn.send({ t: 'view', view: Room.view(me.room, conn.gemId, onlineIds(me)) });
      else conn.send({ t: 'error', msg: 'Rejoining…' });
      return;
    }
    hostHandle(conn, { ...d, id: from });
  });
  r.onPeers((ch) => {
    if (net !== me || !ch.left.length) return;
    for (const p of ch.left) {
      const c = byPeer.get(p.peer);
      if (c) me.conns.delete(c);
      byPeer.delete(p.peer);
    }
    hostBroadcast();
  });
}

async function openGuestRoom() {
  closeNet();
  const s = session;
  if (!s || s.mode !== 'guest') return;
  const me: GuestNet = { role: 'guest', rt: null, conn: null, gotAny: false };
  net = me;
  setStatus('Connecting to the host…');
  const api = await getRoomApi();
  if (net !== me) return;
  if (!api) return artifactFailed('Online play is not available in this view.');
  let r: ArtifactRoom;
  try { r = await api.join(roomName(s.code)); } catch (e) { return artifactFailed(`Could not join (${failure(e)}).`); }
  if (net !== me) { r.leave(); return; }
  me.rt = r;
  const recv = chunkReceiver();
  r.on('view', (msg) => {
    if (net !== me || field(msg.data, 'to') !== s.playerId) return;
    const obj = recv(msg.data);
    if (!isHostMsg(obj)) return;
    if (obj.t === 'view') me.gotAny = true;
    if (obj.t === 'error' && obj.msg === 'Rejoining…') return hello();
    guestHandle(obj);
  });
  const conn: HostLink = {
    open: true,
    send: (m) => { r.emit('req', { ...m, from: s.playerId }).catch((e) => toast(field(e, 'code') === 'not_permitted'
      ? 'The owner must share this page with you as a Contributor or Editor.' : 'Could not reach the host.')); },
  };
  me.conn = conn;
  const hello = () => conn.send({ t: 'hello', id: s.playerId, name: s.name, token: s.token });
  hello();
  me.retry = setInterval(() => {
    if (net !== me) return;
    if (!me.gotAny) hello(); else conn.send({ t: 'sync' });
  }, 3000);
  setTimeout(() => { if (net === me && !me.gotAny) setStatus(`No host answering for ${s.code} yet. Is the host's page open?`); }, 9000);
}

// ---------- server rooms ----------

let retryTimer: number | undefined;
let retryDelay = 1000;
let firstBuild: string | null = null;
function connect() {
  clearTimeout(retryTimer);
  if (es) es.close();
  const s = session;
  if (!s || s.mode) return;
  const src = new EventSource(`/api/room/${s.code}/stream?token=${encodeURIComponent(s.token)}`);
  es = src;
  src.onopen = () => { retryDelay = 1000; if (netStatus === RECONNECTING) setStatus(''); };
  src.onmessage = (e) => {
    const v: OnlineView = JSON.parse(e.data);
    view = v;
    noticeBuild(v.build);
    noteSummary(s, v);
    render();
  };
  // The server ended this seat's stream for good: removed by the host, or
  // left (in another tab, which forgot the seat first and so has sent us home).
  src.addEventListener('gone', () => {
    src.close();
    if (es === src && session === s) dropRoom(s.code, seatFor(s.code) ? `You were removed from room ${s.code}.` : `You are no longer in room ${s.code}.`);
  });
  src.onerror = async () => {
    if (es !== src || session !== s) return;
    setStatus(RECONNECTING);
    // still CONNECTING: the browser retries by itself
    if (src.readyState !== EventSource.CLOSED) return;
    // closed for good: leave only if the server says the room or seat is gone;
    // otherwise (server restarting, network down) keep trying
    const r = await fetch(`/api/room/${s.code}/check?token=${encodeURIComponent(s.token)}`).catch(() => null);
    if (es !== src || session !== s) return; // e.g. the seat was given up in another tab
    if (r && (r.status === 404 || r.status === 403)) {
      setStatus('');
      // 403 with the seat still kept here: the host removed it (leaving in
      // another tab forgets the seat first, and that tab's storage event has come)
      return dropRoom(s.code, r.status === 404 ? `Room ${s.code} no longer exists.` : `You were removed from room ${s.code}.`);
    }
    retryDelay = Math.min(retryDelay * 1.5, 8000);
    retryTimer = setTimeout(connect, retryDelay);
  };
}

// After a deploy the server runs newer code than this page: offer a reload
// (the game itself is kept on the server, so nothing is lost).
function noticeBuild(build: unknown) {
  if (typeof build !== 'string' || !build) return;
  if (!firstBuild) { firstBuild = build; return; }
  if (build === firstBuild || document.getElementById('updateBar')) return;
  document.body.insertAdjacentHTML('beforeend', '<div class="updatebar" id="updateBar">The game was updated. <button class="small primary" id="updateReload">Reload</button> <button class="small" id="updateLater">Later</button></div>');
  $('updateReload').onclick = () => location.reload();
  $('updateLater').onclick = () => $('updateBar').remove();
}

// The room as this player sees it now, kept with the seat for "Your games"
// (other tabs' lists update from it). A hosted room is summed up from the
// room itself instead.
function noteSummary(s: Session, v: RoomView) {
  if (s.mode !== 'host' && !s.joining) Seats.update(store, s.code, { last: Room.summary(v) });
}

// ---------- where this tab is ----------
// The tab's address names what it shows (places.ts): a room, through the seat
// this browser holds there (or its invite page if none), the home page with
// "Your games", the setup for a game on this device, or that game. Going home
// keeps a seat; only Leave (or the room saying the seat is gone) gives it up.
// Entering a game adds a history entry, so the browser's Back button returns
// home and Forward goes back in.

/** Addresses are paths on the game's server; the single-file build and the artifact keep the page's own path. */
const PATHS = !STATIC && !IN_ARTIFACT;
const here = (): Places.Address => ({ pathname: location.pathname, search: location.search, hash: location.hash });
const placeInAddress = () => Places.parse(here(), PATHS);
const startPlace = placeInAddress();
/** The room this tab shows (from its address; kept here too where history can't be changed, e.g. in some frames). */
let tabRoom: string | null = startPlace.room;
/** What the tab shows when it shows no room. */
let tabScreen: Places.Screen = startPlace.screen;
// The single-file build has no server: only peer-to-peer seats can be played there.
const playable = (s: Seat) => !STATIC || s.mode !== undefined;
const seatFor = (code: string) => { const s = Seats.get(store, code); return s && playable(s) ? s : null; };

/** The address of a room (or of home) in this tab. */
const addressFor = (code: string | null) => Places.format({ room: code, screen: 'main' }, here(), PATHS);
/** Points the tab's address at a place; state is kept with the history entry. */
function setPlace(p: Places.Place, how: 'push' | 'replace', state: unknown = null) {
  tabRoom = p.room;
  tabScreen = p.room ? 'main' : p.screen;
  const url = Places.format(p, here(), PATHS);
  try {
    if (how === 'replace' || url === location.pathname + location.search + location.hash) history.replaceState(state, '', url);
    else history.pushState(state, '', url);
  } catch {}
}
/** Points the tab's address at a room (or home). */
const setAddress = (code: string | null, how: 'push' | 'replace') => setPlace({ room: code, screen: 'main' }, how);
/** Shows a room (or home) in this tab. */
function go(code: string | null, how: 'push' | 'replace' = 'push') {
  setAddress(code, how);
  route();
}

// Shows what the tab's address names.
function route() {
  const code = tabRoom;
  const seat = code ? seatFor(code) : null;
  if (session && code === session.code && !session.joining && seat && seat.playerId === session.playerId) return render();
  if (!code && local && tabScreen === gameScreen(local.setup)) return render();
  closeGame();
  if (!code && isGameScreen(tabScreen)) {
    const watch = tabScreen === 'watching';
    if (resumeLocal(watch ? WATCH_KEY : LOCAL_KEY)) return;
    // nothing to continue: the home page, or the setup for bots to watch
    setPlace({ room: null, screen: watch ? 'watch' : 'main' }, 'replace');
  }
  if (code && seat) {
    session = { ...seat, code };
    Seats.update(store, code, { lastSeen: Date.now() });
    if (seat.mode === 'host') openHosted(code);
    else if (seat.mode === 'guest') { if (IN_ARTIFACT) openGuestRoom(); else openGuest(); }
    else connect();
  }
  render();
}

// Stops showing the current game (its seat stays). linger: see closeNet.
function closeGame(linger = 0) {
  if (local) suspendLocal();
  if (es) { es.close(); es = null; }
  clearTimeout(retryTimer);
  retryDelay = 1000;
  cancelHostWait();
  closeNet(linger);
  session = null;
  view = null;
  setStatus('');
  resetPacing();
  // what was open on that game's table
  pendingMove = null;
  drawerOpen = false;
  resultsHidden = false;
  lotHelpRound = null;
  leaveArmedUntil = 0;
  bidDraft = '';
  bidFocusDue = true;
  bidFresh = false;
  seatDrag = null;
  if (keysOpen) setKeys(false);
}

// A room this browser can no longer play (it ended, or the seat is gone):
// forget the seat, and leave it if this tab shows it.
function dropRoom(code: string, msg?: string) {
  Seats.remove(store, code);
  if (session && session.code === code) { closeGame(); go(null, 'replace'); }
  if (msg) toast(msg);
}

// Home, keeping the game (the logo in the top bar). A game on this device is
// saved as it goes, so it can be continued from there too.
function toHome() {
  if (tabRoom || session) return go(null);
  if (local || isGameScreen(tabScreen)) {
    if (local) suspendLocal();
    setPlace({ room: null, screen: 'main' }, 'push');
    return render();
  }
  if (tabScreen !== 'main') return goHome('main');
  render();
}

// ---------- screens ----------

// Shared "how to play" steps, illustrated with the real card components
// (home page and the rules sheet).
function howSteps() {
  const slot = (v: number, cls = '') => `<div class="vslot ${cls}" data-v="${v}"></div>`;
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
      <section><h3>Missions</h3><p>The first player whose collection holds the gems on a mission takes it and scores its reward at the end. Gems stay in the collection, so they can count for several missions. Cards with <b>?</b> slots take any colours: <b>same</b> means gems of one colour, <b>different</b> means all different colours, and <b>2 pairs</b> means two colours with two gems each.</p></section>
      <section><h3>Loans and investments</h3><p><b>Loan:</b> you get the loan minus your bid now and repay the loan at the end. You may bid up to your coins + the loan. <b>Investment:</b> your bid is locked on the card and returned at the end with the bonus.</p></section>
      <section><h3>Ties</h3><p>Round 1: rock-paper-scissors. Later: the tied player closest clockwise after the previous winner.</p></section>
      <section><h3>Setup</h3><p>3 players: 35 coins, 5 gems in hand. 4 players: 25 and 4. 5 players: 20 and 3.</p></section>
    </div>
    <p class="keys-note kb-only">Playing with a keyboard? Press <kbd class="keycap">?</kbd> during a game for the shortcuts.</p>
    <div class="row end"><button class="primary" id="closeRules2">Got it</button></div>
  </div></div>`;
}
let rulesOpen = false;
// Closing a dialog gives your bid box the focus it may have waited for.
function closeRules() { rulesOpen = false; const m = document.getElementById('rulesModal'); if (m) m.remove(); takeBidFocus(); }
function wireRules() {
  const open = () => {
    rulesOpen = true;
    if (!document.getElementById('rulesModal')) $app.insertAdjacentHTML('beforeend', rulesModal());
    wireRules();
    const c = document.getElementById('closeRules');
    if (c) c.focus();
  };
  ['rulesBtn', 'rulesBtn2', 'rulesBtn3'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = open; });
  ['closeRules', 'closeRules2'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = closeRules; });
  const m = document.getElementById('rulesModal');
  if (m) m.onclick = (e) => { if (e.target === m) closeRules(); };
}

// Leaving an online game gives up the seat: mid-game a bot takes it; a
// peer-to-peer host closes the room. The seat is forgotten here first, so
// other tabs showing it go home quietly, then the room is told. The confirm
// click survives table redraws.
let leaveArmedUntil = 0;
const leaveArmed = () => Date.now() < leaveArmedUntil;
function leaveGame() {
  leaveArmedUntil = 0;
  const s = session;
  if (!s) return;
  if (s.joining) return go(null);
  Seats.remove(store, s.code);
  const me = net;
  if (s.mode === 'host') {
    if (me && me.role === 'host') for (const c of me.conns) c.send({ t: 'closed' });
    closeGame(300);
  } else if (s.mode === 'guest') {
    if (me && me.role === 'guest' && me.conn && me.conn.open) me.conn.send({ t: 'lobby', body: { op: 'leave' } });
    closeGame(300);
  } else {
    closeGame();
    post(`/api/room/${s.code}/lobby`, { token: s.token, op: 'leave' }).catch((e) => toast(errorMessage(e)));
  }
  go(null, 'replace');
}

// ---------- home ----------
// One path through the page: your name, then New game, which opens a room
// where you invite friends or add bots (the lobby). Joining with a code is
// the quiet second option. Playing on one shared device has its own setup
// screen (/device, so the browser's Back button returns home), and an
// unfinished game on this device comes first when there is one.
function goHome(screen: 'main' | 'device' | 'watch') {
  if (screen !== tabScreen) {
    if (screen === 'main' && (tabScreen === 'device' || tabScreen === 'watch') && field(history.state, 'home') === tabScreen) {
      // the setup was opened from the home page: its Back is the browser's
      tabScreen = 'main';
      try { history.back(); } catch {}
    } else if (screen !== 'main' && tabScreen === 'main') setPlace({ room: null, screen }, 'push', { home: screen });
    else setPlace({ room: null, screen }, 'replace'); // a game on this device ended: it leaves no entry to come back to
  }
  render();
}
// Back and Forward: between the home page, its setup screen and games.
window.addEventListener('popstate', () => {
  const p = placeInAddress();
  // an older address reached without a reload (a link to #device): in its own form
  const url = Places.format(p, here(), PATHS);
  if (url !== location.pathname + location.search + location.hash) try { history.replaceState(history.state, '', url); } catch {}
  const was = { room: tabRoom, screen: tabScreen };
  tabRoom = p.room;
  tabScreen = p.room ? 'main' : p.screen;
  if (p.room !== was.room || isGameScreen(tabScreen) || isGameScreen(was.screen)) return route();
  if (tabScreen === was.screen) return;
  if (!session && !local) render();
});

const heroGems = () => `<div class="hero-gems" aria-hidden="true">${Config.GEM_TYPES.map((g, i) => gemCard(g, 'hero', `style="--i:${i - 2}"`)).join('')}</div>`;
const rulesTool = () => `<div class="tools"><button class="small ghost icon" id="rulesBtn" aria-label="How to play">${ICON.help}<span class="lbl">How to play</span></button></div>`;

// The unfinished pass-and-play game saved on this device (or the bots being
// watched: WATCH_KEY), in a few words.
function savedLocalGame(key = LOCAL_KEY) {
  let saved: SavedLocalGame | null = null;
  try { saved = JSON.parse(store.getItem(key) || 'null'); } catch {}
  const ps = saved && saved.state && saved.state.players;
  if (!saved || !Array.isArray(ps) || saved.state.phase === 'over') return null;
  return { who: whoPlays(ps), players: ps, round: saved.state.round || 0 };
}
// "Mia, Theo and 2 bots"
function whoPlays(ps: { name: string; isBot: boolean }[]) {
  const bots = ps.filter((p) => p.isBot).length;
  return list([...ps.filter((p) => !p.isBot).map((p) => esc(displayName(p.name))), ...(bots ? [`${bots} bot${bots > 1 ? 's' : ''}`] : [])]);
}

// ---------- your games ----------
// Every game this browser can go back to: the one on this device first, then
// each online room it holds a seat in, most recently opened first, with how
// far the game is and whether it waits for you. Rooms on the server are asked
// about when the list shows and every 20 s (POST /api/seats; a room the
// server says is gone is dropped); a room this browser hosts is read from its
// save; a room another browser hosts shows what this player last saw of it.
// Other tabs' changes come in through the `storage` event.
interface GameEntry { code: string; seat: Seat; summary: RoomSummary | null }
function gameEntries(): GameEntry[] {
  return Seats.list(Seats.read(store)).filter(([, seat]) => playable(seat)).map(([code, seat]) => ({ code, seat, summary: seat.mode === 'host' ? hostedSummary(code, seat.playerId) : seat.last ?? null }));
}
function hostedSummary(code: string, me: string) {
  const room = savedHostRoom(code);
  try { return room ? Room.summary(Room.view(room, me, [])) : null; } catch { return null; } // a save the rules can't read
}
function gameRow(e: GameEntry) {
  const sum = e.summary;
  const turn = !!sum && sum.yourMove;
  const state = !sum ? (e.seat.mode === undefined ? 'Online' : 'Peer-to-peer') : sum.state === 'lobby' ? 'In the lobby'
    : sum.state === 'over' ? `Finished${sum.won ? ' · you won' : ''}` : `Round ${sum.round}`;
  // Forgetting gives up the seat without telling the room, which would leave
  // the others waiting for this player, so it is offered for finished games,
  // and for rooms another browser hosts: those can't be checked from here and
  // may be gone for good (if the host is still there, it is as if this
  // player had closed the page). Otherwise: Resume, then Leave.
  const forget = (sum && sum.state === 'over') || e.seat.mode === 'guest';
  const tags = `${turn ? '<span class="tag gold">Your move</span>' : ''}${e.seat.mode === 'host' ? '<span class="tag" title="This browser runs the room: the others can play while one of your tabs has it open">you host</span>' : ''}`;
  return `<li class="game-row ${turn ? 'turn' : ''}">
    <span class="chip game-code" aria-label="Room ${[...e.code].join(' ')}">${e.code}</span>
    <div class="game-text">
      <div class="game-state">${state ? `<b>${state}</b>` : ''}${tags}</div>
      ${sum ? `<div class="game-who">${whoPlays(sum.players)}</div>` : ''}
    </div>
    <div class="game-actions">
      ${forget ? `<button class="small ghost" data-forget="${e.code}">Forget</button>` : ''}
      <a class="btn small ${turn ? 'primary' : ''}" href="${esc(addressFor(e.code))}" data-resume="${e.code}">Resume</a>
    </div>
  </li>`;
}
function renderGames() {
  const el = document.getElementById('yourGames');
  if (!el) return;
  const entries = gameEntries();
  const resume = savedLocalGame();
  el.hidden = !entries.length && !resume;
  const create = document.getElementById('create');
  if (create) create.classList.toggle('primary', el.hidden);
  if (el.hidden) { el.innerHTML = ''; return; }
  el.innerHTML = `<h2 class="games-title" id="gamesTitle">Your games</h2>
    <ul class="games">
      ${resume ? `<li class="game-row local">
        <span class="chip game-code device" title="On this device">${ICON.device}</span>
        <div class="game-text"><div class="game-state"><b>On this device${resume.round ? ` · round ${resume.round}` : ''}</b></div><div class="game-who">${resume.who}</div></div>
        <div class="game-actions"><button class="small ghost" id="discardLocal">Discard</button><button class="small primary" id="resumeLocal">Continue</button></div>
      </li>` : ''}
      ${entries.map(gameRow).join('')}
    </ul>`;
  if (resume) {
    $('resumeLocal').onclick = () => { setPlace({ room: null, screen: 'local' }, 'push'); route(); };
    const d = $('discardLocal');
    d.onclick = () => confirmClick(d, () => { store.removeItem(LOCAL_KEY); renderGames(); }, 'Really discard?');
  }
  for (const a of all('[data-resume]', HTMLAnchorElement, el)) {
    const code = a.dataset.resume;
    if (Seats.isCode(code)) a.onclick = sameTabClick(() => go(code));
  }
  for (const b of all('[data-forget]', HTMLButtonElement, el)) {
    const code = b.dataset.forget;
    if (Seats.isCode(code)) b.onclick = () => confirmClick(b, () => { Seats.remove(store, code); renderGames(); }, 'Really forget?');
  }
}
// A link the page follows itself, unless it is opened elsewhere (a modifier key, or not the main button).
const sameTabClick = (fn: () => void) => (e: MouseEvent) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  fn();
};

let gamesTimer: number | undefined;
let gamesAskedAt = -Infinity;
// Asks the server how its rooms are doing, then redraws the list.
async function refreshGames() {
  if (STATIC || performance.now() - gamesAskedAt < 3000) return;
  const asked = Seats.list(Seats.read(store)).flatMap(([code, s]) => (s.mode === undefined ? [{ code, token: s.token }] : []));
  if (!asked.length) return;
  gamesAskedAt = performance.now();
  let data: unknown = null;
  try {
    const r = await fetch('/api/seats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seats: asked }) });
    if (r.ok) data = await r.json();
  } catch {}
  const answers = field(data, 'seats');
  if (!isRecord(answers)) return;
  noticeBuild(field(data, 'build'));
  const gone: { code: string; token: string; why: string }[] = [];
  for (const a of asked) {
    const answer = answers[a.code];
    const summary = Seats.parseSummary(field(answer, 'summary'));
    const why = field(answer, 'gone');
    if (summary) Seats.update(store, a.code, { last: summary });
    else if (why === 'room' || why === 'seat') gone.push({ ...a, why });
  }
  const dropped = Seats.prune(store, gone);
  const one = dropped.length === 1 ? gone.find((g) => g.code === dropped[0]) : null;
  if (one) toast(one.why === 'room' ? `Room ${one.code} no longer exists.` : `You were removed from room ${one.code}.`, 'ok');
  else if (dropped.length) toast(`${list(dropped)} are no longer in your games.`, 'ok');
  renderGames();
}
function pollGames() {
  clearTimeout(gamesTimer);
  if (!document.getElementById('yourGames')) return;
  if (!document.hidden) refreshGames();
  gamesTimer = setTimeout(pollGames, 20000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.getElementById('yourGames')) refreshGames(); });

// Other tabs: a seat given up there leaves this tab's game too; the home
// page's list follows every change.
window.addEventListener('storage', (e) => {
  if (e.key !== null && !e.key.startsWith('gemauction.')) return;
  const seatsChanged = e.key === Seats.KEY || e.key === null;
  const s = session;
  if (seatsChanged && s && !s.joining) {
    const seat = seatFor(s.code);
    if (!seat) { closeGame(); go(null, 'replace'); toast(`You are no longer in room ${s.code}.`, 'ok'); return; }
    if (seat.playerId !== s.playerId) return route(); // seated there again, in another tab
  }
  if (seatsChanged || e.key === LOCAL_KEY || Seats.codeOfHostKey(e.key)) renderGames();
});

/** Keeps the seat a server room gave this browser (the answer to create or join), and shows the room. */
function takeServerSeat(r: Record<string, unknown>, name: string) {
  const code = String(r.code);
  const now = Date.now();
  Seats.put(store, code, { token: String(r.token), playerId: String(r.playerId), name, joinedAt: now, lastSeen: now });
  go(code);
}
// A button that asks the server: off until the answer, so a double click makes one room.
async function busy(btn: HTMLButtonElement, fn: () => Promise<void>) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(errorMessage(e)); }
  if (btn.isConnected) btn.disabled = false;
}

function renderHome() {
  document.title = 'Gem Auction';
  $roomInfo.innerHTML = rulesTool();
  if (tabRoom) return renderInvite(tabRoom);
  if (tabScreen === 'device') return renderDeviceSetup();
  if (tabScreen === 'watch') return renderWatchSetup();
  const savedName = store.getItem('gemauction.name') || '';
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
        <section class="card games-card" id="yourGames" aria-labelledby="gamesTitle" hidden></section>
        <section class="card start-card">
          <label class="field"><span class="field-label">Your name</span><input id="name" maxlength="20" value="${esc(savedName)}" autocomplete="nickname" placeholder="e.g. Mia"></label>
          <div class="start-go">
            <button class="primary wide big" id="create">New game</button>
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
        <button class="device-link" id="toWatch" aria-labelledby="watchTitle" aria-describedby="watchSub">
          <span class="play-icon">${ICON.bot}</span>
          <span class="device-text"><b id="watchTitle">Watch bots play</b><span class="muted" id="watchSub">Every hand face up, then the replay</span></span>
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
  renderGames();
  pollGames();
  wireRules();
  const $name = byId('name', HTMLInputElement);
  // Kept as you type, so it carries over to the one-device setup.
  $name.oninput = () => store.setItem('gemauction.name', $name.value.trim());
  const name = () => { const n = $name.value.trim(); store.setItem('gemauction.name', n); return n; };
  $('toDevice').onclick = () => goHome('device');
  $('toWatch').onclick = () => goHome('watch');
  const $create = byId('create', HTMLButtonElement);
  $create.onclick = () => {
    if (STATIC) return hostRoom(name());
    busy($create, async () => { const n = name(); takeServerSeat(await post('/api/create', { name: n }), n); });
  };
  const $code = byId('code', HTMLInputElement);
  const $join = byId('join', HTMLButtonElement);
  const join = () => {
    const code = $code.value.trim().toUpperCase();
    if (STATIC || seatFor(code)) return joinRoom(code, name()); // a seat there already: resumed
    busy($join, async () => { const n = name(); takeServerSeat(await post('/api/join', { code, name: n }), n); });
  };
  $join.onclick = join;
  $code.onkeydown = (e) => { if (e.key === 'Enter') join(); };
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
  $('backHome').onclick = () => goHome('main');
}

// An invite link (?room=CODE): one thing to do, join. The room's host and
// player count come from the server when there is one.
function renderInvite(code: string) {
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
  const $name = byId('name', HTMLInputElement);
  if (!$name.value) $name.focus();
  const $join = byId('join', HTMLButtonElement);
  const join = () => {
    const name = $name.value.trim();
    store.setItem('gemauction.name', name);
    if (STATIC || seatFor(code)) return joinRoom(code, name); // a seat there already: resumed
    busy($join, async () => takeServerSeat(await post('/api/join', { code, name }), name));
  };
  $join.onclick = join;
  $name.onkeydown = (e) => { if (e.key === 'Enter') join(); };
  $('homeLink').onclick = () => go(null);
  if (STATIC) return;
  fetch(`/api/room/${code}/info`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((info: RoomInfo) => {
    const title = document.getElementById('inviteTitle');
    if (!title) return;
    if (info.host) title.innerHTML = `Join ${esc(displayName(info.host))}’s game`;
    $('inviteSub').textContent = `Room ${info.code} · ${info.players} of 5 seats taken`;
    const stop = info.started ? 'This game has already started.' : info.full ? 'This room is full.' : '';
    if (stop) $('inviteForm').innerHTML = `<p class="hint">${stop}</p>`;
  }).catch((status) => {
    const form = document.getElementById('inviteForm');
    if (status === 404 && form) form.innerHTML = '<p class="hint">This room no longer exists.</p>';
  });
}

const lobbyInfo = (code: string) => `<div class="game-meta"><span class="chip room-chip" title="Room code">Room ${esc(code)}</span></div>`;

// The players are listed clockwise round the table, starting with the host.
// Only the circle matters to the rules (there is no first player; ties go
// clockwise from the last winner), so starting with the host loses nothing
// and gives everyone the same list. Players sitting around one real table
// can match it: the host's row stays first and the host drags the others
// (or moves them with the arrow keys on their grip) into the order they sit.
let seatDrag: { to: number } | null = null; // a drag in progress; room updates are drawn when it ends
const fromHost = (v: OnlineView) => {
  const h = Math.max(0, v.seats.findIndex((s) => s.id === v.hostId));
  return v.seats.slice(h).concat(v.seats.slice(0, h));
};
/** The lobby on screen: only called while the view is an online room's. */
const lobbyView = () => {
  if (!view || view.local) throw new Error('No room on screen');
  return view;
};

function renderLobby() {
  if (seatDrag) return;
  const view = lobbyView();
  document.title = `Room ${view.code} · Gem Auction`;
  const isHost = view.hostId === view.me;
  const link = IN_ARTIFACT ? view.code : inviteLink(view.code);
  const ring = fromHost(view);
  const n = ring.length;
  const canMove = isHost && n >= 3;
  const tags = (s: SeatView) => [s.isBot ? botTag(s.bot) : '', s.id === view.hostId ? '<span class="tag gold">host</span>' : '', s.id === view.me ? '<span class="tag you">you</span>' : ''].join('');
  const grip = (s: SeatView) => (s.id === view.hostId ? '<span class="grip-space"></span>'
    : `<button class="grip" data-grip="${esc(s.id)}" aria-label="Move ${esc(displayName(s.name))}: drag, or use the up and down arrow keys" title="Drag to change the seating order">${ICON.grip}</button>`);
  // Who sits either side of you, to check against the real table.
  const mine = ring.findIndex((s) => s.id === view.me);
  const left = ring[(mine + 1) % n], right = ring[(mine + n - 1) % n];
  const sides = `<b>${esc(left.name)}</b> on your left and <b>${esc(right.name)}</b> on your right`;
  const seatNote = n < 3 || ring.filter((s) => !s.isBot).length < 2 ? ''
    : `<p class="muted small seat-note">Sitting around one table? ${isHost ? `Drag the players into the order you sit in. You have ${sides}.` : `You should have ${sides}. The host can change the order.`}</p>`;
  const active = document.activeElement;
  const focused = active instanceof HTMLElement ? active.dataset.grip : null;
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
  $('copy').onclick = () => navigator.clipboard.writeText(link).then(() => toast('Copied', 'ok')).catch(() => toast(link, 'ok'));
  $('leave').onclick = () => (session?.mode === 'host' ? confirmClick($('leave'), leaveGame, 'Click again to close the room') : leaveGame());
  if (isHost) {
    $('addBot').onclick = () => {
      const kind = byId('botKind', HTMLSelectElement).value;
      store.setItem('gemauction.botKind', kind);
      lobby('addBot', { bot: kind });
    };
    $('shuffle').onclick = () => lobby('shuffleSeats');
    $('start').onclick = () => lobby('start');
    $$('[data-kick]').forEach((b) => (b.onclick = () => lobby('kick', { playerId: b.dataset.kick })));
    all('input[name=chart]', HTMLInputElement).forEach((r) => (r.onchange = () => lobby('chart', { chart: r.value })));
    if (canMove) wireSeats();
  }
  // a redraw while moving someone with the keyboard keeps the focus on them
  const g = focused && all('[data-grip]', HTMLElement, $app).find((x) => x.dataset.grip === focused);
  if (g) g.focus();
}

// Drag (mouse or touch) or arrow keys on a grip move that player among the
// rows under the host's.
const POINTER_ENDS: ('pointerup' | 'pointercancel' | 'lostpointercapture')[] = ['pointerup', 'pointercancel', 'lostpointercapture'];
function wireSeats() {
  const hostId = lobbyView().hostId;
  const list = $app.querySelector('.seat-list');
  if (!list) return;
  const rows = all('.seat-row[data-seat]', HTMLElement, list).filter((r) => r.dataset.seat !== hostId);
  const ids = rows.map((r) => r.dataset.seat ?? '');
  // Shown at place `to` among those rows, a player sits just before the
  // next of them, or before the host (the first row) when last.
  const place = (from: number, to: number) => {
    const order = ids.filter((_, k) => k !== from);
    order.splice(to, 0, ids[from]);
    moveSeat(ids[from], order[to + 1] || lobbyView().hostId);
  };
  rows.forEach((row, from) => {
    const grip = row.querySelector('.grip');
    if (!(grip instanceof HTMLElement)) return;
    grip.onkeydown = (e) => {
      const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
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
      const drag = { to: from };
      seatDrag = drag;
      list.classList.add('sorting');
      row.classList.add('dragging');
      const onMove = (ev: PointerEvent) => {
        const dy = Math.max(-from * step, Math.min((rows.length - 1 - from) * step, ev.clientY - y0));
        row.style.transform = `translateY(${dy}px)`;
        const to = step ? from + Math.round(dy / step) : from;
        if (to === drag.to) return;
        drag.to = to;
        // the rows it passed slide over by one to make room; seat numbers
        // stay with the places (the host's row is 1)
        rows.forEach((r, k) => {
          const d = r === row ? to - k : k > from && k <= to ? -1 : k < from && k >= to ? 1 : 0;
          if (r !== row) r.style.transform = d ? `translateY(${d * step}px)` : '';
          const no = r.querySelector('.seat-no');
          if (no) no.textContent = String(k + d + 2);
        });
      };
      const onEnd = (ev: PointerEvent) => {
        grip.removeEventListener('pointermove', onMove);
        for (const t of POINTER_ENDS) grip.removeEventListener(t, onEnd);
        const to = ev.type === 'pointerup' ? drag.to : from;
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
      for (const t of POINTER_ENDS) grip.addEventListener(t, onEnd);
    };
  });
}

// Shows the move at once, then asks the room for it. In a room on the
// server a refused move is taken back (the host's browser runs its own room,
// so there the room's answer is drawn straight away).
function moveSeat(playerId: string, before: string) {
  const prev = lobbyView();
  let seats: SeatView[];
  try { seats = Room.reseat(prev.seats, playerId, before); } catch { return renderLobby(); }
  view = { ...prev, seats };
  renderLobby();
  if (!session) return;
  if (session.mode) return lobby('moveSeat', { playerId, before });
  post(`/api/room/${session.code}/lobby`, { token: session.token, op: 'moveSeat', playerId, before }).catch((e) => {
    toast(errorMessage(e));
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
const EMO: Record<Rps, string> = { rock: '✊', paper: '✋', scissors: '✌️' };
const RPS_CHOICES: Rps[] = ['rock', 'paper', 'scissors'];
const pl = (g: View, id: string) => {
  const p = g.players.find((x) => x.id === id);
  if (!p) throw new Error(`No player ${id} in this game`);
  return p;
};
const isOwn = (p: PlayerView): p is OwnPlayerView => p.hand !== null;

const gemCard = (g: Gem | null, size = '', extra = '') => `<div class="pcard gemcard ${size} ${g ? `g-${g}` : 'slot-empty'}" ${extra}>${g ? gem(g) : ''}</div>`;
const backCard = (size = '', extra = '', kind = 'gemback') => `<div class="pcard back ${kind} ${size}" ${extra}></div>`;
const deck = (count: number, kind: string, label: string, key: string) => `
  <div class="deck-wrap"><div class="deck ${kind}" title="${label}: ${count} left" data-k="${key}">
    ${count ? `<div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div><div class="pcard back ${kind}"></div>` : '<div class="pcard slot-empty"></div>'}
    <span class="count">${count}</span>
  </div></div>`;

// extra: attributes for the card; help: add the "?" button that explains loans/investments.
function lotCard(lot: LotFace | null, size = '', extra = '', help = false) {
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
function lotHelp(lot: LotFace | null) {
  if (!lot || lot.kind === 'treasure') return '';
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

const coins = (n: number, cls = '', key = '') => `<div class="coins ${cls}" title="${n} coins" ${key ? `data-k="${key}"` : ''}><span class="coin" aria-hidden="true"></span><b>${n}</b></div>`;

// A mission shows its gems, or for any colours (the printed cards' ? slots)
// a ? per gem, the gems of one colour grouped on a tint: [2, 2] is two groups
// of two, two pairs; [1, 1, 1] three lone slots, three colours.
const missionText = (m: Mission) => (Config.isAnyMission(m) ? Config.anyMissionText(m.groups) : Config.missionNeeds(m).map(([g, c]) => `${c} ${g}`).join(' + '));
const SLOT = '<i class="slot">?</i>';
const missionGems = (m: Mission) => (Config.isAnyMission(m)
  ? m.groups.map((n) => (n === 1 ? SLOT : `<span class="anyg">${SLOT.repeat(n)}</span>`)).join('')
  : Config.missionNeeds(m).flatMap(([g, c]) => new Array<Gem>(c).fill(g)).map((g) => gem(g)).join(''));
/** The word under any-colour slots. */
const anyNote = (groups: readonly number[]) => (groups.length === 1 ? 'same' : groups.every((n) => n === 1) ? 'different' : groups.every((n) => n === 2) ? `${groups.length} pairs` : '');
/** A mission in a sentence: its gems, or its words for any colours. */
const missionInline = (m: Mission) => (Config.isAnyMission(m) ? `the ${Config.missionName(m)} (${missionText(m)})` : missionGems(m));
function missionCard(m: Mission, me: PlayerView | null) {
  const { have, size } = Config.missionProgress(m, me ? me.gems : Config.gemRecord(() => 0));
  const name = Config.missionName(m);
  const note = Config.isAnyMission(m) ? anyNote(m.groups) : '';
  const any = Config.isAnyMission(m) ? ` (${m.groups.length === 1 ? 'any colour' : 'any colours'})` : '';
  return `<div class="pcard mission ${any ? 'any' : ''}" data-k="m:${m.id}" title="${name[0].toUpperCase()}${name.slice(1)}: ${missionText(m)}${any}. The first to hold ${any ? 'them' : 'these'} in their collection scores ${m.reward} at the end.">
    <div class="req">${missionGems(m)}</div>${note ? `<div class="req-note">${note}</div>` : ''}<div class="reward">${m.reward}</div>${have ? `<div class="prog" title="You have ${have} of the ${size} gems">${have}/${size}</div>` : ''}</div>`;
}

// Won gems as a chip per colour (a tile + count), then loans, investments, missions.
// (The replay draws players of a game state, which have the same collections.)
function collection(g: View, p: Pick<PlayerView, 'id' | 'gems' | 'loans' | 'invests' | 'missions'>) {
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
const bidSlot = (g: View, p: PlayerView) => `<span class="bidslot" data-k="bid:${p.id}">${bidToken(g, p)}</span>`;
function bidToken(g: View, p: PlayerView) {
  if (g.phase === 'bidding') return p.hasBid ? '<div class="token down" title="Has bid (amount secret)">✓</div>' : '<div class="token wait" title="Still deciding"><i></i><i></i><i></i></div>';
  if (g.phase === 'rps' && g.revealedBids) {
    const tied = !!g.rps && g.rps.tied.includes(p.id);
    return `<div class="token up ${tied ? 'tied' : ''}" title="Bid">${g.revealedBids[p.id]}</div>`;
  }
  const la = g.lastAuction;
  if (la && g.phase === 'reveal') return `<div class="token up ${la.winner === p.id ? 'won' : ''}" title="Bid">${la.bids[p.id]}</div>`;
  return '';
}
// Short status beside the token, only when the token alone doesn't say it.
function bidLabel(g: View, p: PlayerView) {
  if (g.phase === 'rps' && g.rps && g.rps.tied.includes(p.id) && !g.rps.chosen.includes(p.id)) return 'Choosing…';
  if (g.phase === 'reveal' && g.pendingReveal === p.id) return 'Revealing…';
  return '';
}

// follow: watching bots, a button that turns the table to this seat.
function seat(g: View, p: PlayerView, kind: string | null | undefined, follow = false) {
  const acting = g.phase !== 'bidding' && g.phase !== 'over' && g.waitingOn.includes(p.id);
  // at the end every hand goes face up into the value display (endReveal: what it held)
  const handCards = p.endReveal ? `<span class="revealed" title="Revealed at the end">${p.endReveal.map((h) => gem(h)).join('')}</span>`
    : p.hand ? p.hand.map((h, i) => gemCard(h, 'xs', `data-k="hc:${p.id}:${i}"`)).join('')
      : Array.from({ length: p.handCount }, (_, i) => backCard('xs', `data-k="hc:${p.id}:${i}"`)).join('');
  const status = bidLabel(g, p);
  return `<div class="seat-zone ${acting ? 'acting' : ''} ${g.phase === 'bidding' && p.hasBid ? 'has-bid' : ''}" data-k="seat:${p.id}">
    <div class="seat-head">
      <span class="avatar ${p.isBot ? 'bot' : ''}">${esc(initial(p.name))}</span>
      <span class="seat-name"><b>${esc(displayName(p.name))}</b>${seatTag(p, kind)}${g.prevWinner === p.id ? `<span class="crown" data-k="crown:${p.id}" title="Won the last auction">${ICON.crown}</span>` : ''}</span>
      ${follow ? `<button class="small ghost icon follow" data-follow="${esc(p.id)}" title="Follow ${esc(displayName(p.name))}: the table turns to its seat" aria-label="Follow ${esc(displayName(p.name))}">${ICON.eye}</button>` : ''}
      ${coins(p.coins, '', `coins:${p.id}`)}
    </div>
    <div class="seat-status">${bidSlot(g, p)}<span class="bidlabel">${status}</span>
      <span class="seat-hand" data-k="hand:${p.id}" title="Hand: ${p.handCount} secret gem${p.handCount === 1 ? '' : 's'}">${handCards}${p.endReveal ? '' : `<span class="hand-n">${p.handCount}</span>`}</span>
    </div>
    <div class="seat-coll">${collection(g, p)}</div>
  </div>`;
}

// Which offer slots a treasure takes (the first slot first).
function stakeSlots(g: Pick<View, 'gemOffer'>, lot: Lot | null) {
  const out: number[] = [];
  if (!lot || lot.kind !== 'treasure') return out;
  let k = lot.effectiveGems;
  for (const i of [0, 1]) if (k > 0 && g.gemOffer[i]) { out.push(i); k--; }
  return out;
}

function stage(g: View, onAuction: Lot | null, helpable: boolean) {
  const n = g.players.length;
  const inBids = g.players.filter((p) => p.hasBid).length;
  const treasure = !!onAuction && onAuction.kind === 'treasure';
  const stake = stakeSlots(g, onAuction);
  const label = (i: number) => (i === 0 ? '1st' : '2nd');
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

function lastLine(g: View) {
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
interface BoardOptions {
  /** Colours your reveal could move (where each would land is marked). */
  aim?: Set<Gem> | null;
  /** Gems still in hands, by colour (replay): they fill the track by the end, so the faint steps show the final value. */
  ghosts?: Record<string, number> | null;
  /** The colour revealed this round (replay). */
  next?: Gem | null;
}
function boardHtml(chart: View['chart'], gemTypes: readonly Gem[], display: GemCounts, o: BoardOptions = {}) {
  const vals = chart.values;
  const S = vals.length - 1; // steps on a track (counts 1..S)
  const rows = gemTypes.map((t) => {
    const n = display[t];
    const f = n + ((o.ghosts && o.ghosts[t]) || 0); // where it ends up
    const now = valueAt(vals, n), fin = valueAt(vals, f);
    const cells: string[] = [];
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
  const landing = (t: Gem) => (display[t] + 1 <= S ? display[t] + 1 : null);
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
  const ghosts = o.ghosts;
  const outLater = ghosts ? gemTypes.filter((t) => display[t] < PER_TYPE && display[t] + (ghosts[t] || 0) >= PER_TYPE) : [];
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

function valueBoard(g: View, me: PlayerView, canReveal: boolean) {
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
const tip = (text: string) => `<div class="prompt-sub tip">${text}</div>`;
function promptBar(g: GameView, me: PlayerView) {
  const name = (id: string) => esc(displayName(pl(g, id).name));
  const lot = g.lot;
  if (g.phase === 'bidding' && lot) {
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
  if (g.phase === 'rps' && g.rps) {
    const bid = g.revealedBids ? g.revealedBids[g.rps.tied[0]] : '';
    if (g.rps.tied.includes(me.id) && !g.rps.myChoice) {
      const others = g.rps.tied.filter((id) => id !== me.id).map(name);
      return `<div class="prompt active"><div class="prompt-main">
          <div class="prompt-title"><span class="your-move">Tie</span> with ${list(others)} at ${bid}${g.rps.round > 1 ? ` · again` : ''}${tipBtn()}</div>
          ${tip('First-round ties are settled by rock-paper-scissors. The winner pays their bid.')}</div>
        <div class="rps">${RPS_CHOICES.map((c) => `<button class="rps-btn" data-rps="${c}" aria-keyshortcuts="${c[0].toUpperCase()}"><span class="emo" aria-hidden="true">${EMO[c]}</span><span>${cap(c)}</span>${keycap(c[0].toUpperCase())}</button>`).join('')}</div></div>`;
    }
    return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">Tie: ${list(g.rps.tied.map(name))} at ${bid}
      <span class="muted">· ${g.rps.myChoice ? `you chose ${EMO[g.rps.myChoice]}` : 'rock-paper-scissors'}</span></div></div></div>`;
  }
  if (g.phase === 'reveal' && g.pendingReveal) {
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

function overBar(g: View) {
  const r = g.result;
  if (!r) return '';
  const names = r.winners.map((id) => esc(displayName(pl(g, id).name)));
  return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">Game over · ${list(names)} win${names.length > 1 ? '' : 's'}</div></div>
    <div class="row"><button class="primary" id="showResults">Results</button>${reviewOf(g) ? `<button data-replay="0">${ICON.play}<span>Replay</span></button>` : ''}</div></div>`;
}

function resultsModal(g: View, view: AnyView) {
  const r = g.result;
  if (!r) return '';
  const rev = reviewOf(g);
  const win = new Set(r.winners);
  const sorted = r.scores.slice().sort((a, b) => b.total - a.total);
  const isHost = view.hostId === view.me;
  const best = Math.max(1, sorted[0].total);
  const winners = sorted.filter((s) => win.has(s.id)).map((s) => esc(displayName(s.name)));
  const part = (label: string, v: number, sign = false) => (v ? `<span><span class="muted">${label}</span> ${sign && v > 0 ? '+' : ''}${v}</span>` : '');
  const gemsOf = (id: string) => { const p = pl(g, id); return g.gemTypes.filter((t) => p.gems[t]).map((t) => `<span class="rg">${gem(t)}${p.gems[t]}×${r.values[t]}</span>`).join(''); };
  let rank = 0, prev: number | null = null;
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
        <div class="who"><b>${esc(displayName(s.name))}</b>${s.id === view.me && !watching() ? ' <span class="tag you">you</span>' : ''}
          <div class="breakdown">${part('Coins', s.coins)}${part('Gems', s.gems)}${part('Missions', s.missions, true)}${part('Invest', s.invests, true)}${part('Loans', s.loans)}</div>
          <div class="gem-detail">${gemsOf(s.id)}</div></div>
        <div class="bar" aria-hidden="true"><i style="width:${Math.max(2, (Math.max(0, s.total) / best) * 100)}%"></i></div>
        <b class="total num">${s.total}</b>
      </li>`;
    }).join('')}</ol>
    ${rev ? insightsHtml(g, rev, sorted.map((x) => x.id)) : ''}
    <div class="row">${watching() ? '<button class="primary" id="rematch">Watch another</button><button id="exit">Change bots</button>'
      : view.local ? '<button class="primary" id="rematch">Play again</button><button id="exit">Change players</button>' : `${isHost ? '<button class="primary" id="rematch">Back to lobby</button>' : '<span class="muted">The host can start a new game.</span>'}<button id="exit">Leave room</button>`}<button class="ghost" id="hideResults">Show table</button></div>
  </div></div>`;
}
let resultsHidden = false;

// ---------- after the game: insights and the replay ----------
// Once the game is over the engine sends its record (seed, seats, every
// move). Re-running it with the same engine (Engine.review) gives every
// round with all cards face up. The rebuilt game must end exactly where this
// one did (e.g. a page left open across an update of the rules or the cards
// would not), otherwise nothing is shown. Games without a record (saved
// before records existed) simply offer no replay.
let reviewCache: { key: string | null; rev: Review | null } = { key: null, rev: null };
// The outcome without names: a player who leaves mid-game is renamed "… (bot)"
// in the live game, while the record keeps the seats as they were dealt.
const outcome = (res: Result) => JSON.stringify({ ...res, scores: res.scores.map(({ name, ...rest }) => rest) });
function reviewOf(g: View | null) {
  const rec = g && g.phase === 'over' ? g.record : null;
  if (!g || !rec) return null;
  const key = `${rec.seed}|${rec.chart}|${rec.seats.map((x) => x.id).join(',')}|${rec.actions.length}`;
  if (reviewCache.key !== key) {
    let rev = null;
    try {
      const r = Engine.review(rec);
      if (r.final.phase === 'over' && r.final.version === g.version && r.final.result && g.result && outcome(r.final.result) === outcome(g.result)) rev = r;
      else console.warn('The rebuilt game does not match the one played; no replay.');
    } catch (e) { console.warn('No replay:', errorMessage(e)); }
    reviewCache = { key, rev };
  }
  return reviewCache.rev;
}

const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
const netCls = (v: number) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '');
const byColour = (a: Gem, b: Gem) => Config.GEM_TYPES.indexOf(a) - Config.GEM_TYPES.indexOf(b);
/** A round of a finished game that was auctioned: it has its auction and its hindsight. */
type JudgedRound = ReviewRound & { auction: LastAuction; hindsight: NonNullable<ReviewRound['hindsight']> };
const judged = (r: ReviewRound): r is JudgedRound => !!r.hindsight && !!r.auction;
// A player in a replayed state, by id (the state comes from the same game).
const playerIn = (st: Snapshot, id: string) => {
  const p = st.players.find((x) => x.id === id);
  if (!p) throw new Error(`No player ${id} in this game`);
  return p;
};

// Each player's dealt hand by colour, with the round each gem was revealed in
// (null: at the end of the game).
function dealtHands(rev: Review) {
  return rev.rounds[0].start.players.map((p) => {
    const when: Partial<Record<Gem, number[]>> = {};
    for (const r of rev.rounds) {
      const a = r.auction;
      if (a && a.winner === p.id && a.revealed) (when[a.revealed] = when[a.revealed] || []).push(r.round);
    }
    return { id: p.id, gems: p.hand.slice().sort(byColour).map((x) => ({ gem: x, round: (when[x] || []).shift() ?? null })) };
  });
}

// What each treasure was worth in the end: its gems at their final values,
// plus missions it completed. r.hindsight comes from Engine.review.
function worthText(r: JudgedRound, values: GemCounts) {
  const parts = r.auction.taken.map((x) => `${x} ${values[x]}`);
  if (r.hindsight.missions) parts.push(`mission ${r.hindsight.missions}`);
  return `${parts.join(' + ')} = ${r.hindsight.gems + r.hindsight.missions}`;
}

function insightsHtml(g: View, rev: Review, order: string[]) {
  const name = (id: string) => esc(displayName(pl(g, id).name));
  const result = g.result;
  const players = rev.players;
  if (!result || !players) return ''; // only for finished games
  const values = result.values;

  const hands = dealtHands(rev);
  const handRows = order.map((id) => {
    const h = hands.find((x) => x.id === id);
    if (!h) throw new Error(`No hand dealt to ${id}`);
    return `<li><span class="ins-name">${name(id)}</span><span class="ins-hand">${h.gems.map(({ gem: x, round }) => `
      <span class="ins-gem" title="${x}: revealed ${round ? `in round ${round}` : 'at the end'}">${gemCard(x, 'tile')}<small>${round ? `R${round}` : 'end'}</small></span>`).join('')}</span></li>`;
  }).join('');

  // Treasures only: a loan always costs its bid and an investment always
  // earns its bonus, so they can't be bargains or overpays.
  const buys = rev.rounds.filter(judged).filter((r) => r.auction.lot.kind === 'treasure' && r.auction.taken.length);
  const best = buys.filter((r) => r.hindsight.net > 0).sort((a, b) => b.hindsight.net - a.hindsight.net || a.round - b.round).slice(0, 3);
  const worst = buys.filter((r) => r.hindsight.net < 0).sort((a, b) => a.hindsight.net - b.hindsight.net || a.round - b.round).slice(0, 3);
  const buyRow = (r: JudgedRound) => {
    const a = r.auction;
    return `<li><button class="ins-buy" data-replay="${r.round - 1}" title="Round ${r.round}: paid ${a.bid}. At the end: ${worthText(r, values)}. Click to see the round.">
      <span class="ins-r">R${r.round}</span><span class="ins-who">${name(a.winner)}</span>
      <span class="ins-gems">${a.taken.map((x) => gem(x)).join('')}${r.hindsight.missions ? `<span class="ins-plus" title="Completed a mission">+${ICON.star}</span>` : ''}</span>
      <span class="ins-calc num">${a.bid} → ${r.hindsight.gems + r.hindsight.missions}</span><b class="ins-net num ${netCls(r.hindsight.net)}">${signed(r.hindsight.net)}</b></button></li>`;
  };

  const start = players[0].start;
  const cell = (v: number) => `<td class="num ${netCls(v)}">${v ? signed(v) : '<span class="muted">–</span>'}</td>`;
  const pointRows = order.map((id) => {
    const p = players.find((x) => x.id === id);
    if (!p) throw new Error(`No player ${id} in this game`);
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
let replay: { key: string | null; idx: number } | null = null; // while open; idx = round index, rounds.length = the end

function openReplay(idx: number) {
  if (!reviewCache.rev) return;
  replay = { key: reviewCache.key, idx };
  window.scrollTo(0, 0);
  redraw();
}
function closeReplay() { replay = null; redraw(); }
function setFrame(i: number) { if (replay) { replay.idx = i; redraw(); } }
const stepReplay = (d: number) => replay && reviewCache.rev && setFrame(Math.max(0, Math.min(reviewCache.rev.rounds.length, replay.idx + d)));

// Each rock-paper-scissors throw and what it did (display only; the engine decided the winner).
function rpsThrows(history: RpsThrow[][], nm: (name: string) => string) {
  const beats: Record<Rps, Rps> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  return history.map((picks) => {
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

type StoryLine = [string, string];
function rpStory(st: Snapshot, fr: ReviewRound, rev: Review, g: View): { head: string; lines: StoryLine[] } {
  const a = fr.auction;
  const vals = g.chart.values;
  const nm = (id: string) => `<b>${esc(displayName(playerIn(st, id).name))}</b>`;
  const nmByName = (n: string) => `<b>${esc(displayName(n))}</b>`;
  if (!a) return { head: 'Bidding', lines: [] };
  const lines: StoryLine[] = [];
  const bids = st.players.map((p): [string, number] => [p.id, a.bids[p.id]]).sort((x, y) => y[1] - x[1]);
  lines.push(['Bids', bids.map(([id, b]) => `<span class="rp-bid ${id === a.winner ? 'won' : ''}">${nm(id)} <span class="num">${b}</span></span>`).join('')]);
  const tied = st.players.filter((p) => a.bids[p.id] === a.bid).map((p) => p.id);
  if (a.tieBreak === 'tie-clockwise') {
    // a tie broken clockwise always follows an earlier auction, so there is a last winner
    const prev = st.players[st.prevWinner ?? -1];
    lines.push(['Tie', `${list(tied.map(nm))} bid ${a.bid}. A tie goes to the tied player closest clockwise after the last auction’s winner, ${nm(prev.id)}: ${nm(a.winner)}.`]);
  } else if (a.tieBreak === 'rps') {
    lines.push(['Tie', `${list(tied.map(nm))} bid ${a.bid} in the first auction: rock-paper-scissors.<span class="rp-throws">${rpsThrows(a.rpsHistory || [], nmByName)}</span>`]);
  }
  const next = fr.second != null && fr.second < a.bid ? ` <span class="muted">Next highest bid: ${fr.second}.</span>` : '';
  if (a.lot.kind === 'treasure') lines.push(['Won', `${nm(a.winner)} pays ${a.bid} and takes ${a.taken.map((x) => gem(x)).join(' + ') || 'nothing'}.${next}`]);
  else if (a.lot.kind === 'loan') lines.push(['Won', `${nm(a.winner)} takes the loan for ${a.bid}: gets ${a.lot.amount} − ${a.bid} = ${a.lot.amount - a.bid} now, repays ${a.lot.amount} at the end.${next}`]);
  else lines.push(['Won', `${nm(a.winner)} locks ${a.bid} on the investment: it comes back with +${a.lot.amount} at the end.${next}`]);
  if (a.revealed) {
    const n0 = st.valueDisplay[a.revealed];
    const after = valueAt(vals, n0 + 1);
    lines.push(['Reveal', `${nm(a.winner)} reveals ${gem(a.revealed)} from hand: ${a.revealed} goes from ${valueAt(vals, n0)} to ${after === null ? `nothing (all ${PER_TYPE} revealed, nobody can hold it)` : `${after} per gem`}.`]);
  } else lines.push(['Reveal', `${nm(a.winner)}’s hand is empty: nothing to reveal.`]);
  for (const c of fr.claimed) lines.push(['Mission', `${nm(c.playerId)} completes ${missionInline(c.mission)}: +${c.mission.reward} at the end.`]);
  const finalResult = rev.final.result;
  if (judged(fr) && finalResult) {
    const h = fr.hindsight;
    const R = rev.rounds.length;
    const txt = a.lot.kind === 'treasure' ? `Worth at the end: ${worthText(fr, finalResult.values)}, for ${a.bid} paid`
      : a.lot.kind === 'loan' ? `The ${a.lot.amount} is repaid in full, so the loan cost its bid`
      : `The ${a.bid} locked comes back${R > fr.round ? ` after ${R - fr.round} more round${R - fr.round > 1 ? 's' : ''}` : ''}, with the bonus`;
    lines.push(['Hindsight', `${txt}: <b class="${netCls(h.net)}">${signed(h.net)}</b> for ${nm(a.winner)}.`]);
  }
  const head = a.lot.kind === 'treasure' ? `${nm(a.winner)} wins ${a.taken.map((x) => gem(x)).join(' + ')} for ${a.bid}`
    : a.lot.kind === 'loan' ? `${nm(a.winner)} takes the loan of ${a.lot.amount} for ${a.bid}`
    : `${nm(a.winner)} wins the investment (+${a.lot.amount}) for ${a.bid}`;
  return { head, lines };
}

function rpEndStory(st: Snapshot, g: View): { head: string; lines: StoryLine[] } {
  const r = st.result;
  if (!r) return { head: '', lines: [] }; // the end of a finished game has its result
  const nm = (id: string) => `<b>${esc(displayName(playerIn(st, id).name))}</b>`;
  const sorted = r.scores.slice().sort((x, y) => y.total - x.total);
  const best = sorted[0].total;
  const ws = r.winners.map(nm);
  const held = st.players.filter((p) => p.hand.length);
  const out = g.gemTypes.filter((t) => st.valueDisplay[t] >= PER_TYPE);
  const lines: StoryLine[] = [
    ['Hands', held.length ? `Every hand is revealed onto the value board: ${held.map((p) => `${nm(p.id)} ${p.hand.slice().sort(byColour).map((x) => gem(x)).join('')}`).join(' · ')}.` : 'Every hand was already empty.'],
    ['Values', `${g.gemTypes.filter((t) => st.valueDisplay[t] < PER_TYPE).map((t) => `${gem(t)} ${r.values[t]}`).join(' · ')}${out.length ? ` · ${out.map((t) => gem(t)).join('')} all ${PER_TYPE} revealed, ${NONE_HELD}` : ''}`],
    ['Scores', sorted.map((x) => `<span class="rp-bid ${r.winners.includes(x.id) ? 'won' : ''}">${nm(x.id)} <span class="num">${x.total}</span></span>`).join('')],
  ];
  return { head: `Game over: ${list(ws)} win${ws.length > 1 ? '' : 's'} with ${best}`, lines };
}

function rpSeat(st: Snapshot, p: Player, fr: ReviewRound | null, g: View, end: boolean, kind: string | null | undefined) {
  const i = st.players.indexOf(p);
  const a = fr && fr.auction;
  const bid = a ? a.bids[p.id] : null;
  const won = !!a && a.winner === p.id;
  const tiedLost = !!a && !won && bid === a.bid;
  const multi = local && local.humans.length > 1;
  const hand = p.hand.slice().sort(byColour);
  const out = won && a.revealed ? hand.indexOf(a.revealed) : -1;
  const result = st.result;
  const score = end && result ? result.scores.find((x) => x.id === p.id)?.total : null;
  const token = end ? `<span class="rp-total" title="Final total">${score}</span>`
    : a ? `<div class="token up ${won ? 'won' : tiedLost ? 'tied' : ''}" title="${esc(displayName(p.name))} bid ${bid}">${bid}</div>` : '';
  const label = end ? (result && result.winners.includes(p.id) ? 'wins' : 'total')
    : won ? (a.tieBreak ? 'won the tie' : 'won') : tiedLost ? 'lost the tie' : '';
  return `<div class="seat-zone rp-seat ${won ? 'won' : ''}">
    <div class="seat-head">
      <span class="avatar ${p.isBot ? 'bot' : ''}">${esc(initial(p.name))}</span>
      <span class="seat-name"><b>${esc(displayName(p.name))}</b>${seatTag(p, kind)}${p.id === g.me && !p.isBot && !multi ? '<span class="tag you">you</span>' : ''}${!end && st.prevWinner === i ? `<span class="crown" title="Won the last auction (ties go clockwise from here)">${ICON.crown}</span>` : ''}</span>
      ${coins(p.coins)}
    </div>
    <div class="seat-status"><span class="bidslot">${token}</span><span class="bidlabel">${label}</span>
      <span class="seat-hand rp-hand" title="${end ? 'Revealed at the end' : 'Hand (secret during the game)'}"><span class="rp-cap">${end && hand.length ? 'at the end' : 'hand'}</span>${hand.map((h, k) => gemCard(h, `xs ${k === out ? 'rp-out' : ''} ${end ? 'rp-faded' : ''}`, k === out ? 'title="Revealed this round"' : '')).join('') || '<span class="empty-zone">empty</span>'}</span>
    </div>
    <div class="seat-coll">${collection(g, p) || '<span class="empty-zone">no collection</span>'}</div>
  </div>`;
}

// One step of the replay (i = round index, rounds.length = the end), with the
// parts whose height changes from round to round as HTML.
function rpFrame(view: AnyView, g: View, rev: Review, i: number) {
  const R = rev.rounds.length;
  const fr = i === R ? null : rev.rounds[i];
  const end = !fr;
  const st = fr ? fr.start : rev.final;
  const a = fr && fr.auction;
  const nameOf = (id: string) => displayName(playerIn(st, id).name);
  const myIdx = Math.max(0, st.players.findIndex((p) => p.id === g.me));
  const order = st.players.slice(myIdx).concat(st.players.slice(0, myIdx));
  const story = fr ? rpStory(st, fr, rev, g) : rpEndStory(st, g);
  const claimed = new Map((fr ? fr.claimed : []).map((c) => [c.mission.id, c.playerId]));
  const ghosts = end ? null : Object.fromEntries(g.gemTypes.map((t) => [t, st.players.reduce((n, p) => n + p.hand.filter((x) => x === t).length, 0)]));
  return {
    fr, end, st, a, nameOf, order,
    seats: order.map((p) => rpSeat(st, p, fr, g, end, view.seats.find((s) => s.id === p.id)?.bot)).join(''),
    story: `<h4 class="rp-head">${story.head}</h4>
      <dl class="rp-lines">${story.lines.map(([k, v]) => `<div class="rp-line ${k === 'Hindsight' ? 'hind' : ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
    missions: st.missions.map((m) => { const by = claimed.get(m.id); return `<div class="rp-mission ${by !== undefined ? 'claimed' : ''}">${missionCard(m, null)}${by !== undefined ? `<span class="rp-claim">→ ${esc(nameOf(by))}</span>` : ''}</div>`; }).join('') || '<span class="empty-zone">All claimed</span>',
    values: `<div class="zone-head"><h3>Values</h3><span class="chart-tag">Chart ${esc(g.chart.id)} · ${esc(g.chart.name)}</span></div>
      ${boardHtml(g.chart, g.gemTypes, st.valueDisplay, { ghosts, next: a && a.revealed })}
      <p class="rp-legend">${end ? 'Final values: every hand is on the board.' : `Faint gems are still in hands. They all reach the board by the end, so the number after → is each colour’s final value.${a && a.revealed ? ' The gold outline is the gem revealed this round.' : ''}`}</p>`,
  };
}

// Stepping through the replay moves nothing but what the round changed. The
// parts whose height changes from round to round (the seats as collections
// wrap, the story under the auction, the missions as they are claimed, the
// value board) each keep the height of their tallest round, so the auction
// cards between them hold still. Measured once per replay and width: every
// round's version is laid out out of sight at that part's width. Not on
// phones: there the auction comes first with nothing above it that changes,
// and a story kept as tall as the longest would leave a gap under most.
const RP_PINS = [['seats', '.rp-seats'], ['story', '.rp-story'], ['missions', '.missions-zone .mission-grid'], ['values', '.zone.values']] as const;
type RpPart = (typeof RP_PINS)[number][0];
let rpPinned: { key: string; h: Record<RpPart, number> } | null = null;
let rpRepin: (() => void) | null = null; // the replay on screen, measured again after a resize

function pinReplay(view: AnyView, g: View, rev: Review, key: string | null) {
  const root = document.querySelector<HTMLElement>('.replay');
  if (!root) return;
  const parts = RP_PINS.map(([k, sel]) => [k, root.querySelector<HTMLElement>(sel)] as const);
  if (matchMedia('(max-width: 720px)').matches) {
    for (const [, el] of parts) if (el) el.style.minHeight = '';
    return;
  }
  const widthsNow = () => parts.map(([, el]) => (el ? el.getBoundingClientRect().width : 0));
  let frames: ReturnType<typeof rpFrame>[] | null = null;
  for (let pass = 0; pass < 2; pass++) {
    const widths = widthsNow();
    const layout = `${key}|${widths.map((w) => w.toFixed(1)).join(',')}`;
    if (!rpPinned || rpPinned.key !== layout) {
      frames ||= Array.from({ length: rev.rounds.length + 1 }, (_, i) => rpFrame(view, g, rev, i));
      const box = document.createElement('div');
      box.className = 'rp-sizer';
      box.setAttribute('aria-hidden', 'true');
      box.innerHTML = frames.map((f) => parts.map(([k, el], j) => (el ? `<div class="${el.className}" data-part="${k}" style="width:${widths[j]}px">${f[k]}</div>` : '')).join('')).join('');
      root.append(box);
      const h: Record<RpPart, number> = { seats: 0, story: 0, missions: 0, values: 0 };
      box.querySelectorAll<HTMLElement>('[data-part]').forEach((el) => {
        const k = el.dataset.part as RpPart;
        h[k] = Math.max(h[k], Math.ceil(el.getBoundingClientRect().height));
      });
      box.remove();
      rpPinned = { key: layout, h };
    }
    for (const [k, el] of parts) if (el) el.style.minHeight = `${rpPinned.h[k]}px`;
    // the taller page can bring a scrollbar, which narrows every part: then measure again
    if (widthsNow().every((w, j) => w === widths[j])) break;
  }
}
let rpResizeTimer: number | undefined;
window.addEventListener('resize', () => {
  clearTimeout(rpResizeTimer);
  rpResizeTimer = setTimeout(() => { if (replay && rpRepin) rpRepin(); }, 150);
});

function renderReplay(view: AnyView, g: View, rev: Review, rp: NonNullable<typeof replay>) {
  const R = rev.rounds.length;
  const idx = Math.max(0, Math.min(R, rp.idx));
  rp.idx = idx;
  const { fr, end, st, nameOf, order, ...parts } = rpFrame(view, g, rev, idx);
  spot = '';
  document.title = `Replay · ${fr ? `Round ${fr.round}` : 'End'} · Gem Auction`;
  const focusId = document.activeElement && document.activeElement.id;

  const chip = (r: ReviewRound, i: number) => {
    const x = r.auction;
    const what = !x ? '' : x.lot.kind === 'treasure' ? x.taken.map((t) => gem(t)).join('') : x.lot.kind === 'loan' ? `L${x.lot.amount}` : `+${x.lot.amount}`;
    const label = !x ? `Round ${r.round}` : `Round ${r.round}: ${nameOf(x.winner)} won ${x.lot.kind === 'treasure' ? x.taken.join(' and ') : x.lot.kind === 'loan' ? `the loan of ${x.lot.amount}` : `the investment +${x.lot.amount}`} for ${x.bid}`;
    return `<button class="rp-chip k-${x ? x.lot.kind : 'none'} ${i === idx ? 'on' : ''}" id="rpf-${i}" data-frame="${i}" title="${esc(label)}" aria-label="${esc(label)}" ${i === idx ? 'aria-current="step"' : ''}>
      <span class="rp-cr">${r.round}</span><span class="rp-cw">${what}</span><span class="rp-ci">${x ? esc(nameOf(x.winner).slice(0, 3)) : ''}</span></button>`;
  };
  const timeline = `<nav class="rp-time" aria-label="Rounds"><div class="rp-strip">${rev.rounds.map(chip).join('')}
    <button class="rp-chip k-end ${end ? 'on' : ''}" id="rpf-${R}" data-frame="${R}" aria-label="End of the game" ${end ? 'aria-current="step"' : ''}><span class="rp-cr">End</span><span class="rp-cw">${ICON.crown}</span><span class="rp-ci"></span></button></div></nav>`;

  const lot = fr ? st.lot : null;
  const stake = stakeSlots(st, lot);
  const stage = `<section class="zone stage rp-stage" aria-label="Auction">
    <div class="zone-head"><h3>${fr ? `Round ${fr.round} <span class="muted">of ${R}</span>` : 'End of the game'}</h3></div>
    <div class="stage-row">
      ${deck(st.auctionDeck.length, 'aucback', 'Auction deck', 'aucdeck')}
      <div class="lot-slot"><div class="lot-wrap">${lotCard(lot, 'lg')}</div></div>
      <div class="stage-arrow ${lot && lot.kind === 'treasure' ? '' : 'off'}" aria-hidden="true">${ICON.arrow}</div>
      <div class="offer ${lot && lot.kind === 'treasure' ? '' : 'idle'}" aria-label="Gem offer">
        ${[0, 1].map((i) => `<div class="offer-slot ${stake.includes(i) ? 'stake' : ''}">${gemCard(st.gemOffer[i], 'lg')}<span class="slot-label">${i === 0 ? '1st' : '2nd'}</span></div>`).join('')}
      </div>
      ${deck(st.gemDeck.length, 'gemback', 'Gem deck', 'gemdeck')}
    </div>
    <div class="rp-story" aria-live="polite">${parts.story}</div>
  </section>`;

  const missions = `<section class="zone missions-zone" aria-label="Missions">
    <div class="zone-head"><h3>Missions</h3></div>
    <div class="mission-grid">${parts.missions}</div>
  </section>`;
  const values = `<section class="zone values" aria-label="Value board">${parts.values}</section>`;

  const nav = `<div class="rp-nav">
    <button id="rpPrev" ${idx === 0 ? 'disabled' : ''} aria-label="Previous round">${ICON.left}<span class="lbl">Previous</span></button>
    <div class="rp-pos"><b>${fr ? `Round ${fr.round}` : 'End'}</b> <span class="muted">${fr ? `of ${R}` : `after ${R} rounds`}</span><span class="rp-keys">← → to step</span></div>
    <button class="primary" id="rpNext" ${end ? 'disabled' : ''} aria-label="Next round"><span class="lbl">Next</span>${ICON.arrow}</button>
  </div>`;

  $roomInfo.innerHTML = `
    <div class="game-meta"><span class="round">Replay</span><span class="meter-label">all cards face up</span></div>
    <div class="tools"><button class="small ghost icon" id="closeReplay" title="Back to the results (Esc)" aria-label="Close the replay">${ICON.close}<span class="lbl">Close replay</span></button></div>`;
  $app.innerHTML = `<div class="replay n${order.length}" style="--n:${order.length}">
    ${timeline}
    <section class="rp-seats" aria-label="Players, clockwise">${parts.seats}</section>
    ${missions}
    ${stage}
    ${values}
    ${nav}
  </div>`;

  rpRepin = () => pinReplay(view, g, rev, rp.key);
  rpRepin();

  const on = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('closeReplay', closeReplay);
  on('rpPrev', () => stepReplay(-1));
  on('rpNext', () => stepReplay(1));
  $$('[data-frame]').forEach((b) => (b.onclick = () => setFrame(Number(b.dataset.frame))));
  // keep the current round in view in the strip, without scrolling the page
  const strip = document.querySelector('.rp-strip');
  const cur = document.getElementById(`rpf-${idx}`);
  if (strip && cur) strip.scrollLeft = cur.offsetLeft - (strip.clientWidth - cur.offsetWidth) / 2;
  const f = focusId && document.getElementById(focusId);
  if (f && !('disabled' in f && f.disabled)) f.focus({ preventScroll: true });
}

function drawer(g: View) {
  const rounds: { round: number; lines: string[] }[] = [];
  for (const l of g.log) {
    if (!rounds.length || rounds[rounds.length - 1].round !== l.round) rounds.push({ round: l.round, lines: [] });
    rounds[rounds.length - 1].lines.push(l.text);
  }
  return `<aside class="drawer ${drawerOpen ? 'open' : ''}" aria-label="History" ${drawerOpen ? '' : 'aria-hidden="true"'}>
    <div class="drawer-head"><h2>History</h2><button class="icon ghost" id="closeDrawer" aria-label="Close history">${ICON.close}</button></div>
    <div class="log">${rounds.reverse().map((r) => `<section><h4>Round ${r.round}</h4>${r.lines.map((t) => `<p>${esc(t)}</p>`).join('')}</section>`).join('')}</div>
  </aside>`;
}

function hiddenHand(g: View, me: PlayerView, view: AnyView) {
  const backs = Array.from({ length: me.handCount }, (_, i) => backCard('md', `data-k="hc:${me.id}:${i}" style="--i:${i - (me.handCount - 1) / 2}"`)).join('');
  const peek = view.local && g.phase !== 'over' && !view.catchup
    ? `<div class="peek">${playing().humans.map((id) => `<button class="small ghost" data-peek="${id}">${ICON.eye}<span>${esc(displayName(pname(id)))}</span></button>`).join('')}</div>` : '';
  return `<div class="fan" data-k="hand:${me.id}">${backs || '<span class="empty-zone">Empty</span>'}</div>${peek}`;
}

// Your hand. When you must reveal, each card is a button that says what it
// would do to its colour's value.
function handFan(g: View, me: OwnPlayerView, canReveal: boolean) {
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

function publicBar(g: View) {
  const names = g.waitingOn.map((id) => esc(displayName(pl(g, id).name)));
  return `<div class="prompt"><div class="prompt-main"><div class="prompt-title">${names.length ? `Waiting for ${list(names)}…` : '…'}</div></div></div>`;
}

// Watching bots: what is going on, and the controls in place of a player's.
// It changes at once, while the table may still be animating the last move,
// so it never names an auction's winner: the table shows that when it gets there.
function watchBar(g: View) {
  const L = playing();
  const what = g.phase === 'reveal' ? 'The winner reveals a gem'
    : g.phase === 'rps' ? 'A tie: rock, paper, scissors'
      : g.lot ? `Bidding on ${lotPhrase(g.lot)}` : '…';
  const left = g.phase === 'bidding' ? g.waitingOn.map((id) => esc(displayName(pl(g, id).name))) : [];
  return `<div class="prompt watch-bar"><div class="prompt-main">
      <div class="prompt-title"><span><span class="muted">Round ${g.round} ·</span> ${what}</span></div>
      <div class="prompt-sub">${L.paused ? 'Paused' : left.length ? `${list(left)} still to bid` : ''}</div></div>
    <div class="watch-ctl">
      <button class="small ${L.paused ? 'primary' : ''}" id="watchPause" aria-keyshortcuts="Space">${L.paused ? `${ICON.play}<span>Go on</span>` : `${ICON.pause}<span>Pause</span>`}${keycap('Space')}</button>
      <button class="small ghost" id="watchSkip" title="Play the rest of the game at once, to the results">${ICON.skip}<span>Skip to end</span></button>
    </div></div>`;
}
// Watching bots: draw the table from another bot's seat.
function follow(id: string | undefined) {
  const L = playing();
  if (!id || !L.state.players.some((p) => p.id === id)) return;
  L.anchor = id;
  renderLocal(false);
}

// Pass-and-play: shown in place of your controls while the table replays
// what happened since you last had the device.
function catchUpBar(r: { step: number; total: number }) {
  return `<div class="prompt catchup"><div class="prompt-main">
      <div class="prompt-title">${ICON.history}<span>Catching up <span class="muted">· what happened since you last had the device</span></span></div></div>
    <div class="catchup-end"><span class="pips" role="img" aria-label="Step ${r.step} of ${r.total}">${Array.from({ length: r.total }, (_, i) => `<i class="${i < r.step ? 'on' : ''}"></i>`).join('')}</span>
      <button class="small" id="skipCatchUp">Skip</button></div></div>`;
}

function dock(g: GameView, me: PlayerView, view: AnyView, canReveal: boolean) {
  const mine = view.catchup || (view.local && !view.private) ? false
    : (g.phase === 'bidding' && g.myBid === null) || (g.phase !== 'bidding' && g.phase !== 'over' && g.waitingOn.includes(me.id));
  const watch = watching();
  const multi = view.local && !!local && (local.humans.length > 1 || watch);
  const who = esc(displayName(me.name));
  // (no data-k on the catch-up bar: the animations would re-enter it every
  // round; watching, only the status waits for the table, not the controls)
  return `<section class="dock ${mine ? 'acting' : ''}" data-k="seat:${me.id}" aria-label="${watch ? 'The bot you follow' : 'Your area'}">
    <div class="dock-prompt" ${view.catchup || (watch && g.phase !== 'over') ? '' : 'data-k="prompt"'} aria-live="polite">${view.catchup ? catchUpBar(view.catchup) : g.phase === 'over' ? overBar(g) : watch ? watchBar(g) : view.local && !view.private ? publicBar(g) : promptBar(g, me)}</div>
    <div class="dock-me">
      <div class="purse">
        <div class="purse-name"><span class="avatar me">${esc(initial(me.name))}</span><b>${who}</b>${g.prevWinner === me.id ? `<span class="crown" data-k="crown:${me.id}" title="Won the last auction">${ICON.crown}</span>` : ''}</div>
        ${coins(me.coins, 'big', `coins:${me.id}`)}
        ${me.locked ? `<div class="muted small">+ ${me.locked} locked</div>` : ''}
        <div class="purse-bid">${bidSlot(g, me)}</div>
      </div>
      <div class="hand-zone ${canReveal ? 'pick' : ''}">
        <div class="zone-head">${watch ? `<h3 title="Every hand is face up while you watch">${ICON.eye}${who}’s hand</h3>` : `<h3 title="Secret: only you see your hand">${ICON.lock}${multi ? `${who}’s hand` : 'Hand'}</h3>`}${view.local && playing().peeking && !view.catchup ? '<button class="small ghost" id="hideHand">Hide</button>' : ''}</div>
        ${me.endReveal ? `<div class="fan" data-k="hand:${me.id}"><span class="revealed" title="Revealed at the end">${me.endReveal.map((h) => gem(h)).join('') || '<span class="empty-zone">Empty</span>'}</span></div>` : !isOwn(me) ? hiddenHand(g, me, view) : handFan(g, me, canReveal)}
        <div class="zone-note tip">Secret. You reveal one each time you win; the rest at the end.</div>
      </div>
      <div class="coll-zone">
        <div class="zone-head"><h3>Collection</h3></div>
        <div class="seat-coll">${collection(g, me)}</div>
      </div>
    </div>
  </section>`;
}

let lotHelpRound: number | null = null; // round whose loan/invest explainer is open
// Tips: one-line explanations under your prompts and on the board, off by
// default. Players who never chose get a dismissible first-game offer.
let tipsOn = store.getItem('gemauction.tips') === '1';
const firstBar = () => (store.getItem('gemauction.tips') === null
  ? `<div class="firstbar" role="note"><span>First game?</span><button class="small primary" id="tipsYes">Turn on tips</button><button class="small ghost" id="rulesBtn3">Rules</button><button class="small ghost icon" id="tipsNo" aria-label="Dismiss">${ICON.close}</button></div>` : '');
let spot: '' | 'reveal' | 'rps' = ''; // "your move" spotlight on the table

// A move you just sent is shown as made right away and stays that way even
// while older queued views are still being animated (so the bid box or the
// hand never pops back). Forgotten if the move is refused.
let pendingMove: ({ key: string } & ({ type: 'bid'; value: number } | { type: 'rps'; value: Rps } | { type: 'reveal'; value: Gem })) | null = null;
const moveKey = (g: View) => `${g.round}:${g.phase}:${g.rps ? g.rps.round : 0}:${g.me}`;
function withPending(g: View): GameView {
  const pm = pendingMove;
  if (!pm || g.me === null || pm.key !== moveKey(g)) return g;
  return {
    ...g,
    players: g.players.map((p) => (p.id === g.me && pm.type === 'bid' ? { ...p, hasBid: true } : p)),
    waitingOn: g.waitingOn.filter((id) => id !== g.me),
    myBid: pm.type === 'bid' && g.myBid === null ? pm.value : g.myBid,
    rps: pm.type === 'rps' && g.rps ? { ...g.rps, myChoice: g.rps.myChoice || pm.value, chosen: [...new Set([...g.rps.chosen, g.me])] } : g.rps,
    revealing: pm.type === 'reveal',
  };
}

function renderGame(view: AnyView & { game: View }) {
  const raw = view.game;
  if (replay) {
    const rev = reviewOf(raw);
    if (rev && reviewCache.key === replay.key) return renderReplay(view, raw, rev, replay);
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
  const myRps = privateView && g.phase === 'rps' && !!g.rps && g.rps.tied.includes(me.id) && !g.rps.myChoice;
  const myBid = privateView && g.phase === 'bidding' && g.myBid === null;
  spot = canReveal ? 'reveal' : myRps ? 'rps' : '';
  // several games can be open in tabs: name the room in the title
  const watch = watching();
  document.title = `${canReveal || myRps || myBid ? '● Your move · ' : ''}${watch ? 'Watching bots · ' : view.local ? 'On this device · ' : `${view.code} · `}Gem Auction`;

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
      <button class="small ghost icon" id="speedBtn" title="${watch ? 'Speed of the bots and the animations' : 'Animation speed'} (click to change)" aria-label="${watch ? 'Speed' : 'Animation speed'}: ${speedName}">${ICON.speed}<span class="lbl">${speedLabel()}</span></button>
      ${view.local ? `<button class="small ghost icon" id="quitLocal" title="Quit this game" aria-label="Quit">${ICON.exit}<span class="lbl">Quit</span></button>`
        : `<button class="small ghost icon ${leaveArmed() ? 'armed' : ''}" id="leaveGame" title="${session?.mode === 'host' ? 'Close the room for everyone' : 'Leave the game: a bot takes your seat'}" aria-label="Leave">${ICON.exit}<span class="lbl">${leaveArmed() ? 'Click again to leave' : 'Leave'}</span></button>`}
    </div>`;
  $app.innerHTML = `${watch ? '' : firstBar()}
    <div class="table n${opps.length} phase-${g.phase} ${spot ? `spot-${spot}` : ''} ${tipsOn ? 'tips-on' : ''}">
      <section class="opps" aria-label="Other players, clockwise from your left">${opps.map((p) => seat(g, p, view.seats.find((s) => s.id === p.id)?.bot, watch)).join('')}</section>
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
    if (refocus instanceof HTMLInputElement && refocus.id === 'bid') { const v = refocus.value; refocus.value = ''; refocus.value = v; }
  }
  takeBidFocus();

  // Grey out your controls once you act: the table may still be animating
  // the previous move, so the next view can take a moment. They stay off
  // until that view replaces them, or come back if the move was refused
  // (every refusal shows an error toast).
  const sent = () => {
    const els = [document.querySelector('[data-k="prompt"]'), document.querySelector('.fan.pick')].filter((e) => e !== null);
    els.forEach((e) => e.classList.add('sent'));
    setTimeout(() => els.forEach((e) => e.classList.remove('sent')), 12000);
  };
  const bid = document.getElementById('bid');
  const cap = me.bidCap;
  if (bid instanceof HTMLInputElement && cap !== null) {
    const submit = () => {
      const amount = parseInt(bid.value || '0', 10);
      sent();
      if (Number.isInteger(amount) && amount >= 0 && amount <= cap) pendingMove = { key: moveKey(raw), type: 'bid', value: amount };
      act({ type: 'bid', amount });
    };
    bid.oninput = () => { bidDraft = bid.value; touchBid(); };
    bid.onpointerdown = touchBid;
    $('bidBtn').onclick = submit; // Enter in the box: see the keyboard section
    $$('[data-step]').forEach((b) => (b.onclick = () => stepBid(Number(b.dataset.step))));
  }
  $$('[data-rps]').forEach((b) => (b.onclick = () => {
    const choice = b.dataset.rps;
    if (!Engine.isRps(choice)) return;
    sent(); pendingMove = { key: moveKey(raw), type: 'rps', value: choice }; act({ type: 'rps', choice });
  }));
  $$('[data-reveal]').forEach((b) => (b.onclick = () => {
    const gem = b.dataset.reveal;
    if (!Config.isGem(gem)) return;
    sent(); pendingMove = { key: moveKey(raw), type: 'reveal', value: gem }; act({ type: 'reveal', gem });
  }));
  const on = (id: string, fn: (e: MouseEvent) => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  const setDrawer = (open: boolean) => {
    drawerOpen = open;
    const d = document.querySelector('.drawer');
    if (d) { d.classList.toggle('open', open); d.toggleAttribute('aria-hidden', !open); }
  };
  on('openDrawer', () => setDrawer(!drawerOpen));
  on('closeDrawer', () => setDrawer(false));
  on('hideResults', () => { resultsHidden = true; redraw(); });
  $$('[data-replay]').forEach((b) => (b.onclick = () => openReplay(Number(b.dataset.replay))));
  on('showResults', () => { resultsHidden = false; redraw(); });
  on('speedBtn', () => cycleSpeed(document.getElementById('speedBtn')));
  const setTips = (v: boolean) => {
    tipsOn = v;
    store.setItem('gemauction.tips', v ? '1' : '0');
    const t = $app.querySelector('.table');
    if (t) t.classList.toggle('tips-on', v);
    $$('.tip-btn').forEach((b) => { b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); b.title = v ? 'Hide tips' : 'Explain'; });
    const fb = $app.querySelector('.firstbar');
    if (fb) fb.remove();
  };
  on('tipBtn', () => setTips(!tipsOn));
  on('tipsYes', () => setTips(true));
  on('tipsNo', () => setTips(false));
  wireRules();
  wireKeys();
  const toggleHelp = (open: boolean) => {
    lotHelpRound = open ? g.round : null;
    const el = document.getElementById('lotExplain');
    if (el) el.classList.toggle('hidden', !open);
  };
  on('lotHelp', (e) => { e.stopPropagation(); toggleHelp(lotHelpRound !== g.round); });
  on('lotExplainClose', () => toggleHelp(false));
  if (view.local) {
    on('skipCatchUp', () => endCatchUp(true));
    on('rematch', () => startLocal(playing().setup));
    on('exit', () => quitLocal(watch ? 'watch' : 'device'));
    on('watchPause', () => setPaused(!playing().paused));
    on('watchSkip', skipToEnd);
    $$('[data-follow]').forEach((b) => (b.onclick = () => follow(b.dataset.follow)));
    on('hideHand', () => { const L = playing(); L.peeking = false; L.viewer = null; localStep(); });
    $$('[data-peek]').forEach((b) => (b.onclick = () => { playing().curtain = { id: b.dataset.peek ?? '', peek: true }; renderLocal(); }));
    on('quitLocal', () => confirmClick($('quitLocal'), quitLocal));
  } else {
    // the label of the Leave button
    const leaveLabel = (text: string) => { const l = document.querySelector('#leaveGame .lbl'); if (l) l.textContent = text; };
    on('rematch', () => request({ t: 'rematch' }));
    on('exit', leaveGame);
    on('leaveGame', () => {
      if (leaveArmed()) return leaveGame();
      leaveArmedUntil = Date.now() + 3000;
      $('leaveGame').classList.add('armed');
      leaveLabel('Click again to leave');
      setTimeout(() => { const x = document.getElementById('leaveGame'); if (x && !leaveArmed()) { x.classList.remove('armed'); leaveLabel('Leave'); } }, 3100);
    });
  }
}

// ---------- keyboard ----------
// keys.ts decides what a key means from what is on screen; this reads the
// page for it and acts, by clicking the same buttons a mouse would, so a
// key goes through the same checks (a move already sent, a refused move).
// The pass-the-device screen ignores Enter for this long after it appears,
// so the previous player's extra Enter can't show the next player's cards.
const CURTAIN_GUARD = 600;
const MODALS: Partial<Record<string, Modal>> = { rulesModal: 'rules', keysModal: 'keys' };

let keysOpen = false;
let keysReturn: string | null = null; // id of what had focus before the shortcuts opened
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
  $('closeKeys').onclick = () => setKeys(false);
}
function setKeys(open: boolean) {
  keysOpen = open;
  const m = document.getElementById('keysModal');
  if (open && !m) {
    keysReturn = document.activeElement && document.activeElement.id;
    $app.insertAdjacentHTML('beforeend', keysModal());
    wireKeys();
    $('closeKeys').focus();
  } else if (!open && m) {
    m.remove();
    const back = keysReturn && document.getElementById(keysReturn);
    if (back) back.focus();
    keysReturn = null;
    takeBidFocus();
  }
}

// The bid box takes focus when it appears, so digits reach it even where a
// browser extension takes keys typed outside a text box (keyboard-navigation
// ones such as Vimium do). Until you touch it, it acts as if nothing had focus
// (keys.ts, bidFresh). Not on touch screens, where focus opens the on-screen
// keyboard, and not away from a dialog, the history or a text box: then it
// waits for the next redraw or for the dialog to close.
const KEYBOARD = '(hover: hover) and (pointer: fine)'; // as the key hints (style.css)
function takeBidFocus() {
  const box = document.getElementById('bid');
  if (!(box instanceof HTMLInputElement)) { bidFocusDue = true; bidFresh = false; return; }
  const a = document.activeElement;
  // focused without you touching it (a dialog gave focus back to "bid"): fresh too
  if (a === box) { if (bidFocusDue) { bidFocusDue = false; bidFresh = true; } return; }
  if (!bidFocusDue || !matchMedia(KEYBOARD).matches || document.querySelector('.modal, .curtain')) return;
  if (a instanceof HTMLElement && (isField(a) || a.closest('.drawer'))) return;
  box.focus({ preventScroll: true });
  bidFocusDue = false;
  bidFresh = true;
}
// You typed in the box, stepped the bid, or clicked into it: Enter bids now.
function touchBid() { bidFresh = bidFocusDue = false; }

// Bid box: one more / one less (also the − and + buttons), within 0..max.
function stepBid(delta: number) {
  const bid = document.getElementById('bid');
  if (!(bid instanceof HTMLInputElement)) return;
  touchBid();
  const v = (parseInt(bid.value || '0', 10) || 0) + delta;
  bid.value = bidDraft = String(Math.max(0, Math.min(Number(bid.max), v)));
}

const isField = (a: Element) => (a instanceof HTMLElement && a.isContentEditable) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName);
function keyContext(): KeyContext {
  const a = document.activeElement;
  const focus = !a || a === document.body ? null : a.id === 'bid' ? 'bid' : isField(a) ? 'field' : 'button';
  const top = all('.modal', HTMLElement, $app).pop(); // same z-index: the last one is on top
  // your controls are greyed out (and ignored) once a move is sent
  const prompt = $app.querySelector('.dock > [data-k="prompt"]');
  const cards = $app.querySelectorAll('.fan.pick [data-reveal]').length;
  const curtain = document.querySelector('.curtain');
  return {
    table: !!$app.querySelector('.table'),
    focus,
    bidFresh,
    curtain: curtain ? { ready: performance.now() - curtainAt >= CURTAIN_GUARD, peek: !!document.getElementById('curtainCancel') } : null,
    modal: top ? MODALS[top.id] || (top.dataset.k === 'results' ? 'results' : 'other') : null,
    replay: !!replay && !!$app.querySelector('.replay'),
    drawer: !!$app.querySelector('.drawer.open'),
    explainer: !!$app.querySelector('#lotExplain:not(.hidden)'),
    catchup: !!document.getElementById('skipCatchUp'),
    watching: !!document.getElementById('watchPause'),
    move: !prompt || prompt.classList.contains('sent') ? null
      : document.getElementById('bidBtn') ? { kind: 'bid' }
        : prompt.querySelector('[data-rps]') ? { kind: 'rps' }
          : cards ? { kind: 'reveal', cards } : null,
  };
}

const LAYER_BUTTONS: Partial<Record<string, string>> = { results: 'hideResults', drawer: 'closeDrawer', explainer: 'lotExplainClose', catchup: 'skipCatchUp' };
function closeLayer(what: Extract<Command, { cmd: 'close' }>['arg']) {
  if (what === 'keys') return setKeys(false);
  if (what === 'rules') return closeRules();
  if (what === 'replay') return closeReplay();
  const btn = document.getElementById(String(LAYER_BUTTONS[what]));
  if (btn) btn.click();
}

function runKey(c: Command) {
  const click = (el: Element | null | undefined) => { if (el instanceof HTMLElement && !('disabled' in el && el.disabled)) el.click(); };
  const box = document.getElementById('bid');
  const bid = box instanceof HTMLInputElement ? box : null;
  switch (c.cmd) {
    case 'curtain-go': return click(document.getElementById('curtainGo'));
    case 'curtain-cancel': return click(document.getElementById('curtainCancel'));
    case 'rps': return click($app.querySelector(`.dock [data-rps="${c.arg}"]`));
    case 'reveal': return click($app.querySelectorAll('.fan.pick [data-reveal]')[c.arg]);
    case 'bid-submit': return click(document.getElementById('bidBtn'));
    // focus first: setting the value afterwards leaves the caret at its end
    case 'bid-type': if (bid) { bid.focus(); bid.value = bidDraft = c.arg; touchBid(); } return;
    case 'bid-step': if (bid) { bid.focus(); stepBid(c.arg); } return;
    case 'bid-focus': if (bid) { bid.focus(); bid.select(); touchBid(); } return;
    case 'blur': { const a = document.activeElement; if (a instanceof HTMLElement || a instanceof SVGElement) a.blur(); return; }
    case 'close': return closeLayer(c.arg);
    case 'watch-pause': return click(document.getElementById('watchPause'));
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
  if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable]')) return;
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
const fx = createAnim({ esc, lotCard });
const SPEEDS = { normal: 1, slow: 1.6, fast: 0.5, off: 0 };
type Speed = keyof typeof SPEEDS;
const isSpeed = (s: unknown): s is Speed => typeof s === 'string' && Object.hasOwn(SPEEDS, s);
const savedSpeed = store.getItem('gemauction.speed')
  || (typeof window.matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'normal');
let speedName: Speed = isSpeed(savedSpeed) ? savedSpeed : 'normal';
fx.setSpeed(SPEEDS[speedName]);
const speedLabel = () => cap(speedName);
function cycleSpeed(btn: HTMLElement | null) {
  const names = Object.keys(SPEEDS).filter(isSpeed);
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

let shown: (AnyView & { game: View }) | null = null; // the view on screen (a snapshot)
const queue: AnyView[] = [];
let busyUntil = 0;
let pumpTimer: number | undefined;
const snap = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// How long until the table catches up with the latest update.
const lag = () => Math.max(0, busyUntil - performance.now()) + queue.length * 800;

// Draws a game view; with `animate`, replays what changed since the last one.
function draw(v: AnyView & { game: View }, animate: boolean) {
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
let spotTimer: number | undefined;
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
function enqueue(v: AnyView) { queue.push(snap(v)); pump(); }
function pump() {
  clearTimeout(pumpTimer);
  pumpTimer = undefined;
  if (!queue.length) return;
  const wait = busyUntil - performance.now();
  if (wait > 0 && !document.hidden) { pumpTimer = setTimeout(pump, wait); return; }
  // far behind, or the tab is hidden: skip to the latest
  const v = document.hidden || queue.length > 8 ? queue.splice(0).pop() : queue.shift();
  if (!v) return;
  if (hasGame(v)) {
    if (draw(v, true)) busyUntil += 250;
  } else {
    fx.finish();
    shown = null;
    busyUntil = 0;
    replay = null;
    if (view && !view.local && !view.game) { $roomInfo.innerHTML = lobbyInfo(view.code); renderLobby(); }
  }
  if (queue.length) pump();
}
function resetPacing() {
  replay = null;
  queue.length = 0;
  clearTimeout(pumpTimer);
  clearTimeout(curtainTimer);
  pumpTimer = undefined;
  fx.finish();
  shown = null;
  busyUntil = 0;
}
document.addEventListener('visibilitychange', () => pump());

function render() {
  if (local) return renderLocal();
  if (!session) { resetPacing(); return renderHome(); }
  if (hostWait && hostWait.code === session.code) return renderHostedElsewhere(hostWait.code, hostWait.asked);
  if (!view) {
    resetPacing();
    document.title = `Room ${session.code} · Gem Auction`;
    $roomInfo.innerHTML = '';
    // Cancel: back home; a seat this browser holds stays in Your games
    $app.innerHTML = `<div class="connecting"><span class="token wait"><i></i><i></i><i></i></span><span>Connecting to room ${esc(session.code)}…</span><button class="small ghost" id="cancelConn">Cancel</button></div>`;
    $('cancelConn').onclick = () => go(null);
    return;
  }
  const me = view.me;
  if (!view.seats.some((s) => s.id === me)) return dropRoom(session.code, 'You were removed from the room.');
  enqueue(view);
}

// A room this browser hosts, open in another tab that runs it (see "one tab runs a hosted room").
function renderHostedElsewhere(code: string, asked: boolean) {
  resetPacing();
  document.title = `Room ${code} · Gem Auction`;
  $roomInfo.innerHTML = rulesTool();
  $app.innerHTML = `
    <div class="invite-page">
      <section class="card invite-card">
        <h1>Room <span class="code-inline">${esc(code)}</span> is open in another tab</h1>
        <p class="muted">You host this room, and only one tab can run it. Play in that tab, or move the room here: the other tab will stop.</p>
        <button class="primary wide" id="takeOver" ${asked ? 'disabled' : ''}>${asked ? 'Moving the room here…' : 'Host it here instead'}</button>
      </section>
      <button class="link muted" id="homeLink">Back to your games</button>
    </div>
    ${rulesOpen ? rulesModal() : ''}`;
  wireRules();
  $('takeOver').onclick = takeOverHosting;
  $('homeLink').onclick = () => go(null);
}

// Start: older pages' single seat joins the map, then the address decides
// what to show (the bare address is the home page, never a game).
Seats.migrate(store, Date.now());
// The address in its own form (an older ?room= link becomes /ABCD on the server).
setPlace(startPlace, 'replace', history.state);
// The logo goes home, keeping the game; with a modifier key it opens home in a new tab.
const $brand = document.querySelector('.topbar .brand');
if ($brand instanceof HTMLAnchorElement) {
  $brand.href = addressFor(null);
  $brand.onclick = sameTabClick(toHome);
}
route();
