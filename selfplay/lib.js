'use strict';
// Helpers shared by the self-play scripts.

const fs = require('fs');
const path = require('path');

const RUNS = path.join(__dirname, 'runs');

/** Every finished or running training run in selfplay/runs, named after its file. */
function loadRuns() {
  return fs.readdirSync(RUNS).filter((f) => /\.json$/.test(f)).sort()
    .map((f) => ({ name: f.replace(/\.json$/, ''), ...JSON.parse(fs.readFileSync(path.join(RUNS, f), 'utf8')) }));
}

/** Genome i of generation gen, as { gene: value }. */
function genomeAt(run, gen, i) {
  const g = run.generations[gen].genomes[i];
  return Object.fromEntries(run.genes.map((x, k) => [x.name, g[k]]));
}

/**
 * Bradley-Terry strengths from a matrix of pairwise wins (ties counted as half
 * a win each way), by Hunter's MM algorithm. Returned on the Elo scale
 * (400 points = 10:1 odds), with entrant `anchor` at `at`.
 */
function bradleyTerry(wins, anchor, at, iters = 2000) {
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

module.exports = { loadRuns, genomeAt, bradleyTerry, RUNS };
