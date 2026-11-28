// Shared types: the game state, what each player sees of it, rooms and bots.
// Everything here is plain JSON. Game states are saved as they are (rooms.json
// on the server, localStorage in the browser), so changing a shape here means
// old saves must still load.

import type { Edition, GEM_TYPES, VALUE_CHARTS } from './config.ts';

export type Gem = (typeof GEM_TYPES)[number];
export type GemCounts = Record<Gem, number>;

export type ChartId = keyof typeof VALUE_CHARTS;
/** values[n] = coins per gem when n gems of that colour are in the value display. */
export interface Chart { name: string; values: number[] }

// Auction cards. `id` is the card's place in the unshuffled deck.
export interface TreasureSpec { kind: 'treasure'; gems: number }
export interface LoanSpec { kind: 'loan'; amount: number }
export interface InvestSpec { kind: 'invest'; amount: number }
export type CardSpec = TreasureSpec | LoanSpec | InvestSpec;
export type AuctionCard = CardSpec & { id: number };
/** The card on auction. A treasure also says how many gems it really wins (AUC-2b). */
export type Lot = ((TreasureSpec & { effectiveGems: number }) | LoanSpec | InvestSpec) & { id: number };

/** A mission showing its gems: exactly these colours, this many of each. */
export interface ColourMissionSpec { required: Partial<GemCounts>; reward: number }
/**
 * A mission of any colours (the printed cards with ? slots): groups[i] gems of
 * one colour each, every group a different colour. [2] = 2 of the same gem,
 * [1, 1, 1] = 3 different gems, [2, 2] = 2 pairs.
 */
export interface AnyMissionSpec { groups: number[]; reward: number }
export type MissionSpec = ColourMissionSpec | AnyMissionSpec;
/** `id` is the card's place in its edition's unshuffled deck. */
export type Mission = MissionSpec & { id: number };

export interface Player {
  id: string;
  name: string;
  isBot: boolean;
  /** Spendable coins; coins locked on investments are on the cards. */
  coins: number;
  /** Secret: gems that will go to the value display. */
  hand: Gem[];
  /** The collection: gems won, which score. */
  gems: GemCounts;
  loans: { id: number; amount: number }[];
  invests: { id: number; amount: number; locked: number }[];
  missions: Mission[];
}

export type Phase = 'bidding' | 'rps' | 'reveal' | 'over';
export type Rps = 'rock' | 'paper' | 'scissors';
export interface RpsThrow { name: string; choice: Rps }
export type TieBreak = 'tie-clockwise' | 'rps';

export interface LastAuction {
  round: number;
  lot: Lot;
  winner: string;
  bid: number;
  /** Everyone's bid, by player id. */
  bids: Record<string, number>;
  taken: Gem[];
  tieBreak: TieBreak | null;
  revealed: Gem | null;
  rpsHistory: RpsThrow[][] | null;
}

export interface LogEntry { round: number; text: string }

/** A finished round as everyone at the table saw it: what the history shows. */
export interface PastRound {
  auction: LastAuction;
  /** Missions taken at the end of the round. */
  claimed: { playerId: string; mission: Mission }[];
}

export interface Score {
  id: string;
  name: string;
  coins: number;
  gems: number;
  /** Negative: what the loans cost. */
  loans: number;
  invests: number;
  missions: number;
  total: number;
}
export interface Result { values: GemCounts; scores: Score[]; winners: string[] }

export interface GameState {
  version: number;
  seed: number;
  rngState: number;
  phase: Phase;
  /** The cards the game was dealt (config EDITIONS). Games saved before editions existed have none: edition 1. */
  edition?: Edition;
  chart: ChartId;
  /** In seating (clockwise) order. */
  players: Player[];
  gemDeck: Gem[];
  /** The two offer slots, first slot first. */
  gemOffer: [Gem | null, Gem | null];
  auctionDeck: AuctionCard[];
  missions: Mission[];
  valueDisplay: GemCounts;
  round: number;
  lot: Lot | null;
  /** Sealed bids of this round, by player id. */
  bids: Record<string, number>;
  /** Seat index of the previous auction's winner. */
  prevWinner: number | null;
  rps: { tied: number[]; choices: Record<string, Rps>; round: number; history: RpsThrow[][] } | null;
  pendingReveal: string | null;
  lastAuction: LastAuction | null;
  log: LogEntry[];
  /** Every finished round, in order. Games saved before it existed have none: their history is the log. */
  pastRounds?: PastRound[];
  result: Result | null;
  /** Secret until the game is over. Games saved before records existed have none. */
  record?: GameRecord;
}

/** Everything needed to deal a game again, plus every move made: replaying it rebuilds the game exactly. */
export interface GameRecord {
  v: 1;
  seed: number;
  /** As GameState.edition: none means edition 1. */
  edition?: Edition;
  chart: ChartId;
  seats: { id: string; name: string; isBot: boolean }[];
  /** Every move, as applied, in order. */
  actions: { playerId: string; action: Action }[];
}

/** A copy of the game state without its log, past rounds and record, which only grow. */
export type Snapshot = Omit<GameState, 'log' | 'pastRounds' | 'record'>;

/** One round of a game, looked back on (engine.review). */
export interface ReviewRound {
  round: number;
  /** The whole state when the lot was turned over (every hand, coins, collections), before anyone bid. */
  start: Snapshot;
  /** The auction (all bids, tie-break, winner, gems taken, gem revealed); null for a round still being bid on. */
  auction: LastAuction | null;
  /** Missions taken at the end of the round. */
  claimed: { playerId: string; mission: Mission }[];
  /** The highest bid other than the winner's. */
  second?: number | null;
  /** Finished games: what winning the lot did to the winner's final total. */
  hindsight?: { gems: number; missions: number; net: number };
}

/** Finished games: where a player's points came from. start + net of every lot won = total. */
export interface ReviewPlayer {
  id: string;
  start: number;
  paid: number;
  gems: number;
  missions: number;
  loanCost: number;
  investBonus: number;
  total: number;
}

/** A game walked through round by round, for replays and end-of-game insights. */
export interface Review {
  rounds: ReviewRound[];
  /** The state once the record runs out (game over for a finished game). */
  final: Snapshot;
  players: ReviewPlayer[] | null;
}

/** A move. Anything a player sends is checked by the engine before it is applied. */
export type Action =
  | { type: 'bid'; amount: number }
  | { type: 'rps'; choice: Rps }
  | { type: 'reveal'; gem: Gem };

/** One player as someone at the table sees them. */
export interface PlayerView {
  id: string;
  name: string;
  isBot: boolean;
  coins: number;
  locked: number;
  gems: GemCounts;
  loans: Player['loans'];
  invests: Player['invests'];
  missions: Mission[];
  handCount: number;
  /** Only your own hand; null for the others. */
  hand: Gem[] | null;
  /** Once the game is over: what the hand held (it went to the value display). */
  endReveal: Gem[] | null;
  hasBid: boolean;
  bidCap: number | null;
}
/** Yourself, as you see yourself: your hand is known. */
export type OwnPlayerView = PlayerView & { hand: Gem[] };

/** The game as one player sees it (engine.viewFor): no other hands, decks or sealed bids. */
export interface View {
  version: number;
  phase: Phase;
  chart: Chart & { id: ChartId };
  gemTypes: readonly Gem[];
  round: number;
  lot: Lot | null;
  gemOffer: [Gem | null, Gem | null];
  gemDeckCount: number;
  gemsLeft: number;
  auctionDeckCount: number;
  missions: Mission[];
  valueDisplay: GemCounts;
  currentValues: GemCounts;
  prevWinner: string | null;
  waitingOn: string[];
  rps: { tied: string[]; chosen: string[]; myChoice: Rps | null; round: number; history: RpsThrow[][] } | null;
  pendingReveal: string | null;
  /** All bids, shown together once a tie goes to rock-paper-scissors. */
  revealedBids: Record<string, number> | null;
  lastAuction: LastAuction | null;
  myBid: number | null;
  /** Whose view this is; null for a spectator. */
  me: string | null;
  players: PlayerView[];
  log: LogEntry[];
  /** Every finished round (nothing in them is secret); null for games saved before they were kept. */
  pastRounds: PastRound[] | null;
  result: Result | null;
  /** Only once the game is over, since it holds the seed and the sealed bids. */
  record: GameRecord | null;
}

export type Rng = () => number;

/** A computer player. It decides from its own seat's view only. */
export interface Bot {
  name: string;
  label: string;
  decide(view: View, rng: Rng): Action | null;
}

export interface Seat {
  id: string;
  name: string;
  isBot: boolean;
  /** Which bot plays the seat (a name in src/game/bots); seats saved before bots had names have none. */
  bot?: string;
  /**
   * The person's secret, never shown to the others (seat ids are: every
   * player sees them). On the server it signs API calls; in a peer-to-peer
   * room the guest sends it to take the seat back. Bots, people who left and
   * the peer-to-peer host have none, and so do guest seats taken before
   * guests had one (those still come back by id alone).
   */
  token?: string;
}

export interface Room {
  code: string;
  hostId: string;
  chart: ChartId;
  /** In seating (clockwise) order. */
  seats: Seat[];
  game: GameState | null;
}

export interface SeatView { id: string; name: string; isBot: boolean; bot: string | null; online: boolean }

/** What an invite link shows of a server room before joining (GET /api/room/:code/info). */
export interface RoomInfo { code: string; host: string | null; players: number; started: boolean; full: boolean }

/**
 * A room in a few words, for a player's "Your games" list. It is made from
 * that player's own view (room.summary), so it shows nothing the view hides.
 */
export interface RoomSummary {
  state: 'lobby' | 'playing' | 'over';
  /** The round being played, or the last one once over; 0 in the lobby. */
  round: number;
  /** Everyone seated, clockwise. */
  players: { name: string; isBot: boolean }[];
  /** The game waits for this player (a bid, rock-paper-scissors, a reveal). */
  yourMove: boolean;
  /** This player runs the lobby. */
  host: boolean;
  /** Once over: whether this player won (or shared the win); null before. */
  won: boolean | null;
}

/** POST /api/seats: for each room asked about, its summary or why the seat is gone. */
export interface SeatsAnswer {
  /** The server's code version (as RoomView.build). */
  build: string;
  /** By room code. gone: 'room', no such room (it ended, or expired); 'seat', the token is no longer seated there (removed by the host, or left mid-game). */
  seats: Record<string, { summary: RoomSummary } | { gone: 'room' | 'seat' }>;
}

/** A room as one player sees it. */
export interface RoomView {
  code: string;
  hostId: string;
  chart: ChartId;
  charts: Record<ChartId, Chart>;
  seats: SeatView[];
  me: string;
  /** Server rooms only: identifies the server's code, so pages can offer a reload after a deploy. */
  build?: string;
  game: View | null;
}
