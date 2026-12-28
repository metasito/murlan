// Which screens of the menu lie over which, and the camera between them. A page never knows what it
// was opened from: home, a room and another page each stand here for as long as they are mounted, and
// the last of them is what a page opened now goes past.
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { cancelAnimation, Easing, ReduceMotion, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { router, type Href } from "expo-router";
import { NavigationContext } from "expo-router/react-navigation";
import { forgetPress, lastPress } from "@/components/cardLift";
import type { HomeMode } from "@/components/homeMenuModel";
import { CAMERA_MS, PAGE_MS, turnMs, TURNS, type Bound, type Flight } from "@/components/parts/camera";
import { NEUTRAL_ROOM } from "@/components/roomMode";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { event } from "@/lib/device/feedback";
import { SCREENS } from "@/lib/device/orientation";
import { e2e } from "@/lib/e2eConfig";
import { leaveScreen, leavesScreenWith } from "@/lib/goHome";
import { useOwnedValue } from "@/lib/motion";
import { useInFront } from "@/lib/useInFront";
import { useSystemBack } from "@/lib/useBackGuard";

type Navigation = NonNullable<React.ContextType<typeof NavigationContext>>;

interface Place {
  mode: () => HomeMode;
  /** The camera going past it to a page over it; null for a room, whose things only its own camera moves. */
  flight: Flight | null;
  /** Its own way out, where it was flown to. */
  leave?: (then: () => void) => void;
  /** Whether it is what is looked at: a table lies over a page without standing here. */
  inFront: () => boolean;
  /** A page's own screen, which its waiting stands in before it. */
  screen?: Navigation;
}

const places: Place[] = [];
const front = (): Place | undefined => places[places.length - 1];

/** What a page of `screen` is opened from: never its own waiting, which it takes the place of. */
const openedBy = (screen: Navigation | undefined): Place | undefined => places.findLast((place) => !screen || place.screen !== screen);

function stand(place: Place): () => void {
  coming = null;
  places.push(place);
  return () => {
    places.splice(places.indexOf(place), 1);
  };
}

/** Closes what is in front with `leave`, once the camera has come back out of it if it was flown to. */
export function flownOut(leave: () => void): void {
  const place = front();
  if (place?.leave && place.inFront()) place.leave(leave);
  else leave();
}
leavesScreenWith(flownOut);

const isInFront = (navigation: Navigation | undefined) => () => navigation?.isFocused() ?? true;

/** Home, or a room: what a page opened now is opened from. */
export function useStandsUnderPages(mode: HomeMode | null, flight: Flight | null): void {
  const navigation = useContext(NavigationContext);
  const shown = useRef(mode);
  useLayoutEffect(() => {
    shown.current = mode;
  }, [mode]);
  const stands = mode !== null;
  // Not anew for another mode: the order here is the order in which the screens were opened.
  useLayoutEffect(
    () => (stands ? stand({ mode: () => shown.current ?? NEUTRAL_ROOM, flight, inFront: isInFront(navigation) }) : undefined),
    [flight, navigation, stands]
  );
}

const rest = (flight: Flight, at: number) => {
  cancelAnimation(flight.clock);
  flight.heading.set(1);
  flight.clock.set(at);
};

/** Runs every one of `flights` past a page or back, on the beats of the way into a room. */
function run(flights: readonly Flight[], heading: 1 | -1, done: () => void): void {
  const end = heading > 0 ? CAMERA_MS.in : CAMERA_MS.out;
  const duration = heading > 0 ? PAGE_MS.in : PAGE_MS.out;
  // Not for a page alone: it takes the place of its own waiting, whose flight was heard.
  if (flights.length > 1) event([{ kind: "camera", ms: duration }]);
  flights.forEach(({ clock }, i) =>
    clock.set(
      withTiming(end, { duration, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
        "worklet";
        if (finished && i === 0) scheduleOnRN(done);
      })
    )
  );
}

/** Flies `flights` back from where the way in has got to, `gone` milliseconds after it set off, by the frames they came by. */
function turnRound(flights: readonly Flight[], gone: number, done: () => void): void {
  const duration = turnMs(gone, PAGE_MS.in, PAGE_MS.out);
  event([{ kind: "camera", ms: duration }]);
  flights.forEach(({ clock }, i) =>
    clock.set(
      withTiming(0, { duration, easing: Easing.bezier(...TURNS), reduceMotion: ReduceMotion.Never }, (finished) => {
        "worklet";
        if (finished && i === 0) scheduleOnRN(done);
      })
    )
  );
}

/** Longer than a page takes to be made: one that has not come by then was never opened. */
const NEVER_CAME = 3000;
let unanswered: ReturnType<typeof setTimeout> | undefined;

/**
 * Opens a page with `push`, the camera on its way already: making a page takes longer than a frame, and what is pressed
 * has to answer in the next one. The page flies on from wherever that has got to.
 */
export function flyPast(push: () => void): void {
  const place = front();
  const flight = place?.flight;
  if (flight && place.inFront()) {
    rest(flight, 0);
    flight.to.set("page");
    event([{ kind: "camera", ms: PAGE_MS.in }]);
    run([flight], 1, () => {});
    clearTimeout(unanswered);
    unanswered = setTimeout(() => {
      // By then home may be on a way of its own, on the same clock: into a room or to a table.
      if (front() === place && place.inFront() && flight.to.get() === "page") rest(flight, 0);
    }, NEVER_CAME);
  }
  push();
}

/** The page asked for and not there yet: until it is, what is under it still answers, and a second press would open a second one. */
let coming: { over: Place | undefined; by: number } | null = null;

/**
 * Opens a page over whatever it is asked from, home or another page: the one way there, so that Back leads to where
 * the player stood.
 */
export function useOpenPage(): (to: Href) => void {
  const calm = usePrefersReducedMotion() || e2e.noFlight;
  const inFront = useInFront();
  useEffect(() => {
    // Back from what never stood here, as the tutorial's table does not.
    if (inFront) coming = null;
  }, [inFront]);
  return useCallback(
    (to) => {
      if (coming && coming.over === front() && performance.now() < coming.by) return;
      coming = { over: front(), by: performance.now() + NEVER_CAME };
      // As a transition a page is made in slices, and what the camera goes past moves on meanwhile.
      const push = () => router.push(to, { inTransition: true });
      // The tutorial's table is no page, and would let nothing the camera went past come to rest.
      if (calm || to === "/tutorial") push();
      else flyPast(push);
    },
    [calm]
  );
}

const WEB = Platform.OS === "web";

const OVER = { presentation: "transparentModal", contentStyle: { backgroundColor: "transparent" } } as const;
const ALONE = { presentation: "card", contentStyle: SCREENS.contentStyle } as const;

/**
 * The web's navigator hides at once what a screen lies over, unless that screen is see-through, down to the night
 * every screen stands on. A phone's keeps both for as long as its own fade between them takes, and is told nothing.
 */
function showUnder(navigation: Navigation | undefined, shown: boolean): void {
  if (!WEB) return;
  for (let at = navigation; at; at = at.getParent()) {
    at.setOptions(shown ? OVER : ALONE);
    // The first screen of a group lies over whatever the group does.
    if (at.getState().index > 0) return;
  }
}

/**
 * A page's part in it: `arrival` moves its things as it is come to and left, `departure` as a page over it is, and
 * `through` says that what lies under it is still seen.
 */
export function usePageFlight(named: HomeMode | undefined) {
  const reduceMotion = usePrefersReducedMotion() || e2e.noFlight;
  const above = useContext(NavigationContext);
  const [navigation] = useState(() => above);
  const seen = useInFront();
  const openedFrom = () => openedBy(above);
  const [stands] = useState(() => reduceMotion || openedFrom() === undefined);
  const own = { clock: useOwnedValue(stands ? CAMERA_MS.in : 0), heading: useOwnedValue<1 | -1>(1), to: useOwnedValue<Bound>("page") };
  const passing = { clock: useOwnedValue(0), heading: useOwnedValue<1 | -1>(1), to: useOwnedValue<Bound>("page") };
  const [arrival] = useState<Flight>(() => own);
  const [departure] = useState<Flight>(() => passing);
  const [mode] = useState(() => named ?? openedFrom()?.mode() ?? NEUTRAL_ROOM);
  // A page that replaces another never sees that one: which it is over is known only once it is there itself.
  /** Where what brought it was pressed, which its one card comes up from. */
  const [from] = useState(() => (stands ? null : lastPress()));
  const [through, setThrough] = useState(() => WEB && !stands);
  const [flown, setFlown] = useState(false);
  const calm = useRef(reduceMotion);
  useLayoutEffect(() => {
    calm.current = reduceMotion;
  }, [reduceMotion]);

  useLayoutEffect(() => {
    const under = front();
    const past = calm.current ? null : (under?.flight ?? null);
    let arriving = false;
    let leaving = false;
    let setOff: number | null = null;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const see = (shown: boolean) => {
      setThrough(shown && WEB && past !== null);
      if (past) showUnder(navigation, shown);
    };
    // Both are drawn once at rest before anything moves, so a first frame costs the flight nothing.
    const drawn = (go: () => void) => (soon = setTimeout(go, CAMERA_MS.drawn));

    const leave = (then: () => void) => {
      if (!past || calm.current) {
        then();
        return;
      }
      if (leaving) return;
      leaving = true;
      // Still `leaving` then: a press in the frames before the page is taken away would fly home out of sight again.
      const home = () => {
        rest(past, 0);
        if (WEB) then();
      };
      if (arriving) {
        arriving = false;
        clearTimeout(soon);
        turnRound([past, arrival], setOff === null ? 0 : performance.now() - setOff, home);
        if (!WEB) then();
        return;
      }
      past.to.set("page");
      const back = [arrival, past];
      for (const flight of back) {
        cancelAnimation(flight.clock);
        flight.heading.set(-1);
        flight.clock.set(0);
      }
      see(true);
      drawn(() => {
        run([past, arrival], -1, home);
        if (!WEB) then();
      });
    };

    const place: Place = { mode: () => mode, flight: departure, leave: past ? leave : undefined, inFront: isInFront(navigation), screen: navigation };
    const go = stand(place);

    if (!under || calm.current) rest(arrival, CAMERA_MS.in);
    else {
      clearTimeout(unanswered);
      arriving = true;
      setFlown(past !== null);
      see(true);
      // Already past it: this is the page itself in the place of its own waiting.
      const passed = past !== null && past.clock.get() > 0;
      if (past && !passed) {
        past.to.set("page");
        past.heading.set(1);
      }
      drawn(() => {
        setOff = performance.now();
        run(past && !passed ? [arrival, past] : [arrival], 1, () => {
          arriving = false;
          forgetPress();
          see(false);
          if (past) rest(past, 0);
        });
      });
    }
    return () => {
      clearTimeout(soon);
      go();
      if (!past || !arriving) return;
      // A page that takes the place of its waiting stands here in this same commit and flies on. The tutorial's table
      // never does, and nobody else would bring what it went past back.
      setTimeout(() => {
        if (front() !== under) return;
        rest(past, 0);
        showUnder(navigation, false);
      });
    };
  }, [arrival, departure, mode, navigation]);

  useSystemBack(flown && seen, leaveScreen);
  return { arrival, departure, through, mode, from };
}
