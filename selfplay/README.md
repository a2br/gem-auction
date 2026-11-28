# Self-play bots

The computer players are a weighted sum whose weights were evolved by a genetic algorithm that only plays against itself. The four difficulty levels are checkpoints of one training run: Expert is its best champion, and the easier levels are the same run's champions from earlier generations.

## The bot (`src/bots/policy.ts`)

Every bid is a weighted sum of a few numbers the seat can see, all in coins, rounded and kept between 0 and what it may bid:

| Decision | Features |
|---|---|
| Treasure (8) | a constant 10 · expected worth of the gems · worth × share of the game gone · rewards of missions the lot completes for me · rewards of missions it moves forward × share of their gems it adds · my coins per gem I can expect to win × gems in the lot · coins at the table per gem left × gems in the lot · coins of the richest rival |
| Investment (4) | a constant 10 · the bonus · my coins · my coins × share of the game gone |
| Loan (4) | a constant 10 · the amount · my coins per gem I can expect to win · amount × share of the game gone |
| Reveal (2) | for each colour in hand, its next value step × how many of it I have collected, and × the most any rival has; the highest score is revealed |

18 weights, each in [-1.5, 1.5]. The expected worth is exact: every hand gem ends up in the value display, so how many of a colour are hidden in other hands is hypergeometric. The bot only reads `viewFor()` output, so it sees what its seat could see, and it is deterministic.

## Training (`train.ts`)

- 64 random weight sets. Each generation, every set plays 120 games at random tables of 3 to 5 with a random value chart; 35% of tables give one seat to a champion from the hall of fame (the best set of every earlier generation).
- Fitness: the share of the table it finished ahead of (ties count half).
- Next generation: the 4 best unchanged, 2 fresh random sets, the rest children of tournament-selected parents (tournament of 3; each weight from either parent; each weight mutates with probability 0.2 by Gaussian noise of 4% of its range).
- Every generation's champion is saved as a checkpoint. It also plays 300 games against the previous bots (v1 Expert, in `v1.ts`) to plot progress; that number is never used for selection.

## Levels (`levels.ts`)

1. Champions from 31 generations of every run, the old hand-tuned bot (`classic.ts`) and the four v1 levels meet in a 200,000-game tournament at random tables. A Bradley-Terry model fitted on every pair's finishing order gives ratings, with the old hand-tuned bot fixed at 1500 (100 points ≈ 64% odds of finishing ahead).
2. Expert is the best-rated checkpoint. Hard, Medium and Easy are earlier checkpoints of the same run, each the one rated closest to 100 points below the level above.
3. Each level plays against three of the level below and against v1 Experts, at 3, 4 and 5 players.

It writes `src/bots/levels.ts`, which the bot registry (`src/bots/index.ts`) reads, and `results/levels.json`.

## Results (3 runs × 1,000 generations)

About 2.15 million self-play games per run, two minutes each on a 10-core laptop.

- The weighted sum learns more slowly than the v1 formula: champions reach the v1 Expert only after a few hundred generations. Seed 1 against v1 Experts, mean of each 100 generations: 0.59× a fair share in 0–99, 0.89× in 200–299, 0.98× in 300–399, 1.09× in 900–999. All three runs top out at ratings of 1649 to 1657, next to the v1 Expert's 1665.
- Expert, in words: on a treasure it bids 0.41 × the gems' expected worth, + 0.23 × the rewards of missions they complete, + 0.22 × the rewards of missions they advance, about a coin less, and next to nothing for cash. That is the same "pay about 40% of the worth" that the v1 formula (its ceiling at 46%) and forked_megagem's Evo4 (0.40 × expected value) arrived at. It bids 1.5 × the bonus minus 9 coins on an investment, plus more of its coins late in the game; and on a loan 2.3 + 0.39 × the amount, less 0.46 × its cash per gem: only when short.
- Its investment weight on the bonus and both reveal weights sit at the edge of the range. For the reveal only their ratio matters; for investments a wider range might help a little.

| Level | Checkpoint | Rating (v1) | One bot vs three of the level below, 3 / 4 / 5 players | One bot vs three v1 Experts, 4 players |
|---|---|---|---|---|
| Easy | seed 2, generation 0 | 1360 (1379) | | 0.14× |
| Medium | seed 2, generation 13 | 1468 (1494) | 2.62× / 2.78× / 2.83× | 0.26× |
| Hard | seed 2, generation 40 | 1555 (1598) | 1.74× / 1.94× / 2.07× | 0.61× |
| Expert | seed 2, generation 900 | 1657 (1665) | 1.76× / 1.94× / 2.40× | 1.42× |

At a table of all four levels (`node scripts/arena.ts expert,hard,medium,easy 1000`) Expert wins 58% of games, Hard 22%, Medium 12%, Easy 8%.

Against the v1 Expert it is level, with a slight edge at mixed tables: two of each at 4 players, the new Expert's seats win 1.09× a fair share; one new Expert among v1 Experts wins 1.37×, one v1 Expert among new Experts 1.03× (8,000 games each, measured in forked_megagem's engine with our rules). Against forked_megagem's Evo4 it does as well as the v1 Expert: one new Expert among Evo4 bots wins 1.80× on their rules and 1.85× on ours; one Evo4 among new Experts 0.63× and 0.57×.

The price of a deterministic linear rule is predictability. No simple strategy reaches a fair share at a table of Experts, but fixed bids come closer than against v1: always bidding 5 gets 0.43× to 0.54× (v1: 0.24× to 0.33×), and a v1 Expert gets 1.00× to 1.20× (`results/exploiters-expert.txt`).

## Reproduce

```bash
for s in 1 2 3; do node selfplay/train.ts --seed $s --gens 1000; done
node selfplay/levels.ts
GAMES=300 node scripts/eval-bot.ts expert > selfplay/results/exploiters-expert.txt
```

Run files go to `selfplay/runs/` (ignored by git). Everything is seeded, so the same commands give the same numbers. The options (`--pop`, `--games`, `--sigma`, `--hof`, …) are listed at the top of each script.
