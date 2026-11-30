// The value board: a track per colour and, under it, the value chart.

import * as Config from '../../game/config.ts';
import { gem } from './cards.ts';
import { esc, list } from './html.ts';
import type { Gem, GemCounts, View } from '../../game/types.ts';

// Charts give a value for 0 to 5 revealed. All six of a colour revealed means
// every one of them was in a hand: nobody holds that colour, so it has no
// value (null) rather than the chart's last number.
export const PER_TYPE = Config.PER_TYPE;
export const valueAt = (vals: number[], n: number) => (n >= PER_TYPE ? null : vals[Math.min(n, vals.length - 1)]);
export const NONE_HELD = 'none held';

/** The value board's heading tag: which chart, its numbers on hover. */
export const chartTag = (chart: View['chart']) => `<span class="chart-tag" title="Value chart ${esc(chart.id)}: ${chart.values.join(', ')} coins per gem with 0 to ${chart.values.length - 1} revealed">Chart ${esc(chart.id)} · ${esc(chart.name)}</span>`;

// Value board: one track per colour. Revealed gems fill the steps; the number
// under the last filled step (or 0) is what each gem of that colour is worth.
// Under the tracks, the chart itself, always in view: one column per number
// revealed (in line with the steps above), as tall as the coins per gem, with
// each colour's gem standing on the column it is at now. One more revealed
// gem moves a colour one column to the right.
interface BoardOptions {
  /** Colours your reveal could move (where each would land is marked). */
  aim?: Set<Gem> | null;
  /** Gems still in hands, by colour (replay): they fill the track by the end, so the faint steps show the final value. */
  ghosts?: Record<string, number> | null;
  /** The colour revealed this round (replay). */
  next?: Gem | null;
}
export function boardHtml(chart: View['chart'], gemTypes: readonly Gem[], display: GemCounts, o: BoardOptions = {}) {
  const vals = chart.values;
  const S = vals.length - 1; // steps on a track (counts 1..S)
  const rows = gemTypes.map((t) => {
    const n = display[t];
    const f = n + ((o.ghosts && o.ghosts[t]) || 0); // where it ends up
    const now = valueAt(vals, n), fin = valueAt(vals, f);
    const cells: string[] = [];
    for (let i = 1; i <= Math.max(S, n); i++) {
      const v = i <= S ? vals[i] : NONE_HELD;
      if (i <= n) {
        // a sixth revealed gem sits where the value would be: there is none
        cells.push(`<div class="pcard vslot filled g-${t} ${i === n && now !== null ? 'cur' : ''} ${i > S ? 'sixth' : ''}" data-v="${v}">${gem(t)}</div>`);
      } else if (i <= f) {
        cells.push(`<div class="vslot ghost c-${t} ${i === f ? 'fin' : ''} ${o.next === t && i === n + 1 ? 'rp-next' : ''}" data-v="${v}">${gem(t)}</div>`);
      } else {
        cells.push(`<div class="vslot ${i === n + 1 ? `next ${o.aim && o.aim.has(t) ? 'aim' : ''}` : ''}" data-v="${v}"></div>`);
      }
    }
    const title = now === null
      ? `All ${PER_TYPE} ${t} gems are revealed: nobody can hold ${t}, so it is worth nothing to anyone`
      : `${n} ${t} revealed: ${now} per ${t} gem${f !== n ? `. With the ${f - n} still in hands: ${f} revealed at the end, ${fin === null ? `nobody can hold ${t}` : `${fin} per gem`}` : ''}`;
    // (with all six revealed, the sixth gem and its "none held" label stand here instead)
    const val = now === null ? ''
      : `<b data-k="vv:${t}">${now}</b>${f !== n ? `<small class="vfin" title="At the end">→ ${fin === null ? '–' : fin}</small>` : ''}`;
    // read out as the sentence in its title; what draws it is not
    return `<div class="vrow ${now === null ? 'all-out' : ''}" title="${title}">
        <span class="sr-only">${title}.</span>
        <div class="vgem" aria-hidden="true">${gem(t)}<span class="vname">${t}</span></div>
        <div class="vtrack" aria-hidden="true"><div class="vzero ${n === 0 ? 'cur' : ''}" data-v="${vals[0]}"></div><div class="vcells" data-k="vd:${t}">${cells.join('')}</div></div>
        <div class="vval" aria-hidden="true">${val}</div>
      </div>`;
  }).join('');

  // the plot: columns 0..S; colours with all six revealed are off the chart
  const max = Math.max(1, ...vals);
  const landing = (t: Gem) => (display[t] + 1 <= S ? display[t] + 1 : null);
  const aimAt = new Set([...(o.aim || [])].map(landing).filter((k) => k !== null));
  const nextAt = o.next ? landing(o.next) : null;
  const cols = vals.map((v, k) => {
    const here = gemTypes.filter((t) => display[t] === k);
    return `<div class="vp-col ${here.length ? 'occ' : ''} ${aimAt.has(k) ? 'aim' : ''} ${nextAt === k ? 'rp-next' : ''}" style="--h:${(v / max).toFixed(3)}"
        title="${k} revealed: ${v} per gem${here.length ? ` (now ${list(here)})` : ''}">
        <div class="vp-marks">${here.map((t) => `<span class="vp-mark" data-k="vp:${t}">${gem(t)}</span>`).join('')}</div>
        <b class="vp-v">${v}</b><i class="vp-bar"></i><span class="vp-n">${k}</span>
      </div>`;
  }).join('');
  const out = gemTypes.filter((t) => display[t] >= PER_TYPE);
  const ghosts = o.ghosts;
  const outLater = ghosts ? gemTypes.filter((t) => display[t] < PER_TYPE && display[t] + (ghosts[t] || 0) >= PER_TYPE) : [];
  const note = [
    out.length ? `All ${PER_TYPE} ${list(out)} are revealed: nobody can hold ${out.length > 1 ? 'them' : 'it'}.` : '',
    outLater.length ? `All ${PER_TYPE} ${list(outLater)} end up revealed: nobody can hold ${outLater.length > 1 ? 'them' : 'it'}.` : '',
  ].filter(Boolean).join(' ');
  const said = `Chart ${chart.id}, coins per gem with 0 to ${S} revealed: ${vals.join(', ')}. Revealed now: ${gemTypes.map((t) => `${t} ${display[t]}`).join(', ')}.`;
  const plot = `<div class="vrow vplot" role="img" aria-label="${esc(said)}">
      <div class="vp-axis"><span>coins<br>per gem</span><span>revealed</span></div>
      <div class="vp-cols">${cols}</div>
      <div></div>
    </div>${note ? `<p class="vp-note">${esc(note)}</p>` : ''}`;
  return `<div class="vrows">${rows}</div>${plot}`;
}
