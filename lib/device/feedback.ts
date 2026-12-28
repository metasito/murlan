import { makeMutable } from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";
import { readStoredSettings } from "@/lib/storedSettings";
import { LATE_SOUND_MS } from "@/lib/tokens";
import { DEFAULT_MUSIC_VOLUME, sliderGain } from "@/lib/audioLevel";
import { E2E_FAST } from "@/lib/e2eConfig";
import { traceOnset } from "@/lib/e2eTrace";
import { audioState, cut, durationMs, engineStats, music, play, ramp, setBusTrim, startAudio } from "./audioEngine";
import { pulse, setHapticsGate, tap, type TapHaptic } from "./hapticsEngine";
import { LANDING_PULSES, cueFor, landingPulsesFor, mix, yieldsToSting, type Moment, type Played, type PulseStep } from "./moments";
import type { SoundId } from "./soundAssets";
import type { TrackId } from "./musicTracks";
import { clamp01 } from "@/lib/timeline/easing";

export type { LandingKind, Moment, MomentKind, PulseStep } from "./moments";
export type { PulseStrength, TapHaptic } from "./hapticsEngine";
export { pulse as landingPulse } from "./hapticsEngine";
export { LANDING_PULSES, audioState, engineStats, landingPulsesFor };
export type UiFeedbackKind = TapHaptic | "seatFill" | "roomFull";

const STING_DUCK_GAIN = 0.355;
const STING_DUCK_IN_MS = 60;
const STING_DUCK_OUT_MS = 400;
const STING_LEFT_FADE_MS = 600;
const UI_SOUNDS = { seatFill: "seat_fill", roomFull: "room_full" } as const;

let soundVolume = 1;
let musicVolume = DEFAULT_MUSIC_VOLUME;
let hapticsOn = true;
let track: TrackId | null = null;
let stingEndsAt = 0;
let stings: SoundId[] = [];
let played: Played[] = [];
let pending: { moments: Moment[]; at?: number; sentAt: number }[] = [];
const generation = makeMutable(0);
const trimMusic = () => setBusTrim("music", sliderGain(musicVolume));
trimMusic();

// Read before SettingsProvider mounts, so a stored "off" holds from the first tap (CONTEXT.md, Feedback master state).
void readStoredSettings().then((stored) => {
  if (typeof stored?.hapticsEnabled === "boolean") setHapticsEnabled(stored.hapticsEnabled);
});

export function startFeedback(): Promise<void> {
  return startAudio();
}

// Effects of one commit run back to back, so a microtask gathers them into one event; timers cannot, they are faked in tests.
export function event(moments: Moment[], at?: number): void {
  if (moments.length === 0) return;
  if (pending.length === 0) void Promise.resolve().then(flush);
  pending.push({ moments, at, sentAt: performance.now() });
}

// The rest of a cue's commit running before this flush is not the cue's lateness, and the engine drops on
// lateness: a cue on time when sent is played now, if the stall that made it late is no longer than a late
// sound is allowed to be. One already late when sent keeps its time, for the engine to judge.
function flush(): void {
  const now = performance.now();
  const batches = new Map<number | undefined, { sentAt: number; moments: Moment[] }>();
  for (const p of pending) {
    const batch = batches.get(p.at) ?? { sentAt: p.sentAt, moments: [] };
    batch.moments.push(...p.moments);
    batches.set(p.at, batch);
  }
  pending = [];
  const sorted = [...batches].sort((a, b) => (a[0] ?? now) - (b[0] ?? now));
  for (const [at, { sentAt, moments }] of sorted) fire(moments, excuseStall(at, sentAt, now), now);
}

function excuseStall(at: number | undefined, sentAt: number, now: number): number | undefined {
  if (at === undefined || at > now || at < sentAt) return at;
  return at + Math.min(now - sentAt, LATE_SOUND_MS) >= now ? now : at;
}

function trace(kind: "sound" | "haptic", name: string, at: number, now: number): void {
  if (at <= now) traceOnset(kind, name);
  else if (E2E_FAST) setTimeout(() => traceOnset(kind, name), at - now);
}

// A given `at` goes through untouched, past or not: the engine drops what is more than one IO buffer late. Only an absent `at` means now.
// A cue whose haptic leads it moves back until that lead is still ahead, or the lead is dropped as late.
function fire(moments: Moment[], placed: number | undefined, now: number): void {
  const at = yieldsToSting(moments) && stingEndsAt > (placed ?? now) ? stingEndsAt : placed;
  const out = mix(moments, at ?? now, played, now);
  played = out.played;
  for (const id of out.withdrawn) cut(id);
  const lead = Math.max(0, ...out.haptics.map((h) => -h.atMs));
  const t0 = lead > 0 ? Math.max(at ?? now, now + lead) : at;
  if (out.sound && soundVolume > 0) {
    const { id, bus, gain, rate, under, steps, endsAt } = out.sound;
    play(id, { at: t0, bus, gain, rate, until: endsAt });
    if (under) play(under, { at: t0, bus });
    for (const s of steps ?? []) play(s.sound, { at: (t0 ?? now) - s.beforeMs, bus, rate: s.rate });
    trace("sound", id, t0 ?? now, now);
    if (bus === "sting") {
      if (stingEndsAt <= now) stings = [];
      stings.push(id);
      duck(id, t0 ?? now);
    }
  }
  if (!hapticsOn) return;
  for (const h of out.haptics) {
    const t = t0 === undefined ? undefined : t0 + h.atMs;
    tap(h.tap, t);
    trace("haptic", h.tap, t ?? now, now);
  }
}

function duck(id: SoundId, at: number): void {
  // The last sting to end lifts the duck: the ramp down takes back every later one, an earlier sting's return with it.
  stingEndsAt = Math.max(stingEndsAt, at + durationMs(id));
  ramp("music", STING_DUCK_GAIN, { at, ms: STING_DUCK_IN_MS });
  ramp("music", 1, { at: stingEndsAt, ms: STING_DUCK_OUT_MS });
}

export function runLandingPulses(steps: readonly PulseStep[]): void {
  "worklet";
  generation.value += 1;
  const mine = generation.value;
  for (const step of steps) {
    if (step.offsetMs <= 0) pulse(step.strength);
    else
      setTimeout(() => {
        if (generation.value === mine) pulse(step.strength);
      }, step.offsetMs);
  }
}

export function startLandingPulses(m: { cards: number; bomb: boolean; mine: boolean }): void {
  const steps = landingPulsesFor(m);
  scheduleOnUI(runLandingPulses, steps);
  if (!hapticsOn) return;
  const now = performance.now();
  for (const s of steps) trace("haptic", s.strength, now + s.offsetMs, now);
}

export function cancelLandingPulses(): void {
  scheduleOnUI(runLandingPulses, []);
}

/** A card of the deal down on the cloth, or the hand fanning open, at `at`: a run of its own, which no other cue masks nor it them. */
export function dealHeard({ fans, gain, felt }: { fans: boolean; gain: number; felt: boolean }, at: number): void {
  const now = performance.now();
  if (soundVolume > 0) {
    const id = fans ? "fanned" : "dealt";
    play(id, { at, gain });
    trace("sound", id, at, now);
  }
  if (!felt || !hapticsOn) return;
  tap("light", at);
  trace("haptic", "light", at, now);
}

export function uiFeedback(kind: UiFeedbackKind): void {
  if (kind === "seatFill" || kind === "roomFull") {
    if (soundVolume === 0) return;
    play(UI_SOUNDS[kind]);
    traceOnset("sound", UI_SOUNDS[kind]);
    return;
  }
  if (!hapticsOn) return;
  tap(kind);
  traceOnset("haptic", kind);
}

/** The turn clock's last seconds, to a `deadline` in `performance.now()` ms: felt now, and ticking so as to end on it. */
export function clockRunningOut(deadline: number): void {
  const now = performance.now();
  const at = deadline - durationMs("clockRunningOut");
  if (at < now) uiFeedback("medium");
  else event([{ kind: "clockRunningOut", leadMs: at - now }], at);
}

const waiting = (id: SoundId, now: number) => played.some((p) => p.id === id && p.at > now);

// A cue taken back leaves the record too, or it would mask whatever sounds at the time it had.
function takeBack(id: SoundId, now: number): void {
  played = played.filter((p) => !(p.id === id && p.at > now));
  cut(id);
}

/** Stops the ticks; true if they had yet to start. */
export function silence(id: "clockRunningOut"): boolean {
  const now = performance.now();
  const early = waiting(id, now);
  takeBack(id, now);
  return early;
}

/** Takes back a cue sent ahead for `kind` that has yet to start; one already sounding plays out. Its haptics cannot be taken back. */
export function withdraw(kind: "exchange" | "deal" | "count"): void {
  const now = performance.now();
  const ahead = (at: number | undefined) => at !== undefined && at > now;
  pending = pending.filter((p) => !(ahead(p.at) && p.moments.every((m) => m.kind === kind)));
  const id = kind === "count" ? kind : cueFor({ kind }).sound;
  if (id && waiting(id, now)) takeBack(id, now);
}

/** A sting belongs to the screen it sounded on: leaving fades it, and nothing on the next screen waits for it. */
function leaveSting(now: number): void {
  if (stingEndsAt <= now) return;
  for (const id of stings) cut(id, STING_LEFT_FADE_MS);
  played = played.filter((p) => !stings.includes(p.id));
  stingEndsAt = now;
  ramp("music", 1, { ms: STING_DUCK_OUT_MS });
}

export function backgroundMusic(next: TrackId): void {
  if (track !== null && next !== track) leaveSting(performance.now());
  track = next;
  if (musicVolume > 0) music(next);
}

export function setSoundVolume(v: number): void {
  soundVolume = clamp01(v);
  setBusTrim("sfx", sliderGain(soundVolume));
  setBusTrim("sting", sliderGain(soundVolume));
}

export function setMusicVolume(v: number): void {
  const was = musicVolume;
  musicVolume = clamp01(v);
  trimMusic();
  if (musicVolume === 0) music(null);
  else if (was === 0 && track) music(track);
}

export function setHapticsEnabled(v: boolean): void {
  hapticsOn = v;
  setHapticsGate(v);
}

export function hapticsEnabled(): boolean {
  return hapticsOn;
}

export function resetFeedback(): void {
  pending = [];
  played = [];
  stingEndsAt = 0;
  stings = [];
  track = null;
  setHapticsEnabled(true);
  setSoundVolume(1);
  musicVolume = DEFAULT_MUSIC_VOLUME;
  trimMusic();
}
