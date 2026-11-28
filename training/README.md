# Self-play bots

The computer players are a weighted sum whose weights were evolved by a genetic algorithm that only plays against itself. The four difficulty levels are checkpoints of one training run: Expert is its best champion, and the easier levels are the same run's champions from earlier generations.

## This folder

Training stands apart from the game. It imports the game code (`src/game`: the rules engine and the bot's policy) and nothing else of the app, nothing in the app imports it (`test/architecture.test.ts` checks both), and it has its own type-check config (`tsconfig.json`, part of `npm run typecheck`). The one thing it gives the game is `src/game/bots/levels.ts`, which `levels.ts` writes.

- `train.ts`: the genetic algorithm. `levels.ts`: picks the difficulty levels from its checkpoints.
- `agents.ts` (players, and playing one game), `pool.ts` (games on worker threads), `lib.ts` (run files, ratings).
- `benchmarks/`: earlier bots kept to measure against, `v1.ts` (the previous self-play bots), `classic.ts` (the old hand-tuned bot) and `edition1.ts` (the levels as evolved on the cards before the printed ones).
- `eval/`: `arena.ts` (seeded games between any mix of levels) and `exploiters.ts` (how often simple strategies beat the bots).
- `results/`: what the last runs measured. `runs/` (ignored by git): the training runs themselves.

## The bot (`src/game/bots/policy.ts`)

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
- Every generation's champion is saved as a checkpoint. It also plays 300 games against the previous bots (v1 Expert, in `benchmarks/v1.ts`) to plot progress; that number is never used for selection.

## Levels (`levels.ts`)

1. Champions from 66 generations of every run (each of the first 41, then fewer and fewer, and the last), the old hand-tuned bot (`benchmarks/classic.ts`), the four v1 levels and the four edition-1 levels (`benchmarks/edition1.ts`) meet in a 600,000-game tournament at random tables. A Bradley-Terry model fitted on every pair's finishing order gives ratings, with the old hand-tuned bot fixed at 1500 (100 points ≈ 64% odds of finishing ahead): one rating from all tables, and one each from the tables of 3, of 4 and of 5 players.
2. Expert is the best-rated checkpoint. Hard, Medium and Easy are earlier checkpoints of the same run, each the one closest to 100 points below the level above at 3, 4 and 5 players: the one whose largest miss of the three is smallest. Early checkpoints can be much stronger at one table size than at another: seed 1's generation 20 rates 1626 at 3 players and 1447 at 5. Picked on the overall rating alone it became Medium, and at a 3-player table of Hard, Medium and Easy it won 57% of games to Hard's 40%.
3. Each level plays against three of the level below and against v1 Experts, at 3, 4 and 5 players; Expert also plays against v1 Expert and against edition-1 Expert, one among three of the other both ways, and two each at 4-player tables. Each check is 2,400 games per player count.

It writes `src/game/bots/levels.ts`, which the bot registry (`src/game/bots/index.ts`) reads, and `results/levels.json`.

## Results on the printed cards (3 runs × 1,000 generations)

The printed copy of the game (edition 2 in `src/game/config.ts`) has other value charts B to E and five any-colour missions. The levels evolved on this version's own cards before it (edition 1, below) kept their order on the printed cards, but Easy collapsed: at a table of all four levels it won 1.3% of games (8.1% on its own cards), and Medium came close to Hard. So the levels were trained again on the printed cards, with the same method; the edition-1 levels are kept in `benchmarks/edition1.ts` as a benchmark.

About 1.96 million self-play games per run, 2.5 to 3 minutes each on a 10-core laptop.

- On the printed cards the weighted sum passes the v1 Expert much sooner than on edition 1. Seed 1 against v1 Experts, mean of each 100 generations: 0.78× a fair share in 0–99, 1.02× in 100–199, 1.21× in 400–499, 1.16× in 900–999 (v1 was evolved on the edition-1 cards, so it is a weaker yardstick here). The three runs top out at ratings of 1684 to 1703, above the v1 Expert's 1677 and the edition-1 Expert's 1664.
- Expert, in words: on a treasure it bids 0.40 × the gems' expected worth, + 0.28 × the rewards of missions they complete, + 0.17 × the rewards of missions they advance, + 0.10 × the table's coins per gem left × the gems, about a coin less, and next to nothing else. That is the edition-1 Expert's rule (0.41, 0.23, 0.22) with a little more for completed missions and a rich table. On an investment it bids 1.03 × the bonus minus 3 coins, plus 0.09 × its coins × the share of the game gone (the edition-1 Expert: 1.5 × the bonus minus 9, plus 0.09 × its coins and 0.37 × its coins × the share gone); on a loan 0.60 × the amount minus 1, less 0.15 × its cash per gem and a little less late in the game. Its two reveal weights are equal.
- None of its weights sits at the edge of the range (the edition-1 Expert had two there: the investment bonus and its own collection in the reveal).

| Level | Checkpoint | Rating, all tables (3 / 4 / 5 players) | One bot vs three of the level below, 3 / 4 / 5 players | One bot vs three v1 Experts, 4 players |
|---|---|---|---|---|
| Easy | seed 1, generation 14 | 1437 (1350 / 1475 / 1438) | | 0.21× |
| Medium | seed 1, generation 23 | 1537 (1453 / 1553 / 1551) | 2.28× / 2.33× / 3.02× | 0.56× |
| Hard | seed 1, generation 140 | 1597 (1616 / 1585 / 1600) | 2.02× / 1.63× / 2.14× | 0.96× |
| Expert | seed 1, generation 500 | 1703 (1722 / 1700 / 1702) | 1.62× / 1.55× / 1.52× | 1.48× |

Win rates at tables of levels (`node training/eval/arena.ts <bots> 1000`), on the printed cards:

| Table | Edition-1 levels | New levels |
|---|---|---|
| Expert, Hard, Medium, Easy | 64.5 / 19.2 / 15.0 / 1.3% | 56.9 / 23.6 / 12.3 / 7.3% |
| Expert, Medium, Easy | 77.0 / 21.5 / 1.6% | 82.4 / 11.3 / 6.3% |
| Hard, Medium, Easy | 64.9 / 34.3 / 0.9% | 76.7 / 17.4 / 5.9% |
| Expert, Hard, Medium | 68.9 / 20.9 / 10.2% | 64.1 / 27.7 / 8.2% |

The new Expert is stronger than both earlier Experts. One new Expert among three edition-1 Experts wins 1.11× / 1.26× / 1.42× a fair share (3 / 4 / 5 players), one edition-1 Expert among new Experts 0.96× / 0.95× / 0.84×, and with two of each at 4 players the new Expert's seats win 1.09×. Against the v1 Expert: 1.43× / 1.48× / 1.46× one way, 0.75× / 0.76× / 0.86× the other, 1.17× with two each.

No simple strategy reaches a fair share at a table of Experts, and fixed bids do much worse than against the edition-1 Expert. Over 1,000 games per player count (`GAMES=1000 node training/eval/exploiters.ts expert`), always bidding 5 gets 0.17× to 0.29× (against edition-1 Experts on the printed cards: 0.43× to 0.56×), the old hand-tuned bot 0.26× to 0.39× (0.42× to 0.64×), and the strongest exploiter is the edition-1 Expert, at up to 0.99× (before: the v1 Expert, at up to 1.11×). `results/exploiters-expert.txt` is the 300-game table; at that size a number can be off by 0.2 by chance (the edition-1 Expert as an exploiter of itself scores 0.78× to 1.13×).

## Edition 1

The levels in `benchmarks/edition1.ts` came from the same method on this version's own cards: three runs, champions of 31 generations each rated in a 200,000-game tournament, levels 100 points apart on the overall rating. Easy, Medium, Hard and Expert were seed 2's generations 0, 13, 40 and 900, rated 1360, 1468, 1555 and 1657 (v1 Expert: 1665). On those cards the weighted sum needed a few hundred generations to reach the v1 Expert; Expert ended level with it, with a slight edge (two of each at 4 players: 1.11×), and won 58% of games at a table of all four levels (Hard 22%, Medium 12%, Easy 8%). One Expert at a table of three Evo4, the strongest of an independently evolved family of bots, won 1.80× a fair share, as the v1 Expert did.

## Reproduce

```bash
for s in 1 2 3; do node training/train.ts --seed $s --gens 1000; done
node training/levels.ts
GAMES=300 node training/eval/exploiters.ts expert > training/results/exploiters-expert.txt
```

Run files go to `training/runs/` (ignored by git). Everything is seeded, so the same commands give the same numbers. The options (`--pop`, `--games`, `--sigma`, `--hof`, …) are listed at the top of each script.
