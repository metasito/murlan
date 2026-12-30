import { useEffect } from "react";
import { AppState } from "react-native";
import { Audio, AudioContext, AudioManager, decodeAudioData, useAudioTagContext, type AudioBuffer, type AudioBufferSourceNode, type GainNode } from "react-native-audio-api";
import session from "@/modules/murlan-audio-session";
import { DIAGNOSTICS, diag } from "@/lib/diagnostics";
import { localFiles } from "./assetFiles";
import { mountDeck, mountedDecks, unmountDeck, type DeckElement } from "./deckStore";
import { SOUNDS, SOUND_FILES, type SoundFile, type SoundId } from "./soundAssets";
import { TRACKS, type TrackId } from "./musicTracks";
import {
  BUSES, EffectCache, MASTER_GAIN, SentVoices, LATE_MS, MUSIC_CROSSFADE_MS, TRACK_GAIN, TRIM_TAU_S, cueStart, effectOf, fadeOut, fadeIn, fadeToSilence, msFromHit, rampTo, takeOf, voiced,
  type AudioState, type Bus, type EngineStats, type PlayOptions,
} from "./audioShared";

const SAMPLE_RATE = 48000;
const LEAD_TTL_MS = 1000;
const NUDGE_MS = 2000;
const RELEASE_MARGIN_MS = 20;
const WATCHDOG_MS = 500;
const WATCHDOG_MIN_ADVANCE_S = 0.25;
const FILES = Object.keys(SOUND_FILES) as SoundFile[];
const TRACK_IDS = Object.keys(TRACKS) as TrackId[];

interface Graph {
  ctx: AudioContext;
  buses: Record<Bus, { trim: GainNode; gain: GainNode }>;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  startsAt: number;
  endsAt: number;
}

interface Deck {
  key: number;
  track: TrackId;
  media: ReturnType<AudioContext["createMediaElementSource"]>;
  gain: GainNode;
  startsAt: number;
  endsAt: number;
}

let graph: Graph | null = null;
let boot: Promise<void> | null = null;
let rebuilding: Promise<void> | null = null;
let ready = false;
let failed = false;
let listening = false;
let lastNudge = -Infinity;
let deck: Deck | null = null;
let wanted: TrackId | null = null;
let retired: Deck[] = [];
let releasing: ReturnType<typeof setTimeout> | undefined;
let voices: Voice[] = [];
let lead = { ms: 0, lateMs: LATE_MS, at: -Infinity };
const trims: Record<Bus, number> = { sfx: 1, sting: 1, music: 1 };
const effects = new EffectCache<AudioBuffer>();
const effectUris = new Map<SoundFile, string>();
const reloading = new Set<SoundFile>();
const trackUris = new Map<TrackId, string>();
let pending: { key: number; track: TrackId } | null = null;
let lastKey = 0;
let sent = new SentVoices<Voice>();
const stats = { plays: 0, dropped: 0, rebuilds: 0 };

const running = (g: Graph | null): g is Graph => g !== null && g.ctx.state === "running";

function build(): Graph {
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  const buses = {} as Graph["buses"];
  for (const bus of BUSES) {
    const trim = ctx.createGain();
    const gain = ctx.createGain();
    trim.gain.value = trims[bus];
    gain.connect(trim);
    buses[bus] = { trim, gain };
  }
  const master = ctx.createGain();
  master.gain.value = MASTER_GAIN;
  master.connect(ctx.destination);
  for (const bus of BUSES) buses[bus].trim.connect(master);
  return { ctx, buses };
}

async function resumeInto(g: Graph): Promise<boolean> {
  try {
    await g.ctx.resume();
  } catch {
    return false;
  }
  if (g.ctx.state !== "running") return false;
  session?.preferLowLatency();
  lead.at = -Infinity;
  return true;
}

function listen(): void {
  if (listening) return;
  listening = true;
  AppState.addEventListener("change", (state) => {
    if (state === "active") void wake();
    else if (state === "background") sleep();
  });
}

function freeDeck(d: Deck): void {
  // Cut below the media node, never at it: an element left with no output connects itself to the speaker.
  d.gain.disconnect();
  unmountDeck(d.key);
}

/** Lets go of every loop done fading, and comes back for the ones still going. */
function release(): void {
  const g = graph;
  if (!running(g)) return;
  clearTimeout(releasing);
  const now = g.ctx.currentTime;
  sweep(now);
  if (retired.length === 0) return;
  releasing = setTimeout(release, (Math.min(...retired.map((d) => d.endsAt)) - now) * 1000 + RELEASE_MARGIN_MS);
}

/** Takes the playing loop off, fading it unless it began this instant. */
function retire(now: number, fadeS: number): void {
  if (deck && deck.startsAt >= now) freeDeck(deck);
  else if (deck) {
    fadeToSilence(deck.gain.gain, now, fadeS);
    retired.push({ ...deck, endsAt: now + fadeS });
  }
  deck = null;
}

function cancelPending(): void {
  if (pending) unmountDeck(pending.key);
  pending = null;
}

/** A child of the tag, which alone can read the length it loaded. */
function LengthProbe({ report }: { report(seconds: number): void }): null {
  const { duration } = useAudioTagContext();
  useEffect(() => report(duration), [duration, report]);
  return null;
}

function dropDecks(): void {
  deck = null;
  retired = [];
  pending = null;
  for (const d of mountedDecks()) unmountDeck(d.key);
}

/** Asks for `track` to be opened. The loop now playing plays on until it is, so the wait is never a silence. */
function open(g: Graph, track: TrackId, fadeS: number): void {
  const key = ++lastKey;
  pending = { key, track };
  mountDeck({
    key,
    Tag: Audio,
    Probe: LengthProbe,
    uri: trackUris.get(track)!,
    context: g.ctx,
    // A file the library could not open still loads, as one of no length.
    ready: (element, seconds) => {
      if (!(seconds > 0)) return fail(key);
      try {
        begin(g, key, track, element, fadeS);
      } catch {
        unmountDeck(key);
        pending = null;
      }
    },
    failed: () => fail(key),
  });
}

/** Leaves the playing loop on, so that asking again opens the file again. */
function fail(key: number): void {
  if (pending?.key === key) cancelPending();
}

function begin(g: Graph, key: number, track: TrackId, element: DeckElement, fadeS: number): void {
  if (pending?.key !== key || graph !== g) return;
  if (!running(g)) return cancelPending();
  pending = null;
  const now = g.ctx.currentTime;
  sweep(now);
  retire(now, fadeS);
  const media = g.ctx.createMediaElementSource(element);
  const gain = g.ctx.createGain();
  fadeIn(gain.gain, now, fadeS, TRACK_GAIN[track]);
  media.connect(gain);
  gain.connect(g.buses.music.gain);
  // Routed above first: an element that plays unrouted connects itself to the speaker.
  element.play();
  deck = { key, track, media, gain, startsAt: now, endsAt: Infinity };
  release();
  if (DIAGNOSTICS) diag({ k: "music", t: performance.now(), track, at: performance.now() });
}

/** The tag never undoes a file URI's escapes, as `decodeAudioData` does: an update's files are under `Application%20Support`. */
function tagUri(uri: string): string {
  if (!uri.startsWith("file://")) return uri;
  try {
    return decodeURIComponent(uri);
  } catch {
    return uri;
  }
}

async function start(): Promise<void> {
  listen();
  try {
    // `ambient` mixes by itself; naming `mixWithOthers` beside it is outside what iOS allows.
    AudioManager.setAudioSessionOptions({ iosCategory: "ambient", iosMode: "default", iosOptions: [] });
    const old = graph;
    graph = null;
    dropDecks();
    await old?.ctx.close().catch(() => {});
    const g = build();
    graph = g;
    if (!(await resumeInto(g))) throw new Error("the audio context did not start");
    // A module id reaches the decoder as base64 over the bridge in an Android release; a file:// path decodes natively.
    const uris = await localFiles([...FILES.map((f) => SOUND_FILES[f]()), ...TRACK_IDS.map((t) => TRACKS[t]())]);
    const decoded = await Promise.all(uris.slice(0, FILES.length).map((uri) => decodeAudioData(uri, SAMPLE_RATE)));
    FILES.forEach((f, i) => {
      effectUris.set(f, uris[i]);
      effects.set(f, effectOf(decoded[i]));
    });
    TRACK_IDS.forEach((t, i) => trackUris.set(t, tagUri(uris[FILES.length + i])));
    ready = true;
    failed = false;
  } catch {
    failed = true;
    return;
  }
  music(wanted);
}

export function startAudio(): Promise<void> {
  boot ??= start();
  return boot;
}

function rebuild(): Promise<void> {
  rebuilding ??= (async () => {
    const old = graph;
    graph = null;
    dropDecks();
    voices = [];
    sent = new SentVoices();
    // Android opens the new output stream only once the old one is closed.
    await old?.ctx.close().catch(() => {});
    const g = build();
    if (!(await resumeInto(g))) {
      await g.ctx.close().catch(() => {});
      return;
    }
    graph = g;
    stats.rebuilds++;
    if (AppState.currentState === "background") return sleep();
    music(wanted);
    release();
  })().finally(() => {
    rebuilding = null;
  });
  return rebuilding;
}

async function wake(): Promise<void> {
  if (failed) {
    boot = null;
    return startAudio();
  }
  if (!ready) return;
  const g = graph;
  if (!g) return rebuild();
  await resumeInto(g);
  const before = g.ctx.currentTime;
  setTimeout(() => {
    if (graph !== g || AppState.currentState === "background") return;
    if (running(g) && g.ctx.currentTime - before >= WATCHDOG_MIN_ADVANCE_S) {
      for (const bus of BUSES) g.buses[bus].trim.gain.setValueAtTime(trims[bus], g.ctx.currentTime);
      music(wanted);
      release();
    } else void rebuild();
  }, WATCHDOG_MS);
}

function nudge(): void {
  const now = performance.now();
  if (boot === null || AppState.currentState !== "active" || now - lastNudge < NUDGE_MS) return;
  lastNudge = now;
  void wake();
}

function sleep(): void {
  const g = graph;
  if (!g) return;
  if (running(g)) {
    const now = g.ctx.currentTime;
    const unstarted = voices.filter((v) => v.startsAt > now);
    for (const v of unstarted) discard(v, now);
    voices = voices.filter((v) => !unstarted.includes(v));
    for (const bus of BUSES) {
      g.buses[bus].gain.gain.cancelScheduledValues(now);
      g.buses[bus].gain.gain.setValueAtTime(1, now);
    }
  }
  void g.ctx.suspend().catch(() => {});
}

function free(v: Voice): void {
  v.source.buffer = null;
  v.gain.disconnect();
}

function discard(v: Voice, now: number): void {
  v.source.stop(now);
  free(v);
}

function sweep(now: number): void {
  const done = (v: Voice) => {
    if (v.endsAt > now) return false;
    free(v);
    return true;
  };
  voices = voices.filter((v) => !done(v));
  retired = retired.filter((d) => {
    if (d.endsAt > now) return true;
    freeDeck(d);
    return false;
  });
}

function outputLead(): { ms: number; lateMs: number } {
  const now = performance.now();
  if (now - lead.at > LEAD_TTL_MS) {
    const io = session?.ioBufferMs() ?? 0;
    lead = { ms: (session?.outputLatencyMs() ?? 0) + io / 2, lateMs: io > 0 ? io : LATE_MS, at: now };
  }
  return lead;
}

// A sample reaches the speaker one output latency, plus half an IO buffer on average, after its context time.
function contextTime(ctx: AudioContext, at: number): number {
  return ctx.currentTime + (at - performance.now() - outputLead().ms) / 1000;
}

function when(ctx: AudioContext, at: number | undefined): number {
  return at === undefined ? ctx.currentTime : Math.max(ctx.currentTime, contextTime(ctx, at));
}

const isLate = (at: number | undefined) => at !== undefined && at < performance.now() - outputLead().lateMs;

/** An evicted effect decodes again for its next play; the play that found it gone is the one that misses. */
function reloadEffect(file: SoundFile): void {
  const uri = effectUris.get(file);
  if (!uri || reloading.has(file)) return;
  reloading.add(file);
  void decodeAudioData(uri, SAMPLE_RATE)
    .then((buffer) => effects.set(file, effectOf(buffer)))
    .catch(() => {})
    .finally(() => reloading.delete(file));
}

export function play(id: SoundId, o: PlayOptions = {}): void {
  const g = graph;
  const spec = SOUNDS[id];
  const effect = takeOf(effects, spec.file);
  const dropped = !running(g) || !effect || isLate(o.at);
  if (DIAGNOSTICS) {
    const leadMs = o.at === undefined ? 0 : outputLead().ms;
    diag({ k: "play", t: performance.now(), id, at: o.at ?? performance.now(), lead: leadMs, bus: o.bus ?? "sfx", dropped });
  }
  if (dropped) {
    stats.dropped++;
    if (!effect && ready) reloadEffect(spec.file);
    if (!running(g)) nudge();
    return;
  }
  const now = g.ctx.currentTime;
  sweep(now);
  const { rate, level } = voiced(spec, o.gain, o.rate);
  const { delay, offset } = cueStart(effect, rate, o.at === undefined ? null : contextTime(g.ctx, o.at) - now);
  const t = now + delay;
  const source = g.ctx.createBufferSource();
  source.buffer = effect.buffer;
  source.playbackRate.value = rate;
  const gain = g.ctx.createGain();
  gain.gain.value = level;
  source.connect(gain);
  gain.connect(g.buses[o.bus ?? "sfx"].gain);
  // No onEnded: a JS callback per effect is a bridge crossing per play; sweep() frees finished voices instead.
  source.start(t, offset);
  const voice = { source, gain, startsAt: t, endsAt: t + (effect.buffer.duration - offset) / rate };
  const until = o.until === undefined ? Infinity : when(g.ctx, o.until);
  if (until < voice.endsAt) voice.endsAt = fadeOut(voice, Math.max(t, until));
  voices.push(voice);
  sent.add(id, voice, t, now);
  stats.plays++;
}

export function ramp(bus: Bus, gain: number, o: { at?: number; ms: number }): void {
  const g = graph;
  if (!running(g)) return;
  rampTo(g.buses[bus].gain.gain, gain, when(g.ctx, o.at), o.ms);
}

export function music(track: TrackId | null, o: { crossfadeMs?: number } = {}): void {
  wanted = track;
  const g = graph;
  if (pending && pending.track !== track) cancelPending();
  // Before the files are on disk there is nothing to open; `start` asks again once they are.
  if (!running(g) || (track !== null && !trackUris.has(track)) || (deck?.track ?? null) === track) return;
  const fadeS = (o.crossfadeMs ?? MUSIC_CROSSFADE_MS) / 1000;
  if (track !== null) {
    if (!pending) open(g, track, fadeS);
    return;
  }
  const now = g.ctx.currentTime;
  sweep(now);
  retire(now, fadeS);
  release();
}

export function setBusTrim(bus: Bus, gain: number): void {
  trims[bus] = gain;
  const g = graph;
  if (running(g)) g.buses[bus].trim.gain.setTargetAtTime(gain, g.ctx.currentTime, TRIM_TAU_S);
}

export function cut(id: SoundId, fadeMs = 0): void {
  const g = graph;
  if (running(g)) sent.cut(id, g.ctx.currentTime, fadeMs / 1000);
}

export function durationMs(id: SoundId): number {
  return msFromHit(effects.get(SOUNDS[id].file), SOUNDS[id]);
}

export function audioState(): AudioState {
  if (failed) return "failed";
  const g = graph;
  if (!g || !ready) return "suspended";
  return g.ctx.state === "running" ? "running" : g.ctx.state === "closed" ? "failed" : "suspended";
}

export function engineStats(): EngineStats {
  return { audioMs: graph ? graph.ctx.currentTime * 1000 : 0, ...stats, resident: mountedDecks().length, effectBytes: effects.bytes };
}
