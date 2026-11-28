// A tiny SVG chart kit for the self-play plots (no dependencies). Charts carry
// their own light and dark palettes, and every mark has a <title> tooltip.

/** A point: x, y and an optional tooltip. */
export type Point = [number, number, string?];
export interface Axis {
  type?: 'linear' | 'log1p';
  domain: [number, number];
  ticks: number[];
  label?: string;
  fmt?: (v: number) => string;
}
export interface Series {
  name: string;
  color: string;
  points: Point[];
  faint?: [number, number][];
  dots?: boolean;
  /** [x, low, high] */
  band?: [number, number, number][] | null;
  /** dot radius */
  r?: number;
  /** how the legend draws it */
  legend?: 'line' | 'dot';
}
interface LegendItem { name: string; color: string; kind?: 'line' | 'dot' }

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ENTITIES[c]);
const f1 = (x: number) => Math.round(x * 10) / 10;

const STYLE = `
.viz{--surface:#fcfcfb;--ink:#0b0b0b;--ink2:#52514e;--muted:#898781;--grid:#e1e0d9;--axis:#c3c2b7;
--s1:#2a78d6;--s2:#eb6834;--s3:#1baf7a;--s4:#eda100;--s5:#e87ba4;
--o1:#86b6ef;--o2:#3987e5;--o3:#1c5cab;--o4:#0d366b;
--neg:#e34948;--mid:#f0efec;--pos:#2a78d6;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
@media (prefers-color-scheme:dark){:root:where(:not([data-theme="light"])) .viz{--surface:#1a1a19;--ink:#f0efec;--ink2:#c3c2b7;--muted:#898781;--grid:#2c2c2a;--axis:#383835;
--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#c98500;--s5:#d55181;
--o1:#184f95;--o2:#2a78d6;--o3:#6da7ec;--o4:#b7d3f6;--neg:#e66767;--mid:#383835;--pos:#3987e5}}
:root[data-theme="dark"] .viz{--surface:#1a1a19;--ink:#f0efec;--ink2:#c3c2b7;--muted:#898781;--grid:#2c2c2a;--axis:#383835;
--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#c98500;--s5:#d55181;
--o1:#184f95;--o2:#2a78d6;--o3:#6da7ec;--o4:#b7d3f6;--neg:#e66767;--mid:#383835;--pos:#3987e5}
.viz .bg{fill:var(--surface)}
.viz text{fill:var(--ink2);font-size:12px}
.viz .title{fill:var(--ink);font-size:15px;font-weight:600}
.viz .sub{fill:var(--ink2);font-size:12.5px}
.viz .tick{fill:var(--muted);font-size:11px;font-variant-numeric:tabular-nums}
.viz .lab{fill:var(--ink2);font-size:11.5px}
.viz .grid{stroke:var(--grid);stroke-width:1}
.viz .axis{stroke:var(--axis);stroke-width:1}
.viz .ref{stroke:var(--muted);stroke-width:1;stroke-dasharray:none}
.viz .line{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.viz .faint{fill:none;stroke-width:1;opacity:.28}
.viz .dot{stroke:var(--surface);stroke-width:2}
.viz .band{opacity:.12;stroke:none}
.viz .hit{fill:transparent;stroke:none}
.viz .cell-text{font-size:11.5px;font-variant-numeric:tabular-nums}
`;

function svg(w: number, h: number, title: string, body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="viz" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title)}">`
    + `<style>${STYLE}</style><rect class="bg" width="${w}" height="${h}" rx="8"/>${body}</svg>\n`;
}

function scale(type: Axis['type'], [d0, d1]: [number, number], [r0, r1]: [number, number]) {
  const t = type === 'log1p' ? (x: number) => Math.log1p(x) : (x: number) => x;
  const a = t(d0), b = t(d1);
  return (x: number) => r0 + ((t(x) - a) / (b - a)) * (r1 - r0);
}

// Rough text width at the subtitle size, to catch lines that would run off the chart.
const fits = (text: string | undefined, px: number, room: number) => { if (text && text.length * px > room) console.warn(`chart text may overflow (${text.length} chars): ${text}`); };

function heading(title: string, sub: string | undefined, x = 20, w = 0) {
  if (w) { fits(title, 8.4, w - 2 * x); fits(sub, 6.3, w - 2 * x); }
  return `<text class="title" x="${x}" y="28">${esc(title)}</text>` + (sub ? `<text class="sub" x="${x}" y="47">${esc(sub)}</text>` : '');
}

function legend(items: LegendItem[], x: number, y: number) {
  let out = '', cx = x;
  for (const it of items) {
    out += it.kind === 'dot'
      ? `<circle cx="${cx + 5}" cy="${y - 4}" r="5" fill="${it.color}"/>`
      : `<line x1="${cx}" x2="${cx + 16}" y1="${y - 4}" y2="${y - 4}" stroke="${it.color}" stroke-width="2.5" stroke-linecap="round"/>`;
    out += `<text class="lab" x="${cx + (it.kind === 'dot' ? 15 : 22)}" y="${y}">${esc(it.name)}</text>`;
    cx += (it.kind === 'dot' ? 15 : 22) + it.name.length * 6.6 + 18;
  }
  return out;
}

/** Line / dot chart, with reference lines (refs) and labelled marks. */
export function lineChart(o: {
  title: string; sub?: string; w?: number; h?: number; x: Axis; y: Axis; series: Series[];
  refs?: { y: number; label: string }[];
  marks?: { x: number; y: number; label: string; tip?: string; dx?: number; dy?: number; anchor?: string }[];
  legend?: boolean;
  margin?: Partial<{ top: number; right: number; bottom: number; left: number }>;
}) {
  const w = o.w || 680, h = o.h || 380;
  const m = { top: o.legend === false ? 64 : 84, right: 118, bottom: 46, left: 56, ...(o.margin || {}) };
  const X = scale(o.x.type || 'linear', o.x.domain, [m.left, w - m.right]);
  const Y = scale('linear', o.y.domain, [h - m.bottom, m.top]);
  const fx = o.x.fmt || String, fy = o.y.fmt || String;
  const clampY = (y: number) => Math.max(o.y.domain[0], Math.min(o.y.domain[1], y));
  let b = heading(o.title, o.sub, 20, w);
  if (o.legend !== false && o.series.length > 1) b += legend(o.series.map((s) => ({ name: s.name, color: s.color, kind: s.legend || 'line' })), 20, 70);
  for (const t of o.y.ticks) b += `<line class="grid" x1="${m.left}" x2="${w - m.right}" y1="${f1(Y(t))}" y2="${f1(Y(t))}"/><text class="tick" x="${m.left - 8}" y="${f1(Y(t)) + 4}" text-anchor="end">${esc(fy(t))}</text>`;
  b += `<line class="axis" x1="${m.left}" x2="${w - m.right}" y1="${h - m.bottom}" y2="${h - m.bottom}"/>`;
  for (const t of o.x.ticks) b += `<text class="tick" x="${f1(X(t))}" y="${h - m.bottom + 17}" text-anchor="middle">${esc(fx(t))}</text>`;
  if (o.x.label) b += `<text class="lab" x="${(m.left + w - m.right) / 2}" y="${h - 8}" text-anchor="middle">${esc(o.x.label)}</text>`;
  if (o.y.label) b += `<text class="lab" transform="translate(14 ${(m.top + h - m.bottom) / 2}) rotate(-90)" text-anchor="middle">${esc(o.y.label)}</text>`;
  // Reference lines, labelled in the right margin; labels closer than 14px are pushed apart.
  const refs = (o.refs || []).map((r) => ({ ...r, py: Y(clampY(r.y)), ly: 0 })).sort((a, c) => a.py - c.py);
  refs.forEach((r, i) => { r.ly = i ? Math.max(r.py, refs[i - 1].ly + 14) : r.py; });
  for (const r of refs) {
    b += `<line class="ref" x1="${m.left}" x2="${w - m.right}" y1="${f1(r.py)}" y2="${f1(r.py)}"/><text class="lab" x="${w - m.right + 6}" y="${f1(r.ly) + 4}">${esc(r.label)}</text>`;
  }
  for (const s of o.series) {
    if (s.band) {
      const top = s.band.map(([x, , hi]) => `${f1(X(x))},${f1(Y(clampY(hi)))}`);
      const bot = s.band.map(([x, lo]) => `${f1(X(x))},${f1(Y(clampY(lo)))}`).reverse();
      b += `<polygon class="band" fill="${s.color}" points="${top.concat(bot).join(' ')}"/>`;
    }
    if (s.faint) b += `<polyline class="faint" stroke="${s.color}" points="${s.faint.map(([x, y]) => `${f1(X(x))},${f1(Y(clampY(y)))}`).join(' ')}"/>`;
    if (s.points.length && !s.dots) b += `<polyline class="line" stroke="${s.color}" points="${s.points.map(([x, y]) => `${f1(X(x))},${f1(Y(clampY(y)))}`).join(' ')}"><title>${esc(s.name)}</title></polyline>`;
  }
  for (const s of o.series) {
    if (!s.dots) continue;
    for (const [x, y, tip] of s.points) {
      b += `<g><title>${esc(tip || `${s.name}: ${fx(x)}, ${fy(y)}`)}</title><circle class="hit" cx="${f1(X(x))}" cy="${f1(Y(clampY(y)))}" r="9"/><circle class="dot" fill="${s.color}" cx="${f1(X(x))}" cy="${f1(Y(clampY(y)))}" r="${s.r || 4.5}"/></g>`;
    }
  }
  for (const k of o.marks || []) {
    const x = f1(X(k.x)), y = f1(Y(clampY(k.y)));
    b += `<g><title>${esc(k.tip || k.label)}</title><circle cx="${x}" cy="${y}" r="8" fill="none" stroke="var(--ink)" stroke-width="1.5"/>`
      + `<text class="lab" x="${x + (k.dx ?? 12)}" y="${y + (k.dy ?? -10)}" text-anchor="${k.anchor || 'start'}" style="fill:var(--ink);font-weight:600">${esc(k.label)}</text></g>`;
  }
  return svg(w, h, o.title, b);
}

/** Small multiples of line charts sharing an x axis. */
export function smallMultiples(o: {
  title: string; sub?: string; legendItems?: LegendItem[]; x: Axis; cols?: number; pw?: number; ph?: number;
  panels: { title: string; tip?: string; y: { domain: [number, number]; ticks: number[] }; series: Series[] }[];
}) {
  const cols = o.cols || 4, pw = o.pw || 200, ph = o.ph || 130, gap = 18;
  const top = o.legendItems ? 86 : 64;
  const rows = Math.ceil(o.panels.length / cols);
  const w = 20 + cols * (pw + gap), h = top + rows * (ph + 44) + 10;
  let b = heading(o.title, o.sub, 20, w);
  if (o.legendItems) b += legend(o.legendItems, 20, 72);
  o.panels.forEach((p, i) => {
    const ox = 20 + (i % cols) * (pw + gap) + 30, oy = top + Math.floor(i / cols) * (ph + 44) + 18;
    const iw = pw - 34, ih = ph - 22;
    const X = scale(o.x.type || 'linear', o.x.domain, [ox, ox + iw]);
    const Y = scale('linear', p.y.domain, [oy + ih, oy]);
    b += `<text class="lab" x="${ox - 30}" y="${oy - 6}" style="fill:var(--ink);font-weight:600">${esc(p.title)}</text>`;
    if (p.tip) b += `<title>${esc(p.tip)}</title>`;
    for (const t of p.y.ticks) b += `<line class="grid" x1="${ox}" x2="${ox + iw}" y1="${f1(Y(t))}" y2="${f1(Y(t))}"/><text class="tick" x="${ox - 5}" y="${f1(Y(t)) + 4}" text-anchor="end">${esc(t)}</text>`;
    for (const t of o.x.ticks) b += `<text class="tick" x="${f1(X(t))}" y="${oy + ih + 14}" text-anchor="middle">${esc(t)}</text>`;
    for (const s of p.series) {
      if (s.band) {
        const up = s.band.map(([x, , hi]) => `${f1(X(x))},${f1(Y(hi))}`);
        const dn = s.band.map(([x, lo]) => `${f1(X(x))},${f1(Y(lo))}`).reverse();
        b += `<polygon class="band" fill="${s.color}" points="${up.concat(dn).join(' ')}"/>`;
      }
      b += `<polyline class="line" style="stroke-width:1.75" stroke="${s.color}" points="${s.points.map(([x, y]) => `${f1(X(x))},${f1(Y(y))}`).join(' ')}"><title>${esc(`${p.title}, ${s.name}`)}</title></polyline>`;
    }
  });
  if (o.x.label) b += `<text class="lab" x="${w / 2}" y="${h - 6}" text-anchor="middle">${esc(o.x.label)}</text>`;
  return svg(w, h, o.title, b);
}

/** Heatmap with a diverging scale around `mid`. cells[r][c] = value. */
export function heatmap(o: {
  title: string; sub?: string; rows: string[]; cols: string[]; cells: number[][];
  rowLabel: string; colLabel: string; domain: [number, number, number];
  fmt?: (v: number) => string; tip?: (r: string, c: string, v: number) => string; note?: string;
  cw?: number; ch?: number; left?: number;
}) {
  const cw = o.cw || 86, ch = o.ch || 40, left = o.left || 150, top = 104;
  const w = left + o.cols.length * cw + 30, h = top + o.rows.length * ch + 60;
  fits(o.note, 6.3, w - 40);
  const [lo, mid, hi] = o.domain;
  const color = (v: number) => {
    // Mix toward the negative or positive pole in OKLab-ish sRGB steps via CSS color-mix.
    const t = v >= mid ? Math.min(1, (v - mid) / (hi - mid)) : Math.min(1, (mid - v) / (mid - lo));
    const pole = v >= mid ? 'var(--pos)' : 'var(--neg)';
    return `color-mix(in oklab, ${pole} ${Math.round(t * 100)}%, var(--mid))`;
  };
  let b = heading(o.title, o.sub, 20, w);
  b += `<text class="lab" x="${left + (o.cols.length * cw) / 2}" y="${top - 30}" text-anchor="middle">${esc(o.colLabel)}</text>`;
  o.cols.forEach((c, j) => { b += `<text class="lab" x="${left + j * cw + cw / 2}" y="${top - 10}" text-anchor="middle">${esc(c)}</text>`; });
  o.rows.forEach((r, i) => {
    b += `<text class="lab" x="${left - 10}" y="${top + i * ch + ch / 2 + 4}" text-anchor="end">${esc(r)}</text>`;
    o.cols.forEach((c, j) => {
      const v = o.cells[i][j];
      const t = v >= mid ? (v - mid) / (hi - mid) : (mid - v) / (mid - lo);
      b += `<g><title>${esc(o.tip ? o.tip(r, c, v) : `${r} vs ${c}: ${v}`)}</title>`
        + `<rect x="${left + j * cw + 1}" y="${top + i * ch + 1}" width="${cw - 2}" height="${ch - 2}" rx="4" fill="${color(v)}"/>`
        + `<text class="cell-text" x="${left + j * cw + cw / 2}" y="${top + i * ch + ch / 2 + 4}" text-anchor="middle" style="fill:${t > 0.55 ? '#ffffff' : 'var(--ink)'}">${esc(o.fmt ? o.fmt(v) : v)}</text></g>`;
    });
  });
  b += `<text class="lab" x="${left - 10}" y="${top - 10}" text-anchor="end">${esc(o.rowLabel)}</text>`;
  if (o.note) b += `<text class="sub" x="20" y="${h - 18}">${esc(o.note)}</text>`;
  return svg(w, h, o.title, b);
}
