// Evolves the bot's weights (FEATURES in src/game/bots/policy.ts) with a genetic
// algorithm, by self-play only: weight sets are scored on games against each
// other and against a hall of fame of earlier champions. Every generation's
// champion is saved; those checkpoints become the difficulty levels
// (training/levels.ts). The previous bots never play in training; each champion
// is measured against the v1 Expert afterwards, only to plot progress.
//
//   node training/train.ts --seed 1 [--gens 1000] [--out training/runs/seed1.json]
//
// The run file is rewritten after every generation.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { Pool } from './pool.ts';
import { pairwise, winShare } from './agents.ts';
import { FEATURES, KINDS, RANGE } from '../src/game/bots/policy.ts';
import { makeRng } from '../src/game/engine.ts';
import type { AgentSpec } from './agents.ts';
import type { Job } from './pool.ts';
import { toWeights } from './lib.ts';
import type { Run, TrainConfig } from './lib.ts';

const arg = (name: string, def: string | number) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : def;
};
const CFG: TrainConfig = {
  seed: +arg('seed', 1),
  pop: +arg('pop', 64), // weight sets per generation
  gens: +arg('gens', 1000),
  games: +arg('games', 120), // games each weight set plays per generation
  elite: +arg('elite', 4), // best weight sets copied unchanged
  immigrants: +arg('immigrants', 2), // fresh random weight sets per generation
  tournament: +arg('tournament', 3),
  mutation: +arg('mutation', 0.2), // chance that a weight mutates
  sigma: +arg('sigma', 0.04), // mutation size, as a share of the weight range
  hof: +arg('hof', 0.35), // chance that a table gets one hall-of-fame seat
  bench: +arg('bench', 100), // yardstick games per player count
  workers: +arg('workers', 0) || undefined,
};
const OUT = String(arg('out', path.join(import.meta.dirname, 'runs', `seed${CFG.seed}.json`)));

// A genome is one flat array: the weights of every decision, in FEATURES order.
const SLOTS = KINDS.flatMap((k) => FEATURES[k].map(([name]) => `${k}.${name}`));

const rng = makeRng(CFG.seed * 7919 + 17);
const pick = (n: number) => Math.floor(rng() * n);
const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = pick(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const clamp = (x: number) => Math.min(RANGE, Math.max(-RANGE, x));
const randomGenome = () => SLOTS.map(() => (2 * rng() - 1) * RANGE);
const asSpec = (g: number[]): AgentSpec => ({ kind: 'weights', weights: toWeights(g) });
const newSeed = () => pick(2 ** 31);
const chart = () => 'ABCDE'[pick(5)];

function schedule(popSize: number, hofSize: number) {
  // Each round seats every weight set once, at tables of 3 to 5 in random seat
  // order; a table may give one seat to a hall-of-fame champion.
  const jobs: Job[] = [];
  for (let r = 0; r < CFG.games; r++) {
    const order = shuffle([...Array(popSize).keys()]);
    let i = 0;
    while (i < popSize) {
      const n = 3 + pick(3);
      const hof = hofSize && rng() < CFG.hof ? 1 : 0;
      const seats = order.slice(i, i + n - hof);
      i += n - hof;
      while (seats.length < n - hof) seats.push(pick(popSize)); // last table: borrow
      if (hof) seats.push(popSize + pick(hofSize));
      jobs.push({ seats: shuffle(seats), seed: newSeed(), chart: chart() });
    }
  }
  return jobs;
}

function evolve(pop: number[][], fitness: number[]) {
  const ranked = [...pop.keys()].sort((a, b) => fitness[b] - fitness[a]);
  const next = ranked.slice(0, CFG.elite).map((i) => pop[i].slice());
  for (let k = 0; k < CFG.immigrants; k++) next.push(randomGenome());
  const select = () => {
    let best = pick(pop.length);
    for (let k = 1; k < CFG.tournament; k++) { const c = pick(pop.length); if (fitness[c] > fitness[best]) best = c; }
    return pop[best];
  };
  while (next.length < pop.length) {
    const a = select(), b = select();
    next.push(a.map((x, k) => {
      let y = rng() < 0.5 ? x : b[k]; // uniform crossover
      if (rng() < CFG.mutation) y += gauss() * CFG.sigma * 2 * RANGE;
      return clamp(y);
    }));
  }
  return next;
}

async function main() {
  const pool = new Pool(CFG.workers);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  let pop = Array.from({ length: CFG.pop }, randomGenome);
  const hof: number[][] = [];
  const run: Omit<Run, 'name'> = { config: CFG, slots: SLOTS, generations: [] };
  const t0 = Date.now();

  for (let gen = 0; gen < CFG.gens; gen++) {
    // 1. Self-play: every weight set plays CFG.games games.
    const jobs = schedule(pop.length, hof.length);
    const results = await pool.run([...pop, ...hof].map(asSpec), jobs);
    const sum = new Float64Array(pop.length), cnt = new Float64Array(pop.length);
    results.forEach((totals, j) => {
      const pw = pairwise(totals);
      jobs[j].seats.forEach((a, s) => { if (a < pop.length) { sum[a] += pw[s]; cnt[a] += 1; } });
    });
    const fitness = [...sum].map((x, i) => x / cnt[i]);
    const champ = fitness.indexOf(Math.max(...fitness));

    // 2. Yardstick only (not used for selection): champion vs v1 Expert bots.
    const benchJobs: (Job & { mine: number })[] = [];
    for (const n of [3, 4, 5]) for (let k = 0; k < CFG.bench; k++) {
      const seats = Array(n).fill(1); seats[k % n] = 0;
      benchJobs.push({ seats, seed: newSeed(), chart: chart(), mine: k % n });
    }
    const benchRes = await pool.run([asSpec(pop[champ]), { kind: 'v1', level: 'expert' }], benchJobs);
    let bench = 0;
    benchRes.forEach((totals, j) => { bench += winShare(totals)[benchJobs[j].mine] * totals.length; });
    bench /= benchJobs.length;

    run.generations.push({
      gen,
      champion: pop[champ].map(r4),
      fitness: r4(fitness[champ]),
      meanFitness: r4(fitness.reduce((a, b) => a + b, 0) / fitness.length),
      vsV1: r4(bench),
      games: jobs.length,
      seconds: r4((Date.now() - t0) / 1000),
    });
    fs.writeFileSync(OUT, JSON.stringify(run));
    console.log(`gen ${String(gen).padStart(3)}  best ${fitness[champ].toFixed(3)}  vs v1 Expert: ${bench.toFixed(2)}x fair share  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

    hof.push(pop[champ].slice());
    pop = evolve(pop, fitness);
  }
  pool.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
