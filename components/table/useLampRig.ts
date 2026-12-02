import { useCallback, useEffect, useMemo, useState } from "react";
import { useAnimatedReaction, useSharedValue, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { STILL_LAMP } from "@/lib/tableLook";
import { RoundMoment, Motion } from "@/lib/theme";
import { useTraceSource } from "@/lib/e2eTrace";
import { useDuring } from "@/lib/motion";
import { AppState, Platform } from "react-native";
import { flareKindFor } from "@/components/impact";
import { createLampHold, designScale, GLIDE, lampControls, lampMoved, lampSettled, restingLamp, resumeLamp, stepLamp, untilFeltStep, untilRestPause, steppedLamp, type Lamp, type LampHold, type LampNow, type LampTarget, type LevelOwner, type Oval, type Pool } from "./lampRig";
import { createGlossTracks, type GlossTracks } from "./glossTrackStore";
import { endsCarry, isRested, restLight } from "./restEnds";
import { glossLightOf, nextGlossLight, nextShadeLevel, nextStillLight, type GlossLight } from "./cardGloss";
import { useLandingReaction } from "./useLandingReaction";
import { useBombBeat } from "./useBombBeat";
import type { LandingSignal } from "./useFlightClock";

/** The mockup's `deal` chapter: the lamp comes up from 75% as the cards fly. */
const BREATH_FROM = 0.75;
const BREATH_RATE = 2.2;

/** How long after its target moves the lamp has glided to within 5% of it: three of the glide's time constants. */
export const LAMP_SETTLE_MS = (3 / GLIDE) * 1000;

/** The controls keep their identities while the size changes, so an effect firing one can depend on them. */
export interface LampRig extends LampNow {
  /** The rig's own lamp, which it may have stopped stepping: what a frame draws is `now()`. A reaction reads it to run when the rig writes. */
  lamp: SharedValue<Lamp>;
  /** The lamp in the coarser steps the card glosses follow (`cardGloss.ts`). */
  glossLight: SharedValue<GlossLight>;
  /** The same light without the sway: where the lamp points, written when its target or level moves (`nextStillLight`). */
  stillLight: SharedValue<GlossLight>;
  /** Web only: the track the fans' gloss plays, baked where the lamp rests (`FanGloss`). Native draws every back live. */
  tracks?: GlossTracks;
  /** The lamp's level alone, in the steps the card shades follow: written when the level moves, never for the sway (`nextShadeLevel`). */
  shadeLevel: SharedValue<number>;
  /** Design points to the felt box's own. */
  sx: number;
  sy: number;
  /** `owner`'s hold on the level, `null` to release it; the lamp sits at the lowest hold. */
  hold(owner: LevelOwner, level: number | null, rate: number): void;
  freeze(amount: number): void;
  /** The viewer touched the table: a sway paused after `REST_PAUSE_S` untouched plays again. */
  touch(): void;
  /** True while the resting table has paused its sway, until the next touch or move: the motes sleep with it, and on web every track halts (`GlossTracks.halted`). */
  paused: SharedValue<boolean>;
}

/**
 * Native only: between the felt steps of a resting lamp's sway the rig only reads the clock, and after `REST_PAUSE_S`
 * untouched it stops outright. Not a JS timer: React Native polls one due within a second on every vsync anyway
 * (`RCTTiming`), and each wake would cost two thread hops.
 */
interface Doze {
  /** `performance.now()` on the UI thread when the rig last stepped at rest; NaN while it steps every frame or is paused. */
  since: SharedValue<number>;
  /** When the sway next crosses a felt step, on the same clock. */
  wakeAt: SharedValue<number>;
}

/** What `untilRestPause` is asked of, on both platforms. */
interface Rest {
  /** The rig's clock at the last touch or control. */
  touchedT: SharedValue<number>;
  paused: SharedValue<boolean>;
}

/** A control that changes nothing but the touch it records: a worklet, as `control` calls it on the UI thread. */
const touched = (_s: Lamp) => {
  "worklet";
};

function catchUp(s: Lamp, doze: Doze, reduced: boolean): void {
  "worklet";
  const since = doze.since.value;
  if (Number.isNaN(since)) return;
  doze.since.value = NaN;
  resumeLamp(s, (performance.now() - since) / 1000, reduced);
}

function lampStepper(lamp: SharedValue<Lamp>, glossLight: SharedValue<GlossLight>, stillLight: SharedValue<GlossLight>, shadeLevel: SharedValue<number>, reduced: SharedValue<boolean>, tracks: GlossTracks | undefined, hold: LampHold | undefined, rest: Rest, doze: Doze | undefined, web: WebRest | undefined) {
  return (frame: FrameInfo): boolean => {
    "worklet";
    const s = lamp.value;
    if (hold?.held()) hold.resume(s);
    else if (doze && !Number.isNaN(doze.since.value)) {
      if (performance.now() < doze.wakeAt.value) return true;
      catchUp(s, doze, reduced.value);
    } else stepLamp(s, hold ? hold.step(frame.timestamp) : (frame.timeSincePreviousFrame ?? 0) / 1000, reduced.value);
    if (lampMoved(s)) lamp.modify(undefined, true);
    const gloss = nextGlossLight(glossLight.value, s);
    if (gloss) glossLight.value = gloss;
    const still = nextStillLight(stillLight.value, s);
    if (still) stillLight.value = still;
    // Called as the page, not scheduled onto it: on web a worklet runs on the JS thread, and `tracks` and `hold` are undefined on native, which never gets here.
    tracks?.follow(s);
    const level = nextShadeLevel(shadeLevel.value, s);
    if (level !== null) shadeLevel.value = level;
    if (hold && tracks && endsCarry(s, tracks.ends.value, reduced.value)) {
      hold.hold();
      web?.onHold();
      return false;
    }
    // On web only where the tracks cannot carry the sway (the fallback felt, or an end B given up): the rig steps it.
    if (!reduced.value && isRested(s)) {
      if (untilRestPause(s.t, rest.touchedT.value) === 0) {
        rest.paused.value = true;
        web?.halt();
        return false;
      }
      if (!doze) return true;
      const now = performance.now();
      doze.since.value = now;
      doze.wakeAt.value = now + untilFeltStep(s) * 1000;
      return true;
    }
    return !lampSettled(s, reduced.value);
  };
}

/** Web: where the tracks carry the sway on the compositor no rig frame runs to see the rest deadline pass, so a timer armed as the rig holds asks `untilRestPause`. */
interface WebRest {
  onHold(): void;
  /** Before a control carries the lamp on: a paused table plays again. */
  wake(): void;
  /** The tracks and the held clock stand while the page is hidden or the table paused, and run otherwise. */
  halt(): void;
  stop(): void;
}

function createWebRest(hold: LampHold, tracks: GlossTracks, { touchedT, paused }: Rest): WebRest {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const halt = () => {
    const on = document.hidden || paused.value;
    hold.shown(!on);
    tracks.halt(on);
  };
  const check = () => {
    if (!hold.held()) return;
    const left = untilRestPause(hold.clock(), touchedT.value);
    if (left > 0) {
      timer = setTimeout(check, left * 1000);
      return;
    }
    paused.value = true;
    halt();
  };
  return {
    onHold: () => {
      clearTimeout(timer);
      check();
    },
    wake: () => {
      if (!paused.value) return;
      paused.value = false;
      halt();
    },
    halt,
    stop: () => clearTimeout(timer),
  };
}

export function useLampRig({
  pool,
  oval = null,
  waits = false,
  seat = null,
  deal,
  width,
  height,
  landing,
  dim = false,
}: {
  pool: Pool;
  /** The oval a move between seats rides round; null glides every move straight. */
  oval?: Oval | null;
  /** `pool` is a turn's seat: the lamp goes once the seat has held the turn (`lampControls.setTarget`). */
  waits?: boolean;
  /** Which place `pool` is, so a resize of the same seat is no new turn. */
  seat?: LampTarget | null;
  /** Held at `RoundMoment.lostLevel` while true, back to 1 after. */
  dim?: boolean;
  /** A deal under way, `offsetMs` its onset on its clock: the lamp comes up a lead after it. */
  deal: { offsetMs: number; clock: SharedValue<number> } | undefined;
  width: number;
  height: number;
  /** A landing that flares (#765) flares the lamp, and a bomb's kicks it, on the contact frame. */
  landing: SharedValue<LandingSignal>;
}): LampRig {
  const reduceMotion = usePrefersReducedMotion() || STILL_LAMP;
  const reduced = useSharedValue(reduceMotion);
  const resting = restingLamp(pool, deal ? BREATH_FROM : 1);
  const lamp = useSharedValue<Lamp>(resting);
  const glossLight = useSharedValue<GlossLight>(glossLightOf(resting));
  const stillLight = useSharedValue<GlossLight>(glossLightOf(resting));
  const shadeLevel = useSharedValue(resting.level);
  const [px, py, reach] = pool;
  const rest = useSharedValue<GlossLight>(restLight(resting));
  const fanLight = useSharedValue<GlossLight>(glossLightOf(resting));
  const ends = useSharedValue(0);
  const [hold] = useState(() => (Platform.OS === "web" ? createLampHold(lamp, reduced) : undefined));
  const [reader] = useState(() => hold ?? steppedLamp(lamp));
  const [tracks] = useState(() => (Platform.OS === "web" ? createGlossTracks(reader, { rest, light: fanLight, ends }, resting) : undefined));

  // The compiler drops a `useCallback` around a worklet, and `useFrameCallback` re-registers
  // on every new identity, stepping one frame with dt 0 each render.
  const dozeSince = useSharedValue(NaN);
  const touchedT = useSharedValue(0);
  const paused = useSharedValue(false);
  const wakeAt = useSharedValue(0);
  const [doze] = useState<Doze | undefined>(() => (hold ? undefined : { since: dozeSince, wakeAt }));
  const [webRest] = useState(() => (hold && tracks ? createWebRest(hold, tracks, { touchedT, paused }) : undefined));
  const [step] = useState(() => lampStepper(lamp, glossLight, stillLight, shadeLevel, reduced, tracks, hold, { touchedT, paused }, doze, webRest));
  const wake = useDuring(step, true);
  const [control] = useState(() => (apply: (s: Lamp) => void) => {
    "worklet";
    lamp.modify((s) => {
      "worklet";
      // Before the hold carries the lamp on: a paused table's clock stood still, and resumes from where it stopped.
      webRest?.wake();
      hold?.resume(s);
      if (doze) catchUp(s, doze, reduced.value);
      touchedT.value = s.t;
      paused.value = false;
      apply(s);
      return s;
    }, true);
    wake();
  });

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") control(touched);
    });
    return () => sub.remove();
  }, [control]);
  useEffect(() => () => webRest?.stop(), [webRest]);
  const [resumeRig] = useState(() => (then?: () => void) => {
    "worklet";
    if (hold?.held())
      lamp.modify((s) => {
        "worklet";
        hold.resume(s);
        return s;
      }, true);
    then?.();
    wake();
  });

  useEffect(() => {
    control(() => {
      "worklet";
      reduced.set(reduceMotion);
    });
  }, [reduceMotion, reduced, control]);

  useEffect(() => {
    if (!webRest) return;
    webRest.halt();
    document.addEventListener("visibilitychange", webRest.halt);
    return () => document.removeEventListener("visibilitychange", webRest.halt);
  }, [webRest]);

  const [ox, oy, ax, ay] = oval ?? [];
  useEffect(() => {
    const round: Oval | null = ox === undefined ? null : [ox, oy!, ax!, ay!];
    control((s) => {
      "worklet";
      lampControls.setTarget(s, [px, py, reach], reduced.value, { oval: round, waits, seat });
    });
  }, [px, py, reach, ox, oy, ax, ay, waits, seat, reduced, control]);

  useEffect(() => {
    control((s) => {
      "worklet";
      if (dim) lampControls.hold(s, "lost", RoundMoment.lostLevel, RoundMoment.lostLevelRate);
      else lampControls.hold(s, "lost", null, RoundMoment.releaseRate);
    });
  }, [dim, control]);

  const dealClock = deal?.clock;
  const riseAt = (deal?.offsetMs ?? 0) + Motion.deal.lead;
  useEffect(() => {
    if (!dealClock) return;
    control((s) => {
      "worklet";
      lampControls.hold(s, "breath", BREATH_FROM, BREATH_RATE);
      s.lvl = s.lvlT;
    });
    // A deal gone before its rise leaves the lamp where it would have risen to, at once.
    return () => {
      control((s) => {
        "worklet";
        if (s.holds.breath === 1) return;
        lampControls.hold(s, "breath", null, BREATH_RATE);
        s.lvl = s.lvlT;
      });
    };
  }, [dealClock, control]);
  useAnimatedReaction(
    () => (dealClock ? dealClock.value : -1),
    (now, prev) => {
      if (now < riseAt || (prev !== null && prev >= riseAt)) return;
      control((s) => {
        "worklet";
        lampControls.hold(s, "breath", null, BREATH_RATE);
      });
    }
  );

  useAnimatedReaction(
    () => ends.value,
    (now, before) => {
      if (now !== 0 || before === null || before === 0) return;
      resumeRig();
    }
  );

  useLandingReaction(landing, (l) => {
    "worklet";
    if (flareKindFor(l.tier) !== "settle" || reduced.value) return;
    control((s) => {
      "worklet";
      lampControls.flare(s, false);
    });
  });
  useBombBeat(landing, reduceMotion, () => {
    "worklet";
    control((s) => {
      "worklet";
      lampControls.flare(s, false);
      lampControls.kick(s, false);
    });
  });

  const { sx, sy } = designScale(width, height);
  // `rig`, `held`, `ends` and `rested` are the rig's own, not the drawn lamp's: a rig that neither steps nor may hold is a stuck rig, which the specs must see.
  useTraceSource(
    "lamp",
    useCallback(() => {
      const own = lamp.value;
      const s = reader.now();
      return {
        x: s.lx * sx,
        y: s.ly * sy,
        level: s.level,
        flare: s.f,
        r: s.r,
        ph: s.ph,
        freeze: s.freeze,
        kick: s.kick,
        clock: s.t,
        rig: own.t,
        held: hold?.held() ?? false,
        ends: tracks?.ends.value ?? 0,
        rested: isRested(own),
      };
    }, [lamp, reader, hold, tracks, sx, sy])
  );

  const controls = useMemo((): Pick<LampRig, "hold" | "freeze" | "touch"> => {
    return {
      touch: () => {
        if (paused.value) control(touched);
        else touchedT.set(reader.clock());
      },
      hold: (owner, level, rate) =>
        control((s) => {
          "worklet";
          lampControls.hold(s, owner, level, rate);
        }),
      freeze: (amount) =>
        control((s) => {
          "worklet";
          lampControls.freeze(s, amount);
        }),
    };
  }, [control, paused, touchedT, reader]);

  return useMemo(() => ({ lamp, now: reader.now, clock: reader.clock, glossLight, stillLight, tracks, shadeLevel, paused, sx, sy, ...controls }), [lamp, reader, glossLight, stillLight, tracks, shadeLevel, paused, sx, sy, controls]);
}
