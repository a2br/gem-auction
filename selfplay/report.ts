// Writes selfplay/results/report.html: the self-play experiment as one page,
// with the plots from plot.ts inlined and every table built from the result
// files (runs, ratings.json, tiers.json, exploiters-expert.txt).
//
//   node selfplay/train.ts ... && node selfplay/rate.ts && node selfplay/tiers.ts
//   node selfplay/plot.ts && node scripts/eval-bot.ts expert > selfplay/results/exploiters-expert.txt
//   node selfplay/report.ts

import * as fs from 'node:fs';
import * as path from 'node:path';
import { isRatedGenome, loadRuns } from './lib.ts';
import { GENES } from '../src/bots/policy.ts';
import { esc } from './svg.ts';
import type { Generation, Ratings, Tiers } from './lib.ts';

const R = path.join(import.meta.dirname, 'results');
const read = (f: string) => fs.readFileSync(path.join(R, f), 'utf8');
const runs = loadRuns();
const ratings: Ratings = JSON.parse(read('ratings.json'));
const tiers: Tiers = JSON.parse(read('tiers.json'));
const svg = (f: string) => read(f).replace(/^<svg /, '<svg style="max-width:100%;height:auto" ');

const last = <T>(a: T[]) => a[a.length - 1];
const avgBench = (g: Generation) => (g.bench[3].win + g.bench[4].win + g.bench[5].win) / 3;
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const fx = (x: number, d = 2) => x.toFixed(d);
const totalGames = runs.reduce((a, r) => a + r.generations.reduce((b, g) => b + g.games + 3 * r.config.bench, 0), 0);
const firstWin = runs.map((r) => r.generations.findIndex((g) => avgBench(g) > 1));
const plateau = runs.map((r) => { const t = r.generations.slice(-100).map(avgBench); return t.reduce((a, b) => a + b) / t.length; });
const seconds = runs.map((r) => last(r.generations).seconds);
const cfg = runs[0].config;
const T = Object.fromEntries(tiers.tiers.map((t) => [t.key, t]));
const runNo = (name: string) => runs.findIndex((r) => r.name === name) + 1;
const fromText = (t: Tiers['tiers'][number]) => (/ gen 0 (lower|median|upper)/.test(t.label) ? `an untrained random genome (run ${runNo(t.run)})` : `run ${runNo(t.run)}, generation ${t.gen} champion`);
const odds = (d: number) => Math.round(100 / (1 + 10 ** (-d / 400)));
const beh = (k: string, i: number) => Math.round(tiers.behaviour[T[k].name][i].share * 100);
const lastBin = (k: string) => tiers.behaviour[T[k].name].length - 1;
const h2h = (r: number, c: number) => tiers.h2h.matrix[r][c];

const st = (k: string) => tiers.style[T[k].name];
const STYLE: Record<string, string> = {
  easy: `Timid and noisy: bids ${beh('easy', 0)}–${beh('easy', 2)}% of a lot's worth, wins ${fx(st('easy').treasuresWon, 1)} treasure auctions a game and ends with ${Math.round(st('easy').coinsLeft)} coins unspent.`,
  medium: `Spends early: ${beh('medium', 0)}% of worth at the start, ${beh('medium', lastBin('medium'))}% by the end, finishing with ${fx(st('medium').coinsLeft, 1)} coins: out of money when gems get cheap.`,
  hard: `Paces its money: ${beh('hard', 0)}% of worth early, ${beh('hard', lastBin('hard'))}% at the very end, ${Math.round(st('hard').coinsLeft)} coins left. Beats the old bot hardest of all levels.`,
  expert: `Paces like Hard, aims one coin above the best predicted rival bid, almost no randomness (jitter ${T.expert.genes.jitter.toFixed(3)}); wins ${fx(st('expert').treasuresWon, 1)} treasure auctions a game.`,
};
const champ = (run: string, gen: number) => {
  const e = ratings.entrants.find((x) => isRatedGenome(x) && x.group === 'champion' && x.run === run && x.gen === gen);
  if (!e) throw new Error(`ratings.json has no champion of ${run}, generation ${gen}`);
  return e;
};
const meanChampAt = (gen: number) => runs.reduce((a, r) => a + champ(r.name, gen).elo, 0) / runs.length;
const sd = (a: number[]) => { const m = a.reduce((x, y) => x + y) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
const noise = runs.reduce((a, r) => a + sd(r.generations.slice(-100).map(avgBench)), 0) / runs.length;

const geneRows = GENES.map(([name, lo, hi, meaning], k) => {
  const start = median(runs[0].generations[0].genomes.map((g) => g[k]));
  const ends = runs.map((r) => median(last(r.generations).genomes.map((g) => g[k])));
  const lv = tiers.tiers.map((t) => t.genes[name]);
  return `<tr><td><code>${name}</code></td><td>${esc(meaning)}</td><td class="n">${fx(lo, 1)}–${fx(hi, 1)}</td><td class="n">${fx(start)}</td>${ends.map((e) => `<td class="n">${fx(e)}</td>`).join('')}${lv.map((v) => `<td class="n">${fx(v)}</td>`).join('')}</tr>`;
}).join('');

const exploit = read('exploiters-expert.txt').split('\n').filter((l) => /^\S.*\d\.\d\d\s+\d\.\d\d\s+\d\.\d\d$/.test(l))
  .flatMap((l) => { const m = l.match(/^(.*?)\s+(\d\.\d\d)\s+(\d\.\d\d)\s+(\d\.\d\d)$/); return m ? [{ name: m[1], v: [m[2], m[3], m[4]].map(Number) }] : []; });
const worstExploit = Math.max(...exploit.flatMap((e) => e.v));

const levelRows = tiers.tiers.map((t, i) => `<tr class="lv"><td><span class="chip c${i + 1}"></span><b>${t.name}</b></td><td class="n">${Math.round(t.elo)}</td><td>${fromText(t)}</td>${[3, 4, 5].map((n) => `<td class="n">${fx(t.vsOld[n])}×</td>`).join('')}</tr>`
  + `<tr class="lv-style"><td colspan="6">${STYLE[t.key]}</td></tr>`).join('');

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Self-play bot levels</title>
<style>
/* VOICE: a graphics-desk report on an experiment: finding first, figures, then how and why.
   IDEA: a lab notebook page for the card game: plots are the evidence, text explains them.
   PICTURE: the rating ladder with the four chosen levels marked, in the first screen.
   COLOUR and TYPE: plain white or near-black ground, ink text, the charts' blue ramp for levels; system sans like the game.
   LAYOUT: one 980px column, key figures in a row, charts full column width, tables scroll on phones. */
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#121314);--ink:light-dark(#0b0b0b,#f0efec);--ink2:light-dark(#52514e,#c3c2b7);--line:light-dark(#e1e0d9,#2c2c2a);--soft:light-dark(#f6f6f3,#1a1a19);
--o1:light-dark(#86b6ef,#184f95);--o2:light-dark(#3987e5,#2a78d6);--o3:light-dark(#1c5cab,#6da7ec);--o4:light-dark(#0d366b,#b7d3f6)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16.5px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-x:clip}
main{max-width:980px;margin:0 auto;padding:clamp(24px,4vw,56px) max(4vw,16px) 64px}
h1{font-size:clamp(30px,4.6vw,46px);line-height:1.08;margin:0 0 14px;text-wrap:balance;letter-spacing:-.01em}
h2{font-size:24px;line-height:1.2;margin:56px 0 10px;text-wrap:balance}
p{max-width:70ch;margin:0 0 14px}.lede{font-size:18.5px;color:var(--ink2)}
.figs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:28px 0 26px}
.fig-t{background:var(--soft);border-radius:12px;padding:14px 16px}
.fig-t b{display:block;font-size:clamp(26px,3.4vw,34px);line-height:1.1;font-weight:700}
.fig-t span{font-size:14px;color:var(--ink2)}
.chart{margin:18px 0 8px;overflow-x:auto}.chart svg{display:block;min-width:600px}
.cap{font-size:14px;color:var(--ink2)}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14.5px;margin:12px 0}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;color:var(--ink2);font-size:13px}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tr.lv td{border-bottom:0;padding-bottom:2px}tr.lv-style td{color:var(--ink2);padding-top:0;padding-left:29px}
.chip{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:8px;vertical-align:-1px}
.c1{background:var(--o1)}.c2{background:var(--o2)}.c3{background:var(--o3)}.c4{background:var(--o4)}
code{font:13.5px ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
pre{background:var(--soft);border-radius:10px;padding:14px 16px;overflow-x:auto;font:13.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
ul{padding-left:20px;max-width:70ch}li{margin:6px 0}
details{margin:18px 0}summary{cursor:pointer;font-weight:600;min-height:44px;display:flex;align-items:center}
.toc{display:flex;gap:18px;flex-wrap:wrap;font-size:14.5px;margin:4px 0 0}.toc a{color:var(--ink2)}
@media(max-width:700px){.figs{grid-template-columns:repeat(2,minmax(0,1fr))}table{font-size:13px}}
</style></head><body><main>
<h1>Self-play bots passed the hand-tuned bot after one generation</h1>
<p class="lede">Gem Auction's computer players now come from a genetic algorithm that only ever played against itself. Four difficulty levels were picked from that training, from an untrained random genome (Easy) to a generation-${T.expert.gen} champion (Expert).</p>
<div class="figs">
  <div class="fig-t"><b>Gen ${Math.max(...firstWin)}</b><span>champions beat the old bot in all ${runs.length} runs</span></div>
  <div class="fig-t"><b>${fx(plateau.reduce((a, b) => a + b) / plateau.length, 1)}×</b><span>their fair share of wins against old bots, last 100 generations</span></div>
  <div class="fig-t"><b>${(totalGames / 1e6).toFixed(1)}M</b><span>simulated games, ${Math.round(seconds.reduce((a, b) => a + b) / 60)} minutes on a laptop</span></div>
  <div class="fig-t"><b>+${Math.round(T.expert.elo - T.easy.elo)}</b><span>rating points from Easy to Expert (${odds(T.expert.elo - T.easy.elo)}% to finish ahead)</span></div>
</div>
<div class="chart">${svg('ladder.svg')}</div>
<p class="cap">Each dot is one generation's champion, rated in ${ratings.games.toLocaleString('en')} mixed games against the other ${ratings.entrants.length - 1} entrants. Gray dots at generation 0 are typical untrained genomes. Hover a dot for its details.</p>
<nav class="toc"><a href="#how">How it works</a><a href="#training">Training</a><a href="#genes">What evolved</a><a href="#levels">Difficulty levels</a><a href="#robust">Robustness</a><a href="#caveats">Caveats</a></nav>

<h2 id="how">How it works</h2>
<p><b>The bot is a formula with ${GENES.length} numbers in it.</b> For a treasure, it works out what the gems will be worth at the end. That part is exact, not sampled: every hand gem ends up in the value display, so the number of each colour hidden in other hands follows a hypergeometric distribution. It adds mission points, then bids a share of that worth, capped by a budget tied to the cash at the table per gem left, moved toward one coin above the bid it predicts for the strongest rival, and never above a ceiling share of the worth. Other genes cover investments, loans and which gem to reveal. The genes and their ranges are in the table further down.</p>
<p><b>Evolution by self-play.</b> ${cfg.pop} random genomes to start. Each generation every genome plays ${cfg.games} games at random tables of 3 to 5 players, against the others and, at ${Math.round(cfg.hof * 100)}% of tables, against one past champion from a hall of fame. Fitness is the share of the table it finished ahead of. The ${cfg.elite} best survive unchanged, ${cfg.immigrants} fresh random genomes join, and the rest are children of tournament-picked parents (each gene from either parent; ${Math.round(cfg.mutation * 100)}% of genes nudged by noise of ${Math.round(cfg.sigma * 100)}% of their range). ${runs.length} runs of ${runs[0].generations.length} generations, seeds 1 to ${runs.length}.</p>
<p><b>The old bot never trains with them.</b> After each generation the champion plays ${3 * cfg.bench} games against old bots only, to measure progress. Ratings come from a separate tournament: champions from ${runs.length} × ${ratings.entrants.filter((e) => e.group === 'champion').length / runs.length} generations, untrained genomes and five baselines meet at random tables, and a Bradley-Terry model turns every pair's finishing order into a rating, with the old bot fixed at 1500. A 100-point gap means ${odds(100)}% odds of finishing ahead; 200 points, ${odds(200)}%.</p>

<h2 id="training">Training: a fast climb, then a long plateau</h2>
<div class="chart">${svg('training.svg')}</div>
<p>Generation 0's best random genome wins ${firstWin.map((_, i) => fx(avgBench(runs[i].generations[0]))).join(', ')}× its fair share against old bots; one generation later it is ${runs.map((r) => fx(avgBench(r.generations[1]))).join(', ')}×. By about generation 10 the curves flatten at ${plateau.map((p) => fx(p, 1)).join(', ')}×. Later generations keep improving against each other, but no longer against the old bot: on the ladder, the champions average ${Math.round(meanChampAt(10))} at generation 10, ${Math.round(meanChampAt(30))} at 30, ${Math.round(meanChampAt(160))} at 160 and ${Math.round(meanChampAt(runs[0].generations.length - 1))} at the end. The pale lines are single generations; with 300 games each, generation-to-generation spread is about ±${fx(noise, 2)} (standard deviation).</p>

<h2 id="genes">What evolved</h2>
<div class="chart">${svg('genes-key.svg')}</div>
<ul>
<li><b>Snipe, don't overpay.</b> <code>snipe</code> climbs to about 1 in every run: bid one coin above what the strongest rival would bid if it thought the same way. <code>ceiling</code> drops to about 0.46: never pay more than ~46% of a lot's expected worth. In a first training round its range stopped at 0.4 and it sat on that floor; widened to 0.1, it settled just above, so the 0.4 floor was close to the optimum.</li>
<li><b>Randomness evolves away.</b> <code>jitter</code> falls from ${fx(median(runs[0].generations[0].genomes.map((g) => g[GENES.findIndex((x) => x[0] === 'jitter')])))} to ${runs.map((r) => fx(median(last(r.generations).genomes.map((g) => g[GENES.findIndex((x) => x[0] === 'jitter')])))).join(', ')}.</li>
<li><b>Denying rivals doesn't pay.</b> <code>deny</code> (paying extra to keep a mission from a rival) and <code>budgetMine</code> (spending by its own cash rather than the table's) both shrink.</li>
<li><b>Which gem to reveal barely matters.</b> The reveal genes (<code>revRival</code>, <code>revOffer</code>, …) end up different in every run. That fits the rules: every hand gem is revealed by the end, so the choice only changes what rivals know sooner.</li>
</ul>
<details><summary>Every gene: meaning, range, start and end of training, and the four levels</summary>
<div class="scroll"><table><thead><tr><th>Gene</th><th>Meaning</th><th class="n">Range</th><th class="n">Gen 0</th>${runs.map((_, i) => `<th class="n">Run ${i + 1}</th>`).join('')}${tiers.tiers.map((t) => `<th class="n">${t.name}</th>`).join('')}</tr></thead><tbody>${geneRows}</tbody></table></div>
<p class="cap">Gen 0 and runs: population medians (gen 0 of run 1; last generation of each run).</p>
<div class="chart">${svg('genes.svg')}</div></details>

<h2 id="levels">Four levels, each with its own style</h2>
<p>Expert is the best-rated genome. Each easier level is the genome rated closest to 100 points below the one above it. Evolution passes the untrained genomes within a generation, so Easy and Medium come from the random starting population.</p>
<div class="scroll"><table><thead><tr><th>Level</th><th class="n">Rating</th><th>Where from</th><th class="n">vs old bots, 3p</th><th class="n">4p</th><th class="n">5p</th></tr></thead><tbody>${levelRows}</tbody></table></div>
<p class="cap">"vs old bots": one bot of the level against 2–4 old bots; its wins divided by a fair share (1.00× = as good as the old bot).</p>
<div class="chart">${svg('tiers.svg')}</div>
<p>Every level beats the one below it head to head (one bot against three of the level below: ${tiers.tiers.slice(1).map((t, i) => `${t.name} ${fx(h2h(i + 1, i))}×`).join(', ')}). One twist: Hard beats old bots harder than Expert does (${fx(h2h(2, 4))}× vs ${fx(h2h(3, 4))}×). Expert was shaped by strong opponents and gives up a little against weak ones; Hard still loses to Expert directly (${fx(h2h(2, 3))}×).</p>
<div class="chart">${svg('behaviour.svg')}</div>
<p>The trained levels bid about half of a lot's worth for most of the game and ease off only at the end; the untrained ones either never commit (Easy) or run out of money (Medium).</p>

<h2 id="robust">Robustness: can a simple strategy beat Expert?</h2>
<p>One exploiter at a table of Expert bots, ${'200'} games per player count. Nothing reaches its fair share: the best is ${worstExploit.toFixed(2)}×.</p>
<div class="scroll"><table><thead><tr><th>Exploiter</th><th class="n">3 players</th><th class="n">4</th><th class="n">5</th></tr></thead><tbody>
${exploit.map((e) => `<tr><td>${esc(e.name === 'classic' ? 'old bot' : e.name[0].toUpperCase() + e.name.slice(1))}</td>${e.v.map((x) => `<td class="n">${x.toFixed(2)}×</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="cap">"fixed k" bids k coins on every lot; "treasure 6" bids 6 per gem on treasure only; the levels and baselines are as above.</p>

<h2 id="caveats">Caveats</h2>
<ul>
<li>Ratings are relative to this pool of bots, and pairwise ratings compress multiplayer strength: a 300-point gap still leaves the weaker bot ahead ${100 - odds(300)}% of the time.</li>
<li>Nobody has played the levels yet. Medium, the default, is a little stronger than the old bot was (${fx(h2h(1, 4))}× its fair share against it).</li>
<li>The genome only tunes a fixed formula; it can't invent new kinds of play (memory of past prices, modelling a particular opponent).</li>
<li>The value charts now stop at 5 revealed (six of a colour revealed means nobody holds it). Re-running the level checks after that change gave identical results.</li>
</ul>
<h2>Reproduce</h2>
<pre>for s in 1 2 3; do node selfplay/train.ts --seed $s --gens 400; done   # about 1.5 min each
node selfplay/rate.ts        # 200,000-game rating tournament
node selfplay/tiers.ts       # picks the levels, writes src/bots/levels.ts
node selfplay/plot.ts        # SVG plots in selfplay/results
node scripts/eval-bot.ts expert > selfplay/results/exploiters-expert.txt
node selfplay/report.ts      # this page</pre>
</main></body></html>
`;
fs.writeFileSync(path.join(R, 'report.html'), html);
console.log(`wrote selfplay/results/report.html (${Math.round(html.length / 1024)} KB)`);
