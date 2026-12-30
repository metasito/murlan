// What the web and native engines agree on: each keeps only its own context, clock and loading.
import { TAKES, type SoundFile, type SoundId, type SoundSpec } from "./soundAssets.ts";

export type Bus = "sfx" | "sting" | "music";
export type AudioState = "running" | "suspended" | "failed";
export interface EngineStats {
  audioMs: number;
  plays: number;
  dropped: number;
  rebuilds: number;
  /** Music loops held: decoded on web, open file streams on native. At most the playing, the fading and the opening one. */
  resident: number;
  /** Decoded effect bytes held, against `EFFECT_CACHE_CAP_BYTES`. */
  effectBytes: number;
}
export interface PlayOptions {
  /** `performance.now()` ms at which the hit is heard, dropped if already past; absent, the whole sound starts now. */
  at?: number;
  gain?: number;
  /** Over the sound's own pitch. */
  rate?: number;
  bus?: Bus;
  /** `performance.now()` ms at which the sound fades out, if it runs that long. */
  until?: number;
}

export const BUSES: readonly Bus[] = ["sfx", "sting", "music"];
/**
 * Every bus sums through this -3 dB master, so a sting over an effect over the
 * music has 3 dB more room before the destination clips. It is staging, not a
 * limiter — the native library has no dynamics node (ADR-0009), and a web-only
 * compressor would make the two engines sound unlike each other (ADR-0029).
 */
export const MASTER_GAIN = 0.708;
/**
 * The loops as mastered are 4.5 LU apart (menu -18 LUFS, hand -22.5, peaks
 * -1.3 and -5.0 dBTP), so each deck fades to its own trim and both land at
 * about -21.1 LUFS before the slider and the master, peaks at -7.4 and
 * -6.6 dBTP with the slider full. The trim rides the deck, not the bus, so a
 * crossfade never re-levels the loop on its way out.
 */
export const TRACK_GAIN = { menu: 0.7, hand: 1.175 } as const;
export const LATE_MS = 10;
export const MUSIC_CROSSFADE_MS = 600;
export const TRIM_TAU_S = 0.05;
const GAIN_JITTER = 0.08;
const PITCH_JITTER = 0.04;
const RAMP_TAUS = 3;
const FADE_TAUS = 5;
const UNTIL_FADE_S = 0.25;

const ONSET_DB = -40;
const HIT_DB = -14;
/** A sound that takes longer than this to reach its hit swells rather than hits, and is timed by its onset. */
export const MAX_HIT_LEAD_S = 0.07;
const PEAK_STRIDE = 4;

interface Pcm {
  duration: number;
  sampleRate: number;
  length?: number;
  numberOfChannels?: number;
  getChannelData(channel: number): Float32Array;
}

/** Float32 PCM a decoded buffer holds: frames × channels × 4 bytes. */
export function decodedBytes(buffer: Pcm): number {
  const frames = buffer.length ?? Math.round(buffer.duration * buffer.sampleRate);
  return frames * (buffer.numberOfChannels ?? 1) * 4;
}

/** A decoded effect, with where its sound begins and where its hit falls, in seconds into the buffer. */
export interface Effect<B extends Pcm> {
  buffer: B;
  onset: number;
  hit: number;
}

// Measured, never tabled: how much of an MP3's encoder delay a decoder trims differs by platform.
export function rawLead(buffer: Pcm): { onset: number; hit: number } {
  const pcm = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < pcm.length; i += PEAK_STRIDE) {
    const v = Math.abs(pcm[i]);
    if (v > peak) peak = v;
  }
  if (peak === 0) return { onset: 0, hit: 0 };
  const firstOver = (db: number, from: number) => {
    const floor = peak * 10 ** (db / 20);
    let i = from;
    while (i < pcm.length && Math.abs(pcm[i]) < floor) i++;
    return i;
  };
  const onset = firstOver(ONSET_DB, 0);
  return { onset: onset / buffer.sampleRate, hit: firstOver(HIT_DB, onset) / buffer.sampleRate };
}

export function effectOf<B extends Pcm>(buffer: B): Effect<B> {
  const { onset, hit } = rawLead(buffer);
  return { buffer, onset, hit: hit - onset <= MAX_HIT_LEAD_S ? hit : onset };
}

/**
 * Where in its buffer a cue starts, and in how many seconds, for its hit to sound `ahead` seconds from now.
 * With too little time left it starts now, part of the way to its hit. `ahead` null starts the whole sound now.
 */
export function cueStart(e: Effect<Pcm>, rate: number, ahead: number | null): { delay: number; offset: number } {
  if (ahead === null) return { delay: 0, offset: e.onset };
  const early = ahead - (e.hit - e.onset) / rate;
  return { delay: Math.max(0, early), offset: Math.min(e.hit, e.onset + Math.max(0, -early) * rate) };
}

/** From a cue's hit, which is what falls on its `at`, to its end. */
export function msFromHit(e: Effect<Pcm> | undefined, spec: SoundSpec): number {
  return e ? ((e.buffer.duration - e.hit) * 1000) / (spec.rate ?? 1) : 0;
}

/**
 * The decoded-effects ceiling. The 37 files measure 27.53 frame-seconds of mono
 * audio (`tests/tooling/decodedAudioBudget.test.ts`, encoder padding included,
 * since how much of it a decoder trims differs by platform): 5.04 MiB decoded at
 * 48 kHz, 10.08 MiB if a decoder upmixes to stereo. The cap sits above both, so
 * today's inventory never evicts and no play waits on a re-decode; growth past it evicts
 * idle effects instead of silently taking the memory. Music is not in here: a loop
 * is 14.65–21.97 MiB decoded and the engines already hold only the playing one
 * (plus a fading one through a crossfade).
 */
export const EFFECT_CACHE_CAP_BYTES = 12 * 1024 * 1024;

/** Never evicted: the takes that repeat through a round, and the two scheduled cues a round is timed by. */
export const PINNED_EFFECTS: readonly SoundFile[] = [
  ...Object.values(TAKES).flatMap((takes) => takes ?? []),
  "deal",
  "turn",
];

/**
 * Decoded effects held to a byte cap, least-recently-played evicted first. Pinned
 * files and the file just inserted are never evicted, so a single effect larger
 * than the cap is held rather than dropped. Eviction only forgets the buffer: the
 * engines re-decode on the next play of an evicted file, which that one play misses.
 */
export class EffectCache<B extends Pcm> {
  private readonly held = new Map<SoundFile, { effect: Effect<B>; bytes: number }>();
  private readonly capBytes: number;
  private readonly pinned: ReadonlySet<SoundFile>;
  private readonly onEvict?: (file: SoundFile) => void;
  private total = 0;

  constructor(
    capBytes: number = EFFECT_CACHE_CAP_BYTES,
    pinned: ReadonlySet<SoundFile> = new Set(PINNED_EFFECTS),
    onEvict?: (file: SoundFile) => void,
  ) {
    this.capBytes = capBytes;
    this.pinned = pinned;
    this.onEvict = onEvict;
  }

  get bytes(): number {
    return this.total;
  }

  get size(): number {
    return this.held.size;
  }

  has(file: SoundFile): boolean {
    return this.held.has(file);
  }

  /** Reading is playing: it makes `file` the most recently used. */
  get(file: SoundFile): Effect<B> | undefined {
    const entry = this.held.get(file);
    if (!entry) return undefined;
    this.held.delete(file);
    this.held.set(file, entry);
    return entry.effect;
  }

  set(file: SoundFile, effect: Effect<B>): void {
    const before = this.held.get(file);
    if (before) {
      this.total -= before.bytes;
      this.held.delete(file);
    }
    const bytes = decodedBytes(effect.buffer);
    this.held.set(file, { effect, bytes });
    this.total += bytes;
    for (const [candidate, entry] of this.held) {
      if (this.total <= this.capBytes) break;
      if (candidate === file || this.pinned.has(candidate)) continue;
      this.held.delete(candidate);
      this.total -= entry.bytes;
      this.onEvict?.(candidate);
    }
  }
}

const lastTake = new Map<SoundFile, SoundFile>();

/** What plays for `file`: the next of its takes that are decoded. In turn, not drawn: a seeded deal is drawn from the same `Math.random`. */
export function takeOf<B extends Pcm>(
  effects: { has(file: SoundFile): boolean; get(file: SoundFile): Effect<B> | undefined },
  file: SoundFile,
): Effect<B> | undefined {
  const takes = (TAKES[file] ?? [file]).filter((t) => effects.has(t));
  if (takes.length === 0) return undefined;
  const take = takes[(takes.indexOf(lastTake.get(file) ?? file) + 1) % takes.length];
  lastTake.set(file, take);
  return effects.get(take);
}

const jitter = (spread: number) => 1 + (Math.random() * 2 - 1) * spread;

/** A play's pitch and level, which vary for the effects that repeat through a round. */
export function voiced(spec: SoundSpec, gain = 1, pitch = 1): { rate: number; level: number } {
  return {
    rate: (spec.rate ?? 1) * pitch * (spec.vary ? jitter(PITCH_JITTER) : 1),
    level: Math.min(1, spec.gain * gain * (spec.vary ? jitter(GAIN_JITTER) : 1)),
  };
}

interface Param {
  value: number;
  setValueAtTime(value: number, t: number): unknown;
  cancelScheduledValues(t: number): unknown;
  setTargetAtTime(value: number, t: number, tau: number): unknown;
}

// Not `cancelAndHoldAtTime` and a linear ramp: with nothing in progress at `t` the hold leaves no anchor,
// and the ramp then starts from whichever event came last, however long ago.
function glide(param: Param, to: number, t: number, tau: number): void {
  param.cancelScheduledValues(t);
  param.setTargetAtTime(to, t, tau);
}

export function rampTo(param: Param, to: number, t: number, ms: number): void {
  glide(param, to, t, ms / 1000 / RAMP_TAUS);
}

export function fadeToSilence(param: Param, t: number, fadeS: number): void {
  glide(param, 0, t, fadeS / FADE_TAUS);
}

/**
 * Opens a gain that has yet to sound, at `t`. Nothing is cancelled: natively `value` is itself an event,
 * and a cancel at its own time would leave the fade to start from the gain's default of 1.
 */
export function fadeIn(param: Param, t: number, fadeS: number, to = 1): void {
  param.value = 0;
  param.setValueAtTime(0, t);
  param.setTargetAtTime(to, t, fadeS / FADE_TAUS);
}

interface Voice {
  gain: { gain: Param };
  source: { stop(t: number): unknown };
}

/** Fades a playing voice out from `t`; returns when it stops. */
export function fadeOut(voice: Voice, t: number, fadeS = UNTIL_FADE_S): number {
  fadeToSilence(voice.gain.gain, t, fadeS);
  voice.source.stop(t + fadeS);
  return t + fadeS;
}

interface Sent<V> { voice: V; startsAt: number }

/** Every voice of a sound that a `cut` may stop, on the engine's own clock: those yet to start, or the last one sent if all have. */
export class SentVoices<V extends Voice> {
  private readonly sent = new Map<SoundId, Sent<V>[]>();

  add(id: SoundId, voice: V, startsAt: number, now: number): void {
    this.sent.set(id, [...this.waiting(id, now), { voice, startsAt }]);
  }

  /** `fadeS` is for one already sounding; one yet to start has nothing to fade. */
  cut(id: SoundId, now: number, fadeS = 0): void {
    const waiting = this.waiting(id, now);
    for (const { voice } of waiting.length > 0 ? waiting : (this.sent.get(id) ?? []).slice(-1)) {
      try {
        if (waiting.length > 0 || fadeS === 0) voice.source.stop(now);
        else fadeOut(voice, now, fadeS);
      } catch {}
    }
    this.sent.delete(id);
  }

  private waiting(id: SoundId, now: number): Sent<V>[] {
    return (this.sent.get(id) ?? []).filter((v) => v.startsAt > now);
  }
}
