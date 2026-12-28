import { useEffect, useState } from "react";
import {
  GestureStateManager,
  PointerType,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import {
  makeMutable,
  ReduceMotion,
  useAnimatedReaction,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { cardUnder, CHOSEN_EDGE, movingStrips, risen, selectTilt, slotPlace, type HandRow, type Refan } from "@/components/handLayout";
import { dropIndex } from "@/components/handOrder";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { Hold, LONG_PRESS_MS, Motion, motionMs } from "@/lib/theme";
import {
  carriedIds,
  closedFan,
  DRAG_SLOP,
  firstGap,
  homeOf,
  homeTurn,
  leanOf,
  NO_OFFSET,
  pressedAgain,
  pressSide,
  releaseOf,
  travelOf,
  type Offset,
  type Press,
  type Travel,
} from "./handCarry";
import type { HandSelection } from "./useSelection";

/** A one-off off the scale: no duration at all, since a press however long is still a press. `setTimeout` fires at once past it. */
const ANY_PRESS_MS = 2 ** 31 - 1;
/** Off the fan: a held card reads as one being picked out of a hand still being held. */
const HELD_RISE = 8;
/** How long a lean lasts once the finger has stopped: no event says that it has. */
const LEAN_MS = { in: 70, out: 240 };

/** One card's part in a drag, for the life of the hand: its view follows these alone, so a finger's frame costs the cards it carries. */
export interface Carry {
  /** Its way to a new place as the row closes or opens, which a finger landing on it meets it on. */
  refan: { from: SharedValue<Refan["from"]>; k: SharedValue<number> };
  by: SharedValue<number>;
  hold: SharedValue<{ x: number; y: number } & Offset>;
  lean: SharedValue<number>;
  land: SharedValue<Offset>;
}
export type Carries = Record<string, Carry>;

const freshCarry = (): Carry => ({
  refan: { from: makeMutable({ dx: 0, dy: 0, s: 1 }), k: makeMutable(0) },
  by: makeMutable(0),
  hold: makeMutable({ x: 0, y: 0, ...NO_OFFSET }),
  lean: makeMutable(0),
  land: makeMutable(NO_OFFSET),
});

const withCarries = (had: Carries, ids: readonly string[]): Carries => ({
  ...had,
  ...Object.fromEntries(ids.filter((id) => !had[id]).map((id) => [id, freshCarry()])),
});

/** Each card's `Carry`, kept for as long as the hand is mounted: a new one would leave a card's view on the old for a frame. */
export function useCarries(ids: readonly string[]): Carries {
  const [carries, setCarries] = useState(() => withCarries({}, ids));
  if (ids.some((id) => !carries[id])) setCarries(withCarries(carries, ids));
  return carries;
}

/** The cards out of the hand, and the slot the rest keep open for them: null while they are on their way to the table or home. */
export interface Held {
  /** Which drag of the hand's: a list of ids crosses threads as a copy, so it cannot say. */
  seq: number;
  ids: string[];
  gapAt: number | null;
  /** The hand they were picked out of. */
  hand: string;
  /** When they were played, in `Date.now()` ms, while they wait for the table to take them. */
  sent: number | null;
}

/** What a drag plays with: GIOCA's own judgement and submission of the cards it is given. */
export interface HandPlay {
  legal: (ids: readonly string[]) => boolean;
  /** Plays them, or refuses them as GIOCA does; whether they were played. */
  submit: (ids: readonly string[]) => boolean;
  /** Whether letting go now would play. */
  armed: SharedValue<boolean>;
}

const IDLE = 0;
const HOLDING = 1;
/** Let go of, on the way into a slot or waiting on the table: no other drag starts. */
const BUSY = 2;

/**
 * The hand's one pan and one tap, and what they hold.
 *
 * The pan arbitrates instead of the browser. A row wider than the
 * window has to stay scrollable by touch, and on web that is a straight
 * contest this gesture cannot both enter and lose: any handler attached to a
 * view sets `touch-action: none` on it (react-native-gesture-handler's
 * `GestureHandlerWebDelegate`), which stops the browser scrolling it, and
 * `pan-x` — the obvious remedy — hands the browser the finger and the drag
 * never reorders anything. Both were measured (`tests/e2e/handScroll.spec.ts`).
 * So it activates by hand, and until the hold fires a finger moving sideways scrolls the row itself.
 */
export function useHandDrag(i: {
  row: HandRow;
  /** How far the view that is touched reaches past the row's box, on either side and above. */
  grab: { x: number; y: number };
  /** The whole hand in the row's order, held cards included. */
  ids: readonly string[];
  hand: string;
  held: Held | null;
  setHeld: React.Dispatch<React.SetStateAction<Held | null>>;
  carries: Carries;
  selection: HandSelection;
  pan: SharedValue<number>;
  canReorder: boolean;
  canSlide: boolean;
  canTap: boolean;
  onTurn: boolean;
  play: HandPlay | undefined;
  /** `playLine`. */
  line: number;
  /** The cards the exchange rules out, by place in the row. */
  refused: readonly boolean[];
  lifted: SharedValue<string[]> | undefined;
  onReorder: ((moved: string | readonly string[], to: number) => void) | undefined;
  onRefused: (id: string) => void;
}) {
  const { row, grab, ids, hand, held, setHeld, carries, selection, pan, canReorder, canSlide, canTap, onTurn, play, line, refused, lifted, onReorder, onRefused } = i;
  const reduceMotion = usePrefersReducedMotion();
  const { strips, size, panLimit, visibleH, width } = row;
  const { w: cardW, h: cardH } = size;
  const throws = play !== undefined;
  const shownIds = selection.shown;
  const liftH = row.lift;
  const tilt = selectTilt(reduceMotion);

  const phase = useSharedValue(IDLE);
  const travel = useSharedValue<Exclude<Travel, "along">>("arrange");
  const group = useSharedValue<string[]>([]);
  const seq = useSharedValue(0);
  // What the gesture is holding, beside the state the render draws from: the
  // last `onUpdate` and the `onDeactivate` that follows it can land in the same frame,
  // and a drop that read the slot back out of state would use the one from
  // before the move. Shared values rather than refs — a ref touched outside an
  // effect is a React Compiler bailout for the whole file
  // (`tests/ui-rules/reactCompiler.test.ts`).
  const gap = useSharedValue(0);
  const panFrom = useSharedValue(0);
  const holding = useSharedValue(false);
  const holdTimer = useSharedValue(0);
  /** This touch has had its drag: cards taken off it are not picked up again by the finger still down. */
  const spent = useSharedValue(false);
  /** Whether a hold clock may be running, so a move hops to JS once to stop it rather than every frame. */
  const armed = useSharedValue(false);
  const grabX = useSharedValue(0);
  const grabY = useSharedValue(0);
  /** The card the finger landed on, and its centre off the finger: the row may have moved it on by the time the hold lifts it. */
  const grabbed = useSharedValue<{ id: string; dx: number; dy: number } | null>(null);
  // Slide to pick: an unheld drag along a row that does not scroll sets every card it crosses to
  // the opposite of what the first one was, each card once, so a strip too narrow to aim at is
  // still picked by passing over it. Going back gives back what it took: the finger holds the span it stands at the end of.
  const along = useSharedValue(false);
  const sliding = useSharedValue(false);
  const slideOn = useSharedValue(true);
  const slid = useSharedValue<string[]>([]);
  const slideFrom = useSharedValue<number | null>(null);
  const slideAt = useSharedValue<number | null>(null);
  const pastLine = useSharedValue(false);
  const legal = useSharedValue(false);

  const lightOf = play?.armed;
  useAnimatedReaction(
    () => pastLine.value && legal.value,
    (on, was) => {
      if (on === (was ?? false)) return;
      lightOf?.set(on);
      if (on) scheduleOnRN(uiFeedback, "selection");
    }
  );
  useEffect(() => {
    legal.set(held !== null && held.sent === null && play !== undefined && play.legal(held.ids));
  }, [held, play, legal]);
  useEffect(() => () => lightOf?.set(false), [lightOf]);

  /** Where a touch is on the row's own box. */
  const onRow = (touch: { x: number; y: number }) => {
    "worklet";
    return { x: touch.x - grab.x, y: touch.y - grab.y };
  };
  const refanOf = (id: string): Refan => {
    "worklet";
    const refan = carries[id]?.refan;
    return refan ? { from: refan.from.value, k: refan.k.value } : { from: { dx: 0, dy: 0, s: 1 }, k: 0 };
  };
  const drawnStrips = () => {
    "worklet";
    return movingStrips(strips, strips.ids.map(refanOf), size);
  };
  const fingerOn = (x: number, y: number, at = drawnStrips()): number | null => {
    "worklet";
    return cardUnder(at, x, y, size, { raised: shownIds.value, gone: lifted?.value ?? [], lift: liftH, tilt, edge: CHOSEN_EDGE * size.scale });
  };
  const grabAt = (x: number, y: number) => {
    "worklet";
    const drawn = drawnStrips();
    const at = fingerOn(x, y, drawn);
    if (at === null) return null;
    const up = risen(shownIds.value.includes(strips.ids[at]) ? liftH : 0, strips.rots[at]);
    const { from, k } = refanOf(strips.ids[at]);
    const half = (1 + (from.s - 1) * k) / 2;
    return { id: strips.ids[at], dx: drawn.lefts[at] + up.dx + cardW * half - x, dy: drawn.tops[at] + up.dy + cardH * half - y };
  };

  const follow = (x: number, y: number, lean: number) => {
    "worklet";
    for (const id of group.value) {
      const c = carries[id];
      if (!c) continue;
      c.hold.set({ ...c.hold.value, x: x - width / 2, y: y - visibleH });
      if (reduceMotion) continue;
      c.lean.set(withSequence(withTiming(lean, { duration: LEAN_MS.in }), withTiming(0, { duration: LEAN_MS.out })));
    }
    const past = throws && y - visibleH < line;
    if (past !== pastLine.value) pastLine.set(past);
  };

  const drop = (which: number) => setHeld((now) => (now?.seq === which ? null : now));
  const closeGap = (which: number) => setHeld((now) => (now?.seq === which ? { ...now, gapAt: null, sent: null } : now));
  /** Puts `moved` back where the hand keeps them, still over their neighbours until they are there. */
  const goHome = (moved: string[], which: number) => {
    "worklet";
    if (seq.value === which) {
      phase.set(IDLE);
      pastLine.set(false);
    }
    moved.forEach((id, k) => {
      const c = carries[id];
      if (!c) return;
      const home = (done: boolean | undefined) => {
        "worklet";
        if (done && k === moved.length - 1) scheduleOnRN(drop, which);
      };
      if (reduceMotion) {
        c.lean.set(0);
        c.by.set(withTiming(0, { duration: 0 }, home));
        return;
      }
      const slot = homeOf(slotPlace(row, ids.indexOf(id)), cardH);
      c.lean.set(withTiming(homeTurn(slot.dx - c.hold.value.x - c.hold.value.dx), { duration: LEAN_MS.in }));
      c.by.set(withSpring(0, Motion.spring.land, home));
    });
    scheduleOnRN(closeGap, which);
  };

  useEffect(() => {
    if (held === null) return;
    // A hand that has changed under them, by a play taken or an exchange, keeps none of them out.
    if (held.hand !== hand) {
      setHeld(null);
      scheduleOnUI(goHome, held.ids.filter((id) => ids.includes(id)), held.seq);
      return;
    }
    if (held.sent === null) return;
    const back = () => scheduleOnUI(goHome, held.ids, held.seq);
    if (!onTurn) return back();
    // Played cards wait where they were let go for the table to take them, no longer than a face is held to be read.
    const late = setTimeout(back, held.sent + Hold.reveal - Date.now());
    return () => clearTimeout(late);
  });

  const send = (moved: string[], which: number) => {
    if (play?.submit(moved)) setHeld((now) => (now?.seq === which ? { ...now, sent: Date.now() } : now));
    else scheduleOnUI(goHome, moved, which);
  };

  /** The hold's own clock. It survives a finger that never moves, which is the point. */
  const armHold = () => {
    clearTimeout(holdTimer.value);
    holdTimer.value = setTimeout(() => {
      holding.value = true;
    }, LONG_PRESS_MS) as unknown as number;
  };
  const disarmHold = () => {
    clearTimeout(holdTimer.value);
    holdTimer.value = 0;
  };

  /** Takes the cards out of the hand by the one the finger landed on, at the point of it that it landed on. */
  const lift = (how: Exclude<Travel, "along">, x: number, y: number) => {
    "worklet";
    const took = grabbed.value;
    const at = took === null ? -1 : strips.ids.indexOf(took.id);
    if (took === null || at === -1) return;
    const moved = carriedIds(strips.ids, took.id, shownIds.value);
    const dx = took.dx;
    const dy = took.dy - HELD_RISE;
    const fan = closedFan(moved.length, moved.indexOf(strips.ids[at]), cardW);
    moved.forEach((id, k) => {
      const c = carries[id];
      if (!c) return;
      c.hold.set({ x: x - width / 2, y: y - visibleH, dx: dx + fan[k].dx, dy: dy + fan[k].dy, rot: fan[k].rot });
      c.lean.set(0);
      c.by.set(withTiming(1, { duration: reduceMotion ? 0 : Motion.duration.tap, reduceMotion: ReduceMotion.Never }));
    });
    const opens = firstGap(strips.ids, at, moved);
    const which = seq.value + 1;
    phase.set(HOLDING);
    spent.set(true);
    travel.set(how);
    group.set(moved);
    seq.set(which);
    gap.set(opens);
    scheduleOnRN(setHeld, { seq: which, ids: moved, gapAt: how === "arrange" ? opens : null, hand, sent: null });
  };

  // Takes the slot, not the finger: `onUpdate` has already decided on the UI
  // thread that this is a new one, so the crossing happens once per slot rather
  // than once per frame of the drag.
  const trackGap = (at: number) => setHeld((now) => (now === null || now.gapAt === null ? now : { ...now, gapAt: at }));

  const commit = (moved: string[], at: number) => {
    phase.set(IDLE);
    setHeld(null);
    onReorder?.(moved.length === 1 ? moved[0] : moved, at);
  };
  // The cards settle into the slot the gap has been holding open, and the row
  // takes them back at the moment they arrive, so the handover happens at one
  // position rather than as a jump between two. A timing hands them
  // over, never a spring: `Motion.spring.pickup` run from 0 to 1
  // rings for over a second without ever reaching reanimated's rest thresholds,
  // and a card whose return waits on that is a card taken out of the hand.
  const ms = motionMs("shift", reduceMotion);
  const putDown = () => {
    "worklet";
    const moved = group.value;
    const at = gap.value;
    phase.set(BUSY);
    pastLine.set(false);
    moved.forEach((id, k) => {
      const c = carries[id];
      if (!c) return;
      const from = homeOf(slotPlace(row, ids.indexOf(id)), cardH);
      const to = homeOf(slotPlace(row, Math.min(at + k, ids.length - 1)), cardH);
      c.land.set({ dx: to.dx - from.dx, dy: to.dy - from.dy, rot: to.rot - from.rot });
      c.lean.set(withTiming(0, { duration: ms, reduceMotion: ReduceMotion.Never }));
      c.by.set(
        withTiming(0, { duration: ms, reduceMotion: ReduceMotion.Never }, (done) => {
          if (done && k === 0) scheduleOnRN(commit, moved, at);
        })
      );
    });
  };

  const tapSelection = selection.tap;
  const slideOver = (at: number | null) => {
    "worklet";
    if (at === null || refused[at]) return;
    const id = strips.ids[at];
    if (slid.value.includes(id)) return;
    if (shownIds.value.includes(id) === slideOn.value) return;
    slid.value = [...slid.value, id];
    tapSelection(id);
  };
  const giveBack = (at: number) => {
    "worklet";
    const id = strips.ids[at];
    if (!slid.value.includes(id)) return;
    slid.value = slid.value.filter((other) => other !== id);
    tapSelection(id);
  };
  // A move sample can land strips past the last one on a fast flick; every card between was crossed.
  const slideTo = (at: number | null) => {
    "worklet";
    if (at === null) return;
    const start = slideFrom.value ?? at;
    const from = slideAt.value ?? at;
    const dir = at >= from ? 1 : -1;
    const inSpan = (k: number) => k >= Math.min(start, at) && k <= Math.max(start, at);
    for (let k = from; k !== at + dir; k += dir) if (inSpan(k)) slideOver(k);
      else giveBack(k);
    slideFrom.value = start;
    slideAt.value = at;
  };

  // The arc and a chosen card stand over the row's box, where a phone gives a gesture no touch it is not told to take.
  const hitSlop = grab.y > 0 ? undefined : { top: row.topClearance, left: row.tiltOverhang, right: row.tiltOverhang };
  const drag = usePanGesture({
    hitSlop,
    // One finger owns the drag. A second one anywhere would otherwise rewrite
    // where the held card is going, and the first is left holding a card the
    // pointer that picked it up can no longer put down.
    maxPointers: 1,
    enabled: canReorder || canSlide || throws,
    // Activated by hand rather than by `activateAfterLongPress`, which is a hard
    // gate this needs to be a soft one: it fails the whole gesture the moment
    // the finger travels 15px before the hold lands, so a thumb that rolls gets
    // nothing at all — and worse, it leaves the browser no way to scroll a row
    // wider than the window. Until the hold fires, a finger moving sideways scrolls.
    manualActivation: true,
    onTouchesDown: (e) => {
      if (e.allTouches[0] === undefined || phase.value === HOLDING) return;
      const touch = onRow(e.allTouches[0]);
      grabX.value = touch.x;
      grabY.value = touch.y;
      grabbed.value = grabAt(touch.x, touch.y);
      panFrom.value = pan.value;
      along.value = false;
      spent.value = false;
      sliding.value = false;
      slid.value = [];
      slideFrom.value = null;
      slideAt.value = null;
      if (!canReorder) return;
      armed.value = true;
      scheduleOnRN(armHold);
    },
    onTouchesMove: (e) => {
      if (e.allTouches[0] === undefined || phase.value !== IDLE || spent.value) return;
      const touch = onRow(e.allTouches[0]);
      if (sliding.value) {
        slideTo(fingerOn(touch.x, touch.y));
        return;
      }
      const dx = touch.x - grabX.value;
      const dy = touch.y - grabY.value;
      // The hold arms the drag; travel is what spends it. Picking a card to
      // play is the whole game, and a thumb rests on one for longer than a
      // mouse does — so a press that never travels stays a press, however
      // long it lasts, and the card is never taken out from under it.
      const how = travelOf(dx, dy, { held: holding.value, along: along.value, throws });
      if (how === null) return;
      if (armed.value) {
        armed.value = false;
        scheduleOnRN(disarmHold);
      }
      if (how !== "along") {
        GestureStateManager.activate(e.handlerTag);
        lift(how, touch.x, touch.y);
        return;
      }
      if (Math.abs(dx) > DRAG_SLOP) along.value = true;
      if (panLimit > 0) pan.set(panFrom.value - dx);
      else if (canSlide && Math.abs(dx) > DRAG_SLOP) {
        sliding.value = true;
        const landed = grabbed.value === null ? -1 : strips.ids.indexOf(grabbed.value.id);
        const first = landed === -1 ? fingerOn(touch.x, touch.y) : landed;
        slideOn.value = first === null || !shownIds.value.includes(strips.ids[first]);
        slideTo(first);
        slideTo(fingerOn(touch.x, touch.y));
      }
    },
    onUpdate: (e) => {
      if (phase.value !== HOLDING) return;
      const { x, y } = onRow(e);
      follow(x, y, leanOf(e.velocityX));
      // The strips are the whole hand's until the row has closed behind the held cards.
      if (travel.value !== "arrange" || strips.ids.includes(group.value[0])) return;
      const at = dropIndex(strips.lefts, cardW, x);
      if (at === gap.value) return;
      gap.value = at;
      scheduleOnRN(trackGap, at);
    },
    onDeactivate: (e) => {
      if (phase.value !== HOLDING) return;
      const does = releaseOf(travel.value, { canceled: e.canceled, pastLine: pastLine.value, onTurn });
      if (does === "reorder") return putDown();
      if (does === "return") return goHome(group.value, seq.value);
      phase.set(BUSY);
      pastLine.set(false);
      scheduleOnRN(send, group.value, seq.value);
    },
    // A gesture the system takes away before it activated never reaches `onDeactivate`, and the
    // cards it lifted would float there for the rest of the hand.
    onFinalize: () => {
      holding.value = false;
      if (armed.value) {
        armed.value = false;
        scheduleOnRN(disarmHold);
      }
      if (phase.value === HOLDING) goHome(group.value, seq.value);
    },
  });

  const pressed = useSharedValue<string | null>(null);
  const pressAt = useSharedValue(0);
  const refusedPress = useSharedValue<string | null>(null);
  const lastPress = useSharedValue<Press | null>(null);
  const tap = useTapGesture({
    hitSlop,
    enabled: canTap,
    maxDistance: DRAG_SLOP,
    maxDuration: ANY_PRESS_MS,
    onBegin: (e) => {
      // The web handler turns Enter and Space into a touch at the centre of whatever holds focus, in
      // that element's own coordinates; the card's `onActivate` already answers both.
      if (e.pointerType === PointerType.KEY) return;
      const { x, y } = onRow(e);
      const drawn = drawnStrips();
      const was = lastPress.value;
      const before = was === null ? -1 : strips.ids.indexOf(was.id);
      const now = Date.now();
      const at = pressedAgain(was, x, y, now, drawn.lefts[before]) ? before : fingerOn(x, y, drawn);
      lastPress.value = at === null ? null : { id: strips.ids[at], x, y, at: now, left: drawn.lefts[at] };
      if (at !== null) pressAt.value = pressSide(drawn, at, x);
      pressed.value = at === null || refused[at] ? null : strips.ids[at];
      refusedPress.value = at !== null && refused[at] ? strips.ids[at] : null;
    },
    onActivate: () => {
      const id = pressed.value;
      if (id !== null && phase.value !== HOLDING) tapSelection(id);
      else if (refusedPress.value !== null) scheduleOnRN(onRefused, refusedPress.value);
    },
    onFinalize: () => {
      pressed.value = null;
      refusedPress.value = null;
    },
  });
  return { gestures: useSimultaneousGestures(drag, tap), pressed, pressAt };
}
