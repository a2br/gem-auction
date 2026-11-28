// What a screen reader says out loud. The table is redrawn on every update,
// and a live region drawn afresh each time is not read, so the page keeps two
// that stay put (index.html): #announce for the game going on, #alert for
// what must interrupt (a refused move). Messages sent within a moment of
// each other are read as one, so a burst of updates is not cut short by the
// next.

const regions = {
  polite: document.getElementById('announce'),
  assertive: document.getElementById('alert'),
};
type Urgency = keyof typeof regions;

const queued: Record<Urgency, string[]> = { polite: [], assertive: [] };
const timers: Partial<Record<Urgency, number>> = {};

/** Has a screen reader say this (nothing for an empty message). */
export function announce(msg: string, urgency: Urgency = 'polite') {
  const text = msg.replace(/\s+/g, ' ').trim();
  const el = regions[urgency];
  if (!text || !el) return;
  const q = queued[urgency];
  if (q[q.length - 1] !== text) q.push(text);
  if (timers[urgency] !== undefined) return;
  // emptied first, so the same words said twice are read twice
  el.textContent = '';
  timers[urgency] = setTimeout(() => {
    timers[urgency] = undefined;
    el.textContent = q.splice(0).join(' ');
  }, 120);
}

/** The words of some HTML as a screen reader would read them (what is hidden from it left out). */
export function spoken(html: string) {
  const d = document.createElement('div');
  d.innerHTML = html;
  d.querySelectorAll('[aria-hidden="true"], .tip, kbd').forEach((e) => e.remove());
  d.querySelectorAll('[aria-label]').forEach((e) => e.replaceWith(` ${e.getAttribute('aria-label')} `));
  // words in separate boxes are separate words; a term and its description, a pause
  d.querySelectorAll('*').forEach((e) => e.after(e.tagName === 'DT' ? ': ' : ' '));
  return (d.textContent || '').replace(/\s+/g, ' ').replace(/ ([.,:;])/g, '$1').trim();
}
