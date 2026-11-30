// Sound effects, made on the spot with the Web Audio API: no audio files, so
// the single-file build stays a single file and the sounds can follow the
// game (bids climb the scale as they come in, each gem colour has its note).
// Few and quiet: only what matters to the game sounds, not every card moving.
//
// The voices are functions of an audio context, so they play live here and
// can be rendered offline too.
//
// Browsers keep audio silent until the page is touched: the context starts on
// the first click or key press, and until then play() does nothing. Whether
// sound is on is the page's to say (pacing.ts keeps the setting).

import type { Gem } from '../../game/types.ts';

export type Sfx =
  | 'bid' // a bid is placed: one step up the scale per bid in (n), yours too
  | 'win' // the auction is won: the sequence carries on up and settles
  | 'bell' // a gem is revealed onto the value board (its colour's note, up with its count)
  | 'mission' // a mission is completed
  | 'end' // game over (a run up to the chord when you won)
  | 'turn'; // your move

export interface SfxOptions {
  gem?: Gem;
  /** For 'bid': how many bids are in with this one. For 'win': how many bids there were. For 'bell': how many of the colour are on the value board once it lands. */
  n?: number;
  /** For 'end': you are among the winners. */
  won?: boolean;
  /** Loudness, 0–1 (default 1). */
  gain?: number;
}

// Every sound is a soft note (sines, whole-number overtones) from this one
// scale, C major pentatonic from C4 up, so whatever overlaps still sounds
// like one piece. No noise, no drums.
const SCALE = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
const GEM_STEP: Record<Gem, number> = { blue: 0, green: 1, pink: 2, purple: 3, yellow: 4 };
const note = (i: number) => SCALE[Math.max(0, Math.min(SCALE.length - 1, i))];

/** A gain node that rises to `peak` in `attack` seconds at t, then decays exponentially over `decay`. */
function env(ctx: BaseAudioContext, out: AudioNode, t: number, peak: number, attack: number, decay: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}

/** A sine (or other wave) at `f` through an envelope. */
function tone(ctx: BaseAudioContext, out: AudioNode, t: number, f: number, peak: number, attack: number, decay: number, type: OscillatorType = 'sine') {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.connect(env(ctx, out, t, peak, attack, decay));
  o.start(t);
  o.stop(t + attack + decay + 0.05);
}

/** A soft plucked note: the tone and a little of its octave, which fades first. */
function pluck(ctx: BaseAudioContext, out: AudioNode, t: number, f: number, peak: number, decay: number) {
  tone(ctx, out, t, f, peak, 0.008, decay);
  tone(ctx, out, t, f * 2, peak * 0.2, 0.008, decay * 0.5);
}

const VOICES: Record<Sfx, (ctx: BaseAudioContext, out: AudioNode, t: number, o: SfxOptions) => void> = {
  bid(ctx, out, t, o) {
    pluck(ctx, out, t, note((o.n ?? 1) - 1), 0.16, 0.35);
  },
  win(ctx, out, t, o) {
    const n = o.n ?? 3;
    pluck(ctx, out, t, note(n), 0.15, 0.5);
    pluck(ctx, out, t + 0.12, note(n + 2), 0.15, 0.8);
  },
  bell(ctx, out, t, o) {
    const f = note(5 + (o.gem ? GEM_STEP[o.gem] : 0) + Math.max(0, (o.n ?? 1) - 1));
    tone(ctx, out, t, f, 0.16, 0.01, 1.1);
    tone(ctx, out, t, f * 2, 0.04, 0.01, 0.6);
    tone(ctx, out, t, f / 2, 0.05, 0.02, 0.9);
  },
  mission(ctx, out, t) {
    [5, 7, 8, 10].forEach((s, i) => pluck(ctx, out, t + i * 0.09, note(s), 0.1, 0.5));
  },
  end(ctx, out, t, o) {
    // a chord swelling in; when you won, a run up to it first
    let t0 = t;
    if (o.won) { [5, 6, 7, 8, 10].forEach((s, i) => pluck(ctx, out, t + i * 0.1, note(s), 0.09, 0.45)); t0 = t + 0.5; }
    for (const s of [0, 2, 3, 5]) tone(ctx, out, t0, note(s), 0.05, 0.35, 2.0, 'triangle');
  },
  turn(ctx, out, t) {
    pluck(ctx, out, t, note(8), 0.12, 0.5);
    pluck(ctx, out, t + 0.14, note(10), 0.12, 0.8);
  },
};

/** Plays a voice on any context (live, or offline to render it) into `out`, at time t. */
export function voice(ctx: BaseAudioContext, out: AudioNode, name: Sfx, t: number, o: SfxOptions = {}) {
  const g = ctx.createGain();
  g.gain.value = o.gain ?? 1;
  g.connect(out);
  VOICES[name](ctx, g, t, o);
}

/** The voices' names, for rendering them all. */
export const SFX = Object.keys(VOICES) as Sfx[];

// ---------- live ----------

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const lastAt = new Map<Sfx, number>();
let recent: number[] = []; // start times of the voices still sounding (roughly)

// Started (or resumed: phones suspend it in the background) by a click or a key.
function wake() {
  const AC = window.AudioContext;
  if (!AC) return;
  try {
    if (!ctx) {
      ctx = new AC({ latencyHint: 'interactive' });
      // one limiter for everything, so a pile of gems landing together never clips
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -14;
      limit.knee.value = 8;
      limit.ratio.value = 6;
      limit.attack.value = 0.003;
      limit.release.value = 0.2;
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(limit).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  } catch { ctx = null; master = null; }
}
if (typeof document !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(ev, wake, { capture: true, passive: true });
}

/** Plays a sound now (nothing until the page has been touched, or without Web Audio). */
export function play(name: Sfx, o: SfxOptions = {}) {
  if (!ctx || !master || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  // the same sound twice within 25 ms is one sound; past a dozen voices at
  // once, the rest are dropped (a game of bots on fast, the deal)
  if (now - (lastAt.get(name) ?? -1) < 0.025) return;
  recent = recent.filter((s) => now - s < 0.3);
  if (recent.length >= 12) return;
  lastAt.set(name, now);
  recent.push(now);
  try { voice(ctx, master, name, now + 0.005, o); } catch (e) { console.error('sound failed', e); }
}
