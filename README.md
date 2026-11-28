# Gem Auction (online)

Online multiplayer version of a 3–5 player sealed-bid gem auction game. The full rules are in [RULES.md](RULES.md).
Written in TypeScript, with no runtime dependencies: Node ≥ 24.2 runs the sources as they are (it strips the types). `npm ci` is only needed for the tests' dev tools and `npm run typecheck`.

## Playing

The home page has one main path: your name, then **New game**, which opens a room where you invite friends or add bots. Joining with a code sits under it, and **Play on this device** opens its own setup screen (`#device`). Above them, **Your games** lists every game you can go back to: the unfinished game on this device (Continue, Discard), then each online room you have a seat in, with its code, players, how far it is (lobby, round N, finished) and whether it waits for your move, and **Resume**. A finished game can be forgotten there; rooms the server says are gone (ended, expired, or you were removed) drop off by themselves.

You can be in several games at once, one per tab if you like: every view has its own address (`/` home, `/CODE` a room, which is also the invite link, `/device` and `/local` for a game on one device, `/watch` and `/watching` for bots watched; `src/client/places.ts`), and a reload keeps a tab where it is. The single-file build says the same after its own path (`?room=CODE`, `#device`, `#local`, `#watch`, `#watching`), and older `?room=` links still work. The logo goes home without leaving the game, and the browser's Back button returns from a game to the home page. Opening an invite link keeps your other games (or resumes your seat if you already have one in that room). Two tabs on the same seat both work. Seats are kept in localStorage (`src/client/seats.ts`); their tokens never go in the page's address.

**Hosted version (`docs/index.html`, no server):** open the page on each device.
- *Online* (**New game**): one person creates a room and shares the 4-letter code or link; the others join. The creator's browser hosts the game (keep that tab open); data goes directly between browsers (WebRTC). The free public PeerJS broker is only used so the browsers can find each other.
- *Play on this device*: pass-and-play on one screen, with a "pass the device to …" screen before every secret move. When you take the device, the table turns to your seat as you left it and replays, animated, everything that happened since (Skip jumps to now).
- Bots can fill empty seats in both modes, at four levels: Easy, Medium (the default), Hard and Expert. In a room the host picks the level next to **Add a bot**; on one device one level applies to all bots.
- *Watch bots play* (`/watch`): 3 to 5 bots, each at the level you pick, play a game on their own while you watch with every hand face up. Each bot is named after its level ("Expert", or "Hard 1" and "Hard 2"), so the history, the results and the replay say which level did what. The table is drawn from one bot's seat: the eye beside another seat follows that one instead. **Pause** (Space) stops the bots, **Skip to end** plays the rest at once and opens the results and the replay, and the speed button sets how fast the bots move as well as the animations (Off plays a game in a few seconds). The game is saved apart from a pass-and-play game, so a reload or the Back button comes back to it; the setup offers it again if you left. For numbers rather than impressions, `training/eval/arena.ts` plays hundreds of seeded games.
- Seats go clockwise: that order breaks ties and sets who you see on your left and right. When an online room's players sit around one real table, the host drags them in the lobby (or uses the arrow keys on a row's grip) into the order they sit in, and each player sees who should be on their left and right to check it. The list always starts with the host: only the circle matters, as the game has no first player. **Shuffle seats** deals a random order instead.
- In an online game, **Leave** (click twice) hands your seat to a bot so the others can finish. Invite links open a short join screen.
- Peer-to-peer rooms you host are kept in this browser, one per room code, and run while one of your tabs has them open (going home pauses the room for the others until you open it again). Only one tab runs a room at a time: another tab that opens it says so and offers **Host it here instead** (and takes over by itself when the first tab closes or leaves the room). A guest's seat has its own id and a secret token, so nobody else can take it. The single-file version has no server, so its Your games list holds only peer-to-peer rooms.

**Node server version:** `npm start` (http://localhost:3000) runs server-hosted rooms instead.

```bash
npm test           # rules engine, bot, replay, keyboard, seat storage and server tests, incl. 380 simulated bot games
npm run typecheck  # tsc in strict mode: the Node code, the browser code (DOM, no Node types), the training
npm run build      # rebuild docs/index.html (single self-contained file)
node training/eval/exploiters.ts expert   # how often simple strategies beat bots of a level
node training/eval/arena.ts expert,medium,easy   # seeded games between any mix of levels
node training/train.ts --seed 1   # evolve bots by self-play (see training/README.md)
```

Create a room, share the link or 4-letter code, add bots to fill seats, pick a value chart, start.
Bids are sealed and revealed together.

The game screen is a table seen from your seat: opponents along the top (clockwise from your left, left to right), the auction in the middle (auction deck, the card on auction, the gems it wins, the gem deck), missions on its left and the value board on its right (one track per colour; the number under the last revealed gem is that colour's current value; underneath, a small chart of coins per gem for 0 to 5 revealed, with each colour's gem on the column it is at now), and your dock along the bottom: what to do now, coins, secret hand and collection. Whenever the game waits for you (bid, rock-paper-scissors, reveal) the dock turns gold, the tab title says "Your move", and for reveals the rest of the table dims while your hand and the value board light up. Gems differ by shape as well as colour (blue round, green square, pink heart, purple triangle, yellow diamond). On phones the dock sticks to the bottom of the screen. The bar above the table is made of table pieces rather than a site header: the logo gem (home, the game keeps going), the room's code on a ticket (a click copies the invite link), and in the middle the game's clock: a dial ringed by one segment per gem in the game, which won gems fill clockwise in their colours (the gems up for auction now glow next), with the gems left in its middle and the round beside it. At its right a tray holds History, Rules, the animation speed (chevrons: as many lit as the animations are quick, struck through when off) and Leave, which spells itself out when it asks for the second click. **History** is a ledger of the auctions, newest first, two lines a round: the card, who won what and for how much, with chips for the gem revealed (and what its colour is worth after it) and any mission taken; then the other bids, highest first, with how a tie was broken and each rock-paper-scissors throw; the round being played heads it, and at the end the scores and the hands turned over. Once the game is over a round's number opens it in the replay. With a keyboard you can play without the mouse: type a number and Enter to bid (↑/↓ to adjust), R/P/S on a tie, 1–5 to reveal a gem from your hand, H for history, Enter on the pass-the-device screen (Esc skips the catch-up that follows), Esc to close things, including the replay; **?** lists them all (`src/client/keys.ts`). Refreshing the page or reconnecting keeps your seat (stored in localStorage), and the tab title names the room, so tabs on different games can be told apart.

When a game ends, the results show everyone's starting hands (which decided the final values), the best and worst buys in hindsight, and where each player's points came from. **Replay** steps through the game round by round with every card face up: the table as it was when each lot came up, everyone's sealed bid, tie-breaks, and what each lot was worth by the end. The game keeps its seed and every move, and only sends them out once the game is over; the replay re-runs the rules engine on them, so it always matches what happened.

## Layout
Everything is strict TypeScript that Node runs by stripping the types, so only erasable syntax is used (no enums, namespaces or parameter properties), modules are ES modules, and imports name the `.ts` file. There is no build step except for the single-file version.

The code is in three parts that share one core, and `test/architecture.test.ts` keeps them apart by checking every import:

```
src/game/     the game itself, with no platform: runs in Node, in the browser and in training
src/server/   Node: the HTTP server (imports src/game)
src/client/   the browser page (imports src/game)
training/     the bots' self-play training (imports src/game; nothing imports it)
```

**`src/game/`**
- `types.ts`: the shared types: the game state, what a player sees of it (`View`), moves, game records and reviews, rooms, bots. The state keeps every finished round (`pastRounds`: the auction and the missions taken after it), which the history draws; games saved before it have only the text log, which their history shows instead. States are saved as JSON (`rooms.json`, localStorage), so old saves must keep loading.
- `engine.ts`: pure rules engine; comments cite the rule IDs (AUC-2a, BID-5, …). The server never trusts the client: every move is checked here.
- `config.ts`: the card data, as on the printed copy: value charts, auction deck, missions (the five with ? slots take any colours, `groups` in `types.ts`). It also keeps the cards this version dealt before (edition 1): a game keeps the edition it was dealt (`GameState.edition`, and its record's), so a saved game finishes, and replays, with the cards it started with. To change the cards, add an edition rather than editing one that games were dealt.
- `room.ts`: rooms around a game (seats, lobby, each player's view, bots' turns), run by the hosting browser in peer-to-peer games; the server uses parts of it.
- `util.ts`: reading data from outside (requests, other browsers' messages, saved JSON) without trusting its shape.
- `bots/`: the computer players. A bot only gets `viewFor()` of its seat, so it sees what that seat could see; room seats name their bot (`bot: 'hard'`), and unknown names play Medium. Every bid is a weighted sum of a few features in coins (`policy.ts`: the exact expected worth of the gems, mission rewards, cash per gem left, the richest rival's coins), with 18 weights evolved by self-play. The four levels in `levels.ts` (written by `training/levels.ts`) are checkpoints of one training run: Expert is its best champion, the easier levels are its champions from earlier generations. `index.ts` is the registry.

**`src/server/`**: HTTP + Server-Sent Events. `main.ts` starts it; `server.ts` routes each request to a browser module, a file of `public/` or the API.
- `api.ts`: the JSON API. `POST /api/seats` answers the home page's Your games list in one request: for each `{ code, token }`, that room summed up from the player's own view (`room.ts` `summary`: nothing their view hides) or why the seat is gone; asking does not keep a room from expiring.
- `rooms.ts`: rooms are held in memory and saved to `DATA_DIR`, so restarts and deploys don't end games; each connected player gets the room as they see it, and bots move on timers.
- `assets.ts` and `bundle.ts`: the page's files, and the browser code. `bundle.ts` follows the imports of `src/client/main.ts` and strips their types with Node's own stripper; the server serves each module at its path (`/src/client/main.ts`, `/src/game/engine.ts`, …) as a native ES module, and `npm run build` packs the same modules into one classic script. Server-only files are never served.

**`src/client/`**: the page, in layers whose imports only point down (`state.ts` explains them; the architecture test checks them):
- `ui/`: building blocks with no state of the page: HTML for gems, cards, the value board and the pickers (`cards.ts`, `board.ts`, `pickers.ts`), icons, escaping, toasts, the status bar, finding elements, and the table animations (`anim.ts`).
- `state.ts`: what the tab plays and shows, the browser storage it keeps, and `page`, the few calls the lower layers make up to `main.ts` (render, redraw, route, close the game).
- `nav.ts` (the tab's address and the seat it plays, with `places.ts` and `seats.ts`, which have no DOM and are tested on their own) and `pacing.ts` (updates shown one at a time, each after the table finishes animating the one before).
- `play/`: the ways to play. `local.ts` (a game on this device: pass and play with its catch-up, and watching bots) with `curtain.ts` (the pass-the-device screen); `server.ts` (a room on the server); `p2p/` (rooms between browsers: `net.ts`, the host's and guests' sides, over `peerjs.ts` (WebRTC) or `artifact.ts` (a Claude artifact's relay), opened by `rooms.ts`, which also keeps a hosted room to one tab); `actions.ts` (the page's requests, routed to wherever the game runs, and leaving).
- `views/`: the screens: `home.ts` (with Your games), `invite.ts`, `device-setup.ts`, `watch-setup.ts`, `waiting.ts`, `lobby.ts`, `rules.ts` (how to play and the rules sheet), `shortcuts.ts` (the keyboard sheet), and `table/`: `table.ts`, `rail.ts` (the top bar in a game), `dock.ts` (your area), `seat.ts`, `history.ts` (the history drawer), `tips.ts`, `results.ts` (with the insights), `replay.ts`, `review.ts` (a finished game re-run for both).
- `keyboard.ts`: keys, through `keys.ts` (no DOM, tested on its own). `main.ts`: routing, rendering what the state says, and startup.
- `env.d.ts`: what the page gets from outside its modules (PeerJS, the artifact API).

**`training/`**: the genetic algorithm (`train.ts`) and the level picker (`levels.ts`) that produced the bots' levels, the earlier bots kept as benchmarks (`benchmarks/`), and evaluation scripts (`eval/`). It has its own type-check config; method, folder and results in [training/README.md](training/README.md).

**Elsewhere**
- `test/`: `game/`, `server/` and `client/` follow `src/`; `architecture.test.ts` checks the rules above.
- `public/`: the page (`index.html` loads `src/client/main.ts` as a module) and its styles; `public/vendor/peerjs.min.js` is PeerJS 1.5.5 (MIT).
- `scripts/build-static.ts`: builds `docs/`, the single-file version for GitHub Pages and the Claude artifact (`npm run build`).
- `tsconfig.json` checks the Node code (server, game code, build script, tests); `src/client/tsconfig.json` the browser code and the game code it imports, with the DOM and without Node's types; `training/tsconfig.json` the training.
- `Dockerfile`, `fly.toml`: the hosted server on fly.io: one machine with a volume. The image is Node 24 with `src/` and `public/` as they are.
- `.github/workflows/deploy.yml`: every push and pull request runs `npm run typecheck` and `npm test`; a push to `main` that passes deploys to fly.io (the `FLY_API_TOKEN` repo secret is a deploy token for the app). To redeploy without a commit, use **Run workflow** on the Actions tab. A manual `flyctl deploy --ha=false` still works, but the next push to `main` replaces it.

## Rules
See [RULES.md](RULES.md), including the choices this version makes where the source rules are silent.
