# Self-play bots

Bots are a weighted sum whose weights a genetic algorithm evolves by self-play. The four levels are checkpoints of one run: Expert is its best champion, easier levels are earlier generations' champions.

## Folder

Imports only `src/game` (engine, bot policy); nothing imports it (`test/architecture.test.ts`). Own `tsconfig.json`, part of `npm run typecheck`. Its only output to the game is `src/game/bots/levels.ts`, written by `levels.ts`.

- `train.ts`: genetic algorithm. `levels.ts`: picks levels from checkpoints.
- `agents.ts` (players, one game), `pool.ts` (worker threads), `lib.ts` (run files, ratings).
- `benchmarks/`: `v1.ts` (previous self-play bots), `classic.ts` (old hand-tuned bot), `edition1.ts` (levels evolved on edition-1 cards).
- `eval/`: `arena.ts` (seeded games, any mix of levels), `exploiters.ts` (simple strategies vs bots).
- `results/`: latest measurements. `runs/` (git-ignored): training runs.

## Policy (`src/game/bots/policy.ts`)

Each bid = weighted sum of seat-visible features in coins, rounded and clamped to [0, max bid].

| Decision | Features |
|---|---|
| Treasure (8) | constant 10 · gems' expected worth · worth × game fraction elapsed · rewards of missions the lot completes · rewards of missions it advances × fraction of their gems added · my coins per gem I expect to win × lot size · table coins per gem left × lot size · richest rival's coins |
| Investment (4) | constant 10 · bonus · my coins · my coins × fraction elapsed |
| Loan (4) | constant 10 · amount · my coins per gem I expect to win · amount × fraction elapsed |
| Reveal (2) | per colour in hand: next value step × my collected count, and × the max any rival has; reveal the top score |

18 weights in [-1.5, 1.5]. Expected worth is exact: all hand gems end up revealed, so hidden counts are hypergeometric. Reads only `viewFor()`; deterministic.

## Training (`train.ts`)

- Population 64 random weight sets. Per generation each plays 120 games at random 3–5 player tables and random charts; 35% of tables seat one hall-of-fame champion (best of each earlier generation).
- Fitness: share of the table finished ahead of (ties ½).
- Next generation: top 4 kept, 2 fresh random, rest children of tournament-3 parents (uniform crossover; per-weight mutation p = 0.2, Gaussian σ = 4% of range).
- Each generation's champion is checkpointed and plays 300 games vs v1 Expert for progress plots (not used for selection).

## Level selection (`levels.ts`)

1. **Tournament**: 600,000 games at random tables between 66 champions per run (generations 0–40, then sparser, plus the last), the classic bot, the four v1 and four edition-1 levels. Bradley-Terry ratings from finishing order, classic fixed at 1500 (+100 ≈ 64% odds of finishing ahead); one rating overall and one per table size.
2. **Pick**: Expert = best-rated checkpoint. Hard, Medium, Easy = earlier checkpoints of the same run, each minimising the worst miss from 100 below the level above across 3, 4 and 5 players. (Overall rating alone fails: seed 1 gen 20 rates 1626 at 3p, 1447 at 5p; picked as Medium it beat Hard 57% to 40% at a 3p Hard/Medium/Easy table.)
3. **Check** (2,400 games per player count): each level vs three of the level below and vs v1 Experts at 3/4/5 players; Expert also vs v1 and edition-1 Experts, 1-vs-3 both ways and 2-vs-2 at 4 players.

Writes `src/game/bots/levels.ts` (read by `src/game/bots/index.ts`) and `results/levels.json`.

## Results: printed cards (edition 2), 3 runs × 1,000 generations

Retrained because edition-1 levels kept their order on the printed cards but Easy collapsed (1.3% wins at an all-levels table vs 8.1% on its own cards) and Medium nearly matched Hard. ~1.96 M games per run, 2.5–3 min on a 10-core laptop.

- **Progress**: seed 1 vs v1 Experts (mean per 100 gens): 0.78× fair share (0–99), 1.02× (100–199), 1.21× (400–499), 1.16× (900–999). v1 was evolved on edition 1, so it is a weak yardstick here. Runs peak at 1684–1703, above v1 Expert (1677) and edition-1 Expert (1664).
- **Expert's rule**: treasure ≈ 0.40 × expected worth + 0.28 × completed-mission rewards + 0.17 × advanced-mission rewards + 0.10 × table coins per gem left × gems − 1 (edition-1 Expert: 0.41, 0.23, 0.22). Investment ≈ 1.03 × bonus − 3 + 0.09 × coins × fraction elapsed (edition 1: 1.5 × bonus − 9 + 0.09 × coins + 0.37 × coins × fraction elapsed). Loan ≈ 0.60 × amount − 1 − 0.15 × cash per gem, slightly less late. Equal reveal weights. No weight at the range edge (edition 1 had two).

| Level | Checkpoint | Rating overall (3 / 4 / 5 p) | 1 vs 3 of level below (3 / 4 / 5 p) | 1 vs 3 v1 Experts (4 p) |
|---|---|---|---|---|
| Easy | seed 1, gen 14 | 1437 (1350 / 1475 / 1438) | | 0.21× |
| Medium | seed 1, gen 23 | 1537 (1453 / 1553 / 1551) | 2.28× / 2.33× / 3.02× | 0.56× |
| Hard | seed 1, gen 140 | 1597 (1616 / 1585 / 1600) | 2.02× / 1.63× / 2.14× | 0.96× |
| Expert | seed 1, gen 500 | 1703 (1722 / 1700 / 1702) | 1.62× / 1.55× / 1.52× | 1.48× |

Win rates, printed cards (`node training/eval/arena.ts <bots> 1000`):

| Table | Edition-1 levels | New levels |
|---|---|---|
| Expert, Hard, Medium, Easy | 64.5 / 19.2 / 15.0 / 1.3% | 56.9 / 23.6 / 12.3 / 7.3% |
| Expert, Medium, Easy | 77.0 / 21.5 / 1.6% | 82.4 / 11.3 / 6.3% |
| Hard, Medium, Easy | 64.9 / 34.3 / 0.9% | 76.7 / 17.4 / 5.9% |
| Expert, Hard, Medium | 68.9 / 20.9 / 10.2% | 64.1 / 27.7 / 8.2% |

Head-to-head, share of fair (3 / 4 / 5 p; 2-vs-2 at 4 p):

| New Expert vs | 1 new among 3 old | 1 old among 3 new | 2 vs 2 |
|---|---|---|---|
| Edition-1 Expert | 1.11× / 1.26× / 1.42× | 0.96× / 0.95× / 0.84× | 1.09× |
| v1 Expert | 1.43× / 1.48× / 1.46× | 0.75× / 0.76× / 0.86× | 1.17× |

**Exploiters** (`GAMES=1000 node training/eval/exploiters.ts expert`): none reaches a fair share vs Experts. Always-bid-5: 0.17–0.29× (vs edition-1 Experts: 0.43–0.56×). Classic bot: 0.26–0.39× (0.42–0.64×). Strongest is edition-1 Expert, up to 0.99× (previously v1 Expert, up to 1.11×). `results/exploiters-expert.txt` uses 300 games, so numbers can be off by ±0.2 (edition-1 Expert exploiting itself: 0.78–1.13×).

## Edition 1 (`benchmarks/edition1.ts`)

Same method on the earlier cards: 3 runs, 31 champions per run, 200,000-game tournament, levels 100 apart on overall rating. Easy/Medium/Hard/Expert = seed 2 gens 0/13/40/900, rated 1360/1468/1555/1657 (v1 Expert 1665). Took a few hundred generations to reach v1 Expert; ended level with a slight edge (2-vs-2 at 4 p: 1.11×). All-levels table: Expert 58%, Hard 22%, Medium 12%, Easy 8%. 1 Expert vs 3 Evo4 (strongest of an independently evolved family): 1.80× fair share, same as v1 Expert.

## Reproduce

```bash
for s in 1 2 3; do node training/train.ts --seed $s --gens 1000; done
```

```bash
node training/levels.ts
```

```bash
GAMES=300 node training/eval/exploiters.ts expert > training/results/exploiters-expert.txt
```

Seeded: same commands, same numbers. Runs go to `training/runs/`. Options (`--pop`, `--games`, `--sigma`, `--hof`, …) are listed at the top of each script.
