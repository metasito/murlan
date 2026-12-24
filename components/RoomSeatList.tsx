import React, { useEffect, useRef, useState } from "react";
import { PlayerMenu } from "@/components/PlayerMenu";
import { SeatStage, type StageSeat } from "@/components/SeatStage";
import { teamForSeat } from "@/lib/game/gameEngine";
import { isBotSeatKey } from "@/lib/game/botSeat";
import { useTranslation } from "@/lib/i18n";
import { uiFeedback } from "@/lib/device/feedback";

/**
 * A hold lapses *before* the timer that drops it fires, never on the same
 * millisecond: an equal comparison would leave the seat held and disarm the
 * only thing that was going to look again.
 */
const HOLD_LAPSE_MARGIN_MS = 1;

interface SeatHoldView {
  seatIndex: number;
  username: string;
  /** As the server measured it when it sent the room, not a wall-clock time. */
  expiresInMs: number;
}

export interface RoomSeatListProps {
  maxSeats: number;
  gameMode: string;
  players: { seatIndex: number; userId: string; username: string }[];
  hostUserId: string | null;
  myUserId?: string;
  seatHolds?: SeatHoldView[];
}

/**
 * The room's seats: who is in them, which team they are on, and which of the
 * empty ones are being held for a friend who has been invited.
 *
 * The hold is dropped on this side as well as the server's. The server refuses
 * the seat the moment the invite ages out, and a lobby still promising it to a
 * name is the room contradicting itself.
 */
export function RoomSeatList({
  maxSeats,
  gameMode,
  players,
  hostUserId,
  myUserId,
  seatHolds,
}: RoomSeatListProps) {
  const { t } = useTranslation();
  // How far into this list's own lifetime the lapsed ones reach. The server
  // sends each hold as a duration, so keeping the threshold in those same units
  // means nothing here has to turn one into a wall-clock time — which render
  // must not read.
  const [lapsedMs, setLapsedMs] = useState(0);
  const arrivedAtRef = useRef(0);

  const [shownHolds, setShownHolds] = useState(seatHolds);
  if (seatHolds !== shownHolds) {
    setShownHolds(seatHolds);
    setLapsedMs(0);
  }

  // Declared before the scheduler below, which measures against it: effects run
  // in declaration order, so the arrival is recorded before anything reads it.
  useEffect(() => {
    arrivedAtRef.current = Date.now();
  }, [seatHolds]);

  useEffect(() => {
    const soonest = Math.min(
      ...(seatHolds ?? []).filter((hold) => hold.expiresInMs > lapsedMs).map((h) => h.expiresInMs)
    );
    if (!Number.isFinite(soonest)) return;
    // Everything already past, not just the one this timer was set for: a
    // backgrounded tab comes back with several holds lapsed at once, and the
    // clock is what says how many.
    const timer = setTimeout(
      () => setLapsedMs(Math.max(soonest, Date.now() - arrivedAtRef.current)),
      Math.max(0, arrivedAtRef.current + soonest - Date.now()) + HOLD_LAPSE_MARGIN_MS
    );
    return () => clearTimeout(timer);
  }, [seatHolds, lapsedMs]);

  const seatedRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const seated = new Set(players.map((p) => `${p.seatIndex}:${p.userId}`));
    const before = seatedRef.current;
    seatedRef.current = seated;
    if (!before) return;
    const filled = [...seated].filter((seat) => !before.has(seat)).length;
    if (filled > 0) uiFeedback("seatFill");
    if (filled > 0 && seated.size >= maxSeats) uiFeedback("roomFull");
  }, [players, maxSeats]);

  return (
    <SeatStage
      seats={Array.from({ length: maxSeats }, (_, seatIndex): StageSeat => {
        const player = players.find((p) => p.seatIndex === seatIndex);
        const heldFor = player
          ? undefined
          : (seatHolds ?? []).find((hold) => hold.seatIndex === seatIndex && hold.expiresInMs > lapsedMs)?.username;
        const seat = {
          key: `${seatIndex}:${player?.userId ?? ""}`,
          testID: `room-seat-${seatIndex}`,
          // The engine's own rule rather than a copy of it: a teams room of
          // anything but four seats has no 2-v-2 to split into.
          team: teamForSeat(seatIndex, maxSeats, gameMode as "teams" | "free_for_all"),
        };
        if (!player) return { ...seat, words: heldFor ? t("room.seatHeldFor", { username: heldFor }) : t("room.waitingSeat"), lit: !!heldFor };
        const hosts = hostUserId === player.userId;
        const mine = player.userId === myUserId;
        return {
          ...seat,
          player: player.username,
          words: player.username + (mine && !hosts ? t("room.youSuffix") : ""),
          note: hosts ? t("room.hostBadge") + (mine ? t("room.youSuffix") : "") : undefined,
          foot: !mine && !isBotSeatKey(player.userId) && <PlayerMenu player={{ id: player.userId, username: player.username }} />,
        };
      })}
    />
  );
}
