import type { Bus } from "./audioShared";
import type { PulseStrength, TapHaptic } from "./hapticsEngine";
import type { SoundId } from "./soundAssets";
import { RUN_HEARD, type PlayGrade } from "../playGrade.ts";

type Outcome = "won" | "lost" | "neutral" | "draw";
type Plain = "trickStart" | "select" | "deselect" | "reject" | "give" | "exchange" | "turn" | "reconnected" | "seatFill" | "roomFull" | "opening" | "invited";

export type Moment =
  | ({ kind: "landing" } & Landing)
  /** `mine`: the viewer's side took it, the viewer or, in teams, their partner. */
  | { kind: "trickWon"; mine: boolean }
  | { kind: "roundOver"; outcome: Outcome }
  | { kind: "matchOver"; outcome: Outcome }
  /** `mine`: the viewer passed. */
  | { kind: "pass"; mine?: boolean }
  /** The pack shuffled. `endsAt`: when its first card is down, in `performance.now()` ms; the shuffle fades there. */
  | { kind: "deal"; endsAt?: number }
  /** `leadMs`: how long before the ticks start the warning is felt. */
  | { kind: "clockRunningOut"; leadMs?: number }
  /** `ms`: how long the camera is on its way from one screen of the menu to the next. */
  | { kind: "camera"; ms: number }
  /** Points or a rating counting up for `ms`, sent for when it ends: a few ticks on the way, the last on the end. */
  | { kind: "count"; ms: number; points: number }
  | { [K in Plain]: { kind: K } }[Plain];
export type MomentKind = Moment["kind"];
export type LandingKind = "play" | "combo" | "goingOut" | "bomb" | "royal";

export interface Landing {
  cards: number;
  bomb: boolean;
  mine: boolean;
  /** The throw emptied its thrower's hand. */
  goingOut?: boolean;
  /** The throw ended the round, whose own sting is then the going-out's cue. */
  closesRound?: boolean;
  /** A straight's cards touch down this far apart, the last on the landing itself. */
  stepMs?: number;
  /** How high it stands in its kind, how long a run it is, and of which one suit. */
  grade?: PlayGrade;
}

export interface PulseStep {
  strength: PulseStrength;
  offsetMs: number;
}

export interface Haptic {
  tap: TapHaptic;
  atMs: number;
}

interface Step {
  sound: SoundId;
  beforeMs: number;
  rate: number;
}

interface CueMix {
  bus: Bus;
  gain?: number;
  rate?: number;
  /** Sounds with it, at the same hit. */
  under?: SoundId;
  /** Heard on the way to the hit. */
  steps?: readonly Step[];
  /** `performance.now()` ms at which it fades out. */
  endsAt?: number;
}

export interface Cue extends CueMix {
  sound: SoundId | null;
  haptics: Haptic[];
}

export interface MomentSpec<K extends MomentKind> {
  priority: number;
  input?: true;
  /** Starts once any sting already sounding or placed has ended, rather than over it. */
  afterSting?: true;
  cue(m: Extract<Moment, { kind: K }>): Cue;
}

export interface Played {
  at: number;
  priority: number;
  id: SoundId;
  under?: SoundId;
  /** The sounds on the way to it. */
  steps?: readonly SoundId[];
}

export const PILE_UP_WINDOW_MS = 120;
const MATCH_LEAD_MS = 300;
/** A card laid down is the quietest of the landings, and each step up its kind is heard. */
const PLAY_GAIN = [0.85, 0.92, 1, 1] as const;
const COMBO_GAIN_PAIR = 0.9;
const COMBO_FULL_CARDS = 5;

export const LANDING_PULSES: Record<LandingKind, readonly PulseStep[]> = {
  play: [{ strength: "light", offsetMs: 0 }],
  combo: [{ strength: "medium", offsetMs: 0 }],
  goingOut: [
    { strength: "medium", offsetMs: 0 },
    { strength: "light", offsetMs: 120 },
  ],
  bomb: [
    { strength: "heavy", offsetMs: 0 },
    { strength: "medium", offsetMs: 194 },
    { strength: "light", offsetMs: 354 },
  ],
  royal: [
    { strength: "rigid", offsetMs: 0 },
    { strength: "heavy", offsetMs: 194 },
    { strength: "light", offsetMs: 354 },
  ],
};

/** From this height a play of the viewer's lands a step harder in the hand. */
const FELT_FROM = 2;
const HARDER = { light: "medium", medium: "heavy", heavy: "heavy", rigid: "rigid" } as const satisfies Record<PulseStrength, PulseStrength>;
/** A higher card is a heavier one: its landing sounds this much lower. */
const HEIGHT_RATE = [1, 0.97, 0.93, 0.87] as const;

const COUNT_TICKS = 5;
const COUNT_RISE = 1.025;

function ticking(ms: number, points: number): Cue {
  const last = Math.min(COUNT_TICKS, Math.floor(points)) - 1;
  if (last < 0) return { sound: null, bus: "sfx", haptics: [] };
  const steps: Step[] = Array.from({ length: last }, (_, i) => ({ sound: "count", beforeMs: ((last - i) * ms) / (last + 1), rate: COUNT_RISE ** i }));
  return { ...sfx("count"), rate: COUNT_RISE ** last, steps };
}

/** The flight that the camera's sweep, at its own pitch, is as long as; it is no higher or lower than these. */
const SWEEP = { ms: 480, rates: [0.8, 1.4] } as const;
const sweepRate = (ms: number): number => Math.min(SWEEP.rates[1], Math.max(SWEEP.rates[0], SWEEP.ms / ms));

export const isCombo = (cards: number): boolean => cards > 1;

function landingKind(m: Landing): LandingKind {
  return m.bomb ? (m.grade?.suit ? "royal" : "bomb") : m.goingOut && !m.closesRound ? "goingOut" : isCombo(m.cards) ? "combo" : "play";
}

const comboGain = (cards: number): number =>
  COMBO_GAIN_PAIR + ((1 - COMBO_GAIN_PAIR) * (Math.min(cards, COMBO_FULL_CARDS) - 2)) / (COMBO_FULL_CARDS - 2);

/** Semitones from the climb's A4, backwards from the last card before the landing: down D minor pentatonic from the D5 the landing's chord ends on. */
const CLIMB = [3, 0, -2, -4, -7, -9, -12, -14, -16, -19, -21, -24];
const climbRate = (beforeLanding: number): number => 2 ** (CLIMB[beforeLanding] / 12);

function climb({ cards, bomb, stepMs }: Landing): { steps?: readonly Step[] } {
  if (bomb || !stepMs) return {};
  const n = Math.min(cards - 1, CLIMB.length);
  return { steps: Array.from({ length: n }, (_, i) => ({ sound: "climb", beforeMs: (n - i) * stepMs, rate: climbRate(n - 1 - i) })) };
}

const RUN_GAIN_SHORTEST = 0.8;

/** A straight's landing, grander the longer it is. */
function runCue(cards: number): Pick<Cue, "sound" | "gain"> {
  if (cards >= RUN_HEARD.grand) return { sound: "runLong" };
  return { sound: "run", gain: RUN_GAIN_SHORTEST + ((1 - RUN_GAIN_SHORTEST) * (cards - RUN_HEARD.from)) / (RUN_HEARD.grand - 1 - RUN_HEARD.from) };
}

/** A landing that closes the match pulses nothing of its own: `matchOver`'s lead tap is on its contact. */
export function landingPulsesFor(m: Landing & { closesMatch?: boolean }): readonly PulseStep[] {
  if (m.closesMatch || !(m.bomb || m.mine)) return [];
  const kind = landingKind(m);
  const pulses = LANDING_PULSES[kind];
  return m.bomb || (m.grade?.height ?? 0) < FELT_FROM ? pulses : pulses.map((p, i) => (i === 0 ? { ...p, strength: HARDER[p.strength] } : p));
}

const tap = (t: TapHaptic): Haptic[] => [{ tap: t, atMs: 0 }];
const sfx = (sound: SoundId, haptics: Haptic[] = []): Cue => ({ sound, bus: "sfx", haptics });

export const MOMENTS = {
  matchOver: {
    priority: 100,
    cue: (m) => ({
      sound: m.outcome === "won" ? "matchWon" : m.outcome === "lost" ? "matchLost" : "roundNeutral",
      bus: "sting",
      haptics: [
        { tap: "medium", atMs: -MATCH_LEAD_MS },
        ...(m.outcome === "won" ? tap("success") : m.outcome === "lost" ? tap("warn") : []),
      ],
    }),
  },
  roundOver: {
    priority: 95,
    cue: (m) =>
      m.outcome === "won"
        ? { sound: "roundWon", bus: "sting", haptics: tap("success") }
        : m.outcome === "lost"
          ? { sound: "roundLost", bus: "sting", haptics: tap("warn") }
          : { sound: "roundNeutral", bus: "sting", haptics: tap("light") },
  },
  trickWon: { priority: 80, cue: (m) => (m.mine ? sfx("trick_win", tap("medium")) : sfx("trick_win_theirs")) },
  landing: {
    priority: 70,
    cue: (m) => {
      const kind = landingKind(m);
      if (kind === "bomb" || kind === "royal") return { sound: kind, bus: "sting", haptics: [] };
      const hit = { ...sfx(kind), ...climb(m) };
      if (kind === "goingOut") return { ...hit, under: "goingOutCard" };
      if (m.grade?.run) return { ...hit, ...runCue(m.cards) };
      const height = m.grade?.height ?? 0;
      return { ...hit, ...(kind === "combo" ? { gain: comboGain(m.cards), ...(m.cards > 2 && { under: "comboWeight" as const }) } : { gain: PLAY_GAIN[height] }), ...(height > 0 && { rate: HEIGHT_RATE[height] }) };
    },
  },
  pass: { priority: 60, cue: (m) => sfx("pass", m.mine ? tap("light") : []) },
  exchange: { priority: 55, cue: () => sfx("exchange", tap("light")) },
  reconnected: { priority: 52, cue: () => sfx("reconnected") },
  roomFull: { priority: 48, afterSting: true, cue: () => sfx("room_full") },
  seatFill: { priority: 47, afterSting: true, cue: () => sfx("seat_fill") },
  invited: { priority: 46, afterSting: true, cue: () => sfx("invited") },
  count: { priority: 28, cue: (m) => ticking(m.ms, m.points) },
  deal: { priority: 50, cue: (m) => ({ ...sfx("deal"), ...(m.endsAt !== undefined && { endsAt: m.endsAt }) }) },
  trickStart: { priority: 45, cue: () => sfx("trick_start") },
  turn: { priority: 40, cue: () => sfx("turn", tap("light")) },
  clockRunningOut: { priority: 35, cue: (m) => sfx("clockRunningOut", [{ tap: "medium", atMs: 0 - (m.leadMs ?? 0) }]) },
  opening: { priority: 18, cue: () => sfx("opening") },
  camera: { priority: 15, cue: (m) => ({ ...sfx("camera"), rate: sweepRate(m.ms) }) },
  give: { priority: 30, input: true, cue: () => sfx("play", tap("medium")) },
  reject: { priority: 25, input: true, cue: () => sfx("reject", tap("rigid")) },
  select: { priority: 20, input: true, cue: () => sfx("select", tap("selection")) },
  deselect: { priority: 20, input: true, cue: () => sfx("deselect", tap("selection")) },
} satisfies { [K in MomentKind]: MomentSpec<K> };

type AnySpec = { priority: number; input?: true; afterSting?: true; cue(m: Moment): Cue };
const specOf = (m: Moment) => MOMENTS[m.kind] as unknown as AnySpec;

export function cueFor(m: Moment): Cue {
  return specOf(m).cue(m);
}

export const yieldsToSting = (batch: Moment[]): boolean => batch.every((m) => specOf(m).afterSting);

export function mix(
  batch: Moment[],
  at: number,
  played: Played[],
  now = at
): { sound: ({ id: SoundId } & CueMix) | null; haptics: Haptic[]; withdrawn: SoundId[]; played: Played[] } {
  const ranked = batch.map((m) => ({ spec: specOf(m), cue: cueFor(m) })).sort((a, b) => b.spec.priority - a.spec.priority);
  const recent = played.filter((p) => p.at >= at - PILE_UP_WINDOW_MS);
  const near = recent.filter((p) => Math.abs(p.at - at) < PILE_UP_WINDOW_MS);
  const top = ranked.find((r) => r.cue.sound !== null);
  // A started sound cannot be taken back, so it holds its window; one still waiting yields to a higher one.
  const masked = !!top && !top.spec.input && near.some((p) => p.priority > top.spec.priority || p.at <= now);
  const how = top && { bus: top.cue.bus, gain: top.cue.gain, ...(top.cue.rate !== undefined && { rate: top.cue.rate }), under: top.cue.under, endsAt: top.cue.endsAt, ...(top.cue.steps && { steps: top.cue.steps }) };
  const sound = top?.cue.sound && how && !masked ? { id: top.cue.sound, ...how } : null;
  const withdrawn = sound && top ? near.filter((p) => p.priority < top.spec.priority && p.at > now) : [];
  const pulsed = batch.some((m) => m.kind === "landing" && landingPulsesFor(m).length > 0);
  const haptics = pulsed ? [] : (ranked.find((r) => r.cue.haptics.length > 0)?.cue.haptics ?? []);
  const kept = recent.filter((p) => !withdrawn.includes(p));
  return {
    sound,
    haptics,
    withdrawn: [...new Set(withdrawn.flatMap((p) => [p.id, ...(p.under ? [p.under] : []), ...(p.steps ?? [])]))],
    played: sound && top && !top.spec.input ? [...kept, { at, priority: top.spec.priority, id: sound.id, under: sound.under, ...(sound.steps && { steps: [...new Set(sound.steps.map((s) => s.sound))] }) }] : kept,
  };
}
