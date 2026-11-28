// Helpers and file formats shared by the self-play scripts.

import * as fs from 'node:fs';
import * as path from 'node:path';

export const RUNS = path.join(import.meta.dirname, 'runs');

/** train.ts options (see the top of that script). */
export interface TrainConfig {
  seed: number; pop: number; gens: number; games: number; elite: number; immigrants: number;
  tournament: number; mutation: number; sigma: number; hof: number; bench: number; workers?: number;
}
export interface Generation {
  gen: number;
  fitness: number[];
  winRatio: number[];
  /** One array of gene values per genome, in the order of Run.genes. */
  genomes: number[][];
  champion: number;
  /** By player count: the champion against old bots. */
  bench: Record<string, { win: number; pair: number }>;
  games: number;
  seconds: number;
}
/** A training run file (selfplay/runs/*.json); `name` comes from the file name. */
export interface Run {
  name: string;
  config: TrainConfig;
  genes: { name: string; lo: number; hi: number }[];
  generations: Generation[];
}

/** results/ratings.json (rate.ts). */
export interface RatedEntrant {
  label: string;
  group: 'baseline' | 'random' | 'champion';
  run?: string;
  gen?: number;
  genes?: Record<string, number>;
  elo: number;
  games: number;
  winRatio: number;
}
export interface Ratings { games: number; entrants: RatedEntrant[] }
/** A rated genome (a run's champion or an untrained one): it has genes, a run and a generation. */
export type RatedGenome = RatedEntrant & { run: string; gen: number; genes: Record<string, number> };
export const isRatedGenome = (e: RatedEntrant): e is RatedGenome =>
  (e.group === 'champion' || e.group === 'random') && e.run !== undefined && e.gen !== undefined && e.genes !== undefined;

/** results/tiers.json (tiers.ts). */
export interface Tier {
  key: string;
  name: string;
  label: string;
  run: string;
  gen: number;
  elo: number;
  genes: Record<string, number>;
  vsOld: Record<string, number>;
}
export interface Tiers {
  step: number;
  tiers: Tier[];
  h2h: { cols: string[]; matrix: number[][]; games: number };
  behaviour: Record<string, { t: number; share: number; n: number }[]>;
  style: Record<string, { treasuresWon: number; coinsLeft: number; spentOnTreasure: number; winRatio: number }>;
}

/** Every finished or running training run in selfplay/runs, named after its file. */
export function loadRuns(): Run[] {
  return fs.readdirSync(RUNS).filter((f) => /\.json$/.test(f)).sort()
    .map((f) => ({ name: f.replace(/\.json$/, ''), ...JSON.parse(fs.readFileSync(path.join(RUNS, f), 'utf8')) }));
}

/** Genome i of generation gen, as { gene: value }. */
export function genomeAt(run: Run, gen: number, i: number): Record<string, number> {
  const g = run.generations[gen].genomes[i];
  return Object.fromEntries(run.genes.map((x, k) => [x.name, g[k]]));
}

/**
 * Bradley-Terry strengths from a matrix of pairwise wins (ties counted as half
 * a win each way), by Hunter's MM algorithm. Returned on the Elo scale
 * (400 points = 10:1 odds), with entrant `anchor` at `at`.
 */
export function bradleyTerry(wins: Float64Array[], anchor: number, at: number, iters = 2000): number[] {
  const m = wins.length;
  let g = new Float64Array(m).fill(1);
  const W = wins.map((row) => row.reduce((a, b) => a + b, 0));
  for (let it = 0; it < iters; it++) {
    const next = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      let d = 0;
      for (let j = 0; j < m; j++) {
        const nij = wins[i][j] + wins[j][i];
        if (j !== i && nij) d += nij / (g[i] + g[j]);
      }
      next[i] = Math.max(1e-9, W[i] / d);
    }
    const norm = Math.exp(next.reduce((a, x) => a + Math.log(x), 0) / m);
    let change = 0;
    for (let i = 0; i < m; i++) { const x = next[i] / norm; change = Math.max(change, Math.abs(Math.log(x / g[i]))); g[i] = x; }
    g = Float64Array.from(g);
    if (change < 1e-10) break;
  }
  const base = Math.log10(g[anchor]);
  return [...g].map((x) => at + 400 * (Math.log10(x) - base));
}
