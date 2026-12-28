import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Easing, ReduceMotion, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Platform } from "react-native";
import { router, type Href } from "expo-router";
import { CAMERA_MS, FLOWN_MS, HAND_OVER_MS, turnMs, TURNS, type Bound, type Flight } from "@/components/parts/camera";
import type { HomeMode } from "@/components/homeMenuModel";
import { awaitReturn, backHome, diveToTable, keepDraft, keptDraft, land, rises, takeRise, type Landing, type RoomDraft } from "@/components/rooms/flightPlan";
import { keepWay } from "@/components/rooms/way";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { event } from "@/lib/device/feedback";
import { e2e } from "@/lib/e2eConfig";
import { useOwnedValue } from "@/lib/motion";
import { useSystemBack } from "@/lib/useBackGuard";

const ROOM_AT: Record<HomeMode, Href> = {
  offline: { pathname: "/lobby", params: { mode: "bot" } },
  passAndPlay: { pathname: "/lobby", params: { mode: "local" } },
  online: "/(online)/quickmatch",
  friends: "/(online)",
};

/** One way in or back. `turned`: asked back on the way in, which is then flown backwards from where it was. On the way back, `left` takes the room's own screen from over home. */
type Trip = { mode: HomeMode; way: "in"; taken: boolean; turned: boolean } | { mode: HomeMode; way: "out"; draft: RoomDraft; left: () => void };

/**
 * Home's camera. It goes into the front card, hands over to that room's own screen once nothing moves
 * any more, and comes back out of it the same way. A room opened by its address, or left by the browser's
 * own way back, is simply there or gone, and so is one whose code is not here yet (`ready`). To a table
 * it goes through the card, and comes up out of the card of the one that was left: `onRise` brings that to the front.
 * `covered` is when it may put itself back in order unseen.
 */
export function useCamera(focused: boolean, ready: boolean, onRise: (mode: HomeMode) => void, turn?: SharedValue<number>, covered = !focused) {
  const reduceMotion = usePrefersReducedMotion() || e2e.noFlight;
  const clock = useOwnedValue(0);
  const [under] = useState(() => !reduceMotion && rises());
  const heading = useOwnedValue<1 | -1>(under ? -1 : 1);
  const to = useOwnedValue<Bound>(under ? "table" : "room");
  const [flight] = useState<Flight>(() => ({ clock, heading, to, turn }));
  const [trip, setTrip] = useState<Trip | null>(null);
  /** Whose card the camera goes through, to a table or up from one. */
  const [passing, setPassing] = useState<HomeMode | null>(null);
  const [rising, setRising] = useState(false);
  const last = useRef<HomeMode>("offline");
  /** What was pressed in the room before its own screen was there. */
  const asked = useRef<Omit<Landing, "draft"> & Partial<Pick<Landing, "draft">>>({ start: false, back: false });
  const waiting = useRef<(() => void) | null>(null);
  /** When the way in set off, while it can still be turned round. */
  const setOff = useRef<number | null>(null);
  /** A second press may come before the first is rendered. */
  const underWay = useRef<"off" | "home" | null>(null);
  const homeward = trip ? trip.way === "out" || trip.turned : passing !== null && rising;
  useLayoutEffect(() => {
    underWay.current = homeward ? "home" : trip || passing ? "off" : null;
  });

  // A push is not dropped for being the second: two quick presses would lay two screens over home.
  const gone = useRef(false);
  useLayoutEffect(() => {
    if (focused) gone.current = false;
  }, [focused]);
  /** Leaves home for another screen, once. */
  const open = useCallback((push: () => void) => {
    if (gone.current) return;
    gone.current = true;
    push();
  }, []);

  const fly = useCallback(
    (to: 1 | -1, arrived: () => void, ms?: number) => {
      const length = to > 0 ? CAMERA_MS.in : CAMERA_MS.out;
      const duration = ms ?? length;
      event([{ kind: "camera", ms: duration }]);
      heading.set(to);
      clock.set(0);
      clock.set(
        withTiming(length, { duration, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(arrived);
        })
      );
    },
    [clock, heading]
  );
  const home = useCallback(() => {
    setTrip(null);
    setPassing(null);
    underWay.current = null;
    const next = waiting.current;
    waiting.current = null;
    next?.();
  }, []);

  const way = trip?.way;
  // The room is drawn once over home at rest before anything moves, so its first frame costs the flight nothing.
  useLayoutEffect(() => {
    if (way !== "in") return;
    const drawn = setTimeout(() => {
      if (asked.current.back) {
        home();
        return;
      }
      setOff.current = performance.now();
      fly(1, () => {
        if (asked.current.back) return;
        setOff.current = null;
        const { draft } = asked.current;
        if (draft) land(Object.assign(asked.current, { draft }));
        // Made in slices: home's copy of the room stands and answers until the screen lies over it.
        open(() => router.push(ROOM_AT[last.current], { inTransition: true }));
      }, FLOWN_MS.in);
    }, CAMERA_MS.drawn);
    return () => {
      clearTimeout(drawn);
      setOff.current = null;
    };
  }, [fly, home, open, way]);

  const left = trip?.way === "out" ? trip.left : undefined;
  useLayoutEffect(() => {
    if (!left) return;
    const drawn = setTimeout(left, CAMERA_MS.drawn);
    return () => clearTimeout(drawn);
  }, [left]);
  useEffect(() => {
    if (way !== "out" || !focused) return;
    if (Platform.OS !== "ios") return fly(-1, home);
    // The room's own screen still lies over home, going: what set off under it would be seen twice.
    const alone = setTimeout(() => fly(-1, home), HAND_OVER_MS);
    return () => clearTimeout(alone);
  }, [fly, focused, home, way]);

  // Covered by the room's own screen: home puts itself back in order out of sight.
  if (covered && trip?.way === "in") setTrip(null);
  useEffect(() => {
    if (!way && focused) backHome();
  }, [focused, way]);
  // Not for a change of focus alone: a page has home fly with it (components/pageFlight.ts).
  // Only after a flight, never on opening: this runs after the rise below has put the camera in its card, and before `passing` says so.
  const flew = useRef(false);
  useEffect(() => {
    const flies = !!way || !!passing;
    if (flew.current && !flies) {
      heading.set(1);
      clock.set(0);
    }
    flew.current = flies;
  }, [clock, heading, passing, way]);

  useEffect(
    () =>
      awaitReturn((carried, ready) => {
        to.set("room");
        heading.set(-1);
        clock.set(0);
        setTrip({ mode: carried.mode, way: "out", draft: carried, left: ready });
      }),
    [clock, heading, to]
  );

  /** Through the card of `mode` to a table that is there already. */
  const dive = (mode: HomeMode, push: () => void) => {
    keepWay(mode);
    if (reduceMotion) {
      open(push);
      return;
    }
    if (underWay.current) return;
    underWay.current = "off";
    to.set("table");
    setRising(false);
    setPassing(mode);
    fly(1, () => diveToTable(mode, () => open(push)), FLOWN_MS.table);
  };
  const latest = useRef(onRise);
  const pass = useRef(setPassing);
  const rise = useRef(setRising);
  const again = useRef(setTrip);
  useLayoutEffect(() => {
    latest.current = onRise;
  });
  useLayoutEffect(() => {
    if (!focused) return;
    // A way in that home was never told is over.
    pass.current(null);
    again.current((now) => (now?.way === "in" ? null : now));
    const mode = takeRise();
    if (!mode) return;
    latest.current(mode);
    if (reduceMotion) return;
    to.set("table");
    heading.set(-1);
    clock.set(0);
    pass.current(mode);
    rise.current(true);
    const drawn = setTimeout(() => fly(-1, home), CAMERA_MS.drawn);
    return () => clearTimeout(drawn);
  }, [clock, fly, focused, heading, home, reduceMotion, to]);
  // Covered by the table: home is itself again out of sight.
  if (covered && passing) setPassing(null);

  /** `taken`: from its place behind the front card. */
  const enter = (mode: HomeMode, taken = false) => {
    if (underWay.current) return;
    last.current = mode;
    keepWay(mode);
    if (reduceMotion || !ready) {
      open(() => router.push(ROOM_AT[mode], { inTransition: true }));
      return;
    }
    asked.current = { draft: keptDraft(mode), start: false, back: false };
    to.set("room");
    underWay.current = "off";
    setTrip({ mode, way: "in", taken, turned: false });
  };
  /** Runs what a press on home asks for: at once, or when the camera is back if it is on its way there. The first press that leaves home is the one that counts. */
  const whenHome = (press: () => void) => {
    if (underWay.current === "home") waiting.current = press;
    else if (!underWay.current && !gone.current) press();
  };
  const onDraft = useCallback((set: RoomDraft) => {
    keepDraft(set);
    asked.current.draft = set;
  }, []);
  const onStart = useCallback(() => {
    asked.current.start = true;
  }, []);
  const onBack = useCallback(() => {
    asked.current.back = true;
    if (setOff.current === null) return;
    const duration = turnMs(performance.now() - setOff.current, FLOWN_MS.in, CAMERA_MS.out);
    setOff.current = null;
    setTrip((now) => (now?.way === "in" ? { ...now, turned: true } : now));
    event([{ kind: "camera", ms: duration }]);
    clock.set(
      withTiming(0, { duration, easing: Easing.bezier(...TURNS), reduceMotion: ReduceMotion.Never }, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(home);
      })
    );
  }, [clock, home]);
  // On its way in the room has no screen of its own yet, so a way back would leave the game.
  useSystemBack(way === "in", onBack);
  return { flight, trip, passing, homeward, open, enter, dive, whenHome, pressed: { onDraft, onStart, onBack } };
}
