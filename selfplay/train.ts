// Evolves bot genomes (see GENES in src/bots/policy.ts) with a genetic algorithm, by
// self-play only: genomes are scored on games against each other and against a
// hall of fame of earlier champions. The old hand-tuned bot never plays in
// training; each generation's champion is measured against it afterwards, only
// to plot progress.
//
//   node selfplay/train.ts --seed 1 --gens 300 --out selfplay/runs/seed1.json
//
// The run file is rewritten after every generation, so plots can be drawn while
// it trains (node selfplay/plot.ts).

import * as fs from 'node:fs';
import * as path from 'node:path';
import { Pool } from './pool.ts';
import { pairwise, winShare } from './agents.ts';
import { GENES } from '../src/bots/policy.ts';
import { makeRng } from '../src/engine.ts';
import type { AgentSpec } from './agents.ts';
import type { Job } from './pool.ts';
import type { Run, TrainConfig } from './lib.ts';

const arg = (name: string, def: string | number) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : def;
};
const CFG: TrainConfig = {
  seed: +arg('seed', 1),
  pop: +arg('pop', 64), // genomes per generation
  gens: +arg('gens', 300),
  games: +arg('games', 120), // games each genome plays per generation
  elite: +arg('elite', 4), // best genomes copied unchanged
  immigrants: +arg('immigrants', 2), // fresh random genomes per generation
  tournament: +arg('tournament', 3),
  mutation: +arg('mutation', 0.2), // chance that a gene mutates
  sigma: +arg('sigma', 0.08), // mutation size, as a share of the gene's range
  hof: +arg('hof', 0.35), // chance that a table gets one hall-of-fame seat
  bench: +arg('bench', 100), // benchmark games per player count
  workers: +arg('workers', 0) || undefined,
};
const OUT = String(arg('out', path.join(import.meta.dirname, 'runs', `seed${CFG.seed}.json`)));

const rng = makeRng(CFG.seed * 7919 + 17);
const pick = (n: number) => Math.floor(rng() * n);
const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = pick(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const randomGenome = () => GENES.map(([, lo, hi]) => lo + rng() * (hi - lo));
const asSpec = (g: number[]): AgentSpec => ({ kind: 'genes', genes: Object.fromEntries(GENES.map(([name], i) => [name, g[i]])) });
const newSeed = () => pick(2 ** 31);
const chart = () => 'ABCDE'[pick(5)];

function schedule(popSize: number, hofSize: number) {
  // Each round seats every genome once, at tables of 3 to 5 in random seat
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
      while (seats.length < n - hof) seats.push(pick(popSize)); // last table: borrow genomes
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
    next.push(GENES.map(([, lo, hi], k) => {
      let x = rng() < 0.5 ? a[k] : b[k]; // uniform crossover
      if (rng() < CFG.mutation) x += gauss() * CFG.sigma * (hi - lo);
      return Math.min(hi, Math.max(lo, x));
    }));
  }
  return next;
}

async function main() {
  const pool = new Pool(CFG.workers);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  let pop = Array.from({ length: CFG.pop }, randomGenome);
  const hof: number[][] = [];
  const run: Omit<Run, 'name'> = { config: CFG, genes: GENES.map(([name, lo, hi]) => ({ name, lo, hi })), generations: [] };
  const t0 = Date.now();

  for (let gen = 0; gen < CFG.gens; gen++) {
    // 1. Self-play: every genome plays CFG.games games.
    const agents = [...pop, ...hof].map(asSpec);
    const jobs = schedule(pop.length, hof.length);
    const results = await pool.run(agents, jobs);
    const sum = new Float64Array(pop.length), wins = new Float64Array(pop.length), cnt = new Float64Array(pop.length);
    results.forEach((totals, j) => {
      const pw = pairwise(totals), ws = winShare(totals), n = totals.length;
      jobs[j].seats.forEach((a, s) => {
        if (a >= pop.length) return; // hall-of-fame seat
        sum[a] += pw[s]; wins[a] += ws[s] * n; cnt[a] += 1;
      });
    });
    const fitness = [...sum].map((x, i) => x / cnt[i]);
    const champ = fitness.indexOf(Math.max(...fitness));

    // 2. Yardstick only (not used for selection): champion vs the old bot.
    const bench: Record<number, { win: number; pair: number }> = { };
    const benchJobs: (Job & { n: number; mine: number })[] = [];
    for (const n of [3, 4, 5]) for (let k = 0; k < CFG.bench; k++) {
      const seats = Array(n).fill(1); seats[k % n] = 0;
      benchJobs.push({ seats, seed: newSeed(), chart: chart(), n, mine: k % n });
    }
    const benchRes = await pool.run([asSpec(pop[champ]), { kind: 'classic' }], benchJobs);
    for (const n of [3, 4, 5]) bench[n] = { win: 0, pair: 0 };
    benchRes.forEach((totals, j) => {
      const { n, mine } = benchJobs[j];
      bench[n].win += winShare(totals)[mine] * n / CFG.bench;
      bench[n].pair += pairwise(totals)[mine] / CFG.bench;
    });

    run.generations.push({
      gen,
      fitness: fitness.map(r4),
      winRatio: [...wins].map((x, i) => r4(x / cnt[i])),
      genomes: pop.map((g) => g.map(r4)),
      champion: champ,
      bench: Object.fromEntries(Object.entries(bench).map(([n, b]) => [n, { win: r4(b.win), pair: r4(b.pair) }])),
      games: jobs.length,
      seconds: r4((Date.now() - t0) / 1000),
    });
    fs.writeFileSync(OUT, JSON.stringify(run));
    const avgWin = (bench[3].win + bench[4].win + bench[5].win) / 3;
    console.log(`gen ${String(gen).padStart(3)}  best ${fitness[champ].toFixed(3)}  vs classic: win ${avgWin.toFixed(2)}x fair share  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

    hof.push(pop[champ].slice());
    pop = evolve(pop, fitness);
  }
  pool.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
