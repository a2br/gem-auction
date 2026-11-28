// Rates snapshots of the training runs against each other and the baselines.
// Entrants meet at random tables of 3 to 5; every pair of seats at a table
// counts as one comparison (higher total wins, equal totals tie) and a
// Bradley-Terry model turns those into Elo-style ratings, with the old
// hand-tuned bot fixed at 1500.
//
//   node selfplay/rate.ts [--games 200000]   -> selfplay/results/ratings.json

import * as fs from 'node:fs';
import * as path from 'node:path';
import { Pool } from './pool.ts';
import { makeRng } from '../src/engine.ts';
import { genomeAt, loadRuns, bradleyTerry } from './lib.ts';
import type { AgentSpec } from './agents.ts';
import type { Job } from './pool.ts';
import type { RatedEntrant } from './lib.ts';

type Entrant = Pick<RatedEntrant, 'label' | 'group' | 'run' | 'gen' | 'genes'> & { spec: AgentSpec };

const arg = (name: string, def: string | number) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const GAMES = +arg('games', 200000);
const OUT = path.join(import.meta.dirname, 'results', 'ratings.json');
const SNAPSHOTS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 13, 16, 20, 25, 30, 40, 50, 65, 80, 100, 130, 160, 200, 250, 300, 350, 399];

async function main() {
  const runs = loadRuns();
  const entrants: Entrant[] = [
    { label: 'Passive', group: 'baseline', spec: { kind: 'passive' } },
    { label: 'Random', group: 'baseline', spec: { kind: 'random' } },
    { label: 'Fixed 3', group: 'baseline', spec: { kind: 'fixed3' } },
    { label: 'Greedy', group: 'baseline', spec: { kind: 'greedy' } },
    { label: 'Old bot', group: 'baseline', spec: { kind: 'classic' } },
  ];
  for (const run of runs) {
    // Untrained genomes: the random gen-0 genomes at the lower quartile, median
    // and upper quartile of fitness.
    const g0 = run.generations[0];
    const order = g0.fitness.map((f, i) => [f, i]).sort((a, b) => a[0] - b[0]);
    for (const [q, name] of [[0.25, 'lower quartile'], [0.5, 'median'], [0.75, 'upper quartile']] as const) {
      const i = order[Math.floor((order.length - 1) * q)][1];
      const genes = genomeAt(run, 0, i);
      entrants.push({ label: `${run.name} gen 0 ${name}`, group: 'random', run: run.name, gen: 0, genes, spec: { kind: 'genes', genes } });
    }
    for (const gen of SNAPSHOTS) {
      if (gen >= run.generations.length) continue;
      const g = run.generations[gen];
      const genes = genomeAt(run, gen, g.champion);
      entrants.push({ label: `${run.name} gen ${gen}`, group: 'champion', run: run.name, gen, genes, spec: { kind: 'genes', genes } });
    }
  }

  const rng = makeRng(424242);
  const pick = (n: number) => Math.floor(rng() * n);
  const jobs: Job[] = [];
  for (let k = 0; k < GAMES; k++) {
    const n = 3 + pick(3);
    const seats: number[] = [];
    while (seats.length < n) { const e = pick(entrants.length); if (!seats.includes(e)) seats.push(e); }
    jobs.push({ seats, seed: pick(2 ** 31), chart: 'ABCDE'[pick(5)] });
  }
  const pool = new Pool();
  const t0 = Date.now();
  const results = await pool.run(entrants.map((e) => e.spec), jobs);
  pool.close();
  console.log(`${GAMES} games in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  const m = entrants.length;
  const wins = Array.from({ length: m }, () => new Float64Array(m));
  const winShare = new Float64Array(m), played = new Float64Array(m);
  results.forEach((totals, j) => {
    const seats = jobs[j].seats, n = totals.length, best = Math.max(...totals);
    const k = totals.filter((t) => t === best).length;
    seats.forEach((a, s) => {
      played[a] += 1;
      if (totals[s] === best) winShare[a] += n / k;
      seats.forEach((b, u) => {
        if (u === s) return;
        wins[a][b] += totals[s] > totals[u] ? 1 : totals[s] === totals[u] ? 0.5 : 0;
      });
    });
  });
  const elo = bradleyTerry(wins, entrants.findIndex((e) => e.label === 'Old bot'), 1500);
  const out = entrants.map((e, i): RatedEntrant => ({
    label: e.label, group: e.group, run: e.run, gen: e.gen, genes: e.genes,
    elo: Math.round(elo[i] * 10) / 10, games: played[i], winRatio: Math.round((winShare[i] / played[i]) * 1000) / 1000,
  }));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ games: GAMES, entrants: out }, null, 1));
  for (const e of [...out].sort((a, b) => b.elo - a.elo)) console.log(e.elo.toFixed(0).padStart(5), e.winRatio.toFixed(2), e.label);
}

main().catch((e) => { console.error(e); process.exit(1); });
