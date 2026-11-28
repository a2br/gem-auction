// What the table says out loud as the game goes on (ui/announce.ts): each new
// line of the history (who bid what, who won, what was revealed), then your
// move when it comes to you. The table only draws; this is how a player who
// can't see it follows the game.

import { stakeSlots } from '../../ui/cards.ts';
import { announce } from '../../ui/announce.ts';
import { displayName, list } from '../../ui/html.ts';
import { pl } from './seat.ts';
import type { LogEntry, View } from '../../../game/types.ts';

// The history lines already said, as the last one (the log drops its oldest
// lines past 300, so its length alone can't say what is new), and the move
// already announced.
let heard: { line: LogEntry | null; log: LogEntry[]; move: string } | null = null;
const MAX_LINES = 6; // a skip to the end says only the last few

const same = (a: LogEntry, b: LogEntry) => a.round === b.round && a.text === b.text;

// The lines of the log not said yet. A log that went back (pass and play
// catching up from an earlier table) says nothing until it passes the point
// it had reached; one with nothing in common (a new game) says its last lines.
function newLines(log: LogEntry[], last: LogEntry | null, before: LogEntry[]): LogEntry[] {
  if (!last) return log;
  for (let i = log.length - 1; i >= 0; i--) if (same(log[i], last)) return log.slice(i + 1);
  const now = log[log.length - 1];
  if (now && before.some((l) => same(l, now))) return [];
  return log.slice(-MAX_LINES);
}

/** Your move, in a sentence, or '' when the table waits for someone else. */
function moveLine(g: View, kind: 'bid' | 'rps' | 'reveal' | null): string {
  const me = g.players.find((p) => p.id === g.me);
  if (!me || !kind) return '';
  const name = (id: string) => displayName(pl(g, id).name);
  if (kind === 'bid' && g.lot) {
    const lot = g.lot;
    const what = lot.kind === 'treasure' ? list(stakeSlots(g, lot).map((i) => g.gemOffer[i] || '').filter(Boolean))
      : lot.kind === 'loan' ? `the loan of ${lot.amount}` : `the investment +${lot.amount}`;
    return `Your bid on ${what}, 0 to ${me.bidCap}.`;
  }
  if (kind === 'rps' && g.rps) {
    const others = g.rps.tied.filter((id) => id !== me.id).map(name);
    const at = g.revealedBids ? ` at ${g.revealedBids[me.id]}` : '';
    return `Tie with ${list(others)}${at}: choose rock, paper or scissors.`;
  }
  if (kind === 'reveal') return 'You won. Reveal a gem from your hand.';
  return '';
}

/** Says what changed since the table was last drawn. kind: the move the table waits for from you. */
export function speakTable(g: View, kind: 'bid' | 'rps' | 'reveal' | null) {
  const log = g.log;
  const first = heard === null;
  const lines = first ? [] : newLines(log, heard?.line ?? null, heard?.log ?? []).slice(-MAX_LINES);
  const move = kind ? `${g.round}:${g.phase}:${g.rps ? g.rps.round : 0}:${kind}` : '';
  const said = lines.map((l) => l.text.replace(/ \(bot\)/g, ''));
  if (move && move !== heard?.move) said.push(moveLine(g, kind));
  heard = { line: log[log.length - 1] ?? null, log, move };
  announce(said.join(' '));
}

/** A new game on screen: its history so far is not read out. */
export function resetSpeech() { heard = null; }
