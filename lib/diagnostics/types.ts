import type { Phone } from "@/modules/murlan-diagnostics";

export interface DiagRows {
  scenario: { name: string; phase: "start" | "end"; error?: string | null };
  run: { phase: "start" | "end"; names: string[] };
  build: { dev: boolean; scriptURL: string | null };
  arm: { name: "on" | "off"; phase: "start" | "end" };
  latency: { outputMs: number | null; ioMs: number | null; inputMs: number | null };
  trigger: { name: string };
  dropped: { name: string };
  refused: { host: string };
  crash: { message: string; stack?: string; componentStack?: string };
  resume: { done: string[]; next: string | null };
  capture: { phase: "start" | "stop"; error: string };
  play: { id: string; at: number; bus: string; dropped: boolean; lead: number };
  haptic: { kind: string; at: number };
  music: { track: string | null; at: number };
  engine: { state: string; audioMs: number; plays: number };
  soakPause: { resumedAt: number };
  frame: { dt: number };
  jsLag: { dt: number };
  jsTicks: { n: number };
  pulseCost: { ms: number; cold: boolean };
  footprint: { mb: number };
  sys: { battery: number; charging: boolean; thermal: number; lowPower: boolean; maxFps: number; cpuMs: number; gpuMb: number };
  window: { i: number };
  nativeDropped: { n: number };
  captureStopped: { error: string };
  onset: { db: number; source: "app" | "mic" };
  level: { db: number };
  shake: { g: number };
  ring: { name: string; x: number; y: number };
  seatState: { id: string; of: number; hold: number };
  throw: Record<never, never>;
  notice: { kind: string; shape: string; phase: "enter" | "exit" | "still" | "unmounted"; ms: number; dt: number; src?: "gallery" };
  /** One stretch of `realTable`; `wall` is the epoch ms a host-side sampler reads the same clock in. */
  moment: { name: string; round: number; phase: "start" | "end"; wall: number };
  screen: { density: number };
  /** TEMPORARY #2528: one picture of a word on the cloth, or the landing that should show it. */
  word: { word: string; what: string; locale?: string; wall: number };
  round: { round: number; wall: number };
  /** What `ios/Meter.swift` tells: a second of screen refreshes, `at` ms after the first, each with how late its callback ran and the time it was given. */
  refreshes: { at: number[]; late: number[]; budget: number[] };
  drawableWaits: { at: number[]; ms: number[] };
  /** When the screen showed each drawable, 0 for never, and how many pixels wide it was. */
  drawablesShown: { at: number[]; wide: number[] };
  /** Rising counters, but for the memory. */
  meter: Record<string, number>;
  /** CPU ms so far of the threads that ran in the last second, by `id name`. */
  threads: { ms: Record<string, number> };
  phoneEvent: { what: "thermal" | "memoryWarning" | "lowPower"; thermal: number; lowPower: boolean };
  phone: { build: string; of: Phone | null };
  census: { moment: string; of: Record<string, number> };
  jsHeap: { mb: number; stats: Record<string, number> };
  /** One part of `effectsOnOff`: under the full meter, with the screen timed by a dot, or under the frame clock alone. */
  turn: { half: "on" | "off"; kind: "full" | "paced" | "bare"; rounds: number; from: number; to: number };
  stretch: { half: "on" | "off"; moment: string; of: Record<string, number | null>; threads: Record<string, number> };
  /** What `effectsOnOff` ends on, as the phone shows it: lines of cells apart by `|`. */
  figures: { text: string };
  gallery: { kinds: number; fixtures: number };
  shown: { kind: string; fixture: number; reduced: boolean };
  orientation: { rn: { w: number; h: number }; native: Record<string, unknown> | null; error?: string };
  gate: { name: "deal" | "landing" | "show" | "exchangeReady" | "exchangeDone" };
  /** A window at rest. */
  atRest: { id: string; ms: number };
  /** The same over a window of bots playing, `plays` cards thrown. */
  inPlay: { ms: number; plays: number };
  /** A screenshot for the runner to take; the state stays until it says so, `acked` false when it never did. */
  shot: { id: string };
  shotAcked: { id: string; acked: boolean };
  /** How long a player's turn chip still showed when the server's AFK pass for that turn landed (`turnLag.ts`). */
  turnLag: { ms: number };
}

export type DiagRow = { [K in keyof DiagRows]: { k: K; t: number } & DiagRows[K] }[keyof DiagRows];
