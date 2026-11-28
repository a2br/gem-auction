// Helpers and file formats shared by the self-play scripts.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { FEATURES } from '../src/game/bots/policy.ts';
import type { Weights } from '../src/game/bots/policy.ts';

export const RUNS = path.join(import.meta.dirname, 'runs');

/** train.ts options (see the top of that script). */
export interface TrainConfig {
  seed: number; pop: number; gens: number; games: number; elite: number; immigrants: number;
  tournament: number; mutation: number; sigma: number; hof: number; bench: number; workers?: number;
}
export interface Generation {
  gen: number;
  /** The generation's best weight set, one weight per slot of Run.slots. */
  champion: number[];
  fitness: number;
  meanFitness: number;
  /** The champion's wins / fair share against v1 Expert bots (a yardstick, not used for selection). */
  vsV1: number;
  games: number;
  seconds: number;
}
/** A training run file (training/runs/*.json); `name` comes from the file name. */
export interface Run {
  name: string;
  config: TrainConfig;
  /** 'treasure.worth' and so on: the weights of a genome, in order. */
  slots: string[];
  generations: Generation[];
}

/** A flat genome (one weight per slot, in FEATURES order) as the bot's weights. */
export function toWeights(g: number[]): Weights {
  let i = 0;
  const take = (k: keyof typeof FEATURES) => FEATURES[k].map(() => g[i++]);
  return { treasure: take('treasure'), invest: take('invest'), loan: take('loan'), reveal: take('reveal') };
}

/** Every finished or running training run in training/runs, named after its file. */
export function loadRuns(): Run[] {
  return fs.readdirSync(RUNS).filter((f) => /\.json$/.test(f)).sort()
    .map((f) => ({ name: f.replace(/\.json$/, ''), ...JSON.parse(fs.readFileSync(path.join(RUNS, f), 'utf8')) }));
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
