// Pickers used in several setups: value charts and bot levels.

import * as Bots from '../../game/bots/index.ts';
import * as Config from '../../game/config.ts';
import { esc } from './html.ts';
import type { Chart, ChartId } from '../../game/types.ts';

const MAX_CHART = Math.max(...Object.values(Config.VALUE_CHARTS).flatMap((c) => c.values));
const bars = (vals: number[]) => `<span class="bars" aria-hidden="true">${vals.map((v) => `<i style="height:${Math.max(6, (v / MAX_CHART) * 100)}%"></i>`).join('')}</span>`;
export function chartPicker(charts: Record<ChartId, Chart>, selected: string, name: string, editable: boolean) {
  return `<div class="chart-picker" role="radiogroup" aria-label="Value chart">${Object.entries(charts).map(([id, c]) => `
    <label class="chart-opt ${selected === id ? 'on' : ''} ${editable ? '' : 'readonly'}" ${editable ? 'data-tilt' : ''} title="${esc(c.name)}: ${c.values.join(', ')} coins per gem with 0 to ${c.values.length - 1} revealed">
      ${editable ? `<input type="radio" name="${name}" value="${id}" ${selected === id ? 'checked' : ''}>` : ''}
      <span class="chart-name"><b>${id}</b> ${esc(c.name)}</span>
      ${bars(c.values)}
      <span class="chart-nums" aria-hidden="true">${c.values.map((v) => `<i>${v}</i>`).join('')}</span><span class="sr-only">${c.values.join(', ')}</span>
    </label>`).join('')}</div>`;
}
// Chart pickers: the highlight follows the chart you pick (main.ts listens).
export function followChartPick(e: Event) {
  const target = e.target;
  const picker = target instanceof Element && target.closest('.chart-picker');
  if (picker) picker.querySelectorAll('.chart-opt').forEach((o) => o.classList.toggle('on', o.contains(target)));
}

// Bot levels for the pickers, from the registry (src/game/bots/index.ts).
export const botOptions = (sel: string) => Object.values(Bots.bots).map((b) => `<option value="${b.name}" ${b.name === sel ? 'selected' : ''}>${esc(b.label)}</option>`).join('');
export const botTag = (kind: string | null | undefined) => `<span class="tag">${esc(Bots.botFor(kind).label.toLowerCase())} bot</span>`;
