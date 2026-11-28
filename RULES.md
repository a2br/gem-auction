# Gem Auction: rules

Sealed-bid auction, 3–5 players. Bid coins for gems, loans and investments. Gems revealed from secret hands set each colour's final value. Richest player wins.

## Components

- **30 gems**: 6 each of blue, green, pink, purple, yellow.
- **25 auction cards**: Treasure 1 gem ×12, Treasure 2 gems ×5, Loan 10 ×2, Loan 20 ×2, Investment +5 ×2, Investment +10 ×2.
- **30 missions** ([Missions](#missions)), **5 value charts** A–E ([Gem values](#gem-values)), unlimited **coins**.

## Setup

1. Pick a value chart (A for a first game).
2. Shuffle gems face down (gem deck). Deal each player:

   | Players | Coins | Hand gems |
   |---|---|---|
   | 3 | 35 | 5 |
   | 4 | 25 | 4 |
   | 5 | 20 | 3 |

3. Turn 2 gems face up: the offer (1st and 2nd slot).
4. Shuffle auction cards face down (auction deck).
5. Lay 4 random missions face up; the rest are unused.
6. Value display (one row per colour) starts empty.

Seating order is clockwise.

## Gem zones

- **Hand**: secret, never scores. Reveal one per auction won; the rest at game end.
- **Collection**: gems you won, face up. Score at their colour's final value.
- **Value display**: revealed gems; the count per colour sets its value.

## Round

1. **Lot.** Flip the top auction card. A treasure wins its gem count, capped at the gems left in offer + deck (a 2-gem treasure with 1 gem left wins 1).
2. **Bid.** Everyone secretly picks a whole number from 0 to their coins (loan: coins + loan amount). Reveal together.
3. **Winner.** Highest bid. Ties:
   - **First auction:** tied players play rock-paper-scissors simultaneously. All same or all three shapes: replay. Two shapes: winners continue until one remains.
   - **Later auctions:** the tied player closest clockwise after the previous winner; the previous winner, if tied, comes last.
4. **Pay.** Only the winner pays.
   - **Treasure:** pay bid to the bank; take gems from the offer, 1st slot first. Slide the remaining gem to slot 1, refill from the deck.
   - **Loan:** take the card; receive loan − bid from the bank. Repay the full loan at the end.
   - **Investment:** take the card and lock your bid on it (can't be bid). At the end, get it back plus the bonus.
5. **Reveal.** Winner moves one hand gem to the value display (skip if hand empty).
6. **Missions.** A player whose collection contains a face-up mission's gems takes it; gems stay in the collection. Each mission is taken once, not replaced; a player may take several.

## End

After the round in which the offer and gem deck run out. Everyone reveals their remaining hand gems.

## Gem values

Value per gem by count of that colour in the value display:

| Chart | 0 | 1 | 2 | 3 | 4 | 5+ |
|---|---|---|---|---|---|---|
| A Steady | 0 | 4 | 8 | 12 | 16 | 20 |
| B Scarcity | 20 | 16 | 12 | 8 | 4 | 0 |
| C Boom | 0 | 2 | 5 | 9 | 14 | 20 |
| D Crash | 20 | 18 | 15 | 11 | 6 | 0 |
| E Peak | 0 | 4 | 10 | 18 | 6 | 0 |

Only final values count. (All 6 revealed means nobody collected that colour, so 5+ covers it.)

## Scoring

**Total = coins + Σ collection gems × value + investments (locked + bonus) + missions − loans**

Example: 12 coins; 2 pink at 12 + 1 blue at 4 (28); +10 investment with 7 locked (17); a 5 mission; a 20 loan → 12 + 28 + 17 + 5 − 20 = **42**.

Highest total wins; ties share the win. Totals can be negative.

## Missions

Pendant = 2 gems, crown = 3, shield = 4.

| Mission | Cards | Reward |
|---|---|---|
| Pendant: 2 of one given colour | 5 | 5 |
| Pendant: 2 given colours | 10 | 5 |
| Crown: 3 given colours | 10 | 10 |
| Pendant **?**: 2 of the same colour | 1 | 5 |
| Crown **?**: 3 of the same colour | 1 | 10 |
| Crown **?**: 3 different colours | 1 | 5 |
| Shield **?**: 4 different colours | 1 | 10 |
| Shield **?**: 2 pairs (two colours × 2) | 1 | 15 |

**?** missions accept any colours that fit.

## House rulings

Cards, charts and missions match the printed copy (`src/game/config.ts`). Where the rules are silent:

- **Chart names** are this version's; the print has letters only.
- **2 pairs** needs two colours; 4 of one colour doesn't count.
- **Ties**: clockwise and rock-paper-scissors details as in step 3.
- **Mission contention**: closest clockwise from the auction winner (winner first). Can't occur, since only the winner gains gems.
- **End**: shared wins, negative totals, unlimited coins (box has 160). An empty auction deck with gems left would end the game; impossible with these cards.
- **Older games** (before November 2026, edition 1): charts B–E were Peak (0, 6, 12, 18, 12, 6), Scarcity (20, 16, 12, 8, 4, 2), Boom (0, 2, 4, 8, 16, 24), Valley (16, 8, 4, 0, 4, 8); five missions were "3 of one given colour" (10) instead of the ? missions. Those games keep their cards for finishing and replay.
