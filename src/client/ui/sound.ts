// Sound effects, made on the spot with the Web Audio API: no audio files, so
// the single-file build stays a single file and the sounds can follow the
// game (each colour of gem has its note, coins chink at random pitches).
//
// The voices are functions of an audio context, so they play live here and
// can be rendered offline too. Notes come from one pentatonic scale, so
// sounds that overlap never clash.
//
// Browsers keep audio silent until the page is touched: the context starts on
// the first click or key press, and until then play() does nothing. Whether
// sound is on is the page's to say (pacing.ts keeps the setting).

import type { Gem } from '../../game/types.ts';

export type Sfx =
  | 'card' // a card slides across the table (dealt, drawn, a mission taken)
  | 'flip' // a card or bid token turns face up
  | 'coin' // a coin lands
  | 'gem' // a gem lands in a collection (its colour's note)
  | 'bell' // a gem is revealed onto the value board (climbs with the colour's count)
  | 'knock' // the auction is won
  | 'whoosh' // rock, paper, scissors
  | 'mission' // a mission is completed
  | 'end' // game over (brighter when you won)
  | 'turn'; // your move

export interface SfxOptions {
  gem?: Gem;
  /** For 'bell': how many of the colour are on the value board once it lands. */
  n?: number;
  /** For 'end': you are among the winners. */
  won?: boolean;
  /** Loudness, 0–1 (default 1). */
  gain?: number;
}

// C major pentatonic from C5 up
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093];
const GEM_STEP: Record<Gem, number> = { blue: 0, green: 1, pink: 2, purple: 3, yellow: 4 };
const note = (i: number) => SCALE[Math.max(0, Math.min(SCALE.length - 1, i))];

const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext) {
  let b = noises.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noises.set(ctx, b);
  }
  return b;
}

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
  return o;
}

/** Filtered noise through an envelope; the filter's frequency glides from f0 to f1. */
function hiss(ctx: BaseAudioContext, out: AudioNode, t: number, o: { type: BiquadFilterType; f0: number; f1: number; q: number; peak: number; attack: number; decay: number }) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = o.type;
  f.Q.value = o.q;
  f.frequency.setValueAtTime(o.f0, t);
  f.frequency.exponentialRampToValueAtTime(o.f1, t + o.attack + o.decay);
  src.connect(f).connect(env(ctx, out, t, o.peak, o.attack, o.decay));
  src.start(t, Math.random() * 0.3);
  src.stop(t + o.attack + o.decay + 0.05);
}

/** A struck bell or glass: inharmonic partials, the higher ones dying first. */
function strike(ctx: BaseAudioContext, out: AudioNode, t: number, f: number, peak: number, decay: number, partials: [ratio: number, gain: number][]) {
  for (const [r, g] of partials) tone(ctx, out, t, f * r, peak * g, 0.003, decay / Math.sqrt(r));
}

const VOICES: Record<Sfx, (ctx: BaseAudioContext, out: AudioNode, t: number, o: SfxOptions) => void> = {
  card(ctx, out, t) {
    hiss(ctx, out, t, { type: 'bandpass', f0: 1800, f1: 4200, q: 0.8, peak: 0.22, attack: 0.04, decay: 0.12 });
  },
  flip(ctx, out, t) {
    hiss(ctx, out, t, { type: 'bandpass', f0: 3200, f1: 1400, q: 1.2, peak: 0.4, attack: 0.002, decay: 0.05 });
    tone(ctx, out, t, 180, 0.18, 0.002, 0.04);
  },
  coin(ctx, out, t) {
    const f = 2000 + Math.random() * 600;
    strike(ctx, out, t, f, 0.12, 0.22, [[1, 1], [1.5, 0.6], [2.76, 0.35], [4.1, 0.2]]);
    hiss(ctx, out, t, { type: 'highpass', f0: 6000, f1: 6000, q: 0.7, peak: 0.08, attack: 0.001, decay: 0.02 });
  },
  gem(ctx, out, t, o) {
    const f = note(5 + (o.gem ? GEM_STEP[o.gem] : 0));
    strike(ctx, out, t, f, 0.16, 0.5, [[1, 1], [2.76, 0.3], [5.4, 0.12]]);
  },
  bell(ctx, out, t, o) {
    const f = note((o.gem ? GEM_STEP[o.gem] : 0) + Math.max(0, (o.n ?? 1) - 1));
    strike(ctx, out, t, f, 0.2, 1.4, [[1, 1], [2, 0.45], [2.76, 0.3], [4.07, 0.15], [5.4, 0.08]]);
    tone(ctx, out, t, f / 2, 0.08, 0.01, 0.9);
  },
  knock(ctx, out, t) {
    for (const dt of [0, 0.11]) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(170, t + dt);
      o.frequency.exponentialRampToValueAtTime(55, t + dt + 0.12);
      o.connect(env(ctx, out, t + dt, dt ? 0.35 : 0.5, 0.002, 0.16));
      o.start(t + dt);
      o.stop(t + dt + 0.25);
      hiss(ctx, out, t + dt, { type: 'lowpass', f0: 1800, f1: 400, q: 0.7, peak: 0.25, attack: 0.001, decay: 0.04 });
    }
  },
  whoosh(ctx, out, t) {
    hiss(ctx, out, t, { type: 'bandpass', f0: 350, f1: 2600, q: 1.6, peak: 0.5, attack: 0.12, decay: 0.16 });
  },
  mission(ctx, out, t) {
    [0, 2, 4, 5].forEach((s, i) => strike(ctx, out, t + i * 0.075, note(s), 0.12, 0.6, [[1, 1], [2, 0.3], [3, 0.1]]));
  },
  end(ctx, out, t, o) {
    // a chord swelling in; when you won, an arpeggio runs up to it first
    const chord = o.won ? [0, 2, 3, 5] : [0, 2, 3];
    let t0 = t;
    if (o.won) { [0, 2, 3, 5, 7].forEach((s, i) => strike(ctx, out, t + i * 0.09, note(s), 0.1, 0.5, [[1, 1], [2, 0.3]])); t0 = t + 0.45; }
    for (const s of chord) {
      tone(ctx, out, t0, note(s) / 2, 0.07, 0.25, 1.8, 'triangle');
      tone(ctx, out, t0, note(s), 0.03, 0.3, 1.6);
    }
  },
  turn(ctx, out, t) {
    strike(ctx, out, t, note(3), 0.12, 0.6, [[1, 1], [2, 0.25]]);
    strike(ctx, out, t + 0.13, note(5), 0.12, 0.9, [[1, 1], [2, 0.25]]);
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
      master.gain.value = 0.6;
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
