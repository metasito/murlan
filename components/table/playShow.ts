// What the table's light does for each play, as one row of numbers a play, read against the milliseconds since its contact: the
// lamps (lamps.ts), the light under its cards and the light that runs along the rim. The higher a play, the farther its
// light goes.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { FlyDirection } from "../seatLayout.ts";
import type { ImpactTier } from "../impact.ts";
import type { PlayHeight } from "../../lib/playGrade";
import { glintRun, LAMP_SIDES, RIM_RUN as WHOLE } from "./lampLight.ts";
import { CLOSES_MS, FLIES_MS } from "./trick.ts";
import { Motion } from "../../lib/tokens.ts";

/** A lamp comes up `out` and goes down as it `cools`: most of its light at once, the rest of it slowly. */
type Curve = "line" | "in" | "out" | "inOut" | "cools";
/** `value` is reached at `ms`, by `curve` from the key before it. */
type Key = readonly [ms: number, value: number, curve?: Curve];

/** Light along the rim. `on`: one way, from the thrower round to the far foot. `both`: from the thrower both ways. `hit`: from over the pile both ways down to the viewer's hand. `to`: from over the pile to the seat, faster and faster, as a taken trick goes. */
export interface RimRun {
  way: "on" | "both" | "hit" | "to";
  metal: "steel" | "gold" | "suit";
  /** The share of the way it goes. */
  reach: number;
  /** When it sets out after contact, how long it is on its way, and how long it stays lit behind its head. */
  fromMs: number;
  runMs: number;
  staysMs: number;
  light: number;
}

export interface Show {
  /** How long before contact it begins, stretched over the throw, or where it `rolls` over the time from its first card's contact to its last's. */
  leadMs: number;
  /** Its light sets out along the rim with the first of its cards and walks on with them. */
  rolls: boolean;
  endMs: number;
  dip: readonly Key[];
  swell: readonly Key[];
  /** What the thrower's own lamp gains. */
  own: readonly Key[];
  /** The light out from under the cards, near them and over the whole cloth. */
  pile: readonly Key[];
  cloth: readonly Key[];
  rim: readonly RimRun[];
  /** The seats' lamps come back one after another, from the left, and leave the table to the one whose turn it is. */
  back: { fromMs: number; stepMs: number; upMs: number; holdMs: number; outMs: number } | null;
}

const NEVER: readonly Key[] = [[0, 0]];
const breath = (light: number, ms: number): readonly Key[] => [[0, 0], [30, light, "out"], [ms, 0, "cools"]];
const run = (way: RimRun["way"], reach: number, runMs: number, light: number, more: Partial<RimRun> = {}): RimRun => ({ way, metal: "steel", reach, fromMs: 10, runMs, staysMs: 320, light, ...more });
const show = (s: Partial<Show>): Show => ({ leadMs: 0, rolls: false, endMs: 480, dip: NEVER, swell: NEVER, own: NEVER, pile: NEVER, cloth: NEVER, rim: [], back: null, ...s });

const low = show({ endMs: 260, pile: breath(0.3, 260) });
const court = show({ endMs: 360, pile: breath(0.58, 360), cloth: breath(0.14, 360) });
const high = show({ endMs: 520, own: [[0, 0], [90, 0.4, "out"], [520, 0, "cools"]], pile: breath(0.8, 480), cloth: breath(0.3, 480), rim: [run("both", 0.5, 180, 0.9)] });
const joker = show({ endMs: 760, own: [[0, 0], [80, 0.5, "out"], [700, 0, "cools"]], swell: [[0, 0], [90, 0.22, "out"], [560, 0, "cools"]], pile: breath(0.9, 640), cloth: breath(0.42, 640), rim: [run("both", 1, 280, 1, { metal: "gold", staysMs: 420 })] });

const pair = show({ endMs: 380, pile: breath(0.7, 380), cloth: breath(0.22, 380), rim: [run("both", 0.3, 130, 0.7)] });
/** Three aces or three twos. */
const threeHigh = show({ ...high, endMs: 700, swell: [[0, 0], [90, 0.26, "out"], [560, 0, "cools"]], pile: breath(0.98, 640), cloth: breath(0.54, 640), rim: [run("both", 1, 270, 1, { metal: "gold", staysMs: 420 })] });
const three = show({ endMs: 640, swell: [[0, 0], [90, 0.2, "out"], [460, 0, "cools"]], own: [[0, 0], [90, 0.3, "out"], [520, 0, "cools"]], pile: breath(0.92, 500), cloth: breath(0.44, 500), rim: [run("both", 0.7, 230, 0.95)] });

const ROLL = 260;
/** A straight's light grows under its cards as they are put down, and runs on along the rim after the last. */
const straight = (reach: number, light: number, cloth: number, metal: RimRun["metal"], more: Partial<Show> = {}) => show({ ...more, leadMs: ROLL, rolls: true, endMs: 680, pile: [[-ROLL, 0], [0, 0.92], [540, 0, "cools"]], cloth: [[-ROLL, 0], [0, cloth], [540, 0, "cools"]], rim: [run("on", reach, 210, light, { metal, staysMs: 420 })] });
/** Under the longest runs the lamps sink a little too. */
const LONGEST: Partial<Show> = { dip: [[-ROLL, 0], [-60, 0.42, "in"], [0, 0.42], [90, 0, "out"]] };

const royal = show({
  leadMs: 260, endMs: 1150,
  dip: [[-260, 0], [-60, 0.55, "in"], [0, 0.55], [60, 0, "out"]],
  swell: [[0, 0], [120, 0.3, "out"], [900, 0, "cools"]],
  pile: breath(1, 760), cloth: breath(0.72, 860),
  rim: [
    run("hit", 1, 260, 1, { metal: "suit", fromMs: 0, staysMs: 620 }), run("hit", 1, 420, 0.9, { metal: "gold", fromMs: 120, staysMs: 560 }),
  ],
});

const BACK = { fromMs: 420, stepMs: 100, upMs: 120, holdMs: 180, outMs: 260 };
const bomb = show({
  leadMs: 380, endMs: 1240,
  dip: [[-380, 0], [-85, 1, "in"], [600, 1], [900, 0, "out"]],
  swell: [[-16, 0], [0, 0.5], [30, 0.8, "out"], [170, 0.34, "inOut"], [214, 0.55, "out"], [640, 0, "cools"]],
  pile: [[-16, 0], [0, 0.6], [30, 1, "out"], [490, 0, "cools"]],
  cloth: [[-16, 0], [0, 0.45], [40, 0.9, "out"], [170, 0.5, "inOut"], [214, 0.68, "out"], [620, 0, "cools"]],
  rim: [run("hit", 1, 170, 1, { fromMs: 0, staysMs: 430 })],
  back: BACK,
});
const bombOnBomb = show({
  ...bomb, endMs: 1400,
  dip: [[-380, 0], [-85, 1, "in"], [740, 1], [1040, 0, "out"]],
  swell: [[-16, 0], [0, 0.6], [30, 1, "out"], [170, 0.4, "inOut"], [214, 0.8, "out"], [760, 0, "cools"]],
  cloth: [[-16, 0], [0, 0.5], [40, 1, "out"], [170, 0.55, "inOut"], [214, 0.85, "out"], [760, 0, "cools"]],
  rim: [run("hit", 1, 150, 1, { fromMs: 0, staysMs: 430 }), run("hit", 1, 210, 1, { metal: "gold", fromMs: 194, staysMs: 560 })],
  back: { ...BACK, fromMs: 560 },
});

const won = show({
  endMs: 1100,
  own: [[0, 0], [260, 0.5, "out"], [700, 0.5], [1100, 0, "cools"]],
  swell: [[0, 0], [260, 0.3, "out"], [1000, 0, "cools"]],
  pile: breath(0.9, 420), cloth: breath(0.35, 600),
  rim: [run("both", 1, 420, 0.9, { metal: "gold", fromMs: 80, staysMs: 520 })],
});

/** A knock on the rim: a player who passes. */
const pass = show({ endMs: 320, own: [[0, 0], [50, 0.12, "out"], [300, 0, "cools"]], rim: [run("both", 0.1, 120, 0.6, { fromMs: 0, staysMs: 190 })] });
/** A trick on its way to its winner, from the moment it leaves: the light goes along the rim with it, and lands on them. */
const taken = show({
  endMs: 960,
  own: [[0, 0], [CLOSES_MS + FLIES_MS - 20, 0], [CLOSES_MS + FLIES_MS + 60, 0.5, "out"], [960, 0, "cools"]],
  pile: [[0, 0], [90, 0.4, "out"], [CLOSES_MS + 200, 0, "cools"]],
  rim: [run("to", 1, FLIES_MS, 0.85, { fromMs: CLOSES_MS, staysMs: 200 })],
});

/** What lights the table and is no landing. */
export type Cue = "pass" | "taken";
export const isCue = (of: ImpactTier | Cue): of is Cue => of === "pass" || of === "taken";
/** By the play's rung, and by its `PlayHeight`. */
export const SHOWS: Readonly<Record<ImpactTier | Cue, readonly [Show, Show, Show, Show]>> = {
  pass: [pass, pass, pass, pass],
  taken: [taken, taken, taken, taken],
  single: [low, court, high, joker],
  pair: [pair, pair, high, joker],
  triple: [three, three, threeHigh, threeHigh],
  straight: [straight(0.9, 1, 0.46, "steel"), straight(0.9, 1, 0.46, "steel"), straight(0.95, 1, 0.52, "gold"), straight(1, 1, 0.58, "gold", LONGEST)],
  royal_straight: [royal, royal, royal, royal],
  bomb: [bomb, bomb, bomb, bomb],
  bomb_on_bomb: [bombOnBomb, bombOnBomb, bombOnBomb, bombOnBomb],
  roundWon: [won, won, won, won],
  matchWon: [won, won, won, won],
};

const COOLS = 3;
function eased(curve: Curve, k: number): number {
  "worklet";
  if (curve === "in") return k * k;
  if (curve === "out") return 1 - (1 - k) ** 3;
  if (curve === "cools") return (1 - Math.exp(-COOLS * k)) / (1 - Math.exp(-COOLS));
  if (curve === "inOut") return k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
  return k;
}

/** Where a row of keys stands at `ms`: its first value before the first, its last after the last. */
export function at(keys: readonly Key[], ms: number): number {
  "worklet";
  let i = 0;
  while (i < keys.length && keys[i][0] <= ms) i++;
  if (i === 0) return keys[0][1];
  const [from, was] = keys[i - 1];
  if (i === keys.length) return was;
  const [to, value, curve = "line"] = keys[i];
  return was + (value - was) * eased(curve, (ms - from) / (to - from));
}

/** A flight's own time as a show's: its contact is 0, and all that comes before it, from `fromMs` on, is as long as `leadMs`. */
export function showMs(show: Show, elapsedMs: number, contactMs: number, fromMs = 0): number {
  "worklet";
  const since = elapsedMs - contactMs;
  return since >= 0 || contactMs <= fromMs ? Math.max(0, since) : (since / (contactMs - fromMs)) * Math.max(show.leadMs, 1);
}

/** What the table is told at `ms`: `turn` is whose lamp stays when a bomb's have come back. */
export function lampsAt(show: Show, ms: number, by: FlyDirection, turn: FlyDirection | null): Told {
  "worklet";
  const own = { bottom: 0, right: 0, top: 0, left: 0 };
  own[by] = at(show.own, ms);
  const dip = at(show.dip, ms);
  if (show.back) {
    const { fromMs, stepMs, upMs, holdMs, outMs } = show.back;
    let nth = 0;
    for (let i = LAMP_SIDES.length - 1; i > 0; i--) {
      const side = LAMP_SIDES[i];
      const since = ms - fromMs - stepMs * nth++;
      const up = Math.min(1, Math.max(0, since / upMs));
      const stays = side === turn;
      const gone = stays ? 0 : Math.min(1, Math.max(0, (since - upMs - holdMs) / outMs));
      // The lamp that stays hands over to its own turn's as the dip clears.
      own[side] += eased("out", up) * (stays ? dip : 1 - eased("cools", gone));
    }
  }
  return { dip, swell: at(show.swell, ms), own, pile: at(show.pile, ms), cloth: at(show.cloth, ms) };
}

/** The same show for a player whom flashes trouble: one slow rise and fall of half the light, no dark before it and no run along the rim. */
export function calmShow(show: Show): Show {
  const peak = (keys: readonly Key[]) => 0.5 * Math.max(...keys.map(([, value]) => value));
  const slow = (keys: readonly Key[]): readonly Key[] => (peak(keys) === 0 ? NEVER : [[0, 0], [260, peak(keys), "inOut"], [900, 0, "inOut"]]);
  return { ...show, leadMs: 0, rolls: false, endMs: 900, dip: NEVER, swell: slow(show.swell), own: slow(show.own), pile: slow(show.pile), cloth: slow(show.cloth), rim: [], back: null };
}

type Table = Readonly<Record<ImpactTier | Cue, readonly [Show, Show, Show, Show]>>;
const CALM = Object.fromEntries(Object.entries(SHOWS).map(([tier, rows]) => [tier, rows.map(calmShow)])) as unknown as Table;

/** What a landing's light does, `calm` for whom flashes trouble. */
export function showOf(tier: ImpactTier | Cue, height: PlayHeight, calm: boolean): Show {
  "worklet";
  return (calm ? CALM : SHOWS)[tier][height];
}

/** The least between two bombs' full light: each brightens the table twice, and nothing may do so more than three times in a second. */
export function soonAfter(tier: ImpactTier | Cue, sinceMs: number): boolean {
  "worklet";
  return SHOWS[tier][0].back !== null && sinceMs < Motion.duration.dwell;
}

/** A show's time when none is on. */
export const OVER = 1e6;
/** What the lamps have been told, and the cloth: `pile`, the light out from under the cards; `cloth`, over the whole of it. */
export interface Told { dip: number; swell: number; pile: number; cloth: number; own: Readonly<Record<FlyDirection, number>> }
export const NO_LIGHT: Told = { dip: 0, swell: 0, pile: 0, cloth: 0, own: { bottom: 0, right: 0, top: 0, left: 0 } };

/** `next` with what is left of the light it took over from, `sinceMs` after it did: a show that is cut short sinks away, it never goes out. */
export function lampsEased(next: Told, was: Told, sinceMs: number): Told {
  "worklet";
  const k = 1 - Math.min(1, Math.max(0, sinceMs / Motion.duration.notice));
  if (k === 0) return next;
  const own = { ...next.own };
  for (const side of LAMP_SIDES) own[side] = Math.max(own[side], k * was.own[side]);
  const most = (part: "dip" | "swell" | "pile" | "cloth") => Math.max(next[part], k * was[part]);
  return { dip: most("dip"), swell: most("swell"), pile: most("pile"), cloth: most("cloth"), own };
}

/** How much darker the table lies for as long as somebody can win the match with this round. */
export const MATCH_DARK = 0.26;
/** How far the light has drawn in round who has to move, 0 to 1: one step a second over a turn's last five. */
const HURRY = { from: 5, first: 0.4, step: 0.15 };
export const drawnIn = (secondsLeft: number): number => (secondsLeft <= 0 || secondsLeft > HURRY.from ? 0 : HURRY.first + (HURRY.from - secondsLeft) * HURRY.step);

/** How much darker than its own rest the whole table is with every lamp sunk. */
const DEEPER = 0.3;
export function clothDark({ dip, swell }: Told): number {
  "worklet";
  return DEEPER * dip * Math.max(0, 1 - swell);
}

const seatOn = (side: FlyDirection): number => {
  "worklet";
  return glintRun(side, "top").from;
};

/** How far off to either side the light sets out to the seat over the pile. */
const TO_TOP = 170;

export interface Leg { from: number; dir: 1 | -1; far: number }

export function legsOf(way: RimRun["way"], by: FlyDirection): readonly Leg[] {
  "worklet";
  const seat = by === "bottom" ? 0 : seatOn(by);
  if (way === "hit") return [{ from: WHOLE / 2, dir: 1, far: WHOLE / 2 }, { from: WHOLE / 2, dir: -1, far: WHOLE / 2 }];
  if (way === "on") return [by === "right" ? { from: seat, dir: -1, far: seat } : { from: seat, dir: 1, far: WHOLE - seat }];
  if (way === "to") {
    if (by === "bottom") return [{ from: WHOLE / 2, dir: 1, far: WHOLE / 2 }, { from: WHOLE / 2, dir: -1, far: WHOLE / 2 }];
    if (by === "top") return [{ from: seat - TO_TOP, dir: 1, far: TO_TOP }, { from: seat + TO_TOP, dir: -1, far: TO_TOP }];
    return [{ from: WHOLE / 2, dir: by === "right" ? 1 : -1, far: Math.abs(WHOLE / 2 - seat) }];
  }
  // Out of the viewer's own hand it climbs both sides of the table.
  if (by === "bottom") return [{ from: 0, dir: 1, far: WHOLE / 2 }, { from: WHOLE, dir: -1, far: WHOLE / 2 }];
  return [{ from: seat, dir: 1, far: WHOLE - seat }, { from: seat, dir: -1, far: seat }];
}

/** How far along the rim a run's light takes to come up, at its head, at the ends of its way and at the rim's own two. */
const SOFT = 58;
const smooth = (k: number): number => {
  "worklet";
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};
const wayOf = (run: RimRun, legs: readonly Leg[]): number => {
  "worklet";
  return Math.max(...legs.map((leg) => leg.far)) * run.reach;
};
/** How a run picks up its pace: what goes to a seat, as a taken trick's cards do. */
const paceOf = (run: RimRun): number => {
  "worklet";
  return run.way === "to" ? 1.5 : 1;
};
/** How much less light the rim has at the end of a run's way than at its source; what goes along with a trick has its source with it. */
const fallsOff = (run: RimRun): number => {
  "worklet";
  return run.way === "to" ? 0 : run.reach < 1 ? 1 : 0.5;
};
/** When a run's head has come `far` along its way, after it set out. */
const passesMs = (run: RimRun, far: number, longest: number): number => {
  "worklet";
  return run.runMs * (far / longest) ** (1 / paceOf(run));
};

/** Whether a run ever has light at `s`. */
export const everLit = (run: RimRun, legs: readonly Leg[], s: number): boolean =>
  legs.some(({ from, dir, far }) => Math.max(-dir * (s - from), dir * (s - from) - Math.min(far, wayOf(run, legs))) < SOFT);

/** When a run's last light is out, after contact. */
export function bandEnds(run: RimRun, legs: readonly Leg[]): number {
  "worklet";
  const longest = wayOf(run, legs);
  return run.fromMs + passesMs(run, longest + SOFT, longest) + run.staysMs;
}

/** How bright a run has the rim at `s` along it (`rimAt`), `ms` after contact: up as its head comes by, and sinking behind it. */
export function bandLight(run: RimRun, legs: readonly Leg[], s: number, ms: number): number {
  "worklet";
  const longest = wayOf(run, legs);
  let light = 0;
  for (const { from, dir, far } of legs) {
    const d = dir * (s - from);
    const end = Math.min(far, longest);
    const off = Math.max(0, -d, d - end);
    if (off >= SOFT) continue;
    const k = Math.min(end, Math.max(0, d)) / longest;
    const head = longest * (Math.max(0, ms - run.fromMs) / run.runMs) ** paceOf(run);
    const since = ms - run.fromMs - passesMs(run, k * longest + SOFT, longest);
    const left = 1 - Math.min(1, Math.max(0, since) / run.staysMs);
    light = Math.max(light, smooth((head - k * longest) / SOFT) * left ** 1.6 * smooth(1 - off / SOFT) * (1 - fallsOff(run) * k * k));
  }
  return run.light * light * smooth(Math.min(s, WHOLE - s) / SOFT);
}
