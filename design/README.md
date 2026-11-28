# Redesign study

`redesign.html` is one self-contained page (open it in a browser, no server). It has:

- **Table**: a playable prototype of the game table, redrawn as an auction room. You bid, seal, watch the paddles turn over, and reveal a gem when you win. The bots and the rules are simplified: this is a layout demo, not the engine.
- **Phone**: the same table in a 390px frame, playing the same sale. Container queries reflow the same markup, so there is no separate mobile screen.
- **Home**, **Identity** (colour roles, type, paddles, lot cards) and **What I'd redo**, with screenshots of the current UI (branch `claude/exciting-cannon-b8jrdt` on top of `main`).

Rebuild after editing `src/redesign.src.html`:

```bash
node design/src/build.ts
```

The build inlines the fonts (Fraunces and Inter, SIL OFL, licences in `src/fonts/`) and the screenshots.

## What I would redo

1. **A table, not a dashboard.** Eight bordered navy boxes with tracked-capital labels cover the screen, and the auction fills about a fifth of its panel. Redo: one felt surface for the table, panels only for the price board and the catalogue (missions and sale record).
2. **One meaning per colour.** Gold is used for coins, primary buttons, "your move", the current value and the tips bar. It is also almost the yellow gem's colour (#f2b84b against #f7c544), and the logo is a yellow gem. Redo: brass only on coins, vermilion only for your move, gems as printed.
3. **Price board.** It shows the chart three times: each row repeats 0 4 8 12 16 20, the value is repeated on the right, and a bar chart sits underneath. Redo: one header row for the chart, one marker per colour, plus what you hold in each colour and a running "paper worth".
4. **Paddles instead of seat boxes.** An opponent box is about 460×130px for a name, coins and a hand count. Redo: a numbered bidding paddle that shows the bid state (thinking, sealed, the number) next to the name, coins, hand and collection.
5. **Lot cards print their own rule**, so loans and investments don't need a "?" popover.
6. **Phone.** The incoming branch fixes truncated names, slims the dock and adds a sideways layout. Upright, the dock still covers the bottom rows of the price board, and the missions are below it. Redo: a strip of paddles, then the lot, then tabs for prices, missions and the record above a compact seat. Sideways: keep the two columns, but don't grey out the bid control while the announcement plays.
7. **Smaller things.** The announcement pill overlaps the previous round's summary. The action panel is an empty box when it isn't your move. The tips take a whole row. History is hidden in a drawer, though the last few lots belong on the table.
8. **Tokens.** `public/style.css` has about 34 font sizes, 61 hex and 50 rgba colours, and 16 radii. Redo: six type sizes, about a dozen colour tokens, three radii.
