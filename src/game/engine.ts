// Pure rules engine. All state lives in a plain JSON object; every mutation
// goes through applyAction(), which throws a RuleError on illegal moves.
// Rule IDs from the spec are cited in comments.

import * as C from './config.ts';
import { isRecord } from './util.ts';
import type {
  Action, GameRecord, GameState, Gem, Lot, Mission, PastRound, Player, Review, ReviewPlayer, ReviewRound, Rng, Rps, Snapshot, TieBreak, View,
} from './types.ts';

export class RuleError extends Error {}

export function makeRng(seed: number): Rng {
  // mulberry32
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const emptyGemCounts = () => C.gemRecord(() => 0);

/**
 * players: in seating (clockwise) order.
 * opts.chart: 'A'..'E' (default A); opts.seed: for a repeatable game;
 * opts.edition: the cards to deal (default: the current edition; replays
 * pass the one the game was dealt).
 */
export function createGame(players: { id: string; name: string; isBot?: boolean }[], opts: { chart?: string; seed?: number; edition?: number } = {}): GameState {
  const n = players.length;
  if (n < 3 || n > 5) throw new RuleError('This game needs 3 to 5 players.');
  const chart = opts.chart || 'A'; // SETUP-3
  if (!C.isChartId(chart)) throw new RuleError('Unknown value chart.');
  const edition = opts.edition ?? C.EDITION;
  if (!C.isEdition(edition)) throw new RuleError('Unknown edition of the cards.');
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = makeRng(seed);
  const setup = C.SETUP_BY_PLAYER_COUNT[n];

  // SETUP-1
  let gemDeck = shuffle(C.GEM_TYPES.flatMap((g) => new Array<Gem>(C.PER_TYPE).fill(g)), rng);
  const auctionDeck = shuffle(C.AUCTION_DECK.map((c, i) => ({ id: i, ...c })), rng);
  const missionDeck = shuffle(C.EDITIONS[edition].missions().map((m, i) => ({ id: i, ...m })), rng);

  // SETUP-2
  const ps = players.map((p): Player => {
    const hand = gemDeck.slice(0, setup.handGems);
    gemDeck = gemDeck.slice(setup.handGems);
    return {
      id: p.id, name: p.name, isBot: !!p.isBot,
      coins: setup.coins,
      hand,
      gems: emptyGemCounts(),
      loans: [], invests: [], missions: [],
    };
  });

  // SETUP-5
  const gemOffer: GameState['gemOffer'] = [gemDeck[0] ?? null, gemDeck[1] ?? null];
  gemDeck = gemDeck.slice(2);

  const state: GameState = {
    version: 0,
    seed, rngState: 0,
    phase: 'bidding',
    edition,
    chart,
    players: ps,
    gemDeck,
    gemOffer, // [first, second]
    auctionDeck, // SETUP-6
    missions: missionDeck.slice(0, 4), // SETUP-4
    valueDisplay: emptyGemCounts(),
    round: 0,
    lot: null,
    bids: {},
    prevWinner: null, // seat index
    rps: null,
    pendingReveal: null,
    lastAuction: null,
    log: [],
    pastRounds: [],
    result: null,
    // Everything needed to deal this exact game again, plus every move made
    // (see "game record" below). Secret until the game is over.
    record: {
      v: 1, seed, edition, chart,
      seats: ps.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot })),
      actions: [], // [{ playerId, action }] in the order they were applied
    },
  };
  startRound(state);
  return state;
}

// ---------- helpers ----------

const seatOf = (s: GameState, pid: string) => {
  const i = s.players.findIndex((p) => p.id === pid);
  if (i < 0) throw new RuleError('You are not seated in this game.');
  return i;
};
export const gemsLeft = (s: GameState) => s.gemDeck.length + s.gemOffer.filter(Boolean).length;
const lockedCoins = (p: Player) => p.invests.reduce((a, c) => a + c.locked, 0);
const log = (s: GameState, text: string) => { s.log.push({ round: s.round, text }); if (s.log.length > 300) s.log.shift(); };
/** The value chart in play, from the cards the game was dealt. */
const chartOf = (s: GameState) => C.EDITIONS[s.edition ?? 1].charts[s.chart];
export const gemValue = (s: GameState, type: Gem) => {
  // Charts stop at 5 revealed: with all six revealed nobody holds the colour,
  // so the number used then (the last one) never counts.
  const v = chartOf(s).values;
  return v[Math.min(s.valueDisplay[type], v.length - 1)];
};

export function bidCap(s: GameState, p: Player) {
  // BID-3 / BID-7. p.coins is already unlocked coins (locked coins live on invest cards).
  return p.coins + (s.lot && s.lot.kind === 'loan' ? s.lot.amount : 0);
}

function describeLot(lot: Lot) {
  if (lot.kind === 'treasure') return `Treasure (${lot.effectiveGems} gem${lot.effectiveGems > 1 ? 's' : ''})`;
  if (lot.kind === 'loan') return `Loan of ${lot.amount}`;
  return `Investment of ${lot.amount}`;
}

// ---------- round flow ----------

function startRound(s: GameState): void {
  const card = s.auctionDeck.shift(); // AUC-1
  if (!card) {
    // UNSPECIFIED in the source: auction deck exhausted with gems left. Cannot happen
    // with the default deck (treasure gems > gems in play); end the game if it does.
    log(s, 'The auction deck is empty; the game ends.');
    return endGame(s);
  }
  s.round += 1;
  const lot: Lot = card.kind === 'treasure'
    ? { ...card, effectiveGems: Math.min(card.gems, gemsLeft(s)) } // AUC-2b
    : { ...card };
  s.lot = lot;
  s.bids = {};
  s.rps = null;
  s.pendingReveal = null;
  s.phase = 'bidding';
  log(s, `Round ${s.round}: ${describeLot(lot)} is up for auction.`);
}

function placeBid(s: GameState, seat: number, amount: number) {
  if (s.phase !== 'bidding') throw new RuleError('Bidding is closed.');
  if (!Number.isInteger(amount) || amount < 0) throw new RuleError('A bid must be a whole number ≥ 0.'); // BID-1
  const p = s.players[seat];
  const cap = bidCap(s, p);
  if (amount > cap) throw new RuleError(`You can bid at most ${cap}.`); // BID-3
  if (s.bids[p.id] !== undefined) throw new RuleError('You have already bid.');
  s.bids[p.id] = amount;
  if (Object.keys(s.bids).length === s.players.length) resolveBids(s);
}

function resolveBids(s: GameState): void {
  const amounts = s.players.map((p) => s.bids[p.id]);
  const max = Math.max(...amounts);
  const tied = s.players.map((_, i) => i).filter((i) => amounts[i] === max);
  log(s, 'Bids: ' + s.players.map((p) => `${p.name} ${s.bids[p.id]}`).join(', ') + '.');
  if (tied.length === 1) return awardLot(s, tied[0], max, null);
  if (s.prevWinner === null) {
    // BID-6
    s.phase = 'rps';
    s.rps = { tied, choices: {}, round: 1, history: [] };
    log(s, `Tie at ${max} in the first auction: ${tied.map((i) => s.players[i].name).join(', ')} play rock-paper-scissors.`);
    return;
  }
  // BID-5: closest clockwise from the previous winner; the previous winner themselves
  // comes last (a full turn around the table).
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (s.prevWinner + k) % n;
    if (tied.includes(i)) return awardLot(s, i, max, 'tie-clockwise');
  }
}

const BEATS: Record<Rps, Rps> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
export const isRps = (x: unknown): x is Rps => typeof x === 'string' && Object.hasOwn(BEATS, x);

/** Returns the choice, once it is known to be one. */
function playRps(s: GameState, seat: number, choice: unknown): Rps {
  const rps = s.rps;
  if (s.phase !== 'rps' || !rps) throw new RuleError('No rock-paper-scissors in progress.');
  if (!isRps(choice)) throw new RuleError('Choose rock, paper or scissors.');
  if (!rps.tied.includes(seat)) throw new RuleError('You are not part of this tie-break.');
  const pid = s.players[seat].id;
  if (rps.choices[pid]) throw new RuleError('You have already chosen.');
  rps.choices[pid] = choice;
  if (Object.keys(rps.choices).length < rps.tied.length) return choice;

  const picks = rps.tied.map((i) => ({ i, c: rps.choices[s.players[i].id] }));
  rps.history.push(picks.map(({ i, c }) => ({ name: s.players[i].name, choice: c })));
  log(s, 'Rock-paper-scissors: ' + picks.map(({ i, c }) => `${s.players[i].name} ${c}`).join(', ') + '.');
  const shapes = [...new Set(picks.map((x) => x.c))];
  if (shapes.length === 2) {
    const win = BEATS[shapes[0]] === shapes[1] ? shapes[0] : shapes[1];
    const winners = picks.filter((x) => x.c === win).map((x) => x.i);
    if (winners.length === 1) {
      const bid = s.bids[s.players[winners[0]].id];
      awardLot(s, winners[0], bid, 'rps');
      return choice;
    }
    rps.tied = winners;
  }
  rps.choices = {};
  rps.round += 1;
  return choice;
}

function awardLot(s: GameState, seat: number, bid: number, tieBreak: TieBreak | null): void {
  const p = s.players[seat];
  const lot = s.lot;
  if (!lot) throw new Error('No lot is on auction.'); // cannot happen: bidding always has a lot
  const taken: Gem[] = [];
  if (lot.kind === 'treasure') {
    // AUC-2 / AUC-2a: take from the first slot first. BID-4: pay bid.
    p.coins -= bid;
    for (let k = 0; k < lot.effectiveGems; k++) {
      const idx = s.gemOffer[0] ? 0 : 1;
      const g = s.gemOffer[idx];
      if (!g) break;
      s.gemOffer[idx] = null;
      p.gems[g] += 1; // ZONE-3
      taken.push(g);
    }
    // REPL-2 / REPL-3 / REPL-4 (done now; it does not interact with step 3)
    const remaining = s.gemOffer.filter(Boolean);
    s.gemOffer = [remaining[0] ?? null, remaining[1] ?? null];
    for (let k = 0; k < 2; k++) {
      if (!s.gemOffer[k] && s.gemDeck.length) s.gemOffer[k] = s.gemDeck.shift() ?? null;
    }
  } else if (lot.kind === 'loan') {
    p.coins += lot.amount - bid; // AUC-3
    p.loans.push({ id: lot.id, amount: lot.amount });
  } else {
    p.coins -= bid; // AUC-4: the bid goes onto the card as locked coins
    p.invests.push({ id: lot.id, amount: lot.amount, locked: bid });
  }
  const why = tieBreak === 'tie-clockwise' ? ' (tie broken clockwise from the previous winner)'
    : tieBreak === 'rps' ? ' (won at rock-paper-scissors)' : '';
  const what = lot.kind === 'treasure' ? `, taking ${taken.join(' + ') || 'nothing'}` : '';
  log(s, `${p.name} wins ${describeLot(lot)} for ${bid}${why}${what}.`);
  s.lastAuction = { round: s.round, lot, winner: p.id, bid, bids: { ...s.bids }, taken, tieBreak, revealed: null,
    rpsHistory: s.rps ? s.rps.history.slice() : null };
  s.prevWinner = seat;
  s.rps = null;

  // HAND-1 / HAND-3
  if (p.hand.length > 0) {
    s.phase = 'reveal';
    s.pendingReveal = p.id;
  } else {
    log(s, `${p.name} has no gems in hand to reveal.`);
    finishRound(s);
  }
}

/** Returns the gem revealed. */
function revealGem(s: GameState, seat: number, gem: unknown): Gem {
  const la = s.lastAuction;
  if (s.phase !== 'reveal' || !la) throw new RuleError('Nothing to reveal right now.');
  const p = s.players[seat];
  if (s.pendingReveal !== p.id) throw new RuleError('Only the auction winner reveals a gem.');
  const idx = p.hand.findIndex((h) => h === gem);
  if (idx < 0) throw new RuleError('That gem is not in your hand.');
  const [g] = p.hand.splice(idx, 1);
  s.valueDisplay[g] += 1; // HAND-1 / HAND-2
  la.revealed = g;
  log(s, `${p.name} reveals a ${g} gem to the value display.`);
  finishRound(s);
  return g;
}

function claimMissions(s: GameState): PastRound['claimed'] {
  // MISS-1..4. MISS-5 (simultaneous qualification) is UNSPECIFIED; only the auction
  // winner's collection changes in a round so it cannot arise, but if it did the
  // player closest clockwise starting with the auction winner gets it.
  const n = s.players.length;
  const start = s.prevWinner ?? 0;
  const claimed: PastRound['claimed'] = [];
  for (let k = 0; k < n; k++) {
    const p = s.players[(start + k) % n];
    for (const m of s.missions.slice()) {
      if (C.missionDone(m, p.gems)) {
        s.missions = s.missions.filter((x) => x !== m);
        p.missions.push(m);
        claimed.push({ playerId: p.id, mission: m });
        log(s, `${p.name} completes a mission (${missionText(m)}) worth ${m.reward}.`);
      }
    }
  }
  return claimed;
}

const missionText = (m: Mission) => (C.isAnyMission(m) ? C.anyMissionText(m.groups) : C.missionNeeds(m).map(([g, c]) => `${c}× ${g}`).join(', '));

function finishRound(s: GameState): void {
  s.pendingReveal = null;
  const claimed = claimMissions(s); // step 5
  // the history; lastAuction is this round's (awardLot set it, nothing changes it after)
  if (s.pastRounds && s.lastAuction) s.pastRounds.push({ auction: { ...s.lastAuction }, claimed });
  if (gemsLeft(s) === 0) return endGame(s); // END-1
  startRound(s);
}

function endGame(s: GameState) {
  // END-2
  for (const p of s.players) {
    for (const g of p.hand) s.valueDisplay[g] += 1;
    if (p.hand.length) log(s, `${p.name} reveals ${p.hand.join(', ')} from hand.`);
  }
  s.phase = 'over';
  s.lot = null;
  s.bids = {};
  const values = C.gemRecord((g) => gemValue(s, g));
  const scores = s.players.map((p) => {
    const gems = C.GEM_TYPES.reduce((a, g) => a + p.gems[g] * values[g], 0); // SCORE-2
    const loans = p.loans.reduce((a, l) => a + l.amount, 0); // SCORE-3
    const invests = p.invests.reduce((a, c) => a + c.locked + c.amount, 0); // SCORE-4
    const missions = p.missions.reduce((a, m) => a + m.reward, 0); // SCORE-5
    // SCORE-8 UNSPECIFIED: totals may go below 0.
    return { id: p.id, name: p.name, coins: p.coins, gems, loans: -loans, invests, missions,
      total: p.coins + gems - loans + invests + missions };
  });
  const best = Math.max(...scores.map((x) => x.total));
  // SCORE-7 UNSPECIFIED: tied players share the victory.
  const won = scores.filter((x) => x.total === best);
  const winners = won.map((x) => x.id);
  s.result = { values, scores, winners };
  log(s, `Game over. ${won.map((x) => x.name).join(' & ')} win${winners.length > 1 ? '' : 's'} with ${best} coins.`);
}

// ---------- public API ----------

/** Applies a move from a player. `action` is whatever they sent: it is checked here. */
export function applyAction(s: GameState, playerId: string, action: unknown): GameState {
  if (s.phase === 'over') throw new RuleError('The game is over.');
  const seat = seatOf(s, playerId);
  const a = isRecord(action) ? action : {};
  let done: Action; // the move as applied, without whatever else the client sent
  switch (a.type) {
    case 'bid': { const amount = Number(a.amount); placeBid(s, seat, amount); done = { type: 'bid', amount }; break; }
    case 'rps': done = { type: 'rps', choice: playRps(s, seat, a.choice) }; break;
    case 'reveal': done = { type: 'reveal', gem: revealGem(s, seat, a.gem) }; break;
    default: throw new RuleError('Unknown action.');
  }
  // Illegal moves throw above before changing anything, so only applied moves
  // are recorded. Games saved before records existed have none.
  if (s.record) s.record.actions.push({ playerId, action: done });
  s.version += 1;
  return s;
}

/** Who must still act. */
export function waitingOn(s: GameState): string[] {
  if (s.phase === 'bidding') return s.players.filter((p) => s.bids[p.id] === undefined).map((p) => p.id);
  const rps = s.rps;
  if (s.phase === 'rps' && rps) return rps.tied.map((i) => s.players[i].id).filter((id) => !rps.choices[id]);
  if (s.phase === 'reveal' && s.pendingReveal !== null) return [s.pendingReveal];
  return [];
}

/** The state as seen by one player (null = spectator). Hides hands, decks, sealed bids. */
export function viewFor(s: GameState, playerId: string | null): View {
  const over = s.phase === 'over';
  return {
    version: s.version,
    phase: s.phase,
    chart: { id: s.chart, ...chartOf(s) },
    gemTypes: C.GEM_TYPES,
    round: s.round,
    lot: s.lot,
    gemOffer: s.gemOffer,
    gemDeckCount: s.gemDeck.length,
    gemsLeft: gemsLeft(s),
    auctionDeckCount: s.auctionDeck.length,
    missions: s.missions,
    valueDisplay: s.valueDisplay,
    currentValues: C.gemRecord((g) => gemValue(s, g)),
    prevWinner: s.prevWinner === null ? null : s.players[s.prevWinner].id,
    waitingOn: waitingOn(s),
    rps: s.rps && {
      tied: s.rps.tied.map((i) => s.players[i].id),
      chosen: Object.keys(s.rps.choices),
      myChoice: playerId === null ? null : s.rps.choices[playerId] || null,
      round: s.rps.round,
      history: s.rps.history,
    },
    pendingReveal: s.pendingReveal,
    revealedBids: s.phase === 'rps' ? { ...s.bids } : null, // bids are shown together once all are in
    lastAuction: s.lastAuction,
    myBid: playerId === null ? null : s.bids[playerId] ?? null,
    me: playerId,
    players: s.players.map((p) => ({
      id: p.id, name: p.name, isBot: p.isBot,
      coins: p.coins,
      locked: lockedCoins(p),
      gems: p.gems,
      loans: p.loans, invests: p.invests, missions: p.missions,
      // At the end every hand goes face up into the value display (END-2): the
      // hands are then empty on the table; endReveal says what each one held.
      handCount: over ? 0 : p.hand.length,
      hand: over ? [] : p.id === playerId ? p.hand.slice().sort() : null, // ZONE: hand is private
      endReveal: over ? p.hand.slice().sort() : null,
      hasBid: s.bids[p.id] !== undefined,
      bidCap: s.phase === 'bidding' ? bidCap(s, p) : null,
    })),
    log: s.log.slice(-80),
    pastRounds: s.pastRounds ?? null,
    result: s.result,
    // The record holds the seed (hence every hand and the deck order) and the
    // sealed bids, so it is only shown once nothing is secret any more.
    record: over && s.record ? s.record : null,
  };
}

// ---------- game record and replay ----------
// createGame() is deterministic given the seats, the seed, the chart and the
// edition of the cards, and every change after it goes through applyAction().
// So running the same moves again from the recorded seed rebuilds any moment
// of the game exactly as it was played: a replay can never disagree with what
// happened. A record without an edition is from before editions: edition 1.

const snapshot = (s: GameState): Snapshot => {
  const { log: _log, pastRounds: _past, record: _record, ...rest } = s; // these only grow; not needed per round
  return JSON.parse(JSON.stringify(rest));
};

/** The game rebuilt from its record, after its first `steps` moves (all by default). */
export function replay(record: GameRecord, steps = Infinity): GameState {
  const s = createGame(record.seats, { seed: record.seed, chart: record.chart, edition: record.edition ?? 1 });
  for (const { playerId, action } of record.actions.slice(0, steps)) applyAction(s, playerId, action);
  return s;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * The game walked through round by round, for replays and end-of-game insights
 * (the Review type says what each part holds). For a finished game, hindsight
 * says what winning each lot did to the winner's final total: gems = the gems
 * taken at their final values, missions = rewards of missions completed that
 * round, net = gems + missions − bid for a treasure, missions − bid for a loan
 * (AUC-3: it is repaid in full), missions + bonus for an investment (AUC-4: the
 * locked bid comes back). players: the same, summed per player; start + net of
 * every lot won = total.
 */
export function review(record: GameRecord): Review {
  const s = createGame(record.seats, { seed: record.seed, chart: record.chart, edition: record.edition ?? 1 });
  const rounds: ReviewRound[] = [];
  const newRound = (): ReviewRound => ({ round: s.round, start: snapshot(s), auction: null, claimed: [] });
  let cur = newRound();
  for (const { playerId, action } of record.actions) {
    applyAction(s, playerId, action);
    if (s.phase !== 'over' && s.round === cur.round) continue;
    // The round is complete: lastAuction describes it (startRound leaves it).
    const before = cur.start.players;
    cur.auction = s.lastAuction && s.lastAuction.round === cur.round ? JSON.parse(JSON.stringify(s.lastAuction)) : null;
    cur.claimed = s.players.flatMap((p, i) => p.missions.slice(before[i].missions.length).map((m) => ({ playerId: p.id, mission: m })));
    rounds.push(cur);
    if (s.phase !== 'over') cur = newRound();
  }
  if (s.phase !== 'over') rounds.push(cur); // an unfinished game: the round being bid on

  const result = s.result; // set once the game is over
  for (const r of rounds) {
    const a = r.auction;
    if (!a) continue;
    const others = Object.entries(a.bids).filter(([id]) => id !== a.winner).map(([, b]) => b);
    r.second = others.length ? Math.max(...others) : null;
    if (!result) continue;
    const gems = sum(a.taken.map((g) => result.values[g]));
    const missions = sum(r.claimed.filter((c) => c.playerId === a.winner).map((c) => c.mission.reward));
    const lotNet = a.lot.kind === 'treasure' ? gems - a.bid : a.lot.kind === 'loan' ? -a.bid : a.lot.amount;
    r.hindsight = { gems, missions, net: lotNet + missions };
  }

  const players = result ? s.players.map((p, i): ReviewPlayer => {
    const won = rounds.flatMap((r) => (r.auction && r.auction.winner === p.id && r.hindsight ? [{ auction: r.auction, hindsight: r.hindsight }] : []));
    const of = (kind: Lot['kind']) => won.filter((w) => w.auction.lot.kind === kind);
    const row = {
      id: p.id,
      start: rounds[0].start.players[i].coins,
      paid: sum(of('treasure').map((w) => w.auction.bid)),
      gems: sum(won.map((w) => w.hindsight.gems)),
      missions: sum(won.map((w) => w.hindsight.missions)),
      loanCost: sum(of('loan').map((w) => w.auction.bid)),
      investBonus: sum(won.map((w) => (w.auction.lot.kind === 'invest' ? w.auction.lot.amount : 0))),
    };
    return { ...row, total: row.start - row.paid + row.gems + row.missions - row.loanCost + row.investBonus };
  }) : null;

  return { rounds, final: snapshot(s), players };
}
