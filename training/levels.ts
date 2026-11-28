// Turns training checkpoints into difficulty levels.
//
// 1. Rating: champions from many generations of every run, the old hand-tuned
//    bot, the four v1 levels and the four edition-1 levels (benchmarks/edition1.ts) meet
//    at random tables of 3 to 5. Every pair of seats at a table is one
//    comparison (higher total wins, equal totals tie); a Bradley-Terry model
//    turns them into ratings, the old bot fixed at 1500 (+100 ≈ 64% to finish
//    ahead of the other): one rating from all tables, and one from the tables
//    of each size.
// 2. Picking: Expert is the best-rated checkpoint. Hard, Medium and Easy are
//    earlier checkpoints of the same run, each the one closest to 100 points
//    below the level above it at 3, 4 and 5 players: the one whose largest
//    miss of the three is smallest. (A checkpoint can be much stronger at one
//    table size than at the others; picked on the overall rating alone, a
//    level could beat the level above it at 3 players.)
// 3. Checking: each level against three of the level below, and one bot of
//    each level against v1 Expert bots, at 3, 4 and 5 players; then Expert
//    against v1 Expert and against edition-1 Expert: one among three of the
//    other, both ways, and two each at 4-player tables.
//
//   node training/levels.ts [--games 600000]
//     -> src/game/bots/levels.ts, training/results/levels.json

import * as fs from 'node:fs';
import * as path from 'node:path';
import { Pool } from './pool.ts';
import { winShare } from './agents.ts';
import { bradleyTerry, loadRuns, toWeights } from './lib.ts';
import { KINDS } from '../src/game/bots/policy.ts';
import { makeRng } from '../src/game/engine.ts';
import type { Weights } from '../src/game/bots/policy.ts';
import type { AgentSpec } from './agents.ts';
import type { Job } from './pool.ts';

const arg = (name: string, def: number) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : def; };
const GAMES = arg('games', 600000);
const CHECK = arg('check', 2400); // games per player count in each check
const GAP = 100;
const SIZES = [3, 4, 5] as const;
// Checkpoints rated from each run: every generation up to 40, where the easier
// levels come from and strength still jumps from one generation to the next,
// then fewer and fewer (and the last).
const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const SNAPSHOTS = [...range(0, 40, 1), ...range(45, 100, 5), ...range(120, 200, 20), ...range(300, 900, 100)];
const ORDER = ['easy', 'medium', 'hard', 'expert'] as const;
const NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };
const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

interface Entrant { label: string; group: 'benchmark' | 'checkpoint'; spec: AgentSpec; run?: string; gen?: number; weights?: Weights; rating: number; bySize: number[] }
type Checkpoint = Entrant & { run: string; gen: number; weights: Weights };
const isCheckpoint = (e: Entrant): e is Checkpoint => e.group === 'checkpoint' && e.run !== undefined && e.gen !== undefined && e.weights !== undefined;

async function oneVsRest(pool: Pool, a: AgentSpec, b: AgentSpec, seed: number) {
  // One bot of spec a against bots of spec b; a's wins / fair share per player count.
  const rng = makeRng(seed);
  const out: Record<number, number> = {};
  for (const n of [3, 4, 5]) {
    const jobs: (Job & { mine: number })[] = [];
    for (let k = 0; k < CHECK; k++) {
      const seats = Array(n).fill(1); seats[k % n] = 0;
      jobs.push({ seats, seed: Math.floor(rng() * 2 ** 31), chart: 'ABCDE'[k % 5], mine: k % n });
    }
    const res = await pool.run([a, b], jobs);
    out[n] = r3(res.reduce((acc, t, j) => acc + winShare(t)[jobs[j].mine] * n, 0) / CHECK);
  }
  return out;
}

async function twoEach(pool: Pool, a: AgentSpec, b: AgentSpec, seed: number) {
  // Two bots of spec a and two of spec b at 4-player tables, every seating in
  // turn; a's wins per seat / fair share.
  const rng = makeRng(seed);
  const seatings = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
  const jobs: (Job & { mine: number[] })[] = [];
  for (let k = 0; k < CHECK; k++) {
    const mine = seatings[k % seatings.length];
    jobs.push({ seats: [0, 1, 2, 3].map((i) => (mine.includes(i) ? 0 : 1)), seed: Math.floor(rng() * 2 ** 31), chart: 'ABCDE'[k % 5], mine });
  }
  const res = await pool.run([a, b], jobs);
  return r3(res.reduce((acc, t, j) => acc + jobs[j].mine.reduce((sum, i) => sum + winShare(t)[i], 0) * 2, 0) / CHECK);
}

async function main() {
  const runs = loadRuns();
  if (!runs.length) throw new Error('no runs in training/runs: run training/train.ts first');
  const entrants: Entrant[] = [
    { label: 'Old hand-tuned bot', group: 'benchmark', spec: { kind: 'classic' }, rating: 0, bySize: [] },
    ...ORDER.map((l): Entrant => ({ label: `v1 ${NAMES[l]}`, group: 'benchmark', spec: { kind: 'v1', level: l }, rating: 0, bySize: [] })),
    ...ORDER.map((l): Entrant => ({ label: `Edition-1 ${NAMES[l]}`, group: 'benchmark', spec: { kind: 'edition1', level: l }, rating: 0, bySize: [] })),
  ];
  for (const run of runs) {
    const last = run.generations.length - 1;
    for (const gen of [...new Set([...SNAPSHOTS.filter((g) => g < last), last])]) {
      const weights = toWeights(run.generations[gen].champion);
      entrants.push({ label: `${run.name} gen ${gen}`, group: 'checkpoint', run: run.name, gen, weights, spec: { kind: 'weights', weights }, rating: 0, bySize: [] });
    }
  }

  // 1. Rating tournament.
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
  const matrix = () => entrants.map(() => new Float64Array(entrants.length));
  const wins = matrix();
  const winsBySize = SIZES.map(matrix);
  results.forEach((totals, j) => {
    const seats = jobs[j].seats;
    const bySize = winsBySize[SIZES.indexOf(seats.length as (typeof SIZES)[number])];
    seats.forEach((a, s) => seats.forEach((b, u) => {
      if (u === s) return;
      const w = totals[s] > totals[u] ? 1 : totals[s] === totals[u] ? 0.5 : 0;
      wins[a][b] += w;
      bySize[a][b] += w;
    }));
  });
  const elo = bradleyTerry(wins, 0, 1500);
  const eloBySize = winsBySize.map((w) => bradleyTerry(w, 0, 1500));
  entrants.forEach((e, i) => { e.rating = r1(elo[i]); e.bySize = eloBySize.map((r) => r1(r[i])); });
  console.log(`${GAMES} rating games in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  // 2. Levels: the best checkpoint, then earlier checkpoints of its run.
  const checkpoints = entrants.filter(isCheckpoint);
  const expert = checkpoints.reduce((a, b) => (b.rating > a.rating ? b : a));
  const picked: Record<(typeof ORDER)[number], Checkpoint> = { easy: expert, medium: expert, hard: expert, expert };
  let above = expert;
  for (const level of ['hard', 'medium', 'easy'] as const) {
    const ref = above;
    const miss = (e: Entrant) => Math.max(...SIZES.map((_, k) => Math.abs(e.bySize[k] - (ref.bySize[k] - GAP))));
    const earlier = checkpoints.filter((e) => e.run === expert.run && e.gen < above.gen);
    if (!earlier.length) throw new Error(`no checkpoint earlier than ${above.label} for ${level}`);
    above = earlier.reduce((a, b) => (miss(b) < miss(a) ? b : a));
    picked[level] = above;
  }

  // 3. Checks.
  const checks: Record<string, Record<number, number>> = {};
  for (let i = 1; i < ORDER.length; i++) {
    checks[`${ORDER[i]} vs ${ORDER[i - 1]}`] = await oneVsRest(pool, picked[ORDER[i]].spec, picked[ORDER[i - 1]].spec, 1000 + i);
  }
  for (const l of ORDER) checks[`${l} vs v1 expert`] = await oneVsRest(pool, picked[l].spec, { kind: 'v1', level: 'expert' }, 2000);
  checks['v1 expert vs expert'] = await oneVsRest(pool, { kind: 'v1', level: 'expert' }, picked.expert.spec, 3000);
  checks['expert and v1 expert, two each'] = { 4: await twoEach(pool, picked.expert.spec, { kind: 'v1', level: 'expert' }, 4000) };
  const ed1: AgentSpec = { kind: 'edition1', level: 'expert' };
  checks['expert vs edition-1 expert'] = await oneVsRest(pool, picked.expert.spec, ed1, 5000);
  checks['edition-1 expert vs expert'] = await oneVsRest(pool, ed1, picked.expert.spec, 6000);
  checks['expert and edition-1 expert, two each'] = { 4: await twoEach(pool, picked.expert.spec, ed1, 7000) };
  pool.close();

  // Write the levels and the results.
  const lines = [
    '// Difficulty levels: checkpoints of one self-play run, picked by training/levels.ts.',
    '// Generated file; rerun that script instead of editing by hand.',
    '// rating: Bradley-Terry rating among checkpoints and benchmarks (old hand-tuned bot = 1500).',
    '// weights: one per feature in src/game/bots/policy.ts FEATURES, in order.',
    '',
    "import type { Level } from './policy.ts';",
    '',
    'export const LEVELS: Record<string, Level> = {',
  ];
  for (const l of ORDER) {
    const e = picked[l];
    lines.push(`  ${l}: {`, `    name: '${NAMES[l]}',`, `    rating: ${Math.round(e.rating)},`, `    from: '${e.run}, generation ${e.gen}',`, '    weights: {');
    for (const k of KINDS) lines.push(`      ${k}: [${e.weights[k].map((x) => x.toFixed(4)).join(', ')}],`);
    lines.push('    },', '  },');
  }
  lines.push('};', '');
  fs.writeFileSync(path.join(import.meta.dirname, '..', 'src', 'game', 'bots', 'levels.ts'), lines.join('\n'));
  fs.mkdirSync(path.join(import.meta.dirname, 'results'), { recursive: true });
  const summary = {
    games: GAMES,
    levels: Object.fromEntries(ORDER.map((l) => [l, { label: picked[l].label, rating: picked[l].rating, bySize: picked[l].bySize }])),
    checks,
    sizes: SIZES,
    ratings: [...entrants].sort((a, b) => b.rating - a.rating).map(({ label, group, run, gen, rating, bySize }) => ({ label, group, run, gen, rating, bySize })),
  };
  fs.writeFileSync(path.join(import.meta.dirname, 'results', 'levels.json'), JSON.stringify(summary, null, 1) + '\n');
  console.log(`level   checkpoint       rating  at ${SIZES.join(' / ')} players`);
  for (const l of ORDER) console.log(`${NAMES[l].padEnd(7)} ${picked[l].label.padEnd(16)} ${String(picked[l].rating).padEnd(7)} ${picked[l].bySize.join(' / ')}`);
  console.log(JSON.stringify(checks));
  for (const e of entrants.filter((x) => x.group === 'benchmark')) console.log(`${e.label.padEnd(20)} ${String(e.rating).padEnd(7)} ${e.bySize.join(' / ')}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
