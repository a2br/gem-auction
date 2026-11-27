# Gem Auction (online)

Online multiplayer version of the 3–5 player sealed-bid gem auction game described in the rules spec.
No dependencies: Node ≥ 18 only.

## Playing

**Hosted version (`docs/index.html`, no server):** open the page on each device.
- *Play online*: one person creates a room and shares the 4-letter code or link; the others join. The creator's browser hosts the game (keep that tab open); data goes directly between browsers (WebRTC). The free public PeerJS broker is only used so the browsers can find each other.
- *Play on this device*: pass-and-play on one screen, with a "pass the device to …" screen before every secret move.
- Bots can fill empty seats in both modes.

**Node server version:** `npm start` (http://localhost:3000) runs server-hosted rooms instead.

```bash
npm test           # rules engine tests + 200 simulated bot games
npm run build      # rebuild docs/index.html (single self-contained file)
node scripts/eval-bot.js   # how often simple strategies beat the bots
```

Create a room, share the link or 4-letter code, add bots to fill seats, pick a value chart, start.
Bids are sealed and revealed together.

The game screen is a table seen from your seat: opponents around the edge (clockwise starting on your left), shared cards in the middle (missions, gem deck + offer, auction deck + current lot, value display), and your private hand, coins and collection along the bottom. The value chart opens from the value display; the full log is under **History**. Refreshing the page or reconnecting keeps your seat (stored in localStorage).

## Layout
- `src/engine.js` – pure rules engine; comments cite the rule IDs (AUC-2a, BID-5, …). The server never trusts the client: every move is checked here.
- `src/config.js` – card data. **Edit this to match the printed cards.**
- `src/bot.js` – computer player that sees only what its seat could see. It samples possible hidden hands to value gems, paces its cash, and was tuned by simulation (`scripts/tune-bot.js`, `scripts/eval-bot.js`).
- `src/room.js` – lobby/room logic run by the hosting browser in peer-to-peer games.
- `server.js` – HTTP + Server-Sent Events, rooms held in memory.
- `public/` – browser client (vanilla JS); `public/vendor/peerjs.min.js` is PeerJS 1.5.5 (MIT).
- `docs/` – built single-file version for GitHub Pages (`npm run build`).

## Choices where the spec is silent (HOUSE / UNSPECIFIED)
| Topic | Choice |
|---|---|
| Value charts | Only A[4]=16 is known. A is linear (×4); B–E are invented shapes. |
| Treasure split | 12 × 1 gem, 5 × 2 gems. |
| Loan / invest amounts | Loans 10,10,20,20; investments 5,5,10,10. |
| Mission cards | 30 generated cards: pairs/triples of one colour and of different colours, reward 5 or 10. |
| BID-5 clockwise tie | Search starts with the player left of the previous winner; the previous winner comes last. |
| BID-6 rock-paper-scissors | Simultaneous; all-same or all-three-shapes replays; with two shapes the winning group continues. |
| MISS-5 simultaneous mission | Closest clockwise starting with the auction winner (cannot actually arise: only the winner gains gems in a round). |
| SCORE-7 tie | Shared victory. |
| SCORE-8 negative total | Allowed. |
| Auction deck runs out with gems left | Game ends (cannot happen with the default deck). |
| Coin supply (160) | Not limited. |
