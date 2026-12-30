import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { uiFeedback } from "@/lib/device/feedback";
import type { LastMove } from "@/lib/game/gameEngine";
import { turnOf } from "@/lib/game/moves";
import { standingPassMs } from "@/lib/game/turnSchedule";
import { mayStand, standAt, standingAfter, trickSeen, type StandingPass, type TrickSeen } from "@/lib/table/standingPass";
import type { ViewedGameState } from "@/shared/protocol";
import { useCountdown } from "./countdown";
import type { SelectionStore } from "./selection";

/** A second tap this soon after a pass or its lifting belongs to the first, and a press this soon after the turn came was meant for the key as it stood before. A one-off off the scale: how fast a finger taps twice, which nothing drawn, read or held lasts. */
const SAME_PRESS_MS = 400;

/** The viewer's pass for the rest of the trick: `press` arms and lifts it, and each turn it meets is passed once, a beat after it came or at a press. */
export function useStandingPass({ table, trickId, seat, held, selection, onPass }: {
  table: ViewedGameState;
  /** The trick, from a table that can receive more states than are drawn; one that draws each is followed here. */
  trickId?: number;
  /** Null while nobody here may act for the seat. */
  seat: number | null;
  /** The table that keeps the clock is holding it, and the pass waits with it. */
  held: boolean;
  selection: SelectionStore;
  onPass: (turn?: LastMove) => void | boolean | Promise<boolean>;
}): { armed: boolean; offered: boolean; press: () => boolean; onHandTouch: () => false; onCardHeld: (() => void) | undefined } {
  const [seen, setSeen] = useState<TrickSeen | null>(null);
  const drawn = trickSeen(seen, table);
  if (drawn !== seen) setSeen(drawn);
  const trick = trickId ?? drawn.id;
  const [stood, setStanding] = useState<StandingPass | null>(null);
  const standing = standingAfter(stood, table, seat, trick);
  if (standing !== stood) setStanding(standing);
  const armed = standing !== null;
  const onMove = table.currentTurnIndex === seat;
  const offered = !armed && !onMove && mayStand(table, seat);

  useEffect(() => {
    if (!armed) return;
    return selection.subscribe(() => {
      if (selection.get().ids.length > 0) setStanding(null);
    });
  }, [armed, selection]);

  const pressedAt = useRef(-Infinity);
  const liftedAt = useRef(-Infinity);
  const turn = turnOf(table);
  const cameAt = useRef(-Infinity);
  // Before a press can find the turn drawn.
  useLayoutEffect(() => {
    if (onMove) cameAt.current = performance.now();
  }, [onMove, turn]);

  /** The turn this pass last answered, which it answers once. */
  const answered = useRef<number | null>(null);
  const answer = useCallback(() => {
    const { seq } = table.lastMove;
    if (answered.current === seq) return;
    answered.current = seq;
    pressedAt.current = performance.now();
    // A pass that was not taken gives the turn back rather than leave it uncalled.
    void Promise.resolve(onPass(table.lastMove)).then((taken) => {
      if (taken === false) setStanding((now) => (now?.seq === seq ? null : now));
    });
  }, [onPass, table]);

  useCountdown({
    seconds: standingPassMs(table) / 1000,
    resetKey: turn,
    running: armed && onMove,
    held,
    onExpire: answer,
  });

  /** Whether the press was the standing pass's; any other is the turn's own. */
  const press = useCallback(() => {
    const at = performance.now();
    if (!armed && !offered) {
      if (at - liftedAt.current < SAME_PRESS_MS) return true;
      pressedAt.current = at;
      return false;
    }
    if (armed && onMove && (answered.current === table.lastMove.seq || at - cameAt.current >= SAME_PRESS_MS)) {
      pressedAt.current = at;
      if (answered.current !== table.lastMove.seq) uiFeedback("light");
      answer();
      return true;
    }
    if (at - Math.max(pressedAt.current, liftedAt.current) < SAME_PRESS_MS) return true;
    if (armed) liftedAt.current = at;
    uiFeedback("light");
    answered.current = null;
    selection.set({ ...selection.get(), ids: [] });
    setStanding(armed ? null : standAt(table, seat, trick));
    return true;
  }, [armed, offered, onMove, answer, selection, table, seat, trick]);

  /** A hand reached for on its own turn means to play: a drag never goes through the selection. */
  const onHandTouch = () => {
    if (armed && onMove) setStanding(null);
    return false as const;
  };
  const lift = useCallback(() => setStanding(null), []);
  /** The same for a touch that came before the turn: there only while a card out of the hand would lift the pass. */
  const onCardHeld = armed && onMove ? lift : undefined;

  return { armed, offered, press, onHandTouch, onCardHeld };
}
