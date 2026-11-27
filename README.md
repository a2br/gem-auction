# Gem Auction (online)

Online multiplayer version of a 3–5 player sealed-bid gem auction game. The full rules are in [RULES.md](RULES.md).
No dependencies: Node ≥ 18 only.

## Playing

The home page has one main path: your name, then **New game**, which opens a room where you invite friends or add bots. Joining with a code sits under it, and **Play on this device** opens its own setup screen (`#device`). An unfinished game on this device shows first, with Continue and Discard.

**Hosted version (`docs/index.html`, no server):** open the page on each device.
- *Online* (**New game**): one person creates a room and shares the 4-letter code or link; the others join. The creator's browser hosts the game (keep that tab open); data goes directly between browsers (WebRTC). The free public PeerJS broker is only used so the browsers can find each other.
- *Play on this device*: pass-and-play on one screen, with a "pass the device to …" screen before every secret move. When you take the device, the table turns to your seat as you left it and replays, animated, everything that happened since (Skip jumps to now).
- Bots can fill empty seats in both modes, at four levels: Easy, Medium (the default), Hard and Expert. In a room the host picks the level next to **Add a bot**; on one device one level applies to all bots.
- Seats go clockwise: that order breaks ties and sets who you see on your left and right. When an online room's players sit around one real table, the host drags them in the lobby (or uses the arrow keys on a row's grip) into the order they sit in, and each player sees who should be on their left and right to check it. The list always starts with the host: only the circle matters, as the game has no first player. **Shuffle seats** deals a random order instead.
- In an online game, **Leave** (click twice) hands your seat to a bot so the others can finish. Invite links open a short join screen.

**Node server version:** `npm start` (http://localhost:3000) runs server-hosted rooms instead.

```bash
npm test           # rules engine, bot and replay tests, incl. 380 simulated bot games
npm run build      # rebuild docs/index.html (single self-contained file)
node scripts/eval-bot.js expert   # how often simple strategies beat bots of a level
node scripts/arena.js expert,medium,easy   # seeded games between any mix of levels
node selfplay/train.js --seed 1   # evolve bots by self-play (see selfplay/README.md)
```

Create a room, share the link or 4-letter code, add bots to fill seats, pick a value chart, start.
Bids are sealed and revealed together.

The game screen is a table seen from your seat: opponents along the top (clockwise from your left, left to right), the auction in the middle (auction deck, the card on auction, the gems it wins, the gem deck), missions on its left and the value board on its right (one track per colour; the number under the last revealed gem is that colour's current value; underneath, a small chart of coins per gem for 0 to 5 revealed, with each colour's gem on the column it is at now), and your dock along the bottom: what to do now, coins, secret hand and collection. Whenever the game waits for you (bid, rock-paper-scissors, reveal) the dock turns gold, the tab title says "Your move", and for reveals the rest of the table dims while your hand and the value board light up. Gems differ by shape as well as colour (blue round, green square, pink heart, purple triangle, yellow diamond). On phones the dock sticks to the bottom of the screen. **Rules** opens an illustrated how-to; the full log is under **History**. With a keyboard you can play without the mouse: type a number and Enter to bid (↑/↓ to adjust), R/P/S on a tie, 1–5 to reveal a gem from your hand, H for history, Enter on the pass-the-device screen (Esc skips the catch-up that follows), Esc to close things, including the replay; **?** lists them all (`public/keys.js`). Refreshing the page or reconnecting keeps your seat (stored in localStorage).

When a game ends, the results show everyone's starting hands (which decided the final values), the best and worst buys in hindsight, and where each player's points came from. **Replay** steps through the game round by round with every card face up: the table as it was when each lot came up, everyone's sealed bid, tie-breaks, and what each lot was worth by the end. The game keeps its seed and every move, and only sends them out once the game is over; the replay re-runs the rules engine on them, so it always matches what happened.

## Layout
- `src/engine.js` – pure rules engine; comments cite the rule IDs (AUC-2a, BID-5, …). The server never trusts the client: every move is checked here.
- `src/config.js` – card data. **Edit this to match the printed cards.**
- `src/bots/` – computer players. A bot only gets `viewFor()` of its seat, so it sees what that seat could see; room seats name their bot (`bot: 'hard'`), and unknown names play Medium. The bots are the four levels in `levels.js`: genomes for one decision formula (`policy.js`: exact expected gem values, budget pacing, bidding just above the predicted best rival) whose 22 weights were evolved by self-play. `index.js` is the registry.
- `selfplay/` – the genetic algorithm, rating tournament, level picker and plots that produced the levels; results and charts in `selfplay/README.md` and `selfplay/results/report.html`.
- `src/room.js` – lobby/room logic run by the hosting browser in peer-to-peer games.
- `server.js` – HTTP + Server-Sent Events. Rooms are held in memory and saved to `DATA_DIR`, so restarts and deploys don't end games.
- `Dockerfile`, `fly.toml` – the hosted server on fly.io: one machine with a volume.
- `.github/workflows/deploy.yml` – every push and pull request runs `npm test`; a push to `main` that passes deploys to fly.io (the `FLY_API_TOKEN` repo secret is a deploy token for the app). To redeploy without a commit, use **Run workflow** on the Actions tab. A manual `flyctl deploy --ha=false` still works, but the next push to `main` replaces it.
- `public/` – browser client (vanilla JS); `public/vendor/peerjs.min.js` is PeerJS 1.5.5 (MIT).
- `docs/` – built single-file version for GitHub Pages (`npm run build`).

## Rules
See [RULES.md](RULES.md), including the choices this version makes where the source rules are silent.
