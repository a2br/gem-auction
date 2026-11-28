# Gem Auction: rules

A sealed-bid auction game for 3 to 5 players. You bid coins for gems, loans and investments. The gems players reveal from their secret hands decide what each colour is worth at the end. The richest player wins.

## Components

- **30 gems**: 6 each of blue, green, pink, purple and yellow.
- **25 auction cards**:

  | Card | Count |
  |---|---|
  | Treasure, 1 gem | 12 |
  | Treasure, 2 gems | 5 |
  | Loan of 10 | 2 |
  | Loan of 20 | 2 |
  | Investment +5 | 2 |
  | Investment +10 | 2 |

- **30 missions** (see [Missions](#missions)).
- **5 value charts**, A to E (see [Gem values](#gem-values)).
- **Coins**, in unlimited supply.

## Setup

1. Pick a value chart. A is best for a first game.
2. Shuffle the gems face down: this is the gem deck. Deal each player their secret hand and coins:

   | Players | Coins | Gems in hand |
   |---|---|---|
   | 3 | 35 | 5 |
   | 4 | 25 | 4 |
   | 5 | 20 | 3 |

3. Turn the next two gems face up: this is the offer, a 1st and a 2nd slot.
4. Shuffle the auction cards face down: the auction deck.
5. Shuffle the missions and lay 4 face up. The rest are not used.
6. The value display (one row per colour) starts empty.

Play order is clockwise.

## Where gems go

- **Hand**: secret. Hand gems never score. Each time you win an auction you reveal one into the value display; whatever is left is revealed at the end.
- **Collection**: the gems you win, face up. They score at the end, at their colour's final value.
- **Value display**: revealed gems. How many gems of a colour are there sets that colour's value.

## A round

1. **Lot.** Turn over the top auction card. A treasure wins the number of gems shown, but never more than remain in the offer and gem deck together. With one gem left, a 2-gem treasure counts as 1.

2. **Bid.** Everyone secretly picks a bid: a whole number from 0 up to their coins. On a loan you may bid up to your coins plus the loan amount. Reveal all bids at once.

3. **Winner.** The highest bid wins. If several players tie for highest:
   - **First auction of the game:** the tied players play rock-paper-scissors, all at once. If everyone shows the same shape, or all three shapes appear, play again. If exactly two shapes appear, the players who showed the winning shape continue among themselves until one is left.
   - **Later auctions:** the tie goes to the tied player sitting closest clockwise after the previous auction's winner. The previous winner, if tied, comes last.

4. **Pay and take the lot.** Only the winner pays.
   - **Treasure:** pay your bid to the bank. Take gems from the offer into your collection, 1st slot first. Slide the gem left in the offer (if any) to the 1st slot, then refill the offer from the gem deck.
   - **Loan:** take the card. The bank pays you the loan amount minus your bid. At the end you repay the full loan.
   - **Investment:** take the card and put your bid on it. Those coins are locked: you can't bid them. At the end they come back to you, plus the bonus.

5. **Reveal.** The winner picks one gem from their hand and puts it face up in the value display. With an empty hand, skip this step.

6. **Missions.** A player whose collection holds every gem shown on a face-up mission takes that mission (for a mission with **?** slots, any gems that fit it: see [Missions](#missions)). The gems stay in the collection. Each mission is taken once; one player may take several. Taken missions are not replaced.

Then the next round starts, unless the game is over.

## End of the game

The game ends after the round in which the last gem is won, once the offer and the gem deck are both empty. Every player then reveals all gems left in their hand into the value display.

## Gem values

For each colour, count its gems in the value display (0 to 5) and read the value per gem on the chart in play:

| Chart | 0 | 1 | 2 | 3 | 4 | 5+ |
|---|---|---|---|---|---|---|
| A Steady | 0 | 4 | 8 | 12 | 16 | 20 |
| B Scarcity | 20 | 16 | 12 | 8 | 4 | 0 |
| C Boom | 0 | 2 | 5 | 9 | 14 | 20 |
| D Crash | 20 | 18 | 15 | 11 | 6 | 0 |
| E Peak | 0 | 4 | 10 | 18 | 6 | 0 |

The charts stop at 5+: there are six gems of each colour, so if all six end up in the value display, nobody has that colour in their collection and its value doesn't matter.

Values move during the game as gems are revealed. Only the final values count.

## Scoring

**Total = coins + collection gems × their value + investments (locked coins + bonus) + missions − loans**

Example: Mia ends with 12 coins; 2 pink worth 12 each and 1 blue worth 4 (28); an investment of +10 with 7 coins locked on it (17); a mission worth 5; and a loan of 20. Her total is 12 + 28 + 17 + 5 − 20 = **42**.

The highest total wins. Tied players share the victory. A total can be negative.

## Missions

Each mission is a piece of jewellery to complete: the pendant (2 gems), the crown (3) or the shield (4). Most show the gems they need:

| Mission | Cards | Reward |
|---|---|---|
| Pendant: 2 gems of one given colour (blue + blue, …) | 5 | 5 |
| Pendant: 2 gems of two given colours (blue + green, …) | 10 | 5 |
| Crown: 3 gems of three given colours (blue + green + pink, …) | 10 | 10 |

Five have **?** slots instead and take any colours:

| Mission | Cards | Reward |
|---|---|---|
| Pendant: 2 of the same gem | 1 | 5 |
| Crown: 3 of the same gem | 1 | 10 |
| Crown: 3 different gems | 1 | 5 |
| Shield: 4 different gems | 1 | 10 |
| Shield: 2 pairs (two colours, two gems of each) | 1 | 15 |

## Choices this version makes

The cards, value charts and missions are those of the printed copy (`src/game/config.ts`). The rules leave some points open; this version settles them as follows.

- **Chart names:** the printed charts have letters only; the names are this version's.
- **2 pairs:** read as two colours with two gems each, as in card games: four gems of one colour are not two pairs.
- **Ties:** the clockwise order and the rock-paper-scissors details in step 3.
- **Missions:** if two players could take the same mission in the same round, the one closest clockwise from the auction winner (starting with the winner) takes it. In practice only the winner gains gems in a round, so this can't happen.
- **End:** shared victory on a tie; negative totals allowed; unlimited coins (the box has 160). If the auction deck ran out with gems left, the game would end; with these cards it can't.
- **Older games:** before November 2026 this version dealt its own cards: charts B to E were Peak (0, 6, 12, 18, 12, 6), Scarcity (20, 16, 12, 8, 4, 2), Boom (0, 2, 4, 8, 16, 24) and Valley (16, 8, 4, 0, 4, 8), and five missions asked for 3 gems of one given colour (10 coins) instead of the five with ? slots. Games started then keep those cards, so they finish, and replay, as they were dealt.
