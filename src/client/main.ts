// The page: routing (what the tab's address names), rendering what the state
// says, closing games, and startup. This is the one module that knows all the
// others; the lower layers reach its functions through `page` (state.ts),
// filled in below.

import * as Places from './places.ts';
import * as Seats from './seats.ts';
import { listenToKeys } from './keyboard.ts';
import { addressFor, dropRoom, go, goHome, here, PATHS, placeInAddress, seatFor, setPlace, startPlace, tab } from './nav.ts';
import { enqueue, onReset, pump, redrawShown, resetPacing } from './pacing.ts';
import { disarmLeave } from './play/actions.ts';
import { cancelCurtain, gameScreen, isGameScreen, LOCAL_KEY, localGame, redrawLocal, renderLocal, resumeLocal, suspendLocal, WATCH_KEY } from './play/local.ts';
import { openGuestRoom } from './play/p2p/artifact.ts';
import { closeNet } from './play/p2p/net.ts';
import { openGuest } from './play/p2p/peerjs.ts';
import { cancelHostWait, hostWaiting, openHosted } from './play/p2p/rooms.ts';
import { closeStream, connect } from './play/server.ts';
import { IN_ARTIFACT, page, state, store } from './state.ts';
import { gemSymbols } from './ui/cards.ts';
import { $app, $roomInfo, sameTabClick } from './ui/dom.ts';
import { keepFocusInDialogs } from './ui/focus.ts';
import { followChartPick } from './ui/pickers.ts';
import { setStatus } from './ui/status.ts';
import { retilt, listenToTilt } from './ui/tilt.ts';
import { toast, whenToastError } from './ui/toast.ts';
import { refreshGames, renderGames, renderHome } from './views/home.ts';
import { lobbyInfo, renderLobby, resetLobby } from './views/lobby.ts';
import { keysShown, setKeys } from './views/shortcuts.ts';
import { forgetReplay, repinReplaySoon } from './views/table/replay.ts';
import { fitSeats } from './views/table/seat.ts';
import { forgetPendingMove, renderGame, resetTable } from './views/table/table.ts';
import { renderConnecting, renderHostedElsewhere } from './views/waiting.ts';

// Shows what the state says: a game on this device, the home page (and its
// screens) when this tab plays no room, or the room's view, in turn (pacing.ts).
function render() {
  if (localGame()) return renderLocal();
  const session = state.session;
  if (!session) { resetPacing(); return renderHome(); }
  const wait = hostWaiting();
  if (wait && wait.code === session.code) return renderHostedElsewhere(wait.code, wait.asked);
  const view = state.view;
  if (!view) return renderConnecting(session.code);
  const me = view.me;
  if (!view.seats.some((s) => s.id === me)) return dropRoom(session.code, 'You were removed from the room.');
  enqueue(view);
}

// Redraws what is on screen (after a UI toggle), cutting any animation short.
function redraw() {
  if (!redrawLocal()) redrawShown();
}

// A room with no game, on screen: its lobby (a replay of the game before is closed).
function drawRoom() {
  forgetReplay();
  const view = state.view;
  if (view && !view.local && !view.game) { $roomInfo.innerHTML = lobbyInfo(view.code); renderLobby(); }
}

// Shows what the tab's address names.
function route() {
  const code = tab.room;
  const seat = code ? seatFor(code) : null;
  const s = state.session;
  if (s && code === s.code && !s.joining && seat && seat.playerId === s.playerId) return render();
  const L = localGame();
  if (!code && L && tab.screen === gameScreen(L.setup)) return render();
  closeGame();
  if (!code && isGameScreen(tab.screen)) {
    const watch = tab.screen === 'watching';
    if (resumeLocal(watch ? WATCH_KEY : LOCAL_KEY)) return;
    // nothing to continue: the home page, or the setup for bots to watch
    setPlace({ room: null, screen: watch ? 'watch' : 'main' }, 'replace');
  }
  if (code && seat) {
    state.session = { ...seat, code };
    Seats.update(store, code, { lastSeen: Date.now() });
    if (seat.mode === 'host') openHosted(code);
    else if (seat.mode === 'guest') { if (IN_ARTIFACT) openGuestRoom(); else openGuest(); }
    else connect();
  }
  render();
}

// Stops showing the current game (its seat stays). linger: see closeNet.
function closeGame(linger = 0) {
  if (localGame()) suspendLocal();
  closeStream();
  cancelHostWait();
  closeNet(linger);
  state.session = null;
  state.view = null;
  setStatus('');
  resetPacing();
  // what was open on that game's table
  resetTable();
  disarmLeave();
  resetLobby();
  if (keysShown()) setKeys(false);
}

// Home, keeping the game (the logo in the top bar). A game on this device is
// saved as it goes, so it can be continued from there too.
function toHome() {
  if (tab.room || state.session) return go(null);
  if (localGame() || isGameScreen(tab.screen)) {
    if (localGame()) suspendLocal();
    setPlace({ room: null, screen: 'main' }, 'push');
    return render();
  }
  if (tab.screen !== 'main') return goHome('main');
  render();
}

page.render = render;
page.redraw = redraw;
page.route = route;
page.closeGame = closeGame;
page.drawGame = renderGame;
page.drawRoom = drawRoom;
// A reset of the screen also closes the replay, and a pass-the-device screen
// waiting for the table to finish moving does not go up.
onReset(forgetReplay);
onReset(cancelCurtain);
whenToastError(forgetPendingMove);

document.addEventListener('change', followChartPick);

// Back and Forward: between the home page, its setup screen and games.
window.addEventListener('popstate', () => {
  const p = placeInAddress();
  // an older address reached without a reload (a link to #device): in its own form
  const url = Places.format(p, here(), PATHS);
  if (url !== location.pathname + location.search + location.hash) try { history.replaceState(history.state, '', url); } catch {}
  const was = { room: tab.room, screen: tab.screen };
  tab.room = p.room;
  tab.screen = p.room ? 'main' : p.screen;
  if (p.room !== was.room || isGameScreen(tab.screen) || isGameScreen(was.screen)) return route();
  if (tab.screen === was.screen) return;
  if (!state.session && !localGame()) render();
});

document.addEventListener('visibilitychange', () => { if (!document.hidden && document.getElementById('yourGames')) refreshGames(); });

// Other tabs: a seat given up there leaves this tab's game too; the home
// page's list follows every change.
window.addEventListener('storage', (e) => {
  if (e.key !== null && !e.key.startsWith('gemauction.')) return;
  const seatsChanged = e.key === Seats.KEY || e.key === null;
  const s = state.session;
  if (seatsChanged && s && !s.joining) {
    const seat = seatFor(s.code);
    if (!seat) { closeGame(); go(null, 'replace'); toast(`You are no longer in room ${s.code}.`, 'ok'); return; }
    if (seat.playerId !== s.playerId) return route(); // seated there again, in another tab
  }
  if (seatsChanged || e.key === LOCAL_KEY || Seats.codeOfHostKey(e.key)) renderGames();
});

listenToKeys();
keepFocusInDialogs();
window.addEventListener('resize', repinReplaySoon);
// opponents' collections fit their seats again (seat.ts), also once the fonts are in
window.addEventListener('resize', () => fitSeats());
document.fonts.ready.then(() => fitSeats()).catch(() => {});

document.addEventListener('visibilitychange', () => pump());

// Every update draws the screen anew, so the card under the pointer is a new
// element: it leans at once (tilt.ts), and just after a redraw its lean and
// lift take effect without easing, rather than rise again on every move.
listenToTilt();
let settled: number | undefined;
new MutationObserver(() => {
  document.documentElement.classList.add('redrawn');
  retilt();
  clearTimeout(settled);
  settled = setTimeout(() => document.documentElement.classList.remove('redrawn'), 200);
}).observe($app, { childList: true });

// Start: the gem shapes go in the page, older pages' single seat joins the
// map, then the address decides what to show (the bare address is the home
// page, never a game).
document.body.insertAdjacentHTML('afterbegin', gemSymbols());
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
