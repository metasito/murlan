import type { Bus } from "./audioEngine";
import type { PulseStrength, TapHaptic } from "./hapticsEngine";
import type { SoundId } from "./soundAssets";

type Outcome = "won" | "lost" | "neutral" | "draw";
type Plain = "trickStart" | "select" | "deselect" | "reject" | "give" | "pass" | "deal" | "exchange" | "turn" | "clockRunningOut" | "reconnected" | "seatFill" | "roomFull";

export type Moment =
  | ({ kind: "landing" } & Landing)
  /** `mine`: the viewer's side took it, the viewer or, in teams, their partner. */
  | { kind: "trickWon"; mine: boolean }
  | { kind: "roundOver"; outcome: Outcome }
  | { kind: "matchOver"; outcome: Outcome }
  | { [K in Plain]: { kind: K } }[Plain];
export type MomentKind = Moment["kind"];
export type LandingKind = "play" | "combo" | "goingOut" | "bomb";

export interface Landing {
  cards: number;
  bomb: boolean;
  mine: boolean;
  /** The throw emptied its thrower's hand. */
  goingOut?: boolean;
  /** The throw ended the round, whose own sting is then the going-out's cue. */
  closesRound?: boolean;
}

export interface PulseStep {
  strength: PulseStrength;
  offsetMs: number;
}

export interface Haptic {
  tap: TapHaptic;
  atMs: number;
}

export interface Cue {
  sound: SoundId | null;
  bus: Bus;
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
}

export const PILE_UP_WINDOW_MS = 120;
const MATCH_LEAD_MS = 300;

export const LANDING_PULSES: Record<LandingKind, readonly PulseStep[]> = {
  play: [{ strength: "light", offsetMs: 0 }],
  combo: [{ strength: "medium", offsetMs: 0 }],
  goingOut: [
    { strength: "medium", offsetMs: 0 },
    { strength: "light", offsetMs: 120 },
  ],
  bomb: [
    { strength: "rigid", offsetMs: 0 },
    { strength: "heavy", offsetMs: 256 },
    { strength: "light", offsetMs: 416 },
  ],
};

export const isCombo = (cards: number): boolean => cards > 1;

function landingKind(m: Landing): LandingKind {
  return m.bomb ? "bomb" : m.goingOut && !m.closesRound ? "goingOut" : isCombo(m.cards) ? "combo" : "play";
}

/** A landing that closes the match pulses nothing of its own: `matchOver`'s lead tap is on its contact. */
export function landingPulsesFor(m: Landing & { closesMatch?: boolean }): readonly PulseStep[] {
  return !m.closesMatch && (m.bomb || m.mine) ? LANDING_PULSES[landingKind(m)] : [];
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
          : { sound: "roundNeutral", bus: "sting", haptics: [] },
  },
  trickWon: { priority: 80, cue: (m) => sfx(m.mine ? "trick_win" : "trick_win_theirs") },
  landing: {
    priority: 70,
    cue: (m) => {
      const kind = landingKind(m);
      return kind === "bomb" ? { sound: "bomb", bus: "sting", haptics: [] } : sfx(kind);
    },
  },
  pass: { priority: 60, cue: () => sfx("pass") },
  exchange: { priority: 55, cue: () => sfx("exchange") },
  reconnected: { priority: 52, cue: () => sfx("reconnected") },
  roomFull: { priority: 48, afterSting: true, cue: () => sfx("room_full") },
  seatFill: { priority: 47, afterSting: true, cue: () => sfx("seat_fill") },
  deal: { priority: 50, cue: () => sfx("deal") },
  trickStart: { priority: 45, cue: () => sfx("trick_start") },
  turn: { priority: 40, cue: () => sfx("turn", tap("light")) },
  clockRunningOut: { priority: 35, cue: () => sfx("clockRunningOut", tap("medium")) },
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
): { sound: { id: SoundId; bus: Bus } | null; haptics: Haptic[]; withdrawn: SoundId[]; played: Played[] } {
  const ranked = batch.map((m) => ({ spec: specOf(m), cue: cueFor(m) })).sort((a, b) => b.spec.priority - a.spec.priority);
  const recent = played.filter((p) => p.at >= at - PILE_UP_WINDOW_MS);
  const near = recent.filter((p) => Math.abs(p.at - at) < PILE_UP_WINDOW_MS);
  const top = ranked.find((r) => r.cue.sound !== null);
  // A started sound cannot be taken back, so it holds its window; one still waiting yields to a higher one.
  const masked = !!top && !top.spec.input && near.some((p) => p.priority > top.spec.priority || p.at <= now);
  const sound = top?.cue.sound && !masked ? { id: top.cue.sound, bus: top.cue.bus } : null;
  const withdrawn = sound && top ? near.filter((p) => p.priority < top.spec.priority && p.at > now) : [];
  const pulsed = batch.some((m) => m.kind === "landing" && landingPulsesFor(m).length > 0);
  const haptics = pulsed ? [] : (ranked.find((r) => r.cue.haptics.length > 0)?.cue.haptics ?? []);
  const kept = recent.filter((p) => !withdrawn.includes(p));
  return {
    sound,
    haptics,
    withdrawn: withdrawn.map((p) => p.id),
    played: sound && top && !top.spec.input ? [...kept, { at, priority: top.spec.priority, id: sound.id }] : kept,
  };
}
