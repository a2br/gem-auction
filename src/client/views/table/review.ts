// A finished game, re-run for its insights and the replay.

import * as Config from '../../../game/config.ts';
import * as Engine from '../../../game/engine.ts';
import { errorMessage } from '../../../game/util.ts';
import type { Gem, GemCounts, LastAuction, Result, Review, ReviewRound, Snapshot, View } from '../../../game/types.ts';

// Once the game is over the engine sends its record (seed, seats, every
// move). Re-running it with the same engine (Engine.review) gives every
// round with all cards face up. The rebuilt game must end exactly where this
// one did (e.g. a page left open across an update of the rules or the cards
// would not), otherwise nothing is shown. Games without a record (saved
// before records existed) simply offer no replay.
export const reviewCache: { key: string | null; rev: Review | null } = { key: null, rev: null };
// The outcome without names: a player who leaves mid-game is renamed "… (bot)"
// in the live game, while the record keeps the seats as they were dealt.
const outcome = (res: Result) => JSON.stringify({ ...res, scores: res.scores.map(({ name, ...rest }) => rest) });
export function reviewOf(g: View | null) {
  const rec = g && g.phase === 'over' ? g.record : null;
  if (!g || !rec) return null;
  const key = `${rec.seed}|${rec.chart}|${rec.seats.map((x) => x.id).join(',')}|${rec.actions.length}`;
  if (reviewCache.key !== key) {
    let rev = null;
    try {
      const r = Engine.review(rec);
      if (r.final.phase === 'over' && r.final.version === g.version && r.final.result && g.result && outcome(r.final.result) === outcome(g.result)) rev = r;
      else console.warn('The rebuilt game does not match the one played; no replay.');
    } catch (e) { console.warn('No replay:', errorMessage(e)); }
    Object.assign(reviewCache, { key, rev });
  }
  return reviewCache.rev;
}

export const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
export const netCls = (v: number) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '');
export const byColour = (a: Gem, b: Gem) => Config.GEM_TYPES.indexOf(a) - Config.GEM_TYPES.indexOf(b);
/** A round of a finished game that was auctioned: it has its auction and its hindsight. */
export type JudgedRound = ReviewRound & { auction: LastAuction; hindsight: NonNullable<ReviewRound['hindsight']> };
export const judged = (r: ReviewRound): r is JudgedRound => !!r.hindsight && !!r.auction;
// A player in a replayed state, by id (the state comes from the same game).
export const playerIn = (st: Snapshot, id: string) => {
  const p = st.players.find((x) => x.id === id);
  if (!p) throw new Error(`No player ${id} in this game`);
  return p;
};

// What each treasure was worth in the end: its gems at their final values,
// plus missions it completed. r.hindsight comes from Engine.review.
export function worthText(r: JudgedRound, values: GemCounts) {
  const parts = r.auction.taken.map((x) => `${x} ${values[x]}`);
  if (r.hindsight.missions) parts.push(`mission ${r.hindsight.missions}`);
  return `${parts.join(' + ')} = ${r.hindsight.gems + r.hindsight.missions}`;
}
