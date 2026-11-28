// Picks the difficulty levels from the rated snapshots (ratings.json), checks
// them against each other and the old bot, and writes src/bots/levels.ts.
//
//   node selfplay/tiers.ts   -> src/bots/levels.ts, selfplay/results/tiers.json
//
// Expert is the best-rated genome. Each easier level is the genome (a
// generation's champion, or an untrained random one) rated closest to STEP
// points below the level above it. 100 points is about 64:36 odds that one
// finishes ahead of the other.

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as E from '../src/engine.ts';
import * as policy from '../src/bots/policy.ts';
import { Pool } from './pool.ts';
import { winShare } from './agents.ts';
import type { OwnPlayerView } from '../src/types.ts';
import type { AgentSpec } from './agents.ts';
import type { Job } from './pool.ts';
import { isRatedGenome } from './lib.ts';
import type { RatedEntrant, Ratings, Tier, Tiers } from './lib.ts';

type Genes = Record<string, number>;

const arg = (name: string, def: string | number) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const STEP = +arg('step', 100);
const H2H = +arg('games', 4000); // games per head-to-head cell
const RESULTS = path.join(import.meta.dirname, 'results');
const LEVELS = [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard'], ['expert', 'Expert']];
const r3 = (x: number) => Math.round(x * 1000) / 1000;

function pick(entrants: RatedEntrant[]): Omit<Tier, 'vsOld'>[] {
  const pool = entrants.filter(isRatedGenome);
  const champs = pool.filter((e) => e.group === 'champion');
  const chosen = [champs.reduce((a, b) => (b.elo > a.elo ? b : a))];
  while (chosen.length < LEVELS.length) {
    const target = chosen[0].elo - STEP;
    const below = pool.filter((e) => e.elo < chosen[0].elo - STEP / 2);
    chosen.unshift(below.reduce((a, b) => (Math.abs(b.elo - target) < Math.abs(a.elo - target) ? b : a)));
  }
  return chosen.map((e, i) => ({ key: LEVELS[i][0], name: LEVELS[i][1], label: e.label, run: e.run, gen: e.gen, elo: e.elo, genes: e.genes }));
}

async function main() {
  const ratings: Ratings = JSON.parse(fs.readFileSync(path.join(RESULTS, 'ratings.json'), 'utf8'));
  const tiers = pick(ratings.entrants);
  const agents: AgentSpec[] = [...tiers.map((t) => ({ kind: 'genes', genes: t.genes })), { kind: 'classic' }];
  const colNames = [...tiers.map((t) => t.name), 'Old bot'];
  const rng = E.makeRng(99);
  const seed = () => Math.floor(rng() * 2 ** 31);
  const pool = new Pool();

  // 1. One bot of level r against three of level c, at a 4-player table.
  const jobs: (Job & { r: number; c: number; mine: number })[] = [];
  tiers.forEach((_, r) => colNames.forEach((__, c) => {
    for (let k = 0; k < H2H; k++) {
      const seats = Array(4).fill(c); seats[k % 4] = r;
      jobs.push({ seats, seed: seed(), chart: 'ABCDE'[k % 5], r, c, mine: k % 4 });
    }
  }));
  const res = await pool.run(agents, jobs);
  const matrix = tiers.map(() => colNames.map(() => 0));
  res.forEach((totals, j) => { const { r, c, mine } = jobs[j]; matrix[r][c] += (winShare(totals)[mine] * 4) / H2H; });

  // 2. Each level alone against the old bot, at 3, 4 and 5 players.
  const vsOld: Record<string, Record<number, number>> = {};
  const oldJobs: (Job & { r: number; n: number; mine: number })[] = [];
  tiers.forEach((_, r) => [3, 4, 5].forEach((n) => {
    for (let k = 0; k < H2H / 2; k++) {
      const seats = Array(n).fill(tiers.length); seats[k % n] = r;
      oldJobs.push({ seats, seed: seed(), chart: 'ABCDE'[k % 5], r, n, mine: k % n });
    }
  }));
  const oldRes = await pool.run(agents, oldJobs);
  oldRes.forEach((totals, j) => {
    const { r, n, mine } = oldJobs[j];
    const t = (vsOld[tiers[r].name] ||= { 3: 0, 4: 0, 5: 0 });
    t[n] += (winShare(totals)[mine] * n) / (H2H / 2);
  });
  pool.close();

  // 3. Behaviour: bids on treasure as a share of the lot's worth, at tables with one bot of each level.
  const samples: Record<string, [number, number][]> = Object.fromEntries(tiers.map((t) => [t.name, []]));
  const stats = tiers.map(() => ({ treasures: 0, coins: 0, spent: 0, win: 0, games: 0 }));
  const P = tiers.map((t) => policy.normalize(t.genes));
  const counted = new WeakSet<object>(); // auctions already added up
  for (let g = 0; g < 3000; g++) {
    const order = [0, 1, 2, 3].sort(() => rng() - 0.5);
    const s = E.createGame(order.map((i) => ({ id: 'p' + i, name: '' })), { seed: seed(), chart: 'ABCDE'[g % 5] });
    const brng = E.makeRng(seed());
    while (!s.result) {
      const id = E.waitingOn(s)[0];
      const tier = +id.slice(1);
      const a = policy.decide(E.viewFor(s, id), brng, P[tier]);
      if (a && a.type === 'bid') {
        const v = E.viewFor(s, id);
        const lot = v.lot;
        const me = v.players.find((p): p is OwnPlayerView => p.id === id && p.hand !== null);
        if (lot && lot.kind === 'treasure' && me) {
          const est = policy.expectedValues(v, me);
          const worth = v.gemOffer.filter((gm) => gm !== null).slice(0, lot.effectiveGems).reduce((x, gm) => x + est[gm], 0);
          const start = 30 - 4 * 4;
          if (worth > 0) samples[tiers[tier].name].push([1 - v.gemsLeft / start, a.amount / worth]);
        }
      }
      E.applyAction(s, id, a);
      const la = s.lastAuction;
      if (la && la.lot.kind === 'treasure' && !counted.has(la)) {
        counted.add(la);
        stats[+la.winner.slice(1)].treasures += 1;
        stats[+la.winner.slice(1)].spent += la.bid;
      }
    }
    const ws = winShare(s.result.scores.map((x) => x.total));
    s.result.scores.forEach((x, i) => { const st = stats[+x.id.slice(1)]; st.coins += x.coins; st.win += ws[i] * 4; st.games += 1; });
  }
  const style = Object.fromEntries(tiers.map((t, i) => {
    const st = stats[i];
    return [t.name, { treasuresWon: r3(st.treasures / st.games), coinsLeft: r3(st.coins / st.games), spentOnTreasure: r3(st.spent / st.games), winRatio: r3(st.win / st.games) }];
  }));
  const BINS = 7;
  const behaviour: Tiers['behaviour'] = {};
  for (const [name, xs] of Object.entries(samples)) {
    behaviour[name] = [];
    for (let b = 0; b < BINS; b++) {
      const lo = b / BINS, hi = (b + 1) / BINS;
      const v = xs.filter(([t]) => t >= lo && t < hi).map((x) => x[1]).sort((a, c) => a - c);
      if (v.length) behaviour[name].push({ t: r3((lo + hi) / 2), share: r3(v[Math.floor(v.length / 2)]), n: v.length });
    }
  }

  const out: Tiers = {
    step: STEP,
    tiers: tiers.map((t) => ({ ...t, vsOld: Object.fromEntries(Object.entries(vsOld[t.name]).map(([n, x]) => [n, r3(x)])) })),
    h2h: { cols: colNames, matrix: matrix.map((row) => row.map(r3)), games: H2H },
    behaviour,
    style, // per game at a 4-player table with one bot of each level
  };
  fs.writeFileSync(path.join(RESULTS, 'tiers.json'), JSON.stringify(out, null, 1));

  const genes = (g: Genes) => Object.fromEntries(policy.GENE_NAMES.map((n) => [n, Math.round(g[n] * 1000) / 1000]));
  const src = `// Difficulty levels: genomes picked from self-play training by selfplay/tiers.ts.
// Generated file; rerun that script instead of editing by hand.
// rating: Bradley-Terry rating against the other snapshots (the old hand-tuned bot = 1500).

import type { Level } from './policy.ts';

export const LEVELS: Record<string, Level> = ${JSON.stringify(Object.fromEntries(out.tiers.map((t) => [t.key, {
    name: t.name, rating: Math.round(t.elo), from: `${t.run}, generation ${t.gen}`, genes: genes(t.genes),
  }])), null, 2).replace(/"(\w+)":/g, '$1:').replace(/"/g, '\'')};
`;
  fs.writeFileSync(path.join(import.meta.dirname, '..', 'src', 'bots', 'levels.ts'), src);
  for (const t of out.tiers) console.log(t.name.padEnd(7), Math.round(t.elo), t.label, 'vs old bot', JSON.stringify(t.vsOld), JSON.stringify(style[t.name]));
  console.log('head to head (row alone vs 3x column):');
  console.log('        ' + colNames.map((c) => c.padStart(8)).join(''));
  out.h2h.matrix.forEach((row, i) => console.log(tiers[i].name.padEnd(8) + row.map((x) => x.toFixed(2).padStart(8)).join('')));
}

main().catch((e) => { console.error(e); process.exit(1); });
