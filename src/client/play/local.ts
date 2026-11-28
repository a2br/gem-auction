// A game on this device: pass and play, and watching bots.
//
// The rules engine runs in the browser. Secret moves (bids, hand reveals,
// rock-paper-scissors) happen behind a "pass the device to …" screen; while
// only bots are thinking the table is shown with every hand hidden.

import * as Bots from '../../game/bots/index.ts';
import * as Config from '../../game/config.ts';
import * as Engine from '../../game/engine.ts';
import * as Places from '../places.ts';
import { errorMessage, isRecord } from '../../game/util.ts';
import { goHome, setPlace } from '../nav.ts';
import { draw, lag, resetPacing, snap, speedFactor } from '../pacing.ts';
import { state, store } from '../state.ts';
import { $app } from '../ui/dom.ts';
import { whoPlays } from '../ui/html.ts';
import { toast } from '../ui/toast.ts';
import { curtainHtml } from './curtain.ts';
import type { Action, GameState } from '../../game/types.ts';
import type { LocalView } from '../state.ts';
import type { Curtain } from './curtain.ts';

export const LOCAL_KEY = 'gemauction.localgame';
/**
 * Who plays a game on this device. watch: bots only, watched with every hand
 * face up; `levels` then gives each bot its own level (bot i plays seat 'b'+i).
 */
export interface LocalSetup { names: string[]; bots: number; botLevel?: string; chart: string; watch?: boolean; levels?: string[] }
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
/** The game on this device, if one is on. */
export const localGame = () => local;

// ---------- watching bots ----------
// A game of bots only, run like a game on this device with nobody at it: no
// curtain, nothing secret, so every hand is face up. The table is drawn from
// the seat of the bot being followed (click another seat to follow it). It
// is saved apart from a pass-and-play game, so watching never replaces one.
// Each bot is named after its level ("Expert", "Hard 2"), so the history, the
// results and the replay all say which level did what.
export const WATCH_KEY = 'gemauction.watchgame';
const WATCH_SETUP_KEY = 'gemauction.watchsetup';
const saveKey = (setup: LocalSetup) => (setup.watch ? WATCH_KEY : LOCAL_KEY);
export const watching = () => !!local && !!local.setup.watch;
/** The screen a game on this device is shown on. */
export const gameScreen = (setup: LocalSetup): Places.Screen => (setup.watch ? 'watching' : 'local');
export const isGameScreen = (s: Places.Screen) => s === 'local' || s === 'watching';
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
const watchPace = () => speedFactor() || 0.1;

// Only called while a game on this device is on.
export const playing = () => { if (!local) throw new Error('No game on this device'); return local; };
const isHuman = (id: string) => playing().humans.includes(id);
export const pname = (id: string) => {
  const p = playing().state.players.find((x) => x.id === id);
  if (!p) throw new Error(`No player ${id} in this game`);
  return p.name;
};

export function startLocal(setup: LocalSetup) {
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
export function resumeLocal(key = LOCAL_KEY) {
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
export function quitLocal(screen: 'main' | 'device' | 'watch' = 'main') {
  if (local) { clearTimeout(local.timer); stopCatchUp(); store.removeItem(saveKey(local.setup)); }
  local = null; state.view = null;
  resetPacing();
  goHome(screen);
}

// Leaves the game on this device for now (the logo, or the address changing
// to a room). It is saved as it goes: Continue on the home page picks it up.
export function suspendLocal() {
  if (local) { clearTimeout(local.timer); stopCatchUp(); }
  local = null; state.view = null;
  resetPacing();
}

export function localAct(action: Action) {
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
  if (!speedFactor() || document.hidden || nextFrame(i) < 0) return renderLocal(false);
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
export function endCatchUp(skip?: boolean) {
  if (!local || !local.catchup) return;
  stopCatchUp();
  renderLocal(!skip);
}

// animate: show the change with the table's animations (not after Skip to end).
export function localStep(animate = true) {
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
export function setPaused(paused: boolean) {
  const L = playing();
  if (L.state.phase === 'over' || L.paused === paused) return;
  L.paused = paused;
  if (paused) { clearTimeout(L.timer); L.timer = undefined; renderLocal(false); } else localStep(false);
}
// Watching: play the rest of the game at once, to its results.
export function skipToEnd() {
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
let curtainAt = 0; // when the pass-the-device screen last appeared (see keyboard.ts)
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

export function renderLocal(animate = true) {
  const L = playing();
  if (L.catchup) return; // a catch-up is playing; it ends on the live table
  const v = localView(L.state, L.viewer, L.anchor);
  state.view = v;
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
    $app.insertAdjacentHTML('beforeend', curtainHtml(g, c, pname));
    curtainAt = performance.now();
    const go = document.getElementById('curtainGo');
    // focus on its button, so a screen reader reads who takes the device (keys.ts guards it)
    if (go) go.focus({ preventScroll: true });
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

// Watching bots: how many, each one's level, the chart. The last setup is kept.
// The first time, one bot of each level.
export function watchSetup(): { levels: string[]; chart: string } {
  let saved: unknown = null;
  try { saved = JSON.parse(store.getItem(WATCH_SETUP_KEY) || 'null'); } catch {}
  const levels = isRecord(saved) && Array.isArray(saved.levels) ? saved.levels.map(Bots.known).slice(0, 5) : Bots.names.slice(0, 5);
  while (levels.length < 3) levels.push(Bots.DEFAULT);
  const chart = isRecord(saved) && Config.isChartId(saved.chart) ? saved.chart : 'A';
  return { levels, chart };
}

// The unfinished pass-and-play game saved on this device (or the bots being
// watched: WATCH_KEY), in a few words.
export function savedLocalGame(key = LOCAL_KEY) {
  let saved: SavedLocalGame | null = null;
  try { saved = JSON.parse(store.getItem(key) || 'null'); } catch {}
  const ps = saved && saved.state && saved.state.players;
  if (!saved || !Array.isArray(ps) || saved.state.phase === 'over') return null;
  return { who: whoPlays(ps), players: ps, round: saved.state.round || 0 };
}

// Watching bots: draw the table from another bot's seat.
export function follow(id: string | undefined) {
  const L = playing();
  if (!id || !L.state.players.some((p) => p.id === id)) return;
  L.anchor = id;
  renderLocal(false);
}

/** When the pass-the-device screen last appeared (the keyboard ignores Enter on it for a moment). */
export const curtainShownAt = () => curtainAt;
/** Stops a pass-the-device screen from going up (the screen is being reset). */
export const cancelCurtain = () => clearTimeout(curtainTimer);
/** Redraws the game on this device, if one is on (false if not), keeping a catch-up going. */
export function redrawLocal() {
  if (local && local.catchup) { // keep catching up after the redraw
    clearTimeout(local.catchup.timer);
    drawCatchUp(false);
    local.catchup.timer = setTimeout(catchUpNext, 600);
    return true;
  }
  if (local) { renderLocal(); return true; }
  return false;
}
