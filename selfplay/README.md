# Self-play bots

The computer players are evolved by a genetic algorithm that only plays against itself. This folder holds the training code, the rating tournament that turns snapshots into difficulty levels, and the plots. The full write-up with every chart is [results/report.html](results/report.html).

## The bot

`src/bots/policy.js` is a fixed decision formula with 22 numbers in it, the genome (`GENES`, each with a range and a one-line meaning). For a treasure lot the bot:

1. works out what the gems will be worth at the end. Every hand gem ends up in the value display, so the number of each colour hidden in other hands is hypergeometric, and the expected value per colour is computed exactly (no sampling);
2. adds mission points (with partial credit for half-finished missions) and, optionally, what the lot would give the rival who wants it most;
3. bids a share of that worth, capped by a budget tied to the table's cash per gem left, moves the bid toward one coin above the bid it predicts for the strongest rival (if that rival thought like it), and never pays above a ceiling share of the worth.

Investments, loans and the gem to reveal have their own genes. The bot only reads `viewFor()` output, so it sees what its seat could see.

## Training (`train.js`)

- 64 random genomes. Each generation, every genome plays 120 games at random tables of 3 to 5; 35% of tables give one seat to a champion from the hall of fame (the best genome of every earlier generation).
- Fitness: the share of the table it finished ahead of (ties count half).
- Next generation: the 4 best unchanged, 2 fresh random genomes, the rest children of tournament-selected parents (uniform crossover; each gene mutates with probability 0.2 by Gaussian noise of 8% of its range).
- The old hand-tuned bot (`classic.js`, kept as a benchmark) never plays in training. After each generation the champion plays 300 games against old bots only, to plot progress.
- `pool.js` runs games on all cores: about 2,100 self-play games per generation, 400 generations in under two minutes.

## Ratings and levels (`rate.js`, `tiers.js`)

`rate.js` puts champions from 26 generations of each run, three untrained genomes per run, the old bot and four simple baselines into a 200,000-game tournament at random tables. A Bradley-Terry model fitted on every pair's finishing order gives ratings, with the old bot fixed at 1500 (100 points ≈ 64% odds of finishing ahead).

`tiers.js` picks the levels: Expert is the best-rated genome, and each easier level is the genome rated closest to 100 points below the one above it. It then checks them head to head and against the old bot, records how each level bids, and writes `src/bots/levels.js`, which the bot registry (`src/bots/index.js`) reads.

## Results (3 runs × 400 generations)

![Rating ladder](results/ladder.svg)

- One generation is enough to beat the old bot in all three runs. Champions plateau at about 2.4× their fair share of wins against it from generation 10 on, while still improving slowly against each other.
- The bots learned to aim one coin above the predicted best rival (`snipe` → 1), never pay more than about 46% of a lot's worth (`ceiling`), and drop randomness (`jitter` 0.28 → 0.03). The reveal genes never agree across runs: every hand gem is revealed by the end, so the choice barely matters.
- Easy (1370) and Medium (1477) are untrained random genomes, since evolution passes them within a generation; Hard (1577) is a generation-5 champion and Expert (1678) a generation-160 one. Each beats the level below it head to head. Hard beats the old bot harder than Expert does: Expert is tuned against strong opponents.
- No fixed-bid strategy, baseline or other level reaches its fair share at a table of Experts (`node scripts/eval-bot.js expert`; best 0.80×).

| Level | Rating | One bot vs old bots (4 players) | Style |
|---|---|---|---|
| Easy | 1370 | 0.09× fair share | Timid and noisy; wins about one auction a game and keeps 20 coins unspent |
| Medium | 1477 | 1.21× | Spends early (61% of worth), out of money at the end |
| Hard | 1577 | 2.98× | Paces its money at about half of worth all game |
| Expert | 1678 | 2.49× | Paces, snipes one coin above rivals, almost no noise |

![Training](results/training.svg)
![Key genes](results/genes-key.svg)
![Head to head](results/tiers.svg)
![Bidding by level](results/behaviour.svg)

## Reproduce

```bash
for s in 1 2 3; do node selfplay/train.js --seed $s --gens 400; done
node selfplay/rate.js
node selfplay/tiers.js
node selfplay/plot.js
node scripts/eval-bot.js expert > selfplay/results/exploiters-expert.txt
node selfplay/report.js
```

Run files go to `selfplay/runs/` (ignored by git, about 4 MB each). Everything is seeded, so the same commands give the same numbers. The options (`--pop`, `--games`, `--mutation`, `--hof`, …) are listed at the top of each script.
