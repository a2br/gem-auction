// Text for HTML: escaping, names, lists, key hints.

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ENTITIES[c]);
// A key hint on a control (keys.ts). Shown only where there is a keyboard
// and a mouse; screen readers get aria-keyshortcuts instead.
export const keycap = (k: string) => `<kbd class="keycap hint" aria-hidden="true">${esc(k)}</kbd>`;
// Names: bots are seated as "Ada (bot)"; show the name and a separate bot tag.
export const isBotName = (n: string) => / \(bot\)$/.test(n);
export const displayName = (n: string) => String(n).replace(/ \(bot\)$/, '');
export const initial = (n: string) => (displayName(n).trim()[0] || '?').toUpperCase();
export const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

// "Mia, Theo and 2 bots"
export function whoPlays(ps: { name: string; isBot: boolean }[]) {
  const bots = ps.filter((p) => p.isBot).length;
  return list([...ps.filter((p) => !p.isBot).map((p) => esc(displayName(p.name))), ...(bots ? [`${bots} bot${bots > 1 ? 's' : ''}`] : [])]);
}
