# Gem Auction (online)

Online multiplayer version of a 3–5 player sealed-bid gem auction game. The full rules are in [RULES.md](RULES.md).
No dependencies: Node ≥ 18 only.

## Playing

**Hosted version (`docs/index.html`, no server):** open the page on each device.
- *Play online*: one person creates a room and shares the 4-letter code or link; the others join. The creator's browser hosts the game (keep that tab open); data goes directly between browsers (WebRTC). The free public PeerJS broker is only used so the browsers can find each other.
- *Play on this device*: pass-and-play on one screen, with a "pass the device to …" screen before every secret move. When you take the device, the table turns to your seat as you left it and replays, animated, everything that happened since (Skip jumps to now).
- Bots can fill empty seats in both modes.

**Node server version:** `npm start` (http://localhost:3000) runs server-hosted rooms instead.

```bash
npm test           # rules engine tests + 200 simulated bot games
npm run build      # rebuild docs/index.html (single self-contained file)
node scripts/eval-bot.js   # how often simple strategies beat the bots
```

Create a room, share the link or 4-letter code, add bots to fill seats, pick a value chart, start.
Bids are sealed and revealed together.

The game screen is a table seen from your seat: opponents along the top (clockwise from your left, left to right), the auction in the middle (auction deck, the card on auction, the gems it wins, the gem deck), missions on its left and the value board on its right (one track per colour; the number under the last revealed gem is that colour's current value), and your dock along the bottom: what to do now, coins, secret hand and collection. Whenever the game waits for you (bid, rock-paper-scissors, reveal) the dock turns gold, the tab title says "Your move", and for reveals the rest of the table dims while your hand and the value board light up. Gems differ by shape as well as colour (blue round, green square, pink heart, purple triangle, yellow diamond). On phones the dock sticks to the bottom of the screen. **Rules** opens an illustrated how-to; the full log is under **History**. Refreshing the page or reconnecting keeps your seat (stored in localStorage).

## Layout
- `src/engine.js` – pure rules engine; comments cite the rule IDs (AUC-2a, BID-5, …). The server never trusts the client: every move is checked here.
- `src/config.js` – card data. **Edit this to match the printed cards.**
- `src/bot.js` – computer player that sees only what its seat could see. It samples possible hidden hands to value gems, paces its cash, and was tuned by simulation (`scripts/tune-bot.js`, `scripts/eval-bot.js`).
- `src/room.js` – lobby/room logic run by the hosting browser in peer-to-peer games.
- `server.js` – HTTP + Server-Sent Events. Rooms are held in memory and saved to `DATA_DIR`, so restarts and deploys don't end games.
- `Dockerfile`, `fly.toml` – the hosted server on fly.io: one machine with a volume; deploy with `flyctl deploy --ha=false`.
- `public/` – browser client (vanilla JS); `public/vendor/peerjs.min.js` is PeerJS 1.5.5 (MIT).
- `docs/` – built single-file version for GitHub Pages (`npm run build`).

## Rules
See [RULES.md](RULES.md), including the choices this version makes where the source rules are silent.
