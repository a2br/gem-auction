// Draws the self-play plots into selfplay/results/*.svg from whatever data
// exists: the training runs (selfplay/runs), ratings.json (rate.ts) and
// tiers.json (tiers.ts). Safe to run while training is still going.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { lineChart, smallMultiples, heatmap } from './svg.ts';
import { loadRuns } from './lib.ts';
import type { Point, Series } from './svg.ts';
import { isRatedGenome } from './lib.ts';
import type { Generation, Ratings, Run, Tiers } from './lib.ts';

const OUT = path.join(import.meta.dirname, 'results');
fs.mkdirSync(OUT, { recursive: true });
const write = (name: string, s: string) => { fs.writeFileSync(path.join(OUT, name), s); console.log('wrote', path.join('selfplay/results', name)); };
const readJSON = (f: string) => (fs.existsSync(path.join(OUT, f)) ? JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')) : null);
const RUN_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)'];
const TIER_COLORS = ['var(--o1)', 'var(--o2)', 'var(--o3)', 'var(--o4)'];
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const quantile = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * q; const lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
const smooth = (pts: [number, number][], k: number) => pts.map(([x], i): Point => { const w = pts.slice(Math.max(0, i - k), i + k + 1); return [x, mean(w.map((p) => p[1]))]; });
const genTicks = (max: number) => [0, 1, 3, 10, 30, 100, 300].filter((t) => t <= max);

function training(runs: Run[]) {
  const maxGen = Math.max(...runs.map((r) => r.generations.length - 1));
  const series = runs.map((r, i) => {
    const raw = r.generations.map((g): [number, number] => [g.gen, (g.bench[3].win + g.bench[4].win + g.bench[5].win) / 3]);
    return { name: `Run ${i + 1}`, color: RUN_COLORS[i], faint: raw, points: smooth(raw, 4) };
  });
  write('training.svg', lineChart({
    title: 'Self-play champions against the old hand-tuned bot',
    sub: 'Each generation’s best genome plays 300 games against old bots only (1 vs 2, 3 or 4).',
    x: { type: 'log1p', domain: [0, maxGen], ticks: genTicks(maxGen), label: 'Generation (log scale)' },
    y: { domain: [0, 3], ticks: [0, 0.5, 1, 1.5, 2, 2.5, 3], fmt: (v) => `${v}×`, label: 'Wins / fair share' },
    refs: [{ y: 1, label: 'old bot’s level' }],
    series,
  }));
}

// Every generation up to 40, then every third (the plots are log-scaled in x).
const thin = (gens: Generation[]) => gens.filter((g, i) => g.gen < 40 || g.gen % 3 === 0 || i === gens.length - 1);

function genes(runs: Run[], file: string, only: string[] | null, title: string) {
  const maxGen = Math.max(...runs.map((r) => r.generations.length - 1));
  const panels = runs[0].genes.map((gd, k): [Run['genes'][number], number] => [gd, k]).filter(([gd]) => !only || only.includes(gd.name)).map(([gd, k]) => {
    const span = gd.hi - gd.lo;
    const ticks = [gd.lo, gd.hi].map((v) => Math.round(v * 100) / 100);
    return {
      title: gd.name,
      y: { domain: [gd.lo - span * 0.04, gd.hi + span * 0.04] as [number, number], ticks },
      series: runs.map((r, i): Series => {
        const gens = thin(r.generations);
        const pts = gens.map((g): Point => [g.gen, quantile(g.genomes.map((x) => x[k]), 0.5)]);
        const band = i === 0 ? gens.map((g): [number, number, number] => { const v = g.genomes.map((x) => x[k]); return [g.gen, quantile(v, 0.25), quantile(v, 0.75)]; }) : null;
        return { name: `Run ${i + 1}`, color: RUN_COLORS[i], points: pts, band };
      }),
    };
  });
  write(file, smallMultiples({
    title,
    sub: 'Population median per generation; band: middle half of run 1. Axis: the gene’s range.',
    legendItems: runs.map((r, i) => ({ name: `Run ${i + 1}`, color: RUN_COLORS[i] })),
    x: { type: 'log1p', domain: [0, maxGen], ticks: [0, 10, 100].filter((t) => t <= maxGen), label: 'Generation (log scale)' },
    cols: 4, pw: 158, ph: 112,
    panels,
  }));
}

function ladder(ratings: Ratings, tiers: Tiers | null) {
  const es = ratings.entrants;
  const champs = es.filter(isRatedGenome).filter((e) => e.group === 'champion');
  const runNames = [...new Set(champs.map((e) => e.run))];
  const maxGen = Math.max(...champs.map((e) => e.gen));
  const lo = Math.floor(Math.min(...es.filter((e) => e.label !== 'Passive').map((e) => e.elo)) / 100) * 100 - 50;
  const hi = Math.ceil(Math.max(...es.map((e) => e.elo)) / 100) * 100 + 50;
  const ticks = [];
  for (let t = Math.ceil(lo / 200) * 200; t <= hi; t += 200) ticks.push(t);
  const series = runNames.map((rn, i): Series => ({
    name: `Run ${i + 1}`, color: RUN_COLORS[i], dots: true,
    points: champs.filter((e) => e.run === rn).map((e): Point => [e.gen, e.elo, `Run ${i + 1}, generation ${e.gen} champion: ${Math.round(e.elo)}`]),
  }));
  series.forEach((s) => { s.faint = s.points.map(([x, y]) => [x, y]); });
  const untrained = es.filter(isRatedGenome).filter((e) => e.group === 'random');
  series.push({
    name: 'Untrained (random genomes)', color: 'var(--muted)', dots: true, r: 3.5, legend: 'dot',
    points: untrained.map((e): Point => [0, e.elo, `Run ${runNames.indexOf(e.run) + 1}, an untrained genome (${e.label.replace(/^.* gen 0 /, '')} of generation 0): ${Math.round(e.elo)}`]),
  });
  const refs = es.filter((e) => e.group === 'baseline').map((e) => ({ y: e.elo, label: `${e.label} ${Math.round(e.elo)}${e.elo < lo ? ' ↓' : ''}` }));
  const tierTip = (t: Tiers['tiers'][number]) => `${t.name}: ${/ gen 0 /.test(t.label) ? 'an untrained random genome' : `run ${runNames.indexOf(t.run) + 1}, generation ${t.gen} champion`}, rating ${Math.round(t.elo)}`;
  const marks = tiers ? tiers.tiers.map((t) => ({ x: t.gen, y: t.elo, label: t.name, tip: tierTip(t), ...(t.gen < 2 ? { dx: 14, dy: 4, anchor: 'start' } : { dx: -12, dy: -12, anchor: 'end' }) })) : [];
  write('ladder.svg', lineChart({
    title: 'Rating of each run’s champion, generation by generation',
    sub: `Bradley-Terry ratings from ${ratings.games.toLocaleString('en')} mixed games. Old bot = 1500; +200 ≈ 3:1 odds.`,
    h: 440, x: { type: 'log1p', domain: [0, maxGen], ticks: genTicks(maxGen), label: 'Generation (log scale)' },
    y: { domain: [lo, hi], ticks, label: 'Rating' },
    refs, series, marks,
  }));
}

function tierPlots(t: Tiers) {
  const names = t.tiers.map((x) => x.name);
  const opp = t.h2h.cols;
  write('tiers.svg', heatmap({
    title: 'Difficulty levels head to head',
    sub: 'One bot of the row level vs three of the column level. Cell: its wins / fair share.',
    rows: names, cols: opp, cells: t.h2h.matrix,
    rowLabel: 'One bot of', colLabel: 'against three of',
    domain: [0, 1, 3], fmt: (v) => `${v.toFixed(2)}×`,
    tip: (r, c, v) => `${r} vs three ${c}: wins ${v.toFixed(2)}× its fair share`,
    note: 'Blue: wins more than its share; red: less. 1.00× = a fair 25%.',
  }));
  const series = names.map((n, i) => ({
    name: n, color: TIER_COLORS[i],
    points: t.behaviour[n].map((b): Point => [b.t, b.share]),
  }));
  write('behaviour.svg', lineChart({
    title: 'What each level pays for treasure as the game goes on',
    sub: 'Median bid as a share of the lot’s expected worth (4-player tables, one bot of each level).',
    x: { domain: [0, 1], ticks: [0, 0.25, 0.5, 0.75, 1], fmt: (v) => `${Math.round(v * 100)}%`, label: 'Gems already sold' },
    y: { domain: [0, 0.8], ticks: [0, 0.2, 0.4, 0.6, 0.8], fmt: (v) => `${Math.round(v * 100)}%`, label: 'Bid / worth' },
    series,
  }));
}

const runs = loadRuns();
const KEY_GENES = ['deny', 'budgetMine', 'snipe', 'ceiling', 'jitter', 'loanNeed', 'revRival', 'revOffer'];
if (runs.length) {
  training(runs);
  genes(runs, 'genes.svg', null, 'How every gene evolved');
  genes(runs, 'genes-key.svg', KEY_GENES, 'How the key genes evolved');
}
const ratings: Ratings | null = readJSON('ratings.json');
const tiers: Tiers | null = readJSON('tiers.json');
if (ratings) ladder(ratings, tiers);
if (tiers) tierPlots(tiers);
