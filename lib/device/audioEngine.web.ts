import { SOUNDS, SOUND_FILES, type SoundFile, type SoundId } from "./soundAssets";
import { TRACKS, type TrackId } from "./musicTracks";
import {
  BUSES, EffectCache, MASTER_GAIN, SentVoices, LATE_MS, MUSIC_CROSSFADE_MS, TRACK_GAIN, TRIM_TAU_S, cueStart, effectOf, fadeOut, fadeIn, fadeToSilence, msFromHit, rampTo, takeOf, voiced,
  type AudioState, type Bus, type EngineStats, type PlayOptions,
} from "./audioShared";

const LOOKAHEAD_S = 2;
const START_MARGIN_S = 0.05;
const FILES = Object.keys(SOUND_FILES) as SoundFile[];
const TRACK_IDS = Object.keys(TRACKS) as TrackId[];

interface Deck {
  track: TrackId;
  gain: GainNode;
  sources: AudioBufferSourceNode[];
  /** Context time of its first sample. */
  startsAt: number;
  /** Queues its loop up to a context time. */
  pump: (until: number) => void;
  timer: ReturnType<typeof setInterval>;
}

let ctx: AudioContext | null = null;
let bound = false;
let deck: Deck | null = null;
let wanted: TrackId | null = null;
const trims: Record<Bus, number> = { sfx: 1, sting: 1, music: 1 };
const nodes = {} as Record<Bus, { trim: GainNode; gain: GainNode }>;
const fetched = new Map<number, Promise<ArrayBuffer | null>>();
const decoded = new Map<number, Promise<AudioBuffer | null>>();
// An evicted effect lets go of its fetched bytes and decoded promise too, or the
// cap bounds the map and not the memory; the next play fetches and decodes again.
const effects = new EffectCache<AudioBuffer>(undefined, undefined, (file) => {
  fetched.delete(SOUND_FILES[file]());
  decoded.delete(SOUND_FILES[file]());
});
const sent = new SentVoices<{ source: AudioBufferSourceNode; gain: GainNode }>();
const stats = { plays: 0, dropped: 0, rebuilds: 0 };

// A failure forgets itself, so the next gesture asks again.
function fetchOnce(file: number): Promise<ArrayBuffer | null> {
  let bytes = fetched.get(file);
  if (!bytes) {
    bytes = fetch(file as unknown as string)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .catch(() => {
        fetched.delete(file);
        return null;
      });
    fetched.set(file, bytes);
  }
  return bytes;
}

function decode(c: AudioContext, file: number): Promise<AudioBuffer | null> {
  let buffer = decoded.get(file);
  if (!buffer) {
    // decodeAudioData detaches what it is given; the copy keeps the fetch reusable.
    buffer = fetchOnce(file)
      .then((b) => (b ? c.decodeAudioData(b.slice(0)) : Promise.reject(new Error("no bytes"))))
      .catch(() => {
        fetched.delete(file);
        decoded.delete(file);
        return null;
      });
    decoded.set(file, buffer);
  }
  return buffer;
}

function loadEffects(c: AudioContext): void {
  for (const f of FILES) if (!effects.has(f)) void decode(c, SOUND_FILES[f]()).then((b) => b && effects.set(f, effectOf(b)));
}

function build(): AudioContext | null {
  if (ctx) return ctx;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  const c = new Ctor();
  for (const bus of BUSES) {
    const trim = c.createGain();
    const gain = c.createGain();
    trim.gain.value = trims[bus];
    gain.connect(trim);
    nodes[bus] = { trim, gain };
  }
  const master = c.createGain();
  master.gain.value = MASTER_GAIN;
  master.connect(c.destination);
  for (const bus of BUSES) nodes[bus].trim.connect(master);
  ctx = c;
  return c;
}

// A browser with no output device rejects these; silence is the whole failure, so it must not read as a crash.
const quiet = (p: Promise<void>) => void p.catch(() => {});

// Safari's playback session stops the player's own music, so it is taken only once there is something to hear.
function claimSession(): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session && BUSES.some((bus) => trims[bus] > 0)) session.type = "playback";
}

// Safari honours resume() only synchronously inside the gesture, so the context is built here and nowhere else.
function unlock(): void {
  claimSession();
  const c = build();
  if (!c) return;
  if (c.state !== "running") quiet(c.resume());
  loadEffects(c);
  music(wanted);
}

export function startAudio(): Promise<void> {
  if (typeof document === "undefined" || bound) return Promise.resolve();
  bound = true;
  for (const e of ["pointerdown", "touchend", "keydown"]) document.addEventListener(e, unlock, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (ctx) quiet(document.hidden ? ctx.suspend() : ctx.resume());
  });
  return fetchInTurn();
}

// One at a time: all at once they take every connection from the language, the opening and home's pictures.
// None can sound before the first gesture, and that asks for all that has not come (`unlock`).
async function fetchInTurn(): Promise<void> {
  for (const f of FILES) await fetchOnce(SOUND_FILES[f]());
}

// The stamp is of the sample now leaving the speaker, so a time mapped through it is already early by the output latency.
function contextTime(c: AudioContext, at: number): number {
  const stamp = c.getOutputTimestamp?.();
  return stamp?.performanceTime
    ? (stamp.contextTime ?? 0) + (at - stamp.performanceTime) / 1000
    : c.currentTime + (at - performance.now()) / 1000;
}

function when(c: AudioContext, at: number | undefined): number {
  return at === undefined ? c.currentTime : Math.max(c.currentTime, contextTime(c, at));
}

const isLate = (at: number | undefined) => at !== undefined && at < performance.now() - LATE_MS;

export function play(id: SoundId, o: PlayOptions = {}): void {
  const c = ctx;
  const spec = SOUNDS[id];
  const effect = takeOf(effects, spec.file);
  if (!c || !effect || document.hidden || c.state !== "running" || isLate(o.at)) {
    stats.dropped++;
    // An evicted effect decodes again for its next play; this one is the miss.
    if (c && !effect) loadEffects(c);
    return;
  }
  const now = c.currentTime;
  const { rate, level } = voiced(spec, o.gain, o.rate);
  const { delay, offset } = cueStart(effect, rate, o.at === undefined ? null : contextTime(c, o.at) - now);
  const t = now + delay;
  const source = c.createBufferSource();
  const gain = c.createGain();
  source.buffer = effect.buffer;
  source.playbackRate.value = rate;
  gain.gain.value = level;
  source.connect(gain);
  gain.connect(nodes[o.bus ?? "sfx"].gain);
  source.start(t, offset);
  const until = o.until === undefined ? Infinity : when(c, o.until);
  if (until < t + (effect.buffer.duration - offset) / rate) fadeOut({ source, gain }, Math.max(t, until));
  sent.add(id, { source, gain }, t, now);
  stats.plays++;
}

export function ramp(bus: Bus, gain: number, o: { at?: number; ms: number }): void {
  if (ctx) rampTo(nodes[bus].gain.gain, gain, when(ctx, o.at), o.ms);
}

function retire(d: Deck, t: number, fade: number): void {
  clearInterval(d.timer);
  // A deck yet to start has nothing to fade, and cancelling at its own start would take its silence with it.
  if (d.startsAt >= t) d.gain.disconnect();
  else {
    d.pump(t + fade);
    fadeToSilence(d.gain.gain, t, fade);
  }
  for (const s of d.sources) s.stop(t + fade);
}

/** Lets go of every decoded loop nothing plays or waits for; the bytes stay, to decode again. */
function release(): void {
  for (const t of TRACK_IDS) if (t !== wanted && t !== deck?.track) decoded.delete(TRACKS[t]());
}

export function music(track: TrackId | null, o: { crossfadeMs?: number } = {}): void {
  wanted = track;
  const c = ctx;
  if (!c || (deck?.track ?? null) === track) return;
  if (track === null) return swap(c, null, o);
  // The loop now playing plays on until this one is decoded, so the wait is never a silence.
  void decode(c, TRACKS[track]()).then((buffer) => {
    if (wanted !== track) release();
    else if (buffer && deck?.track !== track) swap(c, { track, buffer }, o);
  });
}

function swap(c: AudioContext, to: { track: TrackId; buffer: AudioBuffer } | null, o: { crossfadeMs?: number }): void {
  const fade = (o.crossfadeMs ?? MUSIC_CROSSFADE_MS) / 1000;
  const t = c.currentTime + START_MARGIN_S;
  if (deck) retire(deck, t, fade);
  deck = to && startDeck(c, to.track, to.buffer, t, fade);
  setTimeout(release, (t + fade - c.currentTime) * 1000);
}

function startDeck(c: AudioContext, track: TrackId, buffer: AudioBuffer, startsAt: number, fade: number): Deck {
  const gain = c.createGain();
  gain.connect(nodes.music.gain);
  fadeIn(gain.gain, startsAt, fade, TRACK_GAIN[track]);
  const sources: AudioBufferSourceNode[] = [];
  let next = startsAt;
  // Successive one-shots at computed times, not `loop = true` (#96): a timer only queues, never times.
  const pump = (until: number) => {
    while (next < until) {
      const s = c.createBufferSource();
      s.buffer = buffer;
      s.connect(gain);
      s.onended = () => sources.splice(sources.indexOf(s), 1);
      s.start(next);
      sources.push(s);
      next += buffer.duration;
    }
  };
  const ahead = () => pump(c.currentTime + LOOKAHEAD_S);
  ahead();
  return { track, gain, sources, startsAt, pump, timer: setInterval(ahead, (LOOKAHEAD_S / 2) * 1000) };
}

export function setBusTrim(bus: Bus, gain: number): void {
  trims[bus] = gain;
  if (!ctx) return;
  claimSession();
  nodes[bus].trim.gain.setTargetAtTime(gain, ctx.currentTime, TRIM_TAU_S);
}

export function cut(id: SoundId, fadeMs = 0): void {
  if (ctx) sent.cut(id, ctx.currentTime, fadeMs / 1000);
}

export function durationMs(id: SoundId): number {
  return msFromHit(effects.get(SOUNDS[id].file), SOUNDS[id]);
}

export function audioState(): AudioState {
  const state = ctx?.state as string | undefined;
  if (state === "running") return "running";
  if (state === "closed") return "failed";
  return "suspended";
}

export function engineStats(): EngineStats {
  return {
    audioMs: ctx ? ctx.currentTime * 1000 : 0,
    ...stats,
    resident: TRACK_IDS.filter((t) => decoded.has(TRACKS[t]())).length,
    effectBytes: effects.bytes,
  };
}
