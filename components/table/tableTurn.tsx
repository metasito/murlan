import React, { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { seatDirection, viewerOwnsSeat, type FlyDirection } from "@/components/seatLayout";
import { turnPresentation, type TurnClock } from "@/components/turnTimerUi";
import type { ShownTurn } from "@/components/useTableFeedback";
import { useTurnLag } from "@/lib/diagnostics";
import { useCountdown, type CountdownClock } from "./countdown";
import { useLampsFollow, type Lamps } from "./lamps";

/** The turn as the table shows it, which trails the true one by a move's flight. */
export interface TableTurn {
  /** The seat lit as on move; null while an exchange or the round's outcome holds the turn. */
  onMoveSeat: number | null;
  /** The side of the table whose lamp burns: for the turn, or for the hand an exchange is at. */
  on: FlyDirection | null;
  mine: boolean;
  spoken: string;
  clock: TurnClock;
  /** The window of the seat whose ring sweeps, for that seat alone. */
  clockOf: (seat: number) => CountdownClock | undefined;
  countdown: CountdownClock;
}

const Turn = createContext<TableTurn | null>(null);

type Facts = Omit<Parameters<typeof turnPresentation>[0], "shownTurnIsMine" | "onMoveName" | "shownTurnSeat">;

/** Something else than the turn has the light, and the seat the lamp burns over meanwhile. */
export type LightHeld = { lamp: number | null } | null;

/** The side whose lamp burns: over whoever holds the light, else over the seat the turn is at. */
export function lampSide(held: LightHeld, turnSeat: number, viewerSeat: number, seats: number): FlyDirection | null {
  const lamp = held ? held.lamp : turnSeat;
  return lamp === null ? null : seatDirection(lamp, viewerSeat, seats);
}

/** Draws `children` again only where they read the turn (`WithTurn`): the turn going on is told to who shows it, and not to the table. */
export function TableTurnProvider({ shown, held, facts, names, viewerSeat, concealed, currentTurnIndex, lamps, lasts, children }: {
  shown: ShownTurn;
  held: LightHeld;
  facts: Facts;
  /** By seat. */
  names: readonly string[];
  viewerSeat: number;
  concealed: boolean;
  currentTurnIndex: number;
  lamps: Lamps;
  /** `useLampsFollow`'s. */
  lasts: string;
  children: ReactNode;
}) {
  const seat = useSyncExternalStore(shown.subscribe, shown.now, shown.now);
  const onMoveSeat = held ? null : seat;
  const on = lampSide(held, seat, viewerSeat, names.length);
  const mine = viewerOwnsSeat(seat, viewerSeat, concealed);
  const turn = turnPresentation({ ...facts, shownTurnIsMine: mine, onMoveName: names[seat] ?? "", shownTurnSeat: onMoveSeat });
  useLampsFollow(lamps, on, lasts);
  const countdown = useCountdown(turn.window);
  // Only while the ring sits on the true turn: the shown turn trails a move, and the window it keeps meanwhile is already the next seat's.
  useTurnLag(countdown, turn.clockSeat === currentTurnIndex ? names[turn.clockSeat] : undefined);
  const { clockSeat, chip: { spoken }, clock: { active, revealed, warns } } = turn;
  const value = useMemo<TableTurn>(
    () => ({ onMoveSeat, on, mine, spoken, clock: { active, revealed, warns }, clockOf: (of) => (of === clockSeat ? countdown : undefined), countdown }),
    [onMoveSeat, on, mine, spoken, active, revealed, warns, clockSeat, countdown]
  );
  return <Turn.Provider value={value}>{children}</Turn.Provider>;
}

/** What shows the turn. */
export function WithTurn({ children }: { children: (turn: TableTurn) => ReactNode }) {
  const turn = useContext(Turn);
  if (turn === null) throw new Error("WithTurn stands outside the table's turn");
  return children(turn);
}
