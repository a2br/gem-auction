# Gem Auction (online)

Online sealed-bid gem auction for 3–5 players. Rules: [RULES.md](RULES.md).

TypeScript, no runtime dependencies. Node ≥ 24.2 runs the sources directly (type stripping); `npm ci` only installs dev tools for tests and typecheck.

```bash
npm start          # server-hosted rooms on http://localhost:3000
npm test           # engine, bots, replay, keyboard, seat storage, server; incl. 380 simulated bot games
npm run typecheck  # strict tsc: Node code, browser code (DOM, no Node types), training
npm run build      # rebuild docs/index.html (single-file, serverless version)
node training/eval/arena.ts expert,medium,easy   # seeded games between any mix of levels
node training/eval/exploiters.ts expert          # how often simple strategies beat a level
node training/train.ts --seed 1                  # evolve bots by self-play (training/README.md)
```

## Versions

- **Node server** (`npm start`): rooms live on the server.
- **Single file** (`docs/index.html`, no server): rooms are peer-to-peer (WebRTC). The creator's browser hosts the game and must stay open; the public PeerJS broker is used only for discovery. Hosted rooms are stored in that browser, one per code, and run only while one of its tabs has them open (going home pauses the room). One tab runs a room at a time; another tab offers **Host it here instead** and takes over when the first closes. Its **Your games** list holds only P2P rooms.

## Playing

- **Home**: name → **New game** (room with 4-letter code / invite link; add bots), join by code, or **Play on this device**. **Your games** lists the unfinished local game (Continue, Discard) and every online seat (code, players, progress, whether it's your move, **Resume**). Invite links open a short join screen. Finished games can be forgotten; rooms the server reports gone drop off.
- **Modes**
  - *Online*: **Leave** (double click) hands your seat to a bot.
  - *Play on this device*: pass-and-play. A curtain precedes each secret move; taking the device replays, animated, everything since your last turn (Skip / Esc).
  - *Watch bots play* (`/watch`): 3–5 bots, levels of your choice, all hands face up. Bots are named after their level ("Expert", "Hard 1"). The eye beside a seat switches viewpoint. **Pause** (Space), **Skip to end**, speed button (Off plays a game in seconds). Saved separately from pass-and-play.
- **Bots**: Easy, Medium (default), Hard, Expert. Online the host picks per bot; on one device one level applies to all.
- **Seats** go clockwise (breaks ties, sets left/right neighbours). The host drags lobby rows (or arrow keys on a row's grip) to match a real table; **Shuffle seats** randomises. The list always starts with the host; the game has no first player.
- **Table**: opponents along the top (clockwise from your left); auction in the middle (decks, lot, its gems); missions left; value board right (one track per colour with its current value, and the chart of coins per gem for 0–5 revealed); your dock at the bottom (prompt, coins, hand, collection; sticky on phones). A collection shows a chip per gem colour (×2 for two), one for all the loans (what they cost in all) and one for all the investments (bonuses and locked coins added up), each with its count, then the missions. On wide screens (above 1100px) each opponent takes one line (two when seats are narrow: five players, or four below ~1316px; also when a collection outgrows its line, which first drops the words on its loan and investment chips: then every seat takes two for the rest of the game, wrapping if need be, so nothing is cut off), the chart heads the value board with each number over its step, and the dock reads you (name, coins, bid) | collection | hand | what to do now; the bid button says the amount it bids. Narrower windows keep every card inside its panel: below ~1316px the missions and value columns narrow and the auction's cards follow the window's width, and below 1400px the dock gives your hand the room five cards need. Numbers that are interface (coins, bids, values, scores) are set in the sans; the cards' own numbers stay serif. Rock-paper-scissors throws pop up in a bubble at each bid token: above it, or below it where the top bar would cover it (a seat scrolled out of view gets its bubble at the edge of the screen, with the player's name); the zones' tip notes likewise open below their "?" when there is no room above. When it's your move the dock turns gold and the tab title says "Your move"; on reveals the rest of the table dims. Gems differ by shape: blue round, green marquise (pointed oval), pink pentagon, purple triangle (point down), yellow square. The cards are drawn after the printed ones: cut gems on night-blue cards, auction cards on parchment in a green frame, burgundy missions (pendant, crown, shield), parchment value charts. **Rules** opens an illustrated how-to.
- **Phones**: one column down to 280px wide, the dock sticky at the bottom. Held sideways (short and wide), the dock stands beside the table instead, so the auction and the value board stay in view while you bid or reveal; the replay likewise. Clear of the notch and home indicator, no double-tap zoom, and messages come in under the top bar rather than over the bid box.
- **Top bar** (in a game): logo gem (home; the game continues), room code ticket (click copies the invite link), game track across the middle (the round, a bar with one segment per gem, filled from the left in won gems' colours, gems on auction breathing grey next, then the gems left), and a tray: History, Rules, Sound (M), animation speed (lit chevrons = faster, struck through = off), Leave (spells itself out on the first click).
- **Tilt** (with a mouse): every card on the table and in the replay leans a few degrees toward the pointer, as if pressed where it points: only a lean, no lift or light, so nothing looks clickable (a deck and a gem chip lean as one; the gems you click to reveal and your face-down hand keep their own hover). The value charts on the setup screens lean further, with a glint of light. `ui/tilt.ts`: eased frame by frame, the `rotate` property (so it adds to a card's own transform), perspective on the parent while it leans; not with reduced motion. The screen is redrawn on every update; the card then under the pointer takes over the lean (`main.ts`, `retilt`).
- **Sound** (on by default; the tray's speaker or **M** turns it off, remembered per browser): made in the browser with the Web Audio API (`src/client/ui/sound.ts`, no audio files). Few and quiet, all soft notes from one pentatonic scale: each bid placed climbs one step (yours too, also when it ends the bidding), the winner's two notes carry the run on, a revealed gem rings its colour's note (higher with its count on the value board), a short run for a mission, a chord at game over (with a run up to it when you win). Cards moving, coins and the deal make no sound. Cued on the animation timeline, so it follows the speed setting and is silent when animations are off or the tab is hidden. Online, a chime when a reveal or a tie is yours, and for a bid only while the tab is hidden; once per move, in one tab. Silent until the page is first clicked or a key pressed (browsers require it).
- **History**: ledger of auctions, newest first, two lines per round: card, winner, price, chips for the gem revealed (with its colour's new value) and missions taken; then other bids highest first, tie-breaks and each RPS throw. The current round heads it; at game end, scores and revealed hands. After the game, a round number opens it in the replay.
- **Hide**: **Hide** over your hand (or F) hides everything only you can see, so you can show your screen around when everyone plays on their own device at one table: your hand turns face down, your bid (typed or placed) and your rock-paper-scissors pick show as ••, the missions drop how many of their gems you have, and the value board stops hinting at your hand's colours. What's face up for everyone (coins, collection) stays. It stays hidden, also into the next game, until you tap the cards (or press F); hidden while you must reveal, the cards ask to be turned up.
- **Keyboard** (`src/client/keys.ts`; **?** lists the keys that work where you are: on your table, watching bots, after the game, in the replay): number + Enter to bid (↑/↓ or +/− adjust), ←/↓/→ for rock/paper/scissors on ties (R/P/S too; only listed while a tie can still happen, in the first auction), 1–5 to reveal, F hides or shows your hand, H history, M sound, Enter or Space on the curtain, Esc closes things; ←/→ and Home/End in the replay (with H, M and ?; Esc closes the history, then goes back to the scores). Digits go by the key's place, so AZERTY's top row bids and reveals without Shift.
- **Screen readers**: the game is read out as it goes (each history line, then your move; refused moves interrupt). Focus goes to what you act on (bid box, gems to reveal, a dialog) and back when a dialog closes. Board, seats, missions and collections have spoken text.
- **End of game**: no dialog; the table keeps score. After every hand is revealed onto the value board, the auction becomes the scoreboard (winner, each player's total and its sources) and each seat shows its place and final score where its coins were. The dock says how you did and holds what's next (Play again / Back to lobby, Replay, leave). The scoreboard's **Breakdown** tab shows starting hands, best/worst buys in hindsight (each opens its round in the replay), and each player's point sources. **Replay**, the third tab (also the dock's Replay button), steps round by round on the same table, all cards face up, with sealed bids and tie-breaks: the top bar stays (its track at the round on show, the tray working: history, sound, speed), every player's seat along the top, and a dock along the bottom holding the rounds (Previous, a strip of every round, Next). It opens where it was left; Scores, Breakdown or Esc go back. Moves are view transitions (`views/table/morph.ts`, following the animation speed): opening or closing it, the table changes shape (seats, auction, missions, value board, dock glide to their places); a step glides each piece by its key, and to the next or previous round moves what that round moved: gems won fly from the offer into the winner's collection, a loan or investment card to it, the revealed gem from the hand to its step on the value board, a mission taken becomes its chip; the story slides along. Seed and moves are kept and sent out only after the game ends; the replay re-runs the engine on them.

### Addresses and seats

Each view has its own address, so several games can run in separate tabs and reloads stay put (`src/client/places.ts`):

| View | Server | Single file |
|---|---|---|
| Home | `/` | the page itself |
| Room / invite link | `/CODE` | `?room=CODE` |
| Game on this device | `/device`, `/local` | `#device`, `#local` |
| Watching bots | `/watch`, `/watching` | `#watch`, `#watching` |

Old `?room=` links still work. The logo goes home without leaving; Back returns from a game to home. Opening an invite keeps your other games, or resumes your seat in that room. Two tabs on one seat both work. Seats (id + secret token) are in localStorage (`src/client/seats.ts`); tokens never appear in URLs.

## Code

Strict TypeScript with erasable syntax only (no enums, namespaces, parameter properties), ES modules, imports name the `.ts` file. Only the single-file version has a build step.

```
src/game/     platform-free game: runs in Node, browser and training
src/server/   Node HTTP server (imports src/game)
src/client/   browser page (imports src/game)
training/     bot self-play training (imports src/game; nothing imports it)
```

`test/architecture.test.ts` enforces these boundaries and the client's layering by checking every import.

### `src/game/`
- `types.ts`: state, per-player `View`, moves, records, reviews, rooms, bots. `pastRounds` keeps each finished round (auction + missions taken) for History; older saves lack it and show their text log. States are saved as JSON (`rooms.json`, localStorage): **old saves must keep loading**.
- `engine.ts`: pure rules engine; comments cite rule IDs (AUC-2a, BID-5, …). Every move is validated here; the client is never trusted.
- `config.ts`: card data as printed (value charts, auction deck, missions; ?-slot missions use `groups` in `types.ts`), plus edition 1 (the cards dealt before). A game keeps its edition (`GameState.edition` and its record) so it finishes and replays unchanged. **To change cards, add an edition**; never edit one games were dealt.
- `room.ts`: seats, lobby, per-player views, bot turns. Run by the host browser in P2P games; partly used by the server.
- `util.ts`: shape-checking untrusted input (requests, peer messages, saved JSON).
- `bots/`: bots see only `viewFor()` of their seat. `policy.ts`: each bid is a weighted sum of features in coins (18 evolved weights). `levels.ts`: generated by `training/levels.ts`. `index.ts`: registry; seats name their bot (`bot: 'hard'`), unknown names play Medium.

### `src/server/` (HTTP + Server-Sent Events)
- `main.ts` starts; `server.ts` routes to a browser module, a `public/` file or the API.
- `api.ts`: JSON API. `POST /api/seats` takes `{ code, token }[]` and returns, per seat, the room summarised from that player's view (`room.ts` `summary`) or why the seat is gone. Does not keep rooms alive.
- `rooms.ts`: rooms in memory, persisted to `DATA_DIR` (survive restarts/deploys); pushes each player their view; bots move on timers.
- `assets.ts`: page files. `bundle.ts`: follows imports from `src/client/main.ts`, strips types with Node's stripper, serves each module at its path as a native ES module; `npm run build` packs the same modules into one classic script. Server-only files are never served.

### `src/client/` (layers import downward only; see `state.ts`)
- `ui/`: stateless building blocks: gem/card/board/picker HTML (`cards.ts`: gems are SVG symbols cut from their outline, auction and mission cards carry line drawings; `board.ts`, `pickers.ts`), icons, escaping, toasts, status bar, DOM lookup, table animations (`anim.ts`), screen-reader announcements (`announce.ts`), focus across redraws and in dialogs (`focus.ts`).
- `state.ts`: what the tab plays and shows, its storage, and `page` (upcalls to `main.ts`: render, redraw, route, close game).
- `nav.ts`: address and seat, via `places.ts` and `seats.ts` (DOM-free, unit-tested). `pacing.ts`: shows updates one at a time after each animation.
- `play/`: `local.ts` (this device: pass-and-play with catch-up, watching bots), `curtain.ts` (pass-the-device screen), `server.ts` (server room), `p2p/` (`net.ts`, host and guest sides over `peerjs.ts` (WebRTC) or `artifact.ts` (Claude artifact relay), opened by `rooms.ts`, which also enforces one hosting tab), `actions.ts` (requests routed to wherever the game runs; leaving).
- `views/`: `home.ts`, `invite.ts`, `device-setup.ts`, `watch-setup.ts`, `waiting.ts`, `lobby.ts`, `rules.ts`, `shortcuts.ts`, and `table/` (`table.ts`, `rail.ts` (top bar), `dock.ts`, `seat.ts`, `history.ts` (history drawer), `tips.ts`, `results.ts`, `replay.ts`, `morph.ts` (view transitions for the replay), `speech.ts` (the game read out), `review.ts`: re-runs a finished game for results and replay).
- `keyboard.ts` (via DOM-free `keys.ts`), `main.ts` (routing, rendering, startup), `env.d.ts` (PeerJS, artifact API globals).

### Elsewhere
- `training/`: genetic algorithm, level picker, benchmarks, eval scripts; see [training/README.md](training/README.md).
- `test/`: `game/`, `server/`, `client/` mirror `src/`.
- `public/`: `index.html` (loads `src/client/main.ts`), styles, `vendor/peerjs.min.js` (PeerJS 1.5.5, MIT).
- `scripts/build-static.ts`: builds `docs/` for GitHub Pages and the Claude artifact.
- Type-check configs: `tsconfig.json` (server, game, build script, tests), `src/client/tsconfig.json` (browser + game; DOM, no Node types), `training/tsconfig.json`.
- `Dockerfile`, `fly.toml`: fly.io, one machine with a volume; Node 24 image with `src/` and `public/` as is.
- `.github/workflows/deploy.yml`: every push/PR runs typecheck and tests; passing pushes to `main` deploy to fly.io (`FLY_API_TOKEN` secret). Redeploy without a commit via **Run workflow**. Manual `flyctl deploy --ha=false` works until the next push to `main`.
